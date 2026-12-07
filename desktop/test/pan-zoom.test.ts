import assert from "node:assert/strict";
import { test } from "node:test";
import {
	clampCameraToBounds,
	clampZoom,
	fitCameraToRect,
	normalizeWheel,
	panCamera,
	resolveWheelGesture,
	stepZoom,
	viewportToWorld,
	worldToViewport,
	zoomCameraAt,
} from "../src/lib/pan-zoom.ts";

test("clampZoom enforces bounds and recovers from non-finite values", () => {
	assert.equal(clampZoom(0.01, { min: 0.1, max: 4 }), 0.1);
	assert.equal(clampZoom(12, { min: 0.1, max: 4 }), 4);
	assert.equal(clampZoom(1.75, { min: 0.1, max: 4 }), 1.75);
	assert.equal(clampZoom(Number.NaN, { min: 0.1, max: 4 }), 1);
	assert.equal(clampZoom(Number.POSITIVE_INFINITY, { min: 2, max: 4 }), 2);
});

test("zoomCameraAt preserves the focal point in both viewport and world spaces", () => {
	const bounds = { min: 0.1, max: 6 };
	const cam = { x: 40, y: -20, zoom: 1.5 };

	// Viewport-space zoom: the world point under screen (240, 180) must stay under (240, 180).
	const focalScreen = { x: 240, y: 180 };
	const worldBefore = viewportToWorld(cam, focalScreen);
	const zoomedVp = zoomCameraAt(cam, 2, { ...focalScreen, space: "viewport" }, bounds);
	const screenAfter = worldToViewport(zoomedVp, worldBefore);
	assert.ok(Math.abs(screenAfter.x - focalScreen.x) < 1e-6);
	assert.ok(Math.abs(screenAfter.y - focalScreen.y) < 1e-6);

	// World-space zoom: the screen coordinate of world point (100, 60) must remain unchanged.
	const focalWorld = { x: 100, y: 60 };
	const screenBefore = worldToViewport(cam, focalWorld);
	const zoomedWorld = zoomCameraAt(cam, 1.5, { ...focalWorld, space: "world" }, bounds);
	const screenAfterWorld = worldToViewport(zoomedWorld, focalWorld);
	assert.ok(Math.abs(screenAfterWorld.x - screenBefore.x) < 1e-6);
	assert.ok(Math.abs(screenAfterWorld.y - screenBefore.y) < 1e-6);
});

test("fitCameraToRect fits wide, portrait, and small content without upscaling past maxZoom", () => {
	// Wide 2400×900 screenshot in 374×760 mobile viewport with 12px padding -> avail 350×736.
	const wide = fitCameraToRect({ width: 374, height: 760 }, { x: 0, y: 0, width: 2400, height: 900 }, { padLeft: 12, padTop: 12, minZoom: 0.01, maxZoom: 1 });
	assert.ok(Math.abs(wide.zoom - 350 / 2400) < 1e-6);
	assert.ok(Math.abs(wide.x - 12) < 1e-6);
	assert.ok(Math.abs(wide.y - (760 - 900 * wide.zoom) / 2) < 1e-6);

	// Small 220×160 image in 1200×700 viewport stays at 1:1 natural scale and centers.
	const small = fitCameraToRect({ width: 1200, height: 700 }, { x: 0, y: 0, width: 220, height: 160 }, { padLeft: 12, padTop: 12, minZoom: 0.01, maxZoom: 1 });
	assert.equal(small.zoom, 1);
	assert.equal(small.x, (1200 - 220) / 2);
	assert.equal(small.y, (700 - 160) / 2);
});

test("clampCameraToBounds centers smaller axes and prevents panning larger axes off-screen", () => {
	// Image at 1000×300 inside 400×600 viewport (pad 12): X is larger than viewport, Y fits inside.
	const clampedLeft = clampCameraToBounds({ x: 200, y: 50, zoom: 1 }, { width: 400, height: 600 }, { width: 1000, height: 300 }, 12);
	assert.equal(clampedLeft.x, 12);
	assert.equal(clampedLeft.y, 150);

	const clampedRight = clampCameraToBounds({ x: -900, y: -50, zoom: 1 }, { width: 400, height: 600 }, { width: 1000, height: 300 }, 12);
	assert.equal(clampedRight.x, 400 - 12 - 1000);
	assert.equal(clampedRight.y, 150);
});

test("resolveWheelGesture maps pinch, shift-wheel, and 2D trackpad pan consistently", () => {
	assert.equal(normalizeWheel(2, 1), 32);
	assert.equal(normalizeWheel(1, 2), 100);

	const pinch = resolveWheelGesture({ deltaX: 0, deltaY: -20, deltaMode: 0, ctrlKey: true, metaKey: false, x: 100, y: 80, space: "viewport" });
	assert.equal(pinch.kind, "zoom");
	assert.ok(pinch.factor > 1);

	const shift = resolveWheelGesture({ deltaX: 0, deltaY: 25, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: true, x: 0, y: 0, space: "viewport" });
	assert.deepEqual(shift, { kind: "pan", dx: -25, dy: 0 });

	const pan = resolveWheelGesture({ deltaX: 10, deltaY: -15, deltaMode: 0, ctrlKey: false, metaKey: false, x: 0, y: 0, space: "viewport" });
	assert.deepEqual(pan, { kind: "pan", dx: -10, dy: 15 });

	assert.deepEqual(panCamera({ x: 10, y: 20, zoom: 2 }, -5, 8), { x: 5, y: 28, zoom: 2 });
});

test("stepZoom steps cleanly from both discrete and continuous zoom values", () => {
	const steps = [0.5, 1, 2, 4] as const;
	assert.equal(stepZoom(1, steps, "in"), 2);
	assert.equal(stepZoom(1.4, steps, "in"), 2);
	assert.equal(stepZoom(1.4, steps, "out"), 1);
	assert.equal(stepZoom(4, steps, "in"), 4);
	assert.equal(stepZoom(0.5, steps, "out"), 0.5);
});
