// Per-agent Design workspaces under `agents/<id>/designs/<slug>/`.
// Each workspace is a folder holding HTML artboards, reference images, shared assets, and a
// `workspace.json` manifest recording frame positions and sizes on the infinite canvas.
// Scope sandboxed frame writes and deletes to one workspace. Only whole-workspace cleanup
// uses the designs folder as its boundary.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { removeAll, sizeOf } from "./cleanup.ts";
import { SHARED_FILES, WORKSPACE_FILES } from "./config.ts";
import {
	blankDesignHtml,
	cleanDesignFile,
	cleanWorkspaceSlug,
	DESIGN_PRESETS,
	type DesignA2UIBundle,
	type DesignFrameLayout,
	type DesignPreset,
	type DesignScope,
	type DesignWorkspaceInfo,
	type DesignWorkspaceManifest,
	designFrameKind,
	extractArtboardMeta,
	isDesignA2UIFile,
	isDesignHtmlFile,
	isDesignImageFile,
	nextFramePosition,
	sanitizeFrameLayout,
	sanitizeWorkspaceManifest,
	slugifyWorkspaceName,
} from "./design.ts";
import {
	blankA2UIFrame,
	cleanCatalogSlug,
	DESIGN_A2UI_RE,
	extractA2UIMeta,
	parseA2UIJsonl,
	parseCatalogManifest,
	reduceA2UIMessages,
	scopeCatalogCss,
	serializeA2UIMessages,
	type A2UICatalogInfo,
	type A2UICatalogManifest,
	type A2UIMessage,
	type A2UISurfaceState,
} from "./design-a2ui.ts";
import { buildA2UIExportHtml, type DesignExportFormat, type DesignExportResult, exportFileName, renderDesignExport } from "./design-export.ts";
import { helperArgv, INSTRUCTION_FILES, isInside, realish } from "./security.ts";
import { expandHome } from "./util.ts";
import { bundleDesignFile, type DesignBundle, exportStandaloneHtml, inFolder, MAX_EDIT, putInto } from "./workspace-view.ts";

const MANIFEST_FILE = "workspace.json";
export const AGENT_CATALOGS_DIR = "_catalogs";
export const WORKSPACE_CATALOGS_DIR = "catalogs";
const MAX_IMPORT_FILE_BYTES = 25 * 1024 * 1024;
const MAX_IMPORT_FOLDER_FILES = 500;
const MAX_IMPORT_FOLDER_BYTES = 100 * 1024 * 1024;
const MAX_CATALOG_BYTES = 50 * 1024 * 1024;
const MAX_CATALOG_FILES = 100;
const MAX_CATALOG_MANIFEST_BYTES = 2 * 1024 * 1024;
const SKIP_FOLDER_ENTRIES = new Set([".git", "node_modules", ".DS_Store", "Thumbs.db", ".pine"]);
/** Names that are read as instructions if copied between agents (Rule 15). */
const INSTRUCTION_NAMES = new Set([...INSTRUCTION_FILES, ...WORKSPACE_FILES, ...SHARED_FILES, "SKILL.md"].map((n) => n.toLowerCase()));

const ASSET_MIME: Record<string, string> = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif": "image/gif",
	".svg": "image/svg+xml",
	".avif": "image/avif",
	".bmp": "image/bmp",
	".ico": "image/x-icon",
	".pdf": "application/pdf",
};

/** Check size and read on the same descriptor. Only metadata reads may return a prefix. */
function readBoundedFile(filePath: string, maxBytes: number, mode: "full" | "prefix" = "full"): Buffer {
	const fd = fs.openSync(filePath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
	try {
		const st = fs.fstatSync(fd);
		if (!st.isFile()) throw new Error("not a regular file");
		if (mode === "full" && st.size > maxBytes) throw new Error(`file exceeds maximum size (${maxBytes} bytes)`);
		const buf = Buffer.allocUnsafe(Math.min(st.size, maxBytes));
		let got = 0;
		while (got < buf.length) {
			const n = fs.readSync(fd, buf, got, buf.length - got, got);
			if (n === 0) break;
			got += n;
		}
		if (mode === "full" && got !== st.size) throw new Error(`file changed while reading ${path.basename(filePath)}`);
		return buf.subarray(0, got);
	} finally {
		fs.closeSync(fd);
	}
}

/** Keep the entry itself, not its link target. Both its name and its resolved parent must be in this workspace. */
export function designEntryPath(dir: string, target: string, realParent: string): string {
	if (!isInside(dir, target) || !isInside(dir, realParent)) throw new Error("file lies outside the design workspace");
	const entry = path.join(realParent, path.basename(target));
	if (entry === dir || !isInside(dir, entry)) throw new Error("invalid design file path");
	return entry;
}

function resolveFrameEntry(dir: string, file: string): string {
	const target = path.join(dir, file);
	return designEntryPath(dir, target, realish(path.dirname(target)));
}

/** Never use recursive deletion for a frame, even if a folder takes its place during a rename. */
async function removeFrameEntry(dir: string, entry: string): Promise<void> {
	if (!helperArgv([dir])) return fs.rmSync(entry, { force: true });
	const done = await inFolder(dir, 'rm -f -- "$1"', [entry]);
	if (done.code !== 0) throw new Error(done.err.trim().split("\n")[0] || `could not remove ${path.basename(entry)}`);
}

/** The sandbox gets just this workspace, never its siblings. */
async function safeWriteFile(dir: string, file: string, bytes: Buffer): Promise<void> {
	const safeTarget = resolveFrameEntry(dir, file);
	// The helper's mv would move the temporary file *into* a directory instead of replacing it.
	if (fs.statSync(safeTarget, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`"${file}" is a folder`);
	if (helperArgv([dir])) {
		const done = await putInto(dir, safeTarget, bytes);
		if (done.code !== 0) throw new Error(done.err.trim().split("\n")[0] || `could not write ${path.basename(safeTarget)}`);
		return;
	}
	// No OS sandbox (e.g. Windows): check each parent and write atomically with O_EXCL ("wx").
	const parent = path.dirname(safeTarget);
	if (!fs.existsSync(parent)) {
		const relParts = path.relative(dir, parent).split(path.sep).filter(Boolean);
		let cur = dir;
		for (const part of relParts) {
			cur = path.join(cur, part);
			if (fs.existsSync(cur)) {
				const r = realish(cur);
				if (!isInside(dir, r)) throw new Error("symlink leads outside the design workspace");
			} else {
				fs.mkdirSync(cur, { mode: 0o755 });
			}
		}
	}
	const tmp = `${safeTarget}.pine-${crypto.randomBytes(9).toString("hex")}`;
	const fd = fs.openSync(tmp, "wx", 0o644);
	try {
		try {
			fs.writeFileSync(fd, bytes);
		} finally {
			fs.closeSync(fd);
		}
		fs.renameSync(tmp, safeTarget);
	} catch (e) {
		fs.rmSync(tmp, { force: true });
		throw e;
	}
}

/** Resolves a workspace directory strictly inside `designsRoot`, verifying it exists and is a real directory. */
export function resolveWorkspaceDir(designsRoot: string, slug: string): string | undefined {
	const clean = cleanWorkspaceSlug(slug);
	if (!clean || clean === AGENT_CATALOGS_DIR || !fs.existsSync(designsRoot)) return undefined;
	const base = realish(designsRoot);
	const candidate = path.join(base, clean);
	try {
		const lstat = fs.lstatSync(candidate);
		if (!lstat.isDirectory()) return undefined;
	} catch {
		return undefined;
	}
	const real = realish(candidate);
	return isInside(base, real) && real !== base ? real : undefined;
}

/** Reads intrinsic pixel dimensions from PNG, GIF, JPEG, WebP, or SVG bytes without external deps. */
export function readImageDimensions(bytes: Buffer, ext: string): { width: number; height: number } | undefined {
	const lower = ext.toLowerCase();
	if (lower === ".png" && bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
		const width = bytes.readUInt32BE(16);
		const height = bytes.readUInt32BE(20);
		if (width > 0 && height > 0) return { width, height };
	}
	if (lower === ".gif" && bytes.length >= 10 && bytes.subarray(0, 3).toString("ascii") === "GIF") {
		const width = bytes.readUInt16LE(6);
		const height = bytes.readUInt16LE(8);
		if (width > 0 && height > 0) return { width, height };
	}
	if ((lower === ".jpg" || lower === ".jpeg") && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
		let off = 2;
		while (off + 9 < bytes.length) {
			if (bytes[off] !== 0xff) {
				off++;
				continue;
			}
			const marker = bytes[off + 1];
			if (marker === 0xd9 || marker === 0xda) break;
			const len = bytes.readUInt16BE(off + 2);
			if (len < 2) break;
			if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
				const height = bytes.readUInt16BE(off + 5);
				const width = bytes.readUInt16BE(off + 7);
				if (width > 0 && height > 0) return { width, height };
			}
			off += 2 + len;
		}
	}
	if (lower === ".webp" && bytes.length >= 30 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") {
		const chunk = bytes.subarray(12, 16).toString("ascii");
		if (chunk === "VP8X" && bytes.length >= 30) {
			const width = 1 + bytes.readUIntLE(24, 3);
			const height = 1 + bytes.readUIntLE(27, 3);
			if (width > 0 && height > 0) return { width, height };
		} else if (chunk === "VP8 " && bytes.length >= 30) {
			const width = bytes.readUInt16LE(26) & 0x3fff;
			const height = bytes.readUInt16LE(28) & 0x3fff;
			if (width > 0 && height > 0) return { width, height };
		} else if (chunk === "VP8L" && bytes.length >= 25) {
			const b0 = bytes[21];
			const b1 = bytes[22];
			const b2 = bytes[23];
			const b3 = bytes[24];
			const width = 1 + (((b1 & 0x3f) << 8) | b0);
			const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
			if (width > 0 && height > 0) return { width, height };
		}
	}
	if (lower === ".svg") {
		const head = bytes.subarray(0, Math.min(bytes.length, 4096)).toString("utf8");
		const vb = /viewBox\s*=\s*["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i.exec(head);
		if (vb) {
			const width = Math.round(Number(vb[1]));
			const height = Math.round(Number(vb[2]));
			if (width > 0 && height > 0) return { width, height };
		}
		const w = /\bwidth\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(head);
		const h = /\bheight\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(head);
		if (w && h) {
			const width = Math.round(Number(w[1]));
			const height = Math.round(Number(h[1]));
			if (width > 0 && height > 0) return { width, height };
		}
	}
	return undefined;
}

/** Scales natural image dimensions down to a comfortable canvas frame size while preserving aspect ratio. */
function canvasImageSize(natural?: { width: number; height: number }): { width: number; height: number } {
	if (!natural || natural.width <= 0 || natural.height <= 0) return { width: 560, height: 420 };
	const maxSide = 760;
	const scale = Math.min(1, maxSide / Math.max(natural.width, natural.height));
	return {
		width: Math.max(120, Math.round(natural.width * scale)),
		height: Math.max(120, Math.round(natural.height * scale)),
	};
}

function defaultFrameDimensions(file: string, source: string | Buffer, preset?: DesignPreset): { width: number; height: number; label?: string; preset?: DesignPreset } {
	const head = () => typeof source === "string" ? readBoundedFile(source, 64 * 1024, "prefix") : source.subarray(0, 64 * 1024);
	if (isDesignA2UIFile(file)) {
		const info = preset ? DESIGN_PRESETS.find((p) => p.id === preset) : undefined;
		try {
			const meta = extractA2UIMeta(head().toString("utf8"));
			if (meta.width && meta.height) {
				const matched = DESIGN_PRESETS.find((p) => p.width === meta.width && p.height === meta.height)?.id;
				return { width: meta.width, height: meta.height, label: meta.label, preset: matched ?? preset };
			}
			return { width: info?.width ?? 1280, height: info?.height ?? 900, label: meta.label, preset: info?.width ? preset : undefined };
		} catch {
			return { width: info?.width ?? 1280, height: info?.height ?? 900, preset };
		}
	}
	if (isDesignHtmlFile(file)) {
		const info = preset ? DESIGN_PRESETS.find((p) => p.id === preset) : undefined;
		try {
			const meta = extractArtboardMeta(head().toString("utf8"));
			if (meta.width && meta.height) {
				const matched = DESIGN_PRESETS.find((p) => p.width === meta.width && p.height === meta.height)?.id;
				return { width: meta.width, height: meta.height, label: meta.label, preset: matched ?? preset };
			}
			return { width: info?.width ?? 1280, height: info?.height ?? 900, label: meta.label, preset: info?.width ? preset : undefined };
		} catch {
			return { width: info?.width ?? 1280, height: info?.height ?? 900, preset };
		}
	}
	try {
		return canvasImageSize(readImageDimensions(head(), path.extname(file)));
	} catch {
		return canvasImageSize();
	}
}

function humanizeSlug(slug: string): string {
	return slug
		.replace(/[-_]+/g, " ")
		.replace(/\b\w/g, (c) => c.toUpperCase())
		.trim() || slug;
}

/** Reads a workspace manifest and reconciles it with top-level HTML & image files on disk. */
export function readDesignWorkspace(designsRoot: string, slug: string): DesignWorkspaceInfo | undefined {
	const clean = cleanWorkspaceSlug(slug);
	if (!clean) return undefined;
	const dir = resolveWorkspaceDir(designsRoot, clean);
	if (!dir) return undefined;

	let rawManifest: unknown;
	const manifestPath = path.join(dir, MANIFEST_FILE);
	try {
		if (fs.lstatSync(manifestPath).isFile()) {
			rawManifest = JSON.parse(readBoundedFile(manifestPath, MAX_EDIT).toString("utf8"));
		}
	} catch {
		// No manifest yet or unreadable — build from files on disk.
	}

	const manifest = sanitizeWorkspaceManifest(rawManifest, humanizeSlug(clean));
	const kept: DesignFrameLayout[] = [];
	const frameMtimes: Record<string, number> = {};
	const seen = new Set<string>();
	let newestMtime = manifest.updatedAt;

	// Keep existing manifest frames whose files still exist inside the workspace.
	for (const frame of manifest.frames) {
		const full = path.join(dir, frame.file);
		let real: string;
		let mtime = 0;
		try {
			const st = fs.statSync(full);
			if (!st.isFile()) continue;
			real = realish(full);
			if (!isInside(dir, real)) continue;
			mtime = Math.round(st.mtimeMs);
			if (mtime > newestMtime) newestMtime = mtime;
		} catch {
			continue;
		}
		seen.add(frame.file);
		frameMtimes[frame.file] = mtime;
		if ((frame.kind === "html" || frame.kind === "a2ui") && !frame.label) {
			const { label } = defaultFrameDimensions(frame.file, real);
			if (label) frame.label = label;
		}
		kept.push(frame);
	}

	// Auto-discover any new top-level HTML or A2UI files added directly (e.g. by the agent via write).
	// Folder-imported workspaces (`indexed: true`) keep `index.html` as their entry unless frames are
	// explicitly added, and bare images are only shown as frames when explicitly added (so flyer/page
	// `<img src="...">` assets in the same folder don't duplicate onto the canvas).
	if (!manifest.indexed) {
		let entries: fs.Dirent[] = [];
		try {
			entries = fs.readdirSync(dir, { withFileTypes: true });
		} catch {
			entries = [];
		}
		entries.sort((a, b) => {
			if (a.name === "index.html") return -1;
			if (b.name === "index.html") return 1;
			return a.name.localeCompare(b.name);
		});
		let next = nextFramePosition(kept);
		for (const entry of entries) {
			if (
				entry.name.startsWith(".") ||
				entry.name === MANIFEST_FILE ||
				entry.name === WORKSPACE_CATALOGS_DIR ||
				entry.name === AGENT_CATALOGS_DIR ||
				seen.has(entry.name)
			) {
				continue;
			}
			const full = path.join(dir, entry.name);
			let st: fs.Stats;
			let real: string;
			try {
				st = fs.statSync(full);
				real = realish(full);
			} catch {
				continue;
			}
			if (!isInside(dir, real)) continue;
			if (st.mtimeMs > newestMtime) newestMtime = Math.round(st.mtimeMs);
			if (!st.isFile() || (!isDesignHtmlFile(entry.name) && !isDesignA2UIFile(entry.name))) continue;
			const kind = isDesignA2UIFile(entry.name) ? "a2ui" : "html";
			frameMtimes[entry.name] = Math.round(st.mtimeMs);
			const dims = defaultFrameDimensions(entry.name, real);
			kept.push({
				file: entry.name,
				kind,
				...(dims.label ? { label: dims.label } : {}),
				...next,
				width: dims.width,
				height: dims.height,
				...(dims.preset ? { preset: dims.preset } : {}),
			});
			// Each new frame is the rightmost one. Don't scan the whole row again.
			next = nextFramePosition([kept[kept.length - 1]]);
		}
	}

	return {
		slug: clean,
		name: manifest.name,
		createdAt: manifest.createdAt,
		updatedAt: newestMtime,
		...(manifest.indexed ? { indexed: true } : {}),
		...(manifest.catalogs?.length ? { catalogs: manifest.catalogs } : {}),
		frames: kept,
		frameMtimes,
	};
}

/** Lists all design workspaces under a designs root folder, newest first. */
export function listDesignWorkspaces(designsRoot: string, scope?: DesignScope): DesignWorkspaceInfo[] {
	if (!fs.existsSync(designsRoot)) return [];
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(designsRoot, { withFileTypes: true });
	} catch {
		return [];
	}
	const out: DesignWorkspaceInfo[] = [];
	for (const e of entries) {
		if (e.name.startsWith(".") || e.name === AGENT_CATALOGS_DIR) continue;
		if (!e.isDirectory()) continue;
		const info = readDesignWorkspace(designsRoot, e.name);
		if (info) out.push(scope ? { ...info, scope } : info);
	}
	return out.sort((a, b) => b.updatedAt - a.updatedAt || a.slug.localeCompare(b.slug));
}

function uniqueSlug(designsRoot: string, wanted: string): string {
	const base = slugifyWorkspaceName(wanted);
	if (!fs.existsSync(path.join(designsRoot, base))) return base;
	for (let i = 2; i < 1000; i++) {
		const cand = `${base}-${i}`;
		if (!fs.existsSync(path.join(designsRoot, cand))) return cand;
	}
	return `${base}-${Date.now().toString(36)}`;
}

function uniqueFileName(wsDir: string, wanted: string): string {
	const clean = path.basename(wanted).replace(/[/\\:\0]/g, "-").trim() || "frame.html";
	if (!fs.existsSync(path.join(wsDir, clean))) return clean;
	const ext = isDesignA2UIFile(clean) ? ".a2ui.jsonl" : path.extname(clean);
	const stem = clean.slice(0, clean.length - ext.length) || "frame";
	for (let i = 2; i < 1000; i++) {
		const cand = `${stem}-${i}${ext}`;
		if (!fs.existsSync(path.join(wsDir, cand))) return cand;
	}
	return `${stem}-${Date.now().toString(36)}${ext}`;
}

async function writeManifest(designsRoot: string, slug: string, manifest: DesignWorkspaceManifest): Promise<DesignWorkspaceInfo> {
	const dir = resolveWorkspaceDir(designsRoot, slug);
	if (!dir) throw new Error(`design workspace "${slug}" not found`);
	const clean = sanitizeWorkspaceManifest({ ...manifest, updatedAt: Date.now() }, humanizeSlug(slug));
	await safeWriteFile(dir, MANIFEST_FILE, Buffer.from(`${JSON.stringify(clean, null, 2)}\n`, "utf8"));
	return readDesignWorkspace(designsRoot, slug) ?? { slug, ...clean };
}

/** Creates a new design workspace folder under `designsRoot`, optionally with a starter blank HTML frame. */
export async function createDesignWorkspace(
	designsRoot: string,
	opts: { name?: string; slug?: string; preset?: DesignPreset; blank?: boolean } = {},
): Promise<DesignWorkspaceInfo> {
	fs.mkdirSync(designsRoot, { recursive: true });
	const preset: DesignPreset = opts.preset && opts.preset !== "auto" ? opts.preset : "flyer-a4";
	const defaultName =
		preset === "flyer-a4" || preset === "flyer-letter"
			? "Untitled Flyer"
			: preset === "slide"
				? "Untitled Slide"
				: preset === "square" || preset === "story"
					? "Untitled Post"
					: "Untitled Design";
	const name = (opts.name ?? "").trim().slice(0, 120) || defaultName;
	const cleanSlug = opts.slug ? cleanWorkspaceSlug(opts.slug) : undefined;
	const slug = cleanSlug && !fs.existsSync(path.join(designsRoot, cleanSlug))
		? cleanSlug
		: uniqueSlug(designsRoot, opts.slug || name);
	const dir = path.join(realish(designsRoot), slug);
	fs.mkdirSync(dir);

	const frames: DesignFrameLayout[] = [];
	if (opts.blank !== false) {
		const html = blankDesignHtml(name, preset);
		await safeWriteFile(dir, "index.html", Buffer.from(html, "utf8"));
		const info = DESIGN_PRESETS.find((p) => p.id === preset);
		frames.push({
			file: "index.html",
			kind: "html",
			label: name,
			x: 0,
			y: 0,
			width: info?.width ?? 1280,
			height: info?.height ?? 900,
			preset,
		});
	}
	const now = Date.now();
	return writeManifest(designsRoot, slug, { name, createdAt: now, updatedAt: now, frames });
}

/** Ensures a workspace folder exists for an agent tool call; opens existing or creates a fresh empty workspace. */
export async function ensureDesignWorkspace(designsRoot: string, rawName: string): Promise<DesignWorkspaceInfo> {
	const existingSlug = cleanWorkspaceSlug(rawName);
	if (existingSlug) {
		const found = readDesignWorkspace(designsRoot, existingSlug);
		if (found) return found;
	}
	const slug = slugifyWorkspaceName(rawName);
	const bySlug = slug !== existingSlug ? readDesignWorkspace(designsRoot, slug) : undefined;
	if (bySlug) return bySlug;
	return createDesignWorkspace(designsRoot, { name: rawName.trim() || humanizeSlug(slug), slug, blank: false });
}

/** Ensures named HTML or image files inside a workspace are registered as positioned frames in `workspace.json`. */
export async function syncWorkspaceFrames(
	designsRoot: string,
	slug: string,
	files: string[],
	preset?: DesignPreset,
): Promise<DesignWorkspaceInfo> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	const dir = resolveWorkspaceDir(designsRoot, cur.slug)!;
	const frames = [...cur.frames];
	const byFile = new Map(frames.map((f) => [f.file, f]));
	let next: { x: number; y: number } | undefined;
	let changed = false;
	for (const raw of files) {
		const clean = cleanDesignFile(raw);
		if (!clean) continue;
		const kind = designFrameKind(clean);
		if (!kind) continue;
		const existing = byFile.get(clean);
		if (existing) {
			if (preset && preset !== "auto" && (kind === "html" || kind === "a2ui")) {
				const info = DESIGN_PRESETS.find((p) => p.id === preset);
				if (info?.width && info?.height && (existing.width !== info.width || existing.height !== info.height)) {
					existing.width = info.width;
					existing.height = info.height;
					existing.preset = preset;
					next = undefined;
					changed = true;
				}
			}
			continue;
		}
		const full = realish(path.join(dir, clean));
		if (!isInside(dir, full)) continue;
		try {
			if (!fs.statSync(full).isFile()) continue;
		} catch {
			continue;
		}
		const dims = defaultFrameDimensions(clean, full, preset);
		const frame: DesignFrameLayout = {
			file: clean,
			kind,
			...(dims.label ? { label: dims.label } : {}),
			...(next ?? nextFramePosition(frames)),
			width: dims.width,
			height: dims.height,
			...(dims.preset ? { preset: dims.preset } : {}),
		};
		frames.push(frame);
		byFile.set(clean, frame);
		next = nextFramePosition([frame]);
		changed = true;
	}
	if (!changed) return cur;
	return writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames,
	});
}

/** Renames a workspace's display title inside `workspace.json`. */
export async function renameDesignWorkspace(designsRoot: string, slug: string, name: string): Promise<DesignWorkspaceInfo> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	const trimmed = name.trim().slice(0, 120);
	if (!trimmed) throw new Error("workspace name cannot be empty");
	return writeManifest(designsRoot, cur.slug, {
		name: trimmed,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames: cur.frames,
	});
}

/** Permanently removes a design workspace folder under `designsRoot`. */
export async function deleteDesignWorkspace(designsRoot: string, slug: string): Promise<void> {
	const dir = resolveWorkspaceDir(designsRoot, slug);
	if (!dir) return;
	await removeAll(designsRoot, [dir]);
}

/** Persists updated frame coordinates, sizes, labels, or presets for a workspace. */
export async function updateWorkspaceLayout(designsRoot: string, slug: string, rawFrames: unknown): Promise<DesignWorkspaceInfo> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	if (!Array.isArray(rawFrames)) throw new Error("frames array required");
	const byFile = new Map(cur.frames.map((f) => [f.file, f]));
	const next: DesignFrameLayout[] = [];
	const seen = new Set<string>();
	for (const raw of rawFrames) {
		const clean = sanitizeFrameLayout(raw);
		if (!clean || seen.has(clean.file)) continue;
		const existing = byFile.get(clean.file);
		if (!existing) continue;
		seen.add(clean.file);
		next.push({ ...existing, x: clean.x, y: clean.y, width: clean.width, height: clean.height, ...(clean.label ? { label: clean.label } : {}), ...(clean.preset ? { preset: clean.preset } : {}) });
	}
	for (const f of cur.frames) {
		if (!seen.has(f.file)) next.push(f);
	}
	return writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames: next,
	});
}

/** Adds a new blank HTML or A2UI frame inside an existing workspace, placed beside existing frames. */
export async function createDesignFrame(
	designsRoot: string,
	slug: string,
	opts: { title?: string; preset?: DesignPreset; file?: string; kind?: "html" | "a2ui"; catalogId?: string } = {},
): Promise<{ workspace: DesignWorkspaceInfo; frame: DesignFrameLayout }> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	const dir = resolveWorkspaceDir(designsRoot, cur.slug)!;
	const wanted = opts.file ? cleanDesignFile(opts.file) : undefined;
	const isA2UI = opts.kind === "a2ui" || Boolean(wanted && isDesignA2UIFile(wanted));
	const preset: DesignPreset = opts.preset && opts.preset !== "auto" ? opts.preset : isA2UI ? "desktop" : "flyer-a4";
	const baseName =
		preset === "flyer-a4" || preset === "flyer-letter"
			? "flyer"
			: preset === "slide"
				? "slide"
				: preset === "square" || preset === "story"
					? "post"
					: isA2UI
						? "screen"
						: "frame";
	const title =
		(opts.title ?? "").trim().slice(0, 120) ||
		(preset === "flyer-a4" || preset === "flyer-letter"
			? "Untitled Flyer"
			: preset === "slide"
				? "Untitled Slide"
				: preset === "square" || preset === "story"
					? "Untitled Post"
					: "Untitled Frame");
	const info = DESIGN_PRESETS.find((p) => p.id === preset);
	const width = info?.width ?? 1280;
	const height = info?.height ?? 900;
	let file: string;
	if (isA2UI) {
		file =
			wanted && !wanted.includes("/") && isDesignA2UIFile(wanted) && !fs.existsSync(path.join(dir, wanted))
				? wanted
				: uniqueFileName(dir, `${baseName}.a2ui.jsonl`);
		const surfaceId = slugifyWorkspaceName(file.replace(DESIGN_A2UI_RE, ""), "main");
		const catalogId = opts.catalogId?.trim() || cur.catalogs?.[0] || "pine-ui";
		const content = blankA2UIFrame({ surfaceId, catalogId, label: title, width, height });
		await safeWriteFile(dir, file, Buffer.from(content, "utf8"));
	} else {
		file =
			wanted && !wanted.includes("/") && isDesignHtmlFile(wanted) && !fs.existsSync(path.join(dir, wanted))
				? wanted
				: uniqueFileName(dir, `${baseName}.html`);
		const html = blankDesignHtml(title, preset);
		await safeWriteFile(dir, file, Buffer.from(html, "utf8"));
	}
	const pos = nextFramePosition(cur.frames, 80);
	const frame: DesignFrameLayout = {
		file,
		kind: isA2UI ? "a2ui" : "html",
		label: title,
		x: pos.x,
		y: pos.y,
		width,
		height,
		preset,
	};
	const workspace = await writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames: [...cur.frames, frame],
	});
	return { workspace, frame };
}

/** Writes edited HTML text back to a frame file inside a workspace. */
export async function writeDesignFrame(designsRoot: string, slug: string, file: string, text: string): Promise<{ size: number }> {
	const dir = resolveWorkspaceDir(designsRoot, slug);
	if (!dir) throw new Error(`design workspace "${slug}" not found`);
	const clean = cleanDesignFile(file);
	if (!clean) throw new Error(`invalid design frame path: ${file}`);
	const bytes = Buffer.from(text, "utf8");
	if (bytes.length > MAX_EDIT) throw new Error(`file is too large to edit (${bytes.length} bytes, max ${MAX_EDIT})`);
	await safeWriteFile(dir, clean, bytes);
	return { size: bytes.length };
}

/** Duplicates a frame (HTML or image) right next to the source frame inside the same workspace. */
export async function duplicateDesignFrame(
	designsRoot: string,
	slug: string,
	file: string,
): Promise<{ workspace: DesignWorkspaceInfo; frame: DesignFrameLayout }> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	const dir = resolveWorkspaceDir(designsRoot, cur.slug)!;
	const clean = cleanDesignFile(file);
	if (!clean) throw new Error(`invalid frame path: ${file}`);
	const src = path.join(dir, clean);
	const realSrc = realish(src);
	if (!isInside(dir, realSrc) || !fs.existsSync(realSrc)) throw new Error(`frame "${clean}" not found`);
	const bytes = readBoundedFile(realSrc, MAX_IMPORT_FILE_BYTES);
	const relDir = path.posix.dirname(clean);
	const targetDir = relDir === "." ? dir : path.join(dir, relDir);
	const copyName = uniqueFileName(targetDir, path.posix.basename(clean));
	const copyRel = relDir === "." ? copyName : `${relDir}/${copyName}`;
	await safeWriteFile(dir, copyRel, bytes);
	const existing = cur.frames.find((f) => f.file === clean);
	const pos = existing ? { x: Math.round(existing.x + existing.width + 80), y: existing.y } : nextFramePosition(cur.frames, 80);
	const dims = existing ? { width: existing.width, height: existing.height, preset: existing.preset } : defaultFrameDimensions(copyRel, bytes);
	const frame: DesignFrameLayout = {
		file: copyRel,
		kind: existing?.kind ?? designFrameKind(copyRel) ?? "html",
		label: existing?.label ? `${existing.label} Copy` : undefined,
		x: pos.x,
		y: pos.y,
		width: dims.width,
		height: dims.height,
		...(dims.preset ? { preset: dims.preset } : {}),
	};
	const workspace = await writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames: [...cur.frames, frame],
	});
	return { workspace, frame };
}

/** Renames a frame file within a workspace and updates `workspace.json`. */
export async function renameDesignFrame(
	designsRoot: string,
	slug: string,
	file: string,
	to: string,
): Promise<{ workspace: DesignWorkspaceInfo; file: string }> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	const dir = resolveWorkspaceDir(designsRoot, cur.slug)!;
	const fromClean = cleanDesignFile(file);
	const toClean = cleanDesignFile(to);
	if (!fromClean || !toClean) throw new Error("invalid frame file name");
	if (fromClean === toClean) return { workspace: cur, file: toClean };
	const fromEntry = resolveFrameEntry(dir, fromClean);
	const fromReal = realish(fromEntry);
	const toFull = path.join(dir, toClean);
	if (!isInside(dir, fromReal) || !fs.existsSync(fromReal)) throw new Error(`frame "${fromClean}" not found`);
	if (fs.existsSync(toFull)) throw new Error(`"${toClean}" already exists in this workspace`);
	const bytes = readBoundedFile(fromReal, MAX_IMPORT_FILE_BYTES);
	await safeWriteFile(dir, toClean, bytes);
	await removeFrameEntry(dir, fromEntry);
	const frames = cur.frames.map((f) => (f.file === fromClean ? { ...f, file: toClean } : f));
	const workspace = await writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames,
	});
	return { workspace, file: toClean };
}

/** Deletes a frame file from a workspace and removes it from `workspace.json`. */
export async function deleteDesignFrame(designsRoot: string, slug: string, file: string): Promise<DesignWorkspaceInfo> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	const dir = resolveWorkspaceDir(designsRoot, cur.slug)!;
	const clean = cleanDesignFile(file);
	if (!clean) throw new Error(`invalid frame path: ${file}`);
	const entry = resolveFrameEntry(dir, clean);
	await removeFrameEntry(dir, entry);
	const frames = cur.frames.filter((f) => f.file !== clean);
	return writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames,
	});
}

/**
 * Copies a single HTML, A2UI, or image file into `designsRoot`. If `workspace` is given and exists,
 * adds it as a frame in that workspace; otherwise creates a new workspace named after the file.
 */
export async function importDesignFile(
	designsRoot: string,
	opts: { workspace?: string; name: string; bytes: Buffer; width?: number; height?: number },
): Promise<{ workspace: DesignWorkspaceInfo; frame: DesignFrameLayout }> {
	const rawName = path.basename(opts.name).replace(/[/\\:\0]/g, "-").trim();
	const kind = designFrameKind(rawName);
	if (!kind) {
		throw new Error(`Cannot load "${rawName}": only HTML (.html), A2UI (.a2ui.jsonl), and image files (PNG, JPG, WebP, GIF, SVG, AVIF) are supported.`);
	}
	if (opts.bytes.length > MAX_IMPORT_FILE_BYTES) {
		throw new Error(`"${rawName}" is too large (${Math.round(opts.bytes.length / 1024 / 1024)} MB; max 25 MB).`);
	}
	fs.mkdirSync(designsRoot, { recursive: true });

	let cur = opts.workspace ? readDesignWorkspace(designsRoot, opts.workspace) : undefined;
	if (!cur) {
		const stem = rawName.replace(DESIGN_A2UI_RE, "").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || "Imported Design";
		cur = await createDesignWorkspace(designsRoot, { name: stem, blank: false });
	}
	const dir = resolveWorkspaceDir(designsRoot, cur.slug)!;
	const file = uniqueFileName(dir, rawName);
	await safeWriteFile(dir, file, opts.bytes);

	const pos = nextFramePosition(cur.frames, 80);
	let dims: { width: number; height: number; label?: string; preset?: DesignPreset };
	if (kind === "image") {
		const nat = opts.width && opts.height ? { width: opts.width, height: opts.height } : readImageDimensions(opts.bytes, path.extname(file));
		dims = canvasImageSize(nat);
	} else {
		dims = defaultFrameDimensions(file, opts.bytes);
	}
	const frame: DesignFrameLayout = {
		file,
		kind,
		...(dims.label ? { label: dims.label } : {}),
		x: pos.x,
		y: pos.y,
		width: dims.width,
		height: dims.height,
		...(dims.preset ? { preset: dims.preset } : {}),
	};
	const workspace = await writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames: [...cur.frames, frame],
	});
	return { workspace, frame };
}

/**
 * Copies an owner-chosen folder from disk into `designsRoot` as a new design workspace.
 * The folder MUST contain an `index.html` file at its root — otherwise it refuses with a clear error
 * and copies nothing.
 */
export async function importDesignFolder(
	designsRoot: string,
	sourceDir: string,
	customName?: string,
): Promise<DesignWorkspaceInfo> {
	if (!sourceDir || typeof sourceDir !== "string" || sourceDir.includes("\0")) {
		throw new Error("A folder path is required.");
	}
	const srcReal = realish(sourceDir);
	let srcStat: fs.Stats;
	try {
		srcStat = fs.statSync(srcReal);
	} catch {
		throw new Error(`Folder not found: ${sourceDir}`);
	}
	if (!srcStat.isDirectory()) {
		throw new Error(`"${path.basename(srcReal)}" is not a folder.`);
	}

	const folderName = path.basename(srcReal) || "Design";
	const indexCandidate = path.join(srcReal, "index.html");
	let hasIndex = false;
	try {
		const lst = fs.lstatSync(indexCandidate);
		if (lst.isFile()) {
			hasIndex = true;
		} else if (lst.isSymbolicLink()) {
			const target = realish(indexCandidate);
			hasIndex = isInside(srcReal, target) && fs.statSync(target).isFile();
		}
	} catch {
		hasIndex = false;
	}
	if (!hasIndex) {
		throw new Error(`Cannot load "${folderName}": the folder must contain an index.html file at its root.`);
	}

	// Collect files first so we validate caps before touching `designsRoot`.
	const files: Array<{ rel: string; full: string; size: number }> = [];
	let totalBytes = 0;
	const seenDirs = new Set<string>([srcReal]);

	const walk = (dir: string, relDir: string) => {
		let entries: fs.Dirent[];
		try {
			entries = fs.readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			if (SKIP_FOLDER_ENTRIES.has(e.name) || (e.name.startsWith(".") && e.name !== ".well-known")) continue;
			const full = path.join(dir, e.name);
			let st: fs.Stats;
			let real: string;
			try {
				st = fs.statSync(full);
				real = realish(full);
			} catch {
				continue;
			}
			if (!isInside(srcReal, real)) continue;
			const rel = relDir ? `${relDir}/${e.name}` : e.name;
			if (st.isDirectory()) {
				if (seenDirs.has(real)) continue;
				seenDirs.add(real);
				walk(full, rel);
			} else if (st.isFile()) {
				if (files.length >= MAX_IMPORT_FOLDER_FILES) {
					throw new Error(`Cannot load "${folderName}": folder has more than ${MAX_IMPORT_FOLDER_FILES} files.`);
				}
				totalBytes += st.size;
				if (totalBytes > MAX_IMPORT_FOLDER_BYTES) {
					throw new Error(`Cannot load "${folderName}": folder exceeds the 100 MB import limit.`);
				}
				files.push({ rel, full: real, size: st.size });
			}
		}
	};
	walk(srcReal, "");

	fs.mkdirSync(designsRoot, { recursive: true });
	const displayName = (customName ?? "").trim().slice(0, 120) || folderName;
	const slug = uniqueSlug(designsRoot, displayName);
	const destDir = path.join(realish(designsRoot), slug);
	fs.mkdirSync(destDir);

	try {
		for (const f of files) {
			if (f.rel === MANIFEST_FILE) continue;
			const bytes = readBoundedFile(f.full, f.size);
			await safeWriteFile(destDir, f.rel, bytes);
		}
		const dims = defaultFrameDimensions("index.html", path.join(destDir, "index.html"));
		const now = Date.now();
		const frame: DesignFrameLayout = {
			file: "index.html",
			kind: "html",
			label: dims.label ?? displayName,
			x: 0,
			y: 0,
			width: dims.width,
			height: dims.height,
			...(dims.preset ? { preset: dims.preset } : {}),
		};
		return await writeManifest(designsRoot, slug, {
			name: displayName,
			createdAt: now,
			updatedAt: now,
			indexed: true,
			frames: [frame],
		});
	} catch (e) {
		await removeAll(designsRoot, [destDir]).catch(() => undefined);
		throw e;
	}
}

/** Bundles an HTML frame and its relative assets inside a workspace. */
export function bundleWorkspaceFrame(designsRoot: string, slug: string, file: string): DesignBundle | undefined {
	const dir = resolveWorkspaceDir(designsRoot, slug);
	if (!dir) return undefined;
	return bundleDesignFile(dir, file);
}

/** Exports an HTML frame inside a workspace as standalone single-file HTML. */
export function exportWorkspaceFrame(designsRoot: string, slug: string, file: string): { name: string; html: string } | undefined {
	const dir = resolveWorkspaceDir(designsRoot, slug);
	if (!dir) return undefined;
	return exportStandaloneHtml(dir, file);
}

/** Renders an HTML or `.a2ui.jsonl` frame inside a workspace to PDF or PNG bytes using its canvas/artboard dimensions. */
export async function exportWorkspaceFrameFile(
	designsRoot: string,
	slug: string,
	file: string,
	format: DesignExportFormat,
	opts: { width?: number; height?: number; scale?: number; tmpDir?: string; signal?: AbortSignal; agentDesignsRoot?: string } = {},
): Promise<DesignExportResult | undefined> {
	const clean = cleanDesignFile(file);
	if (!clean || (!isDesignHtmlFile(clean) && !isDesignA2UIFile(clean))) return undefined;
	if (isDesignA2UIFile(clean)) {
		return renderDesignExport({
			signal: opts.signal,
			prepare() {
				const bundle = readDesignA2UIBundle(designsRoot, slug, clean, opts.agentDesignsRoot);
				if (!bundle || "unchanged" in bundle) return undefined;
				let width = opts.width && Number.isFinite(opts.width) && opts.width > 0 ? opts.width : undefined;
				let height = opts.height && Number.isFinite(opts.height) && opts.height > 0 ? opts.height : undefined;
				if (!width || !height) {
					const ws = readDesignWorkspace(designsRoot, slug);
					const dims = ws?.frames.find((f) => f.file === clean);
					width ??= dims?.width ?? bundle.state?.width ?? 1280;
					height ??= dims?.height ?? bundle.state?.height ?? 900;
				}
				return {
					html: buildA2UIExportHtml(bundle),
					fileName: bundle.file,
					format,
					width,
					height,
					scale: opts.scale,
					tmpDir: opts.tmpDir,
				};
			},
		});
	}
	return renderDesignExport({
		signal: opts.signal,
		prepare() {
			const exported = exportWorkspaceFrame(designsRoot, slug, clean);
			if (!exported) return undefined;
			let width = opts.width && Number.isFinite(opts.width) && opts.width > 0 ? opts.width : undefined;
			let height = opts.height && Number.isFinite(opts.height) && opts.height > 0 ? opts.height : undefined;
			if (!width || !height) {
				const ws = readDesignWorkspace(designsRoot, slug);
				const dims = ws?.frames.find((f) => f.file === clean) ?? extractArtboardMeta(exported.html.slice(0, 64 * 1024));
				width ??= dims.width ?? 1280;
				height ??= dims.height ?? 900;
			}
			return { html: exported.html, fileName: exported.name, format, width, height, scale: opts.scale, tmpDir: opts.tmpDir };
		},
	});
}

/** Writes an exported PDF or PNG safely into `<workspace>/exports/<name>` via sandboxed file helpers. */
export async function saveWorkspaceExport(
	designsRoot: string,
	slug: string,
	file: string,
	format: DesignExportFormat,
	bytes: Buffer,
): Promise<{ path: string; relativePath: string; name: string }> {
	const dir = resolveWorkspaceDir(designsRoot, slug);
	if (!dir) throw new Error("no such design workspace");
	const name = exportFileName(file, format);
	const relativePath = `exports/${name}`;
	await safeWriteFile(dir, relativePath, bytes);
	return { path: path.join(dir, relativePath), relativePath, name };
}

/** Resolves a path strictly inside `designsRoot/<workspace>/<rel>`, ignoring `workspace.json` and hidden files. */
export function resolveDesignFileTarget(
	designsRoot: string,
	rawPath: string,
	baseDir?: string,
): { workspace: string; rel: string; exists: boolean } | undefined {
	if (typeof rawPath !== "string" || !rawPath.trim() || rawPath.includes("\0")) return undefined;
	const base = realish(designsRoot);
	const expanded = expandHome(rawPath.trim());
	const candidate = path.isAbsolute(expanded)
		? expanded
		: baseDir
			? path.resolve(baseDir, expanded)
			: undefined;
	if (!candidate) return undefined;
	const resolved = realish(candidate);
	if (!isInside(base, resolved) || resolved === base) return undefined;
	const relFromRoot = path.relative(base, resolved).split(path.sep).join("/");
	const slash = relFromRoot.indexOf("/");
	if (slash <= 0) return undefined;
	const workspace = cleanWorkspaceSlug(relFromRoot.slice(0, slash));
	const rel = cleanDesignFile(relFromRoot.slice(slash + 1));
	if (!workspace || workspace === AGENT_CATALOGS_DIR || !rel || rel === MANIFEST_FILE) return undefined;
	if (rel.split("/").some((part) => part.startsWith("."))) return undefined;
	let exists = false;
	try {
		exists = fs.lstatSync(resolved).isFile();
	} catch {
		exists = false;
	}
	return { workspace, rel, exists };
}

/** Reads a bounded UTF-8 file strictly inside a workspace directory (e.g. HTML source for zone detection). */
export function readWorkspaceTextFile(designsRoot: string, slug: string, file: string): string | undefined {
	const dir = resolveWorkspaceDir(designsRoot, slug);
	if (!dir) return undefined;
	const clean = cleanDesignFile(file);
	if (!clean) return undefined;
	const full = realish(path.join(dir, clean));
	if (!isInside(dir, full)) return undefined;
	try {
		return readBoundedFile(full, MAX_EDIT).toString("utf8");
	} catch {
		return undefined;
	}
}

/** Reads an image or exported PDF asset strictly inside a workspace directory. */
export function readWorkspaceAsset(designsRoot: string, slug: string, file: string): { mime: string; bytes: Buffer } | undefined {
	const dir = resolveWorkspaceDir(designsRoot, slug);
	if (!dir) return undefined;
	const clean = cleanDesignFile(file);
	if (!clean) return undefined;
	const mime = ASSET_MIME[path.extname(clean).toLowerCase()];
	if (!mime) return undefined;
	const full = realish(path.join(dir, clean));
	if (!isInside(dir, full)) return undefined;
	try {
		return { mime, bytes: readBoundedFile(full, MAX_IMPORT_FILE_BYTES) };
	} catch {
		return undefined;
	}
}

const DAY = 86_400_000;

/**
 * Auto-cleanup for `agents/<id>/designs/`: removes whole workspaces whose files have not been
 * modified for `days`, skipping any workspace currently open in an active conversation.
 */
export async function pruneOldDesigns(designsRoot: string, days: number, keepSlugs?: Set<string>): Promise<number> {
	if (!(days > 0) || !fs.existsSync(designsRoot)) return 0;
	const base = realish(designsRoot);
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(base, { withFileTypes: true });
	} catch {
		return 0;
	}
	// On case-insensitive volumes an open slug may not have the spelling readdir returns.
	const keep = new Set(keepSlugs);
	for (const slug of keepSlugs ?? []) {
		const open = resolveWorkspaceDir(base, slug);
		if (open) keep.add(path.basename(open));
	}
	const cutoff = Date.now() - days * DAY;
	const stale: string[] = [];
	for (const e of entries) {
		if (!e.isDirectory() || e.name === AGENT_CATALOGS_DIR || cleanWorkspaceSlug(e.name) !== e.name || keep.has(e.name)) continue;
		const full = path.join(base, e.name);
		let st: fs.Stats;
		try {
			st = fs.lstatSync(full);
		} catch {
			continue;
		}
		if (!st.isDirectory()) continue;
		const sz = await sizeOf(full);
		const newest = sz.newest || st.mtimeMs;
		if (newest < cutoff) stale.push(full);
	}
	if (!stale.length) return 0;
	await removeAll(base, stale);
	return stale.length;
}

/**
 * Safely copies a design workspace from `sourceRoot/<sourceSlug>` into `destRoot` as a new
 * workspace (preserving manifest/frame layout while enforcing regular-file, symlink, count, and
 * byte limits). When `stripInstructionFiles` is true (cross-agent handoff, Rule 15), instruction
 * filenames (`AGENTS.md`, `SKILL.md`, etc.) are omitted.
 */
export async function copyDesignWorkspace(
	sourceRoot: string,
	sourceSlug: string,
	destRoot: string,
	opts: { name?: string; slug?: string; stripInstructionFiles?: boolean; destScope?: DesignScope } = {},
): Promise<DesignWorkspaceInfo> {
	const srcInfo = readDesignWorkspace(sourceRoot, sourceSlug);
	const srcDir = srcInfo ? resolveWorkspaceDir(sourceRoot, srcInfo.slug) : undefined;
	if (!srcInfo || !srcDir) throw new Error(`design workspace "${sourceSlug}" not found`);

	const files: Array<{ rel: string; full: string; size: number }> = [];
	let totalBytes = 0;
	const seenDirs = new Set<string>([srcDir]);

	const walk = (dir: string, relDir: string) => {
		let entries: fs.Dirent[];
		try {
			entries = fs.readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			if (SKIP_FOLDER_ENTRIES.has(e.name) || (e.name.startsWith(".") && e.name !== ".well-known")) continue;
			const full = path.join(dir, e.name);
			let lst: fs.Stats;
			try {
				lst = fs.lstatSync(full);
			} catch {
				continue;
			}
			// Never follow symlinks when copying a workspace across sessions or agents.
			if (lst.isSymbolicLink()) continue;
			const real = realish(full);
			if (!isInside(srcDir, real)) continue;
			const rel = relDir ? `${relDir}/${e.name}` : e.name;
			if (lst.isDirectory()) {
				if (seenDirs.has(real)) continue;
				seenDirs.add(real);
				walk(full, rel);
			} else if (lst.isFile()) {
				if (rel === MANIFEST_FILE) continue;
				if (opts.stripInstructionFiles && INSTRUCTION_NAMES.has(e.name.toLowerCase())) continue;
				if (files.length >= MAX_IMPORT_FOLDER_FILES) {
					throw new Error(`Cannot copy "${srcInfo.name}": workspace has more than ${MAX_IMPORT_FOLDER_FILES} files.`);
				}
				if (lst.size > MAX_IMPORT_FILE_BYTES) {
					throw new Error(`Cannot copy "${srcInfo.name}": "${rel}" exceeds the 25 MB file limit.`);
				}
				totalBytes += lst.size;
				if (totalBytes > MAX_IMPORT_FOLDER_BYTES) {
					throw new Error(`Cannot copy "${srcInfo.name}": workspace exceeds the 100 MB copy limit.`);
				}
				files.push({ rel, full: real, size: lst.size });
			}
		}
	};
	walk(srcDir, "");

	fs.mkdirSync(destRoot, { recursive: true });
	const displayName = (opts.name ?? "").trim().slice(0, 120) || srcInfo.name;
	const slug = uniqueSlug(destRoot, opts.slug ?? (opts.name ? displayName : srcInfo.slug));
	const destDir = path.join(realish(destRoot), slug);
	fs.mkdirSync(destDir);

	try {
		const copiedRel = new Set<string>();
		for (const f of files) {
			const bytes = readBoundedFile(f.full, f.size);
			await safeWriteFile(destDir, f.rel, bytes);
			copiedRel.add(f.rel);
		}
		const now = Date.now();
		const keptFrames = srcInfo.frames.filter((frame) => copiedRel.has(frame.file));
		const written = await writeManifest(destRoot, slug, {
			name: displayName,
			createdAt: now,
			updatedAt: now,
			...(srcInfo.indexed ? { indexed: true } : {}),
			...(srcInfo.catalogs?.length ? { catalogs: srcInfo.catalogs } : {}),
			frames: keptFrames,
		});
		return opts.destScope ? { ...written, scope: opts.destScope } : written;
	} catch (e) {
		await removeAll(destRoot, [destDir]).catch(() => undefined);
		throw e;
	}
}

/**
 * Moves a design workspace from `sourceRoot/<sourceSlug>` to `destRoot` via safe copy + delete.
 */
export async function moveDesignWorkspace(
	sourceRoot: string,
	sourceSlug: string,
	destRoot: string,
	opts: { name?: string; destScope?: DesignScope } = {},
): Promise<DesignWorkspaceInfo> {
	if (realish(sourceRoot) === realish(destRoot)) {
		const existing = readDesignWorkspace(sourceRoot, sourceSlug);
		if (!existing) throw new Error(`design workspace "${sourceSlug}" not found`);
		return opts.destScope ? { ...existing, scope: opts.destScope } : existing;
	}
	const copied = await copyDesignWorkspace(sourceRoot, sourceSlug, destRoot, {
		name: opts.name,
		slug: sourceSlug,
		destScope: opts.destScope,
	});
	await deleteDesignWorkspace(sourceRoot, sourceSlug);
	return copied;
}

// ---- A2UI Frames & Catalog Packs ---------------------------------------------------------------

/**
 * Appends or replaces A2UI v1.0 JSONL messages in `<workspace>/<file>`, updating `workspace.json`
 * atomically via sandboxed file helpers (`putInto` / `helperArgv`).
 */
export async function writeDesignA2UI(
	designsRoot: string,
	slug: string,
	file: string,
	messages: ReadonlyArray<A2UIMessage> | string,
	opts: { replace?: boolean; preset?: DesignPreset } = {},
): Promise<{
	workspace: DesignWorkspaceInfo;
	frame: DesignFrameLayout;
	state: A2UISurfaceState;
	appended: A2UIMessage[];
}> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	const dir = resolveWorkspaceDir(designsRoot, cur.slug)!;
	const clean = cleanDesignFile(file);
	if (!clean || !isDesignA2UIFile(clean)) {
		throw new Error(`invalid A2UI frame path (must end with .a2ui.jsonl): ${file}`);
	}
	const topSegment = clean.split("/")[0];
	if (topSegment === WORKSPACE_CATALOGS_DIR || topSegment === AGENT_CATALOGS_DIR) {
		throw new Error(`cannot write A2UI frame inside reserved "${topSegment}" folder`);
	}

	const rawText = typeof messages === "string" ? messages : serializeA2UIMessages(messages);
	const parsed = parseA2UIJsonl(rawText);
	if (parsed.errors.length > 0) {
		const first = parsed.errors[0];
		throw new Error(`Invalid A2UI message on line ${first.line}: ${first.message}`);
	}
	const appended = parsed.messages;

	let existingMessages: A2UIMessage[] = [];
	const target = path.join(dir, clean);
	if (!opts.replace && fs.existsSync(target)) {
		const real = realish(target);
		if (!isInside(dir, real)) throw new Error("file lies outside the design workspace");
		if (fs.lstatSync(real).isFile()) {
			const prev = readBoundedFile(real, MAX_EDIT).toString("utf8");
			existingMessages = parseA2UIJsonl(prev).messages;
		}
	}

	const combined = opts.replace ? appended : [...existingMessages, ...appended];
	const serialized = serializeA2UIMessages(combined);
	const bytes = Buffer.from(serialized, "utf8");
	if (bytes.length > MAX_EDIT) {
		throw new Error(`A2UI frame is too large (${bytes.length} bytes, max ${MAX_EDIT})`);
	}

	await safeWriteFile(dir, clean, bytes);
	const state = reduceA2UIMessages(combined);

	const existingFrame = cur.frames.find((f) => f.file === clean);
	const meta = extractA2UIMeta(serialized);
	let frames = [...cur.frames];
	let frame: DesignFrameLayout;
	if (existingFrame) {
		frame = {
			...existingFrame,
			kind: "a2ui",
			...(meta.label && (!existingFrame.label || opts.replace) ? { label: meta.label } : {}),
			...(opts.replace && meta.width ? { width: Math.max(80, Math.min(8000, Math.round(meta.width))) } : {}),
			...(opts.replace && meta.height ? { height: Math.max(80, Math.min(8000, Math.round(meta.height))) } : {}),
		};
		frames = frames.map((f) => (f.file === clean ? frame : f));
	} else {
		const pos = nextFramePosition(cur.frames, 80);
		const dims = defaultFrameDimensions(clean, bytes, opts.preset);
		frame = {
			file: clean,
			kind: "a2ui",
			...(dims.label ? { label: dims.label } : {}),
			x: pos.x,
			y: pos.y,
			width: dims.width,
			height: dims.height,
			...(dims.preset ? { preset: dims.preset } : {}),
		};
		frames.push(frame);
	}

	const workspace = await writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames,
	});
	return { workspace, frame, state, appended };
}

/**
 * Detaches a rendered A2UI frame into a sibling `<stem>.html` frame (and writes `theme.css` when
 * provided and missing), placing the new HTML frame next to the source A2UI frame.
 */
export async function detachDesignA2UIFrame(
	designsRoot: string,
	slug: string,
	file: string,
	html: string,
	themeCss?: string,
): Promise<{ workspace: DesignWorkspaceInfo; frame: DesignFrameLayout }> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	const dir = resolveWorkspaceDir(designsRoot, cur.slug)!;
	const clean = cleanDesignFile(file);
	if (!clean || !isDesignA2UIFile(clean)) {
		throw new Error(`expected an .a2ui.jsonl frame path: ${file}`);
	}
	if (typeof html !== "string" || !html.trim()) throw new Error("html content required");
	const htmlBytes = Buffer.from(html, "utf8");
	if (htmlBytes.length > MAX_EDIT) {
		throw new Error(`detached HTML is too large (${htmlBytes.length} bytes, max ${MAX_EDIT})`);
	}

	const relDir = path.posix.dirname(clean);
	const stem = path.posix.basename(clean).replace(DESIGN_A2UI_RE, "") || "frame";
	const targetDir = relDir === "." ? dir : path.join(dir, relDir);
	if (!isInside(dir, realish(targetDir))) throw new Error("frame lies outside the design workspace");
	const htmlName = uniqueFileName(targetDir, `${stem}.html`);
	const htmlRel = relDir === "." ? htmlName : `${relDir}/${htmlName}`;

	if (typeof themeCss === "string" && themeCss.trim()) {
		const themeBytes = Buffer.from(themeCss, "utf8");
		if (themeBytes.length > MAX_EDIT) {
			throw new Error(`theme.css is too large (${themeBytes.length} bytes, max ${MAX_EDIT})`);
		}
		const themePath = path.join(dir, "theme.css");
		if (!fs.existsSync(themePath)) {
			await safeWriteFile(dir, "theme.css", themeBytes);
		}
	}

	await safeWriteFile(dir, htmlRel, htmlBytes);

	const sourceFrame = cur.frames.find((f) => f.file === clean);
	const pos = sourceFrame
		? { x: Math.round(sourceFrame.x + sourceFrame.width + 80), y: sourceFrame.y }
		: nextFramePosition(cur.frames, 80);
	const dims = sourceFrame
		? { width: sourceFrame.width, height: sourceFrame.height, preset: sourceFrame.preset }
		: defaultFrameDimensions(htmlRel, htmlBytes);
	const frame: DesignFrameLayout = {
		file: htmlRel,
		kind: "html",
		...(sourceFrame?.label ? { label: `${sourceFrame.label} (HTML)` } : {}),
		x: pos.x,
		y: pos.y,
		width: dims.width,
		height: dims.height,
		...(dims.preset ? { preset: dims.preset } : {}),
	};

	const workspace = await writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		...(cur.catalogs?.length ? { catalogs: cur.catalogs } : {}),
		frames: [...cur.frames, frame],
	});
	return { workspace, frame };
}

interface ResolvedCatalogEntry {
	info: A2UICatalogInfo;
	manifest: A2UICatalogManifest;
	dir: string;
}

function readCatalogEntry(catalogsDir: string, slug: string, scope: DesignScope): ResolvedCatalogEntry | undefined {
	const clean = cleanCatalogSlug(slug);
	if (!clean || !fs.existsSync(catalogsDir)) return undefined;
	const base = realish(catalogsDir);
	const candidate = path.join(base, clean);
	let dirStat: fs.Stats;
	try {
		dirStat = fs.lstatSync(candidate);
	} catch {
		return undefined;
	}
	if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return undefined;
	const dir = realish(candidate);
	if (!isInside(base, dir) || dir === base) return undefined;

	const manifestPath = path.join(dir, "catalog.json");
	const jsPath = path.join(dir, "catalog.js");
	let manifest: A2UICatalogManifest;
	let updatedAt = Math.round(dirStat.mtimeMs);
	try {
		const mStat = fs.lstatSync(manifestPath);
		const jStat = fs.lstatSync(jsPath);
		if (!mStat.isFile() || mStat.isSymbolicLink() || !jStat.isFile() || jStat.isSymbolicLink() || jStat.size <= 0) {
			return undefined;
		}
		updatedAt = Math.max(updatedAt, Math.round(mStat.mtimeMs), Math.round(jStat.mtimeMs));
		const raw = readBoundedFile(manifestPath, MAX_CATALOG_MANIFEST_BYTES).toString("utf8");
		manifest = parseCatalogManifest(raw);
	} catch {
		return undefined;
	}

	let hasCss = false;
	const cssPath = path.join(dir, "catalog.css");
	try {
		const st = fs.lstatSync(cssPath);
		if (st.isFile() && !st.isSymbolicLink()) {
			hasCss = true;
			updatedAt = Math.max(updatedAt, Math.round(st.mtimeMs));
		}
	} catch {
		hasCss = false;
	}

	let hasTokens = false;
	const tokensPath = path.join(dir, "tokens.json");
	try {
		const st = fs.lstatSync(tokensPath);
		if (st.isFile() && !st.isSymbolicLink()) {
			hasTokens = true;
			updatedAt = Math.max(updatedAt, Math.round(st.mtimeMs));
		}
	} catch {
		hasTokens = false;
	}

	const info: A2UICatalogInfo = {
		slug: clean,
		catalogId: manifest.catalogId,
		title: manifest.title || manifest.catalogId,
		...(manifest.description ? { description: manifest.description } : {}),
		scope,
		components: Object.keys(manifest.components),
		hasCss,
		hasTokens,
		updatedAt,
	};
	return { info, manifest, dir };
}

function listCatalogEntriesInDir(catalogsDir: string, scope: DesignScope): ResolvedCatalogEntry[] {
	if (!fs.existsSync(catalogsDir)) return [];
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(catalogsDir, { withFileTypes: true });
	} catch {
		return [];
	}
	const out: ResolvedCatalogEntry[] = [];
	for (const e of entries) {
		if (e.name.startsWith(".") || !e.isDirectory()) continue;
		const resolved = readCatalogEntry(catalogsDir, e.name, scope);
		if (resolved) out.push(resolved);
	}
	return out.sort((a, b) => a.info.title.localeCompare(b.info.title) || a.info.slug.localeCompare(b.info.slug));
}

function collectCatalogEntries(workspaceDir: string | undefined, agentDesignsRoot: string | undefined): ResolvedCatalogEntry[] {
	const out: ResolvedCatalogEntry[] = [];
	if (workspaceDir) {
		out.push(...listCatalogEntriesInDir(path.join(workspaceDir, WORKSPACE_CATALOGS_DIR), "session"));
	}
	if (agentDesignsRoot) {
		out.push(...listCatalogEntriesInDir(path.join(agentDesignsRoot, AGENT_CATALOGS_DIR), "agent"));
	}
	return out;
}

function findCatalogEntry(
	workspaceDir: string | undefined,
	agentDesignsRoot: string | undefined,
	idOrSlug: string,
): ResolvedCatalogEntry | undefined {
	const needle = typeof idOrSlug === "string" ? idOrSlug.trim() : "";
	if (!needle) return undefined;
	const entries = collectCatalogEntries(workspaceDir, agentDesignsRoot);
	return (
		entries.find((e) => e.info.catalogId === needle) ??
		entries.find((e) => e.info.slug === needle)
	);
}

/** Lists available A2UI catalog packs across workspace (`session`) and agent (`agent`) scopes. */
export function listDesignCatalogs(workspaceDir?: string, agentDesignsRoot?: string): A2UICatalogInfo[] {
	return collectCatalogEntries(workspaceDir, agentDesignsRoot).map((e) => e.info);
}

/** Reads one catalog pack's metadata and parsed `catalog.json` manifest (preferring workspace over agent scope). */
export function readDesignCatalogManifest(
	workspaceDir: string | undefined,
	agentDesignsRoot: string | undefined,
	idOrSlug: string,
): { info: A2UICatalogInfo; manifest: A2UICatalogManifest } | undefined {
	const entry = findCatalogEntry(workspaceDir, agentDesignsRoot, idOrSlug);
	if (!entry) return undefined;
	return { info: entry.info, manifest: entry.manifest };
}

/** Reads a full catalog pack (`manifest`, `js`, optional `css` and `tokens`). */
export function readDesignCatalogPack(
	workspaceDir: string | undefined,
	agentDesignsRoot: string | undefined,
	idOrSlug: string,
): { info: A2UICatalogInfo; manifest: A2UICatalogManifest; js: string; css?: string; tokens?: string } | undefined {
	const entry = findCatalogEntry(workspaceDir, agentDesignsRoot, idOrSlug);
	if (!entry) return undefined;
	try {
		const js = readBoundedFile(path.join(entry.dir, "catalog.js"), MAX_CATALOG_BYTES).toString("utf8");
		if (!js.trim()) return undefined;
		const css = entry.info.hasCss
			? readBoundedFile(path.join(entry.dir, "catalog.css"), MAX_CATALOG_BYTES).toString("utf8")
			: undefined;
		const tokens = entry.info.hasTokens
			? readBoundedFile(path.join(entry.dir, "tokens.json"), MAX_CATALOG_BYTES).toString("utf8")
			: undefined;
		return {
			info: entry.info,
			manifest: entry.manifest,
			js,
			...(css !== undefined ? { css } : {}),
			...(tokens !== undefined ? { tokens } : {}),
		};
	} catch {
		return undefined;
	}
}

function deriveCatalogSlug(preferred: string | undefined, fallbackFolder: string | undefined, catalogId: string): string {
	if (preferred !== undefined) {
		const clean = cleanCatalogSlug(preferred);
		if (!clean) {
			throw new Error(`Invalid catalog slug "${preferred}": use lowercase letters, digits, "-" or "_" (max 64 chars).`);
		}
		return clean;
	}
	if (fallbackFolder) {
		const fromFolder = cleanCatalogSlug(fallbackFolder.toLowerCase());
		if (fromFolder) return fromFolder;
	}
	return cleanCatalogSlug(slugifyWorkspaceName(catalogId, "catalog")) ?? "catalog";
}

async function writeCatalogPack(
	catalogsParentDir: string,
	scope: DesignScope,
	targetSlug: string,
	pack: { manifestBytes: Buffer; jsBytes: Buffer; cssBytes?: Buffer; tokensBytes?: Buffer },
): Promise<A2UICatalogInfo> {
	fs.mkdirSync(catalogsParentDir, { recursive: true });
	const base = realish(catalogsParentDir);
	const destDir = path.join(base, targetSlug);
	if (!isInside(base, destDir) || destDir === base) {
		throw new Error("invalid catalog destination path");
	}
	let existed = false;
	try {
		const st = fs.lstatSync(destDir);
		if (!st.isDirectory() || st.isSymbolicLink()) {
			throw new Error(`catalog path "${targetSlug}" is not a regular folder`);
		}
		if (realish(destDir) !== destDir) throw new Error("catalog path escapes its parent folder");
		existed = true;
	} catch (err) {
		if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
		fs.mkdirSync(destDir);
	}

	try {
		await safeWriteFile(destDir, "catalog.json", pack.manifestBytes);
		await safeWriteFile(destDir, "catalog.js", pack.jsBytes);
		if (pack.cssBytes) {
			await safeWriteFile(destDir, "catalog.css", pack.cssBytes);
		} else if (existed && fs.existsSync(path.join(destDir, "catalog.css"))) {
			await removeFrameEntry(destDir, resolveFrameEntry(destDir, "catalog.css"));
		}
		if (pack.tokensBytes) {
			await safeWriteFile(destDir, "tokens.json", pack.tokensBytes);
		} else if (existed && fs.existsSync(path.join(destDir, "tokens.json"))) {
			await removeFrameEntry(destDir, resolveFrameEntry(destDir, "tokens.json"));
		}
	} catch (e) {
		if (!existed) await removeAll(base, [destDir]).catch(() => undefined);
		throw e;
	}

	const entry = readCatalogEntry(base, targetSlug, scope);
	if (!entry) throw new Error(`imported catalog "${targetSlug}" could not be read back`);
	return entry.info;
}

/**
 * Owner-only bounded import of a local Catalog Pack folder (`catalog.json`, `catalog.js`, optional
 * `catalog.css` and `tokens.json`) into `catalogsParentDir/<slug>/` via `putInto` / `helperArgv`.
 */
export async function importDesignCatalogFolder(
	catalogsParentDir: string,
	scope: DesignScope,
	sourceDir: string,
	slug?: string,
): Promise<A2UICatalogInfo> {
	if (!sourceDir || typeof sourceDir !== "string" || sourceDir.includes("\0")) {
		throw new Error("A catalog folder path is required.");
	}
	const srcReal = realish(expandHome(sourceDir.trim()));
	let srcStat: fs.Stats;
	try {
		srcStat = fs.statSync(srcReal);
	} catch {
		throw new Error(`Catalog folder not found: ${sourceDir}`);
	}
	if (!srcStat.isDirectory()) {
		throw new Error(`"${path.basename(srcReal)}" is not a folder.`);
	}

	const folderName = path.basename(srcReal) || "catalog";
	let fileCount = 0;
	let totalBytes = 0;
	const seenDirs = new Set<string>([srcReal]);

	const walk = (dir: string, relDir: string) => {
		let entries: fs.Dirent[];
		try {
			entries = fs.readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			if (INSTRUCTION_NAMES.has(e.name.toLowerCase())) {
				throw new Error(`Cannot import catalog "${folderName}": forbidden instruction filename "${e.name}".`);
			}
			if (SKIP_FOLDER_ENTRIES.has(e.name) || (e.name.startsWith(".") && e.name !== ".well-known")) continue;
			const full = path.join(dir, e.name);
			const rel = relDir ? `${relDir}/${e.name}` : e.name;
			let lst: fs.Stats;
			try {
				lst = fs.lstatSync(full);
			} catch {
				continue;
			}
			if (lst.isSymbolicLink()) {
				throw new Error(`Cannot import catalog "${folderName}": symlinks are not allowed ("${rel}").`);
			}
			const real = realish(full);
			if (!isInside(srcReal, real)) {
				throw new Error(`Cannot import catalog "${folderName}": "${rel}" lies outside the catalog folder.`);
			}
			if (lst.isDirectory()) {
				if (seenDirs.has(real)) continue;
				seenDirs.add(real);
				walk(full, rel);
			} else if (lst.isFile()) {
				fileCount++;
				if (fileCount > MAX_CATALOG_FILES) {
					throw new Error(`Cannot import catalog "${folderName}": folder has more than ${MAX_CATALOG_FILES} files.`);
				}
				totalBytes += lst.size;
				if (totalBytes > MAX_CATALOG_BYTES) {
					throw new Error(`Cannot import catalog "${folderName}": folder exceeds the 50 MB catalog limit.`);
				}
			}
		}
	};
	walk(srcReal, "");

	const readPackFile = (name: string, maxBytes: number, required: boolean): Buffer | undefined => {
		const target = path.join(srcReal, name);
		if (!fs.existsSync(target)) {
			if (required) throw new Error(`Cannot import catalog "${folderName}": missing required ${name} at folder root.`);
			return undefined;
		}
		const real = realish(target);
		if (!isInside(srcReal, real)) {
			throw new Error(`Cannot import catalog "${folderName}": ${name} lies outside the catalog folder.`);
		}
		return readBoundedFile(target, maxBytes);
	};

	const manifestBytes = readPackFile("catalog.json", MAX_CATALOG_MANIFEST_BYTES, true)!;
	const manifest = parseCatalogManifest(manifestBytes.toString("utf8"));

	const jsBytes = readPackFile("catalog.js", MAX_CATALOG_BYTES, true)!;
	if (!jsBytes.toString("utf8").trim()) {
		throw new Error(`Cannot import catalog "${folderName}": catalog.js cannot be empty.`);
	}

	const cssBytes = readPackFile("catalog.css", MAX_CATALOG_BYTES, false);
	const tokensBytes = readPackFile("tokens.json", MAX_CATALOG_BYTES, false);
	if (tokensBytes) {
		try {
			JSON.parse(tokensBytes.toString("utf8"));
		} catch (err) {
			throw new Error(`Invalid tokens.json JSON: ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	const packBytes = manifestBytes.length + jsBytes.length + (cssBytes?.length ?? 0) + (tokensBytes?.length ?? 0);
	if (packBytes > MAX_CATALOG_BYTES) {
		throw new Error(`Cannot import catalog "${folderName}": pack exceeds the 50 MB catalog limit.`);
	}

	const targetSlug = deriveCatalogSlug(slug, folderName, manifest.catalogId);
	return writeCatalogPack(catalogsParentDir, scope, targetSlug, {
		manifestBytes,
		jsBytes,
		...(cssBytes ? { cssBytes } : {}),
		...(tokensBytes ? { tokensBytes } : {}),
	});
}

/**
 * Owner-only bounded import of uploaded Catalog Pack file contents (`manifest`, `js`, optional
 * `css` and `tokens`) into `catalogsParentDir/<slug>/` via `putInto` / `helperArgv`.
 */
export async function importDesignCatalogFiles(
	catalogsParentDir: string,
	scope: DesignScope,
	files: { manifest: string; js: string; css?: string; tokens?: string; slug?: string },
	slug?: string,
): Promise<A2UICatalogInfo> {
	if (!files || typeof files !== "object") {
		throw new Error("Catalog files object required.");
	}
	if (typeof files.manifest !== "string" || !files.manifest.trim()) {
		throw new Error("catalog.json manifest content is required.");
	}
	if (typeof files.js !== "string" || !files.js.trim()) {
		throw new Error("catalog.js content is required.");
	}

	const manifestBytes = Buffer.from(files.manifest, "utf8");
	if (manifestBytes.length > MAX_CATALOG_MANIFEST_BYTES) {
		throw new Error(`catalog.json exceeds maximum size (${MAX_CATALOG_MANIFEST_BYTES} bytes).`);
	}
	const manifest = parseCatalogManifest(files.manifest);

	const jsBytes = Buffer.from(files.js, "utf8");
	const cssBytes = typeof files.css === "string" && files.css.length > 0 ? Buffer.from(files.css, "utf8") : undefined;
	const tokensBytes =
		typeof files.tokens === "string" && files.tokens.length > 0 ? Buffer.from(files.tokens, "utf8") : undefined;

	if (tokensBytes) {
		try {
			JSON.parse(files.tokens!);
		} catch (err) {
			throw new Error(`Invalid tokens.json JSON: ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	const totalBytes = manifestBytes.length + jsBytes.length + (cssBytes?.length ?? 0) + (tokensBytes?.length ?? 0);
	if (totalBytes > MAX_CATALOG_BYTES) {
		throw new Error("Catalog pack exceeds the 50 MB limit.");
	}

	const targetSlug = deriveCatalogSlug(slug ?? files.slug, undefined, manifest.catalogId);
	return writeCatalogPack(catalogsParentDir, scope, targetSlug, {
		manifestBytes,
		jsBytes,
		...(cssBytes ? { cssBytes } : {}),
		...(tokensBytes ? { tokensBytes } : {}),
	});
}

/** Removes a catalog pack folder strictly inside `catalogsParentDir` via `removeAll`. */
export async function removeDesignCatalog(catalogsParentDir: string, slug: string): Promise<boolean> {
	const clean = cleanCatalogSlug(slug);
	if (!clean) throw new Error(`invalid catalog slug: ${slug}`);
	if (!fs.existsSync(catalogsParentDir)) return false;
	const base = realish(catalogsParentDir);
	const candidate = path.join(base, clean);
	let st: fs.Stats;
	try {
		st = fs.lstatSync(candidate);
	} catch {
		return false;
	}
	if (st.isSymbolicLink() || !st.isDirectory()) {
		throw new Error(`catalog "${clean}" is not a regular folder`);
	}
	const real = realish(candidate);
	if (!isInside(base, real) || real === base) {
		throw new Error("catalog path lies outside its catalogs folder");
	}
	await removeAll(base, [real]);
	return true;
}

/** Persists the ordered list of active A2UI `catalogId`s on a workspace's `workspace.json`. */
export async function setWorkspaceCatalogs(
	designsRoot: string,
	slug: string,
	catalogs: ReadonlyArray<string>,
): Promise<DesignWorkspaceInfo> {
	const cur = readDesignWorkspace(designsRoot, slug);
	if (!cur) throw new Error(`design workspace "${slug}" not found`);
	const clean = Array.isArray(catalogs) ? catalogs.filter((c): c is string => typeof c === "string") : [];
	return writeManifest(designsRoot, cur.slug, {
		name: cur.name,
		createdAt: cur.createdAt,
		updatedAt: Date.now(),
		...(cur.indexed ? { indexed: true } : {}),
		catalogs: clean,
		frames: cur.frames,
	});
}

/**
 * Reads an `.a2ui.jsonl` frame, reduces its surface state, resolves all needed catalog packs
 * (workspace active catalogs + surface `catalogId` + component `@catalogId` overrides), scopes each
 * `catalog.css` into `@layer a2ui-catalog-<slug>`, includes workspace `theme.css` when present, and
 * returns `{ unchanged: true, etag }` when the client already holds the current bundle.
 */
export function readDesignA2UIBundle(
	designsRoot: string,
	slug: string,
	file: string,
	agentDesignsRoot?: string,
	etag?: string,
): { unchanged: true; etag: string } | DesignA2UIBundle | undefined {
	const ws = readDesignWorkspace(designsRoot, slug);
	const dir = ws ? resolveWorkspaceDir(designsRoot, ws.slug) : undefined;
	if (!ws || !dir) return undefined;

	const clean = cleanDesignFile(file);
	if (!clean || !isDesignA2UIFile(clean)) return undefined;

	const full = realish(path.join(dir, clean));
	if (!isInside(dir, full)) return undefined;
	let source: string;
	try {
		source = readBoundedFile(full, MAX_EDIT).toString("utf8");
	} catch {
		return undefined;
	}

	const parsed = parseA2UIJsonl(source);
	const state = parsed.messages.length > 0 ? reduceA2UIMessages(parsed.messages) : undefined;

	const wantedIds = new Set<string>();
	for (const id of ws.catalogs ?? []) {
		if (id.trim()) wantedIds.add(id.trim());
	}
	if (state?.catalogId?.trim()) wantedIds.add(state.catalogId.trim());
	if (state) {
		for (const node of Object.values(state.components)) {
			const override = typeof node["@catalogId"] === "string" ? node["@catalogId"].trim() : "";
			if (override) wantedIds.add(override);
		}
	}

	const catalogs: DesignA2UIBundle["catalogs"] = [];
	const seenPacks = new Set<string>();
	const missingCatalogs: string[] = [];

	for (const id of wantedIds) {
		const pack = readDesignCatalogPack(dir, agentDesignsRoot, id);
		if (!pack) {
			missingCatalogs.push(id);
			continue;
		}
		const key = `${pack.info.scope}\0${pack.info.slug}`;
		if (seenPacks.has(key)) continue;
		seenPacks.add(key);
		const scopedCss = pack.css ? scopeCatalogCss(pack.css, pack.info.slug) : undefined;
		catalogs.push({
			catalogId: pack.info.catalogId,
			slug: pack.info.slug,
			scope: pack.info.scope,
			js: pack.js,
			...(scopedCss ? { css: scopedCss } : {}),
		});
	}

	let themeCss: string | undefined;
	const themePath = path.join(dir, "theme.css");
	try {
		const st = fs.lstatSync(themePath);
		if (st.isFile() && !st.isSymbolicLink()) {
			const realTheme = realish(themePath);
			if (isInside(dir, realTheme)) {
				themeCss = readBoundedFile(realTheme, MAX_EDIT).toString("utf8");
			}
		}
	} catch {
		themeCss = undefined;
	}

	const hash = crypto.createHash("sha256");
	hash.update(clean).update("\0").update(source).update("\0").update(themeCss ?? "").update("\0");
	for (const c of catalogs) {
		hash.update(c.catalogId).update("\0").update(c.slug).update("\0").update(c.scope).update("\0").update(c.js).update("\0").update(c.css ?? "").update("\0");
	}
	hash.update(missingCatalogs.join(","));
	const computedEtag = hash.digest("hex");

	if (etag && etag === computedEtag) {
		return { unchanged: true, etag: computedEtag };
	}

	return {
		file: clean,
		etag: computedEtag,
		source,
		...(state ? { state } : {}),
		catalogs,
		...(themeCss !== undefined ? { themeCss } : {}),
		...(missingCatalogs.length ? { missingCatalogs } : {}),
	};
}
