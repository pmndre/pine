import { cn } from "cn";
import { ChevronDownIcon, CircleCheckIcon, CircleDotIcon, CircleIcon, ListChecksIcon } from "lucide-react";
import { type ComponentProps, type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";
import { FROSTED_POPOVER_SURFACE } from "@/components/conversation-preview";
import { useCanHover } from "@/components/hover-tooltip";
import { SCROLL_LIST_CLASS, ScrollContent } from "@/components/scroll-content";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";

export interface StepItem {
	text: string;
	status: string;
}

export interface StepsCapsuleProps {
	items: readonly StepItem[];
	/** Whether the conversation is actively working (animates the in-progress indicator). */
	live: boolean;
	/** Optional container whose right edge and span bound the popover (e.g. the right header group). */
	alignTo?: RefObject<HTMLElement | null>;
	/** Opens the popover initially (Storybook). */
	defaultOpen?: boolean;
}

export interface StepsPillProps {
	items: readonly StepItem[];
	/** Whether the conversation is actively working (animates the in-progress indicator). */
	live: boolean;
	className?: string;
}

const STEPPED_PULSE = "[animation:pulse_2s_steps(4,jump-none)_infinite] motion-reduce:animate-none";
const STEPS_LIST_CLASS = cn(SCROLL_LIST_CLASS, "*:data-[slot=scroll-area-viewport]:max-h-72");
const PROGRESS_STYLE = "**:data-[slot=progress-track]:bg-foreground/15 **:data-[slot=progress-indicator]:rounded-full";

function summarizeSteps(items: readonly StepItem[], live: boolean) {
	const total = items.length;
	const done = items.filter((t) => t.status === "done").length;
	const pct = total ? Math.round((done / total) * 100) : 0;
	const allDone = total > 0 && done === total;
	const active = items.find((t) => t.status === "in_progress");
	const summaryItem = active ?? items.find((t) => t.status !== "done");
	const doing = (t: StepItem) => t.status === "in_progress" && live;
	const running = items.some(doing);
	const label = allDone
		? `Steps: all ${total} done`
		: summaryItem
			? `Steps: ${done} of ${total} done — ${summaryItem.text}`
			: `Steps: ${done} of ${total} done`;
	return { total, done, pct, allDone, active, summaryItem, doing, running, label };
}

/**
 * Read-only rounded steps capsule (no popover or chevron) for non-interactive surfaces such as
 * `ConversationPreview`. Mirrors `StepsCapsule`'s visual grammar: status icon, count badge,
 * truncated current step, and mini progress track.
 */
export function StepsPill({ items, live, className }: StepsPillProps) {
	if (!items.length) return null;
	const { total, done, pct, allDone, active, summaryItem, running, label } = summarizeSteps(items, live);

	return (
		<div
			data-slot="steps-pill"
			data-state={running ? "running" : allDone ? "done" : "idle"}
			aria-label={label}
			className={cn(
				"flex h-7 min-w-0 items-center gap-1.5 overflow-hidden rounded-full border border-border bg-background/80 px-2.5 text-xs text-foreground",
				className,
			)}
		>
			{allDone ? (
				<CircleCheckIcon className="size-3.5 shrink-0 text-primary" />
			) : active ? (
				<CircleDotIcon className={cn("size-3.5 shrink-0 text-primary", running && STEPPED_PULSE)} />
			) : (
				<ListChecksIcon className="size-3.5 shrink-0 text-muted-foreground" />
			)}
			<Badge
				variant="secondary"
				className={cn(
					"h-[18px] shrink-0 px-1.5 text-[10px] tabular-nums",
					allDone || active ? "bg-primary/15 text-primary" : "text-muted-foreground",
				)}
			>
				{done}/{total}
			</Badge>
			<span className={cn("min-w-0 flex-1 truncate", allDone ? "text-muted-foreground" : "text-foreground")}>
				{allDone ? "All steps done" : summaryItem?.text}
			</span>
			<Progress value={pct} aria-hidden className={cn("w-6 shrink-0", PROGRESS_STYLE)} />
		</div>
	);
}

/**
 * Compact rounded capsule inside `ConvHead` showing the conversation's step progress (`done/total`,
 * active step title on wide panes, mini progress track). Hovering opens the frosted checklist
 * popover; clicking latches it open until dismissed (outside click, Escape, or a second click).
 * On touch screens a tap toggles the same popover.
 */
export function StepsCapsule({ items, live, alignTo, defaultOpen = false }: StepsCapsuleProps) {
	const canHover = useCanHover();
	const triggerRef = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(defaultOpen);
	const [pinned, setPinned] = useState(defaultOpen);
	const [layout, setLayout] = useState<{
		triggerWidth: number;
		groupWidth: number;
		headWidth?: number;
		narrow: boolean;
	}>();

	const syncLayout = () => {
		const triggerEl = triggerRef.current;
		const groupEl = alignTo?.current;
		if (!triggerEl || !groupEl) return;
		const triggerRect = triggerEl.getBoundingClientRect();
		const groupRect = groupEl.getBoundingClientRect();
		const headRect = groupEl.parentElement?.getBoundingClientRect();
		const triggerWidth = Math.round(triggerRect.width);
		const groupWidth = Math.round(groupRect.right - triggerRect.left);
		const headWidth = headRect ? Math.round(headRect.width - 16) : undefined;
		// Matches ConvHead's `@lg` (32rem = 512px) breakpoint where the capsule hides its title text.
		const narrow = headRect ? headRect.width < 512 : false;
		if (groupWidth > 0) setLayout({ triggerWidth, groupWidth, headWidth, narrow });
	};

	useEffect(() => {
		if (!open) return;
		syncLayout();
		const groupEl = alignTo?.current;
		const headEl = groupEl?.parentElement;
		if (!groupEl || typeof ResizeObserver === "undefined") return;
		const ro = new ResizeObserver(syncLayout);
		ro.observe(groupEl);
		if (headEl) ro.observe(headEl);
		return () => ro.disconnect();
	}, [open, alignTo]);

	if (!items.length) return null;

	const { total, done, pct, allDone, active, summaryItem, doing, running, label } = summarizeSteps(items, live);

	const onOpenChange: NonNullable<ComponentProps<typeof Popover>["onOpenChange"]> = (next, details) => {
		if (next) syncLayout();
		if (details.reason === "trigger-press") {
			if (!pinned) {
				setPinned(true);
				setOpen(true);
			} else {
				setPinned(false);
				setOpen(false);
			}
			return;
		}
		if (details.reason === "trigger-hover") {
			if (!next && pinned) return;
			setOpen(next);
			return;
		}
		setPinned(false);
		setOpen(next);
	};

	const alignEnd = Boolean(layout?.narrow || (layout ? layout.groupWidth < 288 : allDone));

	const alignOffset = () => {
		if (!alignEnd) return 0;
		const triggerEl = triggerRef.current;
		const groupEl = alignTo?.current;
		if (!triggerEl || !groupEl) return 0;
		// Negative alignmentAxis shifts `align="end"` rightward to sit flush with the group's right edge.
		return Math.min(0, Math.round(triggerEl.getBoundingClientRect().right - groupEl.getBoundingClientRect().right));
	};

	const trigger = (
		<Button
			ref={triggerRef}
			variant={allDone && !pinned ? "ghost" : "outline"}
			size="sm"
			data-slot="steps-capsule"
			data-state={running ? "running" : allDone ? "done" : "idle"}
			data-pinned={pinned || undefined}
			aria-label={label}
			title={summaryItem?.text ?? label}
			className={cn(
				"shrink-0 rounded-full pr-2.5 pl-[11px] font-normal",
				allDone
					? "text-muted-foreground"
					: "max-w-52 gap-1.5 overflow-hidden bg-background shadow-xs hover:bg-muted/50 dark:bg-background dark:hover:bg-muted/50 @xl:max-w-72 @2xl:max-w-92",
				pinned && "border-primary/50 text-foreground dark:border-primary/50",
			)}
			onClick={() => {
				// Clicking while hover-opened within Base UI's patient-click window skips onOpenChange: latch here.
				if (open && !pinned) {
					setPinned(true);
					setOpen(true);
				}
			}}
		>
			{allDone ? (
				<>
					<CircleCheckIcon className="text-primary" />
					<span className="tabular-nums">
						{done}/{total}
					</span>
				</>
			) : (
				<>
					{active ? (
						<CircleDotIcon className={cn("text-primary", running && STEPPED_PULSE)} />
					) : (
						<ListChecksIcon className="text-muted-foreground" />
					)}
					<Badge
						variant="secondary"
						className={cn(
							"h-[18px] px-1.5 text-[11px] tabular-nums",
							active ? "bg-primary/15 text-primary" : "text-muted-foreground",
						)}
					>
						{done}/{total}
					</Badge>
					{summaryItem ? <span className="hidden min-w-0 flex-1 truncate text-foreground @lg:inline">{summaryItem.text}</span> : null}
					<Progress value={pct} aria-hidden className={cn("hidden w-6 shrink-0 @xl:flex", PROGRESS_STYLE)} />
					<ChevronDownIcon className={cn("text-muted-foreground transition-transform", open && "rotate-180")} />
				</>
			)}
		</Button>
	);

	const popoverStyle = layout
		? ({
				"--steps-trigger-width": `${layout.triggerWidth}px`,
				"--steps-group-width": `${layout.groupWidth}px`,
				...(layout.headWidth ? { "--steps-head-width": `${layout.headWidth}px` } : {}),
			} as CSSProperties)
		: undefined;

	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<PopoverTrigger openOnHover={canHover && !pinned} delay={180} closeDelay={150} render={trigger} />
			<PopoverContent
				align={alignEnd ? "end" : "start"}
				alignOffset={alignOffset}
				data-steps-card=""
				style={popoverStyle}
				className={cn(
					"ring-0 flex flex-col gap-2.5 p-3 text-xs",
					layout?.narrow
						? "w-[min(var(--steps-head-width,calc(100vw-1rem)),calc(100vw-1rem))]"
						: alignEnd
							? "w-[min(18rem,calc(100vw-1rem))]"
							: "w-fit min-w-[max(var(--steps-trigger-width,18rem),18rem)] max-w-[min(max(var(--steps-group-width,22rem),18rem),calc(100vw-1rem))]",
					FROSTED_POPOVER_SURFACE,
				)}
			>
				<Progress value={pct} className={cn("gap-2", PROGRESS_STYLE)}>
					<ProgressLabel className="inline-flex items-center gap-2 text-xs">
						<ListChecksIcon className={cn("size-3.5 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
						Steps
					</ProgressLabel>
					<ProgressValue className="text-xs">{() => `${done} of ${total} done`}</ProgressValue>
				</Progress>
				<ScrollArea className={STEPS_LIST_CLASS}>
					<ScrollContent>
						<Trace className="gap-1.5">
							{items.map((t, i) => {
								const activeStep = t.status === "in_progress";
								const activeLive = doing(t);
								return (
									<TraceLine
										key={i}
										status={activeLive ? "running" : t.status === "done" ? undefined : "pending"}
										className={cn(
											"text-xs leading-snug",
											activeStep && "opacity-100 text-foreground font-medium",
										)}
									>
										<TraceIcon className={cn("size-3.5 [&_svg:not([class*='size-'])]:size-3.5", activeStep && "text-primary")}>
											{t.status === "done" ? (
												<CircleCheckIcon />
											) : activeStep ? (
												<CircleDotIcon className={cn(activeLive && STEPPED_PULSE)} />
											) : (
												<CircleIcon />
											)}
										</TraceIcon>
										<TraceTitle
											title={t.text}
											className="bg-none! select-text [-webkit-text-fill-color:currentColor]!"
										>
											{t.text}
										</TraceTitle>
									</TraceLine>
								);
							})}
						</Trace>
					</ScrollContent>
				</ScrollArea>
			</PopoverContent>
		</Popover>
	);
}
