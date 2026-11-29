/** What a conversation, a group or an agent calls for (`standing` in model.ts); `StatusMark` draws it. */
export type Standing = "waits" | "working" | "failed" | "unread";

/** How much each calls for: the owner waited for first, then work under way, a run that failed, something new. */
export const STANDING_WEIGHT: Record<Standing, number> = { waits: 4, working: 3, failed: 2, unread: 1 };

/** A few words for each, after an agent's name: "scout working". */
export const STANDING_WORD: Record<Standing, string> = { waits: "needs you", working: "working", failed: "failed", unread: "new answer" };
