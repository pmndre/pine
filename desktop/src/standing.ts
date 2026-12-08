/** What a conversation, a group or an agent calls for (`standing` in model.ts); `StatusMark` draws it. */
export type Standing = "waits" | "working" | "queued" | "failed" | "unread";

/** How much each calls for: the owner waited for first, then work under way, queued for a slot, a run that failed, something new. */
export const STANDING_WEIGHT: Record<Standing, number> = { waits: 5, working: 4, queued: 3, failed: 2, unread: 1 };

/** A few words for each, after an agent's name: "scout working". */
export const STANDING_WORD: Record<Standing, string> = { waits: "needs you", working: "working", queued: "queued", failed: "failed", unread: "new answer" };
