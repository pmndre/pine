// The engines of web search, for the bundled web server (mcp/web.ts) and the daemon alike. Nothing is
// imported here: the server loads this file at every start of a conversation.

/** Brave and Keenable are APIs with an index of their own; DuckDuckGo is its results page for browsers without scripts. */
export const ENGINES = ["brave", "keenable", "duckduckgo"] as const;
export type Engine = (typeof ENGINES)[number];
export const ENGINE_NAMES: Record<Engine, string> = { brave: "Brave", keenable: "Keenable", duckduckgo: "DuckDuckGo" };

/** What the web server is told about search (its options). */
export type SearchOptions = { engine?: string; braveApiKey?: string; keenable?: boolean; keenableApiKey?: string };

/**
 * The engines a server with these options can search with, the one it uses when a call names none first.
 * DuckDuckGo and Keenable's public tier take no key and are always there; Brave only with a key.
 */
export function enginesOf(o: SearchOptions): Engine[] {
	const here: Engine[] = [...(o.braveApiKey ? (["brave"] as const) : []), "keenable", "duckduckgo"];
	const chosen = ENGINES.find((e) => e === o.engine);
	// The owner's choice first. Without one: a key the owner gave, then Keenable where the owner turned it
	// on, then DuckDuckGo, which is what search was before there was a choice.
	const first: Engine = chosen && here.includes(chosen) ? chosen : o.braveApiKey ? "brave" : o.keenableApiKey || o.keenable ? "keenable" : "duckduckgo";
	return [first, ...here.filter((e) => e !== first)];
}
