// A conversation's apksim devices, stored like Design workspaces (src/design-store.ts): one folder per
// conversation (`conversations/<session>/devices`, apksim's DROIDSIM_ROOT) holding the instances
// (`run/<name>`), one manifest per app (`sets/<app>.json`) that says which instance is the primary and
// which are its followers, and the profiles pine generated (`profiles/<name>.json`).
//
// The primary holds the app's real state and is kept. A follower is a copy-on-write clone of the
// primary's data started as another device; it is thrown away when it stops. The manifest is
// reconciled with the folders on every read, as Design reconciles frames with files: an instance
// folder the manifest does not know is adopted as a follower, an entry whose folder is gone is
// dropped, and whether a device runs is read from its control socket, never stored.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Who started a device, for "stop what the agent started" and the tile's tooltip. */
export type DeviceBy = "owner" | "agent";

export interface DeviceEntry {
	/** The apksim instance (folder under `run/`); the device id is `apksim:<instance>`. */
	instance: string;
	/** The profile it was started with: a built-in name, or a generated profile's name. */
	profile: string;
	/** The apksim profile it was made from (before overrides), to tell "the same device" from another. */
	base?: string;
	/** What was overlaid on the profile (night, fontScale, ...), for the label and for Refresh. */
	overlay?: Record<string, string | number | boolean>;
	/** What the grid shows: what differs from the primary ("tablet · dark"). */
	label: string;
	/** The APK's hash when it was started: "primary changed since" and upgrades compare it. */
	build?: string;
	by?: DeviceBy;
}

export interface FollowerEntry extends DeviceEntry {
	/** The instance it was cloned from (the primary, or another follower). */
	from: string;
	clonedAt: number;
}

export interface DeviceSet {
	/** The app's slug: the manifest's file name and the primary's instance name. */
	app: string;
	package?: string;
	apk?: string;
	createdAt: number;
	updatedAt: number;
	primary: DeviceEntry & { savedAt: number };
	followers: FollowerEntry[];
	/** The group and overlay the set was last started with, to add or refresh followers the same way. */
	group?: { name?: string; overlay?: Record<string, unknown> };
}

const NAME_RE = /^[A-Za-z0-9._-]{1,80}$/;
const MAX_FOLLOWERS = 64;
/** Between an app's slug and a follower's label in its instance name: `m3-debug--tablet-dark`. */
export const FOLLOWER_SEP = "--";

export const runDir = (root: string) => path.join(root, "run");
export const setsDir = (root: string) => path.join(root, "sets");
export const profilesDir = (root: string) => path.join(root, "profiles");

/** A file-system-safe slug for an app (from its APK file name or package), also its primary's instance name. */
export function appSlug(apkOrPkg: string): string {
	const base = path.basename(apkOrPkg).replace(/\.apk$/i, "");
	return (
		base
			.replace(/[^A-Za-z0-9._-]+/g, "-")
			.replace(new RegExp(`${FOLLOWER_SEP}+`, "g"), "-")
			.replace(/^[-.]+|[-.]+$/g, "")
			.slice(0, 48) || "app"
	);
}

/** A follower's instance name: the app's slug, the separator, and its label as a slug, unique in `taken`. */
export function followerName(app: string, label: string, taken: Set<string>): string {
	const tail =
		label
			.toLowerCase()
			.replace(/[^a-z0-9.]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 28) || "copy";
	const base = `${app}${FOLLOWER_SEP}${tail}`;
	if (!taken.has(base)) return base;
	for (let i = 2; i < 1000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
	return `${base}-${Date.now()}`;
}

const str = (v: unknown, max = 200): string | undefined => (typeof v === "string" && v.length <= max ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

function overlayOf(v: unknown): Record<string, string | number | boolean> | undefined {
	if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
	const out: Record<string, string | number | boolean> = {};
	for (const [k, x] of Object.entries(v).slice(0, 16)) {
		if (!/^[A-Za-z]{1,32}$/.test(k)) continue;
		if (typeof x === "boolean" || (typeof x === "number" && Number.isFinite(x)) || (typeof x === "string" && x.length <= 40)) out[k] = x;
	}
	return Object.keys(out).length ? out : undefined;
}

function entryOf(raw: unknown): DeviceEntry | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const r = raw as Record<string, unknown>;
	const instance = str(r.instance, 80);
	const profile = str(r.profile, 80);
	if (!instance || !NAME_RE.test(instance) || !profile) return undefined;
	const overlay = overlayOf(r.overlay);
	const build = str(r.build, 80);
	const base = str(r.base, 60);
	return {
		instance,
		profile,
		label: str(r.label, 80) ?? profile,
		...(overlay ? { overlay } : {}),
		...(build ? { build } : {}),
		...(base ? { base } : {}),
		...(r.by === "owner" || r.by === "agent" ? { by: r.by } : {}),
	};
}

/** A manifest as stored, with unknown keys and out-of-range values dropped; undefined when unusable. */
export function parseSet(raw: unknown, app: string): DeviceSet | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const r = raw as Record<string, unknown>;
	const primary = entryOf(r.primary);
	if (!primary) return undefined;
	const followers: FollowerEntry[] = [];
	for (const f of Array.isArray(r.followers) ? r.followers.slice(0, MAX_FOLLOWERS) : []) {
		const e = entryOf(f);
		const from = str((f as Record<string, unknown>)?.from, 80);
		if (e && from && NAME_RE.test(from) && e.instance !== primary.instance) followers.push({ ...e, from, clonedAt: num((f as Record<string, unknown>).clonedAt) ?? 0 });
	}
	const g = r.group && typeof r.group === "object" ? (r.group as Record<string, unknown>) : undefined;
	const groupName = str(g?.name, 60);
	const groupOverlay = g?.overlay && typeof g.overlay === "object" ? (g.overlay as Record<string, unknown>) : undefined;
	const now = Date.now();
	return {
		app,
		...(str(r.package, 200) ? { package: str(r.package, 200) } : {}),
		...(str(r.apk, 1024) ? { apk: str(r.apk, 1024) } : {}),
		createdAt: num(r.createdAt) ?? now,
		updatedAt: num(r.updatedAt) ?? now,
		primary: { ...primary, savedAt: num((r.primary as Record<string, unknown>).savedAt) ?? 0 },
		followers,
		...(groupName || groupOverlay ? { group: { ...(groupName ? { name: groupName } : {}), ...(groupOverlay ? { overlay: groupOverlay } : {}) } } : {}),
	};
}

const isDir = (p: string): boolean => {
	try {
		return fs.lstatSync(p).isDirectory();
	} catch {
		return false;
	}
};

/**
 * An app's manifest reconciled with the instance folders: followers whose folder is gone are dropped,
 * a folder named like one of the app's followers that the manifest lacks is adopted. Undefined when
 * the app has no primary folder.
 */
export function readSet(root: string, app: string): DeviceSet | undefined {
	if (!NAME_RE.test(app)) return undefined;
	const file = path.join(setsDir(root), `${app}.json`);
	let raw: unknown;
	try {
		if (fs.lstatSync(file).isFile() && fs.statSync(file).size <= 256 * 1024) raw = JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {
		// no manifest (yet), or unreadable: rebuilt from the folders below
	}
	const runs = runDir(root);
	if (!isDir(path.join(runs, app))) return undefined;
	const now = Date.now();
	const set = parseSet(raw, app) ?? { app, createdAt: now, updatedAt: now, primary: { instance: app, profile: "phone", label: "phone", savedAt: 0 }, followers: [] };
	set.primary.instance = app;
	set.followers = set.followers.filter((f) => isDir(path.join(runs, f.instance)));
	const known = new Set(set.followers.map((f) => f.instance));
	let names: string[] = [];
	try {
		names = fs.readdirSync(runs);
	} catch {
		// none
	}
	for (const name of names) {
		if (!name.startsWith(`${app}${FOLLOWER_SEP}`) || known.has(name) || !NAME_RE.test(name) || !isDir(path.join(runs, name))) continue;
		if (set.followers.length >= MAX_FOLLOWERS) break;
		const label = name.slice(app.length + FOLLOWER_SEP.length);
		set.followers.push({ instance: name, profile: label, label, from: app, clonedAt: 0 });
	}
	return set;
}

/** Every app with a primary in this conversation's devices folder. */
export function listSets(root: string): DeviceSet[] {
	let names: string[] = [];
	try {
		names = fs.readdirSync(runDir(root));
	} catch {
		return [];
	}
	return names
		.filter((n) => !n.includes(FOLLOWER_SEP) && NAME_RE.test(n))
		.map((n) => readSet(root, n))
		.filter((s): s is DeviceSet => Boolean(s));
}

/** Saves a manifest atomically (a half-written file would lose track of the primary). */
export function writeSet(root: string, set: DeviceSet): void {
	const dir = setsDir(root);
	fs.mkdirSync(dir, { recursive: true });
	const file = path.join(dir, `${set.app}.json`);
	const tmp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, `${JSON.stringify({ ...set, updatedAt: Date.now() }, null, "\t")}\n`);
	fs.renameSync(tmp, file);
}

/** Forgets an app: its manifest (the caller removes the instance folders). */
export function removeSet(root: string, app: string): void {
	if (NAME_RE.test(app)) fs.rmSync(path.join(setsDir(root), `${app}.json`), { force: true });
}

/** The APK's content hash, to tell a new build from the one a device runs. */
export function buildOf(apk: string): Promise<string | undefined> {
	return new Promise((resolve) => {
		const hash = crypto.createHash("sha256");
		const stream = fs.createReadStream(apk);
		stream.on("data", (d) => hash.update(d));
		stream.on("end", () => resolve(`sha256:${hash.digest("hex").slice(0, 16)}`));
		stream.on("error", () => resolve(undefined));
	});
}

/** What an instance folder must not carry into a copy: its live sockets, lock, launch config, crash report. */
const NOT_COPIED = ["control.sock", "frames.sock", ".lock", "launcher.conf", "last_crash.txt", ".pine-started"];

/**
 * Copies an instance's folder to a new instance: an APFS clone on macOS (`cp -c`: no extra disk until
 * either side writes) and a reflink where the file system has them on Linux. The source should be
 * stopped or idle: a database caught mid-write would be copied half-written.
 */
export async function cloneInstance(root: string, from: string, to: string): Promise<void> {
	if (!NAME_RE.test(from) || !NAME_RE.test(to)) throw new Error("Bad instance name.");
	const src = path.join(runDir(root), from);
	const dst = path.join(runDir(root), to);
	if (!isDir(src)) throw new Error(`No device "${from}" to copy.`);
	if (fs.existsSync(dst)) throw new Error(`A device "${to}" already exists.`);
	const args = process.platform === "darwin" ? ["-c", "-R", src, dst] : ["-a", "--reflink=auto", src, dst];
	await new Promise<void>((resolve, reject) =>
		execFile("cp", args, { timeout: 120_000 }, (err, _out, stderr) => (err ? reject(new Error(`Copying ${from} failed: ${String(stderr || err.message).trim()}`)) : resolve())),
	);
	for (const f of NOT_COPIED) fs.rmSync(path.join(dst, f), { force: true });
}

/** Removes an instance's folder (a follower that stopped). Only names under this root, never a path. */
export function removeInstance(root: string, name: string): void {
	if (!NAME_RE.test(name)) return;
	fs.rmSync(path.join(runDir(root), name), { recursive: true, force: true });
}
