import type { Item, Part } from "./model.ts";
import { baseName, short } from "./text.ts";

type WorkItem = Extract<Item, { t: "work" }>;
type MediaItem = Extract<Item, { t: "media" }>;

/** One image inside a grouped tool-media grid. */
export interface ToolMediaEntry {
	id?: number;
	url: string;
	name: string;
	/** Short filename or subject badge shown on the tile corner when distinct from `"from <tool>"`. */
	label?: string;
	/** Tool that produced the image (e.g. `read`, `browser_screenshot`). */
	tool?: string;
}

/** Two or more consecutive tool/image items folded into one work summary + compact image grid. */
export interface ToolMediaGroup {
	/** First item's id (the leading `work` item when present, otherwise the first `media` item). */
	anchorId: number;
	/** Leading `work` item whose `open` / `openGroups` flags persist user disclosure choices. */
	anchorWork?: WorkItem;
	/** Combined parts across every merged `work` item in the streak, in chronological order. */
	parts: Part[];
	/** True when every merged `work` item has completed. */
	done: boolean;
	/** Total duration across merged `work` items when measured. */
	ms?: number;
	/** Ordered images to display in the grid (always 2 or more). */
	images: ToolMediaEntry[];
	/** True while any merged `work` item is still running. */
	running: boolean;
	/** Monotonic render signature covering merged work/media versions so memoized rows update live. */
	sig: string;
}

const IMAGE_EXT = /\.(?:png|jpe?g|webp|gif|svg|avif|heic|heif|bmp|tiff?)$/i;

/** Derive a concise filename or subject label for a tool-returned image. */
export function toolMediaLabel(subject?: string): string | undefined {
	const raw = subject?.trim();
	if (!raw) return undefined;
	if (!/^https?:\/\//i.test(raw) && (/[\\/]/.test(raw) || IMAGE_EXT.test(raw))) {
		const name = baseName(raw);
		return name ? short(name, 64) : undefined;
	}
	return short(raw, 48);
}

/** Extract the tool name from a `media` item (explicit `tool` or legacy `"from <tool>"` caption). */
function toolOf(item: MediaItem): string | undefined {
	if (item.tool) return item.tool;
	const m = /^from\s+(.+)$/i.exec(item.name.trim());
	return m?.[1]?.trim() || undefined;
}

/** Extract a tile corner label from a `media` item, omitting generic `"from <tool>"` strings. */
function labelOf(item: MediaItem): string | undefined {
	if (item.label?.trim()) return item.label.trim();
	const raw = item.name.trim();
	if (!raw || /^from\s+/i.test(raw)) return undefined;
	return raw;
}

const isGroupableImage = (item: Item | undefined): item is MediaItem =>
	Boolean(item && item.t === "media" && item.kind === "image" && !item.waits);

const isWorkWithoutWords = (item: Item | undefined): item is WorkItem =>
	Boolean(item && item.t === "work" && !item.waits && !item.parts.some((p) => p.p === "words" && p.text.trim()));

/**
 * Finds consecutive runs of 2+ image `media` items (optionally interleaved with `work` blocks that
 * contain no spoken narration) so the transcript can keep those tool calls in one folded `Work`
 * line and display their images in a compact adaptive grid without mutating `tab.items`.
 *
 * Rules:
 * - Single images are left untouched (normal full preview).
 * - Video and audio items never join an image grid.
 * - Any spoken narration (`p: "words"`), answer, user turn, approval, question, or waiting item
 *   breaks the streak.
 * - Trailing `work` blocks with no following image are never absorbed.
 */
export function resolveToolMediaGroups(items: readonly Item[]): {
	groups: Map<number, ToolMediaGroup>;
	absorbedInto: Map<number, number>;
} {
	const groups = new Map<number, ToolMediaGroup>();
	const absorbedInto = new Map<number, number>();

	let i = 0;
	while (i < items.length) {
		const cur = items[i];
		let anchorIdx = -1;
		const works: WorkItem[] = [];
		const mediaItems: MediaItem[] = [];
		let cursor = i;

		if (cur.t === "work" && !cur.waits && isGroupableImage(items[i + 1])) {
			anchorIdx = i;
			works.push(cur);
			cursor = i + 1;
		} else if (isGroupableImage(cur)) {
			anchorIdx = i;
			cursor = i;
		} else {
			i++;
			continue;
		}

		// Collect the initial contiguous run of image items.
		while (cursor < items.length && isGroupableImage(items[cursor])) {
			mediaItems.push(items[cursor] as MediaItem);
			cursor++;
		}

		// Continue absorbing `[work(no words), image+]` segments while the streak holds.
		while (cursor < items.length) {
			const maybeWork = items[cursor];
			if (isWorkWithoutWords(maybeWork) && isGroupableImage(items[cursor + 1])) {
				works.push(maybeWork);
				cursor++;
				while (cursor < items.length && isGroupableImage(items[cursor])) {
					mediaItems.push(items[cursor] as MediaItem);
					cursor++;
				}
				continue;
			}
			if (isGroupableImage(maybeWork)) {
				mediaItems.push(maybeWork);
				cursor++;
				continue;
			}
			break;
		}

		if (mediaItems.length >= 2) {
			const anchor = items[anchorIdx];
			const anchorWork = works[0];
			const parts = works.length === 1 ? anchorWork.parts : works.flatMap((w) => w.parts);
			const done = works.every((w) => w.done);
			const running = !done;
			let ms: number | undefined;
			if (works.length > 0 && done) {
				let total = 0;
				let any = false;
				for (const w of works) {
					if (w.ms !== undefined) {
						total += w.ms;
						any = true;
					}
				}
				if (any) ms = total;
			}
			const images: ToolMediaEntry[] = mediaItems.map((m) => ({
				id: m.id,
				url: m.url,
				name: m.name,
				label: labelOf(m),
				tool: toolOf(m),
			}));
			const sig = [
				...works.map((w) => `w${w.id}:${w.v}:${w.done ? 1 : 0}`),
				...mediaItems.map((m) => `m${m.id}:${m.v}`),
			].join("|");

			groups.set(anchor.id, {
				anchorId: anchor.id,
				anchorWork,
				parts,
				done,
				ms,
				images,
				running,
				sig,
			});

			for (let k = anchorIdx + 1; k < cursor; k++) {
				absorbedInto.set(k, anchorIdx);
			}
		}

		i = Math.max(cursor, i + 1);
	}

	return { groups, absorbedInto };
}

/** Container-responsive column classes for a grid of 2+ tool images. */
export function toolMediaGridCols(count: number): string {
	if (count <= 2) return "grid-cols-2";
	if (count === 4) return "grid-cols-2 @md:grid-cols-4";
	if (count <= 6) return "grid-cols-2 @sm:grid-cols-3";
	return "grid-cols-2 @sm:grid-cols-3 @md:grid-cols-4";
}

/** Footer summary under a tool-image grid (e.g. "6 images from read" or "14 images from read · showing 7"). */
export function toolMediaSummary(images: readonly ToolMediaEntry[], showing?: number): string {
	const total = images.length;
	const tools: string[] = [];
	const seen = new Set<string>();
	for (const img of images) {
		const t = img.tool?.trim();
		if (t && !seen.has(t)) {
			seen.add(t);
			tools.push(t);
		}
	}
	const head =
		tools.length === 1
			? `${total} images from ${tools[0]}`
			: tools.length > 1
				? `${total} images · ${tools.slice(0, 3).join(", ")}${tools.length > 3 ? ` +${tools.length - 3}` : ""}`
				: `${total} images`;
	return showing !== undefined && showing < total ? `${head} · showing ${showing}` : head;
}
