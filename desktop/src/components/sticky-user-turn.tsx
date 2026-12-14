import { cn } from "cn";
import { ClockIcon, MessageSquareIcon, QuoteIcon, ReplyIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ConversationChip } from "@/components/conversation-chip";
import { fileIconOf } from "@/components/file-icon";
import { opening, QuoteChip } from "@/components/quote-chip";
import { SCROLL_LIST_CLASS, ScrollContent } from "@/components/scroll-content";
import { Attachment, AttachmentContent, AttachmentGroup, AttachmentMedia, AttachmentTitle } from "@/components/ui/attachment";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { LinkedText, type Where } from "../markdown.tsx";
import type { OwnerImage, SentQuote, SentReference } from "../model.ts";
import { plural } from "../text.ts";

export type StickyUserStatus = "queued" | "steered" | "read";

export interface StickyUserTurnProps {
	/** Plain text body of the owner's last message (may be empty for image/file/chip-only messages). */
	text: string;
	/** Attached images. */
	images?: readonly OwnerImage[];
	/** Attached non-image file names. */
	files?: readonly string[];
	/** Referenced conversations. */
	references?: readonly SentReference[];
	/** Quoted passages (with optional inline replies). */
	quotes?: readonly SentQuote[];
	/** Optional queue/steer badge when the message is waiting or steered into active work. */
	status?: StickyUserStatus;
	/** Location context for LinkedText and media actions. */
	where?: Where;
	/** Renders a live `ConversationChip` inside the expanded hover state. */
	renderReference?: (reference: SentReference) => ReactNode;
	/** Renders a clickable `ImageAttachment` (opening the lightbox) inside the expanded hover state. */
	renderImage?: (image: OwnerImage, index: number) => ReactNode;
	/** Jumps to a quoted passage from the expanded hover state. */
	onQuote?: (quote: SentQuote) => void;
	/** Smoothly scrolls back to the full `OwnerTurn` in the transcript. */
	onJump: () => void;
	/** Forces the stuck view visible without scroll observation (Storybook). */
	alwaysVisible?: boolean;
	/** Starts expanded in-place (Storybook). */
	defaultExpanded?: boolean;
	className?: string;
}

export interface StickyTurnSummary {
	lines: string[];
	firstLine: string;
	displayText: string;
	mutedText: boolean;
	hasAttachments: boolean;
	expandable: boolean;
}

/** Computes the 1-line summary and expandability for any `OwnerTurn` shape. */
export function summarizeStickyTurn({
	text,
	images,
	files,
	references,
	quotes,
}: Pick<StickyUserTurnProps, "text" | "images" | "files" | "references" | "quotes">): StickyTurnSummary {
	const lines = (text ?? "")
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	const firstLine = lines[0] ?? "";
	const imagesCount = images?.length ?? 0;
	const filesCount = files?.length ?? 0;
	const refsCount = references?.length ?? 0;
	const quotesCount = quotes?.length ?? 0;
	const firstReply = quotes?.find((q) => q.reply?.trim())?.reply?.trim() ?? "";
	const totalAttachments = imagesCount + filesCount + refsCount + quotesCount;

	let displayText = "";
	let mutedText = false;
	if (firstLine) {
		displayText = firstLine;
	} else if (firstReply) {
		displayText = firstReply;
	} else if (imagesCount && !filesCount && !refsCount && !quotesCount) {
		displayText = imagesCount === 1 ? images![0].name || "Image" : plural(imagesCount, "image");
		mutedText = true;
	} else if (filesCount && !imagesCount && !refsCount && !quotesCount) {
		displayText = filesCount === 1 ? files![0] : plural(filesCount, "file");
		mutedText = true;
	} else if (refsCount && !imagesCount && !filesCount && !quotesCount) {
		displayText = refsCount === 1 ? references![0].title?.trim() || references![0].session : plural(refsCount, "conversation");
		mutedText = true;
	} else if (quotesCount) {
		displayText = opening(quotes![0].text, 64);
		mutedText = true;
	} else {
		displayText = [
			imagesCount && plural(imagesCount, "image"),
			filesCount && plural(filesCount, "file"),
			refsCount && plural(refsCount, "conversation"),
			quotesCount && plural(quotesCount, "quote"),
		]
			.filter(Boolean)
			.join(" · ");
		mutedText = true;
	}

	return {
		lines,
		firstLine,
		displayText,
		mutedText,
		hasAttachments: totalAttachments > 0,
		expandable: totalAttachments > 0 || lines.length > 1 || firstLine.length > 48,
	};
}

/** Avoids duplicating Turn 1 right under `ConvHead` when `ConvHead` already displays that short prompt. */
export function shouldShowStickyUserTurn({
	text,
	images,
	files,
	references,
	quotes,
	status,
	isFirstPrompt,
	convHeadShowsPrompt,
}: Pick<StickyUserTurnProps, "text" | "images" | "files" | "references" | "quotes" | "status"> & {
	isFirstPrompt: boolean;
	convHeadShowsPrompt: boolean;
}): boolean {
	const summary = summarizeStickyTurn({ text, images, files, references, quotes });
	if (!summary.displayText && !summary.hasAttachments) return false;
	if (isFirstPrompt && convHeadShowsPrompt && !status && !summary.hasAttachments && summary.lines.length <= 1 && summary.firstLine.length <= 72) {
		return false;
	}
	return true;
}

const EXPANDED_SCROLL_CLASS = cn(
	SCROLL_LIST_CLASS,
	"flex max-h-[min(22rem,55cqh)] min-h-0 flex-col rounded-[inherit] *:data-[slot=scroll-area-scrollbar]:py-1.5",
);

// Align `top-4` (16px) right below `ChatScrollViewport`'s 1rem top `scroll-fade` mask so the real
// bubble hands off at 100% opacity with zero top-edge pop.
const DOCK_TOP_PX = 16;
const HYSTERESIS_PX = 12;
const MORPH_DURATION_MS = 300;
const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const HOVER_OPEN_MS = 300;
const HOVER_CLOSE_MS = 240;
const HOVER_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
const FADE_OUT_MS = 110;
const FADE_IN_MS = 180;

const STATUS_LABEL: Record<StickyUserStatus, string> = {
	queued: "queued",
	steered: "next up",
	read: "read",
};

function clamp(n: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, n));
}

function prefersReducedMotion(): boolean {
	return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Picks the actual visible bubble/media box inside `[data-last-user-anchor]`, excluding any
 * `<MessageFooter>` (`OwnerActions` / `SteerLine`) underneath so the exit threshold and FLIP
 * geometry match the real bubble's exact bottom edge with zero vertical jump.
 */
function findAnchorVisual(anchor: HTMLElement): HTMLElement {
	const bubble = anchor.querySelector<HTMLElement>('[data-slot="bubble-content"]');
	if (bubble) return bubble;
	const msgContent = anchor.querySelector<HTMLElement>('[data-slot="message-content"]');
	if (msgContent) {
		for (let i = msgContent.children.length - 1; i >= 0; i--) {
			const child = msgContent.children[i] as HTMLElement;
			if (child.dataset.slot !== "message-footer") return child;
		}
		return msgContent;
	}
	return (anchor.firstElementChild as HTMLElement | null) ?? anchor;
}

/** Returns an element's active CSS `translateY` offset in pixels (0 when untransformed). */
function translateYOf(el: HTMLElement): number {
	const tf = window.getComputedStyle(el).transform;
	if (!tf || tf === "none") return 0;
	return new DOMMatrixReadOnly(tf).m42;
}

/** Returns an element's untransformed `bottom` coordinate even while a WAAPI translateY is active. */
function untransformedBottom(el: HTMLElement): number {
	return el.getBoundingClientRect().bottom - translateYOf(el);
}

/**
 * Returns an element's currently painted box, accounting for an active WAAPI `clip-path: inset(...)`
 * so interrupting an undock morph mid-flight starts the reverse dock from the exact visible pixels.
 */
function visibleBoxOf(el: HTMLElement): { top: number; bottom: number; right: number; width: number; height: number } {
	const r = el.getBoundingClientRect();
	const cp = window.getComputedStyle(el).clipPath;
	if (cp && cp.startsWith("inset(")) {
		const inner = cp.slice(6, cp.indexOf(" round") > 0 ? cp.indexOf(" round") : cp.lastIndexOf(")")).trim();
		const nums = inner.split(/\s+/).map((p) => Number.parseFloat(p) || 0);
		const t = nums[0] ?? 0;
		const ri = nums[1] ?? t;
		const b = nums[2] ?? t;
		const l = nums[3] ?? ri;
		const top = r.top + t;
		const bottom = Math.max(top, r.bottom - b);
		const right = r.right - ri;
		const width = Math.max(0, r.width - l - ri);
		return { top, bottom, right, width, height: bottom - top };
	}
	return { top: r.top, bottom: r.bottom, right: r.right, width: r.width, height: r.height };
}

function FileTypeIcon({ name, className }: { name: string; className?: string }) {
	const Icon = fileIconOf(name);
	return <Icon className={className} />;
}

/**
 * Sticky last owner message: mirrors the real `OwnerTurn` muted bubble, docks/undocks on top-exit
 * via compositor-only WAAPI FLIP with zero React re-renders during scroll and zero layout shift in
 * `ChatScrollViewport`, and expands smoothly in place on hover/focus (or tap on touch).
 */
export function StickyUserTurn({
	text,
	images,
	files,
	references,
	quotes,
	status,
	where,
	renderReference,
	renderImage,
	onQuote,
	onJump,
	alwaysVisible = false,
	defaultExpanded = false,
	className,
}: StickyUserTurnProps) {
	const [tappedOpen, setTappedOpen] = useState(defaultExpanded);
	const rootRef = useRef<HTMLDivElement>(null);
	const controlRef = useRef<HTMLDivElement>(null);
	const bubbleRef = useRef<HTMLDivElement>(null);
	const collapseNowRef = useRef<(() => void) | null>(null);

	const safeText = text ?? "";
	const summary = summarizeStickyTurn({ text: safeText, images, files, references, quotes });
	const imagesList = images ?? [];
	const filesList = files ?? [];
	const refsList = references ?? [];
	const quotesList = quotes ?? [];
	const shownImages = imagesList.slice(0, 2);
	const hiddenImagesCount = Math.max(0, imagesList.length - shownImages.length);
	const isPlainTextOnly = !summary.hasAttachments && !status;

	// Drive docking and FLIP morphs directly on DOM attributes so scrolling causes zero React re-renders.
	useEffect(() => {
		const root = rootRef.current;
		const bubble = bubbleRef.current;
		if (!root || !bubble) return;

		if (alwaysVisible) {
			root.dataset.docked = "";
			root.removeAttribute("aria-hidden");
			return;
		}

		const scroller = root.closest<HTMLElement>('[data-slot="message-scroller"]');
		const viewport = scroller?.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]');
		if (!scroller || !viewport) return;

		let docked = false;
		let fadingOut = false;
		let anchor: HTMLElement | null = null;
		let activeAnims: Animation[] = [];
		let restingStuckHeight = 42;
		// Keep animations off until after initial layout + `data-pending-scroll` settles so page
		// loads and tab switches never replay a dock morph from an off-screen anchor.
		let armed = false;
		let armRaf = 0;
		let unlockMove: (() => void) | null = null;

		const clearScrollLock = () => {
			if (unlockMove) {
				unlockMove();
				unlockMove = null;
			}
			delete root.dataset.scrollLock;
		};

		const lockHoverUntilPointerMoves = () => {
			clearScrollLock();
			root.dataset.scrollLock = "";
			let startX: number | null = null;
			let startY: number | null = null;
			const onPointerMove = (e: PointerEvent) => {
				if (startX === null || startY === null) {
					startX = e.clientX;
					startY = e.clientY;
					return;
				}
				if (Math.hypot(e.clientX - startX, e.clientY - startY) > 2) {
					clearScrollLock();
				}
			};
			window.addEventListener("pointermove", onPointerMove, { passive: true });
			unlockMove = () => window.removeEventListener("pointermove", onPointerMove);
		};

		const armAfterFrame = () => {
			if (armRaf) window.cancelAnimationFrame(armRaf);
			armRaf = window.requestAnimationFrame(() => {
				armRaf = 0;
				if (!scroller.hasAttribute("data-pending-scroll")) armed = true;
			});
		};

		const cancelAnims = () => {
			for (const a of activeAnims) a.cancel();
			activeAnims = [];
			fadingOut = false;
			delete root.dataset.fadingOut;
		};

		const setVisible = (visible: boolean) => {
			if (visible) {
				root.dataset.docked = "";
				root.removeAttribute("aria-hidden");
			} else {
				delete root.dataset.docked;
				root.setAttribute("aria-hidden", "true");
			}
		};

		const applyDocked = (next: boolean, animate: boolean) => {
			const current = scroller.querySelector<HTMLElement>("[data-last-user-anchor]");
			if (current !== anchor) {
				if (anchor) delete anchor.dataset.stickyDocked;
				anchor = current;
			}
			if (!anchor) {
				if (docked) {
					docked = false;
					setVisible(false);
				}
				return;
			}
			if (next === docked) {
				if (next && !fadingOut) anchor.dataset.stickyDocked = "";
				else if (!next) delete anchor.dataset.stickyDocked;
				return;
			}

			const visual = findAnchorVisual(anchor);
			const shouldAnimate = animate && armed && !prefersReducedMotion();
			const fromBox = shouldAnimate ? (next ? visibleBoxOf(visual) : visibleBoxOf(bubble)) : null;
			const vpRect = viewport.getBoundingClientRect();
			// Cross-fade text when a taller message's top has already scrolled past the viewport
			// so the last lines fade out cleanly as line 1 fades in (no unclamping, zero FOUC).
			const crossFade = Boolean(next && fromBox && fromBox.bottom > vpRect.top + 4 && fromBox.top < vpRect.top);

			cancelAnims();
			collapseNowRef.current?.();
			docked = next;

			if (next) {
				if (!crossFade) anchor.dataset.stickyDocked = "";
				if (animate) lockHoverUntilPointerMoves();
			} else {
				delete anchor.dataset.stickyDocked;
				clearScrollLock();
			}
			setVisible(next);
			setTappedOpen(false);

			if (!fromBox) return;

			if (next) {
				// Never morph from an anchor that is already completely off-screen above/below the viewport
				// (e.g. initial load at bottom or programmatic jump) — settle directly with zero flash.
				if (fromBox.bottom <= vpRect.top + 4 || fromBox.top >= vpRect.bottom) {
					anchor.dataset.stickyDocked = "";
					return;
				}

				const toRect = bubble.getBoundingClientRect();
				if (toRect.width <= 0 || toRect.height <= 0) {
					anchor.dataset.stickyDocked = "";
					return;
				}
				restingStuckHeight = Math.min(toRect.height, 64);

				// Pure GPU compositor dock: align bottoms via `translate3d` (and `clip-path` if narrower)
				// while `visual`'s `clip-path` compresses the visible top slice on tall messages.
				const visTop = Math.max(vpRect.top, fromBox.top);
				const fromH = clamp(fromBox.bottom - visTop, toRect.height, 120);
				const dx = clamp(fromBox.right - toRect.right, -64, 64);
				const dy = clamp(fromBox.bottom - toRect.bottom, -24, 48);
				const clipLeft = Math.max(0, toRect.width - fromBox.width);
				const fromClip = clipLeft > 1 ? `inset(0px 0px 0px ${clipLeft}px round 0.75rem)` : undefined;
				const toClip = clipLeft > 1 ? "inset(0px 0px 0px 0px round 0.75rem)" : undefined;

				const boxAnim = bubble.animate(
					[
						{ transform: `translate3d(${dx}px, ${dy}px, 0)`, ...(fromClip ? { clipPath: fromClip } : null) },
						{ transform: "translate3d(0, 0, 0)", ...(toClip ? { clipPath: toClip } : null) },
					],
					{ duration: MORPH_DURATION_MS, easing: MORPH_EASING },
				);
				activeAnims.push(boxAnim);

				if (crossFade) {
					const dockedAnchor = anchor;
					fadingOut = true;
					// Clip the tall real bubble to the exact morphing pill box so upper lines never poke
					// out above the sticky bubble while fading out; stagger the sticky text fade-in so
					// the two lines don't collide at full opacity while the pill background stays solid.
					const clipTopStart = Math.max(0, fromBox.height - fromH);
					const clipTopEnd = Math.max(0, fromBox.height - toRect.height);
					const outAnim = visual.animate(
						[
							{ opacity: 1, clipPath: `inset(${clipTopStart}px 0px 0px 0px round 0.75rem)` },
							{ opacity: 0, clipPath: `inset(${clipTopEnd}px 0px 0px 0px round 0.75rem)` },
						],
						{
							duration: FADE_OUT_MS,
							easing: "linear",
							fill: "forwards",
						},
					);
					activeAnims.push(outAnim);
					outAnim.onfinish = () => {
						if (!activeAnims.includes(outAnim)) return;
						fadingOut = false;
						if (docked && anchor === dockedAnchor) dockedAnchor.dataset.stickyDocked = "";
						outAnim.cancel();
						activeAnims = activeAnims.filter((a) => a !== outAnim);
					};
					activeAnims.push(
						bubble.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_IN_MS, easing: MORPH_EASING }),
					);
					const innerEl = bubble.querySelector<HTMLElement>(
						'[data-slot="sticky-user-text"], [data-slot="sticky-user-compact"]',
					);
					if (innerEl) {
						activeAnims.push(
							innerEl.animate(
								[
									{ opacity: 0, offset: 0 },
									{ opacity: 0, offset: 0.35 },
									{ opacity: 1, offset: 1 },
								],
								{ duration: FADE_IN_MS + 40, easing: MORPH_EASING },
							),
						);
					}
				}

				const chromeEl = root.querySelector<HTMLElement>('[data-slot="sticky-user-chrome"]');
				if (chromeEl) {
					activeAnims.push(
						chromeEl.animate(
							[
								{ opacity: 0, transform: `translate3d(${dx}px, ${dy}px, 0)` },
								{ opacity: 1, transform: "translate3d(0, 0, 0)" },
							],
							{ duration: MORPH_DURATION_MS, easing: MORPH_EASING },
						),
					);
				}

				const clearBox = () => {
					activeAnims = activeAnims.filter((a) => a !== boxAnim);
				};
				boxAnim.onfinish = clearBox;
				boxAnim.oncancel = clearBox;
			} else {
				const toRect = visual.getBoundingClientRect();
				if (toRect.width <= 0 || toRect.height <= 0 || toRect.top > vpRect.bottom || toRect.bottom <= vpRect.top + 4) return;

				const dx = clamp(fromBox.right - toRect.right, -64, 64);
				const clipLeft = Math.max(0, toRect.width - fromBox.width);
				const heightDiff = Math.max(0, toRect.height - fromBox.height);
				const undockCrossFade = toRect.top < vpRect.top;

				if (undockCrossFade) {
					// Symmetric cross-fade when a tall message's top is still above the viewport:
					// unfold the real bubble upward from its bottom `fromBox.height` slice while the
					// sticky bubble dissolves on top of it (`z-10`), keeping the pill background 100% solid.
					const dy = clamp(fromBox.bottom - toRect.bottom, -48, 24);
					const clipTop = Math.max(0, toRect.height - fromBox.height);

					const undockAnim = visual.animate(
						[
							{
								transform: `translate3d(${dx}px, ${dy}px, 0)`,
								clipPath: `inset(${clipTop}px 0px 0px ${clipLeft}px round 0.75rem)`,
							},
							{
								transform: "translate3d(0, 0, 0)",
								clipPath: "inset(0px 0px 0px 0px round 0.75rem)",
							},
						],
						{ duration: MORPH_DURATION_MS, easing: MORPH_EASING },
					);
					activeAnims.push(undockAnim);
					const clearUndock = () => {
						activeAnims = activeAnims.filter((a) => a !== undockAnim);
					};
					undockAnim.onfinish = clearUndock;
					undockAnim.oncancel = clearUndock;

					root.dataset.fadingOut = "";
					const stickyOut = bubble.animate(
						[
							{ opacity: 1, transform: "translate3d(0, 0, 0)" },
							{ opacity: 0, transform: `translate3d(${-dx}px, ${-dy}px, 0)` },
						],
						{ duration: FADE_OUT_MS + 30, easing: "linear", fill: "forwards" },
					);
					const chromeEl = root.querySelector<HTMLElement>('[data-slot="sticky-user-chrome"]');
					const chromeOut = chromeEl
						? chromeEl.animate(
								[
									{ opacity: 1, transform: "translate3d(0, 0, 0)" },
									{ opacity: 0, transform: `translate3d(${-dx}px, ${-dy}px, 0)` },
								],
								{ duration: FADE_OUT_MS + 30, easing: "linear", fill: "forwards" },
							)
						: null;
					const innerEl = bubble.querySelector<HTMLElement>(
						'[data-slot="sticky-user-text"], [data-slot="sticky-user-compact"]',
					);
					const innerOut = innerEl
						? innerEl.animate([{ opacity: 1 }, { opacity: 0 }], {
								duration: Math.max(80, FADE_OUT_MS - 20),
								easing: "linear",
								fill: "forwards",
							})
						: null;
					activeAnims.push(stickyOut);
					if (chromeOut) activeAnims.push(chromeOut);
					if (innerOut) activeAnims.push(innerOut);
					stickyOut.onfinish = () => {
						if (!activeAnims.includes(stickyOut)) return;
						delete root.dataset.fadingOut;
						stickyOut.cancel();
						chromeOut?.cancel();
						innerOut?.cancel();
						activeAnims = activeAnims.filter((a) => a !== stickyOut && a !== chromeOut && a !== innerOut);
					};
					return;
				}

				// Start the real bubble right on top of the sticky bubble's line 1 and smoothly glide + unfold.
				const exactDy = fromBox.top - toRect.top;
				const dy = clamp(exactDy, -120, 240);
				const clipTop = clamp(exactDy - dy, 0, heightDiff);
				const clipBottom = Math.max(0, heightDiff - clipTop);

				const undockAnim = visual.animate(
					[
						{
							transform: `translate3d(${dx}px, ${dy}px, 0)`,
							clipPath: `inset(${clipTop}px 0px ${clipBottom}px ${clipLeft}px round 0.75rem)`,
						},
						{
							transform: "translate3d(0, 0, 0)",
							clipPath: "inset(0px 0px 0px 0px round 0.75rem)",
						},
					],
					{ duration: MORPH_DURATION_MS, easing: MORPH_EASING },
				);
				activeAnims.push(undockAnim);
				const clear = () => {
					activeAnims = activeAnims.filter((a) => a !== undockAnim);
				};
				undockAnim.onfinish = clear;
				undockAnim.oncancel = clear;
			}
		};

		const sync = (animate: boolean) => {
			if (scroller.hasAttribute("data-pending-scroll")) {
				armed = false;
				applyDocked(false, false);
				return;
			}
			const current = scroller.querySelector<HTMLElement>("[data-last-user-anchor]");
			if (!current) {
				applyDocked(false, false);
				return;
			}
			const vpRect = viewport.getBoundingClientRect();
			if (vpRect.height <= 0) return;
			// Measure the real bubble's untransformed bottom (excluding any OwnerActions/SteerLine footer)
			// and dock the exact pixel it aligns with the resting sticky bubble's bottom (`top-4` + height).
			const visual = findAnchorVisual(current);
			const relBottom = untransformedBottom(visual) - vpRect.top;
			if (!docked) {
				const h = bubble.getBoundingClientRect().height;
				if (h > 0) restingStuckHeight = Math.min(h, 64);
			}
			const dockBottom = DOCK_TOP_PX + restingStuckHeight;
			applyDocked(docked ? relBottom <= dockBottom + HYSTERESIS_PX : relBottom <= dockBottom, animate);
		};

		setVisible(false);
		sync(false);
		if (!scroller.hasAttribute("data-pending-scroll")) armAfterFrame();

		const mo = new MutationObserver(() => {
			if (scroller.hasAttribute("data-pending-scroll")) {
				armed = false;
				applyDocked(false, false);
			} else {
				sync(false);
				armAfterFrame();
			}
		});
		mo.observe(scroller, { attributes: true, attributeFilter: ["data-pending-scroll"] });

		const onScroll = () => sync(true);
		viewport.addEventListener("scroll", onScroll, { passive: true });
		const ro = new ResizeObserver(() => sync(false));
		ro.observe(viewport);

		return () => {
			if (armRaf) window.cancelAnimationFrame(armRaf);
			clearScrollLock();
			mo.disconnect();
			viewport.removeEventListener("scroll", onScroll);
			ro.disconnect();
			cancelAnims();
			if (anchor) delete anchor.dataset.stickyDocked;
			setVisible(false);
		};
	}, [alwaysVisible]);

	// Compositor-only hover/focus/tap expansion: apply final clamped height once, then reveal/hide
	// via GPU `clip-path: inset(...)` on `bubble` + `scaleY` on `chromeEl` (zero per-frame layout).
	useEffect(() => {
		const root = rootRef.current;
		const control = controlRef.current;
		const bubble = bubbleRef.current;
		if (!root || !control || !bubble) return;

		let expanded = tappedOpen;
		let hovered = false;
		let focused = false;
		let hoverAnims: Animation[] = [];

		const cancelHoverAnims = () => {
			for (const a of hoverAnims) a.cancel();
			hoverAnims = [];
		};

		const setExpandedDom = (next: boolean, animate: boolean) => {
			if (!summary.expandable) next = false;
			if (next === expanded && (next ? control.hasAttribute("data-expanded") : !control.hasAttribute("data-expanded"))) {
				return;
			}
			expanded = next;

			const scrollEl = bubble.querySelector<HTMLElement>("[data-sticky-scroll]");
			const svp = bubble.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
			const chromeEl = control.querySelector<HTMLElement>('[data-slot="sticky-user-chrome"]');
			if (!next && svp && svp.scrollTop > 0) {
				svp.scrollTo({ top: 0, behavior: animate && !prefersReducedMotion() ? "smooth" : "auto" });
			}

			if (!scrollEl || !animate || prefersReducedMotion()) {
				cancelHoverAnims();
				if (next) control.dataset.expanded = "";
				else delete control.dataset.expanded;
				return;
			}

			const fromH = visibleBoxOf(bubble).height;
			cancelHoverAnims();

			if (next) {
				control.dataset.expanded = "";
				const fullH = bubble.getBoundingClientRect().height;
				const clipStart = Math.max(0, fullH - fromH);
				if (clipStart < 1 || fullH <= 0) return;

				const clipAnim = bubble.animate(
					[
						{ clipPath: `inset(0px 0px ${clipStart}px 0px round 0.75rem)` },
						{ clipPath: "inset(0px 0px 0px 0px round 0.75rem)" },
					],
					{ duration: HOVER_OPEN_MS, easing: HOVER_EASING },
				);
				hoverAnims.push(clipAnim);
				if (chromeEl) {
					hoverAnims.push(
						chromeEl.animate([{ transform: `scaleY(${fromH / fullH})` }, { transform: "scaleY(1)" }], {
							duration: HOVER_OPEN_MS,
							easing: HOVER_EASING,
						}),
					);
				}
				clipAnim.onfinish = () => {
					if (!hoverAnims.includes(clipAnim)) return;
					hoverAnims = [];
				};
			} else {
				// Measure resting target height once, keep expanded box painted while clipping upward,
				// then drop `data-expanded` on finish so zero layout runs during the 240ms close.
				delete control.dataset.expanded;
				const restH = bubble.getBoundingClientRect().height;
				control.dataset.expanded = "";
				const fullH = bubble.getBoundingClientRect().height;
				const clipStart = Math.max(0, fullH - fromH);
				const clipEnd = Math.max(0, fullH - restH);
				if (Math.abs(clipEnd - clipStart) < 1 || fullH <= 0) {
					delete control.dataset.expanded;
					return;
				}

				const clipAnim = bubble.animate(
					[
						{ clipPath: `inset(0px 0px ${clipStart}px 0px round 0.75rem)` },
						{ clipPath: `inset(0px 0px ${clipEnd}px 0px round 0.75rem)` },
					],
					{ duration: HOVER_CLOSE_MS, easing: HOVER_EASING, fill: "forwards" },
				);
				hoverAnims.push(clipAnim);
				if (chromeEl) {
					hoverAnims.push(
						chromeEl.animate(
							[{ transform: `scaleY(${fromH / fullH})` }, { transform: `scaleY(${restH / fullH})` }],
							{ duration: HOVER_CLOSE_MS, easing: HOVER_EASING, fill: "forwards" },
						),
					);
				}
				clipAnim.onfinish = () => {
					if (!hoverAnims.includes(clipAnim)) return;
					delete control.dataset.expanded;
					cancelHoverAnims();
				};
			}
		};

		const syncExpanded = (animate: boolean) => {
			setExpandedDom(tappedOpen || focused || (hovered && !root.hasAttribute("data-scroll-lock")), animate);
		};

		collapseNowRef.current = () => {
			hovered = false;
			focused = false;
			setExpandedDom(false, false);
		};

		if (tappedOpen && summary.expandable) control.dataset.expanded = "";

		const onPointerEnter = () => {
			hovered = true;
			syncExpanded(true);
		};
		const onPointerMove = () => {
			if (hovered && !expanded && !root.hasAttribute("data-scroll-lock")) {
				syncExpanded(true);
			}
		};
		const onPointerLeave = () => {
			hovered = false;
			syncExpanded(true);
		};
		const onFocusIn = () => {
			focused = true;
			syncExpanded(true);
		};
		const onFocusOut = (e: FocusEvent) => {
			if (e.relatedTarget instanceof Node && control.contains(e.relatedTarget)) return;
			focused = false;
			syncExpanded(true);
		};

		control.addEventListener("pointerenter", onPointerEnter);
		control.addEventListener("pointermove", onPointerMove, { passive: true });
		control.addEventListener("pointerleave", onPointerLeave);
		control.addEventListener("focusin", onFocusIn);
		control.addEventListener("focusout", onFocusOut);

		return () => {
			collapseNowRef.current = null;
			cancelHoverAnims();
			control.removeEventListener("pointerenter", onPointerEnter);
			control.removeEventListener("pointermove", onPointerMove);
			control.removeEventListener("pointerleave", onPointerLeave);
			control.removeEventListener("focusin", onFocusIn);
			control.removeEventListener("focusout", onFocusOut);
		};
	}, [summary.expandable, tappedOpen]);

	const handleBubbleClick = (e: React.MouseEvent<HTMLDivElement>) => {
		const target = e.target as HTMLElement;
		if (target.closest("a, button, [role='button']")) return;
		if (window.getSelection()?.toString()) return;
		if (summary.expandable && window.matchMedia("(hover: none)").matches) {
			setTappedOpen((v) => !v);
			return;
		}
		setTappedOpen(false);
		onJump();
	};

	const statusBadge = status ? (
		<Badge variant="secondary" className="h-5 shrink-0 gap-1 bg-background/80 px-1.5 text-[10px] font-medium text-warn">
			<ClockIcon className="size-2.5" />
			{STATUS_LABEL[status]}
		</Badge>
	) : null;

	return (
		<div
			ref={rootRef}
			data-slot="sticky-user-turn"
			data-always-visible={alwaysVisible ? "" : undefined}
			aria-hidden={!alwaysVisible || undefined}
			className={cn("pointer-events-none absolute inset-x-0 top-0 z-10 pt-4", className)}
		>
			<div className="mx-auto flex w-full max-w-3xl justify-end px-7">
				<div
					ref={controlRef}
					data-slot="sticky-user-turn-control"
					data-expanded={tappedOpen ? "" : undefined}
					className="group/sticky-control relative flex w-fit max-w-[80%] min-w-0 justify-end"
				>
					<span
						aria-hidden
						data-slot="sticky-user-chrome"
						className="pointer-events-none absolute inset-0 origin-top rounded-xl shadow-sm group-data-[expanded]/sticky-control:shadow-md"
					/>
					<div
						ref={bubbleRef}
						data-slot="sticky-user-bubble"
						data-expandable={summary.expandable ? "" : undefined}
						data-expanded={tappedOpen ? "" : undefined}
						onClick={handleBubbleClick}
						className="relative flex w-fit max-w-full min-w-0 cursor-pointer flex-col rounded-xl bg-muted text-read leading-relaxed text-foreground"
					>
						{isPlainTextOnly ? (
							<ScrollArea
								data-sticky-scroll={summary.expandable ? "" : undefined}
								className={EXPANDED_SCROLL_CLASS}
							>
								<ScrollContent className="px-3 py-2 in-data-has-overflow-y:pe-4">
									<div
										data-slot="sticky-user-text"
										data-clamped={summary.expandable ? "" : undefined}
										className="min-w-0 wrap-break-word whitespace-pre-wrap select-text [&_a]:wrap-anywhere"
									>
										<LinkedText text={safeText} where={where} />
									</div>
								</ScrollContent>
							</ScrollArea>
						) : (
							<>
								{/* Unified 1-line compact row: collapses smoothly as full details expand on hover. */}
								<div
									data-slot="sticky-user-compact-wrap"
									className={cn(
										"grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
										summary.expandable
											? "grid-rows-[1fr] opacity-100 group-data-[expanded]/sticky-control:grid-rows-[0fr] group-data-[expanded]/sticky-control:opacity-0"
											: "grid-rows-[1fr] opacity-100",
									)}
								>
									<div className="min-h-0 overflow-hidden">
										<div data-slot="sticky-user-compact" className="flex min-w-0 items-center gap-1.5 px-3 py-2">
											{statusBadge}
											{shownImages.length > 0 ? (
												<span className="inline-flex shrink-0 items-center" aria-hidden>
													{shownImages.map((img, i) => (
														<span
															key={`${img.url}:${i}`}
															className={cn(
																"block size-5 shrink-0 overflow-hidden rounded-[5px] border border-border bg-background shadow-xs",
																i > 0 && "-ml-1.5",
															)}
														>
															<img src={img.url} alt="" className="size-full object-cover" draggable={false} />
														</span>
													))}
													{hiddenImagesCount > 0 ? (
														<Badge variant="secondary" className="ml-1 h-5 shrink-0 rounded-md bg-background/80 px-1 text-[10px] text-muted-foreground tabular-nums">
															+{hiddenImagesCount}
														</Badge>
													) : null}
												</span>
											) : null}
											{refsList.length > 0 ? (
												<Badge variant="secondary" className="h-5 shrink-0 gap-1 rounded-md border border-info/30 bg-info/15 px-1.5 text-[10px] text-info tabular-nums">
													<MessageSquareIcon className="size-2.5" />
													{refsList.length}
												</Badge>
											) : null}
											{filesList.length > 0 ? (
												<Badge variant="secondary" className="h-5 shrink-0 gap-1 rounded-md border border-border bg-background/80 px-1.5 text-[10px] text-muted-foreground tabular-nums">
													<FileTypeIcon name={filesList[0]} className="size-2.5 shrink-0" />
													{filesList.length}
												</Badge>
											) : null}
											{quotesList.length > 0 ? (
												<Badge variant="secondary" className="h-5 shrink-0 gap-1 rounded-md border border-border bg-background/80 px-1.5 text-[10px] text-muted-foreground tabular-nums">
													{quotesList.some((q) => q.reply?.trim()) ? <ReplyIcon className="size-2.5" /> : <QuoteIcon className="size-2.5" />}
													{quotesList.length}
												</Badge>
											) : null}
											{summary.displayText ? (
												<span className={cn("min-w-0 flex-1 truncate", summary.mutedText ? "text-muted-foreground" : "text-foreground")}>
													{summary.displayText}
												</span>
											) : null}
										</div>
									</div>
								</div>

								{summary.expandable ? (
									<div
										data-slot="sticky-user-details"
										className="grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-data-[expanded]/sticky-control:grid-rows-[1fr] group-data-[expanded]/sticky-control:opacity-100"
									>
										<div className="min-h-0 overflow-hidden">
											<ScrollArea className={EXPANDED_SCROLL_CLASS}>
												<ScrollContent className="flex flex-col gap-2 px-3 py-2 in-data-has-overflow-y:pe-4">
													{statusBadge ? <div className="flex items-center">{statusBadge}</div> : null}

													{imagesList.length > 0 ? (
														<AttachmentGroup className="max-w-full">
															{imagesList.map((img, i) =>
																renderImage ? (
																	<span key={`${img.url}:${i}`} className="contents">
																		{renderImage(img, i)}
																	</span>
																) : (
																	<Attachment key={`${img.url}:${i}`} size="xs" orientation="vertical" className="w-20">
																		<AttachmentMedia variant="image">
																			<img src={img.url} alt={img.name} draggable={false} />
																		</AttachmentMedia>
																		{img.name ? (
																			<AttachmentContent>
																				<AttachmentTitle>{img.name}</AttachmentTitle>
																			</AttachmentContent>
																		) : null}
																	</Attachment>
																),
															)}
														</AttachmentGroup>
													) : null}

													{filesList.length > 0 ? (
														<AttachmentGroup className="max-w-full" role="group" aria-label="Attached files">
															{filesList.map((f) => (
																<Attachment key={f} size="xs">
																	<AttachmentMedia>
																		<FileTypeIcon name={f} />
																	</AttachmentMedia>
																	<AttachmentContent>
																		<AttachmentTitle>{f}</AttachmentTitle>
																	</AttachmentContent>
																</Attachment>
															))}
														</AttachmentGroup>
													) : null}

													{refsList.length > 0 ? (
														<AttachmentGroup className="max-w-full" role="group" aria-label="Referenced conversations">
															{refsList.map((ref) =>
																renderReference ? (
																	<span key={`${ref.agent}:${ref.session}`} className="contents">
																		{renderReference(ref)}
																	</span>
																) : (
																	<ConversationChip key={`${ref.agent}:${ref.session}`} reference={ref} showPreview={false} />
																),
															)}
														</AttachmentGroup>
													) : null}

													{quotesList.length > 0 ? (
														<div className="flex flex-col gap-2">
															{quotesList.map((q, i) => (
																<div key={i} className="flex min-w-0 flex-col items-start gap-1">
																	<QuoteChip
																		text={q.text}
																		className="bg-background whitespace-normal"
																		onOpen={onQuote && q.source ? () => onQuote(q) : undefined}
																	/>
																	{q.reply?.trim() ? (
																		<div className="flex min-w-0 gap-1.5 self-stretch border-l-2 border-border pl-2 text-sm">
																			<ReplyIcon className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
																			<span className="min-w-0 break-words whitespace-pre-wrap select-text">
																				<LinkedText text={q.reply.trim()} where={where} />
																			</span>
																		</div>
																	) : null}
																</div>
															))}
														</div>
													) : null}

													{safeText.trim() ? (
														<div className="whitespace-pre-wrap break-words text-read leading-relaxed text-foreground select-text">
															<LinkedText text={safeText} where={where} />
														</div>
													) : null}
												</ScrollContent>
											</ScrollArea>
										</div>
									</div>
								) : null}
							</>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
