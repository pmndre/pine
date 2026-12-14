// Mechanically enforces TESTS.md on added lines in test files using oxc-parser (TS/TSX/JS AST).
//   node scripts/check-tests.mjs --staged                  pre-commit hook (forbidden patterns + 500-line cap)
//   node scripts/check-tests.mjs --diff [origin/next]      CI / local PR check (+ "No New Tests by Default")
//   node scripts/check-tests.mjs --install-hooks           configure git core.hooksPath=.githooks (safe in CI)
//
// Opt-in for explicitly requested new tests outside Tier 1 (only lifts no-new-tests, never forbidden patterns):
//   ALLOW_NEW_TESTS=1 or --allow-new-tests (wired in CI from the PR label "allow-new-tests").
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const TEST_DIRS = ["test", "desktop/test", "web/test", "web/relay/test", "mobile/test"];
const TEST_FILE_RE = /\.(?:[cm]?[jt]s|tsx)$/;
const SCRATCH_PATH_RE = /(?:^|\/)\.scratch(?:\/|$)/;
const STRAY_TEST_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const MAX_LINES = 500;
const TSX_SCRAPE_EXEMPT = new Set(["desktop/test/renderer-security.test.ts"]);

const BROWSER_MODULES = new Set(["playwright", "playwright-core"]);
const TIMER_MODULES = new Set(["node:timers", "node:timers/promises", "timers", "timers/promises"]);
const FS_MODULES = new Set(["node:fs", "node:fs/promises", "fs", "fs/promises"]);
const CP_MODULES = new Set(["node:child_process", "child_process"]);
const TEST_MODULES = new Set(["node:test", "test"]);
const SPAWN_FNS = new Set(["spawn", "spawnSync", "execFile", "execFileSync"]);
const READ_FILE_FNS = new Set(["readFile", "readFileSync"]);
const TEST_SUBMETHODS = new Set(["skip", "only", "todo"]);

function toPosix(file) {
	return file.replace(/\\/g, "/");
}

function isCheckedTestFile(file) {
	const norm = toPosix(file);
	return TEST_FILE_RE.test(norm) && TEST_DIRS.some((dir) => norm.startsWith(`${dir}/`));
}

function isBrowserModule(specifier) {
	return BROWSER_MODULES.has(specifier) || specifier.startsWith("playwright/") || specifier.startsWith("playwright-core/");
}

function git(args, { allowFail = false } = {}) {
	try {
		return execFileSync("git", ["-c", "core.quotepath=false", ...args], {
			cwd: root,
			encoding: "utf8",
			maxBuffer: 64 * 1024 * 1024,
			stdio: ["ignore", "pipe", "pipe"],
		});
	} catch (err) {
		if (allowFail) return null;
		const stderr = err && typeof err === "object" && "stderr" in err ? String(err.stderr).trim() : "";
		throw new Error(`git ${args.join(" ")} failed${stderr ? `: ${stderr}` : ""}`);
	}
}

function installHooks() {
	const ci = String(process.env.CI ?? "").toLowerCase();
	if (ci && ci !== "0" && ci !== "false") return 0;
	if (!fs.existsSync(path.join(root, ".git"))) return 0;
	try {
		const current = git(["config", "--local", "--get", "core.hooksPath"], { allowFail: true })?.trim() ?? "";
		if (!current) {
			git(["config", "--local", "core.hooksPath", ".githooks"], { allowFail: true });
		}
	} catch {
		// Never break npm install/ci if git is unavailable or .git is read-only.
	}
	return 0;
}

/** Resolve oxc-parser from this checkout, falling back to the main repo in fresh worktrees without node_modules. */
function loadOxcParser() {
	const candidates = [root];
	const commonDir = git(["rev-parse", "--git-common-dir"], { allowFail: true })?.trim();
	if (commonDir) {
		const mainRoot = path.dirname(path.resolve(root, commonDir));
		if (mainRoot !== root) candidates.push(mainRoot);
	}
	for (const dir of candidates) {
		try {
			const req = createRequire(path.join(dir, "package.json"));
			return req("oxc-parser");
		} catch {
			// try next candidate
		}
	}
	throw new Error("Could not load oxc-parser. Run `npm ci` first.");
}

/** Tier 1 files: every test path listed in package.json scripts["test:rules"] + desktop renderer security. */
function loadTier1Files() {
	const set = new Set(["desktop/test/renderer-security.test.ts"]);
	try {
		const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
		const cmd = String(pkg?.scripts?.["test:rules"] ?? "");
		for (const raw of cmd.split(/\s+/)) {
			const token = raw.replace(/^["']|["']$/g, "");
			if (isCheckedTestFile(token)) set.add(toPosix(token));
		}
	} catch {
		// Fallback set already contains desktop/test/renderer-security.test.ts.
	}
	return set;
}

function countLines(content) {
	if (!content) return 0;
	return content.replace(/\r?\n$/, "").split(/\r?\n/).length;
}

/** Precompute 1-based line start offsets for O(log N) offset -> line lookups. */
function buildLineIndex(source) {
	const starts = [0];
	for (let i = 0; i < source.length; i++) {
		if (source.charCodeAt(i) === 10) starts.push(i + 1);
	}
	return starts;
}

function offsetToLine(starts, offset) {
	let lo = 0;
	let hi = starts.length - 1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (starts[mid] <= offset) lo = mid + 1;
		else hi = mid - 1;
	}
	return hi + 1;
}

function overlapsAdded(node, starts, addedLines) {
	if (!node || typeof node.start !== "number" || typeof node.end !== "number") return false;
	const first = offsetToLine(starts, node.start);
	const last = offsetToLine(starts, Math.max(node.start, node.end - 1));
	for (let ln = first; ln <= last; ln++) {
		if (addedLines.has(ln)) return true;
	}
	return false;
}

/** Parse `git diff --unified=0` into per-file added line sets (1-based line numbers). */
function parseUnifiedDiff(diffText) {
	const files = new Map();
	let current = null;
	let pendingOldFile = null;
	let newLine = 0;

	for (const rawLine of diffText.split(/\r?\n/)) {
		if (rawLine.startsWith("diff --git ")) {
			current = null;
			pendingOldFile = null;
			continue;
		}
		if (rawLine.startsWith("--- ")) {
			const src = rawLine.slice(4).trim();
			pendingOldFile = src === "/dev/null" ? null : toPosix(src.startsWith("a/") ? src.slice(2) : src);
			continue;
		}
		if (rawLine.startsWith("+++ ")) {
			const target = rawLine.slice(4).trim();
			if (target === "/dev/null") {
				current = null;
			} else {
				const filePath = toPosix(target.startsWith("b/") ? target.slice(2) : target);
				if (isCheckedTestFile(filePath)) {
					current = { oldFile: pendingOldFile ?? filePath, addedLines: new Set() };
					files.set(filePath, current);
				} else {
					current = null;
				}
			}
			continue;
		}
		if (!current) continue;
		if (rawLine.startsWith("@@ ")) {
			const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(rawLine);
			if (match) newLine = Number(match[1]);
			continue;
		}
		if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
			current.addedLines.add(newLine);
			newLine++;
		}
	}
	return files;
}

/** Walk any ESTree AST produced by oxc-parser, passing (node, ancestors). */
function walkAst(node, visitor, ancestors = []) {
	if (!node || typeof node !== "object") return;
	if (typeof node.type === "string") {
		visitor(node, ancestors);
		ancestors.push(node);
	}
	for (const key of Object.keys(node)) {
		if (key === "start" || key === "end" || key === "type") continue;
		const val = node[key];
		if (!val || typeof val !== "object") continue;
		if (Array.isArray(val)) {
			for (const item of val) {
				if (item && typeof item === "object" && typeof item.type === "string") {
					walkAst(item, visitor, ancestors);
				}
			}
		} else if (typeof val.type === "string") {
			walkAst(val, visitor, ancestors);
		}
	}
	if (typeof node.type === "string") ancestors.pop();
}

function staticStringValue(node) {
	if (!node) return null;
	if (node.type === "Literal" && typeof node.value === "string") return node.value;
	if (node.type === "TemplateLiteral" && node.expressions.length === 0 && node.quasis.length === 1) {
		return node.quasis[0].value.cooked ?? node.quasis[0].value.raw;
	}
	return null;
}

function propKeyName(prop) {
	if (!prop || prop.type !== "Property") return null;
	if (!prop.computed && prop.key.type === "Identifier") return prop.key.name;
	return staticStringValue(prop.key);
}

function memberPropName(member) {
	if (!member || member.type !== "MemberExpression") return null;
	if (!member.computed && member.property.type === "Identifier") return member.property.name;
	return staticStringValue(member.property);
}

function isProcessPlatform(node) {
	return (
		node?.type === "MemberExpression" &&
		node.object?.type === "Identifier" &&
		node.object.name === "process" &&
		memberPropName(node) === "platform"
	);
}

/** True if an AST expression checks `process.platform === "win32"` (or `!== "win32"`), or uses a win32 alias. */
function exprChecksWin32(node, win32Vars = new Set()) {
	let found = false;
	walkAst(node, (n) => {
		if (found) return;
		if (n.type === "BinaryExpression" && (n.operator === "===" || n.operator === "!==" || n.operator === "==" || n.operator === "!=")) {
			if (
				(isProcessPlatform(n.left) && staticStringValue(n.right) === "win32") ||
				(isProcessPlatform(n.right) && staticStringValue(n.left) === "win32")
			) {
				found = true;
			}
		} else if (n.type === "Identifier" && win32Vars.has(n.name)) {
			found = true;
		}
	});
	return found;
}

function exprContainsTsxLiteral(node) {
	let found = false;
	walkAst(node, (n) => {
		if (found) return;
		if (n.type === "Literal" && typeof n.value === "string" && /\.tsx$/i.test(n.value)) {
			found = true;
		} else if (n.type === "TemplateElement" && /\.tsx$/i.test(n.value?.cooked ?? n.value?.raw ?? "")) {
			found = true;
		}
	});
	return found;
}

function exprReferencesVar(node, varSet) {
	if (varSet.size === 0) return false;
	let found = false;
	walkAst(node, (n, ancestors) => {
		if (found || n.type !== "Identifier" || !varSet.has(n.name)) return;
		const parent = ancestors[ancestors.length - 1];
		if (parent?.type === "MemberExpression" && !parent.computed && parent.property === n) return;
		if (parent?.type === "Property" && !parent.computed && parent.key === n) return;
		found = true;
	});
	return found;
}

function unwrapChain(node) {
	return node?.type === "ChainExpression" ? node.expression : node;
}

function isRequireCall(node) {
	const n = unwrapChain(node);
	if (n?.type !== "CallExpression" || n.callee?.type !== "Identifier" || n.callee.name !== "require") return null;
	return staticStringValue(n.arguments?.[0]);
}

function isTestCallNode(node, testBindings) {
	if (node.type !== "CallExpression") return false;
	const callee = unwrapChain(node.callee);
	if (callee.type === "Identifier") return testBindings.has(callee.name);
	if (callee.type === "MemberExpression" && callee.object?.type === "Identifier" && testBindings.has(callee.object.name)) {
		return TEST_SUBMETHODS.has(memberPropName(callee) ?? "");
	}
	return false;
}

/** Collect imported/destructured bindings, path variables, options objects, and win32 guard variables. */
function analyzeBindings(program) {
	const bindings = {
		browserVars: new Set(),
		timerVars: new Set(),
		fsNamespaces: new Set(["fs", "fsPromises"]),
		rmSyncVars: new Set(["rmSync"]),
		readFileVars: new Set(["readFile", "readFileSync"]),
		spawnVars: new Set(SPAWN_FNS),
		testVars: new Set(["test", "it"]),
		tsxPathVars: new Set(),
		win32Vars: new Set(),
		objectInits: new Map(),
	};

	const recordModuleMember = (mod, importedName, localName) => {
		if (isBrowserModule(mod)) bindings.browserVars.add(localName);
		if (TIMER_MODULES.has(mod)) bindings.timerVars.add(localName);
		if (FS_MODULES.has(mod)) {
			if (importedName === "*" || importedName === "default") bindings.fsNamespaces.add(localName);
			if (importedName === "watch") bindings.timerVars.add(localName);
			if (importedName === "rmSync") bindings.rmSyncVars.add(localName);
			if (READ_FILE_FNS.has(importedName)) bindings.readFileVars.add(localName);
		}
		if (CP_MODULES.has(mod) && SPAWN_FNS.has(importedName)) {
			bindings.spawnVars.add(localName);
		}
		if (TEST_MODULES.has(mod) && (importedName === "default" || importedName === "test" || importedName === "it")) {
			bindings.testVars.add(localName);
		}
	};

	walkAst(program, (node) => {
		if (node.type === "ImportDeclaration") {
			const mod = staticStringValue(node.source);
			if (!mod) return;
			for (const spec of node.specifiers ?? []) {
				if (spec.type === "ImportDefaultSpecifier") recordModuleMember(mod, "default", spec.local.name);
				else if (spec.type === "ImportNamespaceSpecifier") recordModuleMember(mod, "*", spec.local.name);
				else if (spec.type === "ImportSpecifier") {
					const imported = spec.imported.type === "Identifier" ? spec.imported.name : String(spec.imported.value);
					recordModuleMember(mod, imported, spec.local.name);
				}
			}
			return;
		}

		if (node.type === "VariableDeclarator" && node.init) {
			const reqMod = isRequireCall(node.init);
			if (reqMod) {
				if (node.id.type === "Identifier") {
					recordModuleMember(reqMod, "default", node.id.name);
				} else if (node.id.type === "ObjectPattern") {
					for (const prop of node.id.properties ?? []) {
						const key = propKeyName(prop);
						if (key && prop.value?.type === "Identifier") {
							recordModuleMember(reqMod, key, prop.value.name);
						}
					}
				}
			}

			// Destructuring from fs / globalThis / child_process namespace variables
			if (node.id.type === "ObjectPattern" && node.init.type === "Identifier") {
				const src = node.init.name;
				for (const prop of node.id.properties ?? []) {
					const key = propKeyName(prop);
					const local = prop.value?.type === "Identifier" ? prop.value.name : null;
					if (!key || !local) continue;
					if (bindings.fsNamespaces.has(src)) {
						if (key === "watch") bindings.timerVars.add(local);
						if (key === "rmSync") bindings.rmSyncVars.add(local);
						if (READ_FILE_FNS.has(key)) bindings.readFileVars.add(local);
					}
					if (src === "globalThis" || src === "window" || src === "global") {
						if (key === "setTimeout" || key === "setInterval") bindings.timerVars.add(local);
					}
				}
			}

			if (node.id.type === "Identifier") {
				if (exprContainsTsxLiteral(node.init)) bindings.tsxPathVars.add(node.id.name);
				if (exprChecksWin32(node.init, bindings.win32Vars)) bindings.win32Vars.add(node.id.name);
				if (node.init.type === "ObjectExpression") bindings.objectInits.set(node.id.name, node.init);
				// `const st = globalThis.setTimeout` / `const rm = fs.rmSync`
				if (node.init.type === "MemberExpression") {
					const prop = memberPropName(node.init);
					const objName = node.init.object?.type === "Identifier" ? node.init.object.name : null;
					if ((objName === "globalThis" || objName === "window" || objName === "global") && (prop === "setTimeout" || prop === "setInterval")) {
						bindings.timerVars.add(node.id.name);
					}
					if (objName && bindings.fsNamespaces.has(objName)) {
						if (prop === "watch") bindings.timerVars.add(node.id.name);
						if (prop === "rmSync") bindings.rmSyncVars.add(node.id.name);
						if (prop && READ_FILE_FNS.has(prop)) bindings.readFileVars.add(node.id.name);
					}
				}
			}
		}
	});

	return bindings;
}

function blockHasEarlyReturn(stmt) {
	if (!stmt) return false;
	if (stmt.type === "ReturnStatement") return true;
	if (stmt.type === "BlockStatement") return stmt.body.some((s) => s.type === "ReturnStatement");
	return false;
}

/** True if the node sits under an explicit process.platform === "win32" guard (if/ternary/logical/early-return/test skip). */
function hasAstWindowsGuard(node, ancestors, bindings) {
	for (let i = ancestors.length - 1; i >= 0; i--) {
		const anc = ancestors[i];
		if (anc.type === "IfStatement" && exprChecksWin32(anc.test, bindings.win32Vars)) return true;
		if (anc.type === "ConditionalExpression" && exprChecksWin32(anc.test, bindings.win32Vars)) return true;
		if (anc.type === "LogicalExpression" && exprChecksWin32(anc.left, bindings.win32Vars)) return true;
		// Early return guard in enclosing block: `if (process.platform === "win32") return;`
		if (anc.type === "BlockStatement") {
			const child = ancestors[i + 1] ?? node;
			const idx = anc.body.indexOf(child);
			for (let j = 0; j < idx; j++) {
				const prev = anc.body[j];
				if (prev.type === "IfStatement" && exprChecksWin32(prev.test, bindings.win32Vars) && blockHasEarlyReturn(prev.consequent)) {
					return true;
				}
			}
		}
		// Enclosing test(..., { skip: process.platform === "win32" && "..." }, ...) or describe(...)
		if (anc.type === "CallExpression") {
			const callee = unwrapChain(anc.callee);
			const isTestOrDescribe =
				isTestCallNode(anc, bindings.testVars) ||
				(callee.type === "Identifier" && callee.name === "describe") ||
				(callee.type === "MemberExpression" && callee.object?.type === "Identifier" && callee.object.name === "describe");
			if (isTestOrDescribe) {
				for (const arg of anc.arguments ?? []) {
					if (arg.type === "ObjectExpression") {
						for (const prop of arg.properties ?? []) {
							if (propKeyName(prop) === "skip" && exprChecksWin32(prop.value, bindings.win32Vars)) {
								return true;
							}
						}
					}
				}
			}
		}
	}
	return false;
}

/** True if an ObjectExpression (resolving Identifier/SpreadElement where local) sets `recursive: true` without `maxRetries`. */
function isRecursiveWithoutMaxRetries(arg, objectInits) {
	const obj = arg?.type === "Identifier" ? objectInits.get(arg.name) : arg;
	if (!obj || obj.type !== "ObjectExpression") return false;
	let hasRecursiveTrue = false;
	let hasMaxRetries = false;
	const inspect = (o, seen = new Set()) => {
		if (!o || o.type !== "ObjectExpression" || seen.has(o)) return;
		seen.add(o);
		for (const prop of o.properties ?? []) {
			if (prop.type === "SpreadElement" && prop.argument?.type === "Identifier") {
				inspect(objectInits.get(prop.argument.name), seen);
				continue;
			}
			const key = propKeyName(prop);
			if (key === "recursive" && prop.value?.type === "Literal" && prop.value.value === true) {
				hasRecursiveTrue = true;
			}
			if (key === "maxRetries") {
				hasMaxRetries = true;
			}
		}
	};
	inspect(obj);
	return hasRecursiveTrue && !hasMaxRetries;
}

function countTestCalls(program, testVars) {
	let count = 0;
	walkAst(program, (node) => {
		if (isTestCallNode(node, testVars)) count++;
	});
	return count;
}

function checkFile({ file, addedLines, beforeContent, afterContent, mode, allowNewTests, tier1, parseSync }) {
	const errors = [];
	const warnings = [];
	const notes = [];
	const seenErrors = new Set();

	const report = (line, rule, message) => {
		const key = `${line}:${rule}`;
		if (seenErrors.has(key)) return;
		seenErrors.add(key);
		errors.push({ file, line, rule, message });
	};

	const beforeLines = countLines(beforeContent);
	const afterLines = countLines(afterContent);
	if (beforeLines <= MAX_LINES && afterLines > MAX_LINES) {
		report(
			afterLines,
			"max-file-lines",
			`Test file grew past ${MAX_LINES} lines (${beforeLines} -> ${afterLines} lines). Keep test files concise (<= ${MAX_LINES} lines, TESTS.md).`,
		);
	} else if (beforeLines > MAX_LINES && afterLines > beforeLines) {
		warnings.push(`${file}: already over ${MAX_LINES} lines and grew (${beforeLines} -> ${afterLines}); prefer splitting.`);
	}

	const afterParsed = parseSync(file, afterContent);
	const starts = buildLineIndex(afterContent);
	const bindings = analyzeBindings(afterParsed.program);
	const isTsxExempt = TSX_SCRAPE_EXEMPT.has(file);

	const addedTestCallLines = [];

	walkAst(afterParsed.program, (node, ancestors) => {
		// Track test() calls whose callee sits on an added line (for pinpointing line number in no-new-tests).
		if (isTestCallNode(node, bindings.testVars) && overlapsAdded(node.callee, starts, addedLines)) {
			addedTestCallLines.push(offsetToLine(starts, node.callee.start));
		}

		// 1. Imports / dynamic imports / require()
		if (node.type === "ImportDeclaration" && overlapsAdded(node, starts, addedLines)) {
			const mod = staticStringValue(node.source);
			const ln = offsetToLine(starts, node.start);
			if (mod && isBrowserModule(mod)) {
				report(ln, "no-browser", "Browser, Electron, Chromium, and Playwright are forbidden in committed tests — use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
			}
			if (mod && TIMER_MODULES.has(mod)) {
				report(ln, "no-timers", "Timers, sleeps, polling, fs.watch, and Promise.race are forbidden in committed tests — inject a clock/pure function, or use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
			}
			if (mod && FS_MODULES.has(mod)) {
				for (const spec of node.specifiers ?? []) {
					if (spec.type === "ImportSpecifier") {
						const imported = spec.imported.type === "Identifier" ? spec.imported.name : String(spec.imported.value);
						if (imported === "watch") {
							report(ln, "no-timers", "Timers, sleeps, polling, fs.watch, and Promise.race are forbidden in committed tests — inject a clock/pure function, or use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
						}
					}
				}
			}
		}

		if (node.type === "ImportExpression" && overlapsAdded(node, starts, addedLines)) {
			const mod = staticStringValue(node.source);
			const ln = offsetToLine(starts, node.start);
			if (mod && isBrowserModule(mod)) {
				report(ln, "no-browser", "Browser, Electron, Chromium, and Playwright are forbidden in committed tests — use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
			}
			if (mod && TIMER_MODULES.has(mod)) {
				report(ln, "no-timers", "Timers, sleeps, polling, fs.watch, and Promise.race are forbidden in committed tests — inject a clock/pure function, or use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
			}
		}

		// 2. CallExpressions (require, timers, browser, posix shell, tsx scrape, rmSync)
		if (node.type === "CallExpression" && overlapsAdded(node, starts, addedLines)) {
			const ln = offsetToLine(starts, node.start);
			const callee = unwrapChain(node.callee);

			// require("playwright") / require("node:timers/promises")
			const reqMod = isRequireCall(node);
			if (reqMod) {
				if (isBrowserModule(reqMod)) {
					report(ln, "no-browser", "Browser, Electron, Chromium, and Playwright are forbidden in committed tests — use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
				}
				if (TIMER_MODULES.has(reqMod)) {
					report(ln, "no-timers", "Timers, sleeps, polling, fs.watch, and Promise.race are forbidden in committed tests — inject a clock/pure function, or use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
				}
			}

			// Direct identifier calls: setTimeout, setInterval, sleep, aliased timer/browser/spawn/readFile/rmSync
			if (callee.type === "Identifier") {
				const name = callee.name;
				if (name === "_electron" || name === "chromium" || bindings.browserVars.has(name)) {
					report(ln, "no-browser", "Browser, Electron, Chromium, and Playwright are forbidden in committed tests — use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
				}
				if (name === "setTimeout" || name === "setInterval" || name === "sleep" || bindings.timerVars.has(name)) {
					report(ln, "no-timers", "Timers, sleeps, polling, fs.watch, and Promise.race are forbidden in committed tests — inject a clock/pure function, or use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
				}
				if (bindings.spawnVars.has(name) && staticStringValue(node.arguments?.[0]) === "/bin/sh") {
					if (!hasAstWindowsGuard(node, ancestors, bindings)) {
						report(ln, "no-posix-shell", 'Non-portable POSIX /bin/sh usage without an explicit process.platform === "win32" guard — spawn process.execPath with inline JS or skip explicitly on win32 (TESTS.md).');
					}
				}
				if (!isTsxExempt && bindings.readFileVars.has(name)) {
					const arg0 = node.arguments?.[0];
					if (arg0 && (exprContainsTsxLiteral(arg0) || exprReferencesVar(arg0, bindings.tsxPathVars))) {
						report(ln, "no-tsx-scrape", "Reading .tsx source files to assert JSX/DOM structure is forbidden outside desktop/test/renderer-security.test.ts (TESTS.md).");
					}
				}
				if (bindings.rmSyncVars.has(name) && isRecursiveWithoutMaxRetries(node.arguments?.[1], bindings.objectInits)) {
					report(ln, "rm-sync-max-retries", "fs.rmSync with recursive: true must set maxRetries (e.g. { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) for Windows open-handle safety (TESTS.md).");
				}
			}

			// Member calls: Promise.race, fs.watch, fs.promises.watch, fs.rmSync, fs.readFileSync, cp.spawnSync, _electron.launch, chromium.launch
			if (callee.type === "MemberExpression") {
				const prop = memberPropName(callee);
				const obj = unwrapChain(callee.object);
				const objName = obj?.type === "Identifier" ? obj.name : null;

				if (objName === "_electron" || objName === "chromium" || (objName && bindings.browserVars.has(objName))) {
					report(ln, "no-browser", "Browser, Electron, Chromium, and Playwright are forbidden in committed tests — use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
				}
				if (
					(objName === "Promise" && prop === "race") ||
					((objName === "globalThis" || objName === "window" || objName === "global") && (prop === "setTimeout" || prop === "setInterval")) ||
					prop === "sleep" ||
					(prop === "watch" &&
						((objName && bindings.fsNamespaces.has(objName)) ||
							(obj?.type === "MemberExpression" && memberPropName(obj) === "promises")))
				) {
					report(ln, "no-timers", "Timers, sleeps, polling, fs.watch, and Promise.race are forbidden in committed tests — inject a clock/pure function, or use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
				}
				if (prop && SPAWN_FNS.has(prop) && staticStringValue(node.arguments?.[0]) === "/bin/sh") {
					if (!hasAstWindowsGuard(node, ancestors, bindings)) {
						report(ln, "no-posix-shell", 'Non-portable POSIX /bin/sh usage without an explicit process.platform === "win32" guard — spawn process.execPath with inline JS or skip explicitly on win32 (TESTS.md).');
					}
				}
				if (!isTsxExempt && prop && READ_FILE_FNS.has(prop)) {
					const arg0 = node.arguments?.[0];
					if (arg0 && (exprContainsTsxLiteral(arg0) || exprReferencesVar(arg0, bindings.tsxPathVars))) {
						report(ln, "no-tsx-scrape", "Reading .tsx source files to assert JSX/DOM structure is forbidden outside desktop/test/renderer-security.test.ts (TESTS.md).");
					}
				}
				if (prop === "rmSync" && isRecursiveWithoutMaxRetries(node.arguments?.[1], bindings.objectInits)) {
					report(ln, "rm-sync-max-retries", "fs.rmSync with recursive: true must set maxRetries (e.g. { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) for Windows open-handle safety (TESTS.md).");
				}
			}
		}

		// 3. MemberExpression references to globalThis["setTimeout"] / _electron / chromium without direct call
		if (node.type === "MemberExpression" && overlapsAdded(node, starts, addedLines)) {
			const ln = offsetToLine(starts, node.start);
			const prop = memberPropName(node);
			const objName = node.object?.type === "Identifier" ? node.object.name : null;
			if (objName === "_electron" || objName === "chromium" || (objName && bindings.browserVars.has(objName))) {
				report(ln, "no-browser", "Browser, Electron, Chromium, and Playwright are forbidden in committed tests — use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
			}
			if ((objName === "globalThis" || objName === "window" || objName === "global") && (prop === "setTimeout" || prop === "setInterval")) {
				report(ln, "no-timers", "Timers, sleeps, polling, fs.watch, and Promise.race are forbidden in committed tests — inject a clock/pure function, or use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).");
			}
		}

		// 4. String or template literal containing POSIX shebang "#!/bin/sh" without explicit Windows guard
		if (
			((node.type === "Literal" && typeof node.value === "string" && /#!\/bin\/sh\b/.test(node.value)) ||
				(node.type === "TemplateElement" && /#!\/bin\/sh\b/.test(node.value?.cooked ?? node.value?.raw ?? ""))) &&
			overlapsAdded(node, starts, addedLines)
		) {
			if (!hasAstWindowsGuard(node, ancestors, bindings)) {
				report(
					offsetToLine(starts, node.start),
					"no-posix-shell",
					'Non-portable POSIX /bin/sh usage without an explicit process.platform === "win32" guard — spawn process.execPath with inline JS or skip explicitly on win32 (TESTS.md).',
				);
			}
		}
	});

	// 5. "No New Tests by Default" outside Tier 1 — exact AST test() count delta (enforced in --diff mode unless opted in)
	if (!tier1.has(file)) {
		const afterTests = countTestCalls(afterParsed.program, bindings.testVars);
		let beforeTests = 0;
		if (beforeContent) {
			const beforeParsed = parseSync(file, beforeContent);
			const beforeBindings = analyzeBindings(beforeParsed.program);
			beforeTests = countTestCalls(beforeParsed.program, beforeBindings.testVars);
		}
		const netNew = afterTests - beforeTests;
		if (netNew > 0) {
			const line = addedTestCallLines[0] ?? 1;
			if (mode === "diff" && !allowNewTests) {
				report(
					line,
					"no-new-tests",
					`Added ${netNew} new test(s) outside Tier 1 (TESTS.md: "No New Tests by Default"). For local verification, write throwaway tests in .scratch/ (gitignored) and delete them when done; otherwise move security invariants to a Tier 1 file or opt in via PR label "allow-new-tests" / ALLOW_NEW_TESTS=1 / --allow-new-tests.`,
				);
			} else if (mode === "staged" && !allowNewTests) {
				notes.push(`${file}:${line}: +${netNew} new test(s) outside Tier 1 — keep throwaway verification tests in .scratch/ (untracked, deleted when done), or add PR label "allow-new-tests" in CI.`);
			}
		}
	}

	return { errors, warnings, notes };
}

function parseArgs(argv) {
	let mode = null;
	let base = "origin/next";
	let allowNewTests = /^(?:1|true|yes)$/i.test(String(process.env.ALLOW_NEW_TESTS ?? ""));

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--install-hooks") {
			mode = "install-hooks";
		} else if (arg === "--staged") {
			mode = "staged";
		} else if (arg === "--diff") {
			mode = "diff";
			if (argv[i + 1] && !argv[i + 1].startsWith("-")) {
				base = argv[++i];
			}
		} else if (arg.startsWith("--diff=")) {
			mode = "diff";
			base = arg.slice("--diff=".length) || "origin/next";
		} else if (arg === "--allow-new-tests") {
			allowNewTests = true;
		} else {
			console.error(`Unknown argument: ${arg}`);
			console.error("Usage: node scripts/check-tests.mjs (--staged | --diff [base] | --install-hooks) [--allow-new-tests]");
			process.exit(2);
		}
	}

	if (!mode) {
		console.error("Usage: node scripts/check-tests.mjs (--staged | --diff [base] | --install-hooks) [--allow-new-tests]");
		process.exit(2);
	}
	return { mode, base, allowNewTests };
}

function main() {
	const { mode, base, allowNewTests } = parseArgs(process.argv.slice(2));
	if (mode === "install-hooks") {
		process.exitCode = installHooks();
		return;
	}

	let diffText = "";
	let changedNamesText = "";
	let baseRef = "HEAD";
	if (mode === "staged") {
		changedNamesText = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR"]) ?? "";
		diffText = git(["diff", "--cached", "--unified=0", "--no-color", "--diff-filter=ACMR", "--", ...TEST_DIRS]) ?? "";
	} else {
		const mergeBase = git(["merge-base", base, "HEAD"], { allowFail: true })?.trim();
		baseRef = mergeBase || base;
		changedNamesText = git(["diff", "--name-only", "--diff-filter=ACMR", baseRef, "HEAD"]) ?? "";
		diffText = git(["diff", "--unified=0", "--no-color", "--diff-filter=ACMR", baseRef, "HEAD", "--", ...TEST_DIRS]) ?? "";
	}

	const allErrors = [];
	const allWarnings = [];
	const allNotes = [];

	// Block force-added .scratch/ files and stray *.test.* / *.spec.* files outside TEST_DIRS.
	for (const rawName of changedNamesText.split(/\r?\n/)) {
		const name = toPosix(rawName.trim());
		if (!name) continue;
		if (SCRATCH_PATH_RE.test(name)) {
			allErrors.push({
				file: name,
				line: 1,
				rule: "no-scratch-committed",
				message: "Throwaway files under .scratch/ must never be committed or pushed — run them locally and delete them when done (TESTS.md).",
			});
		} else if (STRAY_TEST_RE.test(name) && !isCheckedTestFile(name)) {
			allErrors.push({
				file: name,
				line: 1,
				rule: "no-stray-tests",
				message: "Test file outside official test directories — put throwaway verification tests in .scratch/ (gitignored) and delete them when done (TESTS.md).",
			});
		}
	}

	const hunks = parseUnifiedDiff(diffText);
	if (hunks.size === 0 && allErrors.length === 0) {
		process.exitCode = 0;
		return;
	}

	if (hunks.size > 0) {
		const { parseSync } = loadOxcParser();
		const tier1 = loadTier1Files();

		for (const [file, hunk] of hunks) {
			const afterRef = mode === "staged" ? `:0:${file}` : `HEAD:${file}`;
			const afterContent = git(["show", afterRef], { allowFail: true }) ?? "";
			const beforeContent = git(["show", `${baseRef}:${hunk.oldFile}`], { allowFail: true }) ?? "";
			const { errors, warnings, notes } = checkFile({
				file,
				addedLines: hunk.addedLines,
				beforeContent,
				afterContent,
				mode,
				allowNewTests,
				tier1,
				parseSync,
			});
			allErrors.push(...errors);
			allWarnings.push(...warnings);
			allNotes.push(...notes);
		}
	}

	for (const note of allNotes) console.log(`note: ${note}`);
	for (const warn of allWarnings) console.warn(`warn: ${warn}`);

	if (allErrors.length > 0) {
		console.error(`\nTESTS.md policy check failed (${allErrors.length} violation${allErrors.length === 1 ? "" : "s"}):\n`);
		for (const err of allErrors) {
			console.error(`  ${err.file}:${err.line} [${err.rule}] ${err.message}`);
		}
		console.error("\nSee TESTS.md for the test policy.");
		process.exitCode = 1;
		return;
	}

	process.exitCode = 0;
}

main();
