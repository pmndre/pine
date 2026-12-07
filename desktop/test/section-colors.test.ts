// Restraint and readability invariants for colored sidebar collapsibles (src/section-colors.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { agentSectionKey, clampSectionColor, groupSectionKey, hexToOklch, oklchToHex, SECTION_COLORS, sectionTintColors, sectionTintStyle } from "../src/section-colors.ts";

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
	const r = parseInt(hex.slice(1, 3), 16) / 255;
	const g = parseInt(hex.slice(3, 5), 16) / 255;
	const b = parseInt(hex.slice(5, 7), 16) / 255;
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};
const contrast = (a: string, b: string) => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};
const blendOver = (fg: string, bg: string, alpha: number): string => {
	const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
	const mix = (i: number) => Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha)).toString(16).padStart(2, "0");
	return `#${mix(1)}${mix(3)}${mix(5)}`;
};

test("clampSectionColor rejects invalid inputs, keeps presets exact, and tames extreme colors", () => {
	for (const bad of [undefined, null, "", "none", "red", "#fff", "#12345678", "rgb(0,0,0)", "javascript:alert(1)"]) {
		assert.equal(clampSectionColor(bad), undefined, `invalid value ${String(bad)} must return undefined`);
	}

	// Curated presets are already inside the safe OKLCH band and pass through unchanged.
	for (const preset of SECTION_COLORS) {
		assert.equal(clampSectionColor(preset.hex), preset.hex);
		assert.equal(clampSectionColor(preset.hex.toUpperCase()), preset.hex);
		const [L, C] = hexToOklch(preset.hex);
		assert.ok(L >= 0.55 && L <= 0.74, `preset ${preset.name} lightness ${L.toFixed(3)} out of calm band`);
		assert.ok(C <= 0.14, `preset ${preset.name} chroma ${C.toFixed(3)} too vivid`);
	}

	// Extreme / neon / pure black / pure white inputs are softened into the safe band.
	for (const crazy of ["#000000", "#ffffff", "#00ff00", "#ff00ff", "#ffff00", "#0000ff", "#ff0000", "#00ffff"]) {
		const safe = clampSectionColor(crazy);
		assert.ok(safe, `${crazy} should clamp to a valid hex`);
		assert.notEqual(safe, crazy, `extreme input ${crazy} must be softened`);
		const [L, C] = hexToOklch(safe);
		assert.ok(L >= 0.54 && L <= 0.74, `${crazy} -> ${safe} lightness ${L.toFixed(3)} out of safe range`);
		assert.ok(C <= 0.14, `${crazy} -> ${safe} chroma ${C.toFixed(3)} exceeds restraint cap`);
	}

	assert.equal(groupSectionKey("dev", "Okapi"), "dev:group:Okapi");
	assert.equal(agentSectionKey("dev"), "agent:dev");
});

test("sectionTintColors guarantees WCAG AA contrast on dark and light sidebars across all hues and extremes", () => {
	// Representative dark (pmndre + lighter slate dark) and light (clean white + cool grey) sidebar surfaces.
	const darkSidebars = ["#13151d", "#1b1e28", "#242734"];
	const lightSidebars = ["#ffffff", "#f4f5f7", "#eceff4"];

	const inputs = [
		...SECTION_COLORS.map((c) => c.hex),
		"#000000",
		"#ffffff",
		"#00ff00",
		"#ff00ff",
		"#ffff00",
		"#0000ff",
		"#ff0000",
		"#00ffff",
		// Full 360-degree sweep at maximum sRGB saturation.
		...Array.from({ length: 36 }, (_, i) => oklchToHex(0.65, 0.32, i * 10)),
	];

	for (const input of inputs) {
		const resolved = sectionTintColors(input);
		assert.ok(resolved, `expected resolved palette for ${input}`);
		const [, tintC] = hexToOklch(resolved.tint);
		assert.ok(tintC <= 0.14, `tint chroma for ${input} (${tintC.toFixed(3)}) must stay restrained`);

		for (const bg of darkSidebars) {
			const surface = blendOver(resolved.tint, bg, 0.08);
			const inkRatio = contrast(resolved.inkDark, surface);
			assert.ok(inkRatio >= 4.5, `dark ink ${resolved.inkDark} on ${surface} (from ${input} over ${bg}) contrast ${inkRatio.toFixed(2)} < 4.5`);
			// Standard sidebar row text (#9ca2c2) must also stay readable over the 8% wash.
			const rowRatio = contrast("#9ca2c2", surface);
			assert.ok(rowRatio >= 4.5, `dark row text on ${surface} (from ${input} over ${bg}) contrast ${rowRatio.toFixed(2)} < 4.5`);
		}

		for (const bg of lightSidebars) {
			const surface = blendOver(resolved.tint, bg, 0.07);
			const inkRatio = contrast(resolved.inkLight, surface);
			assert.ok(inkRatio >= 4.5, `light ink ${resolved.inkLight} on ${surface} (from ${input} over ${bg}) contrast ${inkRatio.toFixed(2)} < 4.5`);
			// Standard light sidebar row text (#3f4654) must also stay readable over the 7% wash.
			const rowRatio = contrast("#3f4654", surface);
			assert.ok(rowRatio >= 4.5, `light row text on ${surface} (from ${input} over ${bg}) contrast ${rowRatio.toFixed(2)} < 4.5`);
		}
	}

	const style = sectionTintStyle("#00ff00") as Record<string, string> | undefined;
	assert.ok(style);
	assert.match(style["--section-tint"], /^#[0-9a-f]{6}$/);
	assert.match(style["--section-ink-dark"], /^#[0-9a-f]{6}$/);
	assert.match(style["--section-ink-light"], /^#[0-9a-f]{6}$/);
	assert.equal(sectionTintStyle(undefined), undefined);
});
