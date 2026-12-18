#!/usr/bin/env node
// Resolves an art direction (--da <slug|path>) into an end-to-end 3D + 2D reel
// configuration: device-reel brief fields (`engine`, `look`), `REEL_LOOKS` search
// path for `<look>.md`, render sample targets, compile-release defaults, and sound kit.
//
// Usage:
//   node .agents/skills/pr-reel/scripts/resolve-da.mjs --list [--brand-dir <dir>]
//   node .agents/skills/pr-reel/scripts/resolve-da.mjs --da sculptural-basalt [--brand-dir <dir>]
//   node .agents/skills/pr-reel/scripts/resolve-da.mjs --da sculptural-basalt --apply-brief reel/pr-580/brief.json
//   node .agents/skills/pr-reel/scripts/resolve-da.mjs --da sculptural-basalt --render-wallpaper assets/wallpaper.png [--width 2560 --height 1600 --samples 32]
//   eval "$(node .agents/skills/pr-reel/scripts/resolve-da.mjs --da sculptural-basalt --env)"

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listArtDirections, resolveArtDirection } from "./compile-release.mjs";

const __filename = fileURLToPath(import.meta.url);

function shellQuote(value) {
	return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function buildReelLooksEnv(daDir, existing = process.env.REEL_LOOKS || "") {
	const parts = existing
		.split(path.delimiter)
		.map((s) => s.trim())
		.filter(Boolean)
		.filter((s) => path.resolve(s) !== path.resolve(daDir));
	return [daDir, ...parts].join(path.delimiter);
}

/**
 * Resolves a DA into a complete 3D (`device-reel`) + 2D (`compile-release`) runtime bundle.
 */
export function resolveDaBundle(daSpec, { brandDir = process.env.PINE_BRAND_DIR || null, existingReelLooks = process.env.REEL_LOOKS || "" } = {}) {
	const da = resolveArtDirection(daSpec, { brandDir });
	if (!da) {
		throw new Error("--da <slug|path> is required");
	}
	const reelLooksDir = da.lookFile ? da.dir : null;
	const reelLooksEnv = reelLooksDir ? buildReelLooksEnv(reelLooksDir, existingReelLooks) : existingReelLooks;
	return {
		slug: da.slug,
		name: da.name,
		summary: da.summary,
		source: da.source,
		dir: da.dir,
		polarity: da.polarity,
		stylesheet: da.cssPath,
		cardRenderer: da.rendererPath,
		look: da.look,
		lookFile: da.lookFile,
		studioModule: da.studioModule,
		wallpaper: da.wallpaper || null,
		reelLooksDir,
		reelLooksEnv,
		engine: da.engine,
		samples: da.samples,
		soundKit: da.soundKit,
		briefPatch: {
			...(da.engine ? { engine: { ...da.engine } } : {}),
			...(da.look ? { look: da.look } : {}),
		},
		compileDefaults: {
			da: da.slug,
			theme: da.polarity === "dark" || da.polarity === "light" ? da.polarity : "auto",
			palette: da.palette || "auto",
			harmony: da.harmony || "auto",
			brandMode: da.brandMode || "harmonized",
			transition: da.defaultTransition || "fade",
			look: da.look,
			bgDark: da.bgDark,
			bgLight: da.bgLight,
		},
	};
}

/**
 * Applies a resolved DA's `engine`, `look`, and desktop `wallpaper` onto an existing
 * `device-reel` `brief.json`. Full-screen mobile app shots (`"the app"`, `"full screen"`)
 * keep their wallpaper untouched.
 */
export function applyDaToBrief(briefPath, daSpec, opts = {}) {
	const bundle = resolveDaBundle(daSpec, opts);
	const resolvedBrief = path.resolve(briefPath);
	const brief = JSON.parse(fs.readFileSync(resolvedBrief, "utf8"));
	if (bundle.briefPatch.engine) {
		brief.engine = { ...bundle.briefPatch.engine };
	}
	if (bundle.briefPatch.look) {
		brief.look = bundle.briefPatch.look;
	}
	if (bundle.wallpaper?.description && Array.isArray(brief.devices)) {
		for (const dev of brief.devices) {
			if (!dev || typeof dev !== "object") continue;
			const cur = String(dev.wallpaper || "").trim();
			if (/(?:full[\s-]?screen|the app)/i.test(cur)) continue;
			dev.wallpaper = bundle.wallpaper.description;
		}
	}
	fs.writeFileSync(resolvedBrief, `${JSON.stringify(brief, null, 2)}\n`, "utf8");
	return { briefPath: resolvedBrief, brief, bundle };
}

function findBlenderBinary() {
	const candidates = [
		process.env.BLENDER_BIN,
		"/Applications/Blender.app/Contents/MacOS/Blender",
		"blender",
	].filter(Boolean);
	for (const candidate of candidates) {
		if (candidate.includes(path.sep)) {
			if (fs.existsSync(candidate)) return candidate;
			continue;
		}
		try {
			const resolved = execFileSync("which", [candidate], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
			if (resolved) return resolved;
		} catch {
			// not on PATH
		}
	}
	return null;
}

/**
 * Renders a DA-harmonized desktop wallpaper PNG (`outPath`). Uses the direction's
 * Cycles `render-card.py` (`template: "wallpaper"`) when configured and Blender is
 * available, otherwise writes a clean matte color PNG matching `wallpaper.color`.
 */
export function renderDaWallpaper(
	outPath,
	daSpec,
	{ width = 2560, height = 1600, samples = null, brandDir = process.env.PINE_BRAND_DIR || null } = {},
) {
	const bundle = resolveDaBundle(daSpec, { brandDir });
	const resolvedOut = path.resolve(outPath);
	fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });

	const rendererPath = bundle.wallpaper?.rendererPath || null;
	const blender = rendererPath ? findBlenderBinary() : null;

	if (rendererPath && blender) {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-da-wallpaper-"));
		try {
			const jobsPath = path.join(tmpDir, "jobs.json");
			const payload = {
				width: Number(width),
				height: Number(height),
				brandDir: brandDir || null,
				polarity: bundle.polarity === "light" ? "light" : "dark",
				...(samples != null ? { samples: Number(samples) } : {}),
				jobs: [{ template: "wallpaper", params: {}, outPath: resolvedOut }],
			};
			fs.writeFileSync(jobsPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
			execFileSync(blender, ["-b", "--python-exit-code", "1", "--python", rendererPath, "--", "--jobs", jobsPath], {
				stdio: ["ignore", "pipe", "pipe"],
				env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
				timeout: 240_000,
			});
			if (fs.existsSync(resolvedOut)) {
				return { outPath: resolvedOut, renderer: "blender", width: Number(width), height: Number(height), bundle };
			}
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	}

	const hex = bundle.wallpaper?.color || bundle.compileDefaults.bgDark || "#1b1e28";
	execFileSync(
		"ffmpeg",
		[
			"-y",
			"-loglevel",
			"error",
			"-f",
			"lavfi",
			"-i",
			`color=c=${hex}:s=${Number(width)}x${Number(height)}:d=1`,
			"-frames:v",
			"1",
			resolvedOut,
		],
		{ stdio: ["ignore", "pipe", "pipe"] },
	);
	return { outPath: resolvedOut, renderer: "solid-fallback", color: hex, width: Number(width), height: Number(height), bundle };
}

/**
 * Formats POSIX shell `export` lines wiring `REEL_LOOKS` and `PINE_DA*` for `device-reel` + `pr-reel`.
 */
export function formatDaEnv(bundle) {
	const lines = [
		`export PINE_DA=${shellQuote(bundle.slug)}`,
		`export PINE_DA_DIR=${shellQuote(bundle.dir)}`,
	];
	if (bundle.reelLooksDir) {
		lines.push(`export REEL_LOOKS=${shellQuote(bundle.reelLooksEnv)}`);
	}
	if (bundle.look) lines.push(`export PINE_DA_LOOK=${shellQuote(bundle.look)}`);
	if (bundle.lookFile) lines.push(`export PINE_DA_LOOK_FILE=${shellQuote(bundle.lookFile)}`);
	if (bundle.studioModule) lines.push(`export PINE_DA_STUDIO_MODULE=${shellQuote(bundle.studioModule)}`);
	if (bundle.cardRenderer) lines.push(`export PINE_DA_CARD_RENDERER=${shellQuote(bundle.cardRenderer)}`);
	if (bundle.wallpaper?.description) lines.push(`export PINE_DA_WALLPAPER=${shellQuote(bundle.wallpaper.description)}`);
	if (bundle.wallpaper?.color) lines.push(`export PINE_DA_WALLPAPER_COLOR=${shellQuote(bundle.wallpaper.color)}`);
	if (bundle.engine?.draft) lines.push(`export PINE_DA_ENGINE_DRAFT=${shellQuote(bundle.engine.draft)}`);
	if (bundle.engine?.final) lines.push(`export PINE_DA_ENGINE_FINAL=${shellQuote(bundle.engine.final)}`);
	if (bundle.samples?.draft) lines.push(`export PINE_DA_SAMPLES_DRAFT=${shellQuote(bundle.samples.draft)}`);
	if (bundle.samples?.test) lines.push(`export PINE_DA_SAMPLES_TEST=${shellQuote(bundle.samples.test)}`);
	if (bundle.samples?.final) lines.push(`export PINE_DA_SAMPLES_FINAL=${shellQuote(bundle.samples.final)}`);
	return `${lines.join("\n")}\n`;
}

function argValue(args, name) {
	const i = args.indexOf(name);
	return i !== -1 && i + 1 < args.length ? args[i + 1] : null;
}

const HELP = `Usage:
  resolve-da.mjs --list [--brand-dir <dir>]
  resolve-da.mjs --da <slug|path> [--brand-dir <dir>] [--apply-brief <brief.json>] [--env]
  resolve-da.mjs --da <slug|path> --render-wallpaper <out.png> [--width 2560 --height 1600 --samples 32]

Resolves a Poimandre art direction into end-to-end 3D (device-reel engine/look/samples/wallpaper/REEL_LOOKS)
and 2D (compile-release cards/palette/transition) settings.`;

function runCli() {
	const args = process.argv.slice(2);
	if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
		console.log(HELP);
		return;
	}
	const brandDir = argValue(args, "--brand-dir") ?? process.env.PINE_BRAND_DIR ?? null;
	if (args.includes("--list")) {
		for (const item of listArtDirections({ brandDir })) {
			const eng = item.engine ? `${item.engine.draft}/${item.engine.final}` : "-";
			console.log(
				`${item.slug}\t[${item.source}] polarity=${item.polarity} engine=${eng} look=${item.look || "-"} palette=${item.palette || "auto"} transition=${item.defaultTransition || "fade"}\t${item.summary}`,
			);
		}
		return;
	}
	const daSpec = argValue(args, "--da") ?? argValue(args, "--direction");
	if (!daSpec) {
		throw new Error("--da <slug|path> is required (or pass --list)");
	}
	const renderWallpaperPath = argValue(args, "--render-wallpaper");
	if (renderWallpaperPath) {
		const width = Number(argValue(args, "--width") || 2560);
		const height = Number(argValue(args, "--height") || 1600);
		const samplesRaw = argValue(args, "--samples");
		const samples = samplesRaw != null ? Number(samplesRaw) : null;
		const res = renderDaWallpaper(renderWallpaperPath, daSpec, { width, height, samples, brandDir });
		console.log(JSON.stringify({ outPath: res.outPath, renderer: res.renderer, width: res.width, height: res.height, da: res.bundle.slug }, null, 2));
		return;
	}

	const briefPath = argValue(args, "--apply-brief");
	const bundle = briefPath
		? applyDaToBrief(briefPath, daSpec, { brandDir }).bundle
		: resolveDaBundle(daSpec, { brandDir });

	if (args.includes("--env")) {
		process.stdout.write(formatDaEnv(bundle));
		return;
	}
	console.log(JSON.stringify(bundle, null, 2));
}

const isDirectMain =
	process.argv[1] &&
	fs.existsSync(process.argv[1]) &&
	fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);

if (isDirectMain) {
	try {
		runCli();
	} catch (err) {
		console.error(err?.message || String(err));
		process.exit(1);
	}
}
