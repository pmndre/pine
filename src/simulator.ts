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
					const target = linkTarget(path.join(run, name, "control.sock"));
					if (!target) return resolve();
					const s = net.createConnection(target, () => s.end("quit\n"));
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

/**
 * Where a device's socket link points. apksim binds its sockets in a short folder of its own in /tmp
 * (the path here is over the 104-byte limit) and leaves a link. The folder is written by the simulator
 * server, so a link is followed only into apksim's folder for this user, to a socket this user owns;
 * anything else counts as no device.
 */
function linkTarget(sock: string): string | undefined {
	try {
		const uid = process.getuid?.() ?? -1;
		const here = fs.lstatSync(sock);
		// A short enough folder path: apksim binds the socket in place, no link.
		if (here.isSocket()) return here.uid === uid ? sock : undefined;
		if (!here.isSymbolicLink()) return undefined;
		const real = fs.realpathSync(sock);
		const own = fs.realpathSync(path.join("/tmp", `droidsim-${uid}`));
		const st = fs.lstatSync(real);
		return path.dirname(real) === own && st.isSocket() && st.uid === uid ? real : undefined;
	} catch {
		return undefined;
	}
}

/** Whether an apksim device answers on its control socket (so its folder is in use). */
function deviceAlive(sock: string): Promise<boolean> {
	return new Promise((resolve) => {
		const target = linkTarget(sock);
		if (!target) return resolve(false);
		const s = net.createConnection(target, () => s.end("ping\n"));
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

/** A device folder younger than this is being copied or started: the tidy pass leaves it alone. */
const DEVICE_SETTLE_MS = 10 * 60_000;

/**
 * What the tidy pass removes of a conversation's apksim devices (`<dir>` = conversations/<session>/devices):
 * a follower (`run/<app>--<label>`, a throwaway copy) that no longer runs and is older than a few minutes
 * is left from a crash or a restart; the whole folder once nothing in it ran or changed for `days` (0:
 * kept as long as the conversation). Nothing while a device in it answers. Only finds: the caller removes
 * through `removeAll`, as the folder is written by the simulator server (invariants, Rule 17).
 */
export async function staleDevices(dir: string, days: number): Promise<string[]> {
	const run = path.join(dir, "run");
	let names: string[];
	try {
		names = fs.readdirSync(run);
	} catch {
		return [];
	}
	const out: string[] = [];
	let alive = false;
	let newest = 0;
	// lstat: a link in the folder is judged by itself, never by what it points to.
	const mtime = (f: string) => {
		try {
			return fs.lstatSync(f).mtimeMs;
		} catch {
			return 0;
		}
	};
	for (const name of names) {
		const inst = path.join(run, name);
		const live = await deviceAlive(path.join(inst, "control.sock"));
		alive ||= live;
		// launcher.conf is written at every start: the last time the device was used, with its folders.
		const used = Math.max(mtime(inst), mtime(path.join(inst, "data")), mtime(path.join(inst, "launcher.conf")));
		newest = Math.max(newest, used);
		if (!live && name.includes("--") && /^[A-Za-z0-9._-]{1,80}$/.test(name) && Date.now() - used > DEVICE_SETTLE_MS) out.push(inst);
	}
	// The folder itself is touched by the simulator server whenever it copies or starts devices.
	const touched = mtime(dir);
	newest = Math.max(newest, touched);
	if (Date.now() - touched < DEVICE_SETTLE_MS) return [];
	if (days > 0 && !alive && newest && Date.now() - newest > days * 86_400_000) return [dir];
	return out;
}
