// Renders a standalone HTML design artboard offline to PDF or PNG via the `mcp/design-export`
// helper program (Playwright headless Chromium with all network connections refused).
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EXT, PINE_ROOT } from "./config.ts";
import { type DesignA2UIBundle, isDesignA2UIFile } from "./design.ts";
import { readDesignA2UIBundle } from "./design-store.ts";
import { errText } from "./util.ts";

export type DesignExportFormat = "pdf" | "png";

export const isDesignExportFormat = (v: unknown): v is DesignExportFormat => v === "pdf" || v === "png";

export interface DesignExportResult {
	name: string;
	mime: string;
	bytes: Buffer;
}

const EXPORT_TIMEOUT = 30_000;
const EXPORT_ANSWER = 64 * 1024;
const MAX_EXPORT_BYTES = 50 * 1024 * 1024;
const EXPORT_AT_ONCE = 2;

/**
 * For tests: a program that speaks the one-line JSON protocol of `mcp/design-export.ts` in its
 * place, plus a shorter timeout, so unit tests run without launching a real browser.
 */
export const designExporting: { program?: string[]; timeoutMs?: number } = {};

let exportBusy = 0;
const exportQueue: Array<() => void> = [];

function exportTurn(signal?: AbortSignal): Promise<() => void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) return reject(new Error("stopped"));
		const go = () => {
			signal?.removeEventListener("abort", cancel);
			exportBusy++;
			let released = false;
			resolve(() => {
				if (released) return;
				released = true;
				exportBusy--;
				exportQueue.shift()?.();
			});
		};
		const cancel = () => {
			const idx = exportQueue.indexOf(go);
			if (idx >= 0) exportQueue.splice(idx, 1);
			reject(new Error("stopped"));
		};
		if (exportBusy < EXPORT_AT_ONCE) return go();
		exportQueue.push(go);
		signal?.addEventListener("abort", cancel, { once: true });
	});
}

/** Builds the safe output filename (`flyer.html` / `screen.a2ui.jsonl` -> `flyer.pdf` / `screen.png`). */
export function exportFileName(file: string, format: DesignExportFormat): string {
	const base = path.posix.basename(file.replace(/\\/g, "/")).replace(/[\0-\x1f\x7f]/g, "").trim();
	const stem = base.replace(/(?:\.a2ui\.jsonl|\.html?)$/i, "").replace(/^\.+$/, "") || "design";
	return `${stem}.${format}`;
}

const escapeHtmlAttr = (raw: string): string =>
	raw.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escapeStyleCss = (css: string): string => css.replace(/<\/style/gi, "<\\/style");

const escapeInlineScript = (js: string): string => js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");

const serializeJsonForScript = (value: unknown): string =>
	JSON.stringify(value)
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");

/**
 * Builds a self-contained offline HTML document that mounts an A2UI surface bundle using inline
 * catalog stylesheets, workspace `theme.css`, inline catalog JS bundles, and a boot script.
 */
export function buildA2UIExportHtml(bundle: DesignA2UIBundle): string {
	const styleBlocks: string[] = [
		"\t<style id=\"pine-a2ui-base\">html, body { margin: 0; padding: 0; min-height: 100%; }</style>",
	];
	for (const cat of bundle.catalogs) {
		if (!cat.css?.trim()) continue;
		styleBlocks.push(`\t<style data-pine-a2ui-catalog="${escapeHtmlAttr(cat.slug)}">\n${escapeStyleCss(cat.css)}\n\t</style>`);
	}
	if (bundle.themeCss?.trim()) {
		styleBlocks.push(`\t<style id="pine-design-theme">\n${escapeStyleCss(bundle.themeCss)}\n\t</style>`);
	}

	const catalogScripts = bundle.catalogs.map(
		(cat) => `\t<script data-pine-a2ui-catalog="${escapeHtmlAttr(cat.slug)}">\n${escapeInlineScript(cat.js)}\n\t</script>`,
	);

	const payload = serializeJsonForScript({
		state: bundle.state ?? null,
		missingCatalogs: bundle.missingCatalogs ?? [],
	});

	const bootScript = `\t<script>
(function () {
	var payload = ${payload};
	var root = document.getElementById("pine-a2ui-root");
	if (!root) return;
	function showDiagnostic(heading, detail) {
		var box = document.createElement("div");
		box.style.cssText = "margin:16px;padding:14px 16px;border-radius:10px;border:1px dashed var(--border,#3f3f46);background:var(--card,#18181b);color:var(--foreground,#f4f4f5);font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;font-size:13px;line-height:1.5;";
		var t = document.createElement("div");
		t.style.cssText = "font-weight:600;margin-bottom:4px;";
		t.textContent = heading;
		var d = document.createElement("div");
		d.style.cssText = "color:var(--muted-foreground,#a1a1aa);";
		d.textContent = detail;
		box.appendChild(t);
		box.appendChild(d);
		root.replaceChildren(box);
	}
	var state = payload.state;
	if (!state || state.deleted) {
		showDiagnostic("Empty A2UI frame", "No active A2UI surface state found.");
		return;
	}
	var registry = globalThis.__PINE_A2UI_CATALOGS__ || {};
	function renderExternal(container, args) {
		var extId = args && args.catalogId;
		var extRootId = (args && (args.rootId || args.nodeId)) || "";
		var extAdapter = extId ? registry[extId] : undefined;
		if (!extAdapter) {
			var note = document.createElement("div");
			note.style.cssText = "padding:8px 10px;border:1px dashed var(--border,#3f3f46);border-radius:8px;font-size:12px;color:var(--muted-foreground,#a1a1aa);";
			note.textContent = "Missing catalog: " + String(extId || "unknown");
			container.replaceChildren(note);
			return undefined;
		}
		var sub = extAdapter.mount(container, {
			surfaceId: (args && args.surfaceId) || state.surfaceId,
			catalogId: extId,
			rootId: extRootId,
			components: (args && args.components) || state.components,
			dataModel: (args && args.dataModel) || state.dataModel,
			renderExternal: renderExternal
		});
		return {
			update: function (next) {
				if (!sub || typeof sub.update !== "function") return;
				sub.update({
					rootId: (next && (next.rootId || next.nodeId)) || extRootId,
					components: (next && next.components) || state.components,
					dataModel: (next && next.dataModel) || state.dataModel
				});
			},
			unmount: function () {
				if (sub && typeof sub.unmount === "function") sub.unmount();
			}
		};
	}
	var adapter = registry[state.catalogId];
	if (!adapter || typeof adapter.mount !== "function") {
		showDiagnostic(
			"A2UI catalog not loaded: " + String(state.catalogId || "unknown"),
			payload.missingCatalogs.length ? "Missing: " + payload.missingCatalogs.join(", ") : "Catalog bundle is unavailable."
		);
		return;
	}
	adapter.mount(root, {
		surfaceId: state.surfaceId,
		catalogId: state.catalogId,
		rootId: state.rootId,
		components: state.components,
		dataModel: state.dataModel,
		renderExternal: renderExternal
	});
})();
	</script>`;

	return [
		"<!doctype html>",
		'<html lang="en">',
		"<head>",
		'\t<meta charset="utf-8" />',
		'\t<meta name="viewport" content="width=device-width, initial-scale=1" />',
		...styleBlocks,
		"</head>",
		"<body>",
		'\t<div id="pine-a2ui-root" class="min-h-full w-full bg-background text-foreground"></div>',
		...catalogScripts,
		bootScript,
		"</body>",
		"</html>",
		"",
	].join("\n");
}

/** Renders an `.a2ui.jsonl` frame offline to PDF or PNG bytes via the isolated Chromium export pipeline. */
export async function renderDesignA2UIExport(opts: {
	designsRoot: string;
	slug: string;
	file: string;
	format: DesignExportFormat;
	agentDesignsRoot?: string;
	width?: number;
	height?: number;
	scale?: number;
	tmpDir?: string;
	signal?: AbortSignal;
}): Promise<DesignExportResult | undefined> {
	if (!isDesignA2UIFile(opts.file)) return undefined;
	return renderDesignExport({
		signal: opts.signal,
		prepare() {
			const bundle = readDesignA2UIBundle(opts.designsRoot, opts.slug, opts.file, opts.agentDesignsRoot);
			if (!bundle || "unchanged" in bundle) return undefined;
			const width =
				opts.width && Number.isFinite(opts.width) && opts.width > 0
					? opts.width
					: bundle.state?.width ?? 1280;
			const height =
				opts.height && Number.isFinite(opts.height) && opts.height > 0
					? opts.height
					: bundle.state?.height ?? 900;
			return {
				html: buildA2UIExportHtml(bundle),
				fileName: bundle.file,
				format: opts.format,
				width,
				height,
				scale: opts.scale,
				tmpDir: opts.tmpDir,
			};
		},
	});
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function runExportHelper(
	job: { input: string; output: string; format: DesignExportFormat; width: number; height: number; scale: number },
	scratch: string,
	signal?: AbortSignal,
): Promise<void> {
	const limit = designExporting.timeoutMs ?? EXPORT_TIMEOUT;
	const program = designExporting.program ?? [process.execPath, path.join(PINE_ROOT, "mcp", `design-export${EXT}`)];
	return new Promise((resolve, reject) => {
		if (signal?.aborted) return reject(new Error("stopped"));
		// Pass only the minimal environment Chromium needs to start — never daemon secrets.
		const env: Record<string, string> = { TMPDIR: scratch };
		const keep = [
			"HOME",
			"PATH",
			"PLAYWRIGHT_BROWSERS_PATH",
			...(process.platform === "win32" ? ["SystemRoot", "windir", "PATHEXT", "USERPROFILE", "LOCALAPPDATA", "APPDATA"] : []),
		];
		for (const k of keep) if (process.env[k]) env[k] = process.env[k]!;
		if (process.platform === "win32") env.TEMP = env.TMP = scratch;

		const child = spawn(program[0], program.slice(1), {
			cwd: scratch,
			env,
			stdio: ["pipe", "pipe", "ignore"],
			detached: true,
			windowsHide: true,
		});
		let out = Buffer.alloc(0);
		let failure: Error | undefined;
		let hard: NodeJS.Timeout | undefined;

		const group = (sig: NodeJS.Signals) => {
			if (process.platform === "win32") {
				if (child.pid) {
					execFile(
						path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"),
						["/PID", String(child.pid), "/T", ...(sig === "SIGKILL" ? ["/F"] : [])],
						{ windowsHide: true },
						() => {},
					);
				}
				return;
			}
			try {
				process.kill(-child.pid!, sig);
			} catch {
				// already gone
			}
		};

		const end = (why: Error) => {
			failure ??= why;
			if (hard || !child.pid) return;
			group("SIGTERM");
			hard = setTimeout(() => group("SIGKILL"), 1000);
		};

		const timer = setTimeout(
			() => end(new Error(`design export did not finish within ${Math.round(limit / 100) / 10} s`)),
			limit + Math.min(3000, limit),
		);
		const stopped = () => end(new Error("stopped"));
		signal?.addEventListener("abort", stopped, { once: true });

		const settle = () => {
			clearTimeout(timer);
			clearTimeout(hard);
			signal?.removeEventListener("abort", stopped);
			if (hard) group("SIGKILL");
			if (failure) return reject(failure);
			let answer: any;
			try {
				answer = JSON.parse(out.toString("utf8").split("\n")[0]);
			} catch {
				// invalid JSON
			}
			if (!answer || typeof answer !== "object" || Array.isArray(answer)) {
				return reject(new Error(out.length ? "the browser gave an answer that cannot be read" : "the browser ended without an answer"));
			}
			if (answer.ok !== true) {
				const msg = typeof answer.error === "string" && answer.error.trim() ? answer.error.replace(/\s+/g, " ").trim().slice(0, 300) : "design export failed";
				return reject(new Error(msg));
			}
			resolve();
		};

		child.stdout.on("data", (d: Buffer) => {
			if (failure) return;
			out = Buffer.concat([out, d]);
			if (out.length > EXPORT_ANSWER) end(new Error("the browser answered with more than expected"));
		});
		child.stdin.on("error", () => {});
		child.on("error", (e) => {
			failure ??= new Error(`pine's browser could not be started (${errText(e)})`);
		});
		// Node also emits close after a failed spawn.
		child.once("close", settle);
		child.stdin.end(`${JSON.stringify({ ...job, timeout: limit })}\n`);
	});
}

interface ExportOptions {
	html: string;
	fileName: string;
	format: DesignExportFormat;
	width: number;
	height: number;
	scale?: number;
	tmpDir?: string;
}

/** Queue workspace exports before inlining their assets, not after allocating a whole document per waiter. */
type ExportRequest = (ExportOptions | { prepare: () => ExportOptions | undefined }) & { signal?: AbortSignal };

/** Renders standalone HTML into PDF or PNG bytes using an isolated offline headless browser. */
export function renderDesignExport(request: ExportOptions & { signal?: AbortSignal }): Promise<DesignExportResult>;
export function renderDesignExport(request: ExportRequest): Promise<DesignExportResult | undefined>;
export async function renderDesignExport(request: ExportRequest): Promise<DesignExportResult | undefined> {
	const release = await exportTurn(request.signal);
	let scratch: string | undefined;
	try {
		if (request.signal?.aborted) throw new Error("stopped");
		const opts = "prepare" in request ? request.prepare() : request;
		if (!opts) return undefined;
		const parent = opts.tmpDir ?? os.tmpdir();
		fs.mkdirSync(parent, { recursive: true });
		scratch = fs.mkdtempSync(path.join(fs.realpathSync(parent), "pine-design-export-"));
		const input = path.join(scratch, "input.html");
		const output = path.join(scratch, `output.${opts.format}`);
		const width = clamp(Math.round(opts.width || 1280), 64, 10_000);
		const height = clamp(Math.round(opts.height || 900), 64, 10_000);
		const scale = clamp(Number(opts.scale) || 2, 1, 4);
		fs.writeFileSync(input, opts.html, "utf8");
		await runExportHelper({ input, output, format: opts.format, width, height, scale }, scratch, request.signal);
		let st: fs.Stats;
		try {
			st = fs.lstatSync(output);
		} catch {
			throw new Error("design export produced no output file");
		}
		if (!st.isFile() || st.size === 0) throw new Error("design export produced an empty file");
		if (st.size > MAX_EXPORT_BYTES) throw new Error(`exported ${opts.format.toUpperCase()} is too large (${Math.round(st.size / (1024 * 1024))} MB)`);
		const bytes = fs.readFileSync(output);
		return {
			name: exportFileName(opts.fileName, opts.format),
			mime: opts.format === "pdf" ? "application/pdf" : "image/png",
			bytes,
		};
	} finally {
		release();
		if (scratch) await fs.promises.rm(scratch, { recursive: true, force: true, maxRetries: 3 });
	}
}
