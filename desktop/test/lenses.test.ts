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
	compareBy,
	conversationSections,
	dayOf,
	defaultGroupBy,
	type Entry,
	filterProjects,
	folderView,
	groupByOf,
	groupByOptions,
	isEmptyBody,
	isLens,
	isPinned,
	mostStanding,
	oneList,
	projectEntries,
	projectKey,
	projects,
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

test("a lens is one of the two names and nothing else: folders are a way to group the Agents lens, not a lens", () => {
	assert.equal(isLens("all"), true);
	assert.equal(isLens("automations"), true);
	assert.equal(isLens("projects"), false);
	assert.equal(isLens("agents"), false);
	assert.equal(isLens("Automations"), false);
	assert.equal(isLens(null), false);
});

test("by time, each day's conversations of every agent, the newest first; with None, one list", () => {
	assert.equal(dayOf(NOW - HOUR, NOW), "today");
	assert.equal(dayOf(NOW - 20 * HOUR, NOW), "yesterday");
	assert.equal(dayOf(NOW - 4 * 24 * HOUR, NOW), "week");
	assert.equal(dayOf(NOW - 30 * 24 * HOUR, NOW), "earlier");
	assert.equal(dayOf(0, NOW), "never", "nothing was said in it yet: no day");
	assert.deepEqual(timeSections([said("main", "used", 1), { agent: "scout", c: conv("main", 0, { tasks: 0, last: 0 }) }], NOW).map((s) => [s.key, keys(s.entries)]), [["today", ["main:used"]], ["never", ["scout:main"]]]);
	const entries = [said("main", "old", 300), said("scout", "week", 50), said("main", "first", 1), said("scout", "second", 2), said("books", "evening", 20)];
	assert.deepEqual(timeSections(entries, NOW).map((s) => [s.key, keys(s.entries)]), [["today", ["main:first", "scout:second"]], ["yesterday", ["books:evening"]], ["week", ["scout:week"]], ["earlier", ["main:old"]]]);
	assert.deepEqual(oneList(entries).map((s) => keys(s.entries)), [["main:first", "scout:second", "books:evening", "scout:week", "main:old"]]);
	// What is pinned is a section above every grouping, and an agent's own conversation is never one of it.
	assert.deepEqual([isPinned(conv("kept", 1, { pinned: true })), isPinned(conv("main", 1, { pinned: true })), isPinned(conv("loose", 1))], [true, false, false]);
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

test("the Agents lens groups by agent whatever the scope, until the owner chooses, and offers Agent, Folder, Time and None", () => {
	assert.equal(defaultGroupBy("all"), "agent");
	assert.equal(groupByOf("all", []), "agent");
	assert.equal(groupByOf("all", ["scout"]), "agent");
	assert.equal(groupByOf("all", ["scout", "main"]), "agent");
	assert.equal(groupByOf("all", ["scout"], "none"), "none");
	assert.equal(groupByOf("all", [], "folder"), "folder");
	// The default is the first offered, and the same four whatever the scope.
	for (const scope of [[], ["scout"], ["scout", "main"]]) assert.deepEqual(groupByOptions("all", scope).map((o) => o.value), ["agent", "folder", "time", "none"]);
	// With one agent shown there are no agents to group by: the mode is that agent's own groups, and says so.
	assert.deepEqual(groupByOptions("all", ["scout"]).map((o) => o.label), ["Groups", "Folder", "Time", "None"]);
	assert.deepEqual(groupByOptions("all", []).map((o) => o.label), ["Agent", "Folder", "Time", "None"]);
	assert.deepEqual(groupByOptions("all", ["scout", "main"]).map((o) => o.label), ["Agent", "Folder", "Time", "None"]);
});

test("Automations offers no Agent mode for one agent, draws by kind then, and keeps the choice for a wider scope", () => {
	assert.equal(defaultGroupBy("automations"), "kind");
	assert.equal(groupByOf("automations", ["scout"], "agent"), "kind");
	assert.equal(groupByOf("automations", ["scout", "main"], "agent"), "agent");
	assert.equal(groupByOf("automations", ["scout"], "none"), "none");
	assert.deepEqual(groupByOptions("automations", ["scout"]).map((o) => o.value), ["kind", "none"]);
	assert.deepEqual(groupByOptions("automations", []).map((o) => o.value), ["kind", "agent", "none"]);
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

test("the list has one order, by last use or by name and either way, for an agent's conversations and groups, a flat list, and folders", () => {
	const rows = [conv("main", 9), conv("beta", 1), conv("alpha", 5), conv("delta", 3, { group: "Zoo" }), conv("gamma", 2, { group: "Ant" })];
	const grouping = { order: "recent" as const, groups: [{ name: "Zoo", conversations: 1 }, { name: "Ant", conversations: 1 }] };
	const shape = (sort: { by: "last" | "name"; up: boolean }) => {
		const body = agentBody(rows, grouping, (s) => s, undefined, sort);
		return [sessions(body.head), body.groups.map((g) => g.name), sessions(body.rest)];
	};
	// An agent's own conversation stays first whatever the order.
	assert.deepEqual(shape({ by: "last", up: false }), [["main"], ["Ant", "Zoo"], ["beta", "alpha"]]);
	assert.deepEqual(shape({ by: "last", up: true }), [["main"], ["Zoo", "Ant"], ["alpha", "beta"]]);
	assert.deepEqual(shape({ by: "name", up: true }), [["main"], ["Ant", "Zoo"], ["alpha", "beta"]]);
	assert.deepEqual(shape({ by: "name", up: false }), [["main"], ["Zoo", "Ant"], ["beta", "alpha"]]);

	const entries = [said("main", "beta", 1), said("scout", "alpha", 5), said("books", "gamma", 3)];
	const byName = compareBy<Entry>({ by: "name", up: true }, (e) => e.c.last, (e) => e.c.session);
	assert.deepEqual(oneList(entries, byName).map((s) => keys(s.entries)), [["scout:alpha", "main:beta", "books:gamma"]]);
	assert.deepEqual(oneList(entries).map((s) => keys(s.entries)), [["main:beta", "books:gamma", "scout:alpha"]], "without an order, the last used first");

	const inFolders = [said("main", "b", 1, { folder: "/x/zeta" }), said("main", "a", 2, { folder: "/x/zeta" }), said("scout", "c", 5, { folder: "/x/alpha" })];
	const view = folderView(inFolders, { filters: [], standing: () => undefined, pins: new Set(), sort: { by: "name", up: true }, titleOf: (e) => e.c.session, nameOf: (folder) => folder.split("/").pop() ?? folder });
	assert.deepEqual(view.projects.map((p) => [p.folder, keys(p.entries)]), [["/x/alpha", ["scout:c"]], ["/x/zeta", ["main:a", "main:b"]]]);
	// A pinned folder still comes first.
	const pinned = folderView(inFolders, { filters: [], standing: () => undefined, pins: new Set([projectKey("/x/zeta")]), sort: { by: "name", up: true }, nameOf: (folder) => folder });
	assert.deepEqual(pinned.projects.map((p) => p.folder), ["/x/zeta", "/x/alpha"]);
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

test("projects are folders across agents, a worktree under its repository, without what works in no folder", () => {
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

test("the filters on projects: a project stays while one row passes, and Pinned keeps every row of a pinned project or worktree", () => {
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

test("by folder, the list is every folder with pinned ones first, then what works in no folder, the newest first, both with the filters applied", () => {
	const entries = [said("main", "a", 1, { folder: "/a" }), said("scout", "b", 2, { folder: "/b" }), said("scout", "c", 3, { folder: "/c" }), said("main", "main", 6), said("books", "chat", 4), said("books", "kept", 9, { pinned: true })];
	const standing = (e: Entry): Standing | undefined => (e.c.session === "b" || e.c.session === "chat" ? "working" : undefined);
	const pins = new Set([projectKey("/c")]);
	const all = folderView(entries, { filters: [], standing, pins });
	assert.deepEqual(all.projects.map((p) => p.folder), ["/c", "/a", "/b"]);
	assert.deepEqual(keys(all.loose), ["books:chat", "main:main", "books:kept"]);
	const working = folderView(entries, { filters: ["working"], standing, pins });
	assert.deepEqual(working.projects.map((p) => p.folder), ["/b"]);
	assert.deepEqual(keys(working.loose), ["books:chat"]);
	const pinned = folderView(entries, { filters: ["pinned"], standing, pins });
	assert.deepEqual(pinned.projects.map((p) => p.folder), ["/c"], "a pinned folder keeps its rows");
	assert.deepEqual(keys(pinned.loose), ["books:kept"]);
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
