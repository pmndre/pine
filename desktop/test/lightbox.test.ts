import assert from "node:assert/strict";
import { test } from "node:test";
import {
	annotatedFilename,
	arrowHeadPoints,
	clampPointToImage,
	DOUBLE_TAP_ZOOM,
	isMeaningfulAnnotation,
	lightboxZoomBounds,
	normalizeRect,
	strokeWidthForImage,
	toggleRelZoom,
	ZOOM_STEPS,
} from "../src/lib/lightbox.ts";
import { stepZoom } from "../src/lib/pan-zoom.ts";

test("lightboxZoomBounds supports 50% zoom-out and at least 6x fit or 4x native zoom-in", () => {
	const wideMobile = lightboxZoomBounds(0.15);
	assert.ok(Math.abs(wideMobile.min - 0.075) < 1e-6);
	assert.equal(wideMobile.max, 4);

	const smallDesktop = lightboxZoomBounds(1);
	assert.equal(smallDesktop.min, 0.5);
	assert.equal(smallDesktop.max, 6);
});

test("toggleRelZoom switches between 1x fit and zoomed-in", () => {
	assert.equal(toggleRelZoom(1), DOUBLE_TAP_ZOOM);
	assert.equal(toggleRelZoom(0.75), DOUBLE_TAP_ZOOM);
	assert.equal(toggleRelZoom(1.5), 1);
	assert.equal(toggleRelZoom(DOUBLE_TAP_ZOOM), 1);
	assert.equal(stepZoom(1.73, ZOOM_STEPS, "in"), 2);
	assert.equal(stepZoom(1.73, ZOOM_STEPS, "out"), 1.5);
});

test("annotation geometry helpers normalize rectangles, clamp coordinates, and size strokes", () => {
	assert.deepEqual(normalizeRect({ x: 300, y: 200 }, { x: 100, y: 50 }), { x: 100, y: 50, width: 200, height: 150 });
	assert.deepEqual(clampPointToImage({ x: -12, y: 950 }, { width: 800, height: 600 }), { x: 0, y: 600 });

	// Wide Retina screenshot fitted at 0.15x needs thicker native-pixel stroke (~20px) so it reads ~3px on screen.
	const wideStroke = strokeWidthForImage({ width: 2400, height: 900 }, 0.15);
	assert.ok(wideStroke >= 18 && wideStroke <= 22);

	// Small 220×160 image at 1x stays crisp at ~3px.
	assert.equal(strokeWidthForImage({ width: 220, height: 160 }, 1), 3);

	// Horizontal arrow pointing right has symmetric arrowhead wings behind the tip.
	const [left, right] = arrowHeadPoints(0, 100, 100, 100, 4);
	assert.ok(left.x < 100 && right.x < 100);
	assert.ok(Math.abs(left.x - right.x) < 1e-6);
	assert.ok(Math.abs((left.y + right.y) / 2 - 100) < 1e-6);
});

test("isMeaningfulAnnotation filters accidental tiny clicks and accepts real shapes", () => {
	assert.equal(isMeaningfulAnnotation({ kind: "rect", color: "#ef4444", strokeWidth: 3, x: 10, y: 10, width: 1, height: 2 }), false);
	assert.equal(isMeaningfulAnnotation({ kind: "rect", color: "#ef4444", strokeWidth: 3, x: 10, y: 10, width: 20, height: 10 }), true);
	assert.equal(isMeaningfulAnnotation({ kind: "arrow", color: "#ef4444", strokeWidth: 3, x1: 5, y1: 5, x2: 6, y2: 6 }), false);
	assert.equal(isMeaningfulAnnotation({ kind: "arrow", color: "#ef4444", strokeWidth: 3, x1: 5, y1: 5, x2: 40, y2: 20 }), true);
	assert.equal(isMeaningfulAnnotation({ kind: "draw", color: "#ef4444", strokeWidth: 3, points: [{ x: 1, y: 1 }] }), false);
	assert.equal(
		isMeaningfulAnnotation({
			kind: "draw",
			color: "#ef4444",
			strokeWidth: 3,
			points: [
				{ x: 0, y: 0 },
				{ x: 10, y: 10 },
			],
		}),
		true,
	);
});

test("annotatedFilename produces safe PNG names", () => {
	assert.equal(annotatedFilename("Changes panel — 3 states.png"), "changes-panel-3-states-annotated.png");
	assert.equal(annotatedFilename(""), "image-annotated.png");
	assert.equal(annotatedFilename(undefined), "image-annotated.png");
});
