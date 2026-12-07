import { CheckIcon, ChevronDownIcon, FolderIcon, FolderOpenIcon, GitBranchIcon, GitForkIcon, HomeIcon, RotateCcwIcon, ShieldCheckIcon, ShieldIcon, TargetIcon, UsersIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { ModelEffortPicker } from "@/components/model-effort-picker";
import { api } from "../api.ts";
import { bridge } from "../bridge.ts";
import { SHOW_IN } from "../FileActions.tsx";
import { store, type Tab, useModel } from "../model.ts";
import { baseName, MODES, tilde } from "../text.ts";

/** Subtle attached mode strip directly above the composer for Goal / Swarm drafts. */
export function DraftLoopStrip({ tab }: { tab: Tab }) {
	useModel(tab);
	const loop = tab.draftSetup?.loop;
	if (!loop) return null;
	const Icon = loop === "goal" ? TargetIcon : UsersIcon;
	const about = loop === "goal" ? "Works across rounds until a judge confirms the goal is met" : "Splits the job across sub-agents on a board and verifies the result";
	return (
		<div data-slot="draft-loop-strip" data-loop={loop} className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs">
			<Icon className="size-3.5 shrink-0 text-muted-foreground" />
			<span className="font-medium text-foreground">{loop === "goal" ? "Goal" : "Swarm"}</span>
			<span className="min-w-0 flex-1 truncate text-muted-foreground">{about}</span>
			<ToggleGroup
				size="sm"
				variant="outline"
				value={[loop]}
				onValueChange={(next) => {
					const picked = next[0];
					if (picked === "goal" || picked === "swarm") store.setDraftLoop(tab, picked);
				}}
				aria-label="Work mode"
			>
				<ToggleGroupItem value="goal">Goal</ToggleGroupItem>
				<ToggleGroupItem value="swarm">Swarm</ToggleGroupItem>
			</ToggleGroup>
			<HoverTooltip>
				<TooltipTrigger render={<Button variant="ghost" size="icon-xs" data-action="dismiss-loop" aria-label="Revert to plain conversation" onClick={() => store.setDraftLoop(tab, undefined)} />}>
					<XIcon />
				</TooltipTrigger>
				<TooltipContent>Revert to plain conversation</TooltipContent>
			</HoverTooltip>
		</div>
	);
}

/**
 * Permanent borderless footer bar below the composer. Stays in the exact same position from draft
 * through active conversation so nothing jumps after the first prompt:
 * - Left: Folder (`Agent workspace` default, known Pine folders, `Browse…`) and Git checkout mode
 *   (Option B unified `Local` / `Worktree · <base>` popover in draft, or worktree lifecycle menu).
 * - Right: Homogenized Model + Effort popover and Security Mode popover.
 */
export function ComposerFooterBar({ tab }: { tab: Tab }) {
	const s = useModel(store);
	useModel(tab);
	const draft = tab.draftSetup;
	const isDraft = draft !== undefined;
	const info = s.agent(tab.agent);
	const folder = isDraft ? draft.folder : tab.folder;
	const repo = isDraft ? draft.repo : tab.repo;
	const activeBranch = s.branchOf(tab);
	const currentModel = s.modelOf(tab);
	const thinking = s.thinkingOf(tab);

	return (
		<div data-slot="composer-footer-bar" data-state={isDraft ? "draft" : "active"} className="flex min-h-6 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1 text-muted-foreground">
			{/* Left: Folder & Git checkout */}
			<div className="flex min-w-0 items-center gap-1">
				<FolderPopover tab={tab} folder={folder} isDraft={isDraft} />
				{isDraft ? (
					draft.probing ? (
						<Skeleton data-control="checkout-loading" className="h-6 w-28" />
					) : repo ? (
						<DraftCheckoutPopover tab={tab} />
					) : null
				) : tab.worktree ? (
					<ActiveWorktreeMenu tab={tab} />
				) : folder && repo ? (
					<ActiveLocalRepoMenu tab={tab} branch={activeBranch} />
				) : null}
			</div>

			{/* Right: Model/Effort & Security Mode (homogenized Command popovers) */}
			<div className="ml-auto flex min-w-0 items-center gap-1">
				<ModelEffortPicker
					agent={tab.agent}
					model={currentModel}
					defaultModel={info?.model}
					modelOverride={Boolean(tab.model)}
					thinking={thinking}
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

/** Stock shadcn DropdownMenu with RadioGroup + Item(size="xs") for the 5 security modes. */
function ModePicker({ tab }: { tab: Tab }) {
	const s = store;
	const [open, setOpen] = useState(false);
	const info = s.agent(tab.agent);
	const mode = s.modeOf(tab);
	const defaultMode = info?.mode ?? "auto";
	const paused = s.bypassPaused(tab);
	const tainted = s.taints.get(`${tab.agent}:${tab.session}`);
	const untrusted = tab.session.endsWith("~u");
	const label = MODES.find((m) => m.value === mode)?.label ?? mode;
	const danger = mode === "bypass" && !paused;

	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<HoverTooltip disabled={open}>
				<TooltipTrigger
					render={
						<DropdownMenuTrigger
							render={
								<Button
									variant={danger ? "destructive" : "ghost"}
									size="xs"
									data-control="mode"
									data-value={mode}
									className={cn(!danger && "text-muted-foreground hover:text-foreground")}
									aria-label={`Mode: ${mode}${paused ? " (paused)" : ""}, how much this agent does without asking`}
								/>
							}
						/>
					}
				>
					<ShieldIcon data-icon="inline-start" />
					<span>{label}{paused ? " (paused)" : ""}</span>
					<ChevronDownIcon data-icon="inline-end" />
				</TooltipTrigger>
				<TooltipContent>
					Mode: {label}{paused ? " (paused)" : ""}{tab.mode ? ` (for this conversation; ${tab.agent}'s default is ${defaultMode})` : ""}, how much this agent does without asking
				</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent side="top" align="end" className="w-80">
				<DropdownMenuGroup>
					<DropdownMenuLabel>Security mode</DropdownMenuLabel>
					<DropdownMenuRadioGroup value={mode} onValueChange={(next: string) => void s.setMode(tab, next)}>
						{MODES.map((m) => (
							<DropdownMenuRadioItem key={m.value} value={m.value} closeOnClick className="items-start py-1.5">
								<Item size="xs">
									<ItemContent>
										<ItemTitle>
											<span className={cn(m.value === "bypass" && "text-destructive")}>{m.label}</span>
											{m.value === defaultMode ? <Badge variant="secondary">default</Badge> : null}
										</ItemTitle>
										<ItemDescription className="line-clamp-none">{m.about}</ItemDescription>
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

function FolderPopover({ tab, folder, isDraft }: { tab: Tab; folder?: string; isDraft: boolean }) {
	const s = store;
	const [open, setOpen] = useState(false);
	const [remoteInputOpen, setRemoteInputOpen] = useState(false);
	const [remotePath, setRemotePath] = useState("");
	const known = s.knownFolders();
	const showIn = SHOW_IN[s.platform] ?? SHOW_IN.darwin;
	const lockedToWorktree = !isDraft && Boolean(tab.worktree);

	const pickWorkspace = () => {
		setOpen(false);
		void s.setFolder(tab, null);
	};

	const pickKnown = (dir: string) => {
		setOpen(false);
		void s.setFolder(tab, dir);
	};

	const browse = async () => {
		if (s.remote) {
			setRemotePath(folder ?? "");
			setRemoteInputOpen(true);
			return;
		}
		setOpen(false);
		const picked = await s.chooseFolder(`Folder for ${tab.agent}`);
		if (picked) void s.setFolder(tab, picked);
	};

	const applyRemotePath = () => {
		const trimmed = remotePath.trim();
		if (!trimmed) return;
		setRemoteInputOpen(false);
		setOpen(false);
		void s.setFolder(tab, trimmed);
	};

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) setRemoteInputOpen(false);
			}}
		>
			<HoverTooltip>
				<TooltipTrigger render={<PopoverTrigger render={<Button variant="ghost" size="xs" data-control="folder" className="max-w-48 text-muted-foreground hover:text-foreground" aria-label={folder ? `Folder: ${folder}` : "Folder: Agent workspace"} />} />}>
					<FolderIcon data-icon="inline-start" />
					<span className="truncate">{folder ? baseName(folder) : "Agent workspace"}</span>
					<ChevronDownIcon data-icon="inline-end" />
				</TooltipTrigger>
				<TooltipContent>{folder ? `Works in ${tilde(folder)}` : `${tab.agent}'s own workspace (optional — click to attach a folder)`}</TooltipContent>
			</HoverTooltip>
			<PopoverContent side="top" align="start" className="w-72 p-1.5">
				<div className="flex flex-col gap-0.5">
					<Button
						variant="ghost"
						size="sm"
						data-folder-option="workspace"
						disabled={lockedToWorktree}
						className="w-full justify-start font-normal"
						onClick={pickWorkspace}
					>
						<HomeIcon data-icon="inline-start" />
						<span className="min-w-0 flex-1 truncate text-left">Agent workspace</span>
						{!folder ? <CheckIcon data-icon="inline-end" /> : null}
					</Button>
					{known.length ? (
						<>
							<Separator className="my-1" />
							<div className="flex max-h-48 flex-col gap-0.5 overflow-y-auto">
								{known.map((dir) => {
									const active = folder === dir;
									return (
										<Button
											key={dir}
											variant="ghost"
											size="sm"
											disabled={lockedToWorktree}
											className="w-full justify-start font-normal"
											onClick={() => pickKnown(dir)}
											title={tilde(dir)}
										>
											<FolderIcon data-icon="inline-start" />
											<span className="min-w-0 flex-1 truncate text-left">{baseName(dir)}</span>
											<span className="max-w-28 truncate text-xs text-muted-foreground">{tilde(dir)}</span>
											{active ? <CheckIcon data-icon="inline-end" /> : null}
										</Button>
									);
								})}
							</div>
						</>
					) : null}
					<Separator className="my-1" />
					{remoteInputOpen ? (
						<div className="flex items-center gap-1.5 px-1 py-0.5">
							<Input
								value={remotePath}
								onChange={(e) => setRemotePath(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter") applyRemotePath();
									if (e.key === "Escape") setRemoteInputOpen(false);
								}}
								placeholder={`/path/on/${s.remote}`}
								className="h-7 text-xs"
								autoFocus
							/>
							<Button size="xs" onClick={applyRemotePath} disabled={!remotePath.trim()}>
								Use
							</Button>
						</div>
					) : (
						<Button variant="ghost" size="sm" data-folder-option="browse" disabled={lockedToWorktree} className="w-full justify-start font-normal" onClick={() => void browse()}>
							<FolderOpenIcon data-icon="inline-start" />
							<span className="min-w-0 flex-1 truncate text-left">{s.remote ? `Enter path on ${s.remote}…` : "Browse…"}</span>
						</Button>
					)}
					{!isDraft && folder && !s.remote ? (
						<Button
							variant="ghost"
							size="sm"
							data-folder-option="reveal"
							className="w-full justify-start font-normal"
							onClick={() => {
								setOpen(false);
								void bridge.reveal(folder);
							}}
						>
							<FolderIcon data-icon="inline-start" />
							<span className="min-w-0 flex-1 truncate text-left">{showIn}</span>
						</Button>
					) : null}
				</div>
			</PopoverContent>
		</Popover>
	);
}

/** Option B unified popover in draft state: Local vs. Worktree + Branch from selector. */
function DraftCheckoutPopover({ tab }: { tab: Tab }) {
	const s = store;
	const draft = tab.draftSetup!;
	const [open, setOpen] = useState(false);
	const baseLabel = draft.base ?? draft.head;
	const Icon = draft.worktree ? GitForkIcon : GitBranchIcon;
	const label = `${draft.worktree ? "Worktree" : "Local"}${baseLabel ? ` · ${baseLabel}` : ""}`;

	const branchList = draft.branches.length ? draft.branches : baseLabel ? [baseLabel] : [];
	const items = [
		...(draft.detached && !draft.base ? [{ label: "Detached HEAD", value: null as string | null }] : []),
		...branchList.map((b) => ({ label: b === draft.head ? `${b} (current)` : b, value: b as string | null })),
	];
	const selectedValue: string | null = draft.base ?? draft.head ?? null;

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<HoverTooltip>
				<TooltipTrigger render={<PopoverTrigger render={<Button variant="ghost" size="xs" data-control="checkout" data-mode={draft.worktree ? "worktree" : "local"} className="max-w-56 text-muted-foreground hover:text-foreground" aria-label={`Checkout: ${label}`} />} />}>
					<Icon data-icon="inline-start" />
					<span className="truncate">{label}</span>
					<ChevronDownIcon data-icon="inline-end" />
				</TooltipTrigger>
				<TooltipContent>{draft.worktree ? `Creates a Git worktree branched from ${baseLabel ?? "HEAD"} when you send` : "Works directly in the repository checkout"}</TooltipContent>
			</HoverTooltip>
			<PopoverContent side="top" align="start" className="w-72">
				<FieldGroup className="gap-3">
					<Field>
						<FieldLabel>Checkout</FieldLabel>
						<ToggleGroup
							variant="outline"
							size="sm"
							spacing={0}
							className="w-full"
							value={[draft.worktree ? "worktree" : "local"]}
							onValueChange={(next) => {
								const v = next[0];
								if (v === "local") s.setDraftWorktree(tab, false);
								else if (v === "worktree") s.setDraftWorktree(tab, true);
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
						<FieldDescription>
							{draft.worktree ? "Isolated branch in .pine/worktrees" : "Work directly in this checkout"}
						</FieldDescription>
					</Field>
					{items.length ? (
						<>
							<Separator />
							<Field>
								<FieldLabel>Branch from</FieldLabel>
								<Select
									items={items}
									value={selectedValue}
									onValueChange={(next) => {
										if (typeof next === "string" && next) {
											s.setDraftBase(tab, next);
											if (!draft.worktree) s.setDraftWorktree(tab, true);
										}
									}}
								>
									<SelectTrigger size="sm" data-control="base-branch" className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent alignItemWithTrigger={false} side="top" align="start">
										<SelectGroup>
											{items.map((item) => (
												<SelectItem key={item.value ?? "__detached__"} value={item.value}>
													<span className={cn("truncate", item.value && "font-mono text-xs")}>{item.label}</span>
												</SelectItem>
											))}
										</SelectGroup>
									</SelectContent>
								</Select>
							</Field>
						</>
					) : null}
				</FieldGroup>
			</PopoverContent>
		</Popover>
	);
}

function ActiveWorktreeMenu({ tab }: { tab: Tab }) {
	const s = store;
	const wt = tab.worktree!;
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<Button variant="ghost" size="xs" data-control="checkout" data-mode="worktree" className="max-w-56 text-muted-foreground hover:text-foreground" aria-label={`Worktree: ${wt.branch}`} />} />}>
					<GitForkIcon data-icon="inline-start" />
					<span className="truncate">Worktree · {wt.branch}</span>
					<ChevronDownIcon data-icon="inline-end" />
				</TooltipTrigger>
				<TooltipContent>Worktree {wt.branch} (branched from {wt.base})</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent side="top" align="start" className="w-fit min-w-56">
				<DropdownMenuGroup>
					<DropdownMenuLabel>Worktree · {wt.branch}</DropdownMenuLabel>
					<DropdownMenuItem onClick={() => void s.worktreeMenu(tab)}>
						<GitForkIcon />
						Manage worktree (Merge / Update / Remove)…
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem onClick={() => void s.copyText(wt.branch, `Copied ${wt.branch}.`)}>
						<GitBranchIcon />
						Copy branch name
					</DropdownMenuItem>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function ActiveLocalRepoMenu({ tab, branch }: { tab: Tab; branch?: string }) {
	const s = store;
	const label = branch ? `Local · ${branch}` : "Local";
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<Button variant="ghost" size="xs" data-control="checkout" data-mode="local" className="max-w-56 text-muted-foreground hover:text-foreground" aria-label={`Checkout: ${label}`} />} />}>
					<GitBranchIcon data-icon="inline-start" />
					<span className="truncate">{label}</span>
					<ChevronDownIcon data-icon="inline-end" />
				</TooltipTrigger>
				<TooltipContent>Working directly in the repository checkout</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent side="top" align="start" className="w-fit min-w-52">
				<DropdownMenuGroup>
					<DropdownMenuLabel>Git checkout</DropdownMenuLabel>
					<DropdownMenuItem onClick={() => void s.worktreeMenu(tab)}>
						<GitForkIcon />
						Create worktree…
					</DropdownMenuItem>
					{branch ? (
						<DropdownMenuItem onClick={() => void s.copyText(branch, `Copied ${branch}.`)}>
							<GitBranchIcon />
							Copy branch name
						</DropdownMenuItem>
					) : null}
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
