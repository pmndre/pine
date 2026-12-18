#!/usr/bin/env node
// Resolves an art direction (--da <slug|path>) into an end-to-end 3D + 2D reel
// configuration: device-reel brief fields (`engine`, `look`), `REEL_LOOKS` search
// path for `<look>.md`, render sample targets, compile-release defaults, and sound kit.
//
// Usage:
//   node .agents/skills/pr-reel/scripts/resolve-da.mjs --list [--brand-dir <dir>]
//   node .agents/skills/pr-reel/scripts/resolve-da.mjs --da sculptural-basalt [--brand-dir <dir>]
//   node .agents/skills/pr-reel/scripts/resolve-da.mjs --da sculptural-basalt --apply-brief reel/pr-580/brief.json
//   eval "$(node .agents/skills/pr-reel/scripts/resolve-da.mjs --da sculptural-basalt --env)"

import fs from "node:fs";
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
 * Applies a resolved DA's `engine` and `look` onto an existing `device-reel` `brief.json`.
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
	fs.writeFileSync(resolvedBrief, `${JSON.stringify(brief, null, 2)}\n`, "utf8");
	return { briefPath: resolvedBrief, brief, bundle };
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

Resolves a Poimandre art direction into end-to-end 3D (device-reel engine/look/samples/REEL_LOOKS)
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
