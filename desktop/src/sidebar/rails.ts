import type { SidebarLayout, SidebarRows } from "../bridge.ts";

const RAIL_STRAIGHT = "border-l border-sidebar-border pl-1";
const RAIL_CURVED = "relative pl-[5px] before:pointer-events-none before:absolute before:top-0 before:bottom-4 before:left-0 before:w-[9px] before:rounded-bl-[6px] before:border-b before:border-l before:border-sidebar-border before:content-['']";
/** Curved rail ending at the vertical center of Line 1 (16px from top, 36px from bottom) of an `h-13` two-line row. */
const RAIL_CURVED_TWO = "relative pl-[5px] before:pointer-events-none before:absolute before:top-0 before:bottom-9 before:left-0 before:w-[9px] before:rounded-bl-[6px] before:border-b before:border-l before:border-sidebar-border before:content-['']";
/** Curved rail ending at the vertical center of a compact (`size="sm"`, `h-7`) row such as a running sub-task. */
const RAIL_CURVED_SM = "relative pl-[5px] before:pointer-events-none before:absolute before:top-0 before:bottom-3.5 before:left-0 before:w-[9px] before:rounded-bl-[6px] before:border-b before:border-l before:border-sidebar-border before:content-['']";

/** Subtle left vertical rail centered beneath a 16px leading icon (p-2 + 8px - 0.5px border), keeping the right edge flush. */
export const TREE_RAIL = `ml-[15.5px] ${RAIL_STRAIGHT}`;
export const TREE_RAIL_CURVED = `ml-[15.5px] ${RAIL_CURVED}`;
export const TREE_RAIL_CURVED_TWO = `ml-[15.5px] ${RAIL_CURVED_TWO}`;

/** Subtle left vertical rail centered beneath a 24px `AgentAvatar size="sm"` (p-2 + 12px - 0.5px border), keeping the right edge flush. */
export const AGENT_RAIL = `ml-[19.5px] ${RAIL_STRAIGHT}`;
export const AGENT_RAIL_CURVED = `ml-[19.5px] ${RAIL_CURVED}`;
export const AGENT_RAIL_CURVED_TWO = `ml-[19.5px] ${RAIL_CURVED_TWO}`;
export const AGENT_RAIL_CURVED_SM = `ml-[19.5px] ${RAIL_CURVED_SM}`;

/** Rail classes for a 16px-icon parent (`ProjectLine`, `ConversationGroup`); `always` keeps level-2 nesting visible in `flush` mode, and `rows` aligns the curve to Line 1 (`before:bottom-9`) for `"two"` rows. */
export const treeRail = (layout: SidebarLayout, always = false, rows: SidebarRows = "compact"): string | undefined => {
	const curved = rows === "two" ? TREE_RAIL_CURVED_TWO : TREE_RAIL_CURVED;
	return layout === "curved" ? curved : layout === "tree" ? TREE_RAIL : always ? curved : undefined;
};

/** Rail classes for a 24px-avatar parent (`AgentSection`); `always` keeps level-2 nesting visible in `flush` mode, `sm` centers the curve on `h-7` rows, and `rows` aligns the curve to Line 1 (`before:bottom-9`) for non-`sm` `"two"` rows. */
export const agentRail = (layout: SidebarLayout, always = false, sm = false, rows: SidebarRows = "compact"): string | undefined => {
	const curved = sm ? AGENT_RAIL_CURVED_SM : rows === "two" ? AGENT_RAIL_CURVED_TWO : AGENT_RAIL_CURVED;
	return layout === "curved" ? curved : layout === "tree" ? AGENT_RAIL : always ? curved : undefined;
};

/**
 * Nested rail offsets for rows inside the same Listbox (conversation branches and running sub-tasks), capped at four
 * levels. Each step adds 20.5px (border 1px + pl-1 4px + p-2 8px + icon/2 8px - 0.5px) so its 1px rail stays centered
 * directly beneath its parent row's 16px icon.
 */
const NEST_OFFSET = ["", "ml-[15.5px]", "ml-9", "ml-[56.5px]", "ml-[77px]"] as const;

/** Same nested rail offsets shifted +4px when `depth = 0` sits in a 24px wide slot (flush under a 24px `AgentAvatar size="sm"`). */
const NEST_OFFSET_WIDE = ["", "ml-[19.5px]", "ml-10", "ml-[60.5px]", "ml-[81px]"] as const;

/**
 * Nesting classes for a row at `depth` inside a sidebar Listbox (`0` is flush-left). In curved and flush layouts, the
 * last sibling at `depth` closes the rail with a curved tail (`last`); intermediate siblings and `tree` mode keep a
 * straight vertical rail. `sm` centers the curve on compact `h-7` rows (`SubtaskRow`), `wide` shifts offsets +4px when
 * `depth = 0` aligns with a 24px `AgentAvatar size="sm"` in flush mode, and `rows` aligns the curve to Line 1
 * (`before:bottom-9`) for non-`sm` `"two"` rows.
 */
export function nest(depth: number, layout: SidebarLayout = "curved", last = false, sm = false, wide = false, rows: SidebarRows = "compact"): string {
	const offsets = wide ? NEST_OFFSET_WIDE : NEST_OFFSET;
	const offset = offsets[Math.min(Math.max(depth, 0), offsets.length - 1)];
	if (!offset) return "";
	const curved = sm ? RAIL_CURVED_SM : rows === "two" ? RAIL_CURVED_TWO : RAIL_CURVED;
	const rail = last && layout !== "tree" ? curved : RAIL_STRAIGHT;
	return `${offset} ${rail}`;
}

/** Whether a threaded row at `index` is the last sibling at its depth under its parent (no later row at the same depth before ascending). */
export function isLastAtDepth(rows: ReadonlyArray<{ depth: number }>, index: number): boolean {
	const d = rows[index]?.depth ?? 0;
	if (d <= 0) return false;
	for (let j = index + 1; j < rows.length; j++) {
		if (rows[j].depth < d) return true;
		if (rows[j].depth === d) return false;
	}
	return true;
}
