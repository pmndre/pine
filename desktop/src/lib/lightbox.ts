// Pure helpers for the zoomable, annotatable image/diagram lightbox (no DOM/React imports).
import type { Point, Rect, Size } from "./pan-zoom.ts";

/** Discrete zoom steps expressed relative to fit-to-viewport (1 = 100% fit). */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2, 3, 4, 6] as const;

export const MIN_REL_ZOOM = ZOOM_STEPS[0];
export const MAX_REL_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];
export const DOUBLE_TAP_ZOOM = 2.5;

export type AnnotationTool = "pan" | "rect" | "arrow" | "draw" | "text";

export const TEXT_LINE_HEIGHT = 1.25;
export const TEXT_FONT_FAMILY = "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
export const TEXT_OUTLINE_COLOR = "rgba(0, 0, 0, 0.72)";

/** High-contrast annotation ink colors drawn onto image content (content is not chrome). */
export const ANNOTATION_COLORS = [
	{ id: "red", label: "Red", value: "#ef4444" },
	{ id: "amber", label: "Amber", value: "#f59e0b" },
	{ id: "emerald", label: "Green", value: "#10b981" },
	{ id: "sky", label: "Blue", value: "#38bdf8" },
	{ id: "white", label: "White", value: "#ffffff" },
] as const;

export type Annotation =
	| { kind: "rect"; color: string; strokeWidth: number; x: number; y: number; width: number; height: number }
	| { kind: "arrow"; color: string; strokeWidth: number; x1: number; y1: number; x2: number; y2: number }
	| { kind: "draw"; color: string; strokeWidth: number; points: Point[] }
	| { kind: "text"; color: string; fontSize: number; x: number; y: number; text: string };

/** Toggle between fit-to-viewport (1x) and zoomed-in on double-click / double-tap. */
export function toggleRelZoom(relZoom: number, target = DOUBLE_TAP_ZOOM): number {
	return relZoom > 1.05 ? 1 : Math.min(MAX_REL_ZOOM, Math.max(MIN_REL_ZOOM, target));
}

/**
 * Compute absolute camera zoom bounds for an image with a given `fitZoom`.
 * Allows zooming out to 50% of fit, and zooming in to at least 6× fit or 4× native pixels.
 */
export function lightboxZoomBounds(fitZoom: number): { min: number; max: number } {
	const safeFit = Number.isFinite(fitZoom) && fitZoom > 0 ? fitZoom : 1;
	return {
		min: safeFit * MIN_REL_ZOOM,
		max: Math.max(safeFit * MAX_REL_ZOOM, 4),
	};
}

/** Clamp a world-space point into the image pixel rectangle `[0..width] × [0..height]`. */
export function clampPointToImage(pt: Point, size: Size): Point {
	return {
		x: Math.min(size.width, Math.max(0, pt.x)),
		y: Math.min(size.height, Math.max(0, pt.y)),
	};
}

/** Normalize any two drag corners into a positive-dimension rectangle. */
export function normalizeRect(start: Point, end: Point): Rect {
	const x = Math.min(start.x, end.x);
	const y = Math.min(start.y, end.y);
	return { x, y, width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
}

/**
 * Choose a stroke width in image pixels that reads cleanly (~3px on screen at 100% fit)
 * regardless of whether the image is a 220px icon or a 4000px Retina screenshot.
 */
export function strokeWidthForImage(size: Size, fitZoom: number): number {
	const safeFit = Number.isFinite(fitZoom) && fitZoom > 0 ? fitZoom : 1;
	const screenTarget = 3;
	const fromFit = screenTarget / safeFit;
	const maxStroke = Math.max(4, Math.min(size.width, size.height) * 0.04);
	return Math.round(Math.min(maxStroke, Math.max(2, fromFit)) * 10) / 10;
}

/**
 * Choose a font size in image pixels that reads cleanly (~18px on screen at 100% fit)
 * regardless of whether the image is a 220px icon or a 4000px Retina screenshot.
 */
export function fontSizeForImage(size: Size, fitZoom: number): number {
	const safeFit = Number.isFinite(fitZoom) && fitZoom > 0 ? fitZoom : 1;
	const screenTarget = 18;
	const fromFit = screenTarget / safeFit;
	const maxFont = Math.max(24, Math.min(size.width, size.height) * 0.14);
	return Math.round(Math.min(maxFont, Math.max(14, fromFit)));
}

/** Outline width behind text annotations so every ink color stays legible on light and dark regions. */
export function textStrokeWidth(fontSize: number): number {
	return Math.max(2, Math.round(fontSize * 0.18));
}

/** Alphabetic baseline Y for line `lineIndex` of a text annotation anchored at top-left `(x, y)`. */
export function textLineBaselineY(y: number, fontSize: number, lineIndex: number): number {
	return y + lineIndex * fontSize * TEXT_LINE_HEIGHT + fontSize * 0.92;
}

/** Clamp a text anchor point inside the image with enough room to start typing cleanly. */
export function clampTextAnchor(pt: Point, size: Size, fontSize: number): Point {
	const maxX = Math.max(0, size.width - fontSize * 2);
	const maxY = Math.max(0, size.height - fontSize * TEXT_LINE_HEIGHT);
	return {
		x: Math.min(maxX, Math.max(0, pt.x)),
		y: Math.min(maxY, Math.max(0, pt.y)),
	};
}

/** Compute the two wing tip points for an arrowhead ending at `(x2, y2)`. */
export function arrowHeadPoints(x1: number, y1: number, x2: number, y2: number, strokeWidth: number): [Point, Point] {
	const angle = Math.atan2(y2 - y1, x2 - x1);
	const len = Math.max(12, strokeWidth * 4.5);
	const spread = Math.PI / 6;
	return [
		{ x: x2 - len * Math.cos(angle - spread), y: y2 - len * Math.sin(angle - spread) },
		{ x: x2 - len * Math.cos(angle + spread), y: y2 - len * Math.sin(angle + spread) },
	];
}

/** Filter out accidental micro-clicks that have no visible shape. */
export function isMeaningfulAnnotation(ann: Annotation, minPixels = 3): boolean {
	if (ann.kind === "rect") return ann.width >= minPixels || ann.height >= minPixels;
	if (ann.kind === "arrow") return Math.hypot(ann.x2 - ann.x1, ann.y2 - ann.y1) >= minPixels;
	if (ann.kind === "text") return ann.text.trim().length > 0;
	if (ann.points.length < 2) return false;
	let total = 0;
	for (let i = 1; i < ann.points.length; i++) {
		total += Math.hypot(ann.points[i].x - ann.points[i - 1].x, ann.points[i].y - ann.points[i - 1].y);
		if (total >= minPixels) return true;
	}
	return false;
}

/** Build a clean PNG filename for an annotated image attached to a message. */
export function annotatedFilename(alt?: string): string {
	const stem = (alt ?? "")
		.replace(/\.[a-z0-9]{1,5}$/i, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
	return `${stem || "image"}-annotated.png`;
}

/** Deduplicate annotated filenames when batch-attaching several slides from a slideshow. */
export function uniqueAnnotatedFilename(alt: string | undefined, used: Set<string>): string {
	const base = annotatedFilename(alt);
	if (!used.has(base)) {
		used.add(base);
		return base;
	}
	const stem = base.replace(/\.png$/i, "");
	let n = 2;
	while (used.has(`${stem}-${n}.png`)) n++;
	const unique = `${stem}-${n}.png`;
	used.add(unique);
	return unique;
}

/** Deduplicate plain PNG filenames when batch-sharing unannotated slides from a slideshow. */
export function uniqueSlideFilename(alt: string | undefined, used: Set<string>): string {
	const stem = (alt ?? "")
		.replace(/\.[a-z0-9]{1,5}$/i, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
	const base = `${stem || "image"}.png`;
	if (!used.has(base)) {
		used.add(base);
		return base;
	}
	const prefix = base.replace(/\.png$/i, "");
	let n = 2;
	while (used.has(`${prefix}-${n}.png`)) n++;
	const unique = `${prefix}-${n}.png`;
	used.add(unique);
	return unique;
}

/** Render vector annotations onto a 2D canvas context in native image pixel coordinates. */
export function drawAnnotationsToContext(ctx: CanvasRenderingContext2D, annotations: readonly Annotation[]): void {
	ctx.save();
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	ctx.miterLimit = 2;
	for (const ann of annotations) {
		if (ann.kind === "text") {
			const lines = ann.text.split("\n");
			ctx.font = `600 ${ann.fontSize}px ${TEXT_FONT_FAMILY}`;
			ctx.textAlign = "left";
			ctx.textBaseline = "alphabetic";
			ctx.strokeStyle = TEXT_OUTLINE_COLOR;
			ctx.lineWidth = textStrokeWidth(ann.fontSize);
			ctx.fillStyle = ann.color;
			for (let i = 0; i < lines.length; i++) {
				const line = lines[i];
				if (!line) continue;
				const y = textLineBaselineY(ann.y, ann.fontSize, i);
				ctx.strokeText(line, ann.x, y);
				ctx.fillText(line, ann.x, y);
			}
			continue;
		}
		ctx.strokeStyle = ann.color;
		ctx.lineWidth = ann.strokeWidth;
		if (ann.kind === "rect") {
			ctx.strokeRect(ann.x, ann.y, ann.width, ann.height);
		} else if (ann.kind === "arrow") {
			const [left, right] = arrowHeadPoints(ann.x1, ann.y1, ann.x2, ann.y2, ann.strokeWidth);
			ctx.beginPath();
			ctx.moveTo(ann.x1, ann.y1);
			ctx.lineTo(ann.x2, ann.y2);
			ctx.moveTo(left.x, left.y);
			ctx.lineTo(ann.x2, ann.y2);
			ctx.lineTo(right.x, right.y);
			ctx.stroke();
		} else if (ann.points.length >= 2) {
			ctx.beginPath();
			ctx.moveTo(ann.points[0].x, ann.points[0].y);
			for (let i = 1; i < ann.points.length; i++) {
				ctx.lineTo(ann.points[i].x, ann.points[i].y);
			}
			ctx.stroke();
		}
	}
	ctx.restore();
}

export interface LightboxSlide {
	/** Stable key within a gallery (used to preserve annotations across slides & match a clicked trigger). */
	key?: string;
	src: string;
	alt?: string;
	title?: string;
	/** Optional message/turn group id: consecutive slides from different groups show a Separator in the filmstrip. */
	groupId?: string;
	/** Draw a bordered background surface behind transparent diagrams (e.g. Mermaid SVGs). */
	surface?: boolean;
}

/** Clamp a slide index safely into `[0, count - 1]` (or `0` when empty). */
export function clampSlideIndex(index: number, count: number): number {
	if (!Number.isFinite(count) || count <= 0) return 0;
	const n = Math.trunc(Number.isFinite(index) ? index : 0);
	return Math.min(count - 1, Math.max(0, n));
}

/** Step one slide backward or forward, clamped at the ends of the gallery. */
export function stepSlideIndex(index: number, count: number, direction: "prev" | "next"): number {
	const cur = clampSlideIndex(index, count);
	return clampSlideIndex(direction === "prev" ? cur - 1 : cur + 1, count);
}

/** Indices `i > 0` where consecutive slides belong to different named message groups (filmstrip separators). */
export function slideGroupBreaks(slides: readonly Pick<LightboxSlide, "groupId">[]): Set<number> {
	const breaks = new Set<number>();
	for (let i = 1; i < slides.length; i++) {
		const prev = slides[i - 1].groupId;
		const cur = slides[i].groupId;
		if (prev && cur && prev !== cur) breaks.add(i);
	}
	return breaks;
}

/**
 * Resolve a touch swipe gesture into a slide navigation direction when horizontal motion clearly dominates.
 * Swiping right (`dx > 0`) moves to the previous slide; swiping left (`dx < 0`) moves to the next slide.
 */
export function resolveSwipeDirection(dx: number, dy: number, minDistance = 48): "prev" | "next" | null {
	if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
	if (Math.abs(dx) < minDistance) return null;
	if (Math.abs(dx) <= Math.abs(dy) * 1.4) return null;
	return dx > 0 ? "prev" : "next";
}

