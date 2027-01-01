// Pure layout, paging, and camera math for the Simulator tab's grid of apksim instances
// (SimulatorGrid.tsx). The camera is pan-zoom.ts's: the fitted grid is zoom 1, and zooming never goes
// below it (the grid always fits the pane), so it is a bounded viewer like the image lightbox.
import { cornerRadius, deviceFrame } from "./device-frame.ts";
import { type Camera, clampCameraToBounds, clampZoom, type Size, type ZoomBounds, zoomCameraAt } from "./pan-zoom.ts";

/** From the whole grid (1) to a phone tile in a grid of two dozen filling the pane (8). */
export const GRID_ZOOM: ZoomBounds = { min: 1, max: 8 };

/** The steps the zoom buttons and the -/+ keys move through. */
export const GRID_ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8] as const;

/** The camera that shows the whole grid. */
export const FIT: Camera = { x: 0, y: 0, zoom: 1 };

/** Narrowest a tile gets: its name stays readable next to its ⋯ menu. */
export const TILE_MIN_W = 64;

/** Height of a tile's title row plus its gap to the screen, in layout pixels. */
const TILE_HEADER = 30;

/** Space between tiles: tighter when there are many, so the screens get the room. */
export function tileGap(tiles: number): 8 | 12 | 16 {
	return tiles > 12 ? 8 : tiles > 6 ? 12 : 16;
}

/**
 * One screen height for every tile so all of them fit the pane: try 1..n rows (tiles in order,
 * `per` to a row) and keep the layout with the largest height that fits both across and down.
 */
export function fitGrid(aspects: number[], w: number, h: number, gap = 16, header = TILE_HEADER, minTile = TILE_MIN_W): { height: number; per: number } {
	const n = aspects.length;
	if (!n || w <= 0 || h <= 0) return { height: 0, per: 1 };
	let best = { height: 0, per: n };
	for (let rows = 1; rows <= n; rows++) {
		const per = Math.ceil(n / rows);
		const down = (h - gap * (rows - 1)) / rows - header;
		if (down <= 0) continue;
		// Tiles are never narrower than minTile (room for the title row), so count that width too.
		let across = down;
		for (let i = 0; i < n; i += per) {
			const row = aspects.slice(i, i + per);
			const fits = (hh: number) => row.reduce((s, a) => s + Math.max(minTile, hh * a), 0) + gap * (row.length - 1) <= w;
			let lo = 0;
			let hi = down;
			for (let k = 0; k < 24; k++) {
				const mid = (lo + hi) / 2;
				if (fits(mid)) lo = mid;
				else hi = mid;
			}
			across = Math.min(across, lo);
		}
		if (across > best.height) best = { height: across, per };
	}
	// No floor that would push tiles off the pane: every instance stays in view, however many.
	return { height: Math.max(24, Math.floor(best.height)), per: best.per };
}

/** Keep the camera between the whole grid and GRID_ZOOM.max, with the grid covering the pane. */
export function clampGrid(camera: Camera, pane: Size): Camera {
	return clampCameraToBounds({ ...camera, zoom: clampZoom(camera.zoom, GRID_ZOOM) }, pane, pane);
}

/** Zoom by `factor` around a point of the pane (pane coordinates), kept inside the grid. */
export function zoomGridAt(camera: Camera, factor: number, at: { x: number; y: number }, pane: Size): Camera {
	return clampGrid(zoomCameraAt(camera, factor, { ...at, space: "viewport" }, GRID_ZOOM), pane);
}

/** The camera that shows `rect` (layout coordinates) as large as fits, centered, with a margin. */
export function focusGrid(rect: { x: number; y: number; width: number; height: number }, pane: Size): Camera {
	const zoom = clampZoom(Math.min(pane.width / rect.width, pane.height / rect.height) * 0.92, GRID_ZOOM);
	return clampGrid({ zoom, x: pane.width / 2 - (rect.x + rect.width / 2) * zoom, y: pane.height / 2 - (rect.y + rect.height / 2) * zoom }, pane);
}

/** Whether two cameras show the same thing (for "zoom to this device" toggling back to all). */
export function sameCamera(a: Camera, b: Camera): boolean {
	return Math.abs(a.zoom - b.zoom) < 0.05 && Math.abs(a.x - b.x) < 4 && Math.abs(a.y - b.y) < 4;
}

/** The frame size to ask for: what the canvas shows in device pixels, in steps so the instance can reuse an encode. */
export function frameEdge(cssLongest: number, dpr: number): number {
	return Math.min(1600, Math.max(240, Math.ceil((cssLongest * dpr) / 120) * 120));
}

/**
 * Pause after a frame for a tile nobody is using: the one being driven gets every frame, the rest
 * fewer the more tiles there are, so a dozen instances do not starve the one in use. A still screen
 * costs nothing either way (the server answers a long poll only when the screen changed).
 */
export function restMs(tiles: number): number {
	return tiles > 8 ? 200 : tiles > 4 ? 100 : 33;
}

/**
 * Corner radius of a tile's screen in layout pixels, from the device's frame spec (lib/device-frame.ts),
 * as the single-device view draws it: round only for a Wear profile, not for any square screen (a
 * phone resized square stays a phone), tighter on tablets and TVs than on phones.
 */
export function screenRadius(
	height: number,
	aspect: number,
	profile?: string,
	device?: { screen?: { width: number; height: number }; natural?: { width: number; height: number } },
): number {
	const w = height * aspect;
	// Phone or tablet by the profile's own shape, not the current one: a resized phone stays a phone.
	const shape = device?.natural ?? { width: w, height };
	const tablet = Math.min(shape.width, shape.height) / Math.max(shape.width, shape.height) > 0.62;
	const frame = deviceFrame({ platform: "android", apksim: true, profile, tablet, landscape: w > height });
	return cornerRadius(frame, { w, h: height }, device);
}

/** Display side bounds for a resize, in pixels. The server sends its cap (apksimMaxSide): 4096 unless lifted, as larger crashes apksim's GPU renderer. */
export const SCREEN_SIDE = { min: 160, max: 4096 } as const;

/**
 * The display size a resize drag asks for: `from` plus the pointer's travel in device pixels, in
 * apksim's bounds and on even pixels. keepShape: grow or shrink both sides by the larger change.
 */
export function dragSize(
	from: { width: number; height: number },
	dx: number,
	dy: number,
	keepShape = false,
	max: number = SCREEN_SIDE.max,
): { width: number; height: number } {
	let width = from.width + dx;
	let height = from.height + dy;
	if (keepShape) {
		const f = Math.abs(dx / from.width) >= Math.abs(dy / from.height) ? width / from.width : height / from.height;
		width = from.width * f;
		height = from.height * f;
	}
	const side = (v: number) => Math.min(max, Math.max(SCREEN_SIDE.min, Math.round(v / 2) * 2));
	return { width: side(width), height: side(height) };
}
