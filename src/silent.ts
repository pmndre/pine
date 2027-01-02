// An agent that has nothing to say answers exactly NO_REPLY (or SILENT): a routine check that found
// nothing, or a notice of pine's own (a command in the background ended, an MCP server is connected)
// about something it has already reported. Such an answer is sent nowhere and shown nowhere. Pure, with
// no Node in it: the app's page uses it too.

const SILENT = /^\s*(NO_REPLY|SILENT)\s*$/;
const ROUTE = /^\s*ROUTE:\s*@?([A-Za-z0-9][A-Za-z0-9._:-]{0,63})\s*$/i;
const ROUTE_PREFIX = /^ROUTE:(?:\s*@?[A-Za-z0-9._:-]{0,64})?$/i;
const SILENT_WORD_HEAD = /^(?:NO_REPLY|SILENT)(?=[\s<]|$)/;
const ROUTE_HEAD = /^ROUTE:\s*@?[A-Za-z0-9][A-Za-z0-9._:-]{0,63}(?=[\s<]|$)/i;
const WORDS = ["NO_REPLY", "SILENT", "ROUTE:"];

// Harness goal-mode stop-hook HTML comments (e.g. Antigravity ACP) that may be appended to or
// emitted alone on replies without adding any visible text.
const GOAL_MARKER_TARGETS = ["GOAL_COMPLETE", "GOAL_CANCELLED", "GOAL_CANCELED"] as const;
const GOAL_MARKER_AT = /^<!--\s*GOAL_(?:COMPLETE|CANCELL?ED)\s*-->/i;
const LEADING_GOAL_MARKERS = /^(?:\s*<!--\s*GOAL_(?:COMPLETE|CANCELL?ED)\s*-->\s*)+/i;
const TRAILING_GOAL_MARKERS = /(?:\s*<!--\s*GOAL_(?:COMPLETE|CANCELL?ED)\s*-->\s*)+$/i;

/** Length of a goal-control HTML comment at offset 0 of `text`, or 0. */
export const matchGoalMarkerAt = (text: string): number => GOAL_MARKER_AT.exec(text)?.[0].length ?? 0;

/** Whether `text` is a partial streaming prefix of a goal-control HTML comment (`<!-- GOAL_COMPLETE -->` / `<!-- GOAL_CANCELLED -->`). */
export const isPartialGoalMarker = (text: string): boolean => {
	if (!text.startsWith("<")) return false;
	if ("<!--".startsWith(text)) return true;
	if (!text.startsWith("<!--")) return false;
	const afterOpen = text.slice(4).replace(/^\s+/, "");
	if (!afterOpen) return true;
	const upper = afterOpen.toUpperCase();
	if (GOAL_MARKER_TARGETS.some((t) => t.startsWith(upper))) return true;
	const matched = GOAL_MARKER_TARGETS.find((t) => upper.startsWith(t));
	if (!matched) return false;
	const afterWord = afterOpen.slice(matched.length).replace(/^\s+/, "");
	return "-->".startsWith(afterWord);
};

/** Strip leading goal-control HTML comments (`<!-- GOAL_COMPLETE -->`, `<!-- GOAL_CANCELLED -->`) and surrounding whitespace. */
export const stripLeadingGoalMarkers = (text: string): string => {
	if (!text || !text.includes("<!--")) return text;
	return text.replace(LEADING_GOAL_MARKERS, "");
};

/** Strip leading and trailing goal-control HTML comments (`<!-- GOAL_COMPLETE -->`, `<!-- GOAL_CANCELLED -->`) and surrounding whitespace. */
export const stripGoalMarkers = (text: string): string => {
	if (!text || !text.includes("<!--")) return text;
	return text.replace(LEADING_GOAL_MARKERS, "").replace(TRAILING_GOAL_MARKERS, "");
};

/** Whether an answer is the word for "nothing to say" (or only bare harness goal-control markers with no visible text). */
export const silent = (text: string | undefined): boolean => {
	if (!text) return false;
	const stripped = stripGoalMarkers(text);
	if (stripped !== text && !stripped.trim()) return true;
	return SILENT.test(stripped);
};

/** Parse a shared-room handoff directive (`ROUTE:@<handle>`), returning the target handle or undefined. */
export const parseRouteDirective = (text: string | undefined): string | undefined => {
	if (!text) return undefined;
	const m = ROUTE.exec(stripGoalMarkers(text));
	return m ? m[1] : undefined;
};

/** Whether text that is still being written could yet turn out to be NO_REPLY, SILENT, ROUTE:@<handle>, or bare goal-control markers: it is held back until it cannot. */
export const maybeSilent = (text: string): boolean => {
	const rest = stripLeadingGoalMarkers(text).trimStart();
	if (!rest) return true;
	if (isPartialGoalMarker(rest)) return true;
	const head = SILENT_WORD_HEAD.exec(rest) ?? ROUTE_HEAD.exec(rest);
	if (head) {
		const tail = stripLeadingGoalMarkers(rest.slice(head[0].length)).trim();
		return !tail || isPartialGoalMarker(tail);
	}
	const t = rest.trimEnd();
	if (t.includes("\n")) return false;
	const upper = t.toUpperCase();
	return WORDS.some((w) => w.startsWith(upper)) || ROUTE_PREFIX.test(t);
};
