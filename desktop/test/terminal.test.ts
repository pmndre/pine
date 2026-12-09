// Pure unit & security tests for terminal helpers (electron/terminal.ts, electron/shell-hooks.ts, src/runnable.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { MarkReader, withHooks } from "../electron/shell-hooks.ts";
import { ownShell, shellEnv, shellKeeps, startIn } from "../electron/terminal.ts";
import { runnable } from "../src/runnable.ts";

test("terminal: startIn validates directories and shellEnv strips app-private variables", () => {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-terminal-")));
	try {
		assert.equal(startIn(path.join(dir, "missing")), os.homedir());
		assert.equal(startIn("relative/path"), os.homedir());
		assert.equal(startIn(dir), dir);
		const env = shellEnv({ PATH: "/usr/bin", ELECTRON_RUN_AS_NODE: "1", PINE_DESKTOP_DATA: "/x", NODE_OPTIONS: "--inspect", HOME: "/h" });
		assert.deepEqual([env.PATH, env.HOME, env.TERM], ["/usr/bin", "/h", "xterm-256color"]);
		assert.equal("ELECTRON_RUN_AS_NODE" in env || "PINE_DESKTOP_DATA" in env || "NODE_OPTIONS" in env, false);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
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
