// What a call to the bundled "simulator" server (mcp/simulator.ts) is about, and who gets it.
// Shared by the gate in src/agents.ts, classify() in src/actions.ts, and the server itself.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { Level } from "./config.ts";

/** Tools of the simulator server that only read state or capture a screenshot. */
export const SIM_LOOK = ["sim_devices", "sim_screenshot", "sim_logs", "sim_views"];

/** Tools that open/activate the Simulator tab in the desktop Code pane when called by an agent. */
export const SIM_OPEN_TOOLS = new Set(["sim_boot", "sim_run_apk", "sim_launch", "sim_install", "sim_open_url", "sim_screenshot", "sim_tap", "sim_swipe", "sim_type", "sim_button", "sim_resize", "sim_fork"]);

/**
 * Whether a session gets mobile simulator/emulator tools, and what pine tells the server.
 * Like app control (`computer`), running local simulators/emulators and adb acts outside the
 * agent sandbox on the owner's machine, so it is registered only for owner conversations in
 * `auto` or `bypass` mode (never untrusted `~u` runs, never sandboxed runs).
 *
 * Non-intrusive: registering the server never probes Xcode or Android SDK until a tool is
 * actually called or the owner opens the Simulator tab.
 */
export function simulatorSession(o: {
	owner: boolean;
	level: Level;
	dataDir: string;
	viewFile?: string;
	/** The conversation's devices folder: apksim instances live there and go with the conversation. */
	devicesDir?: string;
}): { helperDir: string; viewFile?: string; devicesDir?: string } | undefined {
	if (!o.owner || (o.level !== "auto" && o.level !== "bypass")) return undefined;
	return {
		helperDir: path.join(o.dataDir, "simulator"),
		...(o.viewFile ? { viewFile: o.viewFile } : {}),
		...(o.devicesDir ? { devicesDir: o.devicesDir } : {}),
	};
}

/**
 * Quit every apksim device still running in a conversation's devices folder (`<dir>/run/<name>`), so
 * the folder can be removed with the conversation. Sends each control socket apksim's `quit` and waits
 * briefly; a device that does not answer is already gone.
 */
export async function quitDevices(dir: string): Promise<void> {
	const run = path.join(dir, "run");
	let names: string[];
	try {
		names = fs.readdirSync(run);
	} catch {
		return;
	}
	await Promise.all(
		names.map(
			(name) =>
				new Promise<void>((resolve) => {
					const sock = path.join(run, name, "control.sock");
					if (!fs.existsSync(sock)) return resolve();
					const s = net.createConnection(linkTarget(sock), () => s.end("quit\n"));
					const done = () => {
						s.destroy();
						resolve();
					};
					s.setTimeout(3_000, done);
					s.on("close", done);
					s.on("error", done);
				}),
		),
	);
}

/** Where a device's socket link points: apksim binds in /tmp because the path here is over the 104-byte limit. */
function linkTarget(sock: string): string {
	try {
		return fs.realpathSync(sock);
	} catch {
		return sock;
	}
}

/** Whether an apksim device answers on its control socket (so its folder is in use). */
function deviceAlive(sock: string): Promise<boolean> {
	return new Promise((resolve) => {
		if (!fs.existsSync(sock)) return resolve(false);
		const s = net.createConnection(linkTarget(sock), () => s.end("ping\n"));
		let got = "";
		s.setTimeout(2_000, () => {
			s.destroy();
			resolve(false);
		});
		s.on("data", (d) => (got += d));
		s.on("close", () => resolve(got.includes("pong")));
		s.on("error", () => resolve(false));
	});
}

/**
 * The tidy pass for a conversation's apksim devices (`<dir>` = conversations/<session>/devices): a
 * follower (`run/<app>--<label>`, a throwaway copy) that no longer runs is left from a crash or a
 * restart and goes; the whole folder goes once nothing in it ran or changed for `days` (0: kept as long
 * as the conversation). Never while a device in it answers. Returns how many folders went.
 */
export async function pruneDevices(dir: string, days: number): Promise<number> {
	const run = path.join(dir, "run");
	let names: string[];
	try {
		names = fs.readdirSync(run);
	} catch {
		return 0;
	}
	let removed = 0;
	let alive = false;
	let newest = 0;
	for (const name of names) {
		const inst = path.join(run, name);
		const live = await deviceAlive(path.join(inst, "control.sock"));
		alive ||= live;
		if (!live && name.includes("--") && /^[A-Za-z0-9._-]{1,80}$/.test(name)) {
			fs.rmSync(inst, { recursive: true, force: true });
			removed++;
			continue;
		}
		try {
			// launcher.conf is written at every start: the last time the device was used, with its folders.
			for (const f of [inst, path.join(inst, "data"), path.join(inst, "launcher.conf")]) if (fs.existsSync(f)) newest = Math.max(newest, fs.statSync(f).mtimeMs);
		} catch {
			// gone meanwhile
		}
	}
	if (days > 0 && !alive && newest && Date.now() - newest > days * 86_400_000) {
		fs.rmSync(dir, { recursive: true, force: true });
		removed++;
	}
	return removed;
}
