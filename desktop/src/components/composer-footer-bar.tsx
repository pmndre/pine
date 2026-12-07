import { ChevronDownIcon, ClipboardListIcon, FolderIcon, FolderOpenIcon, GitBranchIcon, GitForkIcon, HomeIcon, type LucideIcon, RotateCcwIcon, ShieldCheckIcon, ShieldIcon, TargetIcon, UsersIcon, XIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { useMediaQuery } from "usehooks-ts";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { ModelEffortPicker } from "@/components/model-effort-picker";
import { ScrollContent } from "@/components/scroll-content";
import { api } from "../api.ts";
import { bridge } from "../bridge.ts";
import { SHOW_IN } from "../FileActions.tsx";
import { store, type Tab, useModel } from "../model.ts";
import { baseName, MODES, tilde } from "../text.ts";

const SCROLL_LIST_CLASS =
	"min-w-0 *:data-[slot=scroll-area-viewport]:max-h-52 *:data-[slot=scroll-area-viewport]:scroll-fade *:data-[slot=scroll-area-scrollbar]:pointer-events-none *:data-[slot=scroll-area-scrollbar]:opacity-0 *:data-[slot=scroll-area-scrollbar]:transition-opacity *:data-[slot=scroll-area-scrollbar]:data-hovering:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-hovering:opacity-100 *:data-[slot=scroll-area-scrollbar]:data-scrolling:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-scrolling:opacity-100";

const MODE_SHORT: Record<string, string> = {
	auto: "Works freely; asks before risky actions.",
	safe: "Sandboxed; asks before touching outside.",
	plan: "Read-only planning; makes no changes.",
	manual: "Sandboxed; asks before every action.",
	bypass: "No sandbox and no approval prompts.",
};

/** Stock Item mode strip directly above the composer for Goal / Swarm / Board task drafts. */
export function DraftLoopStrip({ tab }: { tab: Tab }) {
	useModel(tab);
	const loop = tab.draftSetup?.loop;
	if (!loop) return null;
	const Icon = loop === "goal" ? TargetIcon : loop === "swarm" ? UsersIcon : ClipboardListIcon;
	const title = loop === "goal" ? "Goal" : loop === "swarm" ? "Swarm" : "Board task";
	const about =
		loop === "goal"
			? "Works across rounds until a judge confirms the goal is met"
			: loop === "swarm"
				? "Splits the job across sub-agents on a board and verifies the result"
				: `Posts the first task on ${tab.agent}'s main board and opens it`;
	return (
		<Item variant="outline" size="xs" data-slot="draft-loop-strip" data-loop={loop} className="flex-nowrap">
			<ItemMedia variant="icon">
				<Icon className="text-muted-foreground" />
			</ItemMedia>
			<ItemContent className="min-w-0 flex-row items-center gap-2">
				<ItemTitle className="shrink-0">{title}</ItemTitle>
				<ItemDescription className="truncate">{about}</ItemDescription>
			</ItemContent>
			<ItemActions>
				<ToggleGroup
					size="sm"
					variant="outline"
					value={[loop]}
					onValueChange={(next) => {
						const picked = next[0];
						if (picked === "goal" || picked === "swarm" || picked === "board-task") store.setDraftLoop(tab, picked);
					}}
					aria-label="Work mode"
				>
					<ToggleGroupItem value="goal">Goal</ToggleGroupItem>
					<ToggleGroupItem value="swarm">Swarm</ToggleGroupItem>
					<ToggleGroupItem value="board-task">Board task</ToggleGroupItem>
				</ToggleGroup>
				<HoverTooltip>
					<TooltipTrigger render={<Button variant="ghost" size="icon-xs" data-action="dismiss-loop" aria-label="Revert to plain conversation" onClick={() => store.setDraftLoop(tab, undefined)} />}>
						<XIcon />
					</TooltipTrigger>
					<TooltipContent>Revert to plain conversation</TooltipContent>
				</HoverTooltip>
			</ItemActions>
		</Item>
	);
}

/**
 * Permanent borderless footer bar below the composer. Stays in the exact same position from draft
 * through active conversation so nothing jumps after the first prompt:
 * - Left: Folder (`Agent workspace` default, known Pine folders, `Browse…`) and Git checkout mode
 *   (`Local` / `Worktree · <base>` popover in draft, or active repo/worktree menu).
 * - Right: Model + Reasoning popover and Security Mode menu.
 */
export function ComposerFooterBar({ tab }: { tab: Tab }) {
	const s = useModel(store);
	useModel(tab);
	const draft = tab.draftSetup;
	const isDraft = draft !== undefined;
	const info = s.agent(tab.agent);
	const folder = isDraft ? draft.folder : tab.folder;
	const repo = isDraft ? draft.repo : tab.repo;

	if (isDraft && draft.loop === "board-task") {
		return (
			<div data-slot="composer-footer-bar" data-state="draft" className="flex min-h-6 items-center gap-1.5 px-2 text-xs text-muted-foreground">
				<ClipboardListIcon className="size-3.5 shrink-0" />
				<span className="truncate">{`Posts to ${tab.agent}'s main board · switch agent above or pick Goal / Swarm`}</span>
			</div>
		);
	}

	return (
		<div data-slot="composer-footer-bar" data-state={isDraft ? "draft" : "active"} className="flex min-h-6 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1 text-muted-foreground">
			<div className="flex min-w-0 items-center gap-1">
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
			<div className="ml-auto flex min-w-0 items-center gap-1">
				<ModelEffortPicker
					agent={tab.agent}
					model={s.modelOf(tab)}
					defaultModel={info?.model}
					modelOverride={Boolean(tab.model)}
					thinking={s.thinkingOf(tab)}
					defaultThinking={info?.thinking}
					thinkingOverride={Boolean(tab.reasoning)}
					loadModels={() => s.attempt(() => api.models())}
					onPickModel={(next) => void s.setSessionModel(tab, next, { quiet: true })}
					onPickThinking={(level) => void s.setReasoning(tab, level, { quiet: true })}
					onConnectModel={() => void s.connectModel()}
					align="end"
				/>
				<ModePicker tab={tab} />
			</div>
		</div>
	);
}

/** Shared ghost xs trigger + HoverTooltip disabled while its menu/popover is open. */
function FooterTrigger({ Trigger, open, icon: Icon, label, tip, variant = "ghost", className, ...props }: { Trigger: typeof DropdownMenuTrigger | typeof PopoverTrigger; open: boolean; icon: LucideIcon; label: ReactNode; tip: ReactNode; variant?: "ghost" | "destructive"; className?: string } & Omit<ComponentProps<typeof Button>, "variant" | "size" | "children">) {
	return (
		<HoverTooltip disabled={open}>
			<TooltipTrigger render={<Trigger render={<Button variant={variant} size="xs" className={cn(variant === "ghost" && "text-muted-foreground hover:text-foreground", className)} {...props} />} />}>
				<Icon data-icon="inline-start" />
				<span className="truncate">{label}</span>
				<ChevronDownIcon data-icon="inline-end" />
			</TooltipTrigger>
			<TooltipContent>{tip}</TooltipContent>
		</HoverTooltip>
	);
}

function ModePicker({ tab }: { tab: Tab }) {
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
				data-control="mode"
				data-value={mode}
				label={`${label}${paused ? " (paused)" : ""}`}
				aria-label={`Mode: ${mode}${paused ? " (paused)" : ""}, how much this agent does without asking`}
				tip={`Mode: ${label}${paused ? " (paused)" : ""}${tab.mode ? ` (for this conversation; ${tab.agent}'s default is ${defaultMode})` : ""}, how much this agent does without asking`}
			/>
			<DropdownMenuContent side="top" align="end" className="w-76">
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
	const lockedToWorktree = !isDraft && Boolean(tab.worktree);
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
				label={folder ? baseName(folder) : "Agent workspace"}
				aria-label={folder ? `Folder: ${folder}` : "Folder: Agent workspace"}
				tip={folder ? `Works in ${tilde(folder)}` : `${tab.agent}'s own workspace (optional — click to attach a folder)`}
			/>
			<DropdownMenuContent side="top" align="start" className="w-72">
				<DropdownMenuGroup>
					<DropdownMenuLabel>Folder</DropdownMenuLabel>
					<DropdownMenuRadioGroup value={folder ?? "__workspace__"} onValueChange={(next: string) => void s.setFolder(tab, next === "__workspace__" ? null : next)}>
						<DropdownMenuRadioItem value="__workspace__" data-folder-option="workspace" disabled={lockedToWorktree} closeOnClick>
							<HomeIcon />
							<span className="min-w-0 flex-1 truncate">Agent workspace</span>
							<span className="shrink-0 text-xs text-muted-foreground">default</span>
						</DropdownMenuRadioItem>
						{known.map((dir) => (
							<DropdownMenuRadioItem key={dir} value={dir} disabled={lockedToWorktree} closeOnClick title={tilde(dir)}>
								<FolderIcon />
								<span className="min-w-0 flex-1 truncate">{baseName(dir)}</span>
								<span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground">{tilde(dir)}</span>
							</DropdownMenuRadioItem>
						))}
					</DropdownMenuRadioGroup>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					<DropdownMenuItem data-folder-option="browse" disabled={lockedToWorktree} onClick={() => void browse()}>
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
	const label = `${draft.worktree ? "Worktree" : "Local"}${baseLabel ? ` · ${baseLabel}` : ""}`;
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
				aria-label={`Checkout: ${label}`}
				tip={draft.worktree ? `Creates a Git worktree branched from ${baseLabel ?? "HEAD"} when you send` : "Works directly in the repository checkout"}
			/>
			<PopoverContent ref={popup} side="top" align="start" initialFocus={touch ? popup : find} className="w-76 max-w-[calc(100vw-2rem)] gap-0 p-0">
				{branchList.length ? (
					<>
						<Command loop>
							<CommandInput ref={find} placeholder="Filter branches…" aria-label="Filter branches" />
							<CommandList className="max-h-none">
								<CommandEmpty>No matching branch.</CommandEmpty>
								<ScrollArea className={SCROLL_LIST_CLASS}>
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
	const shownBranch = wt?.branch ?? branch;
	const label = wt ? `Worktree · ${wt.branch}` : branch ? `Local · ${branch}` : "Local";

	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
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
			<DropdownMenuContent side="top" align="start" className="w-fit min-w-52">
				<DropdownMenuGroup>
					<DropdownMenuLabel>{wt ? `Worktree · ${wt.branch}` : "Git checkout"}</DropdownMenuLabel>
					<DropdownMenuItem onClick={() => void s.worktreeMenu(tab)}>
						<GitForkIcon />
						{wt ? "Manage worktree…" : "Create worktree…"}
					</DropdownMenuItem>
					{shownBranch ? (
						<DropdownMenuItem onClick={() => void s.copyText(shownBranch, `Copied ${shownBranch}.`)}>
							<GitBranchIcon />
							Copy branch name
						</DropdownMenuItem>
					) : null}
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
