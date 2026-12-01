import type { Conversation, GroupList, Route, Schedule, SourceInfo } from "./api.ts";
import { type Standing, STANDING_WEIGHT } from "./standing.ts";
import { DEFAULT_LENS, isLens, LENSES, type Lens } from "../electron/window-layout.ts";

export { DEFAULT_LENS, isLens, LENSES, type Lens };

export const LENS_LABEL: Record<Lens, string> = {
	all: "Conversations",
	projects: "Projects",
	automations: "Automations",
};

export const LENS_ABOUT: Record<Lens, string> = {
	all: "The conversations of the agents you pick, by agent, by time or in one list",
	projects: "Conversations by folder, with each repository's worktrees",
	automations: "Sources, schedules and routes, and the conversations they wake",
};

/** How each lens can cut its list into sections, the first being the default (for one agent in Conversations, see `defaultGroupBy`). */
export const GROUP_BY = {
	all: ["time", "agent", "none"],
	projects: ["folder", "agent"],
	automations: ["kind", "agent", "none"],
} as const satisfies Record<Lens, readonly string[]>;

export type GroupBy = (typeof GROUP_BY)[Lens][number];

const GROUP_BY_LABEL: Record<GroupBy, string> = { agent: "Agent", time: "Time", none: "None", folder: "Folder", kind: "Kind" };

/** What each lens can be filtered by. Several at once: the state ones (unread, working) widen each other, the others narrow. */
export const FILTERS = {
	all: ["unread", "working", "pinned"],
	projects: ["unread", "working", "pinned"],
	automations: ["errors"],
} as const satisfies Record<Lens, readonly string[]>;

export type Filter = (typeof FILTERS)[Lens][number];

export const FILTER_LABEL: Record<Filter, string> = { unread: "Unread", working: "Working", pinned: "Pinned", errors: "With errors" };

/**
 * What each lens keeps of its own: the group-by the owner chose (none chosen means the default for the scope) and the
 * filters that are on. Which agents are shown (`scope`) is shared across every lens.
 */
export interface LensView {
	group?: GroupBy;
	filters: Filter[];
}

export const freshLensViews = (): Record<Lens, LensView> => ({
	all: { filters: [] },
	projects: { filters: [] },
	automations: { filters: [] },
});

// ---- scope ----------------------------------------------------------------------------------------------

export const inScope = (scope: string[], agent: string) => scope.length === 0 || scope.includes(agent);

/** The scope with the agent added, or taken out when it was in. */
export const toggledIn = (scope: string[], agent: string) => (scope.includes(agent) ? scope.filter((id) => id !== agent) : [...scope, agent]);

/** The order in which agents get a section each: the scope's own order, else the main agent first and the others by name. */
export function agentOrder(agents: Array<{ id: string; main?: boolean }>, scope: string[]): string[] {
	if (scope.length) return scope.filter((id) => agents.some((a) => a.id === id));
	return [...agents].sort((x, y) => Number(Boolean(y.main)) - Number(Boolean(x.main)) || x.id.localeCompare(y.id)).map((a) => a.id);
}

// ---- group by -------------------------------------------------------------------------------------------

/** The group-by a lens has while the owner chose none: by agent when it shows one agent, by time otherwise. */
export function defaultGroupBy(lens: Lens, scope: string[]): GroupBy {
	if (lens === "all") return scope.length === 1 ? "agent" : "time";
	return GROUP_BY[lens][0];
}

/** Projects and Automations have no Agent sections for one agent alone: they draw as their first mode then, and keep the choice for a wider scope. */
const agentOffered = (lens: Lens, scope: string[]) => lens === "all" || scope.length !== 1;

/** The group-by a lens draws with. */
export function groupByOf(lens: Lens, scope: string[], group?: GroupBy): GroupBy {
	const chosen = group ?? defaultGroupBy(lens, scope);
	return chosen === "agent" && !agentOffered(lens, scope) ? GROUP_BY[lens][0] : chosen;
}

/** The modes the group-by menu offers, the default first. For one agent, Conversations' Agent mode shows its groups and is named so. */
export function groupByOptions(lens: Lens, scope: string[]): Array<{ value: GroupBy; label: string }> {
	const first = defaultGroupBy(lens, scope);
	const offered = GROUP_BY[lens].filter((g) => g !== "agent" || agentOffered(lens, scope));
	const ordered = [first, ...offered.filter((g) => g !== first)];
	return ordered.map((g) => ({ value: g, label: g === "agent" && lens === "all" && scope.length === 1 ? "Groups" : GROUP_BY_LABEL[g] }));
}

// ---- activity -------------------------------------------------------------------------------------------

/** The weightiest standing in a list (`STANDING_WEIGHT`); `undefined` when nothing calls for anything. */
export function mostStanding(standings: Iterable<Standing | undefined>): Standing | undefined {
	let most: Standing | undefined;
	for (const s of standings) {
		if (s && (!most || STANDING_WEIGHT[s] > STANDING_WEIGHT[most])) most = s;
	}
	return most;
}

/**
 * What a collapsible section or group shows on its header: folded, whatever its rows call for; open, only that one
 * waits, since its rows show the rest.
 */
export function sectionStanding(standing: Standing | undefined, open: boolean): Standing | undefined {
	return !open || standing === "waits" ? standing : undefined;
}

/** An agent that calls for something: it needs the owner (a question or an approval waits), works, failed its last run, or has a new answer. */
export interface Calling {
	agent: string;
	standing: Standing;
}

/** The agents that call for something, the weightiest standing first (`STANDING_WEIGHT`), each kind in the order given; `leaveOut` is not listed. */
export function activity(agents: string[], standing: (agent: string) => Standing | undefined, leaveOut?: string): Calling[] {
	const calling = agents.flatMap((agent) => {
		const s = agent === leaveOut ? undefined : standing(agent);
		return s ? [{ agent, standing: s }] : [];
	});
	// The sort is stable: each kind keeps the order given.
	return calling.sort((x, y) => STANDING_WEIGHT[y.standing] - STANDING_WEIGHT[x.standing]);
}

/** The agents with those in the activity first, then the others in the order given. */
export function activityFirst(agents: string[], standing: (agent: string) => Standing | undefined): string[] {
	const first = activity(agents, standing).map((c) => c.agent);
	return [...first, ...agents.filter((id) => !first.includes(id))];
}

// ---- conversations --------------------------------------------------------------------------------------

export const projectKey = (folder: string) => `project:${folder}`;

export const worktreeKey = (path: string) => `worktree:${path}`;

export interface Entry {
	agent: string;
	c: Conversation;
}

/** A conversation among several agents' conversations: a row's value in its list, a key in a set. */
export const conversationKey = (agent: string, session: string) => `${agent}:${session}`;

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

/**
 * Whether a conversation passes the filters. Unread and Working widen each other (a conversation that calls for
 * something other than work counts as unread); Pinned narrows. `pinned` is the row's own pin, or its project's.
 */
export function passes(filters: readonly Filter[], pinned: boolean, standing: Standing | undefined): boolean {
	if (filters.includes("pinned") && !pinned) return false;
	const unread = filters.includes("unread");
	const working = filters.includes("working");
	if (!unread && !working) return true;
	return standing === "working" ? working : standing !== undefined && unread;
}

/** A section of conversation rows across agents: Pinned and a day each by time, or the one list. */
export interface EntrySection {
	key: string;
	label?: string;
	entries: Entry[];
}

/** By time: what is pinned first, then each day, the newest first in each. Empty sections are left out. */
export function timeSections(entries: Entry[], now: number): EntrySection[] {
	const sorted = [...entries].sort(newestFirst);
	const loose = sorted.filter((e) => !e.c.pinned);
	return [
		{ key: "pinned", label: "Pinned", entries: sorted.filter((e) => e.c.pinned) },
		...DAYS.map((day) => ({ key: day, label: DAY_LABEL[day], entries: loose.filter((e) => dayOf(e.c.last, now) === day) })),
	].filter((s) => s.entries.length > 0);
}

/** One list, the newest first, without a label; nothing when there is nothing. */
export function oneList(entries: Entry[]): EntrySection[] {
	return entries.length ? [{ key: "all", entries: [...entries].sort(newestFirst) }] : [];
}

/** A conversation in an agent's list, and how many steps it stands under the one it was branched from. */
export interface Threaded {
	c: Conversation;
	depth: number;
}

/** The conversations in their order, with each branch right under the one it was made from, newest first. */
function threaded(rows: Conversation[]): Threaded[] {
	const names = new Set(rows.map((c) => c.session));
	const kids = new Map<string, Conversation[]>();
	for (const c of rows) if (c.branch && names.has(c.branch.from) && c.branch.from !== c.session) kids.set(c.branch.from, [...(kids.get(c.branch.from) ?? []), c]);
	const out: Threaded[] = [];
	const seen = new Set<string>();
	const put = (c: Conversation, depth: number) => {
		if (seen.has(c.session)) return;
		seen.add(c.session);
		out.push({ c, depth });
		for (const k of [...(kids.get(c.session) ?? [])].sort((x, y) => y.last - x.last)) put(k, depth + 1);
	};
	for (const c of rows) if (!(c.branch && names.has(c.branch.from))) put(c, 0);
	for (const c of rows) put(c, 0);
	return out;
}

/**
 * One agent's list as its section draws it: its own conversation with that one's branches (`head`), its groups,
 * then the conversations in no group (`rest`). A conversation branched from the main one stays with it, in no group.
 */
export interface AgentBody {
	head: Threaded[];
	groups: Array<{ name: string; rows: Threaded[] }>;
	rest: Threaded[];
}

/**
 * An agent's body from all its conversations (the main one among them). Groups are listed even when empty, as they
 * are kept so; with `keep` (filters on) only the conversations it keeps are, and a group left empty is not.
 */
export function agentBody(rows: Conversation[], grouping: GroupList, titleOf: (session: string) => string, keep?: (c: Conversation) => boolean): AgentBody {
	const names = grouping.groups.map((g) => g.name);
	const from = new Map(rows.map((c) => [c.session, c.branch?.from]));
	const ownThread = (session: string) => {
		const seen = new Set<string>();
		for (let at: string | undefined = session; at !== undefined && !seen.has(at); at = from.get(at)) {
			if (at === "main") return true;
			seen.add(at);
		}
		return false;
	};
	const kept = keep ? rows.filter(keep) : rows;
	const groupOf = (c: Conversation) => (!ownThread(c.session) && c.group && names.includes(c.group) ? c.group : undefined);
	const byName = grouping.order === "name";
	const sort = (cs: Conversation[]) => [...cs].sort((x, y) => Number(y.session === "main") - Number(x.session === "main") || Number(y.pinned) - Number(x.pinned) || (byName ? titleOf(x.session).localeCompare(titleOf(y.session)) : y.last - x.last));
	const members = (name: string) => kept.filter((c) => groupOf(c) === name);
	const latest = (name: string) => Math.max(-1, ...members(name).map((c) => c.last));
	const order = byName ? [...names].sort((x, y) => x.localeCompare(y)) : [...names].sort((x, y) => latest(y) - latest(x));
	const groups = order.map((name) => ({ name, rows: threaded(sort(members(name))) })).filter((g) => !keep || g.rows.length);
	const loose = threaded(sort(kept.filter((c) => !groupOf(c))));
	const next = loose.findIndex((r, i) => i > 0 && r.depth === 0);
	const own = loose[0]?.c.session !== "main" ? 0 : next < 0 ? loose.length : next;
	return { head: loose.slice(0, own), groups, rest: loose.slice(own) };
}

export const isEmptyBody = (body: AgentBody) => !body.head.length && !body.groups.length && !body.rest.length;

/** A section of the Conversations lens: rows across agents (Time, None), or one agent's body (Agent). */
export type ConversationSection = EntrySection | { key: string; agent: string; body: AgentBody };

/**
 * The Conversations lens's sections for its group-by. `entries` are those in scope that pass the filters; `order` the
 * agents in scope in section order, and `bodyOf` an agent's body with the filters applied. Empty sections are left out.
 */
export function conversationSections(group: GroupBy, input: { entries: Entry[]; now: number; order: string[]; bodyOf: (agent: string) => AgentBody }): ConversationSection[] {
	if (group === "agent") return input.order.map((agent) => ({ key: `agent:${agent}`, agent, body: input.bodyOf(agent) })).filter((s) => !isEmptyBody(s.body));
	if (group === "none") return oneList(input.entries);
	return timeSections(input.entries, input.now);
}

// ---- projects -------------------------------------------------------------------------------------------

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

/** Every conversation in a project: those in the repository itself and those in its worktrees. */
export function projectEntries(project: Project): Entry[] {
	return [...project.entries, ...project.worktrees.flatMap((w) => w.entries)];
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

/** Pinned first, the order kept otherwise. */
function pinnedFirst<T>(rows: T[], key: (row: T) => string, pins: ReadonlySet<string>): T[] {
	return [...rows].sort((x, y) => Number(pins.has(key(y))) - Number(pins.has(key(x))));
}

/**
 * The filters applied to a project's rows: a project stays while one of its rows passes, a worktree while one of its
 * own does. Pinned keeps every row of a pinned project or worktree.
 */
export function filterProjects(list: Project[], filters: readonly Filter[], standing: (e: Entry) => Standing | undefined, pins: ReadonlySet<string>): Project[] {
	if (!filters.length) return list;
	const keep = (e: Entry, held: boolean) => passes(filters, e.c.pinned || held, standing(e));
	return list.flatMap((p) => {
		const held = pins.has(projectKey(p.folder));
		const entries = p.entries.filter((e) => keep(e, held));
		const worktrees = p.worktrees.map((w) => ({ ...w, entries: w.entries.filter((e) => keep(e, held || pins.has(worktreeKey(w.path)))) })).filter((w) => w.entries.length);
		return entries.length || worktrees.length ? [{ ...p, entries, worktrees }] : [];
	});
}

/** A section of the Projects lens: every project (Folder), or one agent's (Agent). */
export interface ProjectSection {
	key: string;
	agent?: string;
	projects: Project[];
}

/**
 * The Projects lens's sections for its group-by, from the entries in scope; projects and their worktrees pinned
 * first. Empty sections are left out.
 */
export function projectSections(group: GroupBy, input: { entries: Entry[]; order: string[]; filters: readonly Filter[]; standing: (e: Entry) => Standing | undefined; pins: ReadonlySet<string> }): ProjectSection[] {
	const { filters, standing, pins } = input;
	const build = (entries: Entry[]) =>
		pinnedFirst(filterProjects(projects(entries), filters, standing, pins), (p) => projectKey(p.folder), pins).map((p) => ({ ...p, worktrees: pinnedFirst(p.worktrees, (w) => worktreeKey(w.path), pins) }));
	const sections: ProjectSection[] = group === "agent" ? input.order.map((agent) => ({ key: `agent:${agent}`, agent, projects: build(input.entries.filter((e) => e.agent === agent)) })) : [{ key: "projects", projects: build(input.entries) }];
	return sections.filter((s) => s.projects.length > 0);
}

// ---- automations ----------------------------------------------------------------------------------------

/** What stands for every agent: a source's subscriber, a schedule's or a source's scope "global". */
export const EVERY = "all agents";

/** A line of a source's subscribers ("books", "books/side", "books (a fresh conversation …)") as the agent and conversation it is. */
export const subscriber = (who: string) => {
	const agent = who.split(/[/ ]/)[0];
	return { agent, session: who.includes("/") ? who.slice(agent.length + 1) : who.includes("(") ? "new" : "main" };
};

export type Automation = { kind: "source"; source: SourceInfo } | { kind: "schedule"; schedule: Schedule } | { kind: "route"; route: Route };

type AutomationKind = Automation["kind"];

const AUTOMATION_KINDS: readonly AutomationKind[] = ["source", "schedule", "route"];

export const KIND_LABEL: Record<AutomationKind, string> = { source: "Sources", schedule: "Schedules", route: "Routes" };

export interface AutomationLists {
	sources: SourceInfo[];
	schedules: Schedule[];
	routes: Route[];
}

/**
 * Whom an automation is for: agent ids, or `EVERY`. A source is each of its subscribers' (else its scope's), a
 * schedule its scope's, a route its `of` agent's, or else the main agent's.
 */
function ownersOf(a: Automation, main: string): string[] {
	if (a.kind === "schedule") return [a.schedule.scope === "global" ? EVERY : a.schedule.scope];
	if (a.kind === "route") return [a.route.of ?? main];
	const subscribed = a.source.subscribers.map((who) => (who === EVERY ? EVERY : subscriber(who).agent));
	return subscribed.length ? [...new Set(subscribed)] : [a.source.scope === "global" ? EVERY : a.source.scope];
}

export const automationKey = (a: Automation) => (a.kind === "source" ? `source:${a.source.scope}:${a.source.name}` : a.kind === "schedule" ? `schedule:${a.schedule.scope}:${a.schedule.name}` : `route:${a.route.name}`);

/** A section of the Automations lens: a kind's, an agent's (`EVERY` for what is for all of them), or the one list. */
export interface AutomationSection {
	key: string;
	kind?: AutomationKind;
	agent?: string;
	items: Automation[];
}

/**
 * The Automations lens's sections for its group-by. What is for every agent is in every scope; With errors keeps the
 * sources that fail. By agent, what is for all agents comes first, and a source subscribed by several agents is under
 * each. Empty sections are left out.
 */
export function automationSections(group: GroupBy, lists: AutomationLists, input: { scope: string[]; order: string[]; filters: readonly Filter[]; main: string }): AutomationSection[] {
	const all: Automation[] = [...lists.sources.map((source) => ({ kind: "source" as const, source })), ...lists.schedules.map((schedule) => ({ kind: "schedule" as const, schedule })), ...lists.routes.map((route) => ({ kind: "route" as const, route }))];
	const errors = input.filters.includes("errors");
	const items = all.filter((a) => (!errors || (a.kind === "source" && Boolean(a.source.error))) && ownersOf(a, input.main).some((who) => who === EVERY || inScope(input.scope, who)));
	const sections: AutomationSection[] =
		group === "agent"
			? [EVERY, ...input.order].map((agent) => ({ key: `agent:${agent}`, agent, items: items.filter((a) => ownersOf(a, input.main).includes(agent)) }))
			: group === "none"
				? [{ key: "all", items }]
				: AUTOMATION_KINDS.map((kind) => ({ key: kind, kind, items: items.filter((a) => a.kind === kind) }));
	return sections.filter((s) => s.items.length > 0);
}

export interface Target {
	agent: string;
	session: string;
}

/** The conversations the automations wake: a source's subscribers, every agent's main one for a global schedule, a route's agent. */
export function wokeTargets(lists: AutomationLists, agents: string[]): Target[] {
	return [
		...lists.sources.flatMap((x) => x.subscribers.filter((who) => who !== EVERY).map(subscriber)),
		...lists.schedules.flatMap((x) => (x.scope === "global" ? agents.map((agent) => ({ agent, session: "main" })) : [{ agent: x.scope, session: x.session ?? "main" }])),
		...lists.routes.flatMap((r) => (r.agent ? [{ agent: r.agent, session: r.session ?? "main" }] : [])),
	];
}

/** How many conversations "Recently woke" lists. */
export const WOKE_SHOWN = 5;

export function woken(targets: Target[], entries: Entry[]): Entry[] {
	const keys = new Set(targets.map((t) => conversationKey(t.agent, t.session)));
	return entries.filter((e) => keys.has(conversationKey(e.agent, e.c.session)) && e.c.tasks > 0).sort(newestFirst);
}
