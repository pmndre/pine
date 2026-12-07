import {
	ChevronDownIcon,
	CopyIcon,
	ExternalLinkIcon,
	FolderIcon,
	GitBranchIcon,
	GitBranchPlusIcon,
	GitCommitHorizontalIcon,
	GitMergeIcon,
	RotateCwIcon,
	SquareTerminalIcon,
	Trash2Icon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { WorktreeInfo } from "../api.ts";
import { tilde } from "../text.ts";
import { type WorktreeAction, worktreeActions, worktreeSafeToDiscard, worktreeSummary } from "../worktree-actions.ts";

export interface LocationWorktree {
	branch: string;
	base: string;
	path: string;
	repo: string;
}

export interface LocationMenuProps {
	folder?: string;
	/** Checked-out branch for a regular git folder; a worktree uses `worktree.branch`. */
	branch?: string;
	worktree?: LocationWorktree;
	/** Preloaded live worktree status (for controlled/story states); otherwise fetched via `loadWorktree` on open. */
	worktreeInfo?: WorktreeInfo | null;
	/** Fetches live worktree status when the menu opens on a worktree conversation. */
	loadWorktree?: () => Promise<WorktreeInfo | null | undefined>;
	/** Platform label for revealing the folder (e.g. "Show in Finder"); omitted when `onReveal` is absent. */
	revealLabel?: string;
	onCopy: (text: string, said: string) => void;
	onReveal?: (path: string) => void;
	onOpenTerminal?: () => void;
	onWorktreeAction?: (info: WorktreeInfo, action: WorktreeAction) => void;
	onManageWorktree?: () => void;
	onMakeWorktree?: () => void;
	onChangeFolder?: () => void;
	defaultOpen?: boolean;
}

/** Inline worktree actions (merge, squash, update, commit, discard/keep) shared by header and footer repo menus. */
export function WorktreeMenuItems({
	info,
	loading,
	onWorktreeAction,
	onManageWorktree,
}: {
	info: WorktreeInfo | null | undefined;
	loading?: boolean;
	onWorktreeAction?: (info: WorktreeInfo, action: WorktreeAction) => void;
	onManageWorktree?: () => void;
}) {
	if (loading) {
		return (
			<div className="flex flex-col gap-1 px-1.5 py-1" aria-busy>
				<Skeleton className="h-6 w-2/3" />
				<Skeleton className="h-6 w-1/2" />
			</div>
		);
	}
	if (info && onWorktreeAction) {
		const actions = worktreeActions(info);
		const primary = actions.filter((a) => a !== "discard" && a !== "keep");
		const closing = actions.filter((a) => a === "discard" || a === "keep");
		const safe = worktreeSafeToDiscard(info);
		return (
			<>
				{primary.length ? (
					<DropdownMenuGroup>
						{primary.includes("merge") ? (
							<DropdownMenuItem data-action="worktree-merge" onClick={() => onWorktreeAction(info, "merge")}>
								<GitMergeIcon />
								<span>Merge into {info.base}</span>
							</DropdownMenuItem>
						) : null}
						{primary.includes("squash") ? (
							<DropdownMenuItem data-action="worktree-squash" onClick={() => onWorktreeAction(info, "squash")}>
								<GitMergeIcon />
								<span>Squash into {info.base}</span>
							</DropdownMenuItem>
						) : null}
						{primary.includes("update") ? (
							<DropdownMenuItem data-action="worktree-update" onClick={() => onWorktreeAction(info, "update")}>
								<RotateCwIcon />
								<span>Update from {info.base}</span>
							</DropdownMenuItem>
						) : null}
						{primary.includes("commit") ? (
							<DropdownMenuItem data-action="worktree-commit" onClick={() => onWorktreeAction(info, "commit")}>
								<GitCommitHorizontalIcon />
								<span>Ask the agent to commit</span>
							</DropdownMenuItem>
						) : null}
					</DropdownMenuGroup>
				) : null}
				{primary.length && closing.length ? <DropdownMenuSeparator /> : null}
				{closing.length ? (
					<DropdownMenuGroup>
						{closing.includes("discard") ? (
							<DropdownMenuItem
								data-action="worktree-discard"
								variant={safe ? "default" : "destructive"}
								onClick={() => onWorktreeAction(info, "discard")}
							>
								<Trash2Icon />
								<span>{safe ? "Discard worktree" : "Discard worktree…"}</span>
							</DropdownMenuItem>
						) : null}
						{closing.includes("keep") ? (
							<DropdownMenuItem data-action="worktree-keep" onClick={() => onWorktreeAction(info, "keep")}>
								<GitBranchIcon />
								<span>Discard, keep branch</span>
							</DropdownMenuItem>
						) : null}
					</DropdownMenuGroup>
				) : null}
			</>
		);
	}
	if (onManageWorktree) {
		return (
			<DropdownMenuGroup>
				<DropdownMenuItem data-action="worktree-manage" onClick={onManageWorktree}>
					<GitBranchIcon />
					<span>Manage worktree…</span>
				</DropdownMenuItem>
			</DropdownMenuGroup>
		);
	}
	return null;
}

/**
 * The conversation header's working-location menu (worktree or folder): copy the branch or path,
 * reveal the folder, open a terminal, and run worktree or folder actions in place.
 */
export function LocationMenu({
	folder,
	branch: folderBranch,
	worktree,
	worktreeInfo,
	loadWorktree,
	revealLabel,
	onCopy,
	onReveal,
	onOpenTerminal,
	onWorktreeAction,
	onManageWorktree,
	onMakeWorktree,
	onChangeFolder,
	defaultOpen,
}: LocationMenuProps) {
	const [open, setOpen] = useState(Boolean(defaultOpen));
	const [loaded, setLoaded] = useState<WorktreeInfo | null | undefined>(worktreeInfo);
	const [loading, setLoading] = useState(false);
	const seq = useRef(0);

	const path = folder ?? worktree?.path;
	const branch = worktree?.branch ?? folderBranch;
	const info = worktreeInfo !== undefined ? worktreeInfo : loaded;

	useEffect(() => {
		seq.current++;
		setLoaded(worktreeInfo);
		setLoading(false);
	}, [worktree?.branch, worktree?.path, worktreeInfo]);

	const handleOpenChange = (next: boolean) => {
		setOpen(next);
		if (!next) {
			seq.current++;
			setLoading(false);
			return;
		}
		if (worktree && worktreeInfo === undefined && loadWorktree) {
			const id = ++seq.current;
			setLoading(true);
			void loadWorktree().then(
				(res) => {
					if (seq.current !== id) return;
					setLoaded(res);
					setLoading(false);
				},
				() => {
					if (seq.current !== id) return;
					setLoaded(undefined);
					setLoading(false);
				},
			);
		}
	};

	if (!worktree && !folder) return null;

	const hasOpen = Boolean((onReveal && path) || onOpenTerminal);
	const hasFolderActions = Boolean(!worktree && (onMakeWorktree || onChangeFolder));

	const label = worktree
		? `Worktree · ${info ? worktreeSummary(info) : `from ${worktree.base}`}`
		: branch
			? `Folder · on ${branch}`
			: "Folder";

	const tooltip = worktree
		? `Works in the worktree ${worktree.branch} of ${worktree.base}${path ? `, at ${path}` : ""}`
		: `Works in ${folder}${branch ? ` (${branch})` : ""}`;

	return (
		<DropdownMenu open={open} onOpenChange={handleOpenChange}>
			<HoverTooltip>
				<TooltipTrigger
					render={
						<DropdownMenuTrigger
							render={
								<Button
									variant="ghost"
									size="xs"
									className="min-w-0 shrink"
									data-slot="location-trigger"
									data-worktree={worktree?.branch}
									data-folder={worktree ? undefined : folder}
									onContextMenu={(e) => {
										e.preventDefault();
										handleOpenChange(true);
									}}
								/>
							}
						/>
					}
				>
					{worktree ? (
						<>
							<GitBranchIcon data-icon="inline-start" />
							<span className="truncate">{worktree.branch}</span>
						</>
					) : (
						<>
							<FolderIcon data-icon="inline-start" />
							<span className="truncate">{tilde(folder!)}</span>
							{branch ? <span className="shrink-0 font-mono text-muted-foreground">{branch}</span> : null}
						</>
					)}
					<ChevronDownIcon data-icon="inline-end" />
				</TooltipTrigger>
				<TooltipContent side="bottom">{tooltip}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="start" side="bottom" className="w-80" data-slot="location-menu">
				<DropdownMenuGroup>
					<DropdownMenuLabel className="truncate">{label}</DropdownMenuLabel>
					{branch ? (
						<DropdownMenuItem data-action="copy-branch" onClick={() => onCopy(branch, `Copied ${branch}.`)}>
							<CopyIcon />
							<span className="flex min-w-0 flex-1 flex-col">
								<span>Copy branch</span>
								<span className="truncate font-mono text-xs text-muted-foreground" title={branch}>
									{branch}
								</span>
							</span>
						</DropdownMenuItem>
					) : null}
					{path ? (
						<DropdownMenuItem data-action="copy-path" onClick={() => onCopy(path, "Copied the path.")}>
							<CopyIcon />
							<span className="flex min-w-0 flex-1 flex-col">
								<span>Copy path</span>
								<span className="truncate font-mono text-xs text-muted-foreground" title={path}>
									{tilde(path)}
								</span>
							</span>
						</DropdownMenuItem>
					) : null}
					{worktree?.repo && worktree.repo !== path ? (
						<DropdownMenuItem data-action="copy-repo" onClick={() => onCopy(worktree.repo, "Copied the repository path.")}>
							<CopyIcon />
							<span className="flex min-w-0 flex-1 flex-col">
								<span>Copy repository path</span>
								<span className="truncate font-mono text-xs text-muted-foreground" title={worktree.repo}>
									{tilde(worktree.repo)}
								</span>
							</span>
						</DropdownMenuItem>
					) : null}
				</DropdownMenuGroup>
				{hasOpen ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							{onReveal && path ? (
								<DropdownMenuItem data-action="reveal" onClick={() => onReveal(path)}>
									<ExternalLinkIcon />
									<span>{revealLabel ?? "Show in Finder"}</span>
								</DropdownMenuItem>
							) : null}
							{onOpenTerminal ? (
								<DropdownMenuItem data-action="terminal" onClick={onOpenTerminal}>
									<SquareTerminalIcon />
									<span>Open terminal</span>
								</DropdownMenuItem>
							) : null}
						</DropdownMenuGroup>
					</>
				) : null}
				{worktree ? (
					<>
						<DropdownMenuSeparator />
						<WorktreeMenuItems info={info} loading={loading} onWorktreeAction={onWorktreeAction} onManageWorktree={onManageWorktree} />
					</>
				) : hasFolderActions ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							{onMakeWorktree ? (
								<DropdownMenuItem data-action="make-worktree" onClick={onMakeWorktree}>
									<GitBranchPlusIcon />
									<span>Move into a worktree</span>
								</DropdownMenuItem>
							) : null}
							{onChangeFolder ? (
								<DropdownMenuItem data-action="change-folder" onClick={onChangeFolder}>
									<FolderIcon />
									<span>Change folder…</span>
								</DropdownMenuItem>
							) : null}
						</DropdownMenuGroup>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
