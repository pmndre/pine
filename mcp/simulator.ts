// Bundled MCP server "simulator": build, boot, inspect, and drive iOS Simulators (macOS + Xcode)
// and Android Emulators / USB & Wi-Fi Android phones (macOS, Linux, Windows).
//
// Non-intrusive and lazy by design:
//   - Starting the server probes nothing: no Xcode checks, no Android SDK scans, no compiler runs.
//   - Toolchains and helpers are checked/compiled only when an agent calls a simulator tool or the
//     owner opens the Simulator tab in Pine's Code pane.
//   - Live screen frames are captured only while the UI actively polls `/frame` (zero idle burn).
//
// iOS backend (macOS):
//   - Uses `xcrun simctl` for lifecycle/install/launch/URL/logs and a small Swift helper
//     (`mcp/simulator-ios.swift`, compiled on first use into `<dataDir>/simulator/` or loaded from
//     `prebuilt/`) that dynamically loads CoreSimulator + SimulatorKit (Xcode 26 & 27+) to inject
//     touches, swipes, keys, and hardware buttons via IndigoHID without touching the host cursor.
//
// Android backend (macOS, Linux, Windows):
//   - Uses `mcp/simulator-android.ts`: headless Android Emulator via official gRPC over node:http2
//     (`-no-window -grpc`), with automatic ADB fallback for emulators and physical USB/Wi-Fi phones.
//
// apksim backend (macOS on Apple silicon):
//   - Uses `mcp/simulator-apksim.ts`: `ANDROID_CLI_APKSIM=1 android apksim` runs one app natively
//     per instance (no emulator). Devices are `apksim:<instance>`; many can run at once and the
//     Simulator tab previews them all as a grid (`grid` in the state, `/frame?device=`).
import { type ChildProcess, execFile, spawn } from "node:child_process";
import crypto, { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { prebuilt } from "../src/prebuilt.ts";
import { SIM_LOOK } from "../src/simulator.ts";
import type { SimulatorChrome, SimulatorDevice, SimulatorOrientation, SimulatorPlatform, SimulatorState } from "../src/simulator-view.ts";
import { type McpContent, type McpTool, onLines, options, serve } from "./lib.ts";
import { AndroidController } from "./simulator-android.ts";
import { APKSIM_GONE, APKSIM_PROFILES, APKSIM_SIZE, ApksimController, apksimHostSupported, apksimInstance, elementAt, findElement, isApksimId, type ViewScreen } from "./simulator-apksim.ts";
import { BUILTIN_GROUPS, expandGroup, groupEntries } from "./simulator-groups.ts";

export interface SimulatorOptions {
	/** false for text-only models: omits sim_screenshot image payload hints. Default true. */
	images?: boolean;
	/** Longer edge of screenshots returned to the model / live preview, in pixels. Default 1080. */
	imageSize?: number;
	/** Set by pine: where the compiled iOS Swift helper is cached in pine's home. */
	helperDir?: string;
	/** Set by pine: where the loopback view door file is written (`<dataDir>/simulator-views/<perm>.json`). */
	viewFile?: string;
	/** Set by pine: the conversation's devices folder (`conversations/<session>/devices`), apksim's DROIDSIM_ROOT. */
	devicesDir?: string;
}

type Run = (file: string, args: string[], ms: number) => Promise<{ code: number; stdout: string; stderr: string }>;

const runProgram: Run = (file, args, ms) =>
	new Promise((resolve) => {
		execFile(file, args, { timeout: ms, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
			resolve({
				code: err ? (typeof (err as any).code === "number" ? (err as any).code : 1) : 0,
				stdout: String(stdout ?? ""),
				stderr: String(stderr ?? "") || (err ? err.message : ""),
			}),
		);
	});

const runBuf = (file: string, args: string[], ms = 20_000): Promise<{ code: number; stdout: Buffer; stderr: string }> =>
	new Promise((resolve) => {
		execFile(file, args, { timeout: ms, maxBuffer: 32 * 1024 * 1024, encoding: "buffer" }, (err, stdout, stderr) =>
			resolve({
				code: err ? (typeof (err as any).code === "number" ? (err as any).code : 1) : 0,
				stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? ""),
				stderr: Buffer.isBuffer(stderr) ? stderr.toString("utf8") : String(stderr ?? ""),
			}),
		);
	});

export const IOS_HELPER_SOURCE = path.join(import.meta.dirname, "simulator-ios.swift");

/**
 * Compile `mcp/simulator-ios.swift` lazily on first use (or return the prebuilt universal binary
 * carried inside a packed Pine.app). Matches the `buildHelper` contract used by `scripts/helpers.mjs`.
 */
export async function buildIosHelper(dir: string, source: string = IOS_HELPER_SOURCE, run: Run = runProgram): Promise<string> {
	const file = path.join(dir, `pine-simulator-ios-${createHash("sha256").update(fs.readFileSync(source)).digest("hex").slice(0, 12)}`);
	const carried = prebuilt(source, path.basename(file));
	if (carried) return carried;
	if (fs.existsSync(file)) return file;
	const tools = await run("/usr/bin/xcode-select", ["-p"], 10_000);
	if (tools.code !== 0 || !fs.existsSync(tools.stdout.trim())) {
		throw new Error('Xcode command line tools are not installed. Install Xcode (or run "xcode-select --install") to use the iOS Simulator.');
	}
	fs.mkdirSync(dir, { recursive: true });
	const tmp = `${file}.${process.pid}.tmp`;
	const built = await run("/usr/bin/swiftc", ["-swift-version", "5", "-O", "-o", tmp, source], 300_000);
	if (built.code !== 0 || !fs.existsSync(tmp)) {
		fs.rmSync(tmp, { force: true });
		const why = built.stderr.split("\n").filter((l) => /error/i.test(l)).slice(0, 3).join(" | ") || built.stderr.trim().split("\n").slice(-2).join(" | ");
		throw new Error(`Could not build Pine's iOS simulator helper (${why.slice(0, 400) || "swiftc failed"}). Check that Xcode is installed and selected with xcode-select.`);
	}
	fs.renameSync(tmp, file);
	for (const old of fs.readdirSync(dir)) {
		if (old.startsWith("pine-simulator-ios-") && path.join(dir, old) !== file && !old.endsWith(".tmp")) {
			fs.rmSync(path.join(dir, old), { force: true });
		}
	}
	return file;
}

// ---- iOS Simulator Controller (macOS) -----------------------------------------------------------

const ORIENTATION_INDEX: Record<SimulatorOrientation, number> = {
	portrait: 1,
	"portrait-upside-down": 2,
	"landscape-left": 3,
	"landscape-right": 4,
};

function formatIosRuntime(key: string): string {
	const m = /SimRuntime\.([A-Za-z]+)-(\d+)-(\d+)/.exec(key);
	if (m) return `${m[1]} ${m[2]}.${m[3]}`;
	return key.split(".").pop() ?? key;
}

class IosController {
	private readonly helperDir: string;
	private proc?: ChildProcess;
	private nextId = 1;
	private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
	private ownedBooted = new Set<string>();

	constructor(helperDir: string) {
		this.helperDir = helperDir;
	}

	private async checkXcode(): Promise<string | undefined> {
		if (process.platform !== "darwin") return "iOS Simulator is only available on macOS with Xcode.";
		const sel = await runProgram("/usr/bin/xcode-select", ["-p"], 5_000);
		const devDir = sel.stdout.trim();
		if (sel.code !== 0 || !devDir || !fs.existsSync(devDir)) {
			return "Xcode is not installed. Install Xcode from the App Store and download an iOS Simulator runtime.";
		}
		if (!devDir.includes(".app/Contents/Developer")) {
			// Command Line Tools only (no Simulator runtime).
			if (!fs.existsSync("/Applications/Xcode.app/Contents/Developer")) {
				return "Full Xcode is required for iOS Simulator (only Command Line Tools are selected). Install Xcode and select it with xcode-select.";
			}
		}
		return undefined;
	}

	async listDevices(): Promise<{ devices: SimulatorDevice[]; missing?: string }> {
		const missing = await this.checkXcode();
		if (missing) return { devices: [], missing };
		const res = await runProgram("/usr/bin/xcrun", ["simctl", "list", "devices", "available", "-j"], 15_000);
		if (res.code !== 0) {
			return { devices: [], missing: res.stderr.trim() || "xcrun simctl failed. Ensure Xcode and an iOS Simulator runtime are installed." };
		}
		let parsed: { devices?: Record<string, Array<{ udid: string; name: string; state: string; isAvailable?: boolean }>> };
		try {
			parsed = JSON.parse(res.stdout);
		} catch {
			return { devices: [], missing: "Could not parse simctl device list." };
		}
		const devices: SimulatorDevice[] = [];
		for (const [runtimeKey, list] of Object.entries(parsed.devices ?? {})) {
			if (!Array.isArray(list)) continue;
			const runtime = formatIosRuntime(runtimeKey);
			for (const d of list) {
				if (d.isAvailable === false || !d.udid || !d.name) continue;
				const lowerState = (d.state ?? "").toLowerCase();
				const state: SimulatorDevice["state"] = lowerState === "booted" ? "booted" : lowerState === "booting" ? "booting" : "shutdown";
				devices.push({
					id: d.udid,
					name: d.name,
					platform: "ios",
					kind: "simulator",
					state,
					runtime,
				});
			}
		}
		// Sort booted first, then iPhones before iPads/other, newest runtime first.
		devices.sort((a, b) => {
			if (a.state !== b.state) return a.state === "booted" ? -1 : b.state === "booted" ? 1 : 0;
			const aPhone = /iphone/i.test(a.name) ? 0 : 1;
			const bPhone = /iphone/i.test(b.name) ? 0 : 1;
			if (aPhone !== bPhone) return aPhone - bPhone;
			return (b.runtime ?? "").localeCompare(a.runtime ?? "") || a.name.localeCompare(b.name);
		});
		if (!devices.length) {
			return { devices: [], missing: "Xcode has no iOS Simulator runtimes installed. Run `xcodebuild -downloadPlatform iOS` or install one in Xcode Settings > Components." };
		}
		return { devices };
	}

	async boot(targetId?: string): Promise<SimulatorDevice> {
		const { devices, missing } = await this.listDevices();
		if (missing && !devices.length) throw new Error(missing);
		const wanted = targetId?.trim();
		const match = wanted
			? devices.find((d) => d.id.toLowerCase() === wanted.toLowerCase() || d.name.toLowerCase() === wanted.toLowerCase())
				?? devices.find((d) => d.name.toLowerCase().includes(wanted.toLowerCase()))
			: devices.find((d) => d.state === "booted") ?? devices[0];
		if (!match) {
			throw new Error(wanted ? `iOS Simulator "${wanted}" not found.` : "No available iOS Simulators found.");
		}
		if (match.state !== "booted") {
			const res = await runProgram("/usr/bin/xcrun", ["simctl", "boot", match.id], 30_000);
			if (res.code !== 0 && !/Unable to boot device in current state: Booted/i.test(res.stderr)) {
				throw new Error(res.stderr.trim() || `Failed to boot iOS Simulator "${match.name}".`);
			}
			this.ownedBooted.add(match.id);
			// Wait for SpringBoard / boot completion so screenshots and IndigoHID work immediately.
			await runProgram("/usr/bin/xcrun", ["simctl", "bootstatus", match.id, "-b"], 90_000);
		}
		return { ...match, state: "booted" };
	}

	async shutdown(udid: string): Promise<void> {
		if (this.proc && this.proc.exitCode === null) {
			await this.ask("drop", { udid }, 2_000).catch(() => {});
		}
		const res = await runProgram("/usr/bin/xcrun", ["simctl", "shutdown", udid], 20_000);
		this.ownedBooted.delete(udid);
		if (res.code !== 0 && !/Unable to shutdown device in current state: Shutdown/i.test(res.stderr)) {
			throw new Error(res.stderr.trim() || `Failed to shut down iOS Simulator ${udid}.`);
		}
	}

	private async ensureHelper(): Promise<ChildProcess> {
		if (this.proc && this.proc.exitCode === null && !this.proc.killed) return this.proc;
		const bin = await buildIosHelper(this.helperDir);
		const child = spawn(bin, [], { stdio: ["pipe", "pipe", "pipe"] });
		this.proc = child;
		onLines(child.stdout, (line) => {
			if (!line.trim()) return;
			let msg: any;
			try {
				msg = JSON.parse(line);
			} catch {
				return;
			}
			const id = typeof msg.id === "number" ? msg.id : undefined;
			if (id === undefined) return;
			const entry = this.pending.get(id);
			if (!entry) return;
			this.pending.delete(id);
			clearTimeout(entry.timer);
			if (msg.ok === true) entry.resolve(msg);
			else entry.reject(new Error(String(msg.error ?? "iOS helper error")));
		});
		const failAll = (reason: string) => {
			if (this.proc === child) this.proc = undefined;
			for (const [id, entry] of this.pending) {
				clearTimeout(entry.timer);
				entry.reject(new Error(reason));
				this.pending.delete(id);
			}
		};
		child.on("exit", (code, sig) => failAll(`iOS helper exited (${sig ?? code ?? "closed"})`));
		child.on("error", (err) => failAll(err.message));
		return child;
	}

	private async ask(cmd: string, payload: Record<string, unknown>, timeoutMs = 15_000): Promise<any> {
		const child = await this.ensureHelper();
		const id = this.nextId++;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`iOS helper "${cmd}" timed out`));
			}, timeoutMs);
			this.pending.set(id, { resolve, reject, timer });
			child.stdin?.write(`${JSON.stringify({ id, cmd, ...payload })}\n`);
		});
	}

	async screenshot(udid: string, maxEdge = 900, quality = 0.72): Promise<{ bytes: Buffer; mime: "image/jpeg"; width: number; height: number }> {
		try {
			const r = await this.ask("screenshot", { udid, maxEdge, quality }, 15_000);
			const bytes = Buffer.from(String(r.base64 ?? ""), "base64");
			if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) {
				return { bytes, mime: "image/jpeg", width: Number(r.width) || 0, height: Number(r.height) || 0 };
			}
		} catch {
			// Fallback to direct xcrun simctl io screenshot if Swift helper failed to compile/run.
		}
		const tmpFile = path.join(os.tmpdir(), `pine-sim-${process.pid}-${crypto.randomBytes(6).toString("hex")}.jpg`);
		try {
			const res = await runBuf("/usr/bin/xcrun", ["simctl", "io", udid, "screenshot", "--type=jpeg", tmpFile], 15_000);
			if (res.code !== 0 || !fs.existsSync(tmpFile)) {
				throw new Error(res.stderr.trim() || `simctl screenshot failed for ${udid}`);
			}
			const bytes = fs.readFileSync(tmpFile);
			if (bytes.length < 16) throw new Error(`simctl screenshot produced empty image for ${udid}`);
			return { bytes, mime: "image/jpeg", width: 0, height: 0 };
		} finally {
			fs.rmSync(tmpFile, { force: true });
		}
	}

	async chrome(udid: string): Promise<{ meta: SimulatorChrome; png: Buffer } | undefined> {
		try {
			const r = await this.ask("chrome", { udid }, 15_000);
			if (!r?.chrome || typeof r.chrome !== "object" || typeof r.base64 !== "string") return undefined;
			const png = Buffer.from(r.base64, "base64");
			if (png.length < 16 || png[0] !== 0x89 || png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47) return undefined;
			return { meta: r.chrome as SimulatorChrome, png };
		} catch {
			return undefined;
		}
	}

	async pointer(udid: string, phase: "down" | "move" | "up", xRatio: number, yRatio: number, orientation: SimulatorOrientation = "portrait"): Promise<void> {
		await this.ask("pointer", { udid, phase, x: xRatio, y: yRatio, orientation: ORIENTATION_INDEX[orientation] }, 10_000);
	}

	async tap(udid: string, xRatio: number, yRatio: number, holdMs = 50, orientation: SimulatorOrientation = "portrait"): Promise<void> {
		await this.ask("tap", { udid, x: xRatio, y: yRatio, durationMs: holdMs, orientation: ORIENTATION_INDEX[orientation] }, 15_000);
	}

	async swipe(udid: string, x1: number, y1: number, x2: number, y2: number, durationMs = 300, orientation: SimulatorOrientation = "portrait"): Promise<void> {
		await this.ask("swipe", { udid, x1, y1, x2, y2, durationMs, orientation: ORIENTATION_INDEX[orientation] }, 20_000);
	}

	async typeText(udid: string, text: string, submit = false): Promise<void> {
		await this.ask("text", { udid, text: submit ? `${text}\n` : text }, Math.max(15_000, text.length * 100));
	}

	async key(udid: string, key: string): Promise<void> {
		await this.ask("key", { udid, key }, 10_000);
	}

	async button(udid: string, button: string, currentOrientation: SimulatorOrientation): Promise<SimulatorOrientation> {
		if (button === "shake") {
			await runProgram("/usr/bin/xcrun", ["simctl", "notify_post", udid, "com.apple.UIKit.SimulatorShake"], 5_000);
			return currentOrientation;
		}
		if (button === "rotate_left" || button === "rotate_right") {
			const order: SimulatorOrientation[] = ["portrait", "landscape-right", "portrait-upside-down", "landscape-left"];
			const idx = Math.max(0, order.indexOf(currentOrientation));
			return order[(idx + (button === "rotate_right" ? 1 : 3)) % 4];
		}
		if (button === "back") {
			// iOS has no hardware Back button: swipe from left edge.
			await this.swipe(udid, 0.02, 0.5, 0.65, 0.5, 250, currentOrientation);
			return currentOrientation;
		}
		await this.ask("button", { udid, button }, 10_000);
		return currentOrientation;
	}

	async install(udid: string, appPath: string): Promise<string> {
		const res = await runProgram("/usr/bin/xcrun", ["simctl", "install", udid, appPath], 120_000);
		if (res.code !== 0) throw new Error(res.stderr.trim() || "simctl install failed");
		return `Installed ${path.basename(appPath)}.`;
	}

	async launch(udid: string, bundleId: string, stop = false): Promise<string> {
		const args = stop ? ["simctl", "terminate", udid, bundleId] : ["simctl", "launch", udid, bundleId];
		const res = await runProgram("/usr/bin/xcrun", args, 30_000);
		if (res.code !== 0) throw new Error(res.stderr.trim() || `simctl ${stop ? "terminate" : "launch"} failed`);
		return stop ? `Terminated ${bundleId}.` : `Launched ${bundleId}${res.stdout.trim() ? ` (${res.stdout.trim()})` : ""}.`;
	}

	async openUrl(udid: string, url: string): Promise<void> {
		const res = await runProgram("/usr/bin/xcrun", ["simctl", "openurl", udid, url], 15_000);
		if (res.code !== 0) throw new Error(res.stderr.trim() || "simctl openurl failed");
	}

	async logs(udid: string, appId?: string, lines = 100): Promise<string> {
		const args = ["simctl", "spawn", udid, "log", "show", "--last", "2m", "--style", "compact"];
		if (appId) args.push("--predicate", `subsystem == "${appId.replace(/"/g, "")}" OR process == "${appId.split(".").pop()?.replace(/"/g, "") ?? ""}"`);
		const res = await runProgram("/usr/bin/xcrun", args, 15_000);
		if (res.code !== 0) throw new Error(res.stderr.trim() || "simctl log show failed");
		const all = res.stdout.split(/\r?\n/).filter(Boolean);
		const count = Math.max(10, Math.min(lines, 1000));
		return all.slice(-count).join("\n") || "(no recent log entries)";
	}

	cleanup(): void {
		try {
			this.proc?.kill();
		} catch {
			// ignore
		}
		this.proc = undefined;
	}
}

// ---- Unified Simulator Runtime & Loopback View Door ---------------------------------------------

/** How long a device glows after an agent drove it: the same linger as the browser's and app control's glow. */
const STEER_GLOW_MS = 5500;

/**
 * Most apksim instances that may run at once: as many as 60 % of this machine's memory holds at
 * ~350 MB each (a whole app process apiece), at least 4.
 */
export function maxApksim(totalBytes = os.totalmem()): number {
	return Math.max(4, Math.floor((totalBytes * 0.6) / (350 * 1024 * 1024)));
}

type ApksimFrameOut = { bytes: Buffer; mime: "image/png" | "image/jpeg"; width: number; height: number };
interface Pump {
	latest?: ApksimFrameOut;
	/** Sequence number of the last frame from the instance's frame server (SDL stand-in). */
	streamSeq?: number;
	seq: number;
	served: number;
	wantUntil: number;
	running: boolean;
	still: number;
	waiters: Array<() => void>;
}

class SimulatorRuntime {
	readonly ios: IosController;
	readonly android: AndroidController;
	readonly apksim: ApksimController;
	readonly imageSize: number;
	/** Running apksim instances (device ids), refreshed on every `/state` poll by pinging their sockets. */
	grid: string[] = [];
	/** Whether new apksim instances get system bars (the tab's global toggle). */
	systemBars = false;
	/** Device id -> until when it shows the steering glow (an agent drove it). */
	private steered = new Map<string, number>();
	/** Frame pumps of watched apksim instances: capture back to back while a client asks, keep only changed frames. */
	private pumps = new Map<string, Pump>();

	active?: SimulatorDevice;
	devices: SimulatorDevice[] = [];
	orientation: SimulatorOrientation = "portrait";
	missing?: { ios?: string; android?: string; apksim?: string };
	busy?: string;
	error?: string;

	private frameCache?: { bytes: Buffer; mime: "image/jpeg" | "image/png"; width: number; height: number; at: number };
	private frameInflight?: Promise<{ bytes: Buffer; mime: "image/jpeg" | "image/png"; width: number; height: number } | undefined>;
	private chromeCache?: { deviceId: string; meta: SimulatorChrome; png: Buffer };
	private chromeTriedFor?: string;
	private chromeInflight?: Promise<void>;
	private seq = 0;

	constructor(opts: SimulatorOptions) {
		this.ios = new IosController(opts.helperDir ?? path.join(os.tmpdir(), "pine-simulator"));
		this.android = new AndroidController();
		this.apksim = new ApksimController(opts.helperDir, opts.devicesDir, (msg) => {
			this.busy = msg;
			this.changes++;
		});
		this.imageSize = Math.max(360, Math.min(Number(opts.imageSize) || 1080, 2048));
	}

	private invalidateFrame(): void {
		this.frameCache = undefined;
	}

	private clearChrome(): void {
		this.chromeCache = undefined;
		this.chromeTriedFor = undefined;
		this.chromeInflight = undefined;
	}

	/** Lazily composite Apple's installed `.devicechrome` once per active iOS simulator (never probes at startup). */
	private async ensureChrome(dev: SimulatorDevice | undefined): Promise<void> {
		if (!dev || dev.platform !== "ios") {
			this.clearChrome();
			return;
		}
		if (this.chromeCache?.deviceId === dev.id || this.chromeTriedFor === dev.id) return;
		if (this.chromeInflight) return this.chromeInflight;
		const id = dev.id;
		this.chromeTriedFor = id;
		this.chromeInflight = (async () => {
			try {
				const loaded = await this.ios.chrome(id);
				if (this.active?.id === id && loaded) {
					this.chromeCache = { deviceId: id, meta: loaded.meta, png: loaded.png };
				}
			} finally {
				this.chromeInflight = undefined;
			}
		})();
		return this.chromeInflight;
	}

	async chromePng(): Promise<Buffer | undefined> {
		const dev = this.active;
		if (!dev || dev.platform !== "ios") return undefined;
		await this.ensureChrome(dev);
		return this.chromeCache?.deviceId === dev.id ? this.chromeCache.png : undefined;
	}

	state(): SimulatorState {
		const chrome = this.active && this.chromeCache?.deviceId === this.active.id ? this.chromeCache.meta : undefined;
		return {
			open: Boolean(this.active),
			...(this.active ? { platform: this.active.platform, device: this.active } : {}),
			devices: this.devices,
			...(this.frameCache?.width && this.frameCache?.height ? { width: this.frameCache.width, height: this.frameCache.height } : {}),
			orientation: this.orientation,
			hasFrame: Boolean(this.frameCache),
			...(chrome ? { chrome } : {}),
			seq: this.seq,
			...(this.busy ? { busy: this.busy } : {}),
			...(this.error ? { error: this.error } : {}),
			...(this.missing ? { missing: this.missing } : {}),
			...(this.grid.length ? { grid: this.grid, apksimProfiles: APKSIM_PROFILES.filter((p) => p !== "auto"), apksimSystemBars: this.systemBars, apksimMaxSide: APKSIM_SIZE.max, apksimGroups: Object.entries(BUILTIN_GROUPS).map(([name, g]) => ({ name, about: g.about, devices: g.devices.map((d) => d.label) })) } : {}),
			...(this.steeringNow().length ? { steering: this.steeringNow() } : {}),
			...(this.apksim.restartingNow().length ? { restarting: this.apksim.restartingNow().map((n) => `apksim:${n}`) } : {}),
		};
	}

	/** An agent is driving (or just drove) this device: the tab glows it from the start of the action until the browser's glow would fade. */
	steer(id: string | undefined): void {
		if (id) this.steered.set(id, Date.now() + STEER_GLOW_MS);
	}

	private steeringNow(): string[] {
		const now = Date.now();
		for (const [id, until] of this.steered) if (until <= now) this.steered.delete(id);
		return [...this.steered.keys()];
	}

	/**
	 * System bars on one instance (`id`), or on all: the default for new instances, and every running
	 * instance pine started is restarted to match (4 at a time). A restart keeps the app's saved data.
	 */
	async setSystemBars(on: boolean, id?: string): Promise<void> {
		this.busy = id ? `${on ? "Adding" : "Removing"} system bars…` : `${on ? "Adding" : "Removing"} system bars on all…`;
		try {
			if (id) {
				if (!isApksimId(id)) throw new Error("System bars are an apksim setting.");
				await this.apksim.setSystemBars(id, on);
			} else {
				this.systemBars = on;
				await this.refreshGrid();
				await this.refreshDevices("android").catch(() => {});
				const ids = this.grid.filter((g) => this.apksim.startedByPine(g) && (this.devices.find((d) => d.id === g)?.systemBars === true) !== on);
				for (let i = 0; i < ids.length; i += 4) await Promise.allSettled(ids.slice(i, i + 4).map((g) => this.apksim.setSystemBars(g, on)));
			}
			this.invalidateFrame();
			await this.refreshDevices("android").catch(() => {});
			await this.refreshGrid();
		} finally {
			this.busy = undefined;
		}
	}

	/**
	 * Resize an apksim instance's display (live; the app gets a configuration change), or put it back
	 * to its profile's size with "reset".
	 */
	async resizeApksim(id: string, size: { width: number; height: number } | "reset"): Promise<string> {
		if (!isApksimId(id)) throw new Error("Only apksim instances can be resized. Pass an apksim:<instance> device.");
		const dev = await this.apksim.resize(id, size);
		this.remember(dev);
		return `${dev.name} is now ${dev.screen?.width ?? "?"}x${dev.screen?.height ?? "?"} px${dev.natural ? ` (profile size ${dev.natural.width}x${dev.natural.height})` : ""}. Take a new sim_screenshot before tapping.`;
	}

	/** sim_resize: the named (or active) device, made active as the other tools do. */
	async resize(size: { width: number; height: number } | "reset", device?: string): Promise<string> {
		const dev = device ? await this.resolveActive(device) : this.active;
		if (!dev) throw new Error("No device is active. Start an app with sim_run_apk first.");
		return this.resizeApksim(dev.id, size);
	}

	/** Put a fresh entry for one device in the list (and the active device), e.g. after its size changed. */
	private remember(dev: SimulatorDevice): void {
		this.devices = this.devices.map((d) => (d.id === dev.id ? dev : d));
		if (this.active?.id === dev.id) {
			this.active = dev;
			this.invalidateFrame();
		}
		this.seq++;
	}

	/** Forget an active device that is gone (its instance stopped): the tab shows the grid or the picker again. */
	private dropActive(): void {
		this.active = this.grid.length ? this.devices.find((d) => d.id === this.grid[0]) : undefined;
		this.invalidateFrame();
		this.clearChrome();
		if (this.error === APKSIM_GONE) this.error = undefined;
	}

	/** Which apksim instances are running now (pings known control sockets; spawns nothing). */
	async refreshGrid(): Promise<void> {
		const names = await this.apksim.running();
		// A device restarting in place keeps its tile (the tab blurs its last frame) instead of leaving and coming back.
		const down = this.apksim.restartingNow().map((n) => `apksim:${n}`);
		const up = names.map((n) => `apksim:${n}`);
		// The order stays as it was, so no tile jumps to another row (a moved tile starts over, blank).
		const keep = this.grid.filter((id) => up.includes(id) || down.includes(id));
		this.grid = [...keep, ...up.filter((id) => !keep.includes(id))];
		for (const id of this.pumps.keys()) if (!this.grid.includes(id)) this.pumps.delete(id);
		// The active instance quit or was removed elsewhere: leave the tab, as a device that is gone does,
		// instead of reporting a failed frame on every poll.
		if (this.active && isApksimId(this.active.id) && !this.grid.includes(this.active.id)) this.dropActive();
	}

	/**
	 * Latest frame of one apksim instance (grid tile or the active one). While a client keeps asking,
	 * a pump captures back to back (apksim encodes a PNG in ~60-90 ms), drops frames identical to
	 * the last one, and slows to a few captures a second while the screen stays still. `wait`: a
	 * long poll — hold the answer until a frame newer than the last one served (at most 1.5 s).
	 */
	async tileFrame(id: string, wait = false, edge = 1280): Promise<ApksimFrameOut | undefined> {
		if (!isApksimId(id)) return undefined;
		let p = this.pumps.get(id);
		if (!p) this.pumps.set(id, (p = { seq: 0, served: 0, wantUntil: 0, running: false, still: 0, waiters: [] }));
		// Fast path: the instance streams its own frames (vsync rate, JPEG, waits in the instance).
		if (this.apksim.streams(id)) {
			const f = await this.apksim.streamFrame(id, wait ? (p.streamSeq ?? 0) : 0, edge).catch(() => undefined);
			if (f) {
				if (f.bytes) {
					p.streamSeq = f.seq;
					p.latest = { bytes: f.bytes, mime: "image/jpeg", width: f.width, height: f.height };
					if (this.active?.id === id) this.seq++;
				}
				if (p.latest) return p.latest;
			}
		}
		p.wantUntil = Date.now() + 2_000;
		if (!p.running) void this.runPump(id, p);
		if (!p.latest || (wait && p.seq === p.served)) {
			await new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, p.latest ? 1_500 : 3_000);
				p.waiters.push(() => {
					clearTimeout(timer);
					resolve();
				});
			});
		}
		p.served = p.seq;
		return p.latest;
	}

	/** Input just went to this instance: capture at full speed again. */
	private kick(id: string): void {
		const p = this.pumps.get(id);
		if (p) p.still = 0;
		if (this.active?.id === id) this.invalidateFrame();
	}

	private async runPump(id: string, p: Pump): Promise<void> {
		p.running = true;
		try {
			while (Date.now() < p.wantUntil) {
				const f = await this.apksim.screenshot(id).catch(() => undefined);
				if (!f) {
					await new Promise((r) => setTimeout(r, 300));
					continue;
				}
				if (p.latest && p.latest.bytes.equals(f.bytes)) {
					// Still screen: back off to ~4 captures a second until the next input or change.
					p.still++;
					if (p.still > 3) await new Promise((r) => setTimeout(r, Math.min(250, 40 * p.still)));
					continue;
				}
				p.still = 0;
				p.latest = f;
				p.seq++;
				if (this.active?.id === id) {
					this.frameCache = { ...f, at: Date.now() };
					this.seq++;
				}
				for (const w of p.waiters.splice(0)) w();
			}
		} finally {
			p.running = false;
			for (const w of p.waiters.splice(0)) w();
		}
	}

	/**
	 * Counts device changes (runs, copies, stops). A device list read while one happened is older than
	 * the change and is thrown away: listing takes seconds (xcrun, adb, apksim), and the tab probes while
	 * a run copies devices; its snapshot would undo the run (no followers, the active device dropped).
	 */
	private changes = 0;

	async refreshDevices(platform: SimulatorPlatform | "all" = "all"): Promise<{ devices: SimulatorDevice[]; missing?: { ios?: string; android?: string; apksim?: string } }> {
		const before = this.changes;
		const stale = () => this.changes !== before;
		const out: SimulatorDevice[] = [];
		const missing: { ios?: string; android?: string; apksim?: string } = {};
		if (platform === "all" || platform === "ios") {
			const r = await this.ios.listDevices();
			out.push(...r.devices);
			if (r.missing) missing.ios = r.missing;
		}
		if (platform === "all" || platform === "android") {
			const [r, ap] = await Promise.all([this.android.listDevices(), this.apksim.listDevices().catch(() => ({ devices: [] as SimulatorDevice[], missing: undefined }))]);
			out.push(...r.devices, ...ap.devices);
			// No Android SDK is fine when apksim is there: it needs neither adb nor an emulator.
			const apksimReady = ap.devices.length > 0 || (await this.apksim.available());
			if (r.missing && !apksimReady) missing.android = r.missing;
			// Only where apksim can run: elsewhere it is not offered, so nothing is missing either.
			if (!apksimReady && apksimHostSupported()) missing.apksim = this.apksim.missing();
			if (stale()) return { devices: out, missing: Object.keys(missing).length ? missing : undefined };
			this.grid = ap.devices.filter((d) => d.state === "booted").map((d) => d.id);
		}
		if (stale()) return { devices: out, missing: Object.keys(missing).length ? missing : undefined };
		if (platform === "all") {
			this.devices = out;
			this.missing = Object.keys(missing).length ? missing : undefined;
		} else {
			// Merge refreshed platform without wiping the other platform's list.
			this.devices = [...this.devices.filter((d) => d.platform !== platform), ...out];
			const nextMissing = { ...(this.missing ?? {}) };
			for (const key of platform === "android" ? (["android", "apksim"] as const) : ([platform] as const)) {
				if (missing[key]) nextMissing[key] = missing[key];
				else delete nextMissing[key];
			}
			this.missing = Object.keys(nextMissing).length ? nextMissing : undefined;
		}
		if (this.active) {
			const still = this.devices.find((d) => d.id === this.active!.id);
			if (still) this.active = still;
			else if (platform === "all" || platform === this.active.platform) {
				if (this.active.platform === "android") this.android.stopMdnsRelay(this.active.id);
				this.active = undefined;
			}
		}
		return { devices: out, missing: Object.keys(missing).length ? missing : undefined };
	}

	private async resolveActive(deviceArg?: string, platformArg?: SimulatorPlatform): Promise<SimulatorDevice> {
		if (!deviceArg && this.active && (!platformArg || this.active.platform === platformArg)) {
			return this.active;
		}
		return this.boot(deviceArg, platformArg);
	}

	async boot(deviceArg?: string, platformArg?: SimulatorPlatform): Promise<SimulatorDevice> {
		this.error = undefined;
		this.busy = deviceArg ? `Booting ${deviceArg}…` : "Booting simulator…";
		try {
			const { devices, missing } = await this.refreshDevices(platformArg ?? "all");
			let platform = platformArg;
			if (deviceArg === "apksim") throw new Error("apksim needs an app to run: call sim_run_apk with an .apk path (or sim_boot an existing apksim:<instance>).");
			if (!platform && deviceArg) {
				const found = devices.find(
					(d) =>
						d.id.toLowerCase() === deviceArg.toLowerCase() ||
						d.name.toLowerCase() === deviceArg.toLowerCase() ||
						d.id === `avd:${deviceArg}` ||
						d.name.toLowerCase().includes(deviceArg.toLowerCase()),
				);
				if (found) platform = found.platform;
				else if (/^emulator-|^avd:|^apksim:/i.test(deviceArg)) platform = "android";
				else if (/^[0-9a-f-]{36}$/i.test(deviceArg)) platform = "ios";
			}
			if (!platform) {
				// Pick an already-booted device first, else prefer iOS on macOS when available, else Android.
				const booted = devices.find((d) => d.state === "booted");
				if (booted) platform = booted.platform;
				else if (devices.some((d) => d.platform === "ios")) platform = "ios";
				else if (devices.some((d) => d.platform === "android")) platform = "android";
				else {
					const hints = [missing?.ios, missing?.android].filter(Boolean).join(" ");
					throw new Error(hints || "No iOS simulators or Android emulators/devices found.");
				}
			}

			const prev = this.active;
			const named = deviceArg
				? devices.find((d) => d.id === deviceArg || d.name === deviceArg) ?? (isApksimId(deviceArg) ? { id: deviceArg } : undefined)
				: devices.find((d) => d.state === "booted" && d.platform === platform);
			const dev =
				platform === "ios"
					? await this.ios.boot(deviceArg)
					: named && isApksimId(named.id)
						? await this.apksim.boot(named.id)
						: await this.android.boot(deviceArg);
			// An emulator left for another device stops relaying mDNS (apksim devices have no relay).
			if (prev && prev.platform === "android" && !isApksimId(prev.id) && (dev.platform !== "android" || dev.id !== prev.id)) {
				this.android.stopMdnsRelay(prev.id);
			}
			this.active = dev;
			this.orientation = "portrait";
			this.invalidateFrame();
			this.clearChrome();
			await this.refreshDevices(dev.platform).catch(() => {});
			this.active = dev;
			if (dev.platform === "ios") await this.ensureChrome(dev);
			return dev;
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
			throw e;
		} finally {
			this.busy = undefined;
		}
	}

	/** Stop every running apksim instance pine started ("apksim" as a device); the owner's own stay. */
	async shutdownAllApksim(): Promise<string> {
		await this.refreshGrid();
		const ids = this.grid.filter((id) => this.apksim.startedByPine(id));
		const kept = this.grid.length - ids.length;
		this.busy = `Stopping ${ids.length} apksim instance${ids.length === 1 ? "" : "s"}…`;
		try {
			await Promise.all(ids.map((id) => this.apksim.stopDevice(id).catch(() => {})));
			if (this.active && isApksimId(this.active.id)) {
				this.active = undefined;
				this.invalidateFrame();
			}
			await this.refreshGrid();
			await this.refreshDevices("android").catch(() => {});
			return `Stopped ${ids.length} apksim instance${ids.length === 1 ? "" : "s"}${kept ? `; left ${kept} that pine did not start running` : ""}.`;
		} finally {
			this.busy = undefined;
		}
	}

	/**
	 * Add devices to an app's group (the owner's "+" in the Simulator tab): a profile or a group, with an
	 * optional overlay, as followers cloned from the app's primary.
	 */
	async addApksim(fromId: string | undefined, o: { profile?: string; group?: string; overlay?: unknown }): Promise<SimulatorDevice[]> {
		if (!apksimHostSupported()) throw new Error(this.apksim.missing());
		const source = fromId && isApksimId(fromId) ? fromId : this.active && isApksimId(this.active.id) ? this.active.id : this.grid[0];
		if (!source) throw new Error("No apksim device to add to. Start an app with sim_run_apk first.");
		const apk = await this.apksim.apkOf(source);
		if (!apk) throw new Error(`Pine does not know which APK ${source} runs, so it cannot add devices to it.`);
		return this.runApk(apk, { group: o.group, profiles: o.profile ? [o.profile] : undefined, overlay: o.overlay, by: "owner", addTo: true });
	}

	async shutdown(deviceArg?: string): Promise<string> {
		if (deviceArg === "apksim") return this.shutdownAllApksim();
		const target = deviceArg
			? this.devices.find((d) => d.id === deviceArg || d.name === deviceArg) ??
				(isApksimId(deviceArg) ? ({ id: deviceArg, name: apksimInstance(deviceArg), platform: "android", kind: "simulator", state: "booted" } as SimulatorDevice) : this.active)
			: this.active;
		if (!target) throw new Error("No active simulator to shut down.");
		this.busy = `Shutting down ${target.name}…`;
		try {
			if (target.platform === "ios") await this.ios.shutdown(target.id);
			// A follower goes with its data (it is a throwaway copy); the primary keeps the app's state.
			else if (isApksimId(target.id)) await this.apksim.stopDevice(target.id);
			else await this.android.shutdown(target.id);
			if (this.active?.id === target.id) {
				this.active = undefined;
				this.invalidateFrame();
				this.clearChrome();
			}
			await this.refreshDevices(target.platform).catch(() => {});
			if (!this.active && this.grid.length) {
				// Another apksim instance is still running: show it instead of an empty tab.
				this.active = this.devices.find((d) => d.id === this.grid[0]);
			}
			return `Shut down ${target.name}.`;
		} finally {
			this.busy = undefined;
		}
	}

	async capture(maxEdge = this.imageSize, force = false): Promise<{ bytes: Buffer; mime: "image/jpeg" | "image/png"; width: number; height: number } | undefined> {
		const dev = this.active;
		if (!dev) return undefined;
		if (!force && this.frameCache && Date.now() - this.frameCache.at < 16) {
			return this.frameCache;
		}
		if (this.frameInflight) return this.frameInflight;
		this.frameInflight = (async () => {
			try {
				const frame =
					dev.platform === "ios"
						? await this.ios.screenshot(dev.id, maxEdge, force ? 0.82 : 0.72)
						: isApksimId(dev.id)
							? await this.apksim.screenshot(dev.id)
							: await this.android.screenshot(dev.id, maxEdge, force);
				this.frameCache = { ...frame, at: Date.now() };
				this.seq++;
				this.error = undefined;
				return this.frameCache;
			} catch (e) {
				const why = e instanceof Error ? e.message : String(e);
				if (isApksimId(dev.id) && why === APKSIM_GONE) this.dropActive();
				else this.error = why;
				return undefined;
			} finally {
				this.frameInflight = undefined;
			}
		})();
		return this.frameInflight;
	}

	private async toRatio(x: number, y: number, normalized = false): Promise<{ rx: number; ry: number }> {
		if (normalized) return { rx: Math.min(Math.max(x, 0), 1), ry: Math.min(Math.max(y, 0), 1) };
		let w = this.frameCache?.width ?? 0;
		let h = this.frameCache?.height ?? 0;
		if (!w || !h) {
			const f = await this.capture(this.imageSize, true);
			w = f?.width ?? 0;
			h = f?.height ?? 0;
		}
		if (!w || !h) throw new Error("Take a screenshot first so pixel coordinates can be mapped to the device screen.");
		return { rx: Math.min(Math.max(x / w, 0), 1), ry: Math.min(Math.max(y / h, 0), 1) };
	}

	async tap(x: number, y: number, opts?: { holdMs?: number; normalized?: boolean; device?: string; platform?: SimulatorPlatform }): Promise<string> {
		const dev = await this.resolveActive(opts?.device, opts?.platform);
		const { rx, ry } = await this.toRatio(x, y, opts?.normalized);
		const holdMs = Number(opts?.holdMs) > 0 ? Number(opts?.holdMs) : 50;
		if (dev.platform === "ios") await this.ios.tap(dev.id, rx, ry, holdMs, this.orientation);
		else await (isApksimId(dev.id) ? this.apksim : this.android).tap(dev.id, rx, ry, holdMs);
		this.invalidateFrame();
		this.kick(dev.id);
		return `Tapped (${Math.round(rx * 100)}%, ${Math.round(ry * 100)}%) on ${dev.name}.`;
	}

	/** Tap an element by the name sim_views gives it (`Sign in`, `Filled#2`), on one apksim device. */
	async tapElement(element: string, opts?: { holdMs?: number; device?: string }): Promise<string> {
		if (!apksimHostSupported()) throw new Error(this.apksim.missing());
		const dev = await this.resolveActive(opts?.device);
		if (!isApksimId(dev.id)) throw new Error("element works on apksim devices (their view tree names what is on screen). Use x and y from a screenshot here.");
		const screen = await this.apksim.screen(dev.id);
		const e = findElement(screen, element);
		if (!e) throw new Error(`No "${element}" on ${dev.name}'s screen. Call sim_views to see the names there.`);
		await this.apksim.tap(dev.id, e.x / screen.width, e.y / screen.height, Number(opts?.holdMs) || 50);
		this.kick(dev.id);
		return `Tapped "${e.key}" on ${dev.name}${e.flags.includes("disabled") ? " (it is disabled)" : ""}.`;
	}

	/**
	 * The devices `device: "all"` acts on: every running apksim device of the active device's set (one
	 * app's primary and followers), or every running apksim device when the active one is in none.
	 */
	private async allDevices(): Promise<{ source: SimulatorDevice; devices: SimulatorDevice[] }> {
		if (!apksimHostSupported()) throw new Error(this.apksim.missing());
		const source = this.active;
		if (!source || !isApksimId(source.id)) throw new Error('device "all" acts on apksim devices: start them with sim_run_apk first.');
		await this.refreshGrid();
		const running = this.devices.filter((d) => isApksimId(d.id) && this.grid.includes(d.id));
		const devices = running.filter((d) => !source.set || d.set === source.set);
		if (!devices.some((d) => d.id === source.id)) devices.unshift(source);
		for (const d of devices) this.steer(d.id);
		return { source, devices };
	}

	/**
	 * After an action on all devices: which ones now show another screen than the active one (another
	 * window, or hardly any of its names), so the agent knows the devices went apart.
	 */
	private async drift(source: SimulatorDevice, devices: SimulatorDevice[]): Promise<string> {
		await new Promise((r) => setTimeout(r, 700));
		const screens = await Promise.all(devices.map((d) => this.apksim.screen(d.id).catch(() => undefined)));
		const at = devices.findIndex((d) => d.id === source.id);
		const base = screens[at];
		if (!base) return "";
		const names = (s: ViewScreen) => new Set(s.elements.map((e) => e.label));
		const mine = names(base);
		const apart: string[] = [];
		devices.forEach((d, i) => {
			const s = screens[i];
			if (i === at || !s) return;
			const theirs = names(s);
			const shared = [...theirs].filter((n) => mine.has(n)).length;
			if (s.window !== base.window || (Math.min(mine.size, theirs.size) > 0 && shared / Math.min(mine.size, theirs.size) < 0.3)) apart.push(d.label ?? d.name);
		});
		return apart.length ? `\nNot on the same screen as ${source.label ?? source.name} any more: ${apart.join(", ")}. Look with sim_screenshot (all: true) before going on.` : "";
	}

	/**
	 * A tap on every device of the set. By `element`, or at (x, y) of the active device's screenshot: the
	 * element there is found by name on each other device and tapped where it is on that one. A device
	 * that does not show it is left alone and named in the answer.
	 */
	async tapAll(opts: { x?: number; y?: number; element?: string; holdMs?: number }): Promise<string> {
		const { source, devices } = await this.allDevices();
		const holdMs = Number(opts.holdMs) || 50;
		let key = opts.element?.trim();
		if (!key) {
			const { rx, ry } = await this.toRatio(Number(opts.x), Number(opts.y));
			const screen = await this.apksim.screen(source.id);
			const e = elementAt(screen, rx * screen.width, ry * screen.height);
			if (!e) {
				await this.apksim.tap(source.id, rx, ry, holdMs);
				this.kick(source.id);
				return `Nothing with a name is at that point on ${source.name}, so only it was tapped. Name an element (sim_views) to tap it on all devices.`;
			}
			key = e.key;
		}
		const lines = await Promise.all(
			devices.map(async (d) => {
				const who = d.label ?? d.name;
				try {
					const screen = await this.apksim.screen(d.id);
					const e = findElement(screen, key);
					if (!e) return `- ${who}: no "${key}" on screen, not tapped`;
					await this.apksim.tap(d.id, e.x / screen.width, e.y / screen.height, holdMs);
					this.kick(d.id);
					return `- ${who}: tapped${e.flags.includes("disabled") ? " (disabled)" : ""}`;
				} catch (err) {
					return `- ${who}: ${err instanceof Error ? err.message : String(err)}`;
				}
			}),
		);
		this.invalidateFrame();
		return `Tapped "${key}" on all ${devices.length} devices:\n${lines.join("\n")}${await this.drift(source, devices)}`;
	}

	/**
	 * A swipe on every device of the set, from (x, y) to (to_x, to_y) of the active device's screenshot.
	 * Each device starts on the same element (else at the same place on its screen) and moves as far in
	 * dp, so a list scrolls by the same amount of content on a phone and a tablet.
	 */
	async swipeAll(x1: number, y1: number, x2: number, y2: number, durationMs = 300): Promise<string> {
		const { source, devices } = await this.allDevices();
		const p1 = await this.toRatio(x1, y1);
		const p2 = await this.toRatio(x2, y2);
		const base = await this.apksim.screen(source.id);
		const from = elementAt(base, p1.rx * base.width, p1.ry * base.height);
		const dpX = ((p2.rx - p1.rx) * base.width * 160) / base.densityDpi;
		const dpY = ((p2.ry - p1.ry) * base.height * 160) / base.densityDpi;
		const lines = await Promise.all(
			devices.map(async (d) => {
				const who = d.label ?? d.name;
				try {
					const s = d.id === source.id ? base : await this.apksim.screen(d.id);
					const e = from && d.id !== source.id ? findElement(s, from.key) : undefined;
					const sx = d.id === source.id ? p1.rx * s.width : (e?.x ?? p1.rx * s.width);
					const sy = d.id === source.id ? p1.ry * s.height : (e?.y ?? p1.ry * s.height);
					const ex = Math.min(Math.max(sx + (dpX * s.densityDpi) / 160, 0), s.width - 1);
					const ey = Math.min(Math.max(sy + (dpY * s.densityDpi) / 160, 0), s.height - 1);
					await this.apksim.swipe(d.id, sx / s.width, sy / s.height, ex / s.width, ey / s.height, durationMs);
					this.kick(d.id);
					return `- ${who}: swiped${d.id === source.id ? "" : e ? ` from "${e.key}"` : " (same place on its screen)"}`;
				} catch (err) {
					return `- ${who}: ${err instanceof Error ? err.message : String(err)}`;
				}
			}),
		);
		this.invalidateFrame();
		return `Swiped on all ${devices.length} devices:\n${lines.join("\n")}${await this.drift(source, devices)}`;
	}

	/** Type into the focused field of every device of the set (tap the field on all first). */
	async typeAll(text: string, submit: boolean): Promise<string> {
		const { source, devices } = await this.allDevices();
		const lines = await Promise.all(
			devices.map(async (d) => {
				try {
					await this.apksim.typeText(d.id, text, submit);
					this.kick(d.id);
					return `- ${d.label ?? d.name}: typed`;
				} catch (err) {
					return `- ${d.label ?? d.name}: ${err instanceof Error ? err.message : String(err)}`;
				}
			}),
		);
		this.invalidateFrame();
		return `Typed ${text.length} character${text.length === 1 ? "" : "s"} on all ${devices.length} devices:\n${lines.join("\n")}${submit ? await this.drift(source, devices) : ""}`;
	}

	/** A button (back, menu, a remote key) on every device of the set. */
	async buttonAll(button: string): Promise<string> {
		const { source, devices } = await this.allDevices();
		const lines = await Promise.all(
			devices.map(async (d) => {
				try {
					await this.apksim.button(d.id, button, "portrait");
					if (button.startsWith("rotate_")) this.remember(await this.apksim.describe(d.id));
					this.kick(d.id);
					return `- ${d.label ?? d.name}: pressed`;
				} catch (err) {
					return `- ${d.label ?? d.name}: ${err instanceof Error ? err.message : String(err)}`;
				}
			}),
		);
		this.invalidateFrame();
		return `Pressed ${button} on all ${devices.length} devices:\n${lines.join("\n")}${await this.drift(source, devices)}`;
	}

	async swipe(x1: number, y1: number, x2: number, y2: number, opts?: { durationMs?: number; normalized?: boolean; device?: string; platform?: SimulatorPlatform }): Promise<string> {
		const dev = await this.resolveActive(opts?.device, opts?.platform);
		const p1 = await this.toRatio(x1, y1, opts?.normalized);
		const p2 = await this.toRatio(x2, y2, opts?.normalized);
		const durationMs = Number(opts?.durationMs) > 0 ? Number(opts?.durationMs) : 300;
		if (dev.platform === "ios") await this.ios.swipe(dev.id, p1.rx, p1.ry, p2.rx, p2.ry, durationMs, this.orientation);
		else await (isApksimId(dev.id) ? this.apksim : this.android).swipe(dev.id, p1.rx, p1.ry, p2.rx, p2.ry, durationMs);
		this.invalidateFrame();
		this.kick(dev.id);
		return `Swiped on ${dev.name}.`;
	}

	async typeText(text: string, opts?: { submit?: boolean; device?: string; platform?: SimulatorPlatform }): Promise<string> {
		const dev = await this.resolveActive(opts?.device, opts?.platform);
		if (dev.platform === "ios") await this.ios.typeText(dev.id, text, opts?.submit === true);
		else await (isApksimId(dev.id) ? this.apksim : this.android).typeText(dev.id, text, opts?.submit === true);
		this.invalidateFrame();
		return `Typed ${text.length} character${text.length === 1 ? "" : "s"} on ${dev.name}.`;
	}

	async pressKey(key: string, opts?: { device?: string; platform?: SimulatorPlatform }): Promise<string> {
		const dev = await this.resolveActive(opts?.device, opts?.platform);
		if (dev.platform === "ios") await this.ios.key(dev.id, key);
		else await (isApksimId(dev.id) ? this.apksim : this.android).key(dev.id, key);
		this.invalidateFrame();
		return `Pressed ${key} on ${dev.name}.`;
	}

	async button(button: string, opts?: { device?: string; platform?: SimulatorPlatform }): Promise<string> {
		const dev = await this.resolveActive(opts?.device, opts?.platform);
		if (dev.platform === "ios") this.orientation = await this.ios.button(dev.id, button, this.orientation);
		else this.orientation = await (isApksimId(dev.id) ? this.apksim : this.android).button(dev.id, button, this.orientation);
		// A turned apksim display swaps its sides: the tab's resize handle needs the new size.
		if (isApksimId(dev.id) && button.startsWith("rotate_")) this.remember(await this.apksim.describe(dev.id));
		this.invalidateFrame();
		return `Pressed ${button} on ${dev.name}.`;
	}

	async install(appPath: string, opts?: { device?: string; platform?: SimulatorPlatform }): Promise<string> {
		const resolved = path.resolve(appPath);
		if (!fs.existsSync(resolved)) throw new Error(`App path not found: ${resolved}`);
		const inferred: SimulatorPlatform | undefined = opts?.platform ?? (/\.apk$/i.test(resolved) ? "android" : /\.app$/i.test(resolved) ? "ios" : undefined);
		const dev = await this.resolveActive(opts?.device, inferred);
		if (isApksimId(dev.id)) {
			// One app per apksim instance: put the new APK into the same instance and start it again.
			await this.apksim.shutdown(dev.id);
			const again = await this.apksim.start({ apk: resolved, instance: apksimInstance(dev.id) });
			this.active = again;
			this.invalidateFrame();
			return `Installed and started ${path.basename(resolved)} in ${again.name} (apksim).`;
		}
		const msg = dev.platform === "ios" ? await this.ios.install(dev.id, resolved) : await this.android.install(dev.id, resolved);
		this.invalidateFrame();
		return `${msg} (${dev.name})`;
	}

	async launch(appId: string, opts?: { stop?: boolean; device?: string; platform?: SimulatorPlatform }): Promise<string> {
		const dev = await this.resolveActive(opts?.device, opts?.platform);
		const msg =
			dev.platform === "ios"
				? await this.ios.launch(dev.id, appId, opts?.stop === true)
				: await (isApksimId(dev.id) ? this.apksim : this.android).launch(dev.id, appId, opts?.stop === true);
		this.invalidateFrame();
		return `${msg} (${dev.name})`;
	}

	async openUrl(url: string, opts?: { device?: string; platform?: SimulatorPlatform }): Promise<string> {
		const dev = await this.resolveActive(opts?.device, opts?.platform);
		if (dev.platform === "ios") await this.ios.openUrl(dev.id, url);
		else await (isApksimId(dev.id) ? this.apksim : this.android).openUrl(dev.id, url);
		this.invalidateFrame();
		return `Opened ${url} on ${dev.name}.`;
	}

	async logs(opts?: { app?: string; lines?: number; device?: string; platform?: SimulatorPlatform }): Promise<string> {
		const dev = await this.resolveActive(opts?.device, opts?.platform);
		if (isApksimId(dev.id)) return this.apksim.logs(dev.id, opts?.lines);
		return dev.platform === "ios" ? this.ios.logs(dev.id, opts?.app, opts?.lines) : this.android.logs(dev.id, opts?.app, opts?.lines);
	}

	/** Start an APK in one or more apksim instances (one per profile, `count` copies each); the last becomes active. */
	/**
	 * Run an APK on a group of devices: the app's primary (created, reused, or upgraded in place for a new
	 * build) and a follower per other device, cloned from the primary's data. `group` is a built-in group
	 * or a profile; `profiles` a list of profiles; `overlay` adds permutation axes (every combination is a
	 * device). With addTo, the primary stays as it is and the devices are added beside it.
	 */
	async runApk(
		apk: string,
		opts: { group?: string; profiles?: string[]; overlay?: unknown; fresh?: boolean; systemBars?: boolean; by?: "owner" | "agent"; addTo?: boolean },
	): Promise<SimulatorDevice[]> {
		const systemBars = opts.systemBars ?? this.systemBars;
		const resolved = path.resolve(apk);
		if (!fs.existsSync(resolved)) throw new Error(`APK not found: ${resolved}`);
		const { entries } = groupEntries(opts.group, opts.profiles?.length ? opts.profiles : opts.group ? undefined : ["phone"]);
		const { devices, problems } = expandGroup(entries, opts.overlay);
		if (!devices.length) throw new Error(problems[0] ?? "No devices to start: give a group or profiles.");
		// Each device is a whole app process (~350 MB); the limit keeps one request from filling the machine.
		const limit = maxApksim();
		await this.refreshGrid();
		if (devices.length > limit) {
			throw new Error(`That is ${devices.length} devices; this machine runs at most ${limit} at once (60 % of its memory). Use fewer overlay values or a smaller group.`);
		}
		this.error = undefined;
		this.busy = `Starting ${devices.length} device${devices.length === 1 ? "" : "s"} for ${path.basename(resolved)}…`;
		this.changes++;
		try {
			const { started, failed, upgraded } = await this.apksim.runSet({
				apk: resolved,
				devices,
				// Adding to a group: the primary stays the device it is; every device asked for is a follower.
				addOnly: opts.addTo,
				fresh: opts.fresh,
				systemBars,
				by: opts.by ?? "agent",
				...(opts.group || opts.overlay ? { group: { ...(opts.group ? { name: opts.group } : {}), ...(opts.overlay && typeof opts.overlay === "object" ? { overlay: opts.overlay as Record<string, unknown> } : {}) } } : {}),
			});
			this.active = started[started.length - 1] ?? started[0];
			this.orientation = "portrait";
			this.invalidateFrame();
			this.clearChrome();
			await this.refreshDevices("android").catch(() => {});
			await this.refreshGrid();
			const why = this.apksim.takeSdlWhy();
			const packNote = this.apksim.takePackNote();
			const notes = [...problems, ...failed, ...(packNote ? [packNote] : []), ...(upgraded ? ["Every device restarted in place with this build (each kept its data)."] : [])];
			if (failed.length || why) this.error = failed[0] ?? why;
			this.lastRunNotes = notes;
			return started;
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
			throw e;
		} finally {
			this.busy = undefined;
			this.changes++;
		}
	}

	/** A device-set operation from the tab, with a busy line and the device list refreshed after. */
	private async deviceOp(busy: string, fn: () => Promise<SimulatorDevice>): Promise<void> {
		this.busy = busy;
		this.changes++;
		try {
			const dev = await fn();
			await this.refreshDevices("android").catch(() => {});
			await this.refreshGrid();
			this.remember(dev);
		} finally {
			this.busy = undefined;
			this.changes++;
		}
	}

	/** sim_fork: copy a device (default: the active one) into a throwaway follower, optionally as another device. */
	async fork(device: string | undefined, profile: string | undefined, overlay: unknown): Promise<SimulatorDevice> {
		const src = device ? await this.resolveActive(device) : this.active;
		if (!src || !isApksimId(src.id)) throw new Error("sim_fork copies apksim devices: pass device \"apksim:<name>\" or start one with sim_run_apk.");
		// An overlay needs a base profile: the one given, or the original's when it is a plain apksim profile.
		const base = profile ?? (APKSIM_PROFILES as readonly string[]).find((p) => p === src.label?.split(" · ")[0]);
		if (overlay && !base) throw new Error("Give profile with overlay: the copy's device is not a plain apksim profile.");
		const spec = base && (profile || overlay) ? expandGroup(groupEntries(undefined, [base]).entries, overlay).devices[0] : undefined;
		this.busy = `Copying ${src.name}…`;
		this.changes++;
		try {
			const dev = await this.apksim.fork(src.id, spec);
			await this.refreshDevices("android").catch(() => {});
			await this.refreshGrid();
			return dev;
		} finally {
			this.busy = undefined;
			this.changes++;
		}
	}

	/** What the last runApk wants the agent to know (skipped overlay values, failed devices, an upgrade). */
	lastRunNotes: string[] = [];

	async views(opts?: { device?: string }): Promise<string> {
		const dev = opts?.device ? await this.resolveActive(opts.device) : this.active;
		if (!dev) throw new Error("No device is active. Start an app with sim_run_apk first.");
		if (!isApksimId(dev.id)) throw new Error("sim_views reads the app's view tree from apksim instances only. Use sim_screenshot for other devices.");
		return this.apksim.views(dev.id);
	}

	/** One frame of every running apksim instance, for an agent to compare them side by side. */
	async captureAll(): Promise<Array<{ id: string; frame: { bytes: Buffer; mime: "image/png"; width: number; height: number } }>> {
		await this.refreshGrid();
		const shots = await Promise.all(this.grid.map(async (id) => ({ id, frame: await this.apksim.screenshot(id).catch(() => undefined) })));
		return shots.filter((s): s is { id: string; frame: { bytes: Buffer; mime: "image/png"; width: number; height: number } } => Boolean(s.frame));
	}

	/** Owner input on a grid tile that is not the active device (apksim only): acts there without switching. */
	private async tileOp(id: string, action: string, op: Record<string, any>): Promise<void> {
		const ap = this.apksim;
		if (action === "pointer_down" || action === "pointer_move" || action === "pointer_up") {
			await ap.pointer(id, action === "pointer_down" ? "down" : action === "pointer_move" ? "move" : "up", Number(op.x), Number(op.y));
		} else if (action === "scroll") {
			await ap.scroll(id, Number(op.x), Number(op.y), Number(op.dy), Number(op.dx));
		} else if (action === "tap") {
			await ap.tap(id, Number(op.x), Number(op.y), Number(op.holdMs) || 50);
		} else if (action === "swipe") {
			await ap.swipe(id, Number(op.x1), Number(op.y1), Number(op.x2), Number(op.y2), Number(op.durationMs) || 260);
		} else if (action === "text" && typeof op.text === "string" && op.text) {
			await ap.typeText(id, op.text, op.submit === true);
		} else if (action === "key" && typeof op.key === "string" && op.key) {
			await ap.key(id, op.key);
		} else if (action === "button" && typeof op.button === "string" && op.button) {
			await ap.button(id, op.button, "portrait");
			if (op.button.startsWith("rotate_")) this.remember(await ap.describe(id));
		} else if (action === "apksim_resize") {
			await this.resizeApksim(id, op.reset === true ? "reset" : { width: Number(op.width), height: Number(op.height) });
		} else if (action === "shutdown") {
			await this.shutdown(id);
		} else if (action === "apksim_bars" && typeof op.on === "boolean") {
			await this.setSystemBars(op.on, id);
		} else if (action === "select" || action === "boot") {
			await this.boot(id, "android");
		}
		this.kick(id);
	}

	async pointer(phase: "down" | "move" | "up", xRatio: number, yRatio: number): Promise<void> {
		const dev = this.active;
		if (!dev) return;
		if (dev.platform === "ios") await this.ios.pointer(dev.id, phase, xRatio, yRatio, this.orientation);
		else await (isApksimId(dev.id) ? this.apksim : this.android).pointer(dev.id, phase, xRatio, yRatio);
		this.invalidateFrame();
		this.kick(dev.id);
	}

	async handleOwnerOp(op: Record<string, any>): Promise<SimulatorState> {
		const action = String(op?.do ?? "");
		try {
			this.error = undefined;
			const tile = typeof op.device === "string" && isApksimId(op.device) && op.device !== this.active?.id ? op.device : undefined;
			if (tile && action !== "refresh") {
				await this.tileOp(tile, action, op);
				// Pings every instance, so only when the set of instances can have changed (not on every pointer move).
				if (action === "shutdown" || action === "select" || action === "boot") await this.refreshGrid();
				return this.state();
			}
			if (action === "boot" || action === "select") {
				const platform = op.platform === "ios" || op.platform === "android" ? op.platform : undefined;
				await this.boot(typeof op.id === "string" ? op.id : undefined, platform);
				await this.capture(this.imageSize, true);
			} else if (action === "shutdown") {
				await this.shutdown(typeof op.id === "string" ? op.id : undefined);
			} else if (action === "refresh") {
				await this.refreshDevices("all");
			} else if (action === "apksim_add") {
				const name = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9._-]{1,60}$/.test(v) ? v : undefined);
				await this.addApksim(typeof op.id === "string" ? op.id : undefined, { profile: name(op.profile), group: name(op.group), overlay: op.overlay });
			} else if (action === "apksim_refresh" && typeof op.id === "string" && isApksimId(op.id)) {
				await this.deviceOp("Refreshing from the primary…", () => this.apksim.refresh(op.id));
			} else if (action === "apksim_make_primary" && typeof op.id === "string" && isApksimId(op.id)) {
				await this.deviceOp("Making it the primary…", () => this.apksim.makePrimary(op.id));
			} else if (action === "apksim_fork" && typeof op.id === "string" && isApksimId(op.id)) {
				await this.deviceOp("Copying the device…", () => this.apksim.fork(op.id));
			} else if (action === "apksim_bars" && typeof op.on === "boolean") {
				await this.setSystemBars(op.on, typeof op.id === "string" ? op.id : undefined);
			} else if (action === "apksim_resize" && this.active) {
				await this.resizeApksim(this.active.id, op.reset === true ? "reset" : { width: Number(op.width), height: Number(op.height) });
			} else if (action === "apksim_stop_all") {
				await this.shutdownAllApksim();
			} else if (action === "pointer_down" || action === "pointer_move" || action === "pointer_up") {
				const phase = action === "pointer_down" ? "down" : action === "pointer_move" ? "move" : "up";
				await this.pointer(phase, Number(op.x), Number(op.y));
			} else if (action === "scroll" && this.active && isApksimId(this.active.id)) {
				await this.apksim.scroll(this.active.id, Number(op.x), Number(op.y), Number(op.dy), Number(op.dx));
				this.kick(this.active.id);
			} else if (action === "tap") {
				await this.tap(Number(op.x), Number(op.y), { holdMs: Number(op.holdMs) || 50, normalized: true });
			} else if (action === "swipe") {
				await this.swipe(Number(op.x1), Number(op.y1), Number(op.x2), Number(op.y2), { durationMs: Number(op.durationMs) || 260, normalized: true });
			} else if (action === "text" && typeof op.text === "string" && op.text) {
				await this.typeText(op.text, { submit: op.submit === true });
			} else if (action === "key" && typeof op.key === "string" && op.key) {
				await this.pressKey(op.key);
			} else if (action === "button" && typeof op.button === "string" && op.button) {
				await this.button(op.button);
			} else if (action === "open_url" && typeof op.url === "string" && op.url.trim()) {
				await this.openUrl(op.url.trim());
			}
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
		}
		return this.state();
	}

	cleanup(): void {
		this.ios.cleanup();
		this.android.cleanup();
		this.apksim.cleanup();
	}
}

// ---- Loopback HTTP door (for daemon -> Code pane UI) --------------------------------------------

function startSimulatorDoor(file: string, runtime: SimulatorRuntime): () => void {
	const token = crypto.randomBytes(32).toString("hex");
	const server = http.createServer(async (req, res) => {
		if (req.headers.authorization !== `Bearer ${token}`) {
			res.writeHead(401).end();
			return;
		}
		const url = new URL(req.url ?? "/", "http://127.0.0.1");
		const json = (status: number, body: unknown) => {
			res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
		};
		try {
			if (req.method === "GET" && url.pathname === "/state") {
				await runtime.refreshGrid().catch(() => {});
				return json(200, runtime.state());
			}
			if (req.method === "GET" && url.pathname === "/devices") {
				await runtime.refreshDevices("all");
				return json(200, runtime.state());
			}
			if (req.method === "GET" && url.pathname === "/frame") {
				const device = url.searchParams.get("device") ?? (runtime.active && isApksimId(runtime.active.id) ? runtime.active.id : null);
				const wait = url.searchParams.get("wait") === "1";
				const edge = Math.min(4096, Math.max(120, Number(url.searchParams.get("edge")) || 1280));
				// A device restarting in place sends nothing: the tab keeps its last frame instead of the launch's black ones.
				const shown = device ?? runtime.active?.id;
				if (shown && isApksimId(shown) && runtime.apksim.restartingNow().includes(shown.slice("apksim:".length))) return void res.writeHead(204).end();
				const frame = device ? await runtime.tileFrame(device, wait, edge) : await runtime.capture(runtime.imageSize);
				if (!frame) return void res.writeHead(204).end();
				res.writeHead(200, { "content-type": frame.mime, "cache-control": "no-store" }).end(frame.bytes);
				return;
			}
			if (req.method === "GET" && url.pathname === "/chrome") {
				const png = await runtime.chromePng();
				if (!png) return void res.writeHead(204).end();
				res.writeHead(200, { "content-type": "image/png", "cache-control": "private, max-age=300" }).end(png);
				return;
			}
			if (req.method === "POST" && url.pathname === "/input") {
				const chunks: Buffer[] = [];
				let size = 0;
				for await (const c of req) {
					size += c.length;
					if (size > 1_000_000) return json(413, { error: "body too large" });
					chunks.push(c);
				}
				const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
				const next = await runtime.handleOwnerOp(body);
				return json(200, next);
			}
			res.writeHead(404).end();
		} catch (e) {
			json(500, { error: e instanceof Error ? e.message : String(e) });
		}
	});
	server.listen(0, "127.0.0.1", () => {
		const addr = server.address();
		if (!addr || typeof addr === "string") return;
		fs.mkdirSync(path.dirname(file), { recursive: true });
		const tmp = `${file}.${process.pid}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify({ port: addr.port, token }), { mode: 0o600 });
		fs.renameSync(tmp, file);
	});
	return () => {
		try {
			server.close();
		} catch {
			// ignore
		}
		try {
			fs.rmSync(file, { force: true });
		} catch {
			// ignore
		}
	};
}

// ---- MCP Tool definitions -----------------------------------------------------------------------

const PLATFORM_PROP = { type: "string", enum: ["ios", "android"], description: "Target platform (optional if a device is already active or named)" };
const DEVICE_PROP = { type: "string", description: "Device UDID, Android serial, AVD name, apksim:<instance>, or simulator name (optional once booted)" };
/** For the actions that can go to every device of an apksim set at once. */
const DEVICE_ALL_PROP = {
	type: "string",
	description: 'A device as in sim_devices, or "all": every running apksim device of the active app\'s set at once (the same step on each, e.g. signing in on all), answered per device',
};

function buildTools(runtime: SimulatorRuntime, images: boolean): McpTool[] {
	const readOnly = { readOnlyHint: true };
	const list: McpTool[] = [
		{
			name: "sim_devices",
			description: "List available iOS simulators, Android emulators (AVDs), and connected USB/Wi-Fi Android phones.",
			inputSchema: {
				type: "object",
				properties: {
					platform: { type: "string", enum: ["all", "ios", "android"], description: "Filter by platform (default all)" },
				},
			},
			annotations: readOnly,
			async handler(args) {
				const p = args.platform === "ios" || args.platform === "android" ? args.platform : "all";
				const { devices, missing } = await runtime.refreshDevices(p);
				const lines: string[] = [];
				if (runtime.active) lines.push(`Active: ${runtime.active.name} [${runtime.active.platform}/${runtime.active.kind}, ${runtime.active.id}]`);
				if (devices.length) {
					for (const d of devices) {
						const extra = [d.platform, d.kind, d.state, d.runtime, d.wifi ? "wi-fi" : undefined].filter(Boolean).join(", ");
						lines.push(`- ${d.name} (${d.id}) [${extra}]`);
					}
				} else {
					lines.push("No simulators or devices found.");
				}
				if (missing?.ios) lines.push(`iOS note: ${missing.ios}`);
				if (missing?.android) lines.push(`Android note: ${missing.android}`);
				if (missing?.apksim) lines.push(`apksim note: ${missing.apksim}`);
				else if ((p === "all" || p === "android") && apksimHostSupported()) {
					lines.push("apksim: ready — use sim_run_apk with an .apk path to run native Android apps on one or more devices without booting an emulator (use sim_boot for WebView/Capacitor apps, Play services, or older Android versions).");
				}
				return lines.join("\n");
			},
		},
		{
			name: "sim_boot",
			description: "Boot or attach to an iOS Simulator, Android Emulator (headless), or connected Android phone and show it in the Simulator pane. For one native app's screens on many Android devices use sim_run_apk (apksim); use an emulator or phone for WebView/Capacitor apps, Play services, other apps, permission dialogs, notifications, older Android versions, or real hardware.",
			inputSchema: {
				type: "object",
				properties: {
					device: DEVICE_PROP,
					platform: PLATFORM_PROP,
				},
			},
			async handler(args) {
				const dev = await runtime.boot(typeof args.device === "string" ? args.device : undefined, args.platform === "ios" || args.platform === "android" ? args.platform : undefined);
				const frame = await runtime.capture(runtime.imageSize, true);
				const text = `Ready: ${dev.name} (${dev.platform} ${dev.kind}, id: ${dev.id})${frame?.width && frame?.height ? ` — screen ${frame.width}x${frame.height}` : ""}.`;
				if (images && frame) {
					return [{ type: "text", text }, { type: "image", data: frame.bytes.toString("base64"), mimeType: frame.mime }];
				}
				return text;
			},
		},
		{
			name: "sim_run_apk",
			description:
				"Run an .apk natively with apksim (no emulator; Macs with Apple silicon; runs on an Android 17 / API 37 runtime and works with APKs targeting older SDKs too, though WebView/Capacitor apps should use sim_boot) on a group of devices shown side by side in the Simulator pane. The first device is the app's primary: it keeps the app's data (sign in there once). Every other device is a follower: a throwaway copy of the primary's data on another device, removed when it stops. Running a new build (same .apk path after a rebuild) restarts every device in place with it, each keeping its data: call sim_run_apk again, not sim_boot. Groups: mobile (phone, foldable, tablet), wear (large watch, small watch), tv (720p, 1080p, 4K), or any single profile. overlay adds variations to every device, each combination one device, e.g. {\"night\": [false, true], \"fontScale\": [1, 1.3]}.",
			inputSchema: {
				type: "object",
				required: ["path"],
				properties: {
					path: { type: "string", description: "Absolute or workspace path to the .apk" },
					group: { type: "string", enum: [...Object.keys(BUILTIN_GROUPS), ...APKSIM_PROFILES], description: "A device group, or one profile (default: phone)" },
					profiles: {
						type: "array",
						items: { type: "string", enum: [...APKSIM_PROFILES] },
						description: "Devices as a list of profiles instead of a group (the first is the primary)",
					},
					overlay: {
						type: "object",
						description:
							"Variations for every device; each combination is one device. Axes: night (bool), fontScale (0.85-2), locale (\"ar-EG\"), densityDpi (120-640), systemBars (bool), orientation (\"portrait\"|\"landscape\"). A list gives several devices, a single value is a plain override.",
					},
					fresh: { type: "boolean", description: "Wipe the primary's data first (loses the app's state; followers are re-copied)" },
					systemBars: { type: "boolean", description: "Fake status and navigation bars (default: the Simulator tab's setting, off)" },
				},
			},
			async handler(args) {
				const started = await runtime.runApk(String(args.path ?? ""), {
					systemBars: typeof args.systemBars === "boolean" ? args.systemBars : undefined,
					group: typeof args.group === "string" && args.group ? args.group : undefined,
					profiles: Array.isArray(args.profiles) ? args.profiles.filter((p: unknown): p is string => typeof p === "string") : undefined,
					overlay: args.overlay,
					fresh: args.fresh === true,
					by: "agent",
				});
				const frame = await runtime.capture(runtime.imageSize, true);
				const lines = started.map((d) => `- ${d.id}: ${d.label ?? d.runtime ?? "apksim"}${d.role === "primary" ? " (primary, keeps the app's data)" : ""}`);
				const text = [
					`Running ${started.length} apksim device${started.length === 1 ? "" : "s"}; active: ${runtime.active?.id}.`,
					...lines,
					...runtime.lastRunNotes.map((n) => `Note: ${n}`),
					"Pass device: \"apksim:<name>\" to target one; sim_screenshot with all: true shows them all; sim_fork copies one.",
				].join("\n");
				return images && frame ? [{ type: "text", text }, { type: "image", data: frame.bytes.toString("base64"), mimeType: frame.mime }] : text;
			},
		},
		{
			name: "sim_fork",
			description:
				"Copy an apksim device (the primary or a follower) into a new throwaway follower with the same app data, e.g. to try a risky flow without touching the original. Optionally as another device (profile) or with an overlay. It is removed when it stops.",
			inputSchema: {
				type: "object",
				properties: {
					device: DEVICE_PROP,
					profile: { type: "string", enum: [...APKSIM_PROFILES], description: "Run the copy as this device (default: the same as the original)" },
					overlay: { type: "object", description: "Fixed variations for the copy, e.g. {\"night\": true, \"fontScale\": 1.3}" },
				},
			},
			async handler(args) {
				const dev = await runtime.fork(typeof args.device === "string" ? args.device : undefined, typeof args.profile === "string" ? args.profile : undefined, args.overlay);
				runtime.steer(dev.id);
				return `Copied to ${dev.id} (${dev.label ?? "copy"}). It is a throwaway follower: stopping it removes it.`;
			},
		},
		{
			name: "sim_views",
			description: "List what is on an apksim app's screen from its own view tree (text, descriptions, buttons, fields), each by the name sim_tap's element takes (the same name on every device of a set). apksim instances only.",
			inputSchema: {
				type: "object",
				properties: { device: DEVICE_PROP },
			},
			annotations: readOnly,
			async handler(args) {
				return runtime.views({ device: typeof args.device === "string" ? args.device : undefined });
			},
		},
		{
			name: "sim_resize",
			description: "Resize an apksim instance's display to width x height pixels (160 up to 4096 per side), live, like dragging a resizable window (a Wear watch stays square); reset: true puts the profile's size back. Use it to check how a layout adapts. apksim instances only.",
			inputSchema: {
				type: "object",
				properties: {
					width: { type: "number", description: "Display width in pixels" },
					height: { type: "number", description: "Display height in pixels" },
					reset: { type: "boolean", description: "Back to the profile's own size" },
					device: DEVICE_PROP,
				},
			},
			async handler(args) {
				if (args.reset !== true && !(Number(args.width) > 0 && Number(args.height) > 0)) throw new Error("Give width and height in pixels, or reset: true.");
				runtime.steer(typeof args.device === "string" ? args.device : runtime.active?.id);
				const done = await runtime.resize(args.reset === true ? "reset" : { width: Number(args.width), height: Number(args.height) }, typeof args.device === "string" ? args.device : undefined);
				runtime.steer(runtime.active?.id);
				return done;
			},
		},
		{
			name: "sim_shutdown",
			description: "Shut down a booted iOS Simulator, Android Emulator, or apksim device (an apksim follower is removed with its copy of the data, the primary keeps the app's data; device \"apksim\" stops all of this conversation's apksim devices; never shuts down physical phones).",
			inputSchema: {
				type: "object",
				properties: { device: DEVICE_PROP },
			},
			async handler(args) {
				return runtime.shutdown(typeof args.device === "string" ? args.device : undefined);
			},
		},
		{
			name: "sim_screenshot",
			description: "Capture the current simulator or phone screen. Use its pixel dimensions for sim_tap and sim_swipe coordinates. all: true captures every running apksim instance.",
			inputSchema: {
				type: "object",
				properties: {
					device: DEVICE_PROP,
					platform: PLATFORM_PROP,
					all: { type: "boolean", description: "One screenshot of each running apksim instance" },
				},
			},
			annotations: readOnly,
			async handler(args) {
				if (args.all === true) {
					const shots = await runtime.captureAll();
					if (!shots.length) throw new Error("No apksim instances are running. Start some with sim_run_apk.");
					const out: McpContent[] = [];
					for (const s of shots) {
						out.push({ type: "text", text: `${s.id} (${s.frame.width}x${s.frame.height} px)` });
						if (images) out.push({ type: "image", data: s.frame.bytes.toString("base64"), mimeType: s.frame.mime });
					}
					return out;
				}
				if (!runtime.active || args.device || args.platform) {
					await runtime.boot(typeof args.device === "string" ? args.device : undefined, args.platform === "ios" || args.platform === "android" ? args.platform : undefined);
				}
				const frame = await runtime.capture(runtime.imageSize, true);
				if (!frame) throw new Error(runtime.error || "Failed to capture simulator screenshot.");
				const dev = runtime.active!;
				const text = `${dev.name} (${dev.platform}, ${frame.width}x${frame.height} px)`;
				return images
					? [{ type: "text", text }, { type: "image", data: frame.bytes.toString("base64"), mimeType: frame.mime }]
					: text;
			},
		},
		{
			name: "sim_tap",
			description:
				'Tap at pixel coordinates (x, y) from the last sim_screenshot, or (apksim) an element by the name sim_views gives it. Use holdMs for a long press. device "all" taps the same element on every device of the set, wherever it is on each.',
			inputSchema: {
				type: "object",
				properties: {
					x: { type: "number", description: "Pixels from left edge of last screenshot" },
					y: { type: "number", description: "Pixels from top edge of last screenshot" },
					element: { type: "string", description: 'apksim: the element to tap, by its name in sim_views ("Sign in", "Filled#2"), instead of x and y' },
					holdMs: { type: "number", description: "Optional press duration in ms (e.g. 600 for long press)" },
					device: DEVICE_ALL_PROP,
				},
			},
			async handler(args) {
				const element = typeof args.element === "string" && args.element.trim() ? args.element.trim() : undefined;
				if (!element && (!Number.isFinite(Number(args.x)) || !Number.isFinite(Number(args.y)) || args.x === undefined || args.y === undefined)) {
					throw new Error("Give x and y from a screenshot, or an element name from sim_views.");
				}
				if (args.device === "all") return runtime.tapAll({ x: Number(args.x), y: Number(args.y), element, holdMs: Number(args.holdMs) || 50 });
				if (element) {
					runtime.steer(typeof args.device === "string" ? args.device : runtime.active?.id);
					return runtime.tapElement(element, { holdMs: Number(args.holdMs) || 50, device: typeof args.device === "string" ? args.device : undefined });
				}
				runtime.steer(typeof args.device === "string" ? args.device : runtime.active?.id);
				const done = await runtime.tap(Number(args.x), Number(args.y), { holdMs: Number(args.holdMs) || 50, device: typeof args.device === "string" ? args.device : undefined });
				runtime.steer(runtime.active?.id);
				return done;
			},
		},
		{
			name: "sim_swipe",
			description: 'Swipe or scroll from (x, y) to (to_x, to_y) in screenshot pixel coordinates. device "all" swipes every device of the set, each from the same element and as far in dp.',
			inputSchema: {
				type: "object",
				required: ["x", "y", "to_x", "to_y"],
				properties: {
					x: { type: "number", description: "Start x in pixels" },
					y: { type: "number", description: "Start y in pixels" },
					to_x: { type: "number", description: "End x in pixels" },
					to_y: { type: "number", description: "End y in pixels" },
					durationMs: { type: "number", description: "Swipe duration in ms (default 300)" },
					device: DEVICE_ALL_PROP,
				},
			},
			async handler(args) {
				if (args.device === "all") return runtime.swipeAll(Number(args.x), Number(args.y), Number(args.to_x), Number(args.to_y), Number(args.durationMs) || 300);
				runtime.steer(typeof args.device === "string" ? args.device : runtime.active?.id);
				const done = await runtime.swipe(Number(args.x), Number(args.y), Number(args.to_x), Number(args.to_y), {
					durationMs: Number(args.durationMs) || 300,
					device: typeof args.device === "string" ? args.device : undefined,
				});
				runtime.steer(runtime.active?.id);
				return done;
			},
		},
		{
			name: "sim_type",
			description: "Type text into the focused input field on the active simulator or phone.",
			inputSchema: {
				type: "object",
				required: ["text"],
				properties: {
					text: { type: "string", description: "Literal text to type" },
					submit: { type: "boolean", description: "Press Return/Enter after typing" },
					device: DEVICE_ALL_PROP,
				},
			},
			async handler(args) {
				if (args.device === "all") return runtime.typeAll(String(args.text ?? ""), args.submit === true);
				runtime.steer(typeof args.device === "string" ? args.device : runtime.active?.id);
				const done = await runtime.typeText(String(args.text ?? ""), { submit: args.submit === true, device: typeof args.device === "string" ? args.device : undefined });
				runtime.steer(runtime.active?.id);
				return done;
			},
		},
		{
			name: "sim_button",
			description: "Press a hardware or navigation button (home, back, recents, lock, volume_up, volume_down, rotate_left, rotate_right, shake), or a TV remote key (dpad_up, dpad_down, dpad_left, dpad_right, dpad_center for OK, menu, play_pause, rewind, fast_forward; Android only). apksim has no launcher, lock screen, or hardware keys: back, rotate, menu and the remote keys.",
			inputSchema: {
				type: "object",
				required: ["button"],
				properties: {
					button: {
						type: "string",
						enum: [
							"home",
							"back",
							"recents",
							"lock",
							"volume_up",
							"volume_down",
							"rotate_left",
							"rotate_right",
							"shake",
							"menu",
							"dpad_up",
							"dpad_down",
							"dpad_left",
							"dpad_right",
							"dpad_center",
							"play_pause",
							"rewind",
							"fast_forward",
						],
						description: "Button or device action",
					},
					device: DEVICE_ALL_PROP,
				},
			},
			async handler(args) {
				if (args.device === "all") return runtime.buttonAll(String(args.button ?? ""));
				runtime.steer(typeof args.device === "string" ? args.device : runtime.active?.id);
				const done = await runtime.button(String(args.button ?? ""), { device: typeof args.device === "string" ? args.device : undefined });
				runtime.steer(runtime.active?.id);
				return done;
			},
		},
		{
			name: "sim_install",
			description: "Install a built app (.app bundle for iOS Simulator, .apk for Android) onto the active device.",
			inputSchema: {
				type: "object",
				required: ["path"],
				properties: {
					path: { type: "string", description: "Absolute or workspace path to .app or .apk" },
					device: DEVICE_PROP,
					platform: PLATFORM_PROP,
				},
			},
			async handler(args) {
				return runtime.install(String(args.path ?? ""), {
					device: typeof args.device === "string" ? args.device : undefined,
					platform: args.platform === "ios" || args.platform === "android" ? args.platform : undefined,
				});
			},
		},
		{
			name: "sim_launch",
			description: "Launch (or stop with stop: true) an app by iOS bundle ID or Android package/activity name.",
			inputSchema: {
				type: "object",
				required: ["app"],
				properties: {
					app: { type: "string", description: "Bundle ID (e.g. com.apple.mobilesafari) or Android package[/Activity]" },
					stop: { type: "boolean", description: "Terminate/force-stop the app instead of launching" },
					device: DEVICE_PROP,
					platform: PLATFORM_PROP,
				},
			},
			async handler(args) {
				runtime.steer(typeof args.device === "string" ? args.device : runtime.active?.id);
				const done = await runtime.launch(String(args.app ?? ""), {
					stop: args.stop === true,
					device: typeof args.device === "string" ? args.device : undefined,
					platform: args.platform === "ios" || args.platform === "android" ? args.platform : undefined,
				});
				runtime.steer(runtime.active?.id);
				return done;
			},
		},
		{
			name: "sim_open_url",
			description: "Open a URL or custom deep link on the active iOS Simulator or Android device.",
			inputSchema: {
				type: "object",
				required: ["url"],
				properties: {
					url: { type: "string", description: "URL or app deep link (e.g. https://... or myapp://...)" },
					device: DEVICE_PROP,
					platform: PLATFORM_PROP,
				},
			},
			async handler(args) {
				runtime.steer(typeof args.device === "string" ? args.device : runtime.active?.id);
				const done = await runtime.openUrl(String(args.url ?? ""), {
					device: typeof args.device === "string" ? args.device : undefined,
					platform: args.platform === "ios" || args.platform === "android" ? args.platform : undefined,
				});
				runtime.steer(runtime.active?.id);
				return done;
			},
		},
		{
			name: "sim_logs",
			description: "Read recent device or app logs (iOS unified log or Android logcat).",
			inputSchema: {
				type: "object",
				properties: {
					app: { type: "string", description: "Optional bundle ID / Android package filter" },
					lines: { type: "number", description: "Number of recent lines (default 100, max 1000)" },
					device: DEVICE_PROP,
					platform: PLATFORM_PROP,
				},
			},
			annotations: readOnly,
			async handler(args) {
				return runtime.logs({
					app: typeof args.app === "string" ? args.app : undefined,
					lines: Number(args.lines) || 100,
					device: typeof args.device === "string" ? args.device : undefined,
					platform: args.platform === "ios" || args.platform === "android" ? args.platform : undefined,
				});
			},
		},
	];
	// Keep SIM_LOOK in sync with readOnlyHint annotations.
	for (const t of list) {
		if (SIM_LOOK.includes(t.name)) t.annotations = { ...(t.annotations ?? {}), readOnlyHint: true };
	}
	return list;
}

// ---- Entrypoint ---------------------------------------------------------------------------------

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
	const opts = options<SimulatorOptions>();
	const runtime = new SimulatorRuntime(opts);
	const closeDoor = opts.viewFile ? startSimulatorDoor(opts.viewFile, runtime) : undefined;
	const cleanup = () => {
		closeDoor?.();
		runtime.cleanup();
	};
	process.on("exit", cleanup);
	process.on("SIGTERM", () => {
		cleanup();
		process.exit(0);
	});
	process.on("SIGINT", () => {
		cleanup();
		process.exit(0);
	});
	serve(
		{
			name: "pine-simulator",
			version: "1.0.0",
			instructions: apksimHostSupported()
				? "Control local iOS Simulators (macOS + Xcode), Android Emulators or USB/Wi-Fi phones, and apksim instances (one Android app run natively, many at once). Call sim_boot first (or sim_devices to inspect available targets; sim_run_apk for an .apk in apksim), then sim_screenshot before sim_tap/sim_swipe."
				: "Control local iOS Simulators (macOS + Xcode), Android Emulators or USB/Wi-Fi phones. Call sim_boot first (or sim_devices to inspect available targets), then sim_screenshot before sim_tap/sim_swipe.",
		},
		inOrder(forHost(buildTools(runtime, opts.images !== false), apksimHostSupported())),
	);
}

/** What the tools say where apksim cannot run: no word of it, as on a server without it. (A function
 * declaration: the server starts before constants further down this file exist.) */
function withoutApksim(): Record<string, string> {
	return {
	sim_shutdown: "Shut down a booted iOS Simulator or Android Emulator (never shuts down physical phones).",
	sim_screenshot: "Capture the current simulator or phone screen. Use its pixel dimensions for sim_tap and sim_swipe coordinates.",
	sim_tap: "Tap at pixel coordinates (x, y) from the last sim_screenshot. Use holdMs for a long press.",
	sim_swipe: "Swipe or scroll from (x, y) to (to_x, to_y) in screenshot pixel coordinates.",
	sim_button:
		"Press a hardware or navigation button (home, back, recents, lock, volume_up, volume_down, rotate_left, rotate_right, shake), or a TV remote key (dpad_up, dpad_down, dpad_left, dpad_right, dpad_center for OK, menu, play_pause, rewind, fast_forward; Android only).",
	};
}

/**
 * apksim runs on Macs with Apple silicon only. Elsewhere it is not offered at all: its
 * own tools are left out and the others lose what is for it (element, device "all", all: true), so a
 * model never tries what cannot run. Decided once per server (the machine does not change).
 */
function forHost(tools: McpTool[], apksim: boolean): McpTool[] {
	if (apksim) return tools;
	// The tools that exist for apksim alone.
	const own = new Set(["sim_run_apk", "sim_fork", "sim_views", "sim_resize"]);
	const plain = withoutApksim();
	return tools
		.filter((t) => !own.has(t.name))
		.map((t) => {
			const schema = t.inputSchema as { properties?: Record<string, unknown>; required?: string[] };
			const props = { ...(schema.properties ?? {}) };
			delete props.element;
			delete props.all;
			if (props.device) props.device = { type: "string", description: "Device UDID, Android serial, AVD name, or simulator name (optional once booted)" };
			return {
				...t,
				description: plain[t.name] ?? t.description,
				inputSchema: { ...schema, properties: props, ...(t.name === "sim_tap" ? { required: ["x", "y"] } : {}) },
			};
		});
}

/**
 * A model may call several tools in one turn, which arrive at once. A tap and a type sent together
 * must still land in that order (the field first, then its text), so screen actions wait in line.
 */
function inOrder(tools: McpTool[]): McpTool[] {
	// The tools that act on a screen.
	const ordered = new Set(["sim_tap", "sim_swipe", "sim_type", "sim_button"]);
	let line: Promise<unknown> = Promise.resolve();
	return tools.map((t) =>
		ordered.has(t.name)
			? {
					...t,
					handler: (args, signal) => {
						const run = line.then(() => t.handler(args, signal));
						line = run.catch(() => undefined);
						return run;
					},
				}
			: t,
	);
}
