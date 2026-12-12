import type { Approval, KeptQuestion } from "./api.ts";

export type AttentionGroupBy = "agent" | "folder" | "group";
export type AttentionFilter = "all" | "perm" | "token" | "question";
export type AttentionKind = "perm" | "token" | "choice" | "question";

export interface AttentionProvenance {
	agent: string;
	/** Agent id used for avatar/color lookup (for event-source approvals, falls back to `of`). */
	avatarAgent: string;
	group?: string;
	folder?: string;
	folderLabel?: string;
	branch?: string;
	session?: string;
	sessionTitle?: string;
}

export interface AttentionItem extends AttentionProvenance {
	/** Stable identifier (`a:<approvalId>` or `q:<agent>:<session>:<task>`). */
	key: string;
	kind: AttentionKind;
	/** Plain yes/no permission eligible for bulk allow/deny. */
	bulkable: boolean;
	/** Flagged (`critical` or `tainted`): held out of default bulk selection so it cannot be rubber-stamped. */
	guarded: boolean;
	/** Arrival / creation timestamp (ms) for deterministic ordering. */
	created: number;
	/** Present for `perm`, `token`, and `choice`. */
	req?: Approval;
	/** Present for `question` (all open questions from one turn, in call order). */
	turn?: { agent: string; session: string; task: number; questions: KeptQuestion[] };
}

export interface AttentionGroup {
	key: string;
	label: string;
	by: AttentionGroupBy;
	/** Agent id when `by === "agent"`. */
	agent?: string;
	/** Full folder path when `by === "folder"`. */
	folder?: string;
	items: AttentionItem[];
	/** Approval ids of plain, unguarded yes/no permissions in this group (safe for group Allow/Deny). */
	safeIds: string[];
	/** Approval ids of ALL plain yes/no permissions in this group (including critical/tainted). */
	allPermIds: string[];
	/** Number of critical/tainted permissions held out of `safeIds`. */
	guardedCount: number;
}

/** Whether an approval is a plain yes/no permission (no secret inputs and no sign-in choices). */
export function isYesNoApproval(req: Approval): boolean {
	return !req.inputs?.length && !req.choices?.length;
}

/** Whether an approval is a plain yes/no permission with no critical or outside-content flag. */
export function isBulkSafeApproval(req: Approval): boolean {
	return isYesNoApproval(req) && !req.critical && !req.tainted;
}

/** Classifies an approval request into its attention card kind. */
export function approvalKind(req: Approval): "perm" | "token" | "choice" {
	if (req.choices?.length) return "choice";
	if (req.inputs?.length) return "token";
	return "perm";
}

/** Short display label for a folder path (basename, keeping `~` or root readable). */
export function folderLabelOf(dir?: string): string | undefined {
	if (!dir) return undefined;
	const clean = dir.replace(/[\\/]+$/, "");
	if (!clean) return dir;
	const parts = clean.split(/[\\/]/);
	return parts[parts.length - 1] || clean;
}

/** Filter predicate matching AttentionFilter pills (`choice` groups under `question`). */
export function matchesAttentionFilter(item: AttentionItem, filter: AttentionFilter): boolean {
	if (filter === "all") return true;
	if (filter === "perm") return item.kind === "perm";
	if (filter === "token") return item.kind === "token";
	return item.kind === "question" || item.kind === "choice";
}

/**
 * Slices waiting attention items by Agent, Folder, or Conversation Group, preserving first-seen
 * group order and computing safe bulk-action ids for each group.
 */
export function groupAttentionItems(items: AttentionItem[], by: AttentionGroupBy): AttentionGroup[] {
	const groups = new Map<string, AttentionGroup>();
	for (const item of items) {
		const key = by === "agent" ? item.agent : by === "folder" ? (item.folder || "__no_folder__") : (item.group || "__ungrouped__");
		let g = groups.get(key);
		if (!g) {
			const label = by === "agent" ? item.agent : by === "folder" ? (item.folderLabel || "No folder") : (item.group || "Ungrouped");
			g = {
				key,
				label,
				by,
				agent: by === "agent" ? item.avatarAgent : undefined,
				folder: by === "folder" ? item.folder : undefined,
				items: [],
				safeIds: [],
				allPermIds: [],
				guardedCount: 0,
			};
			groups.set(key, g);
		}
		g.items.push(item);
		if (item.kind === "perm" && item.req) {
			g.allPermIds.push(item.req.id);
			if (item.guarded) g.guardedCount++;
			else g.safeIds.push(item.req.id);
		}
	}
	return [...groups.values()];
}
