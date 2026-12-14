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

const EXPANDED_SCROLL_CLASS = cn(SCROLL_LIST_CLASS, "flex max-h-[min(22rem,55cqh)] min-h-0 flex-col");

// Align `top-4` (16px) right below `ChatScrollViewport`'s 1rem top `scroll-fade` mask so the real
// bubble hands off at 100% opacity with zero top-edge pop.
const DOCK_TOP_PX = 16;
const BUBBLE_PAD_Y_PX = 8;
const HYSTERESIS_PX = 12;
const MORPH_DURATION_MS = 300;
const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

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
function visibleBoxOf(el: HTMLElement): { top: number; bottom: number; right: number; width: number; height: number; clipTop: number } {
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
		return { top, bottom, right, width, height: bottom - top, clipTop: t };
	}
	return { top: r.top, bottom: r.bottom, right: r.right, width: r.width, height: r.height, clipTop: 0 };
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
	const bubbleRef = useRef<HTMLDivElement>(null);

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
				if (bubble.dataset.morphing) return;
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
			if (bubble.dataset.morphing) {
				delete bubble.dataset.morphing;
				void bubble.offsetHeight;
			}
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
				if (next) anchor.dataset.stickyDocked = "";
				else delete anchor.dataset.stickyDocked;
				return;
			}

			const visual = findAnchorVisual(anchor);
			const shouldAnimate = animate && armed && !prefersReducedMotion();
			const textEl = bubble.querySelector<HTMLElement>('[data-slot="sticky-user-text"][data-clamped]');
			const fromBox = shouldAnimate ? (next ? visibleBoxOf(visual) : visibleBoxOf(bubble)) : null;
			const fromTextShift = shouldAnimate && !next && textEl ? Math.max(0, -translateYOf(textEl)) : 0;

			cancelAnims();
			docked = next;

			if (next) {
				anchor.dataset.stickyDocked = "";
				if (animate) lockHoverUntilPointerMoves();
			} else {
				delete anchor.dataset.stickyDocked;
				clearScrollLock();
			}
			setVisible(next);
			setTappedOpen(false);

			if (!fromBox) return;
			const vpRect = viewport.getBoundingClientRect();

			if (next) {
				// Never morph from an anchor that is already completely off-screen above/below the viewport
				// (e.g. initial load at bottom or programmatic jump) — settle directly with zero flash.
				if (fromBox.bottom <= vpRect.top + 4 || fromBox.top >= vpRect.bottom) return;

				const toRect = bubble.getBoundingClientRect();
				if (toRect.width <= 0 || toRect.height <= 0) return;
				restingStuckHeight = Math.min(toRect.height, 64);

				// Start at the real bubble's exact visible top (`vpRect.top` when already scrolled past
				// the top edge) — `[data-slot="sticky-user-turn"]` shares the same top fade mask as
				// `ChatScrollViewport`, so pixels in `0..16px` hand off seamlessly with zero flash.
				const visTop = Math.max(vpRect.top, fromBox.top);
				const approxFromH = clamp(fromBox.bottom - visTop, toRect.height, 240);
				const approxStartTop = fromBox.top >= vpRect.top ? fromBox.top : fromBox.bottom - approxFromH;
				const approxDy = clamp(approxStartTop - toRect.top, -24, 48);
				const fromLine1Top = fromBox.top - fromBox.clipTop;
				const unclampDuringDock = Boolean(
					textEl && (approxFromH > toRect.height + 1 || fromLine1Top - (toRect.top + approxDy) < -1),
				);

				// Unclamp plain text once before starting the WAAPI animation so the entire dock morph
				// runs 100% on the GPU compositor (`transform` + `clip-path`, zero per-frame layout/paint).
				if (unclampDuringDock) {
					bubble.dataset.morphing = "dock";
				}
				const morphRect = unclampDuringDock ? bubble.getBoundingClientRect() : toRect;
				const fromH = clamp(fromBox.bottom - visTop, toRect.height, Math.max(toRect.height, morphRect.height));
				const startTop = fromBox.top >= vpRect.top ? fromBox.top : fromBox.bottom - fromH;
				const dx = clamp(fromBox.right - morphRect.right, -64, 64);
				const dy = clamp(startTop - morphRect.top, -24, 48);
				const textStartY = unclampDuringDock && textEl ? clamp(fromLine1Top - (morphRect.top + dy), -240, 0) : 0;

				const startClipBottom = Math.max(0, morphRect.height - fromH);
				const endClipBottom = Math.max(0, morphRect.height - toRect.height);
				const startClipLeft = Math.max(0, morphRect.width - fromBox.width);
				const endClipLeft = Math.max(0, morphRect.width - toRect.width);
				const useClip = unclampDuringDock || startClipBottom > 0 || endClipBottom > 0 || startClipLeft > 0 || endClipLeft > 0;

				const boxAnim = bubble.animate(
					[
						{
							transform: `translate3d(${dx}px, ${dy}px, 0)`,
							...(useClip ? { clipPath: `inset(0px 0px ${startClipBottom}px ${startClipLeft}px round 0.75rem)` } : null),
						},
						{
							transform: "translate3d(0, 0, 0)",
							...(useClip ? { clipPath: `inset(0px 0px ${endClipBottom}px ${endClipLeft}px round 0.75rem)` } : null),
						},
					],
					{ duration: MORPH_DURATION_MS, easing: MORPH_EASING, fill: unclampDuringDock ? "forwards" : "none" },
				);
				activeAnims.push(boxAnim);

				if (unclampDuringDock && textEl) {
					// Clip the text scroll-area to the bubble's exact inner `py-2` content box (`8px` top/bottom)
					// so line 2 never bleeds into the bottom padding right before `settled` restores `1lh` (zero FOUC).
					const scrollAreaEl = bubble.querySelector<HTMLElement>('[data-slot="scroll-area"]');
					if (scrollAreaEl) {
						const startTextClipTop = fromBox.top < vpRect.top ? 0 : BUBBLE_PAD_Y_PX;
						const startTextClipBottom = Math.max(0, startClipBottom + BUBBLE_PAD_Y_PX);
						const endTextClipBottom = Math.max(0, endClipBottom + BUBBLE_PAD_Y_PX);
						activeAnims.push(
							scrollAreaEl.animate(
								[
									{ clipPath: `inset(${startTextClipTop}px 0px ${startTextClipBottom}px ${startClipLeft}px)` },
									{ clipPath: `inset(${BUBBLE_PAD_Y_PX}px 0px ${endTextClipBottom}px ${endClipLeft}px)` },
								],
								{ duration: MORPH_DURATION_MS, easing: MORPH_EASING, fill: "forwards" },
							),
						);
					}
					if (textStartY < -1) {
						activeAnims.push(
							textEl.animate(
								[{ transform: `translate3d(0, ${textStartY}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
								{ duration: MORPH_DURATION_MS, easing: MORPH_EASING },
							),
						);
						const fadeTop = bubble.querySelector<HTMLElement>('[data-slot="sticky-user-fade-top"]');
						if (fadeTop) {
							activeAnims.push(
								fadeTop.animate(
									[{ opacity: 0, offset: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.72 }, { opacity: 0, offset: 1 }],
									{ duration: MORPH_DURATION_MS, easing: "linear" },
								),
							);
						}
						const fadeBottom = bubble.querySelector<HTMLElement>('[data-slot="sticky-user-fade-bottom"]');
						if (fadeBottom) {
							activeAnims.push(
								fadeBottom.animate(
									[
										{ transform: `translate3d(0, ${Math.max(0, fromH - 16)}px, 0)`, opacity: 0.9, offset: 0 },
										{ transform: `translate3d(0, ${Math.max(0, (fromH + toRect.height) / 2 - 16)}px, 0)`, opacity: 1, offset: 0.3 },
										{ transform: `translate3d(0, ${Math.max(0, toRect.height - 16)}px, 0)`, opacity: 1, offset: 0.72 },
										{ transform: `translate3d(0, ${Math.max(0, toRect.height - 16)}px, 0)`, opacity: 0, offset: 1 },
									],
									{ duration: MORPH_DURATION_MS, easing: MORPH_EASING },
								),
							);
						}
					}
				} else if (!unclampDuringDock) {
					const chromeEl = bubble.querySelector<HTMLElement>('[data-slot="sticky-user-chrome"]');
					if (chromeEl) {
						activeAnims.push(
							chromeEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MORPH_DURATION_MS, easing: MORPH_EASING }),
						);
					}
				}

				boxAnim.onfinish = () => {
					if (!activeAnims.includes(boxAnim)) return;
					const finished = activeAnims;
					activeAnims = [];
					if (bubble.dataset.morphing === "dock") {
						// Lock transitions for 1 frame while restoring the 1-line clamp so clearing
						// `fill: "forwards"` never bounces, then let `sticky-user-chrome` fade in via GPU `opacity`.
						bubble.dataset.morphing = "settled";
						void bubble.offsetHeight;
						for (const a of finished) a.cancel();
						window.requestAnimationFrame(() => {
							if (bubble.dataset.morphing === "settled") delete bubble.dataset.morphing;
						});
					} else {
						for (const a of finished) a.cancel();
					}
				};
				boxAnim.oncancel = () => {
					if (activeAnims.includes(boxAnim)) {
						activeAnims = activeAnims.filter((a) => a !== boxAnim);
						if (bubble.dataset.morphing === "dock") delete bubble.dataset.morphing;
					}
				};
			} else {
				const toRect = visual.getBoundingClientRect();
				if (toRect.width <= 0 || toRect.height <= 0 || toRect.top > vpRect.bottom || toRect.bottom <= vpRect.top + 4) return;

				const dx = clamp(fromBox.right - toRect.right, -64, 64);
				const clipLeft = Math.max(0, toRect.width - fromBox.width);
				const heightDiff = Math.max(0, toRect.height - fromBox.height);

				// Align the real bubble's currently visible text directly onto `fromBox` (`fromTextShift`
				// preserves exact text continuity even when interrupting an in-progress dock morph).
				const exactDy = fromBox.top - fromTextShift - toRect.top;
				const dy = clamp(exactDy, -120, 240);
				const clipTop = clamp(fromTextShift + (exactDy - dy), 0, heightDiff);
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
					data-slot="sticky-user-turn-control"
					data-expanded={tappedOpen ? "" : undefined}
					className="group/sticky-control relative flex w-fit max-w-[80%] min-w-0 justify-end"
				>
					<div
						ref={bubbleRef}
						data-slot="sticky-user-bubble"
						data-expandable={summary.expandable ? "" : undefined}
						data-expanded={tappedOpen ? "" : undefined}
						onClick={handleBubbleClick}
						className="relative flex w-fit max-w-full min-w-0 cursor-pointer flex-col rounded-xl bg-muted px-3 text-read leading-relaxed text-foreground"
					>
						<span
							aria-hidden
							data-slot="sticky-user-chrome"
							className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-sm transition-[opacity,box-shadow] duration-200 group-hover/sticky-control:shadow-md group-focus-within/sticky-control:shadow-md"
						/>
						{isPlainTextOnly ? (
							<>
								<span
									aria-hidden
									data-slot="sticky-user-fade-top"
									className="pointer-events-none absolute inset-x-0 top-0 z-10 h-4 rounded-t-xl bg-gradient-to-b from-muted from-45% to-transparent opacity-0"
								/>
								<span
									aria-hidden
									data-slot="sticky-user-fade-bottom"
									className="pointer-events-none absolute inset-x-0 top-0 z-10 h-4 rounded-b-xl bg-gradient-to-t from-muted from-45% to-transparent opacity-0"
								/>
								<ScrollArea className={EXPANDED_SCROLL_CLASS}>
									<ScrollContent className="py-2">
										<div
											data-slot="sticky-user-text"
											data-clamped={summary.expandable ? "" : undefined}
											className="min-w-0 break-words whitespace-pre-wrap select-text"
										>
											<LinkedText text={safeText} where={where} />
										</div>
									</ScrollContent>
								</ScrollArea>
							</>
						) : (
							<>
								{/* Unified 1-line compact row: collapses smoothly as full details expand on hover. */}
								<div
									data-slot="sticky-user-compact-wrap"
									className={cn(
										"grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
										summary.expandable
											? tappedOpen
												? "grid-rows-[0fr] opacity-0"
												: "grid-rows-[1fr] opacity-100 group-hover/sticky-control:grid-rows-[0fr] group-hover/sticky-control:opacity-0 group-focus-within/sticky-control:grid-rows-[0fr] group-focus-within/sticky-control:opacity-0"
											: "grid-rows-[1fr] opacity-100",
									)}
								>
									<div className="min-h-0 overflow-hidden">
										<div data-slot="sticky-user-compact" className="flex min-w-0 items-center gap-1.5 py-2">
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
										className={cn(
											"grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
											tappedOpen
												? "grid-rows-[1fr] opacity-100"
												: "grid-rows-[0fr] opacity-0 group-hover/sticky-control:grid-rows-[1fr] group-hover/sticky-control:opacity-100 group-focus-within/sticky-control:grid-rows-[1fr] group-focus-within/sticky-control:opacity-100",
										)}
									>
										<div className="min-h-0 overflow-hidden">
											<ScrollArea className={EXPANDED_SCROLL_CLASS}>
												<ScrollContent className="flex flex-col gap-2 py-2 in-data-has-overflow-y:pe-2">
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
