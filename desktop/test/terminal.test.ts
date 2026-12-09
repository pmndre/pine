// The owner's terminal beside a conversation (electron/terminal.ts) and what an answer's Run button
// may type into it (src/runnable.ts). Without a window: a real pseudo-terminal with /bin/sh (bash
// and zsh where they are installed; PowerShell on Windows), in a folder of the test's own.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { MarkReader, withHooks } from "../electron/shell-hooks.ts";
import { ownShell, type RunReport, shellEnv, shellKeeps, startIn, Terminals } from "../electron/terminal.ts";
import { runnable } from "../src/runnable.ts";

/** The tests that type POSIX shell into the terminal: a POSIX shell there is not, on Windows. */
const posix = process.platform === "win32" ? "Windows has no /bin/sh: PowerShell is tested below" : false;

function world(shell = "/bin/sh", stillRunningMs = 400) {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-terminal-")));
	const out = new Map<string, string>();
	const ended = new Map<string, number>();
	const runs: Array<RunReport & { id: string }> = [];
	// What a terminal answers by itself: PowerShell asks where the cursor is (DSR, ESC [6n) and waits
	// for the answer, which xterm.js gives in the app. Here nothing draws, so the cursor is at the top.
	const terms: Terminals = new Terminals({ data: (id, data) => (out.set(id, (out.get(id) ?? "") + data), data.split("\x1b[6n").slice(1).forEach(() => terms.write(id, "\x1b[1;1R"))), exit: (id, code) => ended.set(id, code), run: (id, r) => runs.push({ id, ...r }) }, { env: async () => ({ ...process.env, HOME: dir, PS1: "$ " }), hooks: path.join(dir, ".hooks"), shell: [shell], stillRunningMs });
	const until = async (what: () => boolean, ms = 5000) => {
		// (GitHub's runners are slower than a desk: PINE_TEST_PATIENCE there.)
		const end = Date.now() + ms * Math.max(1, Number(process.env.PINE_TEST_PATIENCE) || 1);
		while (!what()) {
			if (Date.now() > end) throw new Error(`waited in vain; the terminal says: ${JSON.stringify([...out])}`);
			await new Promise((r) => setTimeout(r, 20));
		}
	};
	return { dir, out, ended, runs, terms, until, done: () => (terms.closeAll(), fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })) };
}

test("terminal: a shell starts in the folder it is given, runs what is typed, and is handed back with what it printed", { skip: posix }, async () => {
	const w = world();
	try {
		const first = await w.terms.open("main:okapi", w.dir, 80, 24);
		assert.equal(first.fresh, true);
		assert.equal(first.cwd, w.dir);
		w.terms.write("main:okapi", "pwd; echo done-$((40+2))\r");
		await w.until(() => /done-42/.test(w.out.get("main:okapi") ?? ""));
		assert.match(w.out.get("main:okapi")!, new RegExp(w.dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
		// Opened again (the panel drawn again), it is the same shell, with what it printed so far.
		const again = await w.terms.open("main:okapi", "/", 100, 30);
		assert.equal(again.fresh, false);
		assert.equal(again.cwd, w.dir);
		assert.match(again.kept, /done-42/);
		// Another conversation has a shell of its own.
		assert.equal((await w.terms.open("main:other", w.dir, 80, 24)).fresh, true);
		assert.equal(w.terms.has("main:okapi") && w.terms.has("main:other"), true);
	} finally {
		w.done();
	}
});

test("terminal: a shell that ends says so; one that is closed does not, and its name starts a new one", { skip: posix }, async () => {
	const w = world();
	try {
		await w.terms.open("a:1", w.dir, 80, 24);
		w.terms.write("a:1", "exit 3\r");
		await w.until(() => w.ended.has("a:1"));
		assert.equal(w.ended.get("a:1"), 3);
		assert.equal(w.terms.has("a:1"), false);
		await w.terms.open("a:2", w.dir, 80, 24);
		w.terms.close("a:2");
		await new Promise((r) => setTimeout(r, 200));
		assert.equal(w.ended.has("a:2"), false);
		assert.equal((await w.terms.open("a:2", w.dir, 80, 24)).fresh, true);
	} finally {
		w.done();
	}
});

test("terminal: a name that is not a conversation's, a folder that is not one, and the app's own variables are refused", { skip: posix }, async () => {
	const w = world();
	try {
		// Refused for its name (whatever the refusal's words), and no shell was started under it.
		await assert.rejects(w.terms.open("../x y", w.dir, 80, 24), /name/i);
		assert.equal(w.terms.has("../x y"), false);
		assert.equal(startIn(path.join(w.dir, "missing")), os.homedir());
		assert.equal(startIn("relative/path"), os.homedir());
		assert.equal(startIn(w.dir), w.dir);
		const env = shellEnv({ PATH: "/usr/bin", ELECTRON_RUN_AS_NODE: "1", PINE_DESKTOP_DATA: "/x", NODE_OPTIONS: "--inspect", HOME: "/h" });
		assert.deepEqual([env.PATH, env.HOME, env.TERM], ["/usr/bin", "/h", "xterm-256color"]);
		assert.equal("ELECTRON_RUN_AS_NODE" in env || "PINE_DESKTOP_DATA" in env || "NODE_OPTIONS" in env, false);
	} finally {
		w.done();
	}
});

test("runnable: a block is run as it is shown, and one that holds what does not show is refused", () => {
	assert.deepEqual(runnable("npm test\n"), { ok: true, text: "npm test" });
	assert.deepEqual(runnable("cd x\r\nls\n\n"), { ok: true, text: "cd x\nls" });
	assert.deepEqual(runnable("for f in *; do\n\techo $f\ndone"), { ok: true, text: "for f in *; do\n\techo $f\ndone" });
	assert.deepEqual(runnable("echo héllo 🌲"), { ok: true, text: "echo héllo 🌲" });
	assert.equal(runnable("  \n").ok, false);
	// An escape sequence, a lone carriage return (which would run what is before it), a backspace, a
	// direction override, a joiner of no width, a line separator and a tag character.
	for (const hidden of ["\x1b[2K", "\r", "\b", "\u202E", "\u200B", "\u2028", "\u{E0041}", "\x00", "\u0085"]) {
		const r = runnable(`echo safe${hidden}rm -rf ~`);
		assert.equal(r.ok, false, JSON.stringify(hidden));
		// The refusal names the character that would not show, by its code point: that is what the owner is told to look for.
		const point = `U+${hidden.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;
		assert.ok((r as { why: string }).why.includes(point), `${JSON.stringify(hidden)} is named as ${point}: ${(r as { why: string }).why}`);
	}
});

for (const shell of ["/bin/bash", "/bin/zsh"].filter((s) => fs.existsSync(s))) {
	const name = path.basename(shell);
	test(`terminal (${name}): a block run with its button says when it has ended, how, and what it printed`, async () => {
		const w = world(shell);
		try {
			await w.terms.open("main:c", w.dir, 80, 24);
			assert.deepEqual(await w.terms.run("main:c", "echo one-$((40+2))\nls /nowhere-at-all\n"), { reports: true });
			await w.until(() => w.runs.length > 0);
			const [r] = w.runs;
			assert.equal(r.state, "ended");
			assert.notEqual(r.code, 0, "the last command of the block failed");
			assert.match(r.output, /one-42/);
			assert.match(r.output, /nowhere-at-all/);
			assert.equal(r.command, "echo one-$((40+2))\nls /nowhere-at-all");
			// What the owner types is theirs: it is not reported.
			w.terms.write("main:c", "echo by-hand\r");
			// The output's line, then the end of the command. (Its echo may be redrawn in pieces as it is typed: zsh on a slow machine.)
			await w.until(() => /(\x07|\n)by-hand\r?\n[\s\S]*133;D/.test(w.out.get("main:c") ?? ""));
			await new Promise((res) => setTimeout(res, 500));
			assert.equal(w.runs.length, 1);
			// The history is the owner's, not in the folder of the hooks.
			if (name === "zsh") {
				await w.terms.run("main:c", "echo history-in-$HISTFILE");
				await w.until(() => w.runs.length === 2);
				assert.match(w.runs[1].output, new RegExp(`history-in-${w.dir}/\\.zsh_history`));
				w.runs.pop();
			}
			// One that succeeds says so.
			await w.terms.run("main:c", "true");
			await w.until(() => w.runs.length === 2);
			assert.equal(w.runs[1].code, 0);
		} finally {
			w.done();
		}
	});

	test(`terminal (${name}): a block that runs on is said to be running once, then ended when it is stopped; meanwhile the terminal takes no other block`, async () => {
		const w = world(shell);
		try {
			await w.terms.open("main:s", w.dir, 80, 24);
			await w.terms.run("main:s", "echo serving; sleep 30");
			await w.until(() => w.runs.length > 0);
			assert.equal(w.runs[0].state, "running");
			assert.match(w.runs[0].output, /serving/);
			await assert.rejects(w.terms.run("main:s", "echo another"), /busy/i);
			await new Promise((res) => setTimeout(res, 600));
			assert.equal(w.runs.length, 1, "said once");
			w.terms.write("main:s", "\x03");
			await w.until(() => w.runs.length === 2);
			assert.equal(w.runs[1].state, "ended");
			assert.equal(w.runs[1].code, 130);
		} finally {
			w.done();
		}
	});

	test(`terminal (${name}): stray OSC 10/11/12, CPR, and DA replies are dropped while idle and passed through when busy`, async () => {
		const w = world(shell, 5000);
		try {
			await w.terms.open("main:q", w.dir, 80, 24);
			await w.until(() => (w.out.get("main:q") ?? "").includes("\x1b]133;A\x07"));
			// Stray replies at an idle prompt must not leak into the command line before run().
			w.terms.write("main:q", "\x1b]10;rgb:ffff/ffff/ffff\x07");
			w.terms.write("main:q", "\x1b]11;rgb:1b1b/1e1e/2828\x07");
			w.terms.write("main:q", "\x1b]11;rgb:1b1b/1e1e/2828\x1b\\");
			w.terms.write("main:q", "\x1b]12;rgb:aaaa/bbbb/cccc\x07");
			w.terms.write("main:q", "\x1b[12;34R");
			w.terms.write("main:q", "\x1b[?62;22c");
			w.terms.write("main:q", "\x1b[>0;276;0c");
			await w.terms.run("main:q", "echo clean-run");
			await w.until(() => w.runs.some((r) => r.state === "ended"));
			assert.equal(w.runs[0].code, 0);
			assert.match(w.runs[0].output, /clean-run/);
			assert.doesNotMatch(w.runs[0].output, /rgb:|12;34R|62;22c/);

			// Mixed input at an idle prompt strips only the query replies and keeps user text.
			const afterFirst = (w.out.get("main:q") ?? "").length;
			w.terms.write("main:q", "\x1b]11;rgb:1111/2222/3333\x07\x1b[5;6Recho mixed-ok\r");
			await w.until(() => /mixed-ok[\s\S]*\x1b\]133;D;0\x07[\s\S]*\x1b\]133;A\x07/.test((w.out.get("main:q") ?? "").slice(afterFirst)));

			// While a command is running (busy), replies pass straight through to interactive TUIs.
			const beforeBusy = (w.out.get("main:q") ?? "").length;
			const reader = `'process.stdin.setRawMode(true);let s="";process.stdin.on("data",b=>{s+=b.toString();if(s.includes("END")){console.log("GOT:"+JSON.stringify(s));process.exit(0);}});console.log("READY");'`;
			await w.terms.run("main:q", `"${process.execPath}" -e ${reader}`);
			await w.until(() => (w.out.get("main:q") ?? "").slice(beforeBusy).includes("READY"));
			w.terms.write("main:q", "\x1b]11;rgb:1b1b/1e1e/2828\x07");
			w.terms.write("main:q", "\x1b[12;34R");
			w.terms.write("main:q", "\x1b[?62;22c");
			w.terms.write("main:q", "END");
			await w.until(() => w.runs.filter((r) => r.state === "ended").length === 2);
			const busyRun = w.runs.filter((r) => r.state === "ended")[1];
			assert.equal(busyRun.code, 0);
			assert.ok(busyRun.output.includes("\\u001b]11;rgb:1b1b/1e1e/2828\\u0007"), `expected OSC 11 reply in ${busyRun.output}`);
			assert.ok(busyRun.output.includes("\\u001b[12;34R"), `expected CPR reply in ${busyRun.output}`);
			assert.ok(busyRun.output.includes("\\u001b[?62;22c"), `expected DA reply in ${busyRun.output}`);
		} finally {
			w.done();
		}
	});
}

test("terminal: a shell without the hooks runs the block and says it will not report", { skip: posix }, async () => {
	const w = world("/bin/sh");
	try {
		await w.terms.open("main:p", w.dir, 80, 24);
		assert.deepEqual(await w.terms.run("main:p", "echo plain-ran"), { reports: false });
		await w.until(() => /plain-ran[\s\S]*plain-ran/.test(w.out.get("main:p") ?? ""));
		assert.equal(w.runs.length, 0);
	} finally {
		w.done();
	}
});

test("marks: read out of output however it is cut", () => {
	const r = new MarkReader();
	const text = "a\x1b]133;C\x07out\x1b]133;D;2\x07\x1b]0;title\x07b";
	const pieces = [...text].flatMap((ch) => r.read(ch));
	const marks = pieces.filter((p) => typeof p !== "string");
	assert.deepEqual(marks, [{ kind: "C", code: undefined }, { kind: "D", code: 2 }]);
	assert.equal(pieces.filter((p) => typeof p === "string").join(""), "aout\x1b]0;title\x07b");
});

test("marks: another integration's, with more after the code (WezTerm's aid), give the code", () => {
	assert.deepEqual(new MarkReader().read("\x1b]133;C;\x07\x1b]133;D;1;aid=4125891\x07\x1b]133;A;cl=m;aid=4125891\x07"), [{ kind: "C", code: undefined }, { kind: "D", code: 1 }, { kind: "A", code: undefined }]);
	// An ST-terminated mark (\x1b\\) split right between ESC and backslash must still parse as one mark.
	const splitSt = new MarkReader();
	assert.deepEqual(splitSt.read("out\x1b]133;D;0\x1b"), ["out"]);
	assert.deepEqual(splitSt.read("\\next"), [{ kind: "D", code: 0 }, "next"]);
});

// The owner's prompt marks after pine's hooks, as WezTerm's integration does in every login shell where its package is
// installed (/etc/profile.d/wezterm.sh), whatever the terminal: with the code and more after it, or with no code at all.
for (const [kind, mark] of [["WezTerm's D;<code>;aid=<pid>", "%{\\e]133;D;%?;aid=4125891\\a%}"], ["a bare D", "%{\\e]133;D\\a%}"]] as const) {
	test(`terminal (zsh): a block's code is known when the owner's prompt marks too, after pine (${kind})`, { skip: !fs.existsSync("/bin/zsh") && "no zsh" }, async () => {
		const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-terminal-")));
		fs.writeFileSync(path.join(dir, ".zshrc"), `PS1=$'${mark}$ '\n`);
		const runs: RunReport[] = [];
		// The owner's own shell (no shell named), so that it reads its startup files: those of the folder ZDOTDIR names. (WezTerm's
		// own, where it is installed, would mark too: here only the prompt above does.)
		const terms = new Terminals({ data: () => {}, exit: () => {}, run: (_id, r) => runs.push(r) }, { env: async () => ({ ...process.env, SHELL: "/bin/zsh", HOME: dir, ZDOTDIR: dir, WEZTERM_SHELL_SKIP_ALL: "1" }), hooks: path.join(dir, ".hooks"), stillRunningMs: 5000 });
		try {
			await terms.open("main:marks", dir, 80, 24);
			for (const [command, code] of [["false", 1], ["true", 0]] as const) {
				const before = runs.length;
				await terms.run("main:marks", command);
				for (let i = 0; i < 250 && !runs.slice(before).some((r) => r.state === "ended"); i++) await new Promise((r) => setTimeout(r, 20));
				assert.equal(runs.slice(before).find((r) => r.state === "ended")?.code, code, `${command}: ${JSON.stringify(runs.slice(before))}`);
			}
		} finally {
			terms.closeAll();
			fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
		}
	});
}

test("terminal (zsh): precmd emits 133;D with the command's exit code before user precmd hooks and 133;A after them", { skip: !fs.existsSync("/bin/zsh") && "no zsh" }, async () => {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-terminal-")));
	fs.writeFileSync(path.join(dir, ".zshrc"), "__user_precmd() { printf 'USER_PRECMD_DONE'; return 9; }\nprecmd_functions+=(__user_precmd)\nPS1='$ '\n");
	let out = "";
	const runs: RunReport[] = [];
	const terms = new Terminals(
		{ data: (_id, data) => (out += data), exit: () => {}, run: (_id, r) => runs.push(r) },
		{ env: async () => ({ ...process.env, SHELL: "/bin/zsh", HOME: dir, ZDOTDIR: dir, WEZTERM_SHELL_SKIP_ALL: "1" }), hooks: path.join(dir, ".hooks"), stillRunningMs: 5000 },
	);
	const until = async (what: () => boolean, ms = 5000) => {
		const end = Date.now() + ms * Math.max(1, Number(process.env.PINE_TEST_PATIENCE) || 1);
		while (!what()) {
			if (Date.now() > end) throw new Error(`waited in vain; output: ${JSON.stringify(out)}`);
			await new Promise((r) => setTimeout(r, 20));
		}
	};
	try {
		await terms.open("main:order", dir, 80, 24);
		await until(() => out.includes("\x1b]133;A\x07"));
		// On startup, user precmd hooks finish before 133;A signals prompt readiness.
		const firstUser = out.indexOf("USER_PRECMD_DONE");
		const firstA = out.indexOf("\x1b]133;A\x07");
		assert.ok(firstUser >= 0 && firstUser < firstA, `expected USER_PRECMD_DONE before first 133;A: ${JSON.stringify(out)}`);
		// After a command, 133;D;<exit code> comes first, then user precmd, then 133;A.
		const before = out.length;
		await terms.run("main:order", "(exit 7)");
		await until(() => runs.some((r) => r.state === "ended") && out.indexOf("\x1b]133;A\x07", before) >= 0);
		assert.equal(runs[0].code, 7);
		const tail = out.slice(before);
		const dAt = tail.indexOf("\x1b]133;D;7\x07");
		const userAt = tail.indexOf("USER_PRECMD_DONE", dAt);
		const aAt = tail.indexOf("\x1b]133;A\x07", userAt);
		assert.ok(dAt >= 0 && userAt > dAt && aAt > userAt, `expected 133;D;7 -> USER_PRECMD_DONE -> 133;A: ${JSON.stringify(tail)}`);
	} finally {
		terms.closeAll();
		fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	}
});

test("marks: where a prompt ends (PowerShell's B) is read and is no output", () => {
	const r = new MarkReader();
	const pieces = r.read("\x1b]133;D;0\x07\x1b]133;A\x07PS C:\\> \x1b]133;B\x07");
	assert.deepEqual(pieces.filter((p) => typeof p !== "string"), [{ kind: "D", code: 0 }, { kind: "A", code: undefined }, { kind: "B", code: undefined }]);
	assert.equal(pieces.filter((p) => typeof p === "string").join(""), "PS C:\\> ");
});

test("terminal: off a Mac the shell's Ctrl keys are the shell's while it has the keyboard, and the app's own chords stay the app's", () => {
	const ctrl = (code: string, more: { shift?: boolean; alt?: boolean; meta?: boolean } = {}) => ({ control: true, code, ...more });
	for (const platform of ["linux", "win32"]) {
		// Ctrl-W deletes a word, Ctrl-K the rest of the line, Ctrl-R searches, Ctrl-T, Ctrl-B, Ctrl-F and Ctrl-O are readline's: not the menu's.
		for (const code of ["KeyW", "KeyK", "KeyR", "KeyT", "KeyB", "KeyF", "KeyO", "KeyC", "KeyD", "BracketLeft", "Backslash"]) assert.equal(shellKeeps(ctrl(code), platform), true, `${platform} Ctrl+${code}`);
		// Copy and paste in a terminal there.
		assert.equal(shellKeeps(ctrl("KeyC", { shift: true }), platform), true);
		assert.equal(shellKeeps(ctrl("KeyV", { shift: true }), platform), true);
		// The app's chords: another tab, a tab by its number, the palette's Ctrl+Shift, the settings, the terminal's own key.
		for (const input of [ctrl("Tab"), ctrl("Digit1"), ctrl("KeyT", { shift: true }), ctrl("KeyB", { alt: true }), ctrl("Comma"), ctrl("Backquote"), { code: "KeyW" }, { meta: true, code: "KeyW" }]) assert.equal(shellKeeps(input, platform), false, `${platform} ${JSON.stringify(input)}`);
	}
	// On a Mac the app's key is ⌘: Ctrl is the shell's anyway, and nothing is taken from the menu.
	assert.equal(shellKeeps(ctrl("KeyW"), "darwin"), false);
});

test("terminal: the owner's own shell, for each system: $SHELL as a login shell, else the system's own, PowerShell on Windows", () => {
	// A shell is taken only when this computer has it, so what is said of /bin/sh can be asked where there is one.
	if (process.platform !== "win32") {
		assert.deepEqual(ownShell({ SHELL: "/bin/sh" }, "linux"), ["/bin/sh", "-l"]);
		assert.deepEqual(ownShell({ SHELL: "/bin/sh" }, "darwin"), ["/bin/sh", "-l"]);
		assert.deepEqual(ownShell({ SHELL: "/nowhere/fish" }, "darwin"), ["/bin/zsh", "-l"]);
		// Off a Mac with no $SHELL: the account's shell, which is a shell this computer has.
		const [linux, login] = ownShell({}, "linux");
		assert.equal(login, "-l");
		assert.ok(path.isAbsolute(linux));
	}
	// Windows: PowerShell 7 where it is on the PATH (named in any case), else the PowerShell every Windows has.
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-shell-")));
	try {
		assert.deepEqual(ownShell({ Path: dir }, "win32"), ["powershell.exe"]);
		fs.writeFileSync(path.join(dir, "pwsh.exe"), "");
		assert.deepEqual(ownShell({ Path: dir }, "win32"), [path.join(dir, "pwsh.exe")]);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("terminal: the hooks go to bash however it is named (Git Bash's bash.exe) and to PowerShell as its command; cmd.exe runs without", () => {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-hooks-")));
	try {
		const bash = withHooks("C:\\Program Files\\Git\\bin\\bash.exe", [], {}, dir);
		assert.equal(bash.marks, true);
		assert.equal(bash.args[0], "--rcfile");
		for (const name of ["pwsh.exe", "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "/usr/local/bin/pwsh"]) {
			const ps = withHooks(name, [], {}, dir, true);
			assert.equal(ps.marks, true, name);
			assert.deepEqual(ps.args.slice(0, 4), ["-NoLogo", "-NoProfile", "-NoExit", "-EncodedCommand"]);
			const script = Buffer.from(ps.args[4], "base64").toString("utf16le");
			assert.match(script, /function Global:prompt/);
			assert.match(script, /function Global:PSConsoleHostReadLine/);
			assert.match(script, /133;C/);
		}
		// The owner's profile is read where a test does not ask for none.
		assert.equal(withHooks("pwsh", [], {}, dir).args.includes("-NoProfile"), false);
		assert.equal(withHooks("C:\\Windows\\System32\\cmd.exe", [], {}, dir).marks, false);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

// PowerShell on Windows, and PowerShell 7 wherever it is installed (GitHub's Linux runners have it).
const pwsh = process.env.PATH?.split(path.delimiter).map((d) => path.join(d, "pwsh")).find((f) => fs.existsSync(f));
for (const shell of process.platform === "win32" ? ["powershell.exe"] : pwsh ? [pwsh] : []) {
	// On Windows under plain Node the pseudo-terminal blocks the whole process on GitHub's runner (the job stood still
	// until it was cancelled). The terminal there is tried in the packed app, which the pack job starts (scripts/smoke.mjs).
	test(`terminal (${path.basename(shell)}): a block run with its button says when it has ended, how, and what it printed`, { skip: process.platform === "win32" && "Windows' pseudo-terminal blocks a plain Node process on a runner; the packed app's smoke run tries the terminal there" }, async () => {
		// PowerShell's first commands take a while on a busy machine (each cmdlet is compiled the first time
		// it runs): what is tested here is the report at the end, so the notice of a block that runs on comes late.
		const w = world(shell, 15_000);
		try {
			await w.terms.open("main:ps", w.dir, 80, 24);
			assert.deepEqual(await w.terms.run("main:ps", `Write-Output "one-$(40+2)"; ${process.platform === "win32" ? "cmd /c exit 3" : "sh -c 'exit 3'"}`), { reports: true });
			await w.until(() => w.runs.length > 0, 20_000);
			const [r] = w.runs;
			assert.equal(r.state, "ended");
			assert.equal(r.code, 3);
			assert.match(r.output, /one-42/);
			// A cmdlet that fails is a failure too, and one that succeeds says so.
			await w.terms.run("main:ps", "Get-Item ./nowhere-at-all");
			await w.until(() => w.runs.length === 2, 20_000);
			assert.equal(w.runs[1].code, 1);
			await w.terms.run("main:ps", "Write-Output fine");
			await w.until(() => w.runs.length === 3, 20_000);
			assert.equal(w.runs[2].code, 0);
			// What the owner types is theirs: it is not reported.
			w.terms.write("main:ps", "Write-Output by-hand\r");
			await w.until(() => /by-hand[\s\S]*by-hand/.test(w.out.get("main:ps") ?? ""), 20_000);
			await new Promise((res) => setTimeout(res, 500));
			assert.equal(w.runs.length, 3);
		} finally {
			w.done();
		}
	});
}

test("terminal (zsh): first run waits for zle (no pre-prompt echo), recovers from stray ESC before bracketed paste, and excludes next-prompt noise from output", { skip: !fs.existsSync("/bin/zsh") && "no zsh" }, async () => {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-terminal-")));
	fs.writeFileSync(path.join(dir, ".zshrc"), "PS1='PROMPT> '\n__osc7() { printf '\\033]7;file://host/dir\\033\\\\'; }\nprecmd_functions+=(__osc7)\n");
	let out = "";
	const runs: RunReport[] = [];
	const terms = new Terminals(
		{ data: (_id, data) => (out += data), exit: () => {}, run: (_id, r) => runs.push(r) },
		{ env: async () => ({ ...process.env, SHELL: "/bin/zsh", HOME: dir, ZDOTDIR: dir, WEZTERM_SHELL_SKIP_ALL: "1" }), hooks: path.join(dir, ".hooks"), stillRunningMs: 5000 },
	);
	const until = async (what: () => boolean, ms = 5000) => {
		const end = Date.now() + ms * Math.max(1, Number(process.env.PINE_TEST_PATIENCE) || 1);
		while (!what()) {
			if (Date.now() > end) throw new Error(`waited in vain; output: ${JSON.stringify(out)}`);
			await new Promise((r) => setTimeout(r, 20));
		}
	};
	try {
		await terms.open("main:zle", dir, 60, 24);
		await terms.run("main:zle", "true");
		await until(() => runs.length === 1);
		assert.equal(runs[0].code, 0);
		// The command must not be echoed by the kernel PTY before the prompt is drawn.
		const promptAt = out.indexOf("PROMPT> ");
		const cmdAt = out.indexOf("true");
		assert.ok(promptAt >= 0 && cmdAt > promptAt, `expected PROMPT> before command echo: ${JSON.stringify(out)}`);
		// Silent command output must not include zsh's PROMPT_SP (%) or the next prompt's OSC 7 / PS1.
		assert.equal(runs[0].output, "", `expected clean empty output, got: ${JSON.stringify(runs[0].output)}`);

		// A stray ESC at the idle prompt must not break the next bracketed-pasted run into literal [200~...~.
		terms.write("main:zle", "\x1b");
		await terms.run("main:zle", "echo after-esc-ok");
		await until(() => runs.length === 2);
		assert.equal(runs[1].code, 0);
		assert.match(runs[1].output, /after-esc-ok/);
		assert.doesNotMatch(out, /\[200~echo|bad pattern/);

		// Output without a trailing newline is kept intact without zsh's PROMPT_SP marker.
		await terms.run("main:zle", "printf no-nl");
		await until(() => runs.length === 3);
		assert.equal(runs[2].code, 0);
		assert.equal(runs[2].output, "no-nl");
	} finally {
		terms.closeAll();
		fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	}
});

test("terminal: run() enforces runnable() in the main process against escape and control sequences", { skip: posix }, async () => {
	const w = world();
	try {
		await w.terms.open("main:guard", w.dir, 80, 24);
		await assert.rejects(() => w.terms.run("main:guard", "echo ok\x1b[201~\nid"), /U\+001B/);
		await assert.rejects(() => w.terms.run("main:guard", "echo\x07hi"), /U\+0007/);
		await assert.rejects(() => w.terms.run("main:guard", "   \n  "), /empty/i);
		await assert.rejects(() => w.terms.run("main:guard", null), /nothing to run/i);
	} finally {
		w.done();
	}
});
