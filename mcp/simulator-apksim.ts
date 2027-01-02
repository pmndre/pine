// apksim backend for Pine's bundled "simulator" MCP server: runs one Android app natively on the
// host (macOS on Apple silicon) as one process, through `ANDROID_CLI_APKSIM=1 android apksim`.
// No emulator and no system image: each app is its own *instance* (a data sandbox under the
// conversation's devices folder, `DROIDSIM_ROOT`, never ~/.apksim), so many instances of one or more APKs can run side
// by side — with different device profiles (phone, tablet, foldable, ...) — and Pine previews them
// all at once.
//
// Lazy like the rest of the simulator server: nothing here runs until a tool is called or the owner
// opens the Simulator tab. Pine only ever starts instances headless (`--headless`) and reads frames
// and sends input over each instance's `control.sock` (line protocol: `CMD\n` -> `OK <len>\n<payload>`
// or `ERR <message>\n`), which is ~80 ms for a full PNG frame and needs no extra process per call.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { prebuilt } from "../src/prebuilt.ts";
import type { SimulatorDevice, SimulatorOrientation } from "../src/simulator-view.ts";
import { parsePngSize } from "./simulator-android.ts";
import {
	appSlug,
	buildOf,
	cloneInstance,
	type DeviceBy,
	type DeviceSet,
	FOLLOWER_SEP,
	type FollowerEntry,
	followerName,
	listSets,
	profilesDir,
	readSet,
	removeInstance,
	writeSet,
} from "./simulator-devices.ts";
import { type DeviceSpec, deviceTypeOf, profileArg, profileDirs } from "./simulator-groups.ts";

/** Devices started at once: each launch is CPU-bound until its first frame, so about half the cores. */
function startSlots(): number {
	return Math.max(2, Math.min(8, Math.floor(os.availableParallelism() / 2)));
}

/** Runs fn over items, at most limit at a time, starting the next as soon as one finishes; results in order. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
	const out: PromiseSettledResult<R>[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const i = next++;
			try {
				out[i] = { status: "fulfilled", value: await fn(items[i]) };
			} catch (reason) {
				out[i] = { status: "rejected", reason };
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return out;
}

export const APKSIM_SDL_SOURCE = path.join(import.meta.dirname, "simulator-apksim-sdl.swift");

type Run = (file: string, args: string[], ms: number) => Promise<{ code: number; stdout: string; stderr: string }>;

const runProgram: Run = (file, args, ms) =>
	new Promise((resolve) => {
		execFile(file, args, { timeout: ms, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
			resolve({ code: err ? (typeof (err as any).code === "number" ? (err as any).code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") || (err ? err.message : "") }),
		);
	});

/**
 * Build the SDL2 stand-in (mcp/simulator-apksim-sdl.swift, a dynamic library) on first use, or return
 * the prebuilt one a packed Pine.app carries. Same contract as buildIosHelper (and scripts/helpers.mjs): one file for
 * both kinds of Mac, older builds removed, and an error that says what to do when it cannot build.
 */
export async function buildApksimSdl(dir: string, source: string = APKSIM_SDL_SOURCE, run: Run = runProgram): Promise<string> {
	if (process.platform !== "darwin") throw new Error("The apksim frame helper is macOS only.");
	const name = `libpine-apksim-sdl-${createHash("sha256").update(fs.readFileSync(source)).digest("hex").slice(0, 12)}.dylib`;
	const carried = prebuilt(source, name);
	if (carried) return carried;
	const file = path.join(dir, name);
	if (fs.existsSync(file)) return file;
	fs.mkdirSync(dir, { recursive: true });
	const tmp = `${file}.${process.pid}.tmp`;
	const built = await run("/usr/bin/swiftc", ["-swift-version", "5", "-O", "-emit-library", "-module-name", "PineApksimSDL", "-o", tmp, source], 300_000);
	if (built.code !== 0 || !fs.existsSync(tmp)) {
		fs.rmSync(tmp, { force: true });
		const why = built.stderr.split("\n").filter((l) => /error/i.test(l)).slice(0, 3).join(" | ") || built.stderr.trim().split("\n").slice(-2).join(" | ");
		throw new Error(`Could not build Pine's apksim frame helper (${why.slice(0, 400) || "swiftc failed"}). Install the command line tools ("xcode-select --install"); until then apksim runs headless with slower frames.`);
	}
	fs.renameSync(tmp, file);
	for (const old of fs.readdirSync(dir)) {
		if (old.startsWith("libpine-apksim-sdl-") && old !== name && !old.endsWith(".tmp")) fs.rmSync(path.join(dir, old), { force: true });
	}
	return file;
}

export interface StreamFrame {
	seq: number;
	bytes?: Buffer;
	width: number;
	height: number;
}

/**
 * The SDL stand-in's frame server (<instance>/frames.sock): one persistent connection, one request at
 * a time. `next(after)` waits (up to 1.5 s, in the instance) for a frame newer than `after`.
 */
/**
 * The short folder the SDL stand-in binds frames.sock in when an instance folder's path is too long
 * for a socket: /tmp/pine-frames-<uid>, made here (the engine's own uid is an Android app's) and used
 * only as a real folder of this user's with no access for others; anything else, no frames socket.
 */
export function framesDir(): string | undefined {
	const uid = process.getuid?.();
	if (uid === undefined) return undefined;
	const dir = path.join("/tmp", `pine-frames-${uid}`);
	try {
		fs.mkdirSync(dir, { mode: 0o700 });
	} catch {
		// there already
	}
	try {
		const st = fs.lstatSync(dir);
		return st.isDirectory() && st.uid === uid && (st.mode & 0o077) === 0 ? dir : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The path to connect to for a socket in an instance folder. A socket path holds 104 bytes on macOS
 * and pine keeps devices deep in a conversation's folder, so apksim (control.sock) and our
 * shim (frames.sock) bind in /tmp and leave a link here; connect to where the link points.
 */
export function socketPath(file: string): string {
	let to: string;
	try {
		to = fs.readlinkSync(file);
	} catch {
		// No link (a short path, bound in place), or nothing there: connect says which.
		return file;
	}
	// A link is followed only into apksim's or our shim's folder for this user (both in /tmp). One whose
	// socket is gone (the device stopped) gives its target, so connecting fails with ENOENT, "not
	// running", rather than EINVAL on the long path.
	const uid = process.getuid?.() ?? -1;
	const target = path.resolve(path.dirname(file), to);
	const allowed = [`droidsim-${uid}`, `pine-frames-${uid}`].flatMap((d) => {
		const p = path.join("/tmp", d);
		try {
			return [p, fs.realpathSync(p)];
		} catch {
			return [p];
		}
	});
	if (!allowed.includes(path.dirname(target))) return path.join(allowed[0], "-not-a-device-");
	try {
		if (fs.lstatSync(target).uid !== uid) return path.join(allowed[0], "-not-a-device-");
	} catch {
		// gone: the device stopped
	}
	return target;
}

export class FrameStream {
	private sock?: net.Socket;
	private buf: Buffer = Buffer.alloc(0);
	private chain: Promise<unknown> = Promise.resolve();
	private want?: { resolve: (f: StreamFrame) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };
	/** Closes the connection after a while without requests (the tile went off screen or away). */
	private idle?: NodeJS.Timeout;
	readonly file: string;

	constructor(file: string) {
		this.file = file;
	}

	private connect(): Promise<net.Socket> {
		if (this.sock && !this.sock.destroyed) return Promise.resolve(this.sock);
		return new Promise((resolve, reject) => {
			const s = net.createConnection(socketPath(this.file));
			s.once("connect", () => {
				this.sock = s;
				this.buf = Buffer.alloc(0);
				resolve(s);
			});
			s.once("error", (e) => reject(new Error(`apksim frames: ${e.message}`)));
			s.on("data", (d: Buffer) => this.onData(d));
			s.on("close", () => {
				if (this.sock === s) this.sock = undefined;
				const w = this.want;
				this.want = undefined;
				if (w) {
					clearTimeout(w.timer);
					w.reject(new Error("apksim frames: connection closed"));
				}
			});
		});
	}

	private onData(d: Buffer): void {
		this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
		const w = this.want;
		if (!w) return;
		const nl = this.buf.indexOf(0x0a);
		if (nl < 0) return;
		const head = this.buf.subarray(0, nl).toString("utf8").split(" ");
		if (head[0] === "SAME") {
			this.buf = this.buf.subarray(nl + 1);
			this.finish({ seq: Number(head[1]) || 0, width: 0, height: 0 });
			return;
		}
		if (head[0] !== "OK" || head.length < 5) {
			this.sock?.destroy();
			return;
		}
		const len = Number(head[4]);
		if (this.buf.length < nl + 1 + len) return;
		const bytes = Buffer.from(this.buf.subarray(nl + 1, nl + 1 + len));
		this.buf = this.buf.subarray(nl + 1 + len);
		this.finish({ seq: Number(head[1]), width: Number(head[2]), height: Number(head[3]), bytes });
	}

	private finish(f: StreamFrame): void {
		const w = this.want;
		this.want = undefined;
		if (!w) return;
		clearTimeout(w.timer);
		w.resolve(f);
	}

	next(after: number, edge = 1280, quality = 70): Promise<StreamFrame> {
		clearTimeout(this.idle);
		this.idle = setTimeout(() => this.close(), FRAMES_IDLE_MS);
		this.idle.unref?.();
		const run = this.chain.then(async () => {
			const s = await this.connect();
			return new Promise<StreamFrame>((resolve, reject) => {
				const timer = setTimeout(() => {
					this.want = undefined;
					s.destroy();
					reject(new Error("apksim frames timed out"));
				}, 5_000);
				this.want = { resolve, reject, timer };
				s.write(`frame ${Math.max(0, Math.floor(after))} ${edge} ${quality}\n`);
			});
		});
		this.chain = run.catch(() => {});
		return run;
	}

	close(): void {
		clearTimeout(this.idle);
		this.sock?.destroy();
		this.sock = undefined;
	}
}

/** A frames connection nobody used this long is closed; the next request opens a new one. */
export const FRAMES_IDLE_MS = 10_000;

export const APKSIM_PREFIX = "apksim:";
/** The error every call to an instance that is not running ends with (callers test for it). */
export const APKSIM_GONE = "apksim instance is not running";
/** File pine writes into an instance folder it started (apksim ignores unknown files there). */
export const PINE_MARK = ".pine-started";
export const APKSIM_PROFILES = ["phone", "phone-small", "foldable", "tablet", "tv", "wear", "auto"] as const;

/**
 * apksim's environment for one root. DROIDSIM_ROOT puts every instance in `<root>/run/<name>` (pine's
 * own folder, never the owner's ~/.apksim); DROIDSIM_CONFIG=none keeps the owner's apksim defaults
 * (~/.config/droidsim/config.json: headless, profile, ...) out of pine's runs, which pass every option.
 */
export const apksimEnv = (root: string): NodeJS.ProcessEnv => ({ ...process.env, ANDROID_CLI_APKSIM: "1", DROIDSIM_ROOT: root, DROIDSIM_CONFIG: "none" });
const INSTANCE_RE = /^[A-Za-z0-9._-]{1,80}$/;
const EXIT_WHY: Record<number, string> = {
	1: "the app crashed",
	2: "it could not start (not an APK, unsupported ABI, minSdk too high, no entry activity, or install failure)",
	3: "the app stopped responding (ANR)",
	124: "the timeout was reached",
};

export const isApksimId = (id: string | undefined): boolean => typeof id === "string" && (id === "apksim" || id.startsWith(APKSIM_PREFIX));
export const apksimInstance = (id: string): string => (id.startsWith(APKSIM_PREFIX) ? id.slice(APKSIM_PREFIX.length) : id);

function exec(file: string, args: string[], ms: number, env: NodeJS.ProcessEnv): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean }> {
	return new Promise((resolve) => {
		execFile(file, args, { timeout: ms, maxBuffer: 16 * 1024 * 1024, env }, (err, stdout, stderr) =>
			resolve({
				code: err ? (typeof (err as any).code === "number" ? (err as any).code : 1) : 0,
				stdout: String(stdout ?? ""),
				stderr: String(stderr ?? "") || (err ? err.message : ""),
				timedOut: Boolean(err && (err as any).killed),
			}),
		);
	});
}

/** Candidate Android CLI executables in priority order (deduped by real path). GUI-launched daemons often lack Homebrew on PATH. */
export function findAndroidClis(env: NodeJS.ProcessEnv = process.env): string[] {
	const dirs = (env.PATH ?? "").split(path.delimiter).filter(Boolean);
	const candidates = [
		...dirs.map((d) => path.join(d, "android")),
		"/opt/homebrew/bin/android",
		"/usr/local/bin/android",
		path.join(os.homedir(), ".android", "bin", "android-cli"),
	];
	const found: string[] = [];
	const seen = new Set<string>();
	for (const c of candidates) {
		try {
			fs.accessSync(c, fs.constants.X_OK);
			if (!fs.statSync(c).isFile()) continue;
			const real = (() => {
				try {
					return fs.realpathSync(c);
				} catch {
					return c;
				}
			})();
			if (seen.has(real)) continue;
			seen.add(real);
			found.push(c);
		} catch {
			// next
		}
	}
	return found;
}

/** The Android CLI (`android`), which carries apksim. GUI-launched daemons often lack Homebrew on PATH. */
export function findAndroidCli(env: NodeJS.ProcessEnv = process.env): string | undefined {
	return findAndroidClis(env)[0];
}

/** Where Google says how to install the Android CLI, which carries apksim. */
export const ANDROID_CLI_URL = "https://developer.android.com/tools/agents/android-cli";

/**
 * Whether apksim runs on this machine: pine offers it on macOS on Apple silicon only (the Android CLI's
 * apksim pack for macOS is arm64; pine's frame helper is macOS's own).
 */
export function apksimHostSupported(): boolean {
	return process.platform === "darwin" && process.arch === "arm64";
}

/** A unique instance name from a base, skipping names already running or reserved. */
export function uniqueInstance(base: string, taken: Set<string>): string {
	const clean = base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "app";
	if (!taken.has(clean)) return clean;
	for (let i = 2; i < 1000; i++) if (!taken.has(`${clean}-${i}`)) return `${clean}-${i}`;
	return `${clean}-${Date.now()}`;
}

/** Parse `apksim instances`: `NAME  SIZE  DIR  [running]`. */
export function parseInstances(out: string): Array<{ name: string; dir: string; running: boolean }> {
	const list: Array<{ name: string; dir: string; running: boolean }> = [];
	for (const raw of out.split(/\r?\n/)) {
		const m = /^(\S+)\s+\S+\s+(\/.*?)(\s+running)?\s*$/.exec(raw.trim());
		if (m && INSTANCE_RE.test(m[1])) list.push({ name: m[1], dir: m[2], running: Boolean(m[3]) });
	}
	return list;
}

/**
 * An apksim control-socket error as a plain message: "ERR back: java.lang.IllegalStateException: no
 * resumed activity" -> "apksim back: no resumed activity" (the Java exception class is apksim's internals).
 */
export function apksimError(head: string): string {
	const text = head.replace(/^ERR\s*/, "").replace(/\b(?:[a-z]+\.)+[A-Z]\w*(?:Exception|Error):\s*/g, "").trim();
	return text ? `apksim ${text}` : "apksim error";
}

/**
 * Requests to an instance's control socket. The socket serves one connection at a time, so every
 * request is its own short connection (a held one would lock out the CLI and other callers), and
 * requests to one instance are queued so input phases (down, move, up) arrive in order.
 */
export class ControlSocket {
	private chain: Promise<unknown> = Promise.resolve();
	private closed = 0;
	readonly file: string;

	constructor(file: string) {
		this.file = file;
	}

	private once(cmd: string, ms: number): Promise<Buffer> {
		return new Promise<Buffer>((resolve, reject) => {
			let buf: Buffer = Buffer.alloc(0);
			let done = false;
			const s = net.createConnection(socketPath(this.file));
			const finish = (err?: Error, payload?: Buffer) => {
				if (done) return;
				done = true;
				clearTimeout(timer);
				s.destroy();
				if (err) reject(err);
				else resolve(payload!);
			};
			const timer = setTimeout(() => finish(new Error(`apksim "${cmd.split(" ")[0]}" timed out`)), ms);
			s.once("connect", () => s.write(`${cmd}\n`));
			// No socket, or nobody listening on it: the instance is not running (it quit, or was removed).
			s.on("error", (e: NodeJS.ErrnoException) =>
				finish(new Error(e.code === "ENOENT" || e.code === "ECONNREFUSED" ? APKSIM_GONE : `apksim control socket: ${e.message}`)),
			);
			s.on("data", (d: Buffer) => {
				buf = buf.length ? Buffer.concat([buf, d]) : d;
				const nl = buf.indexOf(0x0a);
				if (nl < 0) return;
				const head = buf.subarray(0, nl).toString("utf8");
				if (head.startsWith("ERR")) return finish(new Error(apksimError(head)));
				const m = /^OK (\d+)$/.exec(head);
				if (!m) return finish(new Error(`apksim sent an unexpected reply: ${head.slice(0, 80)}`));
				const len = Number(m[1]);
				if (buf.length >= nl + 1 + len) finish(undefined, Buffer.from(buf.subarray(nl + 1, nl + 1 + len)));
			});
			s.on("close", () => finish(new Error("apksim instance closed its control socket (the app quit or crashed)")));
		});
	}

	send(cmd: string, ms = 15_000): Promise<Buffer> {
		if (/[\r\n]/.test(cmd)) return Promise.reject(new Error("apksim commands are one line"));
		const epoch = this.closed;
		const run = this.chain.then(
			() => (epoch === this.closed ? this.once(cmd, ms) : Promise.reject(new Error("apksim instance stopped"))),
			() => (epoch === this.closed ? this.once(cmd, ms) : Promise.reject(new Error("apksim instance stopped"))),
		);
		this.chain = run.catch(() => {});
		return run;
	}

	async text(cmd: string, ms?: number): Promise<string> {
		return (await this.send(cmd, ms)).toString("utf8").trim();
	}

	/** Drop queued requests (the instance stopped or restarts). */
	close(): void {
		this.closed++;
		this.chain = Promise.resolve();
	}
}

interface Instance {
	name: string;
	dir: string;
	pkg?: string;
	/** The APK this instance was started from, for adding more copies of it. */
	apk?: string;
	profile?: string;
	proc?: ChildProcess;
	exited?: string;
	tail: string[];
	/** Input/commands and frames on separate connections so a drag never waits behind a frame. */
	cmd: ControlSocket;
	frames: ControlSocket;
	/** Liveness pings on their own queue: behind a long swipe a ping would time out and the instance look gone. */
	probe: ControlSocket;
	/** Live frames from the SDL stand-in, when the instance runs in its "window" mode. */
	stream?: FrameStream;
	size?: { width: number; height: number };
	/** The display's density (dpi), for turning a scroll distance into wheel notches. */
	dpi?: number;
	/** The profile's own display size at the current rotation, for putting a resized display back. */
	natural?: { width: number; height: number };
}

/**
 * Display size bounds for `resize` (per side, pixels). apksim takes up to 8192, but on the GPU
 * renderer a side over 4096 gets no surface (EGL pbuffer fails) and the app aborts. Until apksim
 * fixes that, pine stops at 4096.
 */
export const APKSIM_SIZE = { min: 160, max: 4096 } as const;

export interface ApksimFrame {
	bytes: Buffer;
	mime: "image/png";
	width: number;
	height: number;
}

export interface ApksimStart {
	/** APK to install (if missing or changed; app data is kept) and run. */
	apk?: string;
	/** Installed package to run again (from an existing instance). */
	pkg?: string;
	/** Instance name; default: derived from the package or APK name, made unique. */
	instance?: string;
	/** Device profile: phone (default), phone-small, foldable, tablet, tv, wear, auto. */
	profile?: string;
	/** Wipe the app's data first. */
	fresh?: boolean;
	/** Fake status and navigation bars (apksim reads this at launch only). */
	systemBars?: boolean;
}

/** Whether an instance was launched with system bars: apksim writes it into its launcher.conf. */
export function systemBarsOf(dir: string): boolean {
	try {
		return /^\s*sysprop\s*=\s*ro\.droidsim\.system_bars\s*=\s*1\s*$/m.test(fs.readFileSync(path.join(dir, "launcher.conf"), "utf8"));
	} catch {
		return false;
	}
}

/** Compact the `dump-views` JSON to lines an agent can act on: label, role, state, and the centre to tap (display pixels). */
/** One thing on screen an agent can name: a button, a field, a label. */
export interface ViewElement {
	/** The name an agent uses: the label, with `#n` when the label is on screen more than once (n from 1, in tree order). */
	key: string;
	label: string;
	/** Tappable or focusable (a button, a field), not only text. */
	tap: boolean;
	/** Centre, in display pixels. */
	x: number;
	y: number;
	bounds: [number, number, number, number];
	flags: string[];
}

export interface ViewScreen {
	width: number;
	height: number;
	densityDpi: number;
	/** The focused window's title (the activity, or a dialog). */
	window: string;
	elements: ViewElement[];
}

/**
 * The elements of an apksim `dump-views` tree (views and Compose semantics), named so the same one can
 * be found on another device whatever its size: a tappable node is named by its own text, else the
 * text inside it ("Filled", a field's "Email" placeholder); text inside a named tappable is not listed
 * again. Equal names are told apart by order (`Filled#2`), which layouts of one app keep.
 */
export function viewScreen(json: string): ViewScreen | undefined {
	let doc: any;
	try {
		doc = JSON.parse(json);
	} catch {
		return undefined;
	}
	const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 80) : "");
	const visible = (n: any) => n && typeof n === "object" && n.shown !== false && (!n.visibility || n.visibility === "VISIBLE");
	const inner = (n: any, out: string[], depth = 0): string[] => {
		if (out.length >= 3 || depth > 40 || !visible(n)) return out;
		const own = clean(n.text) || clean(n.desc);
		if (own && !out.includes(own)) out.push(own);
		if (Array.isArray(n.children)) for (const c of n.children) inner(c, out, depth + 1);
		return out;
	};
	const found: Array<Omit<ViewElement, "key">> = [];
	const field = (n: any) => /Edit|TextField/i.test(String(n?.class ?? ""));
	const top = (n: any) => (Array.isArray(n?.bounds) ? Number(n.bounds[1]) : 0);
	// A field is named by the label above it in its group ("Email"), not by what is typed in it, so the
	// name stays the same once text is in and is the same on every device; the label is not listed apart.
	const label = new Map<any, string>();
	const absorbed = new Set<any>();
	const pairLabels = (kids: any[]) => {
		kids.forEach((k, i) => {
			if (!field(k) || !visible(k)) return;
			for (let j = i - 1; j >= 0; j--) {
				const l = kids[j];
				const text = clean(l?.text) || clean(l?.desc);
				if (!visible(l)) continue;
				// Another field or a button in between: the text above labels that, not this field.
				if (field(l) || l?.clickable === true) break;
				if (text && top(l) <= top(k) && !absorbed.has(l)) {
					label.set(k, text);
					absorbed.add(l);
				}
				break;
			}
		});
	};
	const walk = (n: any, depth: number, inTap: boolean) => {
		if (!visible(n) || depth > 200 || found.length >= 600) return;
		const b = Array.isArray(n.bounds) && n.bounds.length === 4 ? (n.bounds.map(Number) as [number, number, number, number]) : undefined;
		const sized = b !== undefined && b[2] > b[0] && b[3] > b[1];
		const tap = n.clickable === true || (n.focusable === true && /Edit|TextField/i.test(String(n.class ?? "")));
		const own = label.get(n) ?? (clean(n.text) || clean(n.desc));
		let named = false;
		if (sized && b && !absorbed.has(n)) {
			const label = own || (tap ? inner(n, []).join(" ").slice(0, 80) : "") || (tap && typeof n.resourceId === "string" ? `#${n.resourceId.split("/").pop()}` : "");
			if (label && (tap || !inTap)) {
				const flags = [n.checked === true && "checked", n.selected === true && "selected", n.focused === true && "focused", n.enabled === false && "disabled"].filter(Boolean) as string[];
				found.push({ label, tap, x: Math.round((b[0] + b[2]) / 2), y: Math.round((b[1] + b[3]) / 2), bounds: b, flags });
				named = tap;
			}
		}
		if (Array.isArray(n.children)) {
			pairLabels(n.children);
			for (const c of n.children) walk(c, depth + 1, inTap || named);
		}
	};
	const windows = Array.isArray(doc?.windows) ? doc.windows : [];
	for (const w of windows) walk(w.root, 0, false);
	const count = new Map<string, number>();
	for (const e of found) count.set(e.label, (count.get(e.label) ?? 0) + 1);
	const seen = new Map<string, number>();
	const elements = found.map((e) => {
		const n = (seen.get(e.label) ?? 0) + 1;
		seen.set(e.label, n);
		return { ...e, key: (count.get(e.label) ?? 0) > 1 ? `${e.label}#${n}` : e.label };
	});
	const d = doc?.display ?? {};
	const focused = windows.find((w: any) => w?.focused) ?? windows[windows.length - 1];
	return { width: Number(d.width) || 0, height: Number(d.height) || 0, densityDpi: Number(d.densityDpi) || 420, window: clean(focused?.title), elements };
}

/** An element by the name `viewScreen` gave it (`Sign in`, `Filled#2`); a bare label also finds its first. */
export function findElement(screen: ViewScreen, key: string): ViewElement | undefined {
	const k = key.trim();
	return screen.elements.find((e) => e.key === k) ?? screen.elements.find((e) => e.label === k) ?? screen.elements.find((e) => e.label.toLowerCase() === k.toLowerCase());
}

/** The element under a display pixel: the smallest tappable one, else the smallest with a name. */
export function elementAt(screen: ViewScreen, x: number, y: number): ViewElement | undefined {
	const inside = screen.elements.filter((e) => x >= e.bounds[0] && x <= e.bounds[2] && y >= e.bounds[1] && y <= e.bounds[3]);
	const area = (e: ViewElement) => (e.bounds[2] - e.bounds[0]) * (e.bounds[3] - e.bounds[1]);
	const pick = (list: ViewElement[]) => list.sort((a, b) => area(a) - area(b))[0];
	return pick(inside.filter((e) => e.tap)) ?? pick(inside);
}

/** What an agent reads with sim_views: one line per element, by the name sim_tap takes. */
export function summarizeViews(json: string, max = 300): string {
	const screen = viewScreen(json);
	if (!screen) return "(the app sent no readable view tree)";
	const lines = screen.elements.slice(0, max).map((e) => {
		const flags = [e.tap && "tap", ...e.flags].filter(Boolean).join(",");
		return `- "${e.key}"${flags ? ` [${flags}]` : ""} at (${e.x}, ${e.y})`;
	});
	const more = screen.elements.length > max ? `\n(first ${max} of ${screen.elements.length} elements)` : "";
	return `Display ${screen.width}x${screen.height} px, window ${screen.window || "?"}\nName an element in sim_tap's element (the quoted name).\n${lines.join("\n")}${more}`;
}

export class ApksimController {
	private readonly helperDir: string;
	/** DROIDSIM_ROOT of every instance this server starts: the conversation's devices folder. */
	readonly root: string;
	/** Set when apksim ignored DROIDSIM_ROOT: apksim is then off rather than writing to ~/.apksim. */
	private rootBroken?: string;
	private sdl?: Promise<string | undefined>;
	/** Why the SDL stand-in could not be built, told with the first instance that runs without it. */
	private sdlWhy?: string;
	private readonly onStatus?: (msg: string) => void;
	/** Confirmed Android CLI executable that supports apksim (cached only on success so retries after install/update work). */
	private cliReady?: string;
	private cliCheck?: Promise<string | undefined>;
	/** Confirmed apksim runtime version once its first-run pack download has completed (cached only on success). */
	private packVersion?: string;
	private packInflight?: Promise<string>;
	private packDownloaded = false;
	private live = new Map<string, Instance>();
	private starting = new Set<string>();

	constructor(helperDir: string = path.join(os.tmpdir(), "pine-simulator"), root: string = path.join(os.tmpdir(), "pine-apksim"), onStatus?: (msg: string) => void) {
		this.helperDir = helperDir;
		this.root = path.resolve(root);
		this.onStatus = onStatus;
	}

	/**
	 * Marks the devices folder as in use now: pine's tidy pass leaves a folder alone while any of it is
	 * recent, and a server that copies or starts devices need not be one the daemon knows (a sub-agent's).
	 */
	private inUse(): void {
		try {
			fs.mkdirSync(this.root, { recursive: true });
			const now = new Date();
			fs.utimesSync(this.root, now, now);
		} catch {
			// gone: nothing to keep
		}
	}

	private env(): NodeJS.ProcessEnv {
		return apksimEnv(this.root);
	}

	/** The SDL stand-in, built once; PINE_APKSIM_SDL=0 turns it off for debugging (headless PNG frames only; docs/dev/testing.md). */
	private sdlShim(): Promise<string | undefined> {
		if (process.env.PINE_APKSIM_SDL === "0") return Promise.resolve(undefined);
		this.sdl ??= buildApksimSdl(this.helperDir).catch((e) => {
			this.sdlWhy = e instanceof Error ? e.message : String(e);
			return undefined;
		});
		return this.sdl;
	}

	private androidCli(): string | undefined {
		return this.cliReady ?? findAndroidCli();
	}

	/**
	 * Resolves to an Android CLI executable that has the `apksim` subcommand, or undefined when not installed/updated.
	 * Uses `android apksim --help` (instant, never triggers the first-run runtime pack download) and never caches failures
	 * so installing or updating the Android CLI works on the next check without restarting Pine.
	 */
	available(): Promise<string | undefined> {
		if (!apksimHostSupported()) return Promise.resolve(undefined);
		if (this.cliReady) return Promise.resolve(this.cliReady);
		if (this.cliCheck) return this.cliCheck;
		this.cliCheck = (async () => {
			for (const cli of findAndroidClis()) {
				const r = await exec(cli, ["apksim", "--help"], 10_000, this.env());
				if (r.code === 0 && /\bUsage:\s+android\s+apksim\b/i.test(r.stdout)) {
					this.cliReady = cli;
					return cli;
				}
			}
			return undefined;
		})().finally(() => {
			this.cliCheck = undefined;
		});
		return this.cliCheck;
	}

	/**
	 * Ensures the apksim runtime pack is downloaded and ready. On the very first run, Google's Android CLI lazily
	 * downloads and unpacks `apksim_pack.zip` (which can take well over 20 s), so we allow up to 5 minutes, report
	 * progress to the UI if it takes more than 1.5 s, and never cache failures so retrying works.
	 */
	async ensurePack(onStatus?: (msg: string) => void): Promise<string> {
		if (this.rootBroken) throw new Error(this.rootBroken);
		if (this.packVersion) return this.packVersion;
		const cli = await this.available();
		if (!cli) throw new Error(this.missing());
		if (this.packInflight) return this.packInflight;
		const report = onStatus ?? this.onStatus;
		this.packInflight = (async () => {
			let announced = false;
			const timer = setTimeout(() => {
				announced = true;
				report?.("Downloading apksim runtime (first run only)…");
			}, 1_500);
			timer.unref?.();
			try {
				const r = await exec(cli, ["apksim", "--", "version"], 300_000, this.env());
				const line = r.stdout
					.split(/\r?\n/)
					.find((l) => l.startsWith("droidsim") || l.startsWith("apksim"))
					?.trim();
				if (r.code === 0 && line) {
					this.packVersion = line;
					if (announced) this.packDownloaded = true;
					return line;
				}
				if (r.timedOut) {
					throw new Error("Downloading the apksim runtime timed out after 5 minutes. Check your connection and try again, or run `ANDROID_CLI_APKSIM=1 android apksim -- version` in a terminal.");
				}
				const detail = (r.stderr.trim() || r.stdout.trim()).split(/\r?\n/).filter(Boolean).slice(-3).join(" ").slice(0, 300);
				throw new Error(`Could not start the apksim runtime${detail ? `: ${detail}` : "."} Check your connection and try again, or run \`ANDROID_CLI_APKSIM=1 android apksim -- version\` in a terminal.`);
			} finally {
				clearTimeout(timer);
			}
		})().finally(() => {
			this.packInflight = undefined;
		});
		return this.packInflight;
	}

	private async run(args: string[], ms = 30_000): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean }> {
		await this.ensurePack();
		return exec(this.cliReady!, ["apksim", "--", ...args], ms, this.env());
	}

	missing(): string {
		if (this.rootBroken) return this.rootBroken;
		if (!apksimHostSupported()) return "apksim runs on Macs with Apple silicon only.";
		if (!this.androidCli()) return `To run Android apps with apksim, install Google's Android CLI (the \`android\` command): ${ANDROID_CLI_URL}. Pine turns apksim on by itself.`;
		return `This Android CLI has no apksim yet: run \`android update\`, or reinstall it from ${ANDROID_CLI_URL}.`;
	}

	private instance(name: string, dir?: string): Instance {
		// Names come from agents and the owner's client: only apksim's own pattern, never a path.
		if (!INSTANCE_RE.test(name)) throw new Error(`No apksim instance "${name.slice(0, 80)}".`);
		let inst = this.live.get(name);
		if (!inst) {
			const d = dir ?? path.join(this.root, "run", name);
			const sock = path.join(d, "control.sock");
			inst = { name, dir: d, tail: [], cmd: new ControlSocket(sock), frames: new ControlSocket(sock), probe: new ControlSocket(sock) };
			this.live.set(name, inst);
		}
		return inst;
	}

	private device(name: string, running: boolean): SimulatorDevice {
		const inst = this.live.get(name);
		const profile = inst?.profile;
		return {
			id: `${APKSIM_PREFIX}${name}`,
			name,
			platform: "android",
			kind: "simulator",
			state: running ? "booted" : this.starting.has(name) ? "booting" : "shutdown",
			runtime: ["apksim", profile].filter(Boolean).join(" · "),
			...(inst?.pkg && inst.pkg !== name ? { model: inst.pkg } : {}),
			...(inst && systemBarsOf(inst.dir) ? { systemBars: true } : {}),
			...(running && inst?.size ? { screen: { width: inst.size.width, height: inst.size.height } } : {}),
			...(running && inst?.natural ? { natural: { width: inst.natural.width, height: inst.natural.height } } : {}),
			...(this.roles.get(name) ?? {}),
		};
	}

	/** Who each instance is in its app's device set (from the manifests), for the tab's grouping and labels. */
	private roles = new Map<string, Pick<SimulatorDevice, "role" | "set" | "label" | "clonedAt" | "stale" | "deviceType" | "round">>();
	private dirs?: Promise<{ builtin?: string; owner?: string }>;

	/** Where apksim keeps its built-in profiles and the owner's own (read-only), from its `profiles` command. */
	private profileDirs(): Promise<{ builtin?: string; owner?: string }> {
		this.dirs ??= this.run(["profiles"], 20_000)
			.then((r) => {
				const found = profileDirs(`${r.stdout}\n${r.stderr}`);
				if (!found.builtin && !found.owner) this.dirs = undefined;
				return found;
			})
			.catch(() => {
				this.dirs = undefined;
				return {};
			});
		return this.dirs;
	}

	/** Reads every app's manifest again and updates what each device shows (role, label, staleness). */
	private async learnRoles(): Promise<DeviceSet[]> {
		const sets = listSets(this.root);
		const dirs = await this.profileDirs();
		this.roles.clear();
		for (const set of sets) {
			const hw = (name: string): Pick<SimulatorDevice, "deviceType" | "round"> => {
				const gen = readGenerated(this.root, name);
				if (!gen) return deviceTypeOf(name, {}, dirs);
				return { ...(typeof gen.deviceType === "string" ? { deviceType: gen.deviceType } : {}), ...(typeof gen.round === "boolean" ? { round: gen.round } : {}) };
			};
			this.roles.set(set.primary.instance, { role: "primary", set: set.app, label: set.primary.label, ...hw(set.primary.profile) });
			for (const f of set.followers) {
				const stale = set.primary.savedAt > f.clonedAt || Boolean(set.primary.build && f.build && set.primary.build !== f.build);
				this.roles.set(f.instance, {
					role: "follower",
					set: set.app,
					label: f.label,
					...(f.clonedAt ? { clonedAt: f.clonedAt } : {}),
					...(stale ? { stale: true } : {}),
					...hw(f.profile),
				});
			}
		}
		return sets;
	}

	/**
	 * Start a group of devices for an APK: its primary (created, reused, or upgraded in place when the
	 * APK changed) and a follower for every other device, each a copy-on-write clone of the primary's
	 * data. The primary is stopped for the copy so no database is caught mid-write, then started again.
	 */
	async runSet(o: {
		apk: string;
		devices: DeviceSpec[];
		fresh?: boolean;
		systemBars?: boolean;
		by: DeviceBy;
		/** Every device is a follower of the app's existing primary (the owner's "+" on a running group). */
		addOnly?: boolean;
		group?: { name?: string; overlay?: Record<string, unknown> };
	}): Promise<{ started: SimulatorDevice[]; failed: string[]; upgraded: boolean }> {
		// Whatever it marked as restarting is unmarked however it ends: a mark left behind would keep a
		// tile blurred and its frames refused.
		const held: string[] = [];
		try {
			return await this.startSet(o, held);
		} finally {
			for (const n of held) this.down.delete(n);
		}
	}

	private async startSet(o: Parameters<ApksimController["runSet"]>[0], held: string[]): Promise<{ started: SimulatorDevice[]; failed: string[]; upgraded: boolean }> {
		this.inUse();
		await this.ensurePack();
		const apk = path.resolve(o.apk);
		if (this.packDownloaded) this.onStatus?.(`Starting ${o.devices.length} device${o.devices.length === 1 ? "" : "s"} for ${path.basename(apk)}…`);
		if (!fs.existsSync(apk)) throw new Error(`APK not found: ${apk}`);
		if (!o.devices.length) throw new Error("No devices to start.");
		const dirs = await this.profileDirs();
		const gen = profilesDir(this.root);
		const argOf = (d: DeviceSpec) => {
			const arg = profileArg(d, dirs, gen);
			return arg.endsWith(".json") ? path.basename(arg, ".json") : arg;
		};
		const app = appSlug(apk);
		const build = await buildOf(apk);
		let set = readSet(this.root, app);
		let upgraded = false;
		const failed: string[] = [];
		const now = Date.now();
		// The same device: the same label, or the same plain profile (a request for "phone" is met by a
		// "phone · light" primary: light is the phone's own look).
		const same = (d: DeviceSpec, e: { label: string; base?: string; overlay?: Record<string, unknown> }) =>
			d.label === e.label || (d.base === e.base && !Object.keys(d.overrides).length && !Object.values(e.overlay ?? {}).some((v) => v === true || (typeof v === "number" && v !== 1) || typeof v === "string"));
		// The primary runs when it is one of the devices asked for, or ran already; otherwise it only holds
		// the data the others are copied from (a TV group after a phone set shows no phone).
		const wasRunning = set ? await this.ping(this.instance(app)) : false;
		const showPrimary = (s: DeviceSet) => wasRunning || (!o.addOnly && o.devices.some((d) => same(d, s.primary)));

		// The primary: made from the first device when there is none (or fresh), else kept, upgraded in place
		// when this is another build (apksim installs over it and keeps the data, like a store update).
		if (o.addOnly && !set) throw new Error("This app has no primary device yet: start it with sim_run_apk first.");
		// A new set has no data to copy yet: its followers install the APK themselves, started together with
		// the primary instead of after it.
		let brandNew = false;
		if (!set || o.fresh) {
			const d = o.devices[0];
			const profile = argOf(d);
			if (set) {
				// Starting over: a running primary must stop first (a start of a running instance returns it
				// as it is, data and all). Its devices keep their tiles while they come back.
				held.push(app, ...set.followers.map((f) => f.instance));
				for (const n of held) this.down.add(n);
				await Promise.all([this.shutdown(`${APKSIM_PREFIX}${app}`), ...set.followers.map((f) => this.dropFollower(f.instance))]);
			}
			brandNew = true;
			set = {
				app,
				package: this.live.get(app)?.pkg,
				apk,
				createdAt: now,
				updatedAt: now,
				primary: { instance: app, profile, base: d.base, label: d.label, overlay: d.overlay, build, by: o.by, savedAt: now },
				followers: [],
				...(o.group ? { group: o.group } : {}),
			};
			writeSet(this.root, set);
		} else if (build && set.primary.build && set.primary.build !== build) {
			// apksim installs a changed build when an instance starts and keeps its data, like a store update:
			// every running device restarts as itself (same instance, same tile), none is cloned again. The
			// primary always runs once, to take the build the next copies are made from.
			const s = set;
			const up = new Set(await this.running());
			const gone = s.followers.filter((f) => !up.has(f.instance));
			await Promise.all(gone.map((f) => this.dropFollower(f.instance)));
			const live = s.followers.filter((f) => up.has(f.instance));
			const all = [{ instance: app, profile: s.primary.profile }, ...live];
			const ok = new Set<string>();
			await this.restarting(
				all.map((d) => d.instance),
				async () => {
					const bars = new Map(all.map((d) => [d.instance, d.instance === app ? o.systemBars : systemBarsOf(this.instance(d.instance).dir)]));
					// Each device is down only for its own restart: it stops when a start slot is free, not all at once.
					const results = await pool(all, startSlots(), async (d) => {
						await this.shutdown(`${APKSIM_PREFIX}${d.instance}`);
						return this.start({ apk, instance: d.instance, profile: d.profile, systemBars: bars.get(d.instance) });
					});
					results.forEach((r, j) => {
						if (r.status === "fulfilled") ok.add(all[j].instance);
						else failed.push(r.reason instanceof Error ? r.reason.message : String(r.reason));
					});
				},
			);
			if (!ok.has(app)) throw new Error(failed[0] ?? `The new build did not start on ${app}.`);
			if (!showPrimary(s)) await this.shutdown(`${APKSIM_PREFIX}${app}`);
			// Only the build changed, not the data: the followers are no more out of date than before.
			await Promise.all(live.filter((f) => !ok.has(f.instance)).map((f) => this.dropFollower(f.instance)));
			s.followers = live.filter((f) => ok.has(f.instance)).map((f) => ({ ...f, build }));
			s.primary = { ...s.primary, build };
			s.apk = apk;
			upgraded = true;
			writeSet(this.root, s);
		}
		const primary = set;
		// The primary starts in the same pool as the followers: first, so it has a slot at once.
		const primaryStart = brandNew || (!wasRunning && showPrimary(primary));

		// Followers for the devices the primary is not: reuse a running one with the same label.
		const want = o.addOnly ? o.devices : o.devices.filter((d) => !same(d, primary.primary));
		const running = new Set(await this.running());
		const fresh: Array<{ d: DeviceSpec; name: string; profile: string }> = [];
		const reuse: SimulatorDevice[] = [];
		const taken = new Set([primary.primary.instance, ...primary.followers.map((f) => f.instance)]);
		for (const d of want) {
			const have = primary.followers.find((f) => same(d, f));
			if (have && running.has(have.instance)) {
				reuse.push(this.device(have.instance, true));
				continue;
			}
			if (have) await this.dropFollower(have.instance);
			const name = followerName(app, d.label, taken);
			taken.add(name);
			fresh.push({ d, name, profile: argOf(d) });
		}
		const started: SimulatorDevice[] = [];
		const cloned: typeof fresh = [];
		if (fresh.length && !brandNew) {
			// One consistent copy for all of them: the primary stops while they are cloned (copy-on-write, so
			// all at once), and starts again with them below where it is shown.
			if (showPrimary(primary)) {
				held.push(app);
				this.down.add(app);
			}
			await this.shutdown(`${APKSIM_PREFIX}${app}`);
			const copies = await Promise.allSettled(fresh.map((f) => cloneInstance(this.root, app, f.name)));
			copies.forEach((r, j) => (r.status === "fulfilled" ? cloned.push(fresh[j]) : failed.push(r.reason instanceof Error ? r.reason.message : String(r.reason))));
		} else cloned.push(...fresh);
		const againPrimary = primaryStart || (fresh.length > 0 && !brandNew && showPrimary(primary));
		const pkg = primary.package ?? this.live.get(app)?.pkg;
		const clonedAt = Date.now();
		type Job = { primary: true } | { primary: false; f: (typeof fresh)[number] };
		const jobs: Job[] = [...(againPrimary ? [{ primary: true as const }] : []), ...cloned.map((f) => ({ primary: false as const, f }))];
		const results = await pool(jobs, startSlots(), (job) =>
			job.primary
				? this.start({ apk, instance: app, profile: primary.primary.profile, fresh: o.fresh, systemBars: o.systemBars })
				: // A copy carries the installed app, so it starts by package; a new set's follower installs the APK.
					this.start({ ...(pkg && !brandNew ? { pkg } : { apk }), instance: job.f.name, profile: job.f.profile, systemBars: o.systemBars }),
		);
		results.forEach((r, j) => {
			const job = jobs[j];
			if (job.primary) {
				if (r.status === "rejected") failed.unshift(r.reason instanceof Error ? r.reason.message : String(r.reason));
				return;
			}
			const f = job.f;
			if (r.status === "fulfilled") {
				started.push(r.value);
				const entry: FollowerEntry = { instance: f.name, profile: f.profile, base: f.d.base, overlay: f.d.overlay, label: f.d.label, from: app, clonedAt, build, by: o.by };
				primary.followers = [...primary.followers.filter((x) => x.instance !== f.name), entry];
			} else {
				failed.push(r.reason instanceof Error ? r.reason.message : String(r.reason));
				removeInstance(this.root, f.name);
			}
		});
		for (const n of held) this.down.delete(n);
		// A new set whose primary did not start has nothing to copy from later: say why instead of half a set.
		if (brandNew && results[0]?.status === "rejected") {
			await Promise.all(started.map((d) => this.dropFollower(apksimInstance(d.id))));
			primary.followers = [];
			writeSet(this.root, primary);
			throw new Error(failed[0]);
		}
		if (o.group) primary.group = o.group;
		primary.package ??= this.live.get(app)?.pkg;
		writeSet(this.root, primary);
		await this.learnRoles();
		const primaryUp = await this.ping(this.instance(app));
		const out = [...(primaryUp ? [this.device(app, true)] : []), ...reuse, ...started.map((d) => this.device(apksimInstance(d.id), true))];
		return { started: out, failed, upgraded };
	}

	/** Stops a follower and removes it (folder and manifest entry): followers are throwaway. */
	private async dropFollower(name: string): Promise<void> {
		await this.shutdown(`${APKSIM_PREFIX}${name}`).catch(() => {});
		this.live.delete(name);
		removeInstance(this.root, name);
	}

	/** Whether a device is a follower (its instance name carries the separator), i.e. throwaway. */
	isFollower(id: string): boolean {
		return apksimInstance(id).includes(FOLLOWER_SEP);
	}

	/** Stops a device: a follower is removed with its data, the primary keeps its data. */
	async stopDevice(id: string): Promise<void> {
		const name = apksimInstance(id);
		if (!this.isFollower(id)) return this.shutdown(id);
		await this.dropFollower(name);
		const app = name.slice(0, name.indexOf(FOLLOWER_SEP));
		const set = readSet(this.root, app);
		if (set) writeSet(this.root, { ...set, followers: set.followers.filter((f) => f.instance !== name) });
		await this.learnRoles();
	}

	/** Clones a follower again from its primary (the primary stops for the copy), same device and label. */
	async refresh(id: string): Promise<SimulatorDevice> {
		await this.ensurePack();
		this.inUse();
		const name = apksimInstance(id);
		const app = name.slice(0, name.indexOf(FOLLOWER_SEP));
		const set = this.isFollower(id) ? readSet(this.root, app) : undefined;
		const f = set?.followers.find((x) => x.instance === name);
		if (!set || !f) throw new Error("Only a follower can be refreshed from its primary.");
		await this.dropFollower(name);
		await this.shutdown(`${APKSIM_PREFIX}${app}`);
		await cloneInstance(this.root, app, name);
		const pkg = set.package;
		const apk = set.apk;
		await this.start({ ...(apk && fs.existsSync(apk) ? { apk } : { pkg }), instance: app, profile: set.primary.profile });
		const dev = await this.start({ ...(pkg ? { pkg } : { apk }), instance: name, profile: f.profile });
		writeSet(this.root, { ...set, followers: set.followers.map((x) => (x.instance === name ? { ...x, clonedAt: Date.now(), build: set.primary.build } : x)) });
		await this.learnRoles();
		return this.device(apksimInstance(dev.id), true);
	}

	/**
	 * Makes a follower's state the primary's ("Save this device's state"): the follower's data becomes
	 * the primary's, the old primary's data becomes a follower labelled "previous". Both stop for the
	 * swap and start again; other followers are now behind (Refresh).
	 */
	async makePrimary(id: string): Promise<SimulatorDevice> {
		await this.ensurePack();
		this.inUse();
		const name = apksimInstance(id);
		const app = name.slice(0, name.indexOf(FOLLOWER_SEP));
		const set = this.isFollower(id) ? readSet(this.root, app) : undefined;
		const f = set?.followers.find((x) => x.instance === name);
		if (!set || !f) throw new Error("Only a follower can become the primary.");
		await this.shutdown(id);
		await this.shutdown(`${APKSIM_PREFIX}${app}`);
		const run = path.join(this.root, "run");
		const previous = followerName(app, "previous", new Set(set.followers.map((x) => x.instance)));
		const tmp = path.join(run, `.swap-${process.pid}`);
		fs.renameSync(path.join(run, app), tmp);
		fs.renameSync(path.join(run, name), path.join(run, app));
		fs.renameSync(tmp, path.join(run, previous));
		for (const n of [app, name, previous]) this.live.delete(n);
		const now = Date.now();
		const next: DeviceSet = {
			...set,
			primary: { instance: app, profile: f.profile, base: f.base, label: f.label, overlay: f.overlay, build: f.build, by: f.by, savedAt: now },
			followers: [
				...set.followers.filter((x) => x.instance !== name),
				{ instance: previous, profile: set.primary.profile, base: set.primary.base, label: `${set.primary.label} (previous)`, overlay: set.primary.overlay, build: set.primary.build, from: app, clonedAt: now, by: set.primary.by },
			],
		};
		writeSet(this.root, next);
		const pkg = set.package;
		await this.start({ ...(pkg ? { pkg } : { apk: set.apk }), instance: app, profile: f.profile });
		await this.start({ ...(pkg ? { pkg } : { apk: set.apk }), instance: previous, profile: set.primary.profile }).catch(() => {});
		await this.learnRoles();
		return this.device(app, true);
	}

	/** A throwaway copy of a device (the primary or a follower) as another follower, optionally as another device. */
	async fork(id: string, device?: DeviceSpec): Promise<SimulatorDevice> {
		await this.ensurePack();
		this.inUse();
		const name = apksimInstance(id);
		const app = name.includes(FOLLOWER_SEP) ? name.slice(0, name.indexOf(FOLLOWER_SEP)) : name;
		const set = readSet(this.root, app);
		if (!set) throw new Error(`"${name}" is not one of this conversation's apksim devices.`);
		const src = name === app ? set.primary : set.followers.find((x) => x.instance === name);
		if (!src) throw new Error(`No device "${name}".`);
		const dirs = await this.profileDirs();
		const profile = device ? ((arg) => (arg.endsWith(".json") ? path.basename(arg, ".json") : arg))(profileArg(device, dirs, profilesDir(this.root))) : src.profile;
		const label = device?.label ?? `${src.label} copy`;
		const copy = followerName(app, label, new Set([app, ...set.followers.map((x) => x.instance)]));
		const wasRunning = await this.ping(this.instance(name));
		await this.shutdown(id);
		await cloneInstance(this.root, name, copy);
		const pkg = set.package;
		if (wasRunning) await this.start({ ...(pkg ? { pkg } : { apk: set.apk }), instance: name, profile: src.profile });
		const dev = await this.start({ ...(pkg ? { pkg } : { apk: set.apk }), instance: copy, profile });
		writeSet(this.root, { ...set, followers: [...set.followers, { instance: copy, profile, label, overlay: device?.overlay, from: name, clonedAt: Date.now(), build: src.build, by: "agent" }] });
		await this.learnRoles();
		return this.device(apksimInstance(dev.id), true);
	}

	/** Whether this conversation has any apksim instances on disk or in memory (avoids spawning apksim just to list empty roots). */
	private hasLocalInstances(): boolean {
		if (this.live.size > 0) return true;
		try {
			return fs.readdirSync(path.join(this.root, "run")).length > 0;
		} catch {
			return false;
		}
	}

	/** Every apksim instance on this machine: running ones first. Empty when apksim is not there. */
	async listDevices(): Promise<{ devices: SimulatorDevice[]; missing?: string }> {
		if (this.rootBroken || !(await this.available())) return { devices: [] };
		if (!this.hasLocalInstances()) return { devices: [] };
		const r = await this.run(["instances"], 15_000);
		if (r.code !== 0) return { devices: [], missing: r.stderr.trim() || "apksim instances failed" };
		const found = parseInstances(r.stdout);
		for (const f of found) {
			this.instance(f.name, f.dir);
			// A frames socket left by an instance that ended (killed, crashed) would look live.
			if (!f.running && !this.starting.has(f.name)) fs.rmSync(path.join(f.dir, "frames.sock"), { force: true });
		}
		await this.learnRoles();
		// Display sizes of the running ones, for the tab's resize handles (one short socket call each).
		await Promise.all(found.filter((f) => f.running).map((f) => this.dims(this.instance(f.name), true).catch(() => undefined)));
		const devices = found.map((f) => this.device(f.name, f.running));
		devices.sort((a, b) => (a.state === b.state ? a.name.localeCompare(b.name) : a.state === "booted" ? -1 : 1));
		return { devices };
	}

	/** Names of instances whose control socket answers right now (cheap: no process spawn). */
	async running(): Promise<string[]> {
		const names: string[] = [];
		await Promise.all(
			[...this.live.values()].map(async (inst) => {
				if (!fs.existsSync(inst.probe.file)) return;
				try {
					await inst.probe.send("ping", 5_000);
					names.push(inst.name);
				} catch {
					// not running
				}
			}),
		);
		return names.sort();
	}

	/** Instances Pine started in this server (plus any it attached to) that are still running. */
	knownRunning(): string[] {
		return [...this.live.values()].filter((i) => i.proc && i.proc.exitCode === null && i.proc.signalCode === null && !i.exited).map((i) => i.name).sort();
	}

	private async ping(inst: Instance): Promise<boolean> {
		try {
			return (await inst.probe.text("ping", 2_000)) === "pong";
		} catch {
			return false;
		}
	}

	/** Start an APK or installed package in a (new) headless instance; resolves once its first activity is idle. */
	async start(o: ApksimStart): Promise<SimulatorDevice> {
		this.inUse();
		await this.ensurePack();
		if (!o.apk && !o.pkg) throw new Error("Give an .apk path (or the package of an installed app) to start in apksim.");
		if (o.profile && !(APKSIM_PROFILES as readonly string[]).includes(o.profile) && !/\.json$/i.test(o.profile)) {
			// A profile pine generated for this conversation (an overlay or a group's variant) goes by its file.
			const file = path.join(profilesDir(this.root), `${o.profile}.json`);
			if (!/^[A-Za-z0-9._-]{1,60}$/.test(o.profile) || !fs.existsSync(file)) throw new Error(`Unknown apksim profile "${o.profile}". Use one of: ${APKSIM_PROFILES.join(", ")}.`);
			o = { ...o, profile: file };
		}
		const apk = o.apk ? path.resolve(o.apk) : undefined;
		if (apk && !fs.existsSync(apk)) throw new Error(`APK not found: ${apk}`);
		if (o.instance && !INSTANCE_RE.test(o.instance)) throw new Error("Instance names use letters, digits, dot, dash and underscore only.");

		const listed = await this.listDevices();
		const runningNow = new Set(listed.devices.filter((d) => d.state === "booted").map((d) => d.name));
		const taken = new Set([...runningNow, ...this.starting]);
		let name = o.instance;
		if (name && runningNow.has(name)) {
			// Same instance twice would start a second app process without a control socket: attach instead.
			const inst = this.instance(name);
			if (await this.ping(inst)) return this.device(name, true);
		}
		if (name && this.starting.has(name)) throw new Error(`apksim instance "${name}" is already starting.`);
		if (!name) {
			// Every copy of one APK shares its file name as stem (m3-debug, m3-debug-tablet, m3-debug-2, ...).
			const stem = apk ? path.basename(apk).replace(/\.apk$/i, "") : (o.pkg ?? "app");
			name = uniqueInstance(o.profile && o.profile !== "phone" ? `${stem}-${o.profile}` : stem, taken);
		}

		const cli = this.androidCli()!;
		// With the SDL stand-in the engine runs its window presenter (no window appears): frames at vsync
		// rate as JPEGs on frames.sock. Without it, headless, and frames come as PNGs over control.sock.
		const sdl = await this.sdlShim();
		const args = ["apksim", "--", ...(apk ? [apk] : ["run", o.pkg!]), ...(sdl ? [] : ["--headless"]), "--instance", name];
		if (o.profile) args.push("--profile", o.profile);
		if (o.systemBars) args.push("--system-bars");
		// Fresh: pine empties its own folder for this instance rather than pass apksim --fresh, which
		// would wipe the instance of that name wherever apksim puts it (~/.apksim, were DROIDSIM_ROOT
		// ever ignored: the owner's own). Only the exact path inside this conversation's root.
		if (o.fresh) {
			const own = path.join(this.root, "run", name);
			if (path.dirname(own) === path.join(this.root, "run") && /^[A-Za-z0-9._-]{1,80}$/.test(name)) fs.rmSync(own, { recursive: true, force: true });
		}

		const inst = this.instance(name);
		if (apk) inst.apk = apk;
		inst.cmd.close();
		inst.frames.close();
		inst.stream?.close();
		inst.stream = undefined;
		inst.exited = undefined;
		inst.tail = [];
		inst.size = undefined;
		this.starting.add(name);
		fs.mkdirSync(this.root, { recursive: true });
		const frames = sdl ? framesDir() : undefined;
		const proc = spawn(cli, args, {
			env: sdl ? { ...this.env(), DROIDSIM_SDL2_LIB: sdl, ...(frames ? { PINE_FRAMES_DIR: frames } : {}) } : this.env(),
			stdio: ["ignore", "pipe", "pipe"],
		});
		inst.proc = proc;

		let ready: (() => void) | undefined;
		let fail: ((e: Error) => void) | undefined;
		const started = new Promise<void>((res, rej) => {
			ready = res;
			fail = rej;
		});
		const onLine = (line: string) => {
			if (!line) return;
			inst.tail.push(line);
			if (inst.tail.length > 400) inst.tail.splice(0, inst.tail.length - 400);
			const head = /^droidsim: [^:]+: profile (\S+):/.exec(line);
			if (head) inst.profile = head[1];
			const comp = /^DROIDSIM-RUN (?:resumed|idle) component=([^/\s]+)\//.exec(line);
			if (comp) inst.pkg = comp[1];
			if (line.startsWith("DROIDSIM-RUN idle ")) ready?.();
		};
		for (const stream of [proc.stdout, proc.stderr]) {
			let rest = "";
			stream?.setEncoding("utf8");
			stream?.on("data", (d: string) => {
				const parts = (rest + d).split(/\r?\n/);
				rest = parts.pop() ?? "";
				for (const p of parts) onLine(p);
			});
		}
		proc.on("exit", (code, signal) => {
			const why = signal ? `stopped (${signal})` : code === 0 ? "the app finished" : (EXIT_WHY[code ?? -1] ?? `exit ${code}`);
			// A device stopped and started again (a copy, a restart) has a newer process by now: this late
			// exit must not mark it gone or take its sockets, and its log lines are the new process's.
			const current = inst.proc === proc;
			const errors = current ? inst.tail.filter((l) => / [EF] |FATAL|Exception|droidsim: .*(error|fail)/i.test(l)).slice(-6).join("\n") : "";
			// A start still waiting fails with what the app said before it ended.
			fail?.(new Error(`apksim "${name}" exited: ${why}.${errors ? `\n${errors}` : ""}`));
			if (!current) return;
			inst.exited = why;
			inst.cmd.close();
			inst.frames.close();
			inst.probe.close();
			inst.stream?.close();
			inst.stream = undefined;
			// The SDL stand-in cannot remove its socket when the process ends; a stale one would look live.
			// Where it bound in the short /tmp folder, that socket goes too (only one inside that folder).
			const link = path.join(inst.dir, "frames.sock");
			const bound = socketPath(link);
			const short = framesDir();
			if (short && bound !== link && path.dirname(bound) === short) fs.rmSync(bound, { force: true });
			fs.rmSync(link, { force: true });
		});
		proc.on("error", (e) => fail?.(e));

		const giveUp = new AbortController();
		try {
			await Promise.race([
				started,
				delay(120_000, undefined, { signal: giveUp.signal }).then(() => {
					throw new Error(`apksim "${name}" did not reach its first idle activity in 120 s.`);
				}),
			]);
			for (let i = 0; i < 40 && !(await this.ping(inst)); i++) await delay(100);
			// DROIDSIM_ROOT is apksim's own variable but not in its --help: if a later apksim ignores it, the
			// instance landed in ~/.apksim beside the owner's. Stop it and turn apksim off, never fall back.
			if (!fs.existsSync(path.join(this.root, "run", name, "launcher.conf"))) {
				this.rootBroken = "This apksim ignores DROIDSIM_ROOT, so pine cannot keep its devices apart from yours. Update pine or the Android CLI.";
				await inst.cmd.send("quit", 5_000).catch(() => {});
				throw new Error(this.rootBroken);
			}
			// Marks it as pine's: "stop all" stops only instances with this file, never the owner's own.
			fs.writeFileSync(path.join(inst.dir, PINE_MARK), `${new Date().toISOString()}\n`);
		} catch (e) {
			try {
				proc.kill();
			} catch {
				// gone
			}
			throw e;
		} finally {
			giveUp.abort();
			this.starting.delete(name);
			ready = undefined;
			fail = undefined;
		}
		return this.device(name, true);
	}

	/** Attach to a running instance, or start a stopped one again with the app it holds. */
	async boot(id: string, profile?: string): Promise<SimulatorDevice> {
		const name = apksimInstance(id);
		if (!INSTANCE_RE.test(name)) throw new Error(`No apksim instance "${name}".`);
		const inst = this.instance(name);
		if (await this.ping(inst)) return this.device(name, true);
		let pkg = inst.pkg;
		if (!pkg) {
			const r = await this.run(["list", "--instance", name, "--json"], 30_000);
			try {
				const pkgs = JSON.parse(r.stdout) as Array<{ packageName?: string; activities?: Array<{ launcher?: boolean }> }>;
				pkg = (pkgs.find((p) => p.activities?.some((a) => a.launcher)) ?? pkgs[0])?.packageName;
			} catch {
				// below
			}
		}
		if (!pkg) throw new Error(`apksim instance "${name}" has no app installed. Start one with sim_install and an .apk path.`);
		return this.start({ pkg, instance: name, profile });
	}

	/** The APK an instance runs: remembered from its start, else what apksim recorded when it installed it. */
	async apkOf(id: string): Promise<string | undefined> {
		const inst = this.instance(apksimInstance(id));
		if (inst.apk && fs.existsSync(inst.apk)) return inst.apk;
		const r = await this.run(["list", "--instance", inst.name, "--json"], 30_000).catch(() => undefined);
		try {
			const pkgs = JSON.parse(r?.stdout ?? "[]") as Array<{ packageName?: string; sourceApk?: string }>;
			const found = (pkgs.find((p) => p.packageName === inst.pkg) ?? pkgs[0])?.sourceApk;
			if (found && fs.existsSync(found)) return (inst.apk = found);
		} catch {
			// below
		}
		return undefined;
	}

	/**
	 * Start an instance again with or without system bars. apksim reads them at launch only, so this is
	 * a restart: the app's saved data stays, its current screen does not.
	 */
	/**
	 * Back on an app's first screen finishes it, and an apksim instance ends with its app: there is no
	 * launcher to fall back to. A phone would show its home screen and the app would be a tap away, so
	 * an instance pine started is opened again (its data stays). Runs after the Back, never delaying it.
	 */
	private async reopenAfterBack(inst: Instance, again: { apk?: string; pkg?: string; profile?: string; systemBars: boolean }): Promise<void> {
		if (!this.startedByPine(`${APKSIM_PREFIX}${inst.name}`) || (!again.apk && !again.pkg)) return;
		for (let i = 0; i < 8; i++) {
			await delay(250);
			if (!(await this.ping(inst))) break;
			if (i === 7) return;
		}
		// Gone: wait for the process to let go of the instance, then start the same app in it again.
		if (inst.proc && inst.proc.exitCode === null && inst.proc.signalCode === null) await Promise.race([new Promise((r) => inst.proc?.once("exit", r)), delay(4_000)]);
		await this.start({ ...(again.apk ? { apk: again.apk } : { pkg: again.pkg }), instance: inst.name, profile: again.profile, systemBars: again.systemBars }).catch(() => {});
	}

	async setSystemBars(id: string, on: boolean): Promise<SimulatorDevice> {
		const inst = this.instance(apksimInstance(id));
		if (systemBarsOf(inst.dir) === on && (await this.ping(inst))) return this.device(inst.name, true);
		const apk = await this.apkOf(id);
		const pkg = inst.pkg;
		const profile = inst.profile;
		if (!apk && !pkg) throw new Error(`Pine does not know which app ${inst.name} runs, so it cannot start it again.`);
		return this.restarting([inst.name], async () => {
			await this.shutdown(id);
			return this.start({ ...(apk ? { apk } : { pkg }), instance: inst.name, profile, systemBars: on });
		});
	}

	/** Instances stopped only to start again: the tab keeps their tiles, showing the last frame blurred. */
	private down = new Set<string>();

	private async restarting<T>(names: string[], fn: () => Promise<T>): Promise<T> {
		for (const n of names) this.down.add(n);
		try {
			return await fn();
		} finally {
			for (const n of names) this.down.delete(n);
		}
	}

	/** Instance names restarting right now. */
	restartingNow(): string[] {
		return [...this.down];
	}

	async shutdown(id: string): Promise<void> {
		const inst = this.instance(apksimInstance(id));
		try {
			await inst.cmd.send("quit", 5_000);
		} catch {
			// not running or already quitting
		}
		const proc = inst.proc;
		if (proc && proc.exitCode === null && proc.signalCode === null) {
			await Promise.race([new Promise((r) => proc.once("exit", r)), delay(4_000)]);
			if (proc.exitCode === null && proc.signalCode === null) proc.kill();
		}
		inst.cmd.close();
		inst.frames.close();
		inst.stream?.close();
		inst.stream = undefined;
	}

	private async ctl(id: string): Promise<Instance> {
		const inst = this.instance(apksimInstance(id));
		if (inst.exited && inst.proc) throw new Error(`apksim "${inst.name}" is not running: ${inst.exited}. Start it again with sim_boot.`);
		return inst;
	}

	/** Why frames are slower than they could be (the SDL stand-in did not build), once; then undefined. */
	takeSdlWhy(): string | undefined {
		const why = this.sdlWhy;
		this.sdlWhy = undefined;
		return why;
	}

	/** Note that the apksim runtime pack was downloaded on first run, once; then undefined. */
	takePackNote(): string | undefined {
		if (!this.packDownloaded) return undefined;
		this.packDownloaded = false;
		return "Downloaded the apksim runtime for this machine (first run only).";
	}

	/** Whether pine started this instance: it lives in this server's root (and carries pine's marker). */
	startedByPine(id: string): boolean {
		const dir = this.instance(apksimInstance(id)).dir;
		return dir.startsWith(this.root + path.sep) && fs.existsSync(path.join(dir, PINE_MARK));
	}

	/** Whether this instance serves live frames (started with the SDL stand-in). */
	streams(id: string): boolean {
		const inst = this.instance(apksimInstance(id));
		return !(inst.exited && inst.proc) && fs.existsSync(path.join(inst.dir, "frames.sock"));
	}

	/** The next frame newer than `after` from the instance's frame server (JPEG, longest edge `edge`). */
	streamFrame(id: string, after: number, edge = 1280, quality = 70): Promise<StreamFrame> {
		const inst = this.instance(apksimInstance(id));
		inst.stream ??= new FrameStream(path.join(inst.dir, "frames.sock"));
		return inst.stream.next(after, edge, quality);
	}

	async screenshot(id: string): Promise<ApksimFrame> {
		const inst = await this.ctl(id);
		const bytes = await inst.frames.send("screenshot", 10_000);
		const size = parsePngSize(bytes);
		if (!size.width) throw new Error(`apksim "${inst.name}" sent no picture.`);
		inst.size = size;
		return { bytes, mime: "image/png", ...size };
	}

	private async dims(inst: Instance, fresh = false): Promise<{ width: number; height: number }> {
		if (inst.size && inst.natural && !fresh) return inst.size;
		const d = JSON.parse(await inst.probe.text("display", 5_000)) as { width?: number; height?: number; rotation?: number; profileSize?: string; densityDpi?: number };
		inst.size = { width: Number(d.width) || 1080, height: Number(d.height) || 2400 };
		inst.dpi = Number(d.densityDpi) || 420;
		// profileSize is the upright size; turned sideways its sides swap, as the display's do.
		const m = /^(\d+)x(\d+)$/.exec(String(d.profileSize ?? ""));
		if (m) {
			const [w, h] = [Number(m[1]), Number(m[2])];
			inst.natural = d.rotation === 90 || d.rotation === 270 ? { width: h, height: w } : { width: w, height: h };
		}
		return inst.size;
	}

	/**
	 * Make an instance's display `width` x `height` pixels, live (the app gets a configuration change,
	 * as on a resizable window), or back to its profile's size with "reset". Returns the device with
	 * its new size.
	 */
	async resize(id: string, size: { width: number; height: number } | "reset"): Promise<SimulatorDevice> {
		const inst = await this.ctl(id);
		await this.dims(inst, true);
		let to = size === "reset" ? inst.natural : size;
		// A watch face is round: it only scales uniformly, or it turns into an oval.
		if (to && size !== "reset" && inst.profile === "wear") {
			const side = Math.max(to.width, to.height);
			to = { width: side, height: side };
		}
		if (!to) throw new Error(`apksim "${inst.name}" did not say its profile's size.`);
		const side = (v: number) => Math.round(Math.min(Math.max(Number.isFinite(v) ? v : APKSIM_SIZE.min, APKSIM_SIZE.min), APKSIM_SIZE.max));
		await inst.cmd.send(`resize ${side(to.width)} ${side(to.height)}`, 10_000);
		inst.size = undefined;
		return this.describe(id);
	}

	/** The device entry with its display size read again (after a resize or rotation). */
	async describe(id: string): Promise<SimulatorDevice> {
		const inst = this.instance(apksimInstance(id));
		await this.dims(inst, true);
		return this.device(inst.name, true);
	}

	private async px(inst: Instance, rx: number, ry: number): Promise<[number, number]> {
		const d = await this.dims(inst);
		const c = (v: number) => Math.min(Math.max(Number.isFinite(v) ? v : 0.5, 0), 1);
		return [Math.round(c(rx) * (d.width - 1)), Math.round(c(ry) * (d.height - 1))];
	}

	async pointer(id: string, phase: "down" | "move" | "up", rx: number, ry: number): Promise<void> {
		const inst = await this.ctl(id);
		const [x, y] = await this.px(inst, rx, ry);
		try {
			await inst.cmd.send(`input ${phase} ${x} ${y}`, 5_000);
		} catch (e) {
			// A move or release whose press never landed (the tile re-rendered, the press failed) is harmless: drop it.
			if (phase !== "down" && /no touch in progress/i.test(e instanceof Error ? e.message : String(e))) return;
			throw e;
		}
	}

	/**
	 * Scroll under a point as a mouse wheel does (Android ACTION_SCROLL): it lands at once, with no
	 * press, drag or fling, so the content follows the owner's trackpad. `dy`/`dx` are how far the
	 * content moves, as a share of the screen (down/right positive). Android scrolls 64 dp per notch.
	 */
	async scroll(id: string, rx: number, ry: number, dy: number, dx: number): Promise<void> {
		const inst = await this.ctl(id);
		const [x, y] = await this.px(inst, rx, ry);
		const d = await this.dims(inst);
		const notch = (64 * (inst.dpi ?? 420)) / 160;
		const clamp = (v: number) => Math.max(-40, Math.min(40, Number.isFinite(v) ? v : 0));
		const v = clamp((dy * d.height) / notch);
		const h = clamp((-dx * d.width) / notch);
		if (Math.abs(v) < 0.001 && Math.abs(h) < 0.001) return;
		await inst.cmd.send(`input scroll ${x} ${y} ${v.toFixed(3)} ${h.toFixed(3)}`, 5_000);
	}

	async tap(id: string, rx: number, ry: number, holdMs = 50): Promise<void> {
		const inst = await this.ctl(id);
		const [x, y] = await this.px(inst, rx, ry);
		if (holdMs <= 120) {
			await inst.cmd.send(`input tap ${x} ${y}`, 5_000);
			return;
		}
		await inst.cmd.send(`input down ${x} ${y}`, 5_000);
		await delay(Math.min(holdMs, 10_000));
		await inst.cmd.send(`input up ${x} ${y}`, 5_000);
	}

	async swipe(id: string, x1: number, y1: number, x2: number, y2: number, durationMs = 300): Promise<void> {
		const inst = await this.ctl(id);
		const [ax, ay] = await this.px(inst, x1, y1);
		const [bx, by] = await this.px(inst, x2, y2);
		const ms = Math.max(50, Math.min(durationMs, 5_000));
		await inst.cmd.send(`input swipe ${ax} ${ay} ${bx} ${by} ${ms}`, ms + 5_000);
	}

	async typeText(id: string, text: string, submit = false): Promise<void> {
		const inst = await this.ctl(id);
		// A field tapped a moment ago takes focus a little later; text sent before that becomes key
		// events that no field takes. Wait for a focused editor (not longer than 1.5 s: maybe none is meant).
		for (let i = 0; i < 15; i++) {
			const ime = await inst.cmd
				.text("input ime", 5_000)
				.then((t) => JSON.parse(t) as { editorInputType?: string })
				.catch(() => undefined);
			if (!ime || (ime.editorInputType && ime.editorInputType !== "0x0")) break;
			await delay(100);
		}
		// A JSON string keeps any Unicode and newlines on one protocol line.
		if (text) await inst.cmd.send(`input text ${JSON.stringify(text)}`, 10_000);
		if (submit) await inst.cmd.send("input key ENTER", 5_000);
	}

	async key(id: string, key: string): Promise<void> {
		const inst = await this.ctl(id);
		const names: Record<string, string> = {
			enter: "ENTER",
			return: "ENTER",
			backspace: "DEL",
			delete: "FORWARD_DEL",
			escape: "ESCAPE",
			esc: "ESCAPE",
			tab: "TAB",
			space: "SPACE",
			arrowup: "DPAD_UP",
			up: "DPAD_UP",
			arrowdown: "DPAD_DOWN",
			down: "DPAD_DOWN",
			arrowleft: "DPAD_LEFT",
			left: "DPAD_LEFT",
			arrowright: "DPAD_RIGHT",
			right: "DPAD_RIGHT",
		};
		const spec = names[key.toLowerCase()];
		if (spec) return void (await inst.cmd.send(`input key ${spec}`, 5_000));
		if (key.length === 1) return this.typeText(id, key);
		if (/^[A-Z0-9_+]{1,40}$/.test(key)) return void (await inst.cmd.send(`input key ${key}`, 5_000));
		throw new Error(`Unsupported key: ${key}`);
	}

	async button(id: string, button: string, current: SimulatorOrientation): Promise<SimulatorOrientation> {
		const inst = await this.ctl(id);
		if (button === "rotate_left" || button === "rotate_right") {
			await inst.cmd.send(`rotate ${button === "rotate_right" ? "right" : "left"}`, 10_000);
			inst.size = undefined;
			const order: SimulatorOrientation[] = ["portrait", "landscape-right", "portrait-upside-down", "landscape-left"];
			const i = Math.max(0, order.indexOf(current));
			return order[(i + (button === "rotate_right" ? 1 : 3)) % 4];
		}
		// What a TV remote has, for TV apps (D-pad focus, OK, media keys); any app gets them.
		const keys: Record<string, string> = {
			back: "BACK",
			menu: "MENU",
			dpad_up: "DPAD_UP",
			dpad_down: "DPAD_DOWN",
			dpad_left: "DPAD_LEFT",
			dpad_right: "DPAD_RIGHT",
			dpad_center: "DPAD_CENTER",
			play_pause: "MEDIA_PLAY_PAUSE",
			rewind: "MEDIA_REWIND",
			fast_forward: "MEDIA_FAST_FORWARD",
		};
		// One app in a window: no launcher to go home to, no lock screen, no recents, no hardware keys.
		if (!keys[button]) {
			throw new Error(`apksim runs one app with no launcher, lock screen, or hardware keys, so "${button}" does nothing there. It takes back, rotate, menu, and the TV remote keys (dpad_up, dpad_down, dpad_left, dpad_right, dpad_center, play_pause, rewind, fast_forward).`);
		}
		if (button === "back") {
			// Apps and their data are gathered before Back, in case it ends the instance (below).
			const apk = await this.apkOf(id).catch(() => undefined);
			const again = { apk, pkg: inst.pkg, profile: inst.profile, systemBars: systemBarsOf(inst.dir) };
			await inst.cmd.send("back", 5_000);
			void this.reopenAfterBack(inst, again);
		} else await inst.cmd.send(`input key ${keys[button]}`, 5_000);
		return current;
	}

	async openUrl(id: string, url: string): Promise<string> {
		const inst = await this.ctl(id);
		if (/\s/.test(url)) throw new Error("URLs with spaces must be encoded.");
		return inst.cmd.text(`am start -a android.intent.action.VIEW -d ${url}`, 10_000);
	}

	/** Start an activity in a running instance, or stop its app (`quit`: lifecycle callbacks, exit 0). */
	async launch(id: string, app: string, stop = false): Promise<string> {
		const inst = await this.ctl(id);
		if (stop) {
			await this.shutdown(id);
			return `Stopped ${inst.pkg ?? inst.name}.`;
		}
		if (!/^[A-Za-z0-9._$/]+$/.test(app)) throw new Error("Give a package or package/Activity name.");
		if (!(await this.ping(inst))) {
			await this.start({ pkg: app.split("/")[0], instance: inst.name });
			return `Started ${app} in apksim instance ${inst.name}.`;
		}
		const out = await inst.cmd.text(app.includes("/") ? `am start -n ${app}` : `am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p ${app}`, 10_000);
		return out || `Launched ${app}.`;
	}

	async logs(id: string, lines = 100): Promise<string> {
		const inst = await this.ctl(id);
		const n = Math.max(10, Math.min(lines, 1000));
		if (await this.ping(inst)) return (await inst.cmd.text(`logcat -t ${n}`, 10_000)) || "(no log entries)";
		return inst.tail.slice(-n).join("\n") || "(not running, no log kept)";
	}

	/** What is on screen, from the app's own view tree (Compose semantics included): one line per labelled or tappable element. */
	async views(id: string, max = 300): Promise<string> {
		const inst = await this.ctl(id);
		return summarizeViews(await inst.cmd.text("dump-views", 15_000), max);
	}

	/** The elements on an instance's screen, named as `viewScreen` names them. */
	async screen(id: string): Promise<ViewScreen> {
		const inst = await this.ctl(id);
		const screen = viewScreen(await inst.cmd.text("dump-views", 15_000));
		if (!screen) throw new Error(`${inst.name} sent no readable view tree.`);
		return screen;
	}

	/** Stop every instance Pine started when the server closes. */
	cleanup(): void {
		const short = framesDir();
		for (const inst of this.live.values()) {
			// The server exits before the instances' exit handlers run: their frame sockets go here.
			if (short) {
				const link = path.join(inst.dir, "frames.sock");
				const bound = socketPath(link);
				try {
					if (bound !== link && path.dirname(bound) === short) fs.rmSync(bound, { force: true });
					fs.rmSync(link, { force: true });
				} catch {
					// gone
				}
			}
			inst.cmd.close();
			inst.frames.close();
			inst.probe.close();
			inst.stream?.close();
			if (inst.proc && inst.proc.exitCode === null && inst.proc.signalCode === null) {
				try {
					inst.proc.kill();
				} catch {
					// gone
				}
			}
			// Followers are throwaway copies: they go with the server that ran them (the primary stays).
			if (inst.name.includes(FOLLOWER_SEP) && inst.dir.startsWith(this.root + path.sep)) {
				try {
					fs.rmSync(inst.dir, { recursive: true, force: true });
				} catch {
					// the tidy pass takes what is left
				}
			}
		}
	}
}

/** A profile pine generated under a root (`profiles/<name>.json`), for its device type; undefined for built-ins. */
function readGenerated(root: string, name: string): Record<string, unknown> | undefined {
	if (!/^[A-Za-z0-9._-]{1,60}$/.test(name)) return undefined;
	try {
		const raw = JSON.parse(fs.readFileSync(path.join(profilesDir(root), `${name}.json`), "utf8"));
		return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : undefined;
	} catch {
		return undefined;
	}
}
