// Mechanically enforces TESTS.md at the file/git level (zero external dependencies, cross-platform).
//   node scripts/check-tests.mjs --staged                  pre-commit hook
//   node scripts/check-tests.mjs --diff [origin/next]      CI / local PR gate (+ "No New Tests by Default")
//   node scripts/check-tests.mjs --install-hooks           configure git core.hooksPath=.githooks (safe in CI)
//
// Opt-in for explicitly requested new tests outside Tier 1:
//   ALLOW_NEW_TESTS=1 or --allow-new-tests (wired in CI from the PR label "allow-new-tests").
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const TEST_DIRS = ["test", "desktop/test", "web/test", "web/relay/test", "mobile/test"];
const TEST_FILE_RE = /\.(?:[cm]?[jt]s|tsx)$/;
const SCRATCH_RE = /(?:^|\/)\.scratch(?:\/|$)/;
const STRAY_TEST_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const MAX_LINES = 500;

const toPosix = (p) => p.replace(/\\/g, "/");
const isTestFile = (p) => TEST_FILE_RE.test(p) && TEST_DIRS.some((d) => p.startsWith(`${d}/`));
const lineCount = (s) => (s ? s.replace(/\r?\n$/, "").split(/\r?\n/).length : 0);

function git(args, allowFail = false) {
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
	if ((ci && ci !== "0" && ci !== "false") || !fs.existsSync(path.join(root, ".git"))) return 0;
	try {
		const current = git(["config", "--local", "--get", "core.hooksPath"], true)?.trim() ?? "";
		if (!current) git(["config", "--local", "core.hooksPath", ".githooks"], true);
	} catch {
		// Never break npm install/ci if git is unavailable or .git is read-only.
	}
	return 0;
}

/** Tier 1 files: every test path in package.json scripts["test:rules"] + desktop renderer security. */
function loadTier1() {
	const set = new Set(["desktop/test/renderer-security.test.ts"]);
	try {
		const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
		for (const raw of String(pkg?.scripts?.["test:rules"] ?? "").split(/\s+/)) {
			const token = toPosix(raw.replace(/^["']|["']$/g, ""));
			if (isTestFile(token)) set.add(token);
		}
	} catch {}
	return set;
}

function parseArgs(argv) {
	let mode = null;
	let base = "origin/next";
	let allowNewTests = /^(?:1|true|yes)$/i.test(String(process.env.ALLOW_NEW_TESTS ?? ""));
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === "--install-hooks") mode = "install-hooks";
		else if (a === "--staged") mode = "staged";
		else if (a === "--diff") {
			mode = "diff";
			if (argv[i + 1] && !argv[i + 1].startsWith("-")) base = argv[++i];
		} else if (a.startsWith("--diff=")) {
			mode = "diff";
			base = a.slice("--diff=".length) || "origin/next";
		} else if (a === "--allow-new-tests") {
			allowNewTests = true;
		} else {
			console.error(`Unknown argument: ${a}\nUsage: node scripts/check-tests.mjs (--staged | --diff [base] | --install-hooks) [--allow-new-tests]`);
			process.exit(2);
		}
	}
	if (!mode) {
		console.error("Usage: node scripts/check-tests.mjs (--staged | --diff [base] | --install-hooks) [--allow-new-tests]");
		process.exit(2);
	}
	return { mode, base, allowNewTests };
}

const { mode, base, allowNewTests } = parseArgs(process.argv.slice(2));
if (mode === "install-hooks") {
	process.exitCode = installHooks();
	process.exit();
}

const baseRef = mode === "staged" ? "HEAD" : git(["merge-base", base, "HEAD"], true)?.trim() || base;
const rawStatus =
	mode === "staged"
		? git(["diff", "--cached", "--name-status", "--diff-filter=ACMR"]) ?? ""
		: git(["diff", "--name-status", "--diff-filter=ACMR", baseRef, "HEAD"]) ?? "";

const tier1 = loadTier1();
const errors = [];
const notes = [];

for (const line of rawStatus.split(/\r?\n/)) {
	if (!line) continue;
	const parts = line.split("\t");
	const status = parts[0][0];
	const oldFile = toPosix(parts[1]);
	const file = toPosix(status === "R" || status === "C" ? parts[2] : parts[1]);

	if (SCRATCH_RE.test(file)) {
		errors.push(`${file} [no-scratch-committed] Throwaway files under .scratch/ must never be committed or pushed — run them locally and delete them when done (TESTS.md).`);
		continue;
	}
	if (STRAY_TEST_RE.test(file) && !isTestFile(file)) {
		errors.push(`${file} [no-stray-tests] Test file outside official test directories — put throwaway verification tests in .scratch/ (gitignored) and delete them when done (TESTS.md).`);
		continue;
	}
	if (!isTestFile(file)) continue;

	const isNew = status === "A" || status === "C";
	const afterLines = lineCount(git(["show", mode === "staged" ? `:0:${file}` : `HEAD:${file}`], true) ?? "");
	const beforeLines = isNew ? 0 : lineCount(git(["show", `${baseRef}:${oldFile}`], true) ?? "");

	if (beforeLines <= MAX_LINES && afterLines > MAX_LINES) {
		errors.push(`${file} [max-file-lines] Test file grew past ${MAX_LINES} lines (${beforeLines} -> ${afterLines}). Keep test files concise (<= ${MAX_LINES} lines, TESTS.md).`);
	}

	if (!tier1.has(file) && (isNew || afterLines > beforeLines)) {
		const why = isNew ? `new test file (${afterLines} lines)` : `grew (${beforeLines} -> ${afterLines} lines)`;
		if (mode === "diff" && !allowNewTests) {
			errors.push(`${file} [no-new-tests] ${why} outside Tier 1 (TESTS.md: "No New Tests by Default"). Keep throwaway tests in .scratch/ (deleted when done), move security invariants to Tier 1, or add PR label "allow-new-tests" / ALLOW_NEW_TESTS=1.`);
		} else if (mode === "staged" && !allowNewTests) {
			notes.push(`${file}: ${why} outside Tier 1 — keep throwaway tests in .scratch/ (untracked, deleted when done), or add PR label "allow-new-tests" in CI.`);
		}
	}
}

for (const n of notes) console.log(`note: ${n}`);
if (errors.length > 0) {
	console.error(`\nTESTS.md policy check failed (${errors.length} violation${errors.length === 1 ? "" : "s"}):\n`);
	for (const e of errors) console.error(`  ${e}`);
	console.error("\nSee TESTS.md for the test policy.");
	process.exitCode = 1;
}
