import { cn } from "cn";
import { ArrowUpIcon, CircleCheckIcon, ClockIcon, MessageSquareIcon, QuoteIcon, ReplyIcon } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ConversationChip } from "@/components/conversation-chip";
import { fileIconOf } from "@/components/file-icon";
import { HoverTooltip } from "@/components/hover-tooltip";
import { opening, QuoteChip } from "@/components/quote-chip";
import { SCROLL_LIST_CLASS, ScrollContent } from "@/components/scroll-content";
import { Attachment, AttachmentContent, AttachmentGroup, AttachmentMedia, AttachmentTitle } from "@/components/ui/attachment";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LinkedText, type Where } from "../markdown.tsx";
import type { OwnerImage, SentQuote, SentReference } from "../model.ts";
import { plural } from "../text.ts";

export type StickyUserStatus = "queued" | "steered" | "read";

export interface StickyQuestionAnswer {
	count: number;
	summary: string;
}

export interface StickyUserTurnProps {
	/** Identity of the anchored message so docking resets cleanly when the owner sends a new turn. */
	anchorKey?: string;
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
	/** Summary when the owner's last interaction was an absorbed QuestionCard answer. */
	questionAnswer?: StickyQuestionAnswer;
	/** Timestamp when the message was sent. */
	at?: number;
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
	replyQuotesCount: number;
}

/**
 * Computes the single-line summary and expandability of the owner's last message across every
 * `OwnerTurn` configuration (plain text, multi-line, image-only, files, conversation references,
 * quotes, quote replies, queued/steered, and absorbed question answers).
 */
export function summarizeStickyTurn({
	text,
	images,
	files,
	references,
	quotes,
	questionAnswer,
}: Pick<StickyUserTurnProps, "text" | "images" | "files" | "references" | "quotes" | "questionAnswer">): StickyTurnSummary {
	const safeText = text ?? "";
	const lines = safeText
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	const firstLine = lines[0] ?? "";
	const imagesCount = images?.length ?? 0;
	const filesCount = files?.length ?? 0;
	const refsCount = references?.length ?? 0;
	const quotesCount = quotes?.length ?? 0;
	const replyQuotes = quotes?.filter((q) => q.reply?.trim()) ?? [];
	const totalAttachments = imagesCount + filesCount + refsCount + quotesCount;

	let displayText = "";
	let mutedText = false;
	if (questionAnswer) {
		displayText = questionAnswer.summary || firstLine || plural(questionAnswer.count, "answer");
		mutedText = true;
	} else if (firstLine) {
		displayText = firstLine;
	} else if (replyQuotes.length > 0) {
		displayText = replyQuotes[0].reply!.trim();
	} else if (imagesCount > 0 && filesCount === 0 && refsCount === 0 && quotesCount === 0) {
		displayText = imagesCount === 1 ? images![0].name || "Image" : plural(imagesCount, "image");
		mutedText = true;
	} else if (filesCount > 0 && imagesCount === 0 && refsCount === 0 && quotesCount === 0) {
		displayText = filesCount === 1 ? files![0] : plural(filesCount, "file");
		mutedText = true;
	} else if (refsCount > 0 && imagesCount === 0 && filesCount === 0 && quotesCount === 0) {
		displayText = refsCount === 1 ? references![0].title?.trim() || references![0].session : plural(refsCount, "conversation");
		mutedText = true;
	} else if (quotesCount > 0) {
		displayText = opening(quotes![0].text, 64);
		mutedText = true;
	} else {
		const parts = [
			imagesCount ? plural(imagesCount, "image") : "",
			filesCount ? plural(filesCount, "file") : "",
			refsCount ? plural(refsCount, "conversation") : "",
			quotesCount ? plural(quotesCount, "quote") : "",
		].filter(Boolean);
		displayText = parts.join(" · ");
		mutedText = true;
	}

	const expandable =
		Boolean(questionAnswer) ||
		totalAttachments > 0 ||
		lines.length > 1 ||
		firstLine.length > 48;

	return {
		lines,
		firstLine,
		displayText,
		mutedText,
		hasAttachments: totalAttachments > 0,
		expandable,
		replyQuotesCount: replyQuotes.length,
	};
}

/**
 * Avoids duplicating Turn 1 right under `ConvHead` when `ConvHead` already displays that exact
 * short single-line prompt and the message carries no attachments, chips, quotes, or extra lines.
 */
export function shouldShowStickyUserTurn({
	text,
	images,
	files,
	references,
	quotes,
	status,
	questionAnswer,
	isFirstPrompt,
	convHeadShowsPrompt,
}: Pick<StickyUserTurnProps, "text" | "images" | "files" | "references" | "quotes" | "status" | "questionAnswer"> & {
	isFirstPrompt: boolean;
	convHeadShowsPrompt: boolean;
}): boolean {
	const summary = summarizeStickyTurn({ text, images, files, references, quotes, questionAnswer });
	if (!summary.displayText && !summary.hasAttachments && !questionAnswer) return false;
	if (
		isFirstPrompt &&
		convHeadShowsPrompt &&
		!questionAnswer &&
		!status &&
		!summary.hasAttachments &&
		summary.lines.length <= 1 &&
		summary.firstLine.length <= 72
	) {
		return false;
	}
	return true;
}

const EXPANDED_SCROLL_CLASS = cn(SCROLL_LIST_CLASS, "flex max-h-[min(22rem,55cqh)] min-h-0 flex-col");

// Docking geometry: trigger only when the real message's bottom edge exits into the sticky bubble's
// vertical slot (`top-3` + resting bubble height), with a 4px hysteresis band to avoid trackpad jitter.
const DOCK_TOP_PX = 12;
const DEFAULT_STUCK_HEIGHT_PX = 44;
const HYSTERESIS_PX = 4;
const MORPH_DURATION_MS = 260;
const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

const STATUS_LABEL: Record<StickyUserStatus, string> = {
	queued: "queued",
	steered: "next up",
	read: "read",
};

interface CompactChip {
	key: string;
	kind: "conv" | "file" | "quote" | "reply";
	label: string;
	fileName?: string;
}

function clamp(n: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, n));
}

function prefersReducedMotion(): boolean {
	return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Picks the exact visual box inside `[data-last-user-anchor]` to morph from/into:
 * - Plain `OwnerTurn` (no sibling media/chips above the bubble): the `[data-slot="bubble-content"]` itself.
 * - Rich `OwnerTurn` (images/files/refs stacked above the bubble): `[data-slot="message-content"]`.
 * - Absorbed `QuestionCard`: its root card element.
 */
function findAnchorVisual(anchor: HTMLElement): HTMLElement {
	const msgContent = anchor.querySelector<HTMLElement>('[data-slot="message-content"]');
	if (msgContent) {
		const bubble = msgContent.querySelector<HTMLElement>('[data-slot="bubble-content"]');
		const hasLeadingAttachments = Boolean(
			msgContent.querySelector('[data-slot="attachment"], [data-slot="attachment-group"], [data-slot="conversation-chip"]'),
		);
		if (bubble && !hasLeadingAttachments) return bubble;
		return msgContent;
	}
	return (anchor.firstElementChild as HTMLElement | null) ?? anchor;
}

function CompactFileIcon({ name }: { name: string }) {
	const Icon = fileIconOf(name);
	return <Icon className="size-3 shrink-0 text-muted-foreground" />;
}

function ExpandedFileChip({ name }: { name: string }) {
	const Icon = fileIconOf(name);
	return (
		<Attachment size="xs">
			<AttachmentMedia>
				<Icon />
			</AttachmentMedia>
			<AttachmentContent>
				<AttachmentTitle>{name}</AttachmentTitle>
			</AttachmentContent>
		</Attachment>
	);
}

/**
 * Sticky last owner message that physically docks and morphs from the real `OwnerTurn` bubble
 * into a 1-line clamped bubble at `top-3` (and smoothly flies back and unfolds into the real
 * message when scrolling up) via interruptible live-DOM WAAPI FLIP — zero scroll freeze, zero
 * layout shift in `ChatScrollViewport`, and smooth in-place hover expansion with no popover.
 */
export function StickyUserTurn({
	anchorKey,
	text,
	images,
	files,
	references,
	quotes,
	status,
	questionAnswer,
	where,
	renderReference,
	renderImage,
	onQuote,
	onJump,
	alwaysVisible = false,
	defaultExpanded = false,
	className,
}: StickyUserTurnProps) {
	const [docked, setDocked] = useState(alwaysVisible);
	const [tappedOpen, setTappedOpen] = useState(defaultExpanded);

	const rootRef = useRef<HTMLDivElement>(null);
	const bubbleRef = useRef<HTMLDivElement>(null);
	const dockedRef = useRef(alwaysVisible);
	const anchorRef = useRef<HTMLElement | null>(null);
	const activeAnimRef = useRef<Animation | null>(null);
	const pendingMorphRef = useRef<{ kind: "dock" | "undock"; fromRect: DOMRect } | null>(null);

	const safeText = text ?? "";
	const summary = summarizeStickyTurn({ text: safeText, images, files, references, quotes, questionAnswer });

	const imagesList = images ?? [];
	const filesList = files ?? [];
	const refsList = references ?? [];
	const quotesList = quotes ?? [];
	const hasBodyText = Boolean(summary.firstLine || summary.replyQuotesCount > 0 || questionAnswer);

	// Image thumbnails: up to 3 overlapped thumbs for image-only messages, up to 2 when paired with text.
	const maxThumbs = hasBodyText ? 2 : 3;
	const shownImages = imagesList.slice(0, maxThumbs);
	const hiddenImagesCount = Math.max(0, imagesList.length - shownImages.length);

	const compactChips: CompactChip[] = [];
	if (summary.replyQuotesCount > 0) {
		compactChips.push({
			key: "quote-replies",
			kind: "reply",
			label: plural(summary.replyQuotesCount, "quoted reply"),
		});
	}
	for (const ref of refsList) {
		compactChips.push({
			key: `ref:${ref.agent}:${ref.session}`,
			kind: "conv",
			label: ref.title?.trim() || ref.session,
		});
	}
	for (const f of filesList) {
		compactChips.push({
			key: `file:${f}`,
			kind: "file",
			label: f,
			fileName: f,
		});
	}
	if (summary.replyQuotesCount === 0) {
		for (let i = 0; i < quotesList.length; i++) {
			compactChips.push({
				key: `quote:${i}`,
				kind: "quote",
				label: opening(quotesList[i].text, 28),
			});
		}
	}

	const hideRedundantSingleChip =
		!hasBodyText &&
		imagesList.length === 0 &&
		((filesList.length === 1 && refsList.length === 0 && quotesList.length === 0) ||
			(refsList.length === 1 && filesList.length === 0 && quotesList.length === 0) ||
			(quotesList.length === 1 && filesList.length === 0 && refsList.length === 0));

	const maxInlineChips = hideRedundantSingleChip ? 0 : shownImages.length > 0 ? 1 : 2;
	const visibleChips = compactChips.slice(0, maxInlineChips);
	const overflowCount = Math.max(0, compactChips.length - visibleChips.length) + hiddenImagesCount;

	// Text-only messages share the exact same text flow so line 1 stays pinned while lines 2..N unfold.
	const isPlainTextOnly = !summary.hasAttachments && !questionAnswer && !status;

	// Track the sibling scroll viewport & `[data-last-user-anchor]` to dock/undock with real FLIP morphs.
	useEffect(() => {
		if (alwaysVisible) {
			dockedRef.current = true;
			setDocked(true);
			return;
		}

		const scroller = rootRef.current?.closest<HTMLElement>('[data-slot="message-scroller"]');
		const viewport = scroller?.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]');
		if (!scroller || !viewport) return;

		const clearAnchor = () => {
			if (anchorRef.current) {
				delete anchorRef.current.dataset.stickyDocked;
				anchorRef.current = null;
			}
			activeAnimRef.current?.cancel();
			activeAnimRef.current = null;
			pendingMorphRef.current = null;
			if (bubbleRef.current) delete bubbleRef.current.dataset.morphing;
		};

		const applyDocked = (next: boolean, animate: boolean) => {
			const anchor = scroller.querySelector<HTMLElement>("[data-last-user-anchor]");
			if (anchor !== anchorRef.current) {
				if (anchorRef.current) delete anchorRef.current.dataset.stickyDocked;
				anchorRef.current = anchor;
			}
			if (!anchor) {
				if (dockedRef.current) {
					dockedRef.current = false;
					setDocked(false);
				}
				return;
			}
			if (next === dockedRef.current) {
				if (next) anchor.dataset.stickyDocked = "";
				else delete anchor.dataset.stickyDocked;
				return;
			}

			const visual = findAnchorVisual(anchor);
			const shouldAnimate = animate && !prefersReducedMotion();

			// Capture the live visual rect before swapping visibility so mid-flight reversals stay seamless.
			if (shouldAnimate) {
				if (next) {
					const fromRect = visual.getBoundingClientRect();
					pendingMorphRef.current = { kind: "dock", fromRect };
				} else if (bubbleRef.current) {
					const fromRect = bubbleRef.current.getBoundingClientRect();
					pendingMorphRef.current = { kind: "undock", fromRect };
				}
			} else {
				pendingMorphRef.current = null;
			}

			activeAnimRef.current?.cancel();
			activeAnimRef.current = null;
			if (bubbleRef.current) delete bubbleRef.current.dataset.morphing;

			if (next) anchor.dataset.stickyDocked = "";
			else delete anchor.dataset.stickyDocked;

			dockedRef.current = next;
			setTappedOpen(false);
			setDocked(next);
		};

		const sync = (animate: boolean) => {
			if (scroller.hasAttribute("data-pending-scroll")) {
				applyDocked(false, false);
				return;
			}
			const anchor = scroller.querySelector<HTMLElement>("[data-last-user-anchor]");
			if (!anchor) {
				applyDocked(false, false);
				return;
			}
			const vpRect = viewport.getBoundingClientRect();
			if (vpRect.height <= 0) return;
			// Measure the untransformed anchor's bottom edge so tall/multi-line messages scroll naturally
			// through the viewport and only dock/morph as they actually exit the top.
			const anchorRect = anchor.getBoundingClientRect();
			const relBottom = anchorRect.bottom - vpRect.top;
			const stuckHeight =
				dockedRef.current && bubbleRef.current
					? Math.min(bubbleRef.current.getBoundingClientRect().height || DEFAULT_STUCK_HEIGHT_PX, 64)
					: DEFAULT_STUCK_HEIGHT_PX;
			const dockBottom = DOCK_TOP_PX + stuckHeight;
			const next = dockedRef.current ? relBottom <= dockBottom + HYSTERESIS_PX : relBottom <= dockBottom;
			applyDocked(next, animate);
		};

		// Reset cleanly when the anchored message changes, then sync without animating initial scroll restore.
		clearAnchor();
		dockedRef.current = false;
		setDocked(false);
		sync(false);
		const raf = window.requestAnimationFrame(() => sync(false));

		const onScroll = () => sync(true);
		viewport.addEventListener("scroll", onScroll, { passive: true });
		const ro = new ResizeObserver(() => sync(false));
		ro.observe(viewport);

		return () => {
			window.cancelAnimationFrame(raf);
			viewport.removeEventListener("scroll", onScroll);
			ro.disconnect();
			clearAnchor();
		};
	}, [alwaysVisible, anchorKey]);

	// Execute the FLIP morph synchronously before paint right after `docked` flips.
	useLayoutEffect(() => {
		const pending = pendingMorphRef.current;
		if (!pending) return;
		pendingMorphRef.current = null;

		const scroller = rootRef.current?.closest<HTMLElement>('[data-slot="message-scroller"]');
		const viewport = scroller?.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]');
		const anchor = anchorRef.current ?? scroller?.querySelector<HTMLElement>("[data-last-user-anchor]") ?? null;
		const bubble = bubbleRef.current;
		if (!scroller || !viewport || !anchor || !bubble) return;

		if (pending.kind === "dock" && docked) {
			const vpRect = viewport.getBoundingClientRect();
			const toRect = bubble.getBoundingClientRect();
			if (toRect.width <= 0 || toRect.height <= 0) return;

			const fromRect = pending.fromRect;
			const dx = clamp(fromRect.right - toRect.right, -64, 64);
			// Morph from the exiting visible slice of the real bubble so tall messages that already
			// scrolled partially offscreen settle cleanly from their remaining bottom strip instead
			// of popping back down over the transcript.
			const visTop = Math.max(vpRect.top, fromRect.top);
			const fromH = clamp(fromRect.bottom - visTop, toRect.height, 96);
			const startTop = fromRect.top >= vpRect.top ? fromRect.top : fromRect.bottom - fromH;
			const dy = clamp(startTop - toRect.top, -24, 48);
			const fromW = clamp(fromRect.width, toRect.width * 0.65, toRect.width * 1.35);
			const toStyle = window.getComputedStyle(bubble);
			const toShadow = toStyle.boxShadow && toStyle.boxShadow !== "none" ? toStyle.boxShadow : "0 1px 2px 0 rgb(0 0 0 / 0.14)";
			const toBorder = toStyle.borderColor || "transparent";

			// Temporarily unclamp plain text so lines 2..N remain visible while the bubble folds down to 1 line.
			// Use `fill: "forwards"` so height stays locked at `toRect.height` until `onfinish` restores the
			// 1-line clamp without triggering the hover-collapse CSS transition.
			bubble.dataset.morphing = "dock";
			const anim = bubble.animate(
				[
					{
						transform: `translate3d(${dx}px, ${dy}px, 0)`,
						width: `${fromW}px`,
						height: `${fromH}px`,
						boxShadow: "0 0 0 0 transparent",
						borderColor: "transparent",
					},
					{
						transform: "translate3d(0, 0, 0)",
						width: `${toRect.width}px`,
						height: `${toRect.height}px`,
						boxShadow: toShadow,
						borderColor: toBorder,
					},
				],
				{ duration: MORPH_DURATION_MS, easing: MORPH_EASING, fill: "forwards" },
			);
			activeAnimRef.current = anim;
			anim.onfinish = () => {
				if (activeAnimRef.current !== anim) return;
				activeAnimRef.current = null;
				// Swap back to the resting 1-line clamp with CSS transitions disabled for 1 frame so
				// removing `fill: "forwards"` never bounces to `auto` or replays the hover-collapse curve.
				bubble.dataset.morphing = "settled";
				void bubble.offsetHeight;
				anim.cancel();
				window.requestAnimationFrame(() => {
					if (bubble.dataset.morphing === "settled") delete bubble.dataset.morphing;
				});
			};
			anim.oncancel = () => {
				if (activeAnimRef.current === anim) {
					activeAnimRef.current = null;
					if (bubble.dataset.morphing === "dock") delete bubble.dataset.morphing;
				}
			};
		} else if (pending.kind === "undock" && !docked) {
			const visual = findAnchorVisual(anchor);
			const vpRect = viewport.getBoundingClientRect();
			const toRect = visual.getBoundingClientRect();
			// Skip the fly-back morph if the user jumped far above the message (anchor offscreen below).
			if (toRect.width <= 0 || toRect.height <= 0 || toRect.top > vpRect.bottom) return;

			const fromRect = pending.fromRect;
			const dx = clamp(fromRect.right - toRect.right, -64, 64);
			const clipLeft = Math.max(0, toRect.width - fromRect.width);
			const heightDiff = Math.max(0, toRect.height - fromRect.height);

			// When a tall message re-enters from the top (`toRect.top < vpRect.top`), align its bottom edge
			// to the sticky bubble's bottom and clip from the top so the visible strip matches 1:1.
			// When fully in view (e.g. jump-to-message or fast flick up), align top and unfold downward.
			const emergingFromTop = toRect.top < vpRect.top && heightDiff > 0;
			const dy = emergingFromTop
				? clamp(fromRect.bottom - toRect.bottom, -96, 24)
				: clamp(fromRect.top - toRect.top, -120, 36);
			const clipTop = emergingFromTop ? heightDiff : 0;
			const clipBottom = emergingFromTop ? 0 : heightDiff;

			// Animate only transform + clip-path on the real bubble: zero layout shift in ChatScrollViewport.
			const anim = visual.animate(
				[
					{
						transform: `translate3d(${dx}px, ${dy}px, 0)`,
						clipPath: `inset(${clipTop}px 0px ${clipBottom}px ${clipLeft}px round 0.75rem)`,
						boxShadow: "0 1px 2px 0 rgb(0 0 0 / 0.14)",
					},
					{
						transform: "translate3d(0, 0, 0)",
						clipPath: "inset(0px 0px 0px 0px round 0.75rem)",
						boxShadow: "0 0 0 0 transparent",
					},
				],
				{ duration: MORPH_DURATION_MS - 20, easing: MORPH_EASING },
			);
			activeAnimRef.current = anim;
			const cleanup = () => {
				if (activeAnimRef.current === anim) activeAnimRef.current = null;
			};
			anim.onfinish = cleanup;
			anim.oncancel = cleanup;
		}
	}, [docked]);

	const handleJump = () => {
		setTappedOpen(false);
		onJump();
	};

	const handleBubbleClick = (e: React.MouseEvent<HTMLDivElement>) => {
		const target = e.target as HTMLElement;
		if (target.closest("a, button, [role='button']")) return;
		if (window.getSelection()?.toString()) return;
		// On touch devices (no hover), tap toggles expanded view when expandable; otherwise jump to message.
		if (summary.expandable && window.matchMedia("(hover: none)").matches) {
			setTappedOpen((v) => !v);
			return;
		}
		handleJump();
	};

	const statusBadge = status ? (
		<Badge variant="secondary" className="h-5 shrink-0 gap-1 bg-background/80 px-1.5 text-[10px] font-medium text-warn">
			<ClockIcon className="size-2.5" />
			{STATUS_LABEL[status]}
		</Badge>
	) : null;

	const answerBadge = questionAnswer ? (
		<Badge variant="secondary" className="h-5 shrink-0 gap-1 bg-background/80 px-1.5 text-[10px] font-medium text-primary">
			<CircleCheckIcon className="size-2.5" />
			{questionAnswer.count > 1 ? `Answers · ${questionAnswer.count}` : "Answer"}
		</Badge>
	) : null;

	const isVisible = alwaysVisible || docked;

	return (
		<div
			ref={rootRef}
			data-slot="sticky-user-turn"
			data-docked={isVisible ? "" : undefined}
			data-always-visible={alwaysVisible ? "" : undefined}
			aria-hidden={!isVisible || undefined}
			className={cn("pointer-events-none absolute inset-x-0 top-3 z-10", className)}
		>
			<div className="mx-auto flex w-full max-w-3xl justify-end px-7">
				<div
					data-slot="sticky-user-turn-control"
					data-expanded={tappedOpen ? "" : undefined}
					className="group/sticky-control relative flex w-fit max-w-[80%] min-w-0 justify-end"
				>
					{/* Quiet scroll-back button outside the left edge of the bubble, revealed on hover/focus so
					    the resting stuck bubble stays pixel-for-pixel identical to the real OwnerTurn bubble. */}
					<div
						className={cn(
							"absolute top-2 -left-9 flex items-center pr-2 transition-opacity duration-150",
							tappedOpen
								? "opacity-100"
								: "pointer-events-none opacity-0 group-hover/sticky-control:pointer-events-auto group-hover/sticky-control:opacity-100 group-focus-within/sticky-control:pointer-events-auto group-focus-within/sticky-control:opacity-100",
						)}
					>
						<HoverTooltip>
							<TooltipTrigger
								render={
									<Button
										variant="secondary"
										size="icon-xs"
										data-slot="sticky-user-jump"
										aria-label="Scroll to your last message"
										tabIndex={isVisible ? 0 : -1}
										onClick={(e) => {
											e.stopPropagation();
											handleJump();
										}}
										className="rounded-full border border-border/60 bg-muted/95 text-muted-foreground shadow-xs hover:text-foreground"
									/>
								}
							>
								<ArrowUpIcon />
							</TooltipTrigger>
							<TooltipContent side="bottom">Scroll to your last message</TooltipContent>
						</HoverTooltip>
					</div>

					<div
						ref={bubbleRef}
						data-slot="sticky-user-bubble"
						data-expandable={summary.expandable ? "" : undefined}
						data-expanded={tappedOpen ? "" : undefined}
						onClick={handleBubbleClick}
						className={cn(
							"relative flex w-fit max-w-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border border-border/45 bg-muted px-3 py-2 text-read leading-relaxed text-foreground shadow-sm transition-[border-color,box-shadow] duration-200 group-hover/sticky-control:border-border/80 group-hover/sticky-control:shadow-md group-focus-within/sticky-control:border-border/80 group-focus-within/sticky-control:shadow-md",
						)}
					>
						{isPlainTextOnly ? (
							<ScrollArea className={EXPANDED_SCROLL_CLASS}>
								<ScrollContent>
									<div
										data-slot="sticky-user-text"
										data-clamped={summary.expandable ? "" : undefined}
										className="min-w-0 break-words whitespace-pre-wrap select-text"
									>
										<LinkedText text={safeText} where={where} />
									</div>
								</ScrollContent>
							</ScrollArea>
						) : (
							<>
								{/* Compact 1-line stuck row: smoothly collapses out when the full bubble expands on hover
								    so text and thumbnails are never shown twice. */}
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
										<div data-slot="sticky-user-compact" className="flex min-w-0 items-center gap-1.5">
											{statusBadge}
											{answerBadge}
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
												</span>
											) : null}
											{/* Wide container: typed compact chips with +N overflow budget. */}
											{visibleChips.length > 0 ? (
												<span className="hidden shrink-0 items-center gap-1 @sm:inline-flex">
													{visibleChips.map((chip) => (
														<Badge
															key={chip.key}
															variant="secondary"
															className={cn(
																"h-5 max-w-32 shrink-0 gap-1 rounded-md border px-1.5 text-[11px] font-normal",
																chip.kind === "conv"
																	? "border-info/30 bg-info/15 text-info"
																	: "border-border bg-background/80 text-foreground",
															)}
														>
															{chip.kind === "conv" ? (
																<MessageSquareIcon className="size-3 shrink-0" />
															) : chip.kind === "file" && chip.fileName ? (
																<CompactFileIcon name={chip.fileName} />
															) : chip.kind === "reply" ? (
																<ReplyIcon className="size-3 shrink-0 text-muted-foreground" />
															) : (
																<QuoteIcon className="size-3 shrink-0 text-muted-foreground" />
															)}
															<span className="truncate">{chip.label}</span>
														</Badge>
													))}
													{overflowCount > 0 ? (
														<Badge variant="secondary" className="h-5 shrink-0 rounded-md bg-background/80 px-1.5 text-[10px] font-medium text-muted-foreground tabular-nums">
															+{overflowCount}
														</Badge>
													) : null}
												</span>
											) : overflowCount > 0 ? (
												<Badge variant="secondary" className="hidden h-5 shrink-0 rounded-md bg-background/80 px-1.5 text-[10px] font-medium text-muted-foreground tabular-nums @sm:inline-flex">
													+{overflowCount}
												</Badge>
											) : null}
											{/* Narrow container (< 384px): icon + count badges so the prompt text keeps breathing room. */}
											{filesList.length > 0 || refsList.length > 0 || quotesList.length > 0 ? (
												<span className="inline-flex shrink-0 items-center gap-1 @sm:hidden">
													{refsList.length > 0 ? (
														<Badge variant="secondary" className="h-5 shrink-0 gap-1 rounded-md border border-info/30 bg-info/15 px-1 text-[10px] text-info tabular-nums">
															<MessageSquareIcon className="size-2.5" />
															{refsList.length}
														</Badge>
													) : null}
													{filesList.length > 0 ? (
														<Badge variant="secondary" className="h-5 shrink-0 gap-1 rounded-md border border-border bg-background/80 px-1 text-[10px] text-muted-foreground tabular-nums">
															<CompactFileIcon name={filesList[0]} />
															{filesList.length}
														</Badge>
													) : null}
													{quotesList.length > 0 ? (
														<Badge variant="secondary" className="h-5 shrink-0 gap-1 rounded-md border border-border bg-background/80 px-1 text-[10px] text-muted-foreground tabular-nums">
															<QuoteIcon className="size-2.5" />
															{quotesList.length}
														</Badge>
													) : null}
												</span>
											) : null}
											{summary.displayText ? (
												<span
													className={cn(
														"min-w-0 flex-1 truncate",
														summary.mutedText ? "text-muted-foreground" : "text-foreground",
													)}
												>
													{summary.displayText}
												</span>
											) : null}
										</div>
									</div>
								</div>

								{/* Smooth in-place hover expansion (grid-template-rows 0fr -> 1fr): full attachments + unwrapped text. */}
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
												<ScrollContent className="flex flex-col gap-2 in-data-has-overflow-y:pe-2">
													{statusBadge || answerBadge ? (
														<div className="flex flex-wrap items-center gap-1.5">
															{statusBadge}
															{answerBadge}
														</div>
													) : null}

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
																<ExpandedFileChip key={f} name={f} />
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
													) : questionAnswer?.summary ? (
														<div className="text-read leading-relaxed text-foreground select-text">{questionAnswer.summary}</div>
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
