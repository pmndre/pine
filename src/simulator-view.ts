// Live simulator/emulator view for a conversation (mcp/simulator.ts), shown inside the Code pane
// of the owner's Pine UI. Mirrors src/browser-view.ts and src/computer-view.ts: mcp/simulator.ts
// listens on a loopback door with a random 64-hex bearer token written to
// <dataDir>/simulator-views/<perm>.json (mode 0600, outside agent sandboxes). Only the daemon
// talks to that door on behalf of the authenticated control API. No agent has a tool for it.
import fs from "node:fs";
import path from "node:path";

export type SimulatorPlatform = "ios" | "android";
export type SimulatorKind = "simulator" | "emulator" | "device";
export type SimulatorOrientation = "portrait" | "landscape-left" | "landscape-right" | "portrait-upside-down";
export type SimulatorChromeButtonAction = "lock" | "volume_up" | "volume_down" | "home" | "siri";

export interface SimulatorChromeButton {
	id: string;
	label: string;
	action: SimulatorChromeButtonAction;
	/** Normalized 0..1 bounds relative to the rendered chrome PNG (top-left origin). */
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface SimulatorChrome {
	/** Cache key identifying the rendered chrome PNG for the active device. */
	id: string;
	/** Rendered chrome PNG width & height in pixels. */
	width: number;
	height: number;
	/** Normalized 0..1 screen cutout rect and concentric corner radii relative to screen size. */
	screen: {
		x: number;
		y: number;
		width: number;
		height: number;
		radiusX: number;
		radiusY: number;
	};
	/** Clickable physical hardware buttons positioned on the chrome bezel. */
	buttons: SimulatorChromeButton[];
}

export interface SimulatorDevice {
	id: string;
	name: string;
	platform: SimulatorPlatform;
	kind: SimulatorKind;
	state: "booted" | "shutdown" | "booting";
	runtime?: string;
	model?: string;
	wifi?: boolean;
	/** apksim: runs with fake status and navigation bars (`--system-bars`). */
	systemBars?: boolean;
	/** apksim, running: its display size now, in pixels (it can be resized live). */
	screen?: { width: number; height: number };
	/** apksim, running: its profile's own display size at the current rotation (what "reset size" goes back to). */
	natural?: { width: number; height: number };
	/** apksim: the primary holds the app's state (kept); a follower is a throwaway clone of it. */
	role?: "primary" | "follower";
	/** apksim: the app's device set (its slug), which groups a primary with its followers. */
	set?: string;
	/** apksim: what the grid shows, what differs from the primary ("tablet · dark"). */
	label?: string;
	/** apksim follower: when it was cloned from the primary (ms). */
	clonedAt?: number;
	/** apksim follower: the primary's state or build changed since it was cloned (Refresh brings it up to date). */
	stale?: boolean;
	/** apksim: the profile's device type ("tv", "wear", ...) and whether its screen is round, for the frame and remote. */
	deviceType?: string;
	round?: boolean;
}

export interface SimulatorState {
	/** True when a device is attached/active in this conversation. */
	open: boolean;
	platform?: SimulatorPlatform;
	device?: SimulatorDevice;
	devices: SimulatorDevice[];
	width?: number;
	height?: number;
	orientation?: SimulatorOrientation;
	hasFrame: boolean;
	/** Native device bezel metadata (macOS Apple `.devicechrome`) when available for the active device. */
	chrome?: SimulatorChrome;
	/** Monotonic frame revision so clients skip redundant work when unchanged. */
	seq: number;
	busy?: string;
	error?: string;
	missing?: { ios?: string; android?: string; apksim?: string };
	/** False when the agent has no enabled built-in simulator server configured. */
	available?: boolean;
	/** Running apksim instances (device ids) the Simulator tab previews side by side. */
	grid?: string[];
	/** Device profiles an apksim instance can be added with (the tab's "+"), when apksim runs. */
	apksimProfiles?: string[];
	/** Whether new apksim instances get system bars (the tab's global toggle). */
	apksimSystemBars?: boolean;
	/** Largest display side a resize may ask for (4096: larger sides crash apksim's GPU renderer). */
	apksimMaxSide?: number;
	/** Device groups the tab's "+" offers (built in: mobile, wear, tv), with their devices' labels. */
	apksimGroups?: Array<{ name: string; about: string; devices: string[] }>;
	/** Devices an agent drove in the last few seconds: the tab draws the steering glow on them. */
	steering?: string[];
	/** apksim devices stopped only to start again (a new build, system bars): their tiles blur the last frame. */
	restarting?: string[];
	/** Why the simulator is unavailable ("not-configured" in pine.json or "sandbox-mode" in safe/manual mode). */
	unavailableReason?: "not-configured" | "sandbox-mode";
}

/** A device id the UI may ask a single frame of (grid tiles): apksim instances only. */
export const SIM_DEVICE_ID = /^apksim:[A-Za-z0-9._-]{1,80}$/;

const CLOSED: SimulatorState = { open: false, devices: [], hasFrame: false, seq: 0 };

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim().slice(0, max) : "");
const PLATFORMS = new Set<SimulatorPlatform>(["ios", "android"]);
const KINDS = new Set<SimulatorKind>(["simulator", "emulator", "device"]);
const STATES = new Set<SimulatorDevice["state"]>(["booted", "shutdown", "booting"]);
const ORIENTATIONS = new Set<SimulatorOrientation>(["portrait", "landscape-left", "landscape-right", "portrait-upside-down"]);
const CHROME_ACTIONS = new Set<SimulatorChromeButtonAction>(["lock", "volume_up", "volume_down", "home", "siri"]);

const unit = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined);

function chromeOf(raw: any): SimulatorChrome | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const id = line(raw.id, 200);
	const width = Number.isInteger(raw.width) && raw.width > 0 && raw.width <= 8000 ? raw.width : undefined;
	const height = Number.isInteger(raw.height) && raw.height > 0 && raw.height <= 8000 ? raw.height : undefined;
	const sc = raw.screen;
	if (!id || !width || !height || !sc || typeof sc !== "object") return undefined;
	const sx = unit(sc.x);
	const sy = unit(sc.y);
	const sw = unit(sc.width);
	const sh = unit(sc.height);
	const rx = unit(sc.radiusX);
	const ry = unit(sc.radiusY);
	if (sx === undefined || sy === undefined || sw === undefined || sh === undefined || sw <= 0 || sh <= 0 || rx === undefined || ry === undefined) return undefined;
	const buttons: SimulatorChromeButton[] = [];
	if (Array.isArray(raw.buttons)) {
		for (const b of raw.buttons.slice(0, 16)) {
			if (!b || typeof b !== "object") continue;
			const bid = line(b.id, 60);
			const label = line(b.label, 80);
			const bx = unit(b.x);
			const by = unit(b.y);
			const bw = unit(b.width);
			const bh = unit(b.height);
			if (!bid || !label || !CHROME_ACTIONS.has(b.action) || bx === undefined || by === undefined || bw === undefined || bh === undefined || bw <= 0 || bh <= 0) continue;
			buttons.push({ id: bid, label, action: b.action, x: bx, y: by, width: bw, height: bh });
		}
	}
	return { id, width, height, screen: { x: sx, y: sy, width: sw, height: sh, radiusX: Math.min(rx, 0.5), radiusY: Math.min(ry, 0.5) }, buttons };
}

function sizeOf(raw: any): { width: number; height: number } | undefined {
	const side = (v: unknown) => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 8192;
	return raw && typeof raw === "object" && side(raw.width) && side(raw.height) ? { width: raw.width, height: raw.height } : undefined;
}

function deviceOf(raw: any): SimulatorDevice | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const id = line(raw.id, 160);
	const name = line(raw.name, 160);
	if (!id || !name || !PLATFORMS.has(raw.platform) || !KINDS.has(raw.kind) || !STATES.has(raw.state)) return undefined;
	const runtime = line(raw.runtime, 120) || undefined;
	const model = line(raw.model, 120) || undefined;
	const screen = sizeOf(raw.screen);
	const natural = sizeOf(raw.natural);
	const set = line(raw.set, 80) || undefined;
	const label = line(raw.label, 80) || undefined;
	const deviceType = /^[a-z]{1,20}$/.test(String(raw.deviceType ?? "")) ? (raw.deviceType as string) : undefined;
	return {
		id,
		name,
		platform: raw.platform,
		kind: raw.kind,
		state: raw.state,
		...(runtime ? { runtime } : {}),
		...(model ? { model } : {}),
		...(raw.wifi === true ? { wifi: true } : {}),
		...(raw.systemBars === true ? { systemBars: true } : {}),
		...(screen ? { screen } : {}),
		...(natural ? { natural } : {}),
		...(raw.role === "primary" || raw.role === "follower" ? { role: raw.role } : {}),
		...(set ? { set } : {}),
		...(label ? { label } : {}),
		...(Number.isFinite(raw.clonedAt) && raw.clonedAt > 0 ? { clonedAt: raw.clonedAt } : {}),
		...(raw.stale === true ? { stale: true } : {}),
		...(deviceType ? { deviceType } : {}),
		...(typeof raw.round === "boolean" ? { round: raw.round } : {}),
	};
}

function stateOf(raw: any): SimulatorState {
	if (!raw || typeof raw !== "object") return CLOSED;
	const devices = Array.isArray(raw.devices) ? raw.devices.slice(0, 100).map(deviceOf).filter((d: SimulatorDevice | undefined): d is SimulatorDevice => Boolean(d)) : [];
	const device = deviceOf(raw.device);
	const platform = PLATFORMS.has(raw.platform) ? (raw.platform as SimulatorPlatform) : device?.platform;
	const width = Number.isInteger(raw.width) && raw.width > 0 && raw.width <= 8000 ? raw.width : undefined;
	const height = Number.isInteger(raw.height) && raw.height > 0 && raw.height <= 8000 ? raw.height : undefined;
	const orientation = ORIENTATIONS.has(raw.orientation) ? (raw.orientation as SimulatorOrientation) : undefined;
	const seq = Number.isInteger(raw.seq) && raw.seq >= 0 ? raw.seq : 0;
	const busy = line(raw.busy, 120) || undefined;
	const error = line(raw.error, 400) || undefined;
	const missingIos = line(raw.missing?.ios, 300) || undefined;
	const missingAndroid = line(raw.missing?.android, 300) || undefined;
	const missingApksim = line(raw.missing?.apksim, 300) || undefined;
	const missing =
		missingIos || missingAndroid || missingApksim
			? { ...(missingIos ? { ios: missingIos } : {}), ...(missingAndroid ? { android: missingAndroid } : {}), ...(missingApksim ? { apksim: missingApksim } : {}) }
			: undefined;
	const chrome = chromeOf(raw.chrome);
	const grid = Array.isArray(raw.grid)
		? raw.grid.slice(0, 128).filter((g: unknown): g is string => typeof g === "string" && /^apksim:[A-Za-z0-9._-]{1,80}$/.test(g))
		: [];
	const steering = Array.isArray(raw.steering) ? raw.steering.slice(0, 64).map((v: unknown) => line(v, 160)).filter(Boolean) : [];
	const restarting = Array.isArray(raw.restarting) ? raw.restarting.slice(0, 128).filter((g: unknown): g is string => typeof g === "string" && /^apksim:[A-Za-z0-9._-]{1,80}$/.test(g)) : [];
	const groups = Array.isArray(raw.apksimGroups)
		? raw.apksimGroups
				.slice(0, 16)
				.map((g: any) => ({ name: line(g?.name, 40), about: line(g?.about, 120), devices: Array.isArray(g?.devices) ? g.devices.slice(0, 16).map((d: unknown) => line(d, 60)).filter(Boolean) : [] }))
				.filter((g: { name: string }) => /^[a-z][a-z0-9-]{0,39}$/.test(g.name))
		: [];
	const apksimProfiles = Array.isArray(raw.apksimProfiles)
		? raw.apksimProfiles.slice(0, 16).filter((p: unknown): p is string => typeof p === "string" && /^[a-z][a-z-]{0,20}$/.test(p))
		: [];
	return {
		open: raw.open === true,
		...(platform ? { platform } : {}),
		...(device ? { device } : {}),
		devices,
		...(width && height ? { width, height } : {}),
		...(orientation ? { orientation } : {}),
		hasFrame: raw.hasFrame === true,
		...(chrome ? { chrome } : {}),
		seq,
		...(busy ? { busy } : {}),
		...(error ? { error } : {}),
		...(missing ? { missing } : {}),
		...(grid.length ? { grid } : {}),
		...(apksimProfiles.length ? { apksimProfiles } : {}),
		...(raw.apksimSystemBars === true ? { apksimSystemBars: true } : {}),
		...(Number.isInteger(raw.apksimMaxSide) && raw.apksimMaxSide >= 160 && raw.apksimMaxSide <= 8192 ? { apksimMaxSide: raw.apksimMaxSide } : {}),
		...(groups.length ? { apksimGroups: groups } : {}),
		...(steering.length ? { steering } : {}),
		...(restarting.length ? { restarting } : {}),
	};
}

export class SimulatorViews {
	private readonly dir: string;

	constructor(dir: string) {
		this.dir = dir;
	}

	/** Where a conversation's simulator server writes its loopback door details. */
	file(perm: string): string {
		return path.join(this.dir, `${encodeURIComponent(perm)}.json`);
	}

	/** Remove stale door files left over from a previous daemon run. */
	clear(): void {
		fs.rmSync(this.dir, { recursive: true, force: true });
	}

	private door(perm: string): { base: string; token: string } | undefined {
		try {
			const said = JSON.parse(fs.readFileSync(this.file(perm), "utf8"));
			if (!Number.isInteger(said.port) || said.port < 1 || said.port > 65535 || typeof said.token !== "string" || !/^[0-9a-f]{64}$/.test(said.token)) return undefined;
			return { base: `http://127.0.0.1:${said.port}`, token: said.token };
		} catch {
			return undefined;
		}
	}

	private async ask(perm: string, method: "GET" | "POST", at: string, body?: unknown, ms = 30_000): Promise<Response | undefined> {
		const door = this.door(perm);
		if (!door) return undefined;
		try {
			const res = await fetch(door.base + at, {
				method,
				headers: { authorization: `Bearer ${door.token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
				body: body !== undefined ? JSON.stringify(body) : undefined,
				redirect: "error",
				signal: AbortSignal.timeout(ms),
			});
			if (res.ok) return res;
			await res.body?.cancel();
		} catch {
			return undefined;
		}
	}

	has(perm: string): boolean {
		return this.door(perm) !== undefined;
	}

	async state(perm: string): Promise<SimulatorState> {
		const res = await this.ask(perm, "GET", "/state", undefined, 10_000);
		if (!res) return CLOSED;
		return stateOf(await res.json().catch(() => undefined));
	}

	/** On-demand device discovery (only runs when the owner refreshes or opens the Simulator tab). */
	async devices(perm: string): Promise<SimulatorState> {
		const res = await this.ask(perm, "GET", "/devices", undefined, 20_000);
		if (!res) return CLOSED;
		return stateOf(await res.json().catch(() => undefined));
	}

	/** Latest JPEG or PNG frame of the active simulator/device, or undefined when none is ready. */
	async frame(perm: string, device?: string, wait = false, edge?: number): Promise<{ bytes: Buffer; mime: "image/jpeg" | "image/png" } | undefined> {
		if (device !== undefined && !SIM_DEVICE_ID.test(device)) return undefined;
		// The size the client shows the frame at (longest side, device pixels): smaller frames cost less to make.
		const shownAt = Number.isInteger(edge) && edge! >= 120 && edge! <= 4096 ? edge : undefined;
		const q = [device ? `device=${encodeURIComponent(device)}` : "", wait ? "wait=1" : "", shownAt ? `edge=${shownAt}` : ""].filter(Boolean).join("&");
		const res = await this.ask(perm, "GET", q ? `/frame?${q}` : "/frame", undefined, 15_000);
		if (!res?.body) return undefined;
		const ct = res.headers.get("content-type");
		if (res.status !== 200 || (ct !== "image/jpeg" && ct !== "image/png")) {
			await res.body.cancel().catch(() => {});
			return undefined;
		}
		const chunks: Uint8Array[] = [];
		let size = 0;
		try {
			for await (const chunk of res.body) {
				size += chunk.length;
				if (size >= 20_000_000) return undefined;
				chunks.push(chunk);
			}
		} catch {
			return undefined;
		}
		const bytes = Buffer.concat(chunks, size);
		const validJpeg = ct === "image/jpeg" && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
		const validPng = ct === "image/png" && bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
		return validJpeg || validPng ? { bytes, mime: ct } : undefined;
	}

	/** Native device bezel PNG (e.g. Apple `.devicechrome` composited on macOS), or undefined when none is available. */
	async chrome(perm: string): Promise<{ bytes: Buffer; mime: "image/png" } | undefined> {
		const res = await this.ask(perm, "GET", "/chrome", undefined, 15_000);
		if (!res?.body) return undefined;
		if (res.status !== 200 || res.headers.get("content-type") !== "image/png") {
			await res.body.cancel().catch(() => {});
			return undefined;
		}
		const chunks: Uint8Array[] = [];
		let size = 0;
		try {
			for await (const chunk of res.body) {
				size += chunk.length;
				if (size >= 10_000_000) return undefined;
				chunks.push(chunk);
			}
		} catch {
			return undefined;
		}
		const bytes = Buffer.concat(chunks, size);
		return bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
			? { bytes, mime: "image/png" }
			: undefined;
	}

	/** Owner-driven interactive action (tap, swipe, key, text, button, boot, select, shutdown, open_url). */
	async input(perm: string, op: Record<string, unknown>): Promise<SimulatorState> {
		const res = await this.ask(perm, "POST", "/input", op, 100_000);
		if (!res) return CLOSED;
		return stateOf(await res.json().catch(() => undefined));
	}
}
