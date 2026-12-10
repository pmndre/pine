/** What a conversation, a group or an agent calls for (`standing` in model.ts); `StatusMark` draws it. */
export type Standing = "waits" | "working" | "queued" | "failed" | "unread";

/** How much each calls for: the owner waited for first (`!`), then a run that failed, a new answer, work under way, queued for a slot. */
export const STANDING_WEIGHT: Record<Standing, number> = { waits: 5, failed: 4, unread: 3, working: 2, queued: 1 };

/** A few words for each, after an agent's name: "scout working". */
export const STANDING_WORD: Record<Standing, string> = { waits: "needs you", working: "working", queued: "queued", failed: "failed", unread: "new answer" };

/** Whether a background command counts as active work: any finite command (not listening on a port), or any background command while a step is in progress. A parked server listening on a port with no open step stays quiet. */
export function isWorkingBackground(job: { ports?: readonly number[] }, hasStepInProgress: boolean): boolean {
	return hasStepInProgress || !job.ports?.length;
}
