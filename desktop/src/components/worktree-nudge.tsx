import { useEffect, useState } from "react";
import { FolderGit2Icon, GitBranchIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import type { WorktreeNudgeCandidate } from "../api.ts";
import { prTone } from "../sidebar/git.tsx";

export interface WorktreeNudgeBarProps {
	candidates: ReadonlyArray<WorktreeNudgeCandidate>;
	/** Set while a worktree attachment is queued until the active turn finishes. */
	pendingPath?: string;
	onAttach: (path: string) => void;
	onDismiss: (paths: string[]) => void;
	/** Opens the Folder menu below the composer when editing a main repository without a worktree. */
	onOpenFolderMenu?: () => void;
}

function candidateLabel(c: WorktreeNudgeCandidate): string {
	const name = c.branch || c.label;
	return c.pr ? `${name} (#${c.pr.number})` : name;
}

/**
 * Quiet, 1-line non-blocking strip shown above the composer when an unattached
 * Agent workspace conversation edits a git repo or an orphan linked worktree.
 *
 * - Linked worktree candidate(s): offers 1-click Attach (with inline Select if 2+).
 * - Plain repo candidate(s) only: info-only reminder pointing to the Agent workspace
 *   folder menu below (zero buttons, never creates a worktree on dirty state).
 */
export function WorktreeNudgeBar({ candidates, pendingPath, onAttach, onDismiss, onOpenFolderMenu }: WorktreeNudgeBarProps) {
	const worktrees = candidates.filter((c) => c.kind === "worktree");
	const repos = candidates.filter((c) => c.kind === "repo");
	const firstWorktreePath = worktrees[0]?.path ?? "";
	const [selected, setSelected] = useState(firstWorktreePath);

	useEffect(() => {
		if (!worktrees.some((w) => w.path === selected)) {
			setSelected(firstWorktreePath);
		}
	}, [firstWorktreePath, selected, worktrees]);

	if (!worktrees.length && !repos.length) return null;

	const allPaths = candidates.map((c) => c.path);

	if (worktrees.length === 1) {
		const wt = worktrees[0];
		const isPending = pendingPath === wt.path;
		return (
			<Item variant="outline" size="xs" data-worktree-nudge="worktree" className="flex-nowrap bg-card">
				<ItemMedia variant="icon">
					<GitBranchIcon />
				</ItemMedia>
				<ItemContent className="min-w-0">
					<ItemTitle className="w-full min-w-0 font-normal text-muted-foreground">
						<span className="truncate">
							Edited worktree <code className="font-mono text-foreground" title={wt.path}>{wt.branch || wt.label}</code>
							{wt.pr ? (
								<>
									{" "}
									<span className={cn("font-mono tabular-nums", prTone(wt.pr.state))}>#{wt.pr.number}</span>
								</>
							) : null}{" "}
							while in Agent workspace — link for git &amp; PR tracking?
						</span>
					</ItemTitle>
				</ItemContent>
				<ItemActions className="shrink-0">
					<Button variant="outline" size="xs" disabled={Boolean(pendingPath)} onClick={() => onAttach(wt.path)}>
						{isPending ? (
							<>
								<Spinner data-icon="inline-start" />
								Attaching…
							</>
						) : (
							"Attach"
						)}
					</Button>
					<Button variant="ghost" size="icon-xs" aria-label="Dismiss worktree suggestion" onClick={() => onDismiss(allPaths)}>
						<XIcon />
					</Button>
				</ItemActions>
			</Item>
		);
	}

	if (worktrees.length > 1) {
		const activePath = worktrees.some((w) => w.path === selected) ? selected : firstWorktreePath;
		const items = worktrees.map((w) => ({ value: w.path, label: candidateLabel(w) }));
		const isPending = Boolean(pendingPath);
		return (
			<Item variant="outline" size="xs" data-worktree-nudge="multi" className="flex-nowrap bg-card">
				<ItemMedia variant="icon">
					<GitBranchIcon />
				</ItemMedia>
				<ItemContent className="min-w-0">
					<ItemTitle className="w-full min-w-0 font-normal text-muted-foreground">
						<span className="truncate">Edited worktrees while in Agent workspace — link:</span>
					</ItemTitle>
				</ItemContent>
				<ItemActions className="shrink-0">
					<Select items={items} value={activePath} onValueChange={(v) => v && setSelected(v)}>
						<SelectTrigger size="sm" aria-label="Choose worktree" className="max-w-52">
							<SelectValue />
						</SelectTrigger>
						<SelectContent alignItemWithTrigger={false} align="end" className="w-auto min-w-(--anchor-width) max-w-(--available-width)">
							<SelectGroup>
								{items.map((item) => (
									<SelectItem key={item.value} value={item.value}>
										<span className="font-mono">{item.label}</span>
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
					<Button variant="outline" size="sm" disabled={isPending || !activePath} onClick={() => onAttach(activePath)}>
						{isPending ? (
							<>
								<Spinner data-icon="inline-start" />
								Attaching…
							</>
						) : (
							"Attach"
						)}
					</Button>
					<Button variant="ghost" size="icon-sm" aria-label="Dismiss worktree suggestion" onClick={() => onDismiss(allPaths)}>
						<XIcon />
					</Button>
				</ItemActions>
			</Item>
		);
	}

	const repo = repos[0];
	return (
		<Item variant="outline" size="xs" data-worktree-nudge="repo" className="flex-nowrap bg-card">
			<ItemMedia variant="icon">
				<FolderGit2Icon />
			</ItemMedia>
			<ItemContent className="min-w-0">
				<ItemTitle className="w-full min-w-0 font-normal text-muted-foreground">
					<span className="truncate">
						Edited <code className="font-mono text-foreground" title={repo.path}>{repo.label}</code> while in Agent workspace — link a folder for git &amp; PR tracking.
					</span>
				</ItemTitle>
			</ItemContent>
			<ItemActions className="shrink-0">
				{onOpenFolderMenu ? (
					<Button variant="link" size="xs" onClick={onOpenFolderMenu}>
						Choose folder
					</Button>
				) : null}
				<Button variant="ghost" size="icon-xs" aria-label="Dismiss repository suggestion" onClick={() => onDismiss(allPaths)}>
					<XIcon />
				</Button>
			</ItemActions>
		</Item>
	);
}
