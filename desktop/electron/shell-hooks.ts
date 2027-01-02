// How the terminal knows when a command has ended, and how: hooks in the owner's shell that print
// a mark the screen does not show (OSC 133, as other terminals use it). `C` when a command starts,
// `D;<exit code>` when it has ended, `A` when the shell shows its prompt and waits (and `B` where
// the prompt ends, which only PowerShell's hooks print and nothing here needs).
//
// The shell reads the owner's own startup files first, as it would in Terminal.app, and then the
// hooks. For zsh, ZDOTDIR points at a folder of the app's whose files read the owner's (from where
// ZDOTDIR pointed before, else the home folder) and put ZDOTDIR back at the end. For bash (Git
// Bash's too), the app's file is the startup file (--rcfile) and reads the owner's login files
// itself. PowerShell reads the owner's profile and then runs the hooks as its command (`-NoExit`),
// the way VS Code's shell integration does. Any other shell (cmd.exe among them) runs as it is,
// without marks: what runs there is not reported.
import fs from "node:fs";
import path from "node:path";

/** Read an owner's file of the same name, with ZDOTDIR as it was for them, then the app's again. */
const zshSource = (name: string) => `__pine_zdotdir="$ZDOTDIR"
ZDOTDIR="$PINE_USER_ZDOTDIR"
if [ -z "$PINE_PLAIN" ] && [ -f "$ZDOTDIR/${name}" ]; then . "$ZDOTDIR/${name}"; fi
PINE_USER_ZDOTDIR="$ZDOTDIR"
ZDOTDIR="$__pine_zdotdir"
`;

const ZSH: Record<string, string> = {
	".zshenv": zshSource(".zshenv"),
	".zprofile": zshSource(".zprofile"),
	// The system's zshrc (read before this one) put the history where ZDOTDIR pointed: the app's folder. It belongs to the owner.
	".zshrc": `if [ "$HISTFILE" = "$ZDOTDIR/.zsh_history" ]; then HISTFILE="$PINE_USER_ZDOTDIR/.zsh_history"; fi
${zshSource(".zshrc")}
if [ -n "$PINE_CLI_BIN" ]; then PATH="$PINE_CLI_BIN:\${PATH#"$PINE_CLI_BIN:"}"; export PATH; fi
__pine_ran=
__pine_zle_hook=
__pine_preexec() { __pine_ran=1; printf '\\033]133;C\\007'; }
__pine_precmd_first() {
	local c=$?
	if [ -n "$__pine_ran" ]; then printf '\\033]133;D;%s\\007' "$c"; fi
	__pine_ran=
}
__pine_precmd_last() {
	printf '\\033]133;A\\007'
	if [ -z "$__pine_zle_hook" ] || ! [[ -o zle ]]; then printf '\\033]133;B\\007'; fi
}
__pine_zle_init() { printf '\\033]133;B\\007'; }
if autoload -Uz add-zle-hook-widget 2>/dev/null && add-zle-hook-widget line-init __pine_zle_init 2>/dev/null; then
	__pine_zle_hook=1
fi
# First for the command's exit code, and last so user precmd hooks (Starship, p10k, etc.) finish any terminal queries before 133;A.
# 133;B fires from zle-line-init once ZLE has switched the PTY out of cooked echo mode and drawn the prompt.
typeset -ga precmd_functions preexec_functions
precmd_functions=(__pine_precmd_first $precmd_functions __pine_precmd_last)
preexec_functions+=(__pine_preexec)
`,
	".zlogin": `${zshSource(".zlogin")}
if [ -n "$PINE_CLI_BIN" ]; then PATH="$PINE_CLI_BIN:\${PATH#"$PINE_CLI_BIN:"}"; export PATH; fi
if [ -n "$PINE_ZDOTDIR_WAS" ]; then ZDOTDIR="$PINE_USER_ZDOTDIR"; else unset ZDOTDIR; fi
unset PINE_USER_ZDOTDIR PINE_ZDOTDIR_WAS PINE_PLAIN PINE_CLI_BIN __pine_zdotdir
`,
};

const BASH = `# As a login shell would: the system's profile and the first of the owner's login files.
if [ -z "$PINE_PLAIN" ]; then
	[ -f /etc/profile ] && . /etc/profile
	for __pine_f in "$HOME/.bash_profile" "$HOME/.bash_login" "$HOME/.profile"; do
		if [ -f "$__pine_f" ]; then . "$__pine_f"; break; fi
	done
	unset __pine_f
fi
unset PINE_PLAIN
if [ -n "$PINE_CLI_BIN" ]; then
	__pine_bin="$PINE_CLI_BIN"
	if command -v cygpath >/dev/null 2>&1; then __pine_bin="$(cygpath -u "$__pine_bin")"; fi
	PATH="$__pine_bin:\${PATH#"$__pine_bin:"}"
	export PATH
	unset __pine_bin
fi
unset PINE_CLI_BIN
__pine_ran=
__pine_at_prompt=
__pine_prompt() {
	if [ -n "$__pine_ran" ]; then printf '\\033]133;D;%s\\007' "$__pine_status"; fi
	__pine_ran=
	__pine_at_prompt=1
	printf '\\033]133;A\\007'
}
# The first command read after a prompt has started. (Without preexec in bash, the DEBUG trap stands in.)
__pine_debug() {
	[ -n "$__pine_at_prompt" ] || return 0
	[ -n "$COMP_LINE" ] && return 0
	__pine_at_prompt=
	__pine_ran=1
	printf '\\033]133;C\\007'
}
trap '__pine_debug' DEBUG
# The exit code is taken first, before the owner's own prompt commands run.
PROMPT_COMMAND="__pine_status=\\$?; \${PROMPT_COMMAND:+\$PROMPT_COMMAND; }__pine_prompt"
`;

// The prompt is wrapped: before it, how the last command ended (`$?` is read first, before anything
// changes it, and given back to the owner's prompt as it was), and its marks around it. A command
// starts when PSReadLine hands the line it read to PowerShell; the exit code of a program is
// $LASTEXITCODE, which is cleared there so that one from an earlier program is not taken for it.
// Without PSReadLine nothing says when a command starts, and nothing is reported.
const POWERSHELL = `if ($env:PINE_CLI_BIN) { $env:Path = "$($env:PINE_CLI_BIN);$($env:Path)"; Remove-Item Env:PINE_CLI_BIN -ErrorAction SilentlyContinue }
$Global:__PineState = @{ Running = $false; LastId = -1; Prompt = $function:prompt }
function Global:prompt {
	$ok = $global:?
	$code = $global:LASTEXITCODE
	Set-StrictMode -Off
	$e = [char]27; $bel = [char]7
	$last = Get-History -Count 1
	$out = ""
	if ($Global:__PineState.Running) {
		$Global:__PineState.Running = $false
		if ($last -and $last.Id -ne $Global:__PineState.LastId) {
			$n = if ($ok) { 0 } elseif ($code) { $code } else { 1 }
			$out += "$e]133;D;$n$bel"
		} else { $out += "$e]133;D$bel" }
	}
	$out += "$e]133;A$bel"
	if (-not $ok) { Write-Error "failure" -ErrorAction Ignore }
	$out += $Global:__PineState.Prompt.Invoke()
	$out += "$e]133;B$bel"
	if ($last) { $Global:__PineState.LastId = $last.Id }
	return $out
}
if (Get-Module -Name PSReadLine) {
	$Global:__PineState.ReadLine = $function:PSConsoleHostReadLine
	function Global:PSConsoleHostReadLine {
		$line = $Global:__PineState.ReadLine.Invoke()
		$Global:__PineState.Running = $true
		$global:LASTEXITCODE = 0
		[Console]::Write("$([char]27)]133;C$([char]7)")
		$line
	}
}
`;

/** A shell's name without its folder and, on Windows, its extension: "bash" for Git Bash's bash.exe. */
const shellName = (file: string) => path.basename(file.replaceAll("\\", "/")).toLowerCase().replace(/\.exe$/, "");

export type ShellKind = "zsh" | "bash" | "powershell" | "other";

export interface Launch {
	file: string;
	args: string[];
	env: Record<string, string>;
	/** Whether the shell reports when a command has ended. */
	marks: boolean;
	shell: ShellKind;
}

/**
 * Write a tiny `pine` shim pointing to this app's own pine CLI so commands run inside the
 * embedded terminal always use the same pine version as the running app instead of a stale
 * global install on the host PATH.
 */
export function ensurePineBin(dir: string, argv: string[], platform: string = process.platform): string | undefined {
	if (!argv.length) return undefined;
	const bin = path.join(dir, "bin");
	fs.mkdirSync(bin, { recursive: true });
	const shQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
	const shFile = path.join(bin, "pine");
	fs.writeFileSync(shFile, `#!/bin/sh\nexec ${argv.map(shQuote).join(" ")} "$@"\n`, { mode: 0o755 });
	if (platform !== "win32") {
		try {
			fs.chmodSync(shFile, 0o755);
		} catch {
			// best effort
		}
	} else {
		const cmdQuote = (s: string) => `"${s.replace(/"/g, '""')}"`;
		fs.writeFileSync(path.join(bin, "pine.cmd"), `@echo off\r\n${argv.map(cmdQuote).join(" ")} %*\r\n`);
	}
	return bin;
}

/** Prepend `bin` to PATH in `env`, preserving Windows' case-insensitive Path key. */
function prependPath(env: Record<string, string>, bin: string, platform: string = process.platform): Record<string, string> {
	const sep = platform === "win32" ? ";" : ":";
	const key = Object.keys(env).find((k) => (platform === "win32" ? k.toLowerCase() === "path" : k === "PATH")) ?? "PATH";
	const parts = (env[key] ?? "").split(sep).filter((p) => p && p !== bin);
	return { ...env, [key]: [bin, ...parts].join(sep) };
}

/**
 * The shell as it is started: with the hooks where it is zsh or bash. `plain` leaves the owner's
 * startup files out (tests, which must not load the developer's profile). When `pineBin` is given,
 * it is placed first on PATH both before startup and after login files (macOS path_helper / Homebrew
 * shellenv otherwise push system dirs ahead of it).
 */
export function withHooks(file: string, args: string[], env: Record<string, string>, dir: string, plain = false, pineBin?: string): Launch {
	const name = shellName(file);
	const baseEnv = pineBin ? prependPath(env, pineBin) : env;
	const extra: Record<string, string> = { ...(plain ? { PINE_PLAIN: "1" } : {}), ...(pineBin ? { PINE_CLI_BIN: pineBin } : {}) };
	try {
		if (name === "zsh") {
			const zdot = path.join(dir, "zsh");
			fs.mkdirSync(zdot, { recursive: true });
			for (const [f, text] of Object.entries(ZSH)) fs.writeFileSync(path.join(zdot, f), text);
			const was = baseEnv.ZDOTDIR;
			return { file, args, env: { ...baseEnv, ...extra, PINE_USER_ZDOTDIR: was || baseEnv.HOME || "", ...(was ? { PINE_ZDOTDIR_WAS: "1" } : {}), ZDOTDIR: zdot }, marks: true, shell: "zsh" };
		}
		if (name === "bash") {
			fs.mkdirSync(dir, { recursive: true });
			const rc = path.join(dir, "pine.bash");
			fs.writeFileSync(rc, BASH);
			// --rcfile is read by an interactive shell that is not a login shell; the file does what a login would.
			// (Git Bash reads a Windows path with forward slashes.)
			return { file, args: [...args.filter((a) => a !== "-l" && a !== "--login"), "--rcfile", process.platform === "win32" ? rc.replaceAll("\\", "/") : rc, "-i"], env: { ...baseEnv, ...extra }, marks: true, shell: "bash" };
		}
		if (name === "pwsh" || name === "powershell") {
			// The hooks go as the command itself, encoded as PowerShell wants it (UTF-16, base64): no file is run, so
			// no execution policy refuses them, and nothing in them has to be quoted for a command line.
			const encoded = Buffer.from(POWERSHELL, "utf16le").toString("base64");
			return { file, args: [...args, "-NoLogo", ...(plain ? ["-NoProfile"] : []), "-NoExit", "-EncodedCommand", encoded], env: pineBin ? { ...baseEnv, PINE_CLI_BIN: pineBin } : baseEnv, marks: true, shell: "powershell" };
		}
	} catch {
		// a folder that cannot be written: the shell runs without marks
	}
	return { file, args, env: baseEnv, marks: false, shell: "other" };
}

/** A mark in what a shell printed. */
export interface Mark {
	kind: "A" | "B" | "C" | "D";
	code?: number;
}

const MARK = /\x1b\]133;([ABCD])(?:;([^\x07\x1b]*))?(?:\x07|\x1b\\)/g;

/**
 * Cuts what a shell prints into text and marks, in order. A mark can be cut in two by the way
 * output arrives: the start of one that has not ended yet is kept for the next piece.
 */
export class MarkReader {
	private carry = "";
	read(data: string): Array<string | Mark> {
		let text = this.carry + data;
		this.carry = "";
		// An unfinished mark at the end (never more than a few bytes) waits for the rest.
		// Check for an unclosed OSC (`\x1b]`) before checking a bare trailing `\x1b`, so an ST
		// terminator (`\x1b\\`) split between `\x1b` and `\\` carries the whole mark.
		const lastOsc = text.lastIndexOf("\x1b]");
		const oscOpen = lastOsc >= 0 && text.length - lastOsc < 64 && !/\x07|\x1b\\/.test(text.slice(lastOsc + 1));
		const open = oscOpen ? lastOsc : text.endsWith("\x1b") ? text.length - 1 : -1;
		if (open >= 0) {
			this.carry = text.slice(open);
			text = text.slice(0, open);
		}
		const out: Array<string | Mark> = [];
		let at = 0;
		for (const m of text.matchAll(MARK)) {
			if (m.index! > at) out.push(text.slice(at, m.index));
			// Another shell integration marks too, with more after the code: WezTerm's, which its package puts into every
			// login shell (/etc/profile.d/wezterm.sh), writes `D;<code>;aid=<pid>`.
			const first = m[2]?.split(";")[0];
			const code = first !== undefined && /^\d{1,3}$/.test(first) ? Number(first) : undefined;
			out.push({ kind: m[1] as Mark["kind"], code });
			at = m.index! + m[0].length;
		}
		if (at < text.length) out.push(text.slice(at));
		return out;
	}
}
