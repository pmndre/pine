import { cn } from "cn";
import { ArrowUpIcon, ChevronDownIcon, CircleCheckIcon, ClockIcon, MessageSquareIcon, QuoteIcon, ReplyIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ConversationChip } from "@/components/conversation-chip";
import { FROSTED_POPOVER_SURFACE } from "@/components/conversation-preview";
import { fileIconOf } from "@/components/file-icon";
import { HoverTooltip } from "@/components/hover-tooltip";
import { opening, QuoteChip } from "@/components/quote-chip";
import { SCROLL_LIST_CLASS, ScrollContent } from "@/components/scroll-content";
import { Attachment, AttachmentContent, AttachmentGroup, AttachmentMedia, AttachmentTitle } from "@/components/ui/attachment";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LinkedText, type Where } from "../markdown.tsx";
import type { OwnerImage, SentQuote, SentReference } from "../model.ts";
import { ago, plural } from "../text.ts";

export type StickyUserStatus = "queued" | "steered" | "read";

export interface StickyQuestionAnswer {
	count: number;
	summary: string;
}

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
	/** Summary when the owner's last interaction was an absorbed QuestionCard answer. */
	questionAnswer?: StickyQuestionAnswer;
	/** Timestamp when the message was sent. */
	at?: number;
	/** Location context for LinkedText and media actions. */
	where?: Where;
	/** Renders a live `ConversationChip` inside the expanded peek popover. */
	renderReference?: (reference: SentReference) => ReactNode;
	/** Renders a clickable `ImageAttachment` (opening the lightbox) inside the expanded peek popover. */
	renderImage?: (image: OwnerImage, index: number) => ReactNode;
	/** Jumps to a quoted passage from the expanded peek popover. */
	onQuote?: (quote: SentQuote) => void;
	/** Smoothly scrolls back to the full `OwnerTurn` in the transcript. */
	onJump: () => void;
	/** Forces the stuck view visible without a scroll timeline (Storybook). */
	alwaysVisible?: boolean;
	/** Opens the peek popover initially (Storybook). */
	defaultOpen?: boolean;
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
	attachmentCountsLabel: string;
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
	const lines = text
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

	const attachmentCountsLabel = [
		imagesCount ? plural(imagesCount, "image") : "",
		filesCount ? plural(filesCount, "file") : "",
		refsCount ? plural(refsCount, "conversation") : "",
		quotesCount ? plural(quotesCount, "quote") : "",
	]
		.filter(Boolean)
		.join(" · ");

	// Plain short single-line prompts with nothing hidden jump directly instead of showing an empty chevron.
	const expandable =
		Boolean(questionAnswer) ||
		totalAttachments > 0 ||
		lines.length > 1 ||
		firstLine.length > 56;

	return {
		lines,
		firstLine,
		displayText,
		mutedText,
		hasAttachments: totalAttachments > 0,
		expandable,
		replyQuotesCount: replyQuotes.length,
		attachmentCountsLabel,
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

const SURFACE_BTN =
	"border-border bg-background/95 text-foreground backdrop-blur-md hover:bg-muted hover:text-foreground";
const PEEK_SCROLL_CLASS = cn(SCROLL_LIST_CLASS, "flex max-h-72 min-h-0 flex-col");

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

function CompactFileIcon({ name }: { name: string }) {
	const Icon = fileIconOf(name);
	return <Icon className="size-3 shrink-0 text-muted-foreground" />;
}

function PeekFileChip({ name }: { name: string }) {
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
 * Dedicated "stuck" view of the owner's last message, anchored at the top-right of the transcript
 * column (`ChatScrollArea`) and driven purely by CSS scroll animations (`timeline-scope` +
 * `view-timeline` in `index.css`). Shares `ChatScrollButton`'s floating surface and composes stock
 * `ButtonGroup`, `Button`, `Badge`, and frosted `Popover` for full-message peek without losing scroll.
 */
export function StickyUserTurn({
	text,
	images,
	files,
	references,
	quotes,
	status,
	questionAnswer,
	at,
	where,
	renderReference,
	renderImage,
	onQuote,
	onJump,
	alwaysVisible = false,
	defaultOpen = false,
	className,
}: StickyUserTurnProps) {
	const [open, setOpen] = useState(defaultOpen);
	const summary = summarizeStickyTurn({ text, images, files, references, quotes, questionAnswer });

	const imagesList = images ?? [];
	const filesList = files ?? [];
	const refsList = references ?? [];
	const quotesList = quotes ?? [];
	const hasBodyText = Boolean(summary.firstLine || summary.replyQuotesCount > 0 || questionAnswer);

	// Image thumbnails: up to 3 overlapped thumbs for image-only messages, up to 2 when paired with text.
	const maxThumbs = hasBodyText ? 2 : 3;
	const shownImages = imagesList.slice(0, maxThumbs);
	const hiddenImagesCount = Math.max(0, imagesList.length - shownImages.length);

	// Build prioritized compact chips: conversation references -> files -> quotes.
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

	// Single-item attachment-only messages already show that item's name as `displayText`.
	const hideRedundantSingleChip =
		!hasBodyText &&
		imagesList.length === 0 &&
		((filesList.length === 1 && refsList.length === 0 && quotesList.length === 0) ||
			(refsList.length === 1 && filesList.length === 0 && quotesList.length === 0) ||
			(quotesList.length === 1 && filesList.length === 0 && refsList.length === 0));

	const maxInlineChips = hideRedundantSingleChip ? 0 : shownImages.length > 0 ? 1 : 2;
	const visibleChips = compactChips.slice(0, maxInlineChips);
	const overflowCount = Math.max(0, compactChips.length - visibleChips.length) + hiddenImagesCount;

	const handleJump = () => {
		setOpen(false);
		onJump();
	};

	const renderTriggerContents = (showChevron: boolean) => (
		<>
			{status ? (
				<Badge variant="secondary" className="h-[18px] shrink-0 gap-1 px-1.5 text-[10px] font-medium text-warn">
					<ClockIcon className="size-2.5" />
					{STATUS_LABEL[status]}
				</Badge>
			) : null}
			{questionAnswer ? (
				<Badge variant="secondary" className="h-[18px] shrink-0 gap-1 px-1.5 text-[10px] font-medium text-primary">
					<CircleCheckIcon className="size-2.5" />
					{questionAnswer.count > 1 ? `Answers · ${questionAnswer.count}` : "Answer"}
				</Badge>
			) : null}
			{shownImages.length > 0 ? (
				<span className="inline-flex shrink-0 items-center" aria-hidden>
					{shownImages.map((img, i) => (
						<span
							key={`${img.url}:${i}`}
							className={cn(
								"block size-5 shrink-0 overflow-hidden rounded-[5px] border border-border bg-muted shadow-xs",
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
									: chip.kind === "reply"
										? "border-border bg-muted text-foreground"
										: "border-border bg-card text-foreground",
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
						<Badge variant="secondary" className="h-5 shrink-0 rounded-md px-1.5 text-[10px] font-medium text-muted-foreground tabular-nums">
							+{overflowCount}
						</Badge>
					) : null}
				</span>
			) : overflowCount > 0 ? (
				<Badge variant="secondary" className="hidden h-5 shrink-0 rounded-md px-1.5 text-[10px] font-medium text-muted-foreground tabular-nums @sm:inline-flex">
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
						<Badge variant="secondary" className="h-5 shrink-0 gap-1 rounded-md border border-border bg-card px-1 text-[10px] text-muted-foreground tabular-nums">
							<CompactFileIcon name={filesList[0]} />
							{filesList.length}
						</Badge>
					) : null}
					{quotesList.length > 0 ? (
						<Badge variant="secondary" className="h-5 shrink-0 gap-1 rounded-md border border-border bg-card px-1 text-[10px] text-muted-foreground tabular-nums">
							<QuoteIcon className="size-2.5" />
							{quotesList.length}
						</Badge>
					) : null}
				</span>
			) : null}
			{summary.displayText ? (
				<span
					className={cn(
						"min-w-0 flex-1 truncate text-left text-xs font-normal",
						summary.mutedText ? "text-muted-foreground" : "text-foreground",
					)}
				>
					{summary.displayText}
				</span>
			) : null}
			{summary.lines.length > 1 && !summary.hasAttachments ? (
				<span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums @md:inline">
					{plural(summary.lines.length, "line")}
				</span>
			) : null}
			{showChevron ? (
				<ChevronDownIcon className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
			) : null}
		</>
	);

	return (
		<div
			data-slot="sticky-user-turn"
			data-always-visible={alwaysVisible ? "" : undefined}
			className={cn("pointer-events-none absolute inset-x-0 top-3 z-10", className)}
		>
			<div className="mx-auto flex w-full max-w-3xl justify-end px-7">
				<div
					data-slot="sticky-user-turn-control"
					className="flex max-w-[min(82%,34rem)] min-w-0 justify-end"
				>
					{summary.expandable ? (
						<ButtonGroup className="max-w-full min-w-0 rounded-lg shadow-sm">
							<Popover open={open} onOpenChange={setOpen}>
								<PopoverTrigger
									render={
										<Button
											variant="secondary"
											data-slot="sticky-user-trigger"
											aria-label={`Your last message: ${summary.displayText}. Open full preview`}
											className={cn("max-w-full min-w-0 flex-1 font-normal", SURFACE_BTN)}
										/>
									}
								>
									{renderTriggerContents(true)}
								</PopoverTrigger>
								<PopoverContent
									align="end"
									side="bottom"
									sideOffset={6}
									data-sticky-user-peek=""
									className={cn(
										"max-h-(--available-height) w-[min(30rem,calc(100vw-2rem))] gap-2.5 p-3 text-sm ring-0",
										FROSTED_POPOVER_SURFACE,
									)}
								>
									<div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
										<span className="font-medium text-foreground">
											{questionAnswer ? "Your last answer" : "Your last message"}
										</span>
										<span className="truncate tabular-nums">
											{[summary.attachmentCountsLabel, at ? ago(at) : ""].filter(Boolean).join(" · ")}
										</span>
									</div>

									<ScrollArea className={PEEK_SCROLL_CLASS}>
										<ScrollContent className="flex flex-col gap-2.5 in-data-has-overflow-y:pe-2">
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
														<PeekFileChip key={f} name={f} />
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
																onOpen={
																	onQuote && q.source
																		? () => {
																				setOpen(false);
																				onQuote(q);
																			}
																		: undefined
																}
															/>
															{q.reply?.trim() ? (
																<div className="flex min-w-0 gap-1.5 self-stretch border-l-2 border-border pl-2 text-xs">
																	<ReplyIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
																	<span className="min-w-0 break-words whitespace-pre-wrap select-text">
																		<LinkedText text={q.reply.trim()} where={where} />
																	</span>
																</div>
															) : null}
														</div>
													))}
												</div>
											) : null}

											{text.trim() ? (
												<div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground select-text">
													<LinkedText text={text} where={where} />
												</div>
											) : questionAnswer?.summary ? (
												<div className="text-sm leading-relaxed text-foreground select-text">{questionAnswer.summary}</div>
											) : null}
										</ScrollContent>
									</ScrollArea>

									<Separator />
									<div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
										<span className="truncate">
											{status === "queued"
												? "Queued behind active work"
												: status === "steered"
													? "Will be read at the next step"
													: "Scroll position preserved"}
										</span>
										<Button variant="outline" size="xs" onClick={handleJump}>
											<ArrowUpIcon data-icon="inline-start" />
											Go to message
										</Button>
									</div>
								</PopoverContent>
							</Popover>

							<HoverTooltip>
								<TooltipTrigger
									render={
										<Button
											variant="secondary"
											size="icon"
											data-slot="sticky-user-jump"
											aria-label="Scroll to your last message"
											onClick={handleJump}
											className={SURFACE_BTN}
										/>
									}
								>
									<ArrowUpIcon />
								</TooltipTrigger>
								<TooltipContent side="bottom">Scroll to your last message</TooltipContent>
							</HoverTooltip>
						</ButtonGroup>
					) : (
						<HoverTooltip>
							<TooltipTrigger
								render={
									<Button
										variant="secondary"
										data-slot="sticky-user-trigger"
										aria-label={`Scroll to your last message: ${summary.displayText}`}
										onClick={handleJump}
										className={cn("max-w-full min-w-0 font-normal shadow-sm", SURFACE_BTN)}
									/>
								}
							>
								{renderTriggerContents(false)}
								<ArrowUpIcon data-icon="inline-end" />
							</TooltipTrigger>
							<TooltipContent side="bottom">Scroll to your last message</TooltipContent>
						</HoverTooltip>
					)}
				</div>
			</div>
		</div>
	);
}
