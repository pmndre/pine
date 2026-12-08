import { ChevronDownIcon, ClipboardListIcon, EyeIcon, FolderIcon, FolderOpenIcon, GitBranchIcon, GitBranchPlusIcon, GitForkIcon, HomeIcon, type LucideIcon, RotateCcwIcon, ShieldCheckIcon, ShieldIcon, TargetIcon, UsersIcon, XIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { useMediaQuery } from "usehooks-ts";
import { cn } from "cn";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { CopyMenuItem, useWorktreeInfo, WorktreeMenuItems } from "@/components/location-menu";
import { SCROLL_LIST_CLASS, ScrollContent } from "@/components/scroll-content";
import { api } from "../api.ts";
import { bridge } from "../bridge.ts";
import { SHOW_IN } from "../FileActions.tsx";
import { type DraftLoop, store, type Tab, useModel } from "../model.ts";
import { baseName, MODES, tilde } from "../text.ts";
import { worktreeSummary } from "../worktree-actions.ts";

const BRANCH_LIST_CLASS = cn(SCROLL_LIST_CLASS, "*:data-[slot=scroll-area-viewport]:max-h-52");

const MODE_SHORT: Record<string, string> = {
	auto: "Works freely; asks before risky actions.",
	safe: "Sandboxed; asks before touching outside.",
	plan: "Read-only planning; makes no changes.",
	manual: "Sandboxed; asks before every action.",
	bypass: "No sandbox and no approval prompts.",
};

/** Presentational Alert strip for Goal / Swarm / Board task drafts, uniform with Goal/Swarm status Alerts. */
export function DraftLoopStripView({
	loop,
	agent,
	onLoop,
	onDismiss,
}: {
	loop: DraftLoop;
	agent: string;
	onLoop: (next: DraftLoop) => void;
	onDismiss: () => void;
}) {
	const Icon = loop === "goal" ? TargetIcon : loop === "swarm" ? UsersIcon : ClipboardListIcon;
	const title = loop === "goal" ? "Goal" : loop === "swarm" ? "Swarm" : "Board task";
	const about =
		loop === "goal"
			? "Works across rounds until a judge confirms the goal is met"
			: loop === "swarm"
				? "Splits the job across sub-agents on a board and verifies the result"
				: `Posts the first task on ${agent}'s main board and opens it`;
	return (
		<Alert
			data-slot="draft-loop-strip"
			data-loop={loop}
			className="has-[>svg]:grid-cols-[auto_1fr_auto] has-data-[slot=alert-action]:pr-2.5"
		>
			<Icon />
			<AlertTitle>{title}</AlertTitle>
			<AlertDescription className="col-start-2">{about}</AlertDescription>
			<AlertAction className="static col-start-3 row-span-2 row-start-1 flex items-center gap-1 self-center">
				<ToggleGroup
					size="sm"
					spacing={0}
					variant="outline"
					value={[loop]}
					onValueChange={(next) => {
						const picked = next[0];
						if (picked === "goal" || picked === "swarm" || picked === "board-task") onLoop(picked);
					}}
					aria-label="Work mode"
				>
					<ToggleGroupItem value="goal">Goal</ToggleGroupItem>
					<ToggleGroupItem value="swarm">Swarm</ToggleGroupItem>
					<ToggleGroupItem value="board-task">Board task</ToggleGroupItem>
				</ToggleGroup>
				<HoverTooltip>
					<TooltipTrigger render={<Button variant="ghost" size="icon-xs" data-action="dismiss-loop" aria-label="Revert to plain conversation" onClick={onDismiss} />}>
						<XIcon />
					</TooltipTrigger>
					<TooltipContent>Revert to plain conversation</TooltipContent>
				</HoverTooltip>
			</AlertAction>
		</Alert>
	);
}

/** Stock Alert mode strip directly above the composer for Goal / Swarm / Board task drafts. */
export function DraftLoopStrip({ tab }: { tab: Tab }) {
	useModel(tab);
	const loop = tab.draftSetup?.loop;
	if (!loop) return null;
	return (
		<DraftLoopStripView
			loop={loop}
			agent={tab.agent}
			onLoop={(next) => store.setDraftLoop(tab, next)}
			onDismiss={() => store.setDraftLoop(tab, undefined)}
		/>
	);
}

/**
 * Permanent borderless footer bar below the composer for conversation-level invariants and thread status:
 * - Left: Folder (`Agent workspace` default, parent repo in a worktree, known Pine folders, `Browse…`)
 *   and Git checkout mode (`Local` / `Worktree` popover in draft, or active repo/worktree menu).
 * - Right: `outside content` / `Trust thread` status mark when the thread has read outside content.
 * Per-turn controls (Model/Effort and Security Mode) live inside the composer's own bottom bar.
 */
export function ComposerFooterBar({ tab }: { tab: Tab }) {
	const s = useModel(store);
	useModel(tab);
	const draft = tab.draftSetup;
	const isDraft = draft !== undefined;
	const folder = isDraft ? draft.folder : tab.folder;
	const repo = isDraft ? draft.repo : tab.repo;
	const tainted = s.taints.get(`${tab.agent}:${tab.session}`);
	const untrusted = tab.session.endsWith("~u");

	if (isDraft && draft.loop === "board-task") {
		return (
			<Item size="xs" data-slot="composer-footer-bar" data-state="draft" className="min-h-6 flex-nowrap px-2 py-0">
				<ItemMedia variant="icon" className="text-muted-foreground">
					<ClipboardListIcon />
				</ItemMedia>
				<ItemContent className="min-w-0">
					<ItemDescription className="truncate">{`Posts to ${tab.agent}'s main board · switch agent above or pick Goal / Swarm`}</ItemDescription>
				</ItemContent>
			</Item>
		);
	}

	return (
		<div data-slot="composer-footer-bar" data-state={isDraft ? "draft" : "active"} className="@container/footer flex min-h-6 flex-nowrap items-center justify-between gap-2 px-1 text-muted-foreground">
			<div className="flex min-w-0 shrink items-center gap-1">
				<FolderMenu tab={tab} folder={folder} isDraft={isDraft} />
				{isDraft ? (
					draft.probing ? (
						<Skeleton data-control="checkout-loading" className="h-6 w-28" />
					) : repo ? (
						<DraftCheckoutPopover tab={tab} />
					) : null
				) : tab.worktree || (folder && repo) ? (
					<ActiveRepoMenu tab={tab} branch={s.branchOf(tab)} />
				) : null}
			</div>
			{tainted ? (
				<div className="flex shrink-0 items-center gap-1" data-mark="tainted">
					<HoverTooltip>
						<TooltipTrigger
							render={
								<Badge
									variant="secondary"
									className={untrusted ? "@max-[28rem]/footer:px-1.5" : "px-1.5"}
									tabIndex={0}
									aria-label={`Outside content: ${tainted}`}
								/>
							}
						>
							<EyeIcon data-icon="inline-start" />
							{untrusted ? <span className="@max-[28rem]/footer:hidden">outside content</span> : null}
						</TooltipTrigger>
						<TooltipContent>This conversation has read outside content ({tainted}), so the agent asks before sending anything out.</TooltipContent>
					</HoverTooltip>
					{!untrusted ? (
						<HoverTooltip>
							<TooltipTrigger
								render={
									<Button
										size="xs"
										variant="ghost"
										className="text-muted-foreground hover:text-foreground @max-[26rem]/footer:size-6 @max-[26rem]/footer:shrink-0 @max-[26rem]/footer:px-0!"
										data-action="untaint"
										aria-label="Trust thread"
										onClick={() => void s.untaint(tab.agent, tab.session)}
									/>
								}
							>
								<ShieldCheckIcon data-icon="inline-start" />
								<span className="@max-[26rem]/footer:hidden">Trust thread</span>
							</TooltipTrigger>
							<TooltipContent>Clear the outside-content mark for this conversation (/untaint)</TooltipContent>
						</HoverTooltip>
					) : null}
				</div>
			) : null}
		</div>
	);
}

/** Shared ghost xs trigger + HoverTooltip disabled while its menu/popover is open. */
function FooterTrigger({
	Trigger,
	open,
	icon: Icon,
	label,
	tip,
	variant = "ghost",
	container = "footer",
	className,
	...props
}: {
	Trigger: typeof DropdownMenuTrigger | typeof PopoverTrigger;
	open: boolean;
	icon: LucideIcon;
	label: ReactNode;
	tip: ReactNode;
	variant?: "ghost" | "destructive";
	/** Named container query scope (`footer` for ComposerFooterBar, `bar` for inside the composer). */
	container?: "footer" | "bar";
	className?: string;
} & Omit<ComponentProps<typeof Button>, "variant" | "size" | "children">) {
	const iconOnlyClass =
		container === "bar"
			? "@max-[24rem]/bar:size-6 @max-[24rem]/bar:shrink-0 @max-[24rem]/bar:px-0!"
			: "@max-[20rem]/footer:size-6 @max-[20rem]/footer:shrink-0 @max-[20rem]/footer:px-0!";
	const hideLabelClass = container === "bar" ? "@max-[24rem]/bar:hidden" : "@max-[20rem]/footer:hidden";
	const hideChevronClass = container === "bar" ? "@max-[26rem]/bar:hidden" : "@max-[26rem]/footer:hidden";
	return (
		<HoverTooltip disabled={open}>
			<TooltipTrigger render={<Trigger render={<Button variant={variant} size="xs" className={cn("min-w-0 shrink", variant === "ghost" && "text-muted-foreground hover:text-foreground", iconOnlyClass, className)} {...props} />} />}>
				<Icon data-icon="inline-start" />
				<span className={cn("truncate", hideLabelClass)}>{label}</span>
				<ChevronDownIcon data-icon="inline-end" className={hideChevronClass} />
			</TooltipTrigger>
			<TooltipContent>{tip}</TooltipContent>
		</HoverTooltip>
	);
}

export function ModePicker({ tab }: { tab: Tab }) {
	const s = store;
	const [open, setOpen] = useState(false);
	const mode = s.modeOf(tab);
	const defaultMode = s.agent(tab.agent)?.mode ?? "auto";
	const paused = s.bypassPaused(tab);
	const tainted = s.taints.get(`${tab.agent}:${tab.session}`);
	const untrusted = tab.session.endsWith("~u");
	const label = MODES.find((m) => m.value === mode)?.label ?? mode;
	const danger = mode === "bypass" && !paused;

	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<FooterTrigger
				Trigger={DropdownMenuTrigger}
				open={open}
				icon={ShieldIcon}
				variant={danger ? "destructive" : "ghost"}
				container="bar"
				data-control="mode"
				data-value={mode}
				label={`${label}${paused ? " (paused)" : ""}`}
				aria-label={`Mode: ${mode}${paused ? " (paused)" : ""}, how much this agent does without asking`}
				tip={`Mode: ${label}${paused ? " (paused)" : ""}${tab.mode ? ` (for this conversation; ${tab.agent}'s default is ${defaultMode})` : ""}, how much this agent does without asking`}
			/>
			<DropdownMenuContent side="top" align="start" className="w-76">
				<DropdownMenuGroup>
					<DropdownMenuLabel>Security mode</DropdownMenuLabel>
					<DropdownMenuRadioGroup value={mode} onValueChange={(next: string) => void s.setMode(tab, next)}>
						{MODES.map((m) => (
							<DropdownMenuRadioItem key={m.value} value={m.value} closeOnClick className="items-start">
								<Item size="xs">
									<ItemContent>
										<ItemTitle>
											<span className={cn(m.value === "bypass" && "text-destructive")}>{m.label}</span>
											{m.value === defaultMode ? <span className="text-xs font-normal text-muted-foreground">default</span> : null}
										</ItemTitle>
										<ItemDescription className="line-clamp-none">{MODE_SHORT[m.value] ?? m.about}</ItemDescription>
									</ItemContent>
								</Item>
							</DropdownMenuRadioItem>
						))}
					</DropdownMenuRadioGroup>
				</DropdownMenuGroup>
				{tainted && !untrusted ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							<DropdownMenuItem data-action="untaint" onClick={() => void s.untaint(tab.agent, tab.session)}>
								<ShieldCheckIcon />
								<Item size="xs">
									<ItemContent>
										<ItemTitle>Trust thread</ItemTitle>
										<ItemDescription className="line-clamp-none">Clear the outside-content mark ({tainted})</ItemDescription>
									</ItemContent>
								</Item>
							</DropdownMenuItem>
						</DropdownMenuGroup>
					</>
				) : null}
				{tab.mode ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							<DropdownMenuItem data-action="reset-mode" onClick={() => void s.setMode(tab, null)}>
								<RotateCcwIcon />
								Reset to {tab.agent}&apos;s default
							</DropdownMenuItem>
						</DropdownMenuGroup>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function FolderMenu({ tab, folder, isDraft }: { tab: Tab; folder?: string; isDraft: boolean }) {
	const s = store;
	const [open, setOpen] = useState(false);
	const known = s.knownFolders();
	const showIn = SHOW_IN[s.platform] ?? SHOW_IN.darwin;
	const locked = !isDraft && (Boolean(tab.worktree) || tab.busy);
	const displayFolder = !isDraft && tab.worktree ? tab.worktree.repo : folder;
	const browse = async () => {
		const picked = s.remote
			? await s.pick({ title: `Folder on ${s.remote}`, items: [], free: true, placeholder: folder || `/path/on/${s.remote}` })
			: await s.chooseFolder(`Folder for ${tab.agent}`);
		if (picked?.trim()) void s.setFolder(tab, picked.trim());
	};

	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<FooterTrigger
				Trigger={DropdownMenuTrigger}
				open={open}
				icon={FolderIcon}
				data-control="folder"
				className="max-w-48"
				label={displayFolder ? baseName(displayFolder) : "Agent workspace"}
				aria-label={displayFolder ? `Folder: ${displayFolder}` : "Folder: Agent workspace"}
				tip={
					!isDraft && tab.worktree
						? `Works in worktree of ${tilde(tab.worktree.repo)} (${tilde(tab.worktree.path)})`
						: folder
							? `Works in ${tilde(folder)}`
							: `${tab.agent}'s own workspace (optional — click to attach a folder)`
				}
			/>
			<DropdownMenuContent side="top" align="start" className="w-72">
				<DropdownMenuGroup>
					<DropdownMenuLabel>Folder</DropdownMenuLabel>
					<DropdownMenuRadioGroup value={displayFolder ?? "__workspace__"} onValueChange={(next: string) => void s.setFolder(tab, next === "__workspace__" ? null : next)}>
						<DropdownMenuRadioItem value="__workspace__" data-folder-option="workspace" disabled={locked} closeOnClick>
							<HomeIcon />
							<span className="min-w-0 flex-1 truncate">Agent workspace</span>
							<span className="shrink-0 text-xs text-muted-foreground">default</span>
						</DropdownMenuRadioItem>
						{known.map((dir) => (
							<DropdownMenuRadioItem key={dir} value={dir} disabled={locked} closeOnClick title={tilde(dir)}>
								<FolderIcon />
								<span className="min-w-0 flex-1 truncate">{baseName(dir)}</span>
								<span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground">{tilde(dir)}</span>
							</DropdownMenuRadioItem>
						))}
					</DropdownMenuRadioGroup>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					<DropdownMenuItem data-folder-option="browse" disabled={locked} onClick={() => void browse()}>
						<FolderOpenIcon />
						{s.remote ? `Enter path on ${s.remote}…` : "Browse…"}
					</DropdownMenuItem>
					{!isDraft && folder && !s.remote ? (
						<DropdownMenuItem data-folder-option="reveal" onClick={() => void bridge.reveal(folder)}>
							<FolderIcon />
							{showIn}
						</DropdownMenuItem>
					) : null}
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Unified draft checkout popover — twin of ModelEffortPicker: searchable `Branch from` list + `Local`/`Worktree` ToggleGroup. */
function DraftCheckoutPopover({ tab }: { tab: Tab }) {
	const s = store;
	const draft = tab.draftSetup!;
	const [open, setOpen] = useState(false);
	const touch = useMediaQuery("(pointer: coarse)");
	const find = useRef<HTMLInputElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	const baseLabel = draft.base ?? draft.head;
	const modeWord = draft.worktree ? "Worktree" : "Local";
	const ariaLabel = `${modeWord}${baseLabel ? ` · ${baseLabel}` : ""}`;
	const label = baseLabel ? (
		<>
			<span className="@max-[30rem]/footer:hidden">{modeWord} · </span>
			{baseLabel}
		</>
	) : (
		modeWord
	);
	const branchList = draft.branches.length ? draft.branches : baseLabel ? [baseLabel] : [];
	const selectedBranch = draft.base ?? draft.head;

	return (
		<Popover modal open={open} onOpenChange={setOpen}>
			<FooterTrigger
				Trigger={PopoverTrigger}
				open={open}
				icon={draft.worktree ? GitForkIcon : GitBranchIcon}
				data-control="checkout"
				data-mode={draft.worktree ? "worktree" : "local"}
				className="max-w-56"
				label={label}
				aria-label={`Checkout: ${ariaLabel}`}
				tip={draft.worktree ? `Creates a Git worktree branched from ${baseLabel ?? "HEAD"} when you send` : "Works directly in the repository checkout"}
			/>
			<PopoverContent ref={popup} side="top" align="start" initialFocus={touch ? popup : find} className="w-76 max-w-[calc(100vw-2rem)] gap-0 p-0">
				{branchList.length ? (
					<>
						<Command loop>
							<CommandInput ref={find} placeholder="Filter branches…" aria-label="Filter branches" />
							<CommandList className="max-h-none">
								<CommandEmpty>No matching branch.</CommandEmpty>
								<ScrollArea className={BRANCH_LIST_CLASS}>
									<ScrollContent>
										<CommandGroup heading="Branch from">
											{branchList.map((b) => (
												<CommandItem
													key={b}
													value={b}
													data-control="base-branch"
													data-checked={b === selectedBranch}
													onSelect={() => {
														s.setDraftBase(tab, b);
														if (!draft.worktree) s.setDraftWorktree(tab, true);
													}}
												>
													<GitBranchIcon />
													<code className="min-w-0 flex-1 truncate font-mono">{b}</code>
													{b === draft.head ? <span className="shrink-0 text-xs text-muted-foreground">current</span> : null}
												</CommandItem>
											))}
										</CommandGroup>
									</ScrollContent>
								</ScrollArea>
							</CommandList>
						</Command>
						<Separator />
					</>
				) : null}
				<div className="flex flex-col gap-1.5 p-2">
					<div className="flex items-baseline justify-between gap-2 px-2 py-0.5">
						<span className="text-xs font-medium text-muted-foreground">Checkout</span>
						<span className="truncate text-xs text-muted-foreground">{draft.worktree ? "Isolated worktree" : "Direct checkout"}</span>
					</div>
					<ToggleGroup
						aria-label="Git checkout mode"
						variant="outline"
						size="sm"
						spacing={0}
						className="w-full"
						value={[draft.worktree ? "worktree" : "local"]}
						onValueChange={(next) => {
							if (next[0] === "local") s.setDraftWorktree(tab, false);
							else if (next[0] === "worktree") s.setDraftWorktree(tab, true);
						}}
					>
						<ToggleGroupItem value="local" data-checkout-mode="local" className="min-w-0 flex-1">
							<GitBranchIcon />
							Local
						</ToggleGroupItem>
						<ToggleGroupItem value="worktree" data-checkout-mode="worktree" className="min-w-0 flex-1">
							<GitForkIcon />
							Worktree
						</ToggleGroupItem>
					</ToggleGroup>
				</div>
			</PopoverContent>
		</Popover>
	);
}

function ActiveRepoMenu({ tab, branch }: { tab: Tab; branch?: string }) {
	const s = store;
	const [open, setOpen] = useState(false);
	const wt = tab.worktree;
	const { info, loading, onOpenChange: syncWorktree } = useWorktreeInfo(wt, () => api.worktree(tab.agent, tab.session).then((r) => r.worktree));
	const shownBranch = wt?.branch ?? branch;
	const label = wt ? wt.branch : (branch ?? "Local");
	const canMakeWorktree = !wt && Boolean(tab.folder && tab.repo) && !tab.session.endsWith("~u");

	const handleOpenChange = (next: boolean) => {
		setOpen(next);
		syncWorktree(next);
	};

	const heading = wt
		? `Worktree · ${info ? worktreeSummary(info) : `from ${wt.base}`}`
		: branch
			? `Local · on ${branch}`
			: "Local checkout";

	return (
		<DropdownMenu open={open} onOpenChange={handleOpenChange}>
			<FooterTrigger
				Trigger={DropdownMenuTrigger}
				open={open}
				icon={wt ? GitForkIcon : GitBranchIcon}
				data-control="checkout"
				data-mode={wt ? "worktree" : "local"}
				className="max-w-56"
				label={label}
				aria-label={wt ? `Worktree: ${wt.branch}` : `Checkout: ${label}`}
				tip={wt ? `Worktree ${wt.branch} (branched from ${wt.base})` : "Working directly in the repository checkout"}
			/>
			<DropdownMenuContent side="top" align="start" className="w-72">
				<DropdownMenuGroup>
					<DropdownMenuLabel className="truncate">{heading}</DropdownMenuLabel>
					{shownBranch ? <CopyMenuItem action="copy-branch" label="Copy branch" value={shownBranch} onCopy={() => void s.copyText(shownBranch, `Copied ${shownBranch}.`)} /> : null}
				</DropdownMenuGroup>
				{wt ? (
					<>
						<DropdownMenuSeparator />
						<WorktreeMenuItems
							info={info}
							loading={loading}
							onWorktreeAction={(w, action) => void s.runWorktreeAction(tab.agent, tab.session, w, action, tab)}
							onManageWorktree={() => void s.worktreeMenu(tab)}
						/>
					</>
				) : canMakeWorktree ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							<DropdownMenuItem data-action="make-worktree" disabled={tab.busy} onClick={() => void s.makeWorktree(tab)}>
								<GitBranchPlusIcon />
								Move into a worktree
							</DropdownMenuItem>
						</DropdownMenuGroup>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
