import { cn } from "cn";
import { ArrowUpIcon, ClockIcon, MessageSquareIcon, QuoteIcon, ReplyIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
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

// Dock only as the real message's bottom exits into the sticky bubble's vertical slot (`top-3` + height).
const DOCK_TOP_PX = 12;
const DEFAULT_STUCK_HEIGHT_PX = 44;
const HYSTERESIS_PX = 4;
const MORPH_DURATION_MS = 250;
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

/** Picks the exact visual box inside `[data-last-user-anchor]` (`bubble-content` or `message-content`). */
function findAnchorVisual(anchor: HTMLElement): HTMLElement {
	const msgContent = anchor.querySelector<HTMLElement>('[data-slot="message-content"]');
	if (!msgContent) return (anchor.firstElementChild as HTMLElement | null) ?? anchor;
	const bubble = msgContent.querySelector<HTMLElement>('[data-slot="bubble-content"]');
	const hasLeadingAttachments = Boolean(
		msgContent.querySelector('[data-slot="attachment"], [data-slot="attachment-group"], [data-slot="conversation-chip"]'),
	);
	return bubble && !hasLeadingAttachments ? bubble : msgContent;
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
	const jumpRef = useRef<HTMLButtonElement>(null);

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
			if (jumpRef.current) jumpRef.current.tabIndex = 0;
			return;
		}

		const scroller = root.closest<HTMLElement>('[data-slot="message-scroller"]');
		const viewport = scroller?.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]');
		if (!scroller || !viewport) return;

		let docked = false;
		let anchor: HTMLElement | null = null;
		let activeAnim: Animation | null = null;

		const setVisible = (visible: boolean) => {
			if (visible) {
				root.dataset.docked = "";
				root.removeAttribute("aria-hidden");
			} else {
				delete root.dataset.docked;
				root.setAttribute("aria-hidden", "true");
			}
			if (jumpRef.current) jumpRef.current.tabIndex = visible ? 0 : -1;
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
			const shouldAnimate = animate && !prefersReducedMotion();
			const fromRect = shouldAnimate ? (next ? visual : bubble).getBoundingClientRect() : null;

			activeAnim?.cancel();
			activeAnim = null;
			docked = next;

			if (next) anchor.dataset.stickyDocked = "";
			else delete anchor.dataset.stickyDocked;
			setVisible(next);
			setTappedOpen(false);

			if (!fromRect) return;
			const vpRect = viewport.getBoundingClientRect();

			if (next) {
				const toRect = bubble.getBoundingClientRect();
				if (toRect.width <= 0 || toRect.height <= 0) return;
				const dx = clamp(fromRect.right - toRect.right, -64, 64);
				const startTop = fromRect.top >= vpRect.top ? fromRect.top : fromRect.bottom - toRect.height;
				const dy = clamp(startTop - toRect.top, -24, 48);
				const toStyle = window.getComputedStyle(bubble);
				const toShadow = toStyle.boxShadow && toStyle.boxShadow !== "none" ? toStyle.boxShadow : "0 1px 2px 0 rgb(0 0 0 / 0.14)";
				const toBorder = toStyle.borderColor || "transparent";

				activeAnim = bubble.animate(
					[
						{ transform: `translate3d(${dx}px, ${dy}px, 0)`, boxShadow: "0 0 0 0 transparent", borderColor: "transparent" },
						{ transform: "translate3d(0, 0, 0)", boxShadow: toShadow, borderColor: toBorder },
					],
					{ duration: MORPH_DURATION_MS, easing: MORPH_EASING },
				);
			} else {
				const toRect = visual.getBoundingClientRect();
				if (toRect.width <= 0 || toRect.height <= 0 || toRect.top > vpRect.bottom) return;
				const dx = clamp(fromRect.right - toRect.right, -64, 64);
				const clipLeft = Math.max(0, toRect.width - fromRect.width);
				const heightDiff = Math.max(0, toRect.height - fromRect.height);
				const emergingFromTop = toRect.top < vpRect.top && heightDiff > 0;
				const dy = emergingFromTop
					? clamp(fromRect.bottom - toRect.bottom, -96, 24)
					: clamp(fromRect.top - toRect.top, -120, 36);
				const clipTop = emergingFromTop ? heightDiff : 0;
				const clipBottom = emergingFromTop ? 0 : heightDiff;

				activeAnim = visual.animate(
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
					{ duration: MORPH_DURATION_MS, easing: MORPH_EASING },
				);
			}

			const anim = activeAnim;
			const clear = () => {
				if (activeAnim === anim) activeAnim = null;
			};
			anim.onfinish = clear;
			anim.oncancel = clear;
		};

		const sync = (animate: boolean) => {
			if (scroller.hasAttribute("data-pending-scroll")) {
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
			const relBottom = current.getBoundingClientRect().bottom - vpRect.top;
			const stuckH = docked ? Math.min(bubble.getBoundingClientRect().height || DEFAULT_STUCK_HEIGHT_PX, 64) : DEFAULT_STUCK_HEIGHT_PX;
			const dockBottom = DOCK_TOP_PX + stuckH;
			applyDocked(docked ? relBottom <= dockBottom + HYSTERESIS_PX : relBottom <= dockBottom, animate);
		};

		setVisible(false);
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
			activeAnim?.cancel();
			if (anchor) delete anchor.dataset.stickyDocked;
			setVisible(false);
		};
	}, [alwaysVisible]);

	const handleJump = () => {
		setTappedOpen(false);
		onJump();
	};

	const handleBubbleClick = (e: React.MouseEvent<HTMLDivElement>) => {
		const target = e.target as HTMLElement;
		if (target.closest("a, button, [role='button']")) return;
		if (window.getSelection()?.toString()) return;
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

	return (
		<div
			ref={rootRef}
			data-slot="sticky-user-turn"
			data-docked={alwaysVisible ? "" : undefined}
			data-always-visible={alwaysVisible ? "" : undefined}
			aria-hidden={!alwaysVisible || undefined}
			className={cn("pointer-events-none absolute inset-x-0 top-3 z-10", className)}
		>
			<div className="mx-auto flex w-full max-w-3xl justify-end px-7">
				<div
					data-slot="sticky-user-turn-control"
					data-expanded={tappedOpen ? "" : undefined}
					className="group/sticky-control relative flex w-fit max-w-[80%] min-w-0 justify-end"
				>
					{/* Quiet scroll-back button outside the left edge, revealed on hover/focus so the resting
					    stuck bubble stays pixel-for-pixel identical to the real OwnerTurn bubble. */}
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
										ref={jumpRef}
										variant="secondary"
										size="icon-xs"
										data-slot="sticky-user-jump"
										aria-label="Scroll to your last message"
										tabIndex={alwaysVisible ? 0 : -1}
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
						className="relative flex w-fit max-w-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border border-border/45 bg-muted px-3 py-2 text-read leading-relaxed text-foreground shadow-sm transition-[border-color,box-shadow] duration-200 group-hover/sticky-control:border-border/80 group-hover/sticky-control:shadow-md group-focus-within/sticky-control:border-border/80 group-focus-within/sticky-control:shadow-md"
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
										<div data-slot="sticky-user-compact" className="flex min-w-0 items-center gap-1.5">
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
												<ScrollContent className="flex flex-col gap-2 in-data-has-overflow-y:pe-2">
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
