#!/usr/bin/env node
// Clean 2D PR reel renderer (explicit option or Blender-free fallback).
//
// Reads <film-dir>/cuts.json and each shot's `shots/<name>/edit/%04d.png` frames, frames them
// onto a subtle dark studio backdrop (1280x720, 30 fps) with ffmpeg, and writes an H.264 MP4.
//
// Usage:
//   node .agents/skills/pr-reel/scripts/render-2d.mjs --film-dir reel/<slug> --out reel/<slug>/<slug>.mp4
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name, fallback = "") => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const filmDir = path.resolve(flag("film-dir", process.cwd()));
const outPath = path.resolve(flag("out", path.join(filmDir, `${path.basename(filmDir)}.mp4`)));
const width = Number(flag("width", "1280"));
const height = Number(flag("height", "720"));
const pad = Number(flag("pad", "32"));
const bg = flag("bg", "#0e1118");

const cutsPath = path.join(filmDir, "cuts.json");
if (!fs.existsSync(cutsPath)) {
	console.error(`Missing cuts.json in ${filmDir}`);
	process.exit(1);
}
const cuts = JSON.parse(fs.readFileSync(cutsPath, "utf8"));
const fps = Number(cuts.fps ?? 30);
const shots = Array.isArray(cuts.shots) ? cuts.shots : [];
if (shots.length === 0) {
	console.error("cuts.json has no shots.");
	process.exit(1);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-reel-2d-"));
try {
	const clips = [];
	const innerW = width - pad * 2;
	const innerH = height - pad * 2;
	const filter = [
		`scale=${innerW}:${innerH}:force_original_aspect_ratio=decrease:flags=lanczos`,
		`pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bg}`,
		"setsar=1",
		"format=yuv420p",
	].join(",");

	for (const shot of shots) {
		const editDir = path.join(filmDir, "shots", shot.name, "edit");
		const expected = Number(shot.frames);
		const first = path.join(editDir, "0001.png");
		if (!fs.existsSync(first)) {
			throw new Error(`Shot "${shot.name}" missing ${first}`);
		}
		const clip = path.join(tmpDir, `${shot.name}.mp4`);
		execFileSync(
			"ffmpeg",
			[
				"-y",
				"-framerate",
				String(fps),
				"-i",
				path.join(editDir, "%04d.png"),
				"-frames:v",
				String(expected),
				"-vf",
				filter,
				"-c:v",
				"libx264",
				"-pix_fmt",
				"yuv420p",
				"-crf",
				"18",
				"-preset",
				"medium",
				"-an",
				clip,
			],
			{ stdio: "inherit" },
		);
		clips.push(clip);
	}

	const listFile = path.join(tmpDir, "concat.txt");
	fs.writeFileSync(listFile, clips.map((c) => `file '${c.replace(/'/g, "'\\''")}'`).join("\n") + "\n");
	fs.mkdirSync(path.dirname(outPath), { recursive: true });
	execFileSync(
		"ffmpeg",
		["-y", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-movflags", "+faststart", outPath],
		{ stdio: "inherit" },
	);
	console.log(`Rendered 2D reel -> ${outPath}`);
} finally {
	fs.rmSync(tmpDir, { recursive: true, force: true });
}
