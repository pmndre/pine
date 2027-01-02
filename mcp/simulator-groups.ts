// Device groups and overlays for apksim (the Simulator tab's grid and `sim_run_apk`).
//
// A group is a set of device profiles started together: the first is the primary, the rest its
// followers (simulator-devices.ts). Pine ships a few groups; an overlay adds permutation axes on top
// (`{ night: [false, true], fontScale: [1, 1.3] }`), and every combination is one device. Nothing here
// is saved: a request is ephemeral. Profiles are apksim's own JSON; a device that differs from a
// built-in profile gets a generated profile file in the conversation's devices folder, passed to
// apksim as `--profile <file>` (the owner's ~/.config/droidsim/profiles is read, never written).
import fs from "node:fs";
import path from "node:path";

/** One device of a group before overlays: a built-in or owner profile, with optional overrides. */
export interface GroupEntry {
	/** Shown in the grid and used for its generated profile's name. */
	label: string;
	/** The apksim profile it starts from (built-in, or one of the owner's by name). */
	base: string;
	overrides?: ProfileOverrides;
}

export interface ProfileOverrides {
	width?: number;
	height?: number;
	densityDpi?: number;
	round?: boolean;
	night?: boolean;
	fontScale?: number;
	locale?: string;
	systemBars?: boolean;
}

/** Groups pine ships. Every apksim profile is also a group of one (`phone`, `tablet`, ...). */
export const BUILTIN_GROUPS: Record<string, { about: string; devices: GroupEntry[] }> = {
	mobile: {
		about: "Phone, foldable, and tablet",
		devices: [
			{ label: "phone", base: "phone" },
			{ label: "foldable", base: "foldable" },
			{ label: "tablet", base: "tablet" },
		],
	},
	wear: {
		// Wear OS watches are round: the two common sizes (about 41 mm, as a Pixel Watch 41 mm; about 44-45 mm,
		// between a Pixel Watch 45 mm at 456 px and a Galaxy Watch 44 mm at 480 px).
		about: "Round watches, small and large",
		devices: [
			{ label: "large watch", base: "wear", overrides: { width: 466, height: 466 } },
			{ label: "small watch", base: "wear", overrides: { width: 384, height: 384 } },
		],
	},
	tv: {
		about: "TV at 720p, 1080p, and 4K",
		devices: [
			{ label: "1080p", base: "tv" },
			{ label: "720p", base: "tv", overrides: { width: 1280, height: 720, densityDpi: 213 } },
			{ label: "4K", base: "tv", overrides: { width: 3840, height: 2160, densityDpi: 640 } },
		],
	},
};

/** apksim's built-in profile names (the ones it accepts with --profile NAME). */
export const APKSIM_BUILTINS = ["phone", "phone-small", "foldable", "tablet", "tv", "wear", "auto"] as const;

/** Overlay axes and the values each may take. orientation turns the display (swaps its sides). */
export interface Overlay {
	night?: boolean | boolean[];
	fontScale?: number | number[];
	locale?: string | string[];
	densityDpi?: number | number[];
	systemBars?: boolean | boolean[];
	orientation?: "portrait" | "landscape" | Array<"portrait" | "landscape">;
}

const OVERLAY_KEYS = ["night", "fontScale", "locale", "densityDpi", "systemBars", "orientation"] as const;
type OverlayKey = (typeof OVERLAY_KEYS)[number];
type OverlayValue = boolean | number | string;

const LOCALE_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

/** One overlay value checked against its axis, or undefined when out of range. */
function valueOk(key: OverlayKey, v: unknown): OverlayValue | undefined {
	switch (key) {
		case "night":
		case "systemBars":
			return typeof v === "boolean" ? v : undefined;
		case "fontScale":
			return typeof v === "number" && v >= 0.85 && v <= 2 ? Math.round(v * 100) / 100 : undefined;
		case "densityDpi":
			return typeof v === "number" && Number.isInteger(v) && v >= 120 && v <= 640 ? v : undefined;
		case "locale":
			return typeof v === "string" && LOCALE_RE.test(v) ? v : undefined;
		case "orientation":
			return v === "portrait" || v === "landscape" ? v : undefined;
	}
}

/**
 * An overlay's axes as value lists (a single value is a list of one), with unknown keys and bad
 * values reported rather than thrown: a request still runs with what is valid.
 */
export function overlayAxes(raw: unknown): { axes: Array<[OverlayKey, OverlayValue[]]>; problems: string[] } {
	const axes: Array<[OverlayKey, OverlayValue[]]> = [];
	const problems: string[] = [];
	if (raw === undefined || raw === null) return { axes, problems };
	if (typeof raw !== "object" || Array.isArray(raw)) return { axes, problems: ["overlay must be an object of axes, e.g. { night: [false, true] }"] };
	for (const [k, v] of Object.entries(raw)) {
		if (!(OVERLAY_KEYS as readonly string[]).includes(k)) {
			problems.push(`unknown overlay axis "${k.slice(0, 40)}" (use ${OVERLAY_KEYS.join(", ")})`);
			continue;
		}
		const key = k as OverlayKey;
		const list = (Array.isArray(v) ? v : [v]).slice(0, 8);
		const ok: OverlayValue[] = [];
		for (const x of list) {
			const y = valueOk(key, x);
			if (y === undefined) problems.push(`bad ${key} value ${JSON.stringify(x).slice(0, 40)}`);
			else if (!ok.includes(y)) ok.push(y);
		}
		if (ok.length) axes.push([key, ok]);
	}
	return { axes, problems };
}

/** How an overlay value reads in a device's label. */
function labelPart(key: OverlayKey, v: OverlayValue): string {
	switch (key) {
		case "night":
			return v ? "dark" : "light";
		case "fontScale":
			return `${v}×`;
		case "densityDpi":
			return `${v} dpi`;
		case "systemBars":
			return v ? "bars" : "no bars";
		default:
			return String(v);
	}
}

/** One device to start: its label, the profile it comes from, and what to change. */
export interface DeviceSpec {
	label: string;
	base: string;
	overrides: ProfileOverrides;
	/** The overlay values this device got (for the manifest and for Refresh). */
	overlay: Record<string, OverlayValue>;
	orientation?: "portrait" | "landscape";
}

/**
 * A group (or a list of profile names) times an overlay: every combination is one device, labelled by
 * what differs. The first device is the primary's.
 */
export function expandGroup(entries: GroupEntry[], overlay: unknown): { devices: DeviceSpec[]; problems: string[] } {
	const { axes, problems } = overlayAxes(overlay);
	let combos: Array<Record<string, OverlayValue>> = [{}];
	for (const [key, values] of axes) combos = combos.flatMap((c) => values.map((v) => ({ ...c, [key]: v })));
	const devices: DeviceSpec[] = [];
	for (const e of entries) {
		for (const combo of combos) {
			const overrides: ProfileOverrides = { ...e.overrides };
			let orientation: "portrait" | "landscape" | undefined;
			for (const [k, v] of Object.entries(combo)) {
				if (k === "orientation") orientation = v as "portrait" | "landscape";
				else (overrides as Record<string, unknown>)[k] = v;
			}
			// Every overlaid value is in the label: it is what this device has that the plain profile has not.
			// (Except the everyday values: normal text and no system bars say nothing.)
			const parts = axes.filter(([k]) => !(k === "fontScale" && combo[k] === 1) && !(k === "systemBars" && combo[k] === false)).map(([k]) => labelPart(k, combo[k]));
			devices.push({ label: [e.label, ...parts].join(" · "), base: e.base, overrides, overlay: combo, ...(orientation ? { orientation } : {}) });
		}
	}
	return { devices, problems };
}

/** A group by name (built-in), or a list of profile names taken as a group. */
export function groupEntries(group: string | undefined, profiles: string[] | undefined): { entries: GroupEntry[]; problems: string[] } {
	if (group) {
		const g = BUILTIN_GROUPS[group];
		if (g) return { entries: g.devices, problems: [] };
		return { entries: [{ label: group, base: group }], problems: [] };
	}
	const list = (profiles ?? []).filter((p) => typeof p === "string" && /^[A-Za-z0-9._-]{1,60}$/.test(p)).slice(0, 16);
	return { entries: list.map((p) => ({ label: p, base: p })), problems: [] };
}

/** The folders apksim reads profiles from, as its `profiles` command prints them. */
export function profileDirs(profilesOutput: string): { builtin?: string; owner?: string } {
	const m = /Built-in:\s*(\S+?);\s*yours:\s*(\S+?)\/NAME\.json/.exec(profilesOutput);
	return m ? { builtin: m[1], owner: m[2] } : {};
}

/** Reads a profile's JSON by name from apksim's built-ins, then the owner's folder (read-only). */
export function readProfile(name: string, dirs: { builtin?: string; owner?: string }): Record<string, unknown> | undefined {
	if (!/^[A-Za-z0-9._-]{1,60}$/.test(name)) return undefined;
	for (const dir of [dirs.builtin, dirs.owner]) {
		if (!dir) continue;
		try {
			const raw = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"));
			if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
		} catch {
			// next
		}
	}
	return undefined;
}

/** A file-name-safe profile name from a device's label ("tablet · dark · 1.3×" -> "tablet-dark-1.3x"). */
export const profileSlug = (label: string): string =>
	label
		.toLowerCase()
		.replace(/×/g, "x")
		.replace(/[^a-z0-9.]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60) || "device";

/**
 * What to pass apksim's --profile for a device: the built-in name when nothing changes, else a profile
 * file written into `dir` (the conversation's devices/profiles), its base's JSON with the overrides.
 */
export function profileArg(spec: DeviceSpec, dirs: { builtin?: string; owner?: string }, dir: string): string {
	const changes = Object.keys(spec.overrides).length > 0 || spec.orientation !== undefined;
	if (!changes && (APKSIM_BUILTINS as readonly string[]).includes(spec.base)) return spec.base;
	const base = readProfile(spec.base, dirs);
	if (!base) throw new Error(`No apksim profile "${spec.base}". Use one of: ${APKSIM_BUILTINS.join(", ")}, or a group: ${Object.keys(BUILTIN_GROUPS).join(", ")}.`);
	const name = profileSlug(spec.label);
	const out: Record<string, unknown> = { ...base, ...spec.overrides, name, description: `pine: ${spec.label}` };
	if (spec.orientation) {
		const w = Number(out.width);
		const h = Number(out.height);
		if ((spec.orientation === "landscape") !== w > h) Object.assign(out, { width: h, height: w });
	}
	fs.mkdirSync(dir, { recursive: true });
	const file = path.join(dir, `${name}.json`);
	fs.writeFileSync(file, `${JSON.stringify(out, null, "\t")}\n`);
	return file;
}

/** What a device's profile says about its hardware, for the tab's frame and remote. */
export function deviceTypeOf(base: string, overrides: ProfileOverrides, dirs: { builtin?: string; owner?: string }): { type?: string; round?: boolean } {
	const p = readProfile(base, dirs);
	const type = typeof p?.deviceType === "string" ? p.deviceType : undefined;
	const round = overrides.round ?? (typeof p?.round === "boolean" ? p.round : undefined);
	return { ...(type ? { type } : {}), ...(round !== undefined ? { round } : {}) };
}
