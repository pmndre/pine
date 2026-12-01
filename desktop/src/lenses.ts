import type { Conversation } from "./api.ts";
import { DEFAULT_LENS, isLens, LENSES, type Lens } from "../electron/window-layout.ts";

export { DEFAULT_LENS, isLens, LENSES, type Lens };

export const LENS_LABEL: Record<Lens, string> = {
	agents: "Agents",
	all: "All",
	projects: "Projects",
	automations: "Automations",
};

export const LENS_ABOUT: Record<Lens, string> = {
	agents: "One agent, picked in the switcher, with its conversations and groups",
	all: "Every conversation of every agent, by time",
	projects: "Conversations by folder, with each repository's worktrees",
	automations: "Sources, schedules and routes, and the conversations they wake",
};

export type AutomationKind = "all" | "sources" | "schedules" | "routes";

export const projectKey = (folder: string) => `project:${folder}`;

export const worktreeKey = (path: string) => `worktree:${path}`;

export interface Entry {
	agent: string;
	c: Conversation;
}

export const entryKey = (e: Entry) => `${e.agent}:${e.c.session}`;

const DAY_MS = 86_400_000;

const newestFirst = (x: Entry, y: Entry) => y.c.last - x.c.last;

const newest = (entries: Entry[]) => Math.max(0, ...entries.map((e) => e.c.last));

export type Day = "today" | "yesterday" | "week" | "earlier";

export const DAYS: readonly Day[] = ["today", "yesterday", "week", "earlier"];

export const DAY_LABEL: Record<Day, string> = {
	today: "Today",
	yesterday: "Yesterday",
	week: "This week",
	earlier: "Earlier",
};

export function dayOf(ts: number, now: number): Day {
	const midnight = new Date(now);
	midnight.setHours(0, 0, 0, 0);
	const start = midnight.getTime();
	if (ts >= start) return "today";
	if (ts >= start - DAY_MS) return "yesterday";
	if (ts >= start - 6 * DAY_MS) return "week";
	return "earlier";
}

export interface Timeline {
	pinned: Entry[];
	days: Array<{ day: Day; entries: Entry[] }>;
}

export function timeline(entries: Entry[], now: number): Timeline {
	const sorted = [...entries].sort(newestFirst);
	const loose = sorted.filter((e) => !e.c.pinned);
	return {
		pinned: sorted.filter((e) => e.c.pinned),
		days: DAYS.map((day) => ({ day, entries: loose.filter((e) => dayOf(e.c.last, now) === day) })).filter((d) => d.entries.length > 0),
	};
}

export interface WorktreeGroup {
	path: string;
	branch: string;
	base: string;
	repo: string;
	entries: Entry[];
	last: number;
}

export function worktreeGroups(entries: Entry[]): WorktreeGroup[] {
	const byPath = new Map<string, WorktreeGroup>();
	for (const e of entries) {
		const w = e.c.worktree;
		if (!w) continue;
		const group = byPath.get(w.path) ?? { path: w.path, branch: w.branch, base: w.base, repo: w.repo, entries: [], last: 0 };
		group.entries.push(e);
		byPath.set(w.path, group);
	}
	return [...byPath.values()]
		.map((g) => ({ ...g, entries: [...g.entries].sort(newestFirst), last: newest(g.entries) }))
		.sort((x, y) => y.last - x.last);
}

export interface Project {
	folder: string;
	entries: Entry[];
	worktrees: WorktreeGroup[];
	count: number;
	last: number;
}

export function projects(entries: Entry[]): Project[] {
	const folderOf = (e: Entry) => e.c.worktree?.repo ?? e.c.folder;
	const folders = [...new Set(entries.flatMap((e) => folderOf(e) ?? []))];
	return folders
		.map((folder) => {
			const members = entries.filter((e) => folderOf(e) === folder);
			return {
				folder,
				entries: members.filter((e) => !e.c.worktree).sort(newestFirst),
				worktrees: worktreeGroups(members),
				count: members.length,
				last: newest(members),
			};
		})
		.sort((x, y) => y.last - x.last);
}

export interface Target {
	agent: string;
	session: string;
}

export function woken(targets: Target[], entries: Entry[]): Entry[] {
	const keys = new Set(targets.map((t) => `${t.agent}:${t.session}`));
	return entries.filter((e) => keys.has(entryKey(e)) && e.c.tasks > 0).sort(newestFirst);
}
