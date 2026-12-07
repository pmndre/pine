/**
 * Pure O(1) scroll state & geometry math for chat transcripts in both modes:
 * - `"top"` ("Message to the top"): pins a newly sent user message near the top of the viewport
 *   using a dynamic bottom spacer that shrinks 1:1 as the reply streams underneath it, never
 *   teleporting to the bottom when the reply overflows the viewport.
 * - `"follow"` ("Follow the answer"): pins to the live bottom edge as tokens stream in and yields
 *   immediately on any user scroll intent.
 *
 * Every function here is pure and DOM-free so scroll invariants can be verified directly in Node.
 */

export type ScrollMode = "top" | "follow";
export type ScrollState = "follow" | "anchored" | "free";
export type ScrollAlign = "start" | "center" | "end" | "nearest";

/** Distance (px) from the edge within which the viewport is considered resting at that edge. */
export const SCROLL_EDGE_THRESHOLD = 16;

/** Distance (px) from the real bottom within which saved scroll memory clears so the tab reopens at the end. */
export const SCROLL_MEMORY_BOTTOM_THRESHOLD = 24;

/** Top padding inset (px) above an anchored user message in `"top"` mode (matches transcript `pt-7` = 28px). */
export const ANCHOR_TOP_INSET = 28;

/** Duration (ms) of cancellable rAF scroll glides (0 when reduced motion is preferred). */
export const GLIDE_DURATION_MS = 220;

export interface SpacerInput {
	/** `anchorEl.offsetTop` relative to the positioned content container. */
	anchorOffsetTop: number;
	/** Visual top inset above the anchored message. */
	topInset: number;
	/** `viewport.clientHeight`. */
	viewportHeight: number;
	/** Real content height excluding any bottom spacer (`content.offsetHeight - currentSpacer`). */
	contentHeight: number;
}

/** Target `scrollTop` that places the anchored message `topInset` pixels below the viewport top. */
export function computeAnchorScrollTop(anchorOffsetTop: number, topInset = ANCHOR_TOP_INSET): number {
	return Math.max(0, Math.round(anchorOffsetTop - topInset));
}

/**
 * Minimum bottom spacer height (px) required so `viewport.scrollTop` can reach the anchored
 * message's top position before the agent's reply fills the viewport. Shrinks 1:1 as content
 * grows below the anchor and stays at 0 once the reply reaches or exceeds the viewport height.
 */
export function computeSpacerHeight({ anchorOffsetTop, topInset, viewportHeight, contentHeight }: SpacerInput): number {
	if (viewportHeight <= 0) return 0;
	const targetTop = computeAnchorScrollTop(anchorOffsetTop, topInset);
	return Math.max(0, Math.ceil(targetTop + viewportHeight - contentHeight));
}

/**
 * Releases an existing bottom spacer gradually when the user scrolls away from an anchored turn.
 * Never drops the spacer below what is currently visible below `contentHeight`, so leaving
 * `"anchored"` for `"free"` never snaps or teleports `scrollTop`.
 */
export function clampSpacerForFreeScroll(params: {
	currentSpacer: number;
	scrollTop: number;
	viewportHeight: number;
	contentHeight: number;
}): number {
	const { currentSpacer, scrollTop, viewportHeight, contentHeight } = params;
	if (currentSpacer <= 0 || viewportHeight <= 0 || scrollTop <= 0) return 0;
	const visiblePastContent = Math.ceil(scrollTop + viewportHeight - contentHeight);
	return Math.max(0, Math.min(currentSpacer, visiblePastContent));
}

/** Distance (px) from the bottom of real content (excluding any empty bottom spacer). */
export function computeBottomGap(params: {
	scrollHeight: number;
	spacerHeight: number;
	clientHeight: number;
	scrollTop: number;
}): number {
	const realHeight = Math.max(0, params.scrollHeight - Math.max(0, params.spacerHeight));
	return Math.max(0, realHeight - params.clientHeight - params.scrollTop);
}

/** Whether there is real content scrolled out of view above (`start`) or below (`end`). */
export function computeScrollEdges(params: {
	scrollHeight: number;
	spacerHeight: number;
	clientHeight: number;
	scrollTop: number;
	threshold?: number;
}): { start: boolean; end: boolean } {
	const threshold = params.threshold ?? SCROLL_EDGE_THRESHOLD;
	return {
		start: params.scrollTop > threshold,
		end: computeBottomGap(params) > threshold,
	};
}

/** O(1) target `scrollTop` for jumping to a message using its `offsetTop` and `offsetHeight`. */
export function computeTargetForMessage(params: {
	offsetTop: number;
	height: number;
	viewportHeight: number;
	scrollTop: number;
	align?: ScrollAlign;
	topInset?: number;
	bottomInset?: number;
}): number {
	const { offsetTop, height, viewportHeight, scrollTop, align = "start", topInset = ANCHOR_TOP_INSET, bottomInset = 24 } = params;
	if (align === "center") {
		const usable = Math.max(0, viewportHeight - topInset - bottomInset);
		return Math.max(0, Math.round(offsetTop - topInset - (usable - height) / 2));
	}
	if (align === "end") {
		return Math.max(0, Math.round(offsetTop + height - viewportHeight + bottomInset));
	}
	if (align === "nearest") {
		const top = scrollTop + topInset;
		const bottom = scrollTop + viewportHeight - bottomInset;
		if (offsetTop >= top && offsetTop + height <= bottom) return scrollTop;
		if (offsetTop < top) return Math.max(0, Math.round(offsetTop - topInset));
		return Math.max(0, Math.round(offsetTop + height - viewportHeight + bottomInset));
	}
	return Math.max(0, Math.round(offsetTop - topInset));
}

/** Smooth cubic ease-out curve for rAF scroll glides. */
export function easeOutCubic(t: number): number {
	const clamped = Math.max(0, Math.min(1, t));
	return 1 - (1 - clamped) ** 3;
}
