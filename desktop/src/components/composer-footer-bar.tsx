import { ArrowLeftIcon, ChevronDownIcon, ChevronRightIcon, ClipboardListIcon, ExternalLinkIcon, EyeIcon, FolderIcon, FolderOpenIcon, GitBranchIcon, GitBranchPlusIcon, HomeIcon, type LucideIcon, RotateCcwIcon, ShieldCheckIcon, ShieldIcon, SquareTerminalIcon, TargetIcon, UsersIcon, XIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { useMediaQuery } from "usehooks-ts";
import { cn } from "cn";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { InputGroupButton } from "@/components/ui/input-group";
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
		<div className="@container/loop">
			<Alert
				data-slot="draft-loop-strip"
				data-loop={loop}
				className="has-[>svg]:grid-cols-[auto_1fr_auto] has-data-[slot=alert-action]:pr-2.5 @max-lg/loop:has-[>svg]:grid-cols-[auto_1fr]"
			>
				<Icon />
				<AlertTitle>{title}</AlertTitle>
				<AlertDescription className="col-start-2">{about}</AlertDescription>
				<AlertAction className="static col-start-3 row-span-2 row-start-1 flex items-center gap-1 self-center @max-lg/loop:col-span-full @max-lg/loop:col-start-1 @max-lg/loop:row-span-1 @max-lg/loop:row-start-3 @max-lg/loop:mt-1 @max-lg/loop:justify-between">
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
		</div>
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
 * - Left: Single unified Location control (`Agent workspace`, folder, Git checkout / worktree actions).
 * - Right: `outside content` / `Trust thread` status mark when the thread has read outside content.
 * Per-turn controls (Model/Effort and Security Mode) live inside the composer's own bottom bar.
 */
export function ComposerFooterBar({ tab }: { tab: Tab }) {
	const s = useModel(store);
	useModel(tab);
	const draft = tab.draftSetup;
	const isDraft = draft !== undefined;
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
				{isDraft ? <DraftLocationPopover tab={tab} /> : <ActiveLocationMenu tab={tab} branch={s.branchOf(tab)} />}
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
	suffix,
	tip,
	variant = "ghost",
	className,
	...props
}: {
	Trigger: typeof DropdownMenuTrigger | typeof PopoverTrigger;
	open: boolean;
	icon: LucideIcon;
	label: ReactNode;
	/** Optional mono metadata (e.g. checked-out branch) shown beside the primary label. */
	suffix?: ReactNode;
	tip: ReactNode;
	variant?: "ghost" | "destructive";
	className?: string;
} & Omit<ComponentProps<typeof Button>, "variant" | "size" | "children">) {
	return (
		<HoverTooltip disabled={open}>
			<TooltipTrigger render={<Trigger render={<Button variant={variant} size="xs" className={cn("min-w-0 shrink", variant === "ghost" && "text-muted-foreground hover:text-foreground", "@max-[20rem]/footer:size-6 @max-[20rem]/footer:shrink-0 @max-[20rem]/footer:px-0!", className)} {...props} />} />}>
				<Icon data-icon="inline-start" />
				<span className="inline-flex min-w-0 items-baseline gap-1.5 @max-[20rem]/footer:hidden">
					<span className="min-w-0 truncate">{label}</span>
					{suffix ? <span className="max-w-28 shrink-0 truncate font-mono text-[0.92em] text-muted-foreground @max-[24rem]/footer:hidden">{suffix}</span> : null}
				</span>
				<ChevronDownIcon data-icon="inline-end" className="@max-[26rem]/footer:hidden" />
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
	const tip = `Mode: ${label}${paused ? " (paused)" : ""}${tab.mode ? ` (for this conversation; ${tab.agent}'s default is ${defaultMode})` : ""}, how much this agent does without asking`;

	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<HoverTooltip disabled={open}>
				<TooltipTrigger
					render={
						<DropdownMenuTrigger
							render={
								<InputGroupButton
									size="sm"
									variant={danger ? "destructive" : "ghost"}
									className="min-w-0 max-w-36 shrink @max-[26rem]/bar:size-8 @max-[26rem]/bar:shrink-0 @max-[26rem]/bar:px-0! @max-sm/bar:size-7"
									data-control="mode"
									data-value={mode}
									aria-label={`Mode: ${mode}${paused ? " (paused)" : ""}, how much this agent does without asking`}
								/>
							}
						/>
					}
				>
					<ShieldIcon data-icon="inline-start" className={cn(!danger && "text-muted-foreground")} />
					<span className="truncate @max-[26rem]/bar:hidden">
						{label}
						{paused ? " (paused)" : ""}
					</span>
					<ChevronDownIcon data-icon="inline-end" className={cn(!danger && "text-muted-foreground", "@max-[26rem]/bar:hidden")} />
				</TooltipTrigger>
				<TooltipContent>{tip}</TooltipContent>
			</HoverTooltip>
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

/** Unified draft location popover: searchable folder picker + Git Checkout (`Local`/`Worktree`) & `Branch from`. */
function DraftLocationPopover({ tab }: { tab: Tab }) {
	const s = store;
	const draft = tab.draftSetup!;
	const [open, setOpen] = useState(false);
	const [pickingBranch, setPickingBranch] = useState(false);
	const touch = useMediaQuery("(pointer: coarse)");
	const find = useRef<HTMLInputElement>(null);
	const branchFind = useRef<HTMLInputElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	const known = s.knownFolders();
	const folder = draft.folder;
	const isWorktree = Boolean(folder && draft.repo && draft.worktree);
	const baseLabel = draft.base ?? draft.head;
	const branchList = draft.branches.length ? draft.branches : baseLabel ? [baseLabel] : [];
	const selectedBranch = draft.base ?? draft.head;

	const browse = async () => {
		const picked = s.remote
			? await s.pick({ title: `Folder on ${s.remote}`, items: [], free: true, placeholder: folder || `/path/on/${s.remote}` })
			: await s.chooseFolder(`Folder for ${tab.agent}`);
		if (picked?.trim()) void s.setFolder(tab, picked.trim());
	};

	const icon = !folder ? HomeIcon : isWorktree ? GitBranchIcon : FolderIcon;
	const label = folder ? baseName(folder) : "Agent workspace";
	const suffix = folder && draft.repo ? baseLabel : undefined;
	const tip = !folder
		? `${tab.agent}'s own workspace (optional — click to attach a folder)`
		: isWorktree
			? `Creates a Git worktree of ${tilde(folder)} branched from ${baseLabel ?? "HEAD"} when you send`
			: draft.repo
				? `Works directly in ${tilde(folder)}${baseLabel ? ` (${baseLabel})` : ""}`
				: `Works in ${tilde(folder)}`;

	const handleOpenChange = (next: boolean) => {
		setOpen(next);
		if (!next) setPickingBranch(false);
	};

	return (
		<Popover modal open={open} onOpenChange={handleOpenChange}>
			<FooterTrigger
				Trigger={PopoverTrigger}
				open={open}
				icon={icon}
				data-control="location"
				data-mode={folder && draft.repo ? (draft.worktree ? "worktree" : "local") : "folder"}
				className="max-w-72"
				label={label}
				suffix={suffix}
				aria-label={folder ? `Location: ${folder}${suffix ? ` (${isWorktree ? "worktree from " : ""}${suffix})` : ""}` : "Location: Agent workspace"}
				tip={tip}
			/>
			<PopoverContent ref={popup} side="top" align="start" initialFocus={touch ? popup : pickingBranch ? branchFind : find} className="w-80 max-w-[calc(100vw-2rem)] gap-0 p-0">
				{pickingBranch && draft.repo && branchList.length ? (
					<>
						<div className="flex items-center gap-1 border-b px-1.5 py-1.5">
							<Button variant="ghost" size="xs" onClick={() => setPickingBranch(false)}>
								<ArrowLeftIcon data-icon="inline-start" />
								Folder
							</Button>
							<span className="ml-auto truncate pr-1.5 text-xs text-muted-foreground">{folder ? baseName(folder) : ""}</span>
						</div>
						<Command loop className="p-0">
							<CommandInput ref={branchFind} placeholder="Filter branches…" aria-label="Filter branches" />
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
														setPickingBranch(false);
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
					</>
				) : (
					<>
						<Command loop className="p-0">
							<CommandInput ref={find} placeholder="Find a folder…" aria-label="Find a folder" />
							<CommandList className="max-h-none">
								<CommandEmpty>No matching folder.</CommandEmpty>
								<ScrollArea className={BRANCH_LIST_CLASS}>
									<ScrollContent>
										<CommandGroup heading="Folder">
											<CommandItem
												value="Agent workspace default"
												data-folder-option="workspace"
												data-checked={!folder}
												onSelect={() => {
													void s.setFolder(tab, null);
													setOpen(false);
												}}
											>
												<HomeIcon />
												<span className="min-w-0 flex-1 truncate">Agent workspace</span>
												<span className="shrink-0 text-xs text-muted-foreground">default</span>
											</CommandItem>
											{known.map((dir) => (
												<CommandItem
													key={dir}
													value={`${baseName(dir)} ${tilde(dir)}`}
													data-checked={folder === dir}
													title={tilde(dir)}
													onSelect={() => void s.setFolder(tab, dir)}
												>
													<FolderIcon />
													<span className="min-w-0 flex-1 truncate">{baseName(dir)}</span>
													<span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground">{tilde(dir)}</span>
												</CommandItem>
											))}
											<CommandItem
												value="Browse folder"
												data-folder-option="browse"
												onSelect={() => {
													setOpen(false);
													void browse();
												}}
											>
												<FolderOpenIcon />
												<span className="min-w-0 flex-1 truncate">{s.remote ? `Enter path on ${s.remote}…` : "Browse…"}</span>
											</CommandItem>
										</CommandGroup>
									</ScrollContent>
								</ScrollArea>
							</CommandList>
						</Command>
						{draft.probing ? (
							<>
								<Separator />
								<div className="flex flex-col gap-2 p-2">
									<Skeleton data-control="checkout-loading" className="h-28 w-full" />
								</div>
							</>
						) : folder && draft.repo ? (
							<>
								<Separator />
								<div className="flex flex-col gap-2 p-2">
									<div className="flex items-baseline justify-between gap-2 px-1">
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
											<FolderIcon />
											Local
										</ToggleGroupItem>
										<ToggleGroupItem value="worktree" data-checkout-mode="worktree" className="min-w-0 flex-1">
											<GitBranchIcon />
											Worktree
										</ToggleGroupItem>
									</ToggleGroup>
									{branchList.length ? (
										<div className="flex flex-col gap-1">
											<div className="flex items-baseline justify-between gap-2 px-1">
												<span className="text-xs font-medium text-muted-foreground">Branch from</span>
												<span className="text-xs text-muted-foreground">
													{!draft.worktree ? "Worktree only" : branchList.length > 1 ? `${branchList.length} branches` : null}
												</span>
											</div>
											<Button
												variant="outline"
												size="sm"
												disabled={!draft.worktree}
												data-control="pick-base-branch"
												className="w-full justify-between font-normal"
												onClick={() => setPickingBranch(true)}
											>
												<span className="flex min-w-0 items-center gap-1.5">
													<GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
													<code className="truncate font-mono text-xs">{selectedBranch}</code>
													{selectedBranch === draft.head ? <span className="shrink-0 text-xs text-muted-foreground">current</span> : null}
												</span>
												<ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
											</Button>
										</div>
									) : null}
								</div>
							</>
						) : null}
					</>
				)}
			</PopoverContent>
		</Popover>
	);
}

/** Unified active location menu: shows `⎇ branch` in a worktree (no repeated folder) or `📁 folder branch` in local. */
function ActiveLocationMenu({ tab, branch }: { tab: Tab; branch?: string }) {
	const s = store;
	const [open, setOpen] = useState(false);
	const wt = tab.worktree;
	const folder = tab.folder;
	const known = s.knownFolders();
	const showIn = SHOW_IN[s.platform] ?? SHOW_IN.darwin;
	const { info, loading, onOpenChange: syncWorktree } = useWorktreeInfo(wt, () => api.worktree(tab.agent, tab.session).then((r) => r.worktree, () => undefined));
	const shownBranch = wt?.branch ?? branch;
	const path = folder ?? wt?.path;
	const canMakeWorktree = !wt && Boolean(folder && tab.repo) && !tab.session.endsWith("~u");
	const locked = Boolean(wt) || tab.busy;

	const browse = async () => {
		const picked = s.remote
			? await s.pick({ title: `Folder on ${s.remote}`, items: [], free: true, placeholder: folder || `/path/on/${s.remote}` })
			: await s.chooseFolder(`Folder for ${tab.agent}`);
		if (picked?.trim()) void s.setFolder(tab, picked.trim());
	};

	const handleOpenChange = (next: boolean) => {
		setOpen(next);
		syncWorktree(next);
	};

	const icon = wt ? GitBranchIcon : folder ? FolderIcon : HomeIcon;
	const label = wt ? wt.branch : folder ? baseName(folder) : "Agent workspace";
	const suffix = !wt && folder && tab.repo ? branch : undefined;
	const tip = wt
		? `Works in worktree ${wt.branch} of ${tilde(wt.repo)} (from ${wt.base})`
		: folder
			? `Works in ${tilde(folder)}${branch ? ` (${branch})` : ""}`
			: `${tab.agent}'s own workspace (click to attach a folder)`;

	const heading = wt
		? `Worktree · ${baseName(wt.repo)} · ${info ? worktreeSummary(info) : `from ${wt.base}`}`
		: folder
			? `${baseName(folder)}${branch ? ` · on ${branch}` : ""}`
			: "Folder";

	return (
		<DropdownMenu open={open} onOpenChange={handleOpenChange}>
			<FooterTrigger
				Trigger={DropdownMenuTrigger}
				open={open}
				icon={icon}
				data-control="location"
				data-mode={wt ? "worktree" : folder && tab.repo ? "local" : "folder"}
				className="max-w-72"
				label={label}
				suffix={suffix}
				aria-label={wt ? `Worktree: ${wt.branch}` : folder ? `Folder: ${folder}${branch ? ` (${branch})` : ""}` : "Folder: Agent workspace"}
				tip={tip}
			/>
			<DropdownMenuContent side="top" align="start" className="w-80">
				{wt || folder ? (
					<>
						<DropdownMenuGroup>
							<DropdownMenuLabel className="truncate">{heading}</DropdownMenuLabel>
							{shownBranch ? <CopyMenuItem action="copy-branch" label="Copy branch" value={shownBranch} onCopy={() => void s.copyText(shownBranch, `Copied ${shownBranch}.`)} /> : null}
							{path ? <CopyMenuItem action="copy-path" label="Copy path" value={path} display={tilde(path)} onCopy={() => void s.copyText(path, "Copied the path.")} /> : null}
							{wt?.repo && wt.repo !== path ? <CopyMenuItem action="copy-repo" label="Copy repository path" value={wt.repo} display={tilde(wt.repo)} onCopy={() => void s.copyText(wt.repo, "Copied the repository path.")} /> : null}
						</DropdownMenuGroup>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							{!s.remote && path ? (
								<DropdownMenuItem data-action="reveal" onClick={() => void bridge.reveal(path)}>
									<ExternalLinkIcon />
									{showIn}
								</DropdownMenuItem>
							) : null}
							<DropdownMenuItem data-action="terminal" onClick={() => void s.command("code-terminal")}>
								<SquareTerminalIcon />
								Open terminal
							</DropdownMenuItem>
							{canMakeWorktree ? (
								<DropdownMenuItem data-action="make-worktree" disabled={tab.busy} onClick={() => void s.makeWorktree(tab)}>
									<GitBranchPlusIcon />
									Move into a worktree
								</DropdownMenuItem>
							) : null}
						</DropdownMenuGroup>
					</>
				) : null}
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
				) : (
					<>
						{folder ? <DropdownMenuSeparator /> : null}
						<DropdownMenuGroup>
							<DropdownMenuLabel>{folder ? "Switch folder" : "Folder"}</DropdownMenuLabel>
							<DropdownMenuRadioGroup value={folder ?? "__workspace__"} onValueChange={(next: string) => void s.setFolder(tab, next === "__workspace__" ? null : next)}>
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
							<DropdownMenuItem data-folder-option="browse" disabled={locked} onClick={() => void browse()}>
								<FolderOpenIcon />
								{s.remote ? `Enter path on ${s.remote}…` : "Browse…"}
							</DropdownMenuItem>
						</DropdownMenuGroup>
					</>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
