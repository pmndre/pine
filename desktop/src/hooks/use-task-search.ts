import { useEffect, useMemo } from "react";
import { useDebounceValue } from "usehooks-ts";
import { ApiError, api, type TaskSearchHit } from "../api.ts";
import { store } from "../model.ts";
import { useLoad } from "../use-load.ts";

export interface ConversationSearchHit {
	agent: string;
	session: string;
	snippet: string;
	match: string;
	who: string;
	ts: number;
	/** Higher is stronger (daemon FTS5 BM25 + exact-phrase + recency, or local live/in-memory fallback). */
	score: number;
}

/**
 * Full-text conversation search via the daemon's SQLite FTS5 + BM25 index (`GET /tasks/search`).
 * Returns `unsupported: true` when connected to an older daemon without the route so callers
 * seamlessly fall back to local in-memory search.
 */
export function useTaskSearch(term: string, delay = 120, limit = 30, agent?: string) {
	const [lookup] = useDebounceValue(term, delay);
	const { data, loading } = useLoad(async () => {
		if (lookup.length < 2) return undefined;
		try {
			const hits = await api.searchTasks(lookup, { limit, agent });
			return { q: lookup, agent, hits, unsupported: false };
		} catch (e) {
			if (e instanceof ApiError && (e.status === 404 || e.status === 405)) return { q: lookup, agent, hits: [] as TaskSearchHit[], unsupported: true };
			return { q: lookup, agent, hits: [] as TaskSearchHit[], unsupported: true };
		}
	}, [lookup, limit, agent]);
	const current = !loading && data?.q === term && data?.agent === agent ? data : undefined;
	return {
		hits: current?.hits,
		unsupported: current?.unsupported ?? false,
		loading: term.length >= 2 && !current,
	};
}

/**
 * Unified conversation content search shared across Palette, Overview, and Agents views:
 * combines daemon SQLite FTS5/BM25 results (full history) with local live open tabs and
 * in-memory `store.said` turns so newly arrived messages and older daemons work identically.
 */
export function useConversationSearch(
	term: string,
	opts?: { delay?: number; limit?: number; agent?: string },
): {
	matches: Map<string, ConversationSearchHit>;
	loading: boolean;
	unsupported: boolean;
} {
	const trimmed = term.trim();
	const delay = opts?.delay ?? 120;
	const limit = opts?.limit ?? 30;
	const agent = opts?.agent;
	const remote = useTaskSearch(trimmed.length >= 2 ? trimmed : "", delay, limit, agent);

	useEffect(() => {
		if (trimmed.length >= 2 && !store.titled) void store.refreshSaid();
	}, [trimmed]);

	const matches = useMemo(() => {
		const map = new Map<string, ConversationSearchHit>();
		if (trimmed.length < 2) return map;
		for (const m of remote.hits ?? []) {
			if (agent && m.agent !== agent) continue;
			if (!store.agent(m.agent)) continue;
			const key = `${m.agent}:${m.session}`;
			if (!map.has(key)) {
				map.set(key, {
					agent: m.agent,
					session: m.session,
					snippet: m.snippet,
					match: m.match,
					who: m.who,
					ts: m.ts,
					score: m.score ?? 1,
				});
			}
		}
		for (const m of store.searchSaid(trimmed)) {
			if (agent && m.agent !== agent) continue;
			const key = `${m.agent}:${m.session}`;
			if (!map.has(key)) {
				map.set(key, { ...m, score: 1 });
			}
		}
		return map;
	}, [trimmed, agent, remote.hits, store.said, store.agents, store.tabs]);

	return {
		matches,
		loading: remote.loading,
		unsupported: remote.unsupported,
	};
}
