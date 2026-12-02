// A web page that a program in an agent's sandbox asks to open (pine's `open`, sandbox-bin/), opened
// in the owner's browser by the daemon, which runs with the owner's rights. The sandbox itself cannot
// start a browser (no way to the system's launch services), and a server's sign-in page that never
// opens is a sign-in that never ends. What is opened is a web address checked here, and nothing else:
// no file, no app, no other scheme.

import { spawn } from "node:child_process";
import fs from "node:fs";
import { bin } from "./security.ts";

/** The address a program asked for, as one http(s) address without a name and password in it, or why not. */
export function webLink(text: string): { url: string } | { problem: string } {
	const raw = text.trim();
	if (!raw || raw.length > 4096 || /[\s\u0000-\u001f\u007f]/.test(raw)) return { problem: "that is not one web address" };
	let u: URL;
	try {
		u = new URL(raw);
	} catch {
		return { problem: "that is not a web address" };
	}
	if (u.protocol !== "http:" && u.protocol !== "https:") return { problem: "only http and https addresses are opened" };
	// A name and password in an address would be handed to the site by the owner's browser.
	if (u.username || u.password) return { problem: "an address with a name or password in it is not opened" };
	return { url: u.href };
}

/**
 * Open a checked web address in the browser of this computer, and say whether that worked.
 * `PINE_OPEN_STAND_IN` (for tests only, not a user option) names a file the address is written to instead.
 */
export function openInBrowser(url: string): Promise<string | undefined> {
	const standIn = process.env.PINE_OPEN_STAND_IN;
	if (standIn) {
		fs.appendFileSync(standIn, `${url}\n`);
		return Promise.resolve(undefined);
	}
	const [cmd, args] = process.platform === "darwin" ? [bin("open"), [url]] : process.platform === "win32" ? ["rundll32.exe", ["url.dll,FileProtocolHandler", url]] : [bin("xdg-open"), [url]];
	return new Promise((resolve) => {
		let said = "";
		const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
		const timer = setTimeout(() => resolve(undefined), 10_000);
		child.stderr?.on("data", (d) => (said = (said + d).slice(-300)));
		child.on("error", (e) => (clearTimeout(timer), resolve(`no browser could be started here (${e.message})`)));
		child.on("exit", (code) => (clearTimeout(timer), resolve(code === 0 ? undefined : `the browser could not be started (${said.trim() || `exit ${code}`})`)));
	});
}
