// Cached root font size (`1rem` in CSS pixels). Reading `getComputedStyle(document.documentElement)`
// inside render or ResizeObserver forces a synchronous style/layout check on every resize frame;
// cache the value and invalidate only if the root element's `class` or `style` attribute changes.

let cached: number | undefined;
let observing = false;

export function rootFontSize(): number {
	if (cached !== undefined) return cached;
	if (typeof document === "undefined" || typeof getComputedStyle !== "function") return 16;
	const root = document.documentElement;
	if (!observing && typeof MutationObserver !== "undefined") {
		observing = true;
		new MutationObserver(() => {
			cached = undefined;
		}).observe(root, { attributes: true, attributeFilter: ["class", "style"] });
	}
	const parsed = Number.parseFloat(getComputedStyle(root).fontSize);
	cached = Number.isFinite(parsed) && parsed > 0 ? parsed : 16;
	return cached;
}
