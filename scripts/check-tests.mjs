// Mechanically enforces TESTS.md on added lines in test files (zero external dependencies).
//   node scripts/check-tests.mjs --staged                  pre-commit hook (forbidden patterns + 500-line cap)
//   node scripts/check-tests.mjs --diff [origin/next]      CI / local PR check (+ "No New Tests by Default")
//   node scripts/check-tests.mjs --install-hooks           configure git core.hooksPath=.githooks (safe in CI)
//
// Opt-in for explicitly requested new tests outside Tier 1 (only lifts no-new-tests, never forbidden patterns):
//   ALLOW_NEW_TESTS=1 or --allow-new-tests (wired in CI from the PR label "allow-new-tests").
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const TEST_DIRS = ["test", "desktop/test", "web/test", "web/relay/test", "mobile/test"];
const TEST_FILE_RE = /\.(?:[cm]?[jt]s|tsx)$/;
const SCRATCH_PATH_RE = /(?:^|\/)\.scratch(?:\/|$)/;
const STRAY_TEST_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const MAX_LINES = 500;
const TSX_SCRAPE_EXEMPT = new Set(["desktop/test/renderer-security.test.ts"]);

function toPosix(file) {
	return file.replace(/\\/g, "/");
}

function isCheckedTestFile(file) {
	const norm = toPosix(file);
	return TEST_FILE_RE.test(norm) && TEST_DIRS.some((dir) => norm.startsWith(`${dir}/`));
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

/**
 * Strip JS/TS line and block comments while preserving exact line count and string/template/regex
 * literals so patterns never false-positive on comments or break on regexes like /https?:\/\//.
 */
function stripCommentsKeepLines(source) {
	const out = [];
	const len = source.length;
	let i = 0;
	let state = "code"; // "code" | "single" | "double" | "template" | "regex" | "line" | "block"
	let inRegexClass = false;
	const templateBraces = [];
	let prevToken = ""; // last non-whitespace punctuation or keyword in code state

	const REGEX_PREV_PUNCT = new Set(["", "(", "[", "{", ",", ";", ":", "=", "!", "?", "&", "|", "^", "~", "+", "-", "*", "%", "<", ">"]);
	const REGEX_PREV_KW = new Set(["return", "throw", "case", "typeof", "void", "delete", "in", "instanceof", "new", "of", "await", "yield"]);

	while (i < len) {
		const ch = source[i];
		const next = i + 1 < len ? source[i + 1] : "";

		if (state === "line") {
			if (ch === "\n") {
				out.push("\n");
				state = "code";
			} else if (ch !== "\r") {
				out.push(" ");
			}
			i++;
			continue;
		}
		if (state === "block") {
			if (ch === "*" && next === "/") {
				out.push("  ");
				state = "code";
				i += 2;
				continue;
			}
			out.push(ch === "\n" ? "\n" : ch === "\r" ? "" : " ");
			i++;
			continue;
		}
		if (state === "single" || state === "double") {
			const quote = state === "single" ? "'" : '"';
			if (ch === "\\" && next) {
				out.push(ch, next);
				i += 2;
				continue;
			}
			out.push(ch);
			if (ch === quote || ch === "\n") {
				state = "code";
				prevToken = "lit";
			}
			i++;
			continue;
		}
		if (state === "template") {
			if (ch === "\\" && next) {
				out.push(ch, next);
				i += 2;
				continue;
			}
			if (ch === "$" && next === "{") {
				out.push("${");
				templateBraces.push(0);
				state = "code";
				prevToken = "{";
				i += 2;
				continue;
			}
			out.push(ch);
			if (ch === "`") {
				state = "code";
				prevToken = "lit";
			}
			i++;
			continue;
		}
		if (state === "regex") {
			if (ch === "\\" && next && next !== "\n") {
				out.push(ch, next);
				i += 2;
				continue;
			}
			out.push(ch);
			if (ch === "[") inRegexClass = true;
			else if (ch === "]") inRegexClass = false;
			else if ((ch === "/" && !inRegexClass) || ch === "\n") {
				state = "code";
				inRegexClass = false;
				prevToken = "lit";
			}
			i++;
			continue;
		}

		// state === "code"
		if (ch === "/" && next === "/") {
			out.push("  ");
			state = "line";
			i += 2;
			continue;
		}
		if (ch === "/" && next === "*") {
			out.push("  ");
			state = "block";
			i += 2;
			continue;
		}
		if (ch === "'") {
			out.push(ch);
			state = "single";
			i++;
			continue;
		}
		if (ch === '"') {
			out.push(ch);
			state = "double";
			i++;
			continue;
		}
		if (ch === "`") {
			out.push(ch);
			state = "template";
			i++;
			continue;
		}
		if (ch === "/" && (REGEX_PREV_PUNCT.has(prevToken) || REGEX_PREV_KW.has(prevToken))) {
			out.push(ch);
			state = "regex";
			inRegexClass = false;
			i++;
			continue;
		}
		if (templateBraces.length > 0) {
			if (ch === "{") templateBraces[templateBraces.length - 1]++;
			else if (ch === "}") {
				if (templateBraces[templateBraces.length - 1] === 0) {
					templateBraces.pop();
					out.push(ch);
					state = "template";
					i++;
					continue;
				}
				templateBraces[templateBraces.length - 1]--;
			}
		}

		if (/[A-Za-z_$]/.test(ch)) {
			let j = i + 1;
			while (j < len && /[\w$]/.test(source[j])) j++;
			const word = source.slice(i, j);
			out.push(word);
			prevToken = word;
			i = j;
			continue;
		}
		if (!/\s/.test(ch)) {
			prevToken = ch;
		}
		out.push(ch);
		i++;
	}
	return out.join("");
}

/** Parse `git diff --unified=0` into per-file added and removed line lists (1-based line numbers). */
function parseUnifiedDiff(diffText) {
	const files = new Map();
	let current = null;
	let pendingOldFile = null;
	let newLine = 0;
	let oldLine = 0;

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
					current = { oldFile: pendingOldFile ?? filePath, added: [], removed: [] };
					files.set(filePath, current);
				} else {
					current = null;
				}
			}
			continue;
		}
		if (!current) continue;
		if (rawLine.startsWith("@@ ")) {
			const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(rawLine);
			if (match) {
				oldLine = Number(match[1]);
				newLine = Number(match[2]);
			}
			continue;
		}
		if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
			current.added.push({ line: newLine, text: rawLine.slice(1) });
			newLine++;
		} else if (rawLine.startsWith("-") && !rawLine.startsWith("---")) {
			current.removed.push({ line: oldLine, text: rawLine.slice(1) });
			oldLine++;
		}
	}
	return files;
}

/** Extract a balanced `(...)` call starting at `openIdx` on `lines[startLineIdx]` (up to 12 lines). */
function extractParenCall(lines, startLineIdx, openIdx) {
	let depth = 0;
	let quote = "";
	let out = "";
	const limit = Math.min(lines.length, startLineIdx + 12);
	for (let li = startLineIdx; li < limit; li++) {
		const text = lines[li];
		let i = li === startLineIdx ? openIdx : 0;
		for (; i < text.length; i++) {
			const ch = text[i];
			out += ch;
			if (quote) {
				if (ch === "\\" && i + 1 < text.length) {
					out += text[++i];
				} else if (ch === quote) {
					quote = "";
				}
				continue;
			}
			if (ch === "'" || ch === '"' || ch === "`") {
				quote = ch;
				continue;
			}
			if (ch === "(") depth++;
			else if (ch === ")") {
				depth--;
				if (depth === 0) return out;
			}
		}
		out += "\n";
	}
	return out;
}

const WIN32_GUARD_RE = /\bprocess\s*\.\s*platform\s*[!=]==?\s*["']win32["']/;
const TEST_DECL_RE = /(?:^|[^.\w$])(?:test(?:\.(?:skip|only|todo))?|it(?:\.(?:skip|only|todo))?)\s*\(/;
const FUNC_TEST_RE = /\bfunction\s+(?:test|it)\s*\(/;

function isTestDeclaration(strippedLine) {
	return TEST_DECL_RE.test(strippedLine) && !FUNC_TEST_RE.test(strippedLine);
}

function findWin32Aliases(strippedLines) {
	const aliases = [];
	for (const line of strippedLines) {
		const m = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;]*\bprocess\s*\.\s*platform\s*[!=]==?\s*["']win32["']/.exec(line);
		if (m) aliases.push(m[1]);
	}
	return aliases;
}

function mentionsWinGuard(text, aliases) {
	if (WIN32_GUARD_RE.test(text)) return true;
	for (const name of aliases) {
		if (new RegExp(`\\b${name}\\b`).test(text)) return true;
	}
	return false;
}

/** True if the line has an explicit process.platform === "win32" guard nearby or on its enclosing test(). */
function hasWindowsGuard(strippedLines, lineIdx, aliases) {
	if (mentionsWinGuard(strippedLines[lineIdx], aliases)) return true;
	// Nearby guard (if/ternary/skip right above).
	for (let i = lineIdx - 1; i >= Math.max(0, lineIdx - 8); i--) {
		const l = strippedLines[i];
		if (/^\}\);\s*$/.test(l)) break;
		if (mentionsWinGuard(l, aliases)) return true;
	}
	// Enclosing test()/describe() signature (e.g. `test("...", { skip: process.platform === "win32" && "..." }, ...)`).
	for (let i = lineIdx - 1; i >= 0; i--) {
		const l = strippedLines[i];
		if (/^\s*(?:await\s+)?(?:test|describe|it)(?:\.\w+)?\s*\(/.test(l)) {
			const header = strippedLines.slice(i, Math.min(strippedLines.length, i + 4)).join("\n");
			return mentionsWinGuard(header, aliases);
		}
	}
	return false;
}

function findTsxPathVars(strippedLines) {
	const vars = new Set();
	for (const line of strippedLines) {
		const m = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=([^\n;]+)/.exec(line);
		if (m && /\.tsx["'`]/.test(m[2])) vars.add(m[1]);
	}
	return vars;
}

function checkFile({ file, hunk, beforeContent, afterContent, mode, allowNewTests, tier1 }) {
	const errors = [];
	const warnings = [];
	const notes = [];

	const beforeLines = countLines(beforeContent);
	const afterLines = countLines(afterContent);
	if (beforeLines <= MAX_LINES && afterLines > MAX_LINES) {
		errors.push({
			file,
			line: afterLines,
			rule: "max-file-lines",
			message: `Test file grew past ${MAX_LINES} lines (${beforeLines} -> ${afterLines} lines). Keep test files concise (<= ${MAX_LINES} lines, TESTS.md).`,
		});
	} else if (beforeLines > MAX_LINES && afterLines > beforeLines) {
		warnings.push(`${file}: already over ${MAX_LINES} lines and grew (${beforeLines} -> ${afterLines}); prefer splitting.`);
	}

	const afterStripped = stripCommentsKeepLines(afterContent).split(/\r?\n/);
	const beforeStripped = beforeContent ? stripCommentsKeepLines(beforeContent).split(/\r?\n/) : [];
	const winAliases = findWin32Aliases(afterStripped);
	const tsxVars = TSX_SCRAPE_EXEMPT.has(file) ? new Set() : findTsxPathVars(afterStripped);

	const addedTestLines = [];

	for (const entry of hunk.added) {
		const idx = entry.line - 1;
		const code = afterStripped[idx] ?? entry.text;

		// 1. Browser / Electron / Playwright
		if (/\b(?:playwright-core|playwright|_electron|chromium)\b/.test(code)) {
			errors.push({
				file,
				line: entry.line,
				rule: "no-browser",
				message: "Browser, Electron, Chromium, and Playwright are forbidden in committed tests — use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).",
			});
		}

		// 2. Timers / races / polling
		if (
			/\bsetTimeout\b/.test(code) ||
			/\bsetInterval\b/.test(code) ||
			/\bPromise\s*\.\s*race\b/.test(code) ||
			/\b(?:fs|fsPromises|promises)\s*\.\s*watch\b/.test(code) ||
			/\bimport\s*\{[^}]*\bwatch\b[^}]*\}\s*from\s*["']node:fs(?:\/promises)?["']/.test(code) ||
			/["']node:timers(?:\/promises)?["']/.test(code) ||
			/\bsleep\s*\(/.test(code)
		) {
			errors.push({
				file,
				line: entry.line,
				rule: "no-timers",
				message: "Timers, sleeps, polling, fs.watch, and Promise.race are forbidden in committed tests — inject a clock/pure function, or use throwaway scripts in .scratch/ (gitignored, deleted when done) for local verification (TESTS.md).",
			});
		}

		// 3. Non-portable POSIX shell commands without explicit Windows guard
		let posixHit = /#!\/bin\/sh\b/.test(code);
		if (!posixHit) {
			const spawnRe = /\b(?:spawn|spawnSync|execFile|execFileSync)\s*\(/g;
			let spawnMatch;
			while ((spawnMatch = spawnRe.exec(code)) !== null) {
				const call = extractParenCall(afterStripped, idx, spawnMatch.index + spawnMatch[0].length - 1);
				if (/^\(\s*["'`]\/bin\/sh["'`]/.test(call)) {
					posixHit = true;
					break;
				}
			}
		}
		if (posixHit && !hasWindowsGuard(afterStripped, idx, winAliases)) {
			errors.push({
				file,
				line: entry.line,
				rule: "no-posix-shell",
				message: 'Non-portable POSIX /bin/sh usage without an explicit process.platform === "win32" guard — spawn process.execPath with inline JS or skip explicitly on win32 (TESTS.md).',
			});
		}

		// 4. DOM / .tsx source scraping outside desktop/test/renderer-security.test.ts
		if (!TSX_SCRAPE_EXEMPT.has(file)) {
			const readRe = /\breadFile(?:Sync)?\s*\(/g;
			let readMatch;
			while ((readMatch = readRe.exec(code)) !== null) {
				const call = extractParenCall(afterStripped, idx, readMatch.index + readMatch[0].length - 1);
				const firstArg = /^\(\s*([A-Za-z_$][\w$]*)\s*[,)]/.exec(call)?.[1];
				if (/\.tsx["'`]/.test(call) || (firstArg && tsxVars.has(firstArg))) {
					errors.push({
						file,
						line: entry.line,
						rule: "no-tsx-scrape",
						message: "Reading .tsx source files to assert JSX/DOM structure is forbidden outside desktop/test/renderer-security.test.ts (TESTS.md).",
					});
					break;
				}
			}
		}

		// 5. fs.rmSync on recursive temp folder without maxRetries
		const rmRe = /\brmSync\s*\(/g;
		let rmMatch;
		while ((rmMatch = rmRe.exec(code)) !== null) {
			const call = extractParenCall(afterStripped, idx, rmMatch.index + rmMatch[0].length - 1);
			if (/\brecursive\s*:\s*true\b/.test(call) && !/\bmaxRetries\b/.test(call)) {
				errors.push({
					file,
					line: entry.line,
					rule: "rm-sync-max-retries",
					message: "fs.rmSync with recursive: true must set maxRetries (e.g. { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) for Windows open-handle safety (TESTS.md).",
				});
			}
		}

		// Track test() declarations for "No New Tests by Default"
		if (isTestDeclaration(code)) {
			addedTestLines.push(entry.line);
		}
	}

	// 6. "No New Tests by Default" outside Tier 1 (enforced in --diff mode unless opted in)
	if (!tier1.has(file) && addedTestLines.length > 0) {
		let removedTests = 0;
		for (const entry of hunk.removed) {
			const code = beforeStripped[entry.line - 1] ?? entry.text;
			if (isTestDeclaration(code)) removedTests++;
		}
		const netNew = addedTestLines.length - removedTests;
		if (netNew > 0) {
			if (mode === "diff" && !allowNewTests) {
				errors.push({
					file,
					line: addedTestLines[0],
					rule: "no-new-tests",
					message: `Added ${netNew} new test(s) outside Tier 1 (TESTS.md: "No New Tests by Default"). For local verification, write throwaway tests in .scratch/ (gitignored) and delete them when done; otherwise move security invariants to a Tier 1 file or opt in via PR label "allow-new-tests" / ALLOW_NEW_TESTS=1 / --allow-new-tests.`,
				});
			} else if (mode === "staged" && !allowNewTests) {
				notes.push(`${file}:${addedTestLines[0]}: +${netNew} new test(s) outside Tier 1 — keep throwaway verification tests in .scratch/ (untracked, deleted when done), or add PR label "allow-new-tests" in CI.`);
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

	const tier1 = loadTier1Files();

	for (const [file, hunk] of hunks) {
		const afterRef = mode === "staged" ? `:0:${file}` : `HEAD:${file}`;
		const afterContent = git(["show", afterRef], { allowFail: true }) ?? "";
		const beforeContent = git(["show", `${baseRef}:${hunk.oldFile}`], { allowFail: true }) ?? "";
		const { errors, warnings, notes } = checkFile({
			file,
			hunk,
			beforeContent,
			afterContent,
			mode,
			allowNewTests,
			tier1,
		});
		allErrors.push(...errors);
		allWarnings.push(...warnings);
		allNotes.push(...notes);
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
