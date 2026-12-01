import assert from "node:assert/strict";
import { test } from "node:test";
import type { Conversation, Route, Schedule, SourceInfo } from "../src/api.ts";
import {
	activity,
	activityFirst,
	agentBody,
	agentOrder,
	automationKey,
	automationSections,
	conversationSections,
	dayOf,
	defaultGroupBy,
	type Entry,
	filterProjects,
	groupByOf,
	groupByOptions,
	isEmptyBody,
	isLens,
	mostStanding,
	oneList,
	projectEntries,
	projectKey,
	projects,
	projectSections,
	sectionStanding,
	timeSections,
	toggledIn,
	wokeTargets,
	woken,
	worktreeGroups,
	worktreeKey,
} from "../src/lenses.ts";
import type { Standing } from "../src/standing.ts";

const HOUR = 3_600_000;
const NOW = new Date(2026, 10, 30, 15, 0, 0).getTime();

const conv = (session: string, hoursAgo: number, more: Partial<Conversation> = {}): Conversation => ({ session, tasks: 2, last: NOW - hoursAgo * HOUR, pinned: false, open: false, ...more });
const said = (agent: string, session: string, hoursAgo: number, more: Partial<Conversation> = {}): Entry => ({ agent, c: conv(session, hoursAgo, more) });
const tree = (name: string, repo: string) => ({ branch: `pine/${name}`, base: "main", path: `${repo}/.pine/worktrees/${name}`, repo });
const keys = (entries: Entry[]) => entries.map((e) => `${e.agent}:${e.c.session}`);
const sessions = (rows: Array<{ c: Conversation }>) => rows.map((r) => r.c.session);
const AGENTS = [{ id: "scout" }, { id: "main", main: true }, { id: "books" }];

test("a lens is one of the three names and nothing else, and the Agents lens is no longer one", () => {
	assert.equal(isLens("all"), true);
	assert.equal(isLens("projects"), true);
	assert.equal(isLens("automations"), true);
	assert.equal(isLens("agents"), false);
	assert.equal(isLens("Projects"), false);
	assert.equal(isLens(null), false);
});

test("by time, what is pinned comes first, then each day's conversations of every agent, the newest first; with None, one list", () => {
	assert.equal(dayOf(NOW - HOUR, NOW), "today");
	assert.equal(dayOf(NOW - 20 * HOUR, NOW), "yesterday");
	assert.equal(dayOf(NOW - 4 * 24 * HOUR, NOW), "week");
	assert.equal(dayOf(NOW - 30 * 24 * HOUR, NOW), "earlier");
	const entries = [said("main", "old", 300), said("scout", "kept", 50, { pinned: true }), said("main", "first", 1), said("scout", "second", 2), said("books", "evening", 20)];
	assert.deepEqual(timeSections(entries, NOW).map((s) => [s.key, keys(s.entries)]), [["pinned", ["scout:kept"]], ["today", ["main:first", "scout:second"]], ["yesterday", ["books:evening"]], ["earlier", ["main:old"]]]);
	assert.deepEqual(oneList(entries).map((s) => keys(s.entries)), [["main:first", "scout:second", "books:evening", "scout:kept", "main:old"]]);
	assert.deepEqual(oneList([]), []);
});

test("a scope is a list of agents: empty is all of them, an agent is added and taken out, and sections follow its order, else main first and then by name", () => {
	assert.deepEqual(toggledIn([], "scout"), ["scout"]);
	assert.deepEqual(toggledIn(["scout", "books"], "scout"), ["books"]);
	assert.deepEqual(toggledIn(["books"], "main"), ["books", "main"]);
	assert.deepEqual(agentOrder(AGENTS, []), ["main", "books", "scout"]);
	assert.deepEqual(agentOrder(AGENTS, ["scout", "main"]), ["scout", "main"]);
	assert.deepEqual(agentOrder(AGENTS, ["gone", "books"]), ["books"], "an agent that is no more has no section");
});

test("Conversations group by agent for one agent and by time otherwise, until the owner chooses, and the choice sticks whatever the scope", () => {
	assert.equal(defaultGroupBy("all", []), "time");
	assert.equal(defaultGroupBy("all", ["scout"]), "agent");
	assert.equal(defaultGroupBy("all", ["scout", "main"]), "time");
	assert.equal(groupByOf("all", ["scout"]), "agent");
	assert.equal(groupByOf("all", ["scout"], "none"), "none");
	assert.equal(groupByOf("all", [], "agent"), "agent");
	// The default mode is always the first offered; for one agent, the Agent mode shows its groups and is called so.
	assert.deepEqual(groupByOptions("all", ["scout"]), [{ value: "agent", label: "Groups" }, { value: "time", label: "Time" }, { value: "none", label: "None" }]);
	assert.deepEqual(groupByOptions("all", []).map((o) => o.label), ["Time", "Agent", "None"]);
	assert.deepEqual(groupByOptions("all", ["scout", "main"]).map((o) => o.label), ["Time", "Agent", "None"]);
});

test("Projects and Automations offer no Agent mode for one agent, draw as Folder and Kind then, and keep the choice for a wider scope", () => {
	assert.equal(defaultGroupBy("projects", ["scout"]), "folder");
	assert.equal(defaultGroupBy("automations", []), "kind");
	assert.equal(groupByOf("projects", ["scout"], "agent"), "folder");
	assert.equal(groupByOf("projects", ["scout", "main"], "agent"), "agent");
	assert.equal(groupByOf("automations", ["scout"], "agent"), "kind");
	assert.equal(groupByOf("automations", ["scout"], "none"), "none");
	assert.deepEqual(groupByOptions("projects", ["scout"]).map((o) => o.value), ["folder"]);
	assert.deepEqual(groupByOptions("projects", []).map((o) => o.value), ["folder", "agent"]);
	assert.deepEqual(groupByOptions("automations", ["scout"]).map((o) => o.value), ["kind", "none"]);
});

test("the activity lists the agents that call for something, the weightiest first (needs you, working, failed, new answer), and leaves out the one agent in scope", () => {
	const standing: Record<string, Standing> = { main: "working", scout: "unread", books: "waits", ops: "waits", web: "failed" };
	const of = (id: string) => standing[id];
	const ids = ["main", "scout", "books", "web", "ops", "idle"];
	assert.deepEqual(activity(ids, of), [{ agent: "books", standing: "waits" }, { agent: "ops", standing: "waits" }, { agent: "main", standing: "working" }, { agent: "web", standing: "failed" }, { agent: "scout", standing: "unread" }]);
	assert.deepEqual(activity(ids, of, "books").map((c) => c.agent), ["ops", "main", "web", "scout"]);
	// What a "+" menu offers: the agents in scope, those in the activity first.
	assert.deepEqual(activityFirst(["scout", "main", "idle", "books"], of), ["books", "main", "scout", "idle"]);
});

test("a section or a group shows what its rows call for when folded, and when open only that one waits", () => {
	assert.equal(mostStanding([undefined, "unread", "failed", "working"]), "working");
	assert.equal(mostStanding([undefined, "failed", "waits", "working"]), "waits");
	assert.equal(mostStanding([undefined, undefined]), undefined);

	assert.equal(sectionStanding("unread", false), "unread", "folded: shows unread");
	assert.equal(sectionStanding("working", false), "working", "folded: shows working");
	assert.equal(sectionStanding("failed", false), "failed", "folded: shows failed");
	assert.equal(sectionStanding("waits", false), "waits", "folded: shows waits");
	assert.equal(sectionStanding("unread", true), undefined, "open: rows show unread");
	assert.equal(sectionStanding("working", true), undefined, "open: rows show working");
	assert.equal(sectionStanding("failed", true), undefined, "open: rows show failed");
	assert.equal(sectionStanding("waits", true), "waits", "open: waits still shows on the header");
	assert.equal(sectionStanding(undefined, false), undefined);

	const list = projects([said("main", "root", 2, { folder: "/repo/pine" }), said("scout", "wt", 1, { worktree: tree("fix", "/repo/pine") })]);
	assert.deepEqual(keys(projectEntries(list[0])), ["main:root", "scout:wt"], "a project's entries include its worktrees'");
});

test("an agent's body is its own conversation with its branches, its groups, then the rest; filtered, a group left empty is not drawn", () => {
	const rows = [conv("main", 9), conv("side", 1, { branch: { from: "main" } }), conv("vat", 3, { group: "Taxes" }), conv("receipts", 5, { group: "Taxes" }), conv("later", 2, { group: "Empty" }), conv("loose", 4)];
	const grouping = { order: "recent" as const, groups: [{ name: "Taxes", conversations: 2 }, { name: "Spare", conversations: 0 }, { name: "Empty", conversations: 1 }] };
	const body = agentBody(rows, grouping, (s) => s);
	assert.deepEqual(body.head.map((r) => [r.c.session, r.depth]), [["main", 0], ["side", 1]]);
	assert.deepEqual(body.groups.map((g) => [g.name, sessions(g.rows)]), [["Empty", ["later"]], ["Taxes", ["vat", "receipts"]], ["Spare", []]]);
	assert.deepEqual(sessions(body.rest), ["loose"]);
	const pinnedOnly = agentBody(rows.map((c) => (c.session === "vat" ? { ...c, pinned: true } : c)), grouping, (s) => s, (c) => c.pinned);
	assert.deepEqual(pinnedOnly.groups.map((g) => g.name), ["Taxes"]);
	assert.deepEqual([pinnedOnly.head, pinnedOnly.rest], [[], []]);
	assert.equal(isEmptyBody(agentBody(rows, grouping, (s) => s, () => false)), true);
	// Sorted by name: groups and conversations by their names.
	assert.deepEqual(agentBody(rows, { ...grouping, order: "name" }, (s) => s).groups.map((g) => g.name), ["Empty", "Spare", "Taxes"]);
});

test("by agent, Conversations has a section per agent in order, and none for an agent the filters leave empty", () => {
	const bodies: Record<string, ReturnType<typeof agentBody>> = {
		main: agentBody([conv("main", 1)], { order: "recent", groups: [] }, (s) => s),
		scout: agentBody([], { order: "recent", groups: [] }, (s) => s),
	};
	const sections = conversationSections("agent", { entries: [], now: NOW, order: ["scout", "main"], bodyOf: (a) => bodies[a] });
	assert.deepEqual(sections.map((s) => s.key), ["agent:main"]);
	assert.deepEqual(conversationSections("none", { entries: [said("main", "a", 1)], now: NOW, order: [], bodyOf: (a) => bodies[a] }).map((s) => s.key), ["all"]);
});

test("Projects groups by folder across agents, a worktree under its repository, and leaves out what has no folder", () => {
	const list = projects([
		said("main", "main", 1),
		said("main", "notes", 9, { folder: "/dev/pine" }),
		said("scout", "proto", 3, { folder: "/dev/pine", worktree: tree("proto", "/dev/pine") }),
		said("books", "tax", 2, { folder: "/docs/finance" }),
	]);
	assert.deepEqual(list.map((p) => p.folder), ["/docs/finance", "/dev/pine"]);
	const pine = list[1];
	assert.equal(pine.count, 2);
	assert.deepEqual(keys(pine.entries), ["main:notes"]);
	assert.deepEqual(pine.worktrees.map((w) => [w.branch, keys(w.entries)]), [["pine/proto", ["scout:proto"]]]);
});

test("a worktree has one line, with every conversation that works in it", () => {
	const groups = worktreeGroups([said("main", "a", 5, { worktree: tree("x", "/r") }), said("scout", "b", 1, { worktree: tree("x", "/r") }), said("main", "c", 2, { worktree: tree("y", "/r") }), said("main", "plain", 0)]);
	assert.deepEqual(groups.map((g) => [g.branch, keys(g.entries)]), [["pine/x", ["scout:b", "main:a"]], ["pine/y", ["main:c"]]]);
});

test("Projects filters its rows: a project stays while one row passes, and Pinned keeps every row of a pinned project or worktree", () => {
	const list = projects([
		said("main", "busy", 1, { folder: "/a" }),
		said("main", "quiet", 2, { folder: "/a" }),
		said("main", "idle", 3, { folder: "/b" }),
		said("main", "kept", 4, { folder: "/c", pinned: true }),
		said("main", "tree", 5, { folder: "/b", worktree: tree("t", "/b") }),
	]);
	const standing = (e: Entry): Standing | undefined => (e.c.session === "busy" ? "working" : undefined);
	const none = new Set<string>();
	assert.deepEqual(filterProjects(list, ["working"], standing, none).map((p) => [p.folder, keys(p.entries)]), [["/a", ["main:busy"]]]);
	assert.deepEqual(filterProjects(list, ["pinned"], standing, none).map((p) => [p.folder, keys(p.entries)]), [["/c", ["main:kept"]]]);
	const pinnedB = filterProjects(list, ["pinned"], standing, new Set([projectKey("/b")]));
	assert.deepEqual(pinnedB.map((p) => [p.folder, keys(p.entries), p.worktrees.map((w) => keys(w.entries))]), [["/b", ["main:idle"], [["main:tree"]]], ["/c", ["main:kept"], []]]);
	const pinnedTree = filterProjects(list, ["pinned"], standing, new Set([worktreeKey("/b/.pine/worktrees/t")]));
	assert.deepEqual(pinnedTree.map((p) => [p.folder, keys(p.entries), p.worktrees.length]), [["/b", [], 1], ["/c", ["main:kept"], 0]]);
	assert.equal(filterProjects(list, [], standing, none), list, "no filter, nothing is left out");
});

test("Projects by agent has a section per agent holding its projects, pinned ones first", () => {
	const entries = [said("main", "a", 1, { folder: "/a" }), said("scout", "b", 2, { folder: "/b" }), said("scout", "c", 3, { folder: "/c" })];
	const input = { entries, order: ["scout", "main", "books"], filters: [], standing: () => undefined, pins: new Set([projectKey("/c")]) };
	assert.deepEqual(projectSections("agent", input).map((s) => [s.key, s.projects.map((p) => p.folder)]), [["agent:scout", ["/c", "/b"]], ["agent:main", ["/a"]]]);
	assert.deepEqual(projectSections("folder", input).map((s) => s.projects.map((p) => p.folder)), [["/c", "/a", "/b"]]);
});

const source = (name: string, scope: string, subscribers: string[], more: Partial<SourceInfo> = {}): SourceInfo => ({ name, scope, type: "http", trust: "untrusted", running: true, subscribers, topic: `source/${name}`, events: 0, ...more });
const schedule = (name: string, scope: string): Schedule => ({ name, scope, when: "every 1h", topic: `schedule/${name}` });
const route = (name: string, more: Partial<Route> = {}): Route => ({ name, on: ["x"], ...more });
const LISTS = {
	sources: [source("inbox", "global", ["main", "scout/side"]), source("feed", "global", ["all agents"]), source("down", "scout", ["scout"], { error: "refused" })],
	schedules: [schedule("daily", "global"), schedule("tidy", "books")],
	routes: [route("door", { of: "scout", agent: "scout" }), route("lamp")],
};
const names = (s: { items: Parameters<typeof automationKey>[0][] }) => s.items.map(automationKey);

test("Automations by kind lists sources, schedules and routes of the agents in scope, what is for all agents in every scope", () => {
	const all = automationSections("kind", LISTS, { scope: [], order: ["main", "books", "scout"], filters: [], main: "main" });
	assert.deepEqual(all.map((s) => [s.key, s.items.length]), [["source", 3], ["schedule", 2], ["route", 2]]);
	const books = automationSections("kind", LISTS, { scope: ["books"], order: ["books"], filters: [], main: "main" });
	assert.deepEqual(books.map((s) => [s.key, names(s)]), [["source", ["source:global:feed"]], ["schedule", ["schedule:global:daily", "schedule:books:tidy"]]]);
	// With errors: the sources that fail, nothing else.
	const errors = automationSections("kind", LISTS, { scope: [], order: [], filters: ["errors"], main: "main" });
	assert.deepEqual(errors.map((s) => [s.key, names(s)]), [["source", ["source:scout:down"]]]);
	assert.deepEqual(automationSections("none", LISTS, { scope: [], order: [], filters: [], main: "main" }).map((s) => [s.key, s.items.length]), [["all", 7]]);
});

test("Automations by agent puts what is for all agents first, a source under each agent that subscribed, and a route under its own agent or else main", () => {
	const sections = automationSections("agent", LISTS, { scope: [], order: ["main", "books", "scout"], filters: [], main: "main" });
	assert.deepEqual(sections.map((s) => [s.key, names(s)]), [
		["agent:all agents", ["source:global:feed", "schedule:global:daily"]],
		["agent:main", ["source:global:inbox", "route:lamp"]],
		["agent:books", ["schedule:books:tidy"]],
		["agent:scout", ["source:global:inbox", "source:scout:down", "route:door"]],
	]);
});

test("the conversations automations wake are those they name in which something was said, the newest first", () => {
	assert.deepEqual(wokeTargets(LISTS, ["main", "books"]), [
		{ agent: "main", session: "main" },
		{ agent: "scout", session: "side" },
		{ agent: "scout", session: "main" },
		{ agent: "main", session: "main" },
		{ agent: "books", session: "main" },
		{ agent: "books", session: "main" },
		{ agent: "scout", session: "main" },
	]);
	const entries = [said("inbox", "main", 4), said("scout", "main", 1), said("scout", "other", 0), said("books", "main", 2, { tasks: 0 })];
	assert.deepEqual(keys(woken([{ agent: "inbox", session: "main" }, { agent: "scout", session: "main" }, { agent: "books", session: "main" }, { agent: "gone", session: "main" }], entries)), ["scout:main", "inbox:main"]);
});
