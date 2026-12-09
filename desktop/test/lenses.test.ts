import assert from "node:assert/strict";
import test from "node:test";
import type { Conversation } from "../src/api.ts";
import { activity, activityLayout, automationSections, compareBy, conversationTree, type Entry, formatGroupBy, formatSort, groupByOptions, groupBysOf, matchesAutomation, matchesWorkItem, mostStanding, parseGroupBy, parseSort, projectKey, reorderGroupByIn, revealSectionKeys, standingWeight, toggleGroupByIn, toggleSortByIn, workSections } from "../src/lenses.ts";
import type { Standing } from "../src/standing.ts";

const DAY_MS = 86_400_000;

function conv(session: string, last: number, extra: Partial<Conversation> = {}): Conversation {
	return { session, tasks: 1, last, pinned: false, open: false, ...extra };
}

test("toggleGroupByIn appends, removes, falls back to none, and keeps none exclusive", () => {
	const allowed = ["agent", "folder", "time", "none"] as const;
	assert.deepEqual(toggleGroupByIn(["folder"], "time", allowed), ["folder", "time"]);
	assert.deepEqual(toggleGroupByIn(["folder", "time"], "agent", allowed), ["folder", "time", "agent"]);
	// Order is preserved when removing an earlier level.
	assert.deepEqual(toggleGroupByIn(["folder", "time", "agent"], "folder", allowed), ["time", "agent"]);
	// Removing the last remaining level drops to "none".
	assert.deepEqual(toggleGroupByIn(["folder"], "folder", allowed), ["none"]);
	// Adding onto "none" replaces it.
	assert.deepEqual(toggleGroupByIn(["none"], "time", allowed), ["time"]);
	// Toggling "none" always resets exclusively to ["none"].
	assert.deepEqual(toggleGroupByIn(["folder", "time"], "none", allowed), ["none"]);
});

test("groupByOptions omits none and reorderGroupByIn moves active levels before or after another", () => {
	assert.deepEqual(
		groupByOptions("all", []).map((o) => o.value),
		["agent", "folder", "time"],
	);
	assert.deepEqual(
		groupByOptions("all", ["dev"]).map((o) => [o.value, o.label]),
		[
			["folder", "Folder"],
			["agent", "Groups"],
			["time", "Time"],
		],
	);
	assert.deepEqual(
		groupByOptions("work", []).map((o) => o.value),
		["kind", "agent"],
	);
	assert.deepEqual(
		groupByOptions("work", ["dev"]).map((o) => o.value),
		["kind"],
	);
	assert.deepEqual(
		groupByOptions("automations", ["dev"]).map((o) => o.value),
		["kind"],
	);

	assert.deepEqual(reorderGroupByIn(["agent", "folder", "time"], "time", "agent", "before"), ["time", "agent", "folder"]);
	assert.deepEqual(reorderGroupByIn(["agent", "folder", "time"], "time", "agent", "after"), ["agent", "time", "folder"]);
	assert.deepEqual(reorderGroupByIn(["agent", "folder", "time"], "agent", "time", "after"), ["folder", "time", "agent"]);
	assert.deepEqual(reorderGroupByIn(["agent", "folder", "time"], "agent", "folder", "before"), ["agent", "folder", "time"]);
	assert.deepEqual(reorderGroupByIn(["agent", "folder"], "folder", "agent", "before"), ["folder", "agent"]);
	assert.deepEqual(reorderGroupByIn(["agent", "folder"], "agent", "agent", "before"), ["agent", "folder"]);
	assert.deepEqual(reorderGroupByIn(["agent"], "time", "agent", "before"), ["agent"]);
});

test("multi-level Sort toggles, parses, formats, and compares by active, last used, and name in priority order", () => {
	assert.deepEqual(toggleSortByIn(["last"], "active"), ["last", "active"]);
	assert.deepEqual(toggleSortByIn(["last", "active"], "last"), ["active"]);
	assert.deepEqual(toggleSortByIn(["active"], "active"), []);
	assert.deepEqual(toggleSortByIn([], "name"), ["name"]);

	assert.deepEqual(parseSort("name:up"), { by: ["name"], up: true });
	assert.deepEqual(parseSort("active,last:down"), { by: ["active", "last"], up: false });
	assert.deepEqual(parseSort("active,bogus,active,name:up"), { by: ["active", "name"], up: true });
	assert.deepEqual(parseSort("none:down"), { by: [], up: false });
	assert.equal(parseSort("bogus:down"), undefined);
	assert.equal(parseSort("last:sideways"), undefined);
	assert.equal(formatSort({ by: ["active", "last"], up: false }), "active,last:down");
	assert.equal(formatSort({ by: [], up: true }), "none:up");

	type Row = { name: string; last: number; standing?: Standing };
	const rows: Row[] = [
		{ name: "charlie", last: 300 },
		{ name: "alpha", last: 100, standing: "working" },
		{ name: "bravo", last: 200, standing: "waits" },
		{ name: "delta", last: 150, standing: "working" },
	];
	// Active -> Last used descending: waits first, then newer working, then older working, then idle.
	const byActiveThenLast = [...rows].sort(compareBy({ by: ["active", "last"], up: false }, (r) => r.last, (r) => r.name, (r) => standingWeight(r.standing)));
	assert.deepEqual(
		byActiveThenLast.map((r) => r.name),
		["bravo", "delta", "alpha", "charlie"],
	);
	// Active -> Name ascending: idle first, then working alphabetically, then waits.
	const byActiveThenNameUp = [...rows].sort(compareBy({ by: ["active", "name"], up: true }, (r) => r.last, (r) => r.name, (r) => standingWeight(r.standing)));
	assert.deepEqual(
		byActiveThenNameUp.map((r) => r.name),
		["charlie", "alpha", "delta", "bravo"],
	);
	// Empty sort leaves original order untouched.
	const unsorted = [...rows].sort(compareBy({ by: [], up: false }, (r) => r.last, (r) => r.name, (r) => standingWeight(r.standing)));
	assert.deepEqual(
		unsorted.map((r) => r.name),
		["charlie", "alpha", "bravo", "delta"],
	);
});

test("parseGroupBy, formatGroupBy, and groupBysOf normalize and adapt to scope", () => {
	assert.deepEqual(parseGroupBy("all", "folder,time"), ["folder", "time"]);
	assert.deepEqual(parseGroupBy("all", "folder,folder,bogus,time"), ["folder", "time"]);
	assert.deepEqual(parseGroupBy("all", "folder,none,time"), ["none"]);
	assert.equal(parseGroupBy("all", "bogus"), undefined);
	assert.equal(formatGroupBy(["folder", "time"]), "folder,time");

	// Work/Automations hide "agent" when narrowed to a single agent, keeping remaining levels or falling back to default.
	assert.deepEqual(groupBysOf("work", [], ["kind", "agent"]), ["kind", "agent"]);
	assert.deepEqual(groupBysOf("work", ["dev"], ["kind", "agent"]), ["kind"]);
	assert.deepEqual(groupBysOf("work", ["dev"], ["agent"]), ["kind"]);
	// Agents lens keeps "agent" (labeled "Groups") for a single agent.
	assert.deepEqual(groupBysOf("all", ["dev"], ["folder", "agent"]), ["folder", "agent"]);
});

test("conversationTree partitions recursively across Folder, Time, Agent, and single-agent Groups", () => {
	const now = new Date(2026, 11, 7, 15, 0, 0).getTime();
	const today = now - 60_000;
	const yesterday = now - DAY_MS;
	const entries: Entry[] = [
		{ agent: "dev", c: conv("a", today, { folder: "/repo/pine", group: "Core" }) },
		{ agent: "dev", c: conv("b", yesterday, { folder: "/repo/pine" }) },
		{ agent: "scout", c: conv("c", today, { folder: "/repo/pine" }) },
		{ agent: "scout", c: conv("d", today) },
	];

	// Folder -> Time
	const byFolderTime = conversationTree(["folder", "time"], entries, { now, order: ["dev", "scout"], pins: new Set() });
	assert.equal(byFolderTime.length, 2);
	assert.equal(byFolderTime[0].kind, "folder");
	assert.equal(byFolderTime[0].key, projectKey("/repo/pine"));
	assert.deepEqual(
		byFolderTime[0].children?.map((n) => n.key),
		[`${projectKey("/repo/pine")}/today`, `${projectKey("/repo/pine")}/yesterday`],
	);
	assert.equal(byFolderTime[1].kind, "folder");
	assert.equal(byFolderTime[1].key, "no-folder");
	assert.deepEqual(
		byFolderTime[1].children?.map((n) => n.key),
		["no-folder/today"],
	);

	// Agent -> Folder -> Time (3 levels)
	const byAgentFolderTime = conversationTree(["agent", "folder", "time"], entries, { now, order: ["dev", "scout"], pins: new Set() });
	assert.deepEqual(
		byAgentFolderTime.map((n) => n.key),
		["agent:dev", "agent:scout"],
	);
	const devPine = byAgentFolderTime[0].children?.[0];
	assert.equal(devPine?.key, `agent:dev/${projectKey("/repo/pine")}`);
	assert.deepEqual(
		devPine?.children?.map((n) => n.key),
		[`agent:dev/${projectKey("/repo/pine")}/today`, `agent:dev/${projectKey("/repo/pine")}/yesterday`],
	);

	// Single-agent mode: Folder -> Groups (manual conversation groups)
	const devOnly = entries.filter((e) => e.agent === "dev");
	const byFolderGroups = conversationTree(["folder", "agent"], devOnly, {
		now,
		order: ["dev"],
		sole: "dev",
		groupsOf: () => ({ order: "recent", groups: [{ name: "Core", conversations: 1 }] }),
		pins: new Set(),
	});
	assert.equal(byFolderGroups.length, 1);
	assert.deepEqual(
		byFolderGroups[0].children?.map((n) => (n.kind === "group" ? [n.key, n.group ?? null, n.entries.map((e) => e.c.session)] : null)),
		[
			[`${projectKey("/repo/pine")}/group:Core`, "Core", ["a"]],
			[`${projectKey("/repo/pine")}/ungrouped`, null, ["b"]],
		],
	);
});

test("workSections and automationSections support nested Kind <-> Agent grouping", () => {
	const work = workSections(
		["kind", "agent"],
		{
			boards: [
				{ id: 1, scope: "local", agent: "dev", session: "main", name: "sprint", counts: { open: 1, taken: 0, done: 0, failed: 0, blocked: 0, notes: 0 } },
				{ id: 2, scope: "global", agent: "main", session: "main", name: "shared", counts: { open: 1, taken: 0, done: 0, failed: 0, blocked: 0, notes: 0 } },
			],
			todos: [],
			goals: [{ agent: "scout", session: "main", objective: "ship", status: "active", round: 1, until: 5, note: "" }],
			swarms: [],
		},
		{ scope: [], order: ["main", "dev", "scout"], filters: [] },
	);
	assert.deepEqual(
		work.map((s) => [s.key, s.children?.map((c) => c.key)]),
		[
			["board", ["board/agent:all agents", "board/agent:dev"]],
			["goal", ["goal/agent:scout"]],
		],
	);

	const auto = automationSections(
		["agent", "kind"],
		{
			sources: [{ name: "mail", type: "mail", scope: "dev", trust: "untrusted", topic: "mail", events: 0, description: "", subscribers: ["dev"], running: true }],
			schedules: [{ name: "daily", scope: "dev", when: "every 1d", task: "check", every: "1d", topic: "timer/daily" }],
			routes: [{ name: "r1", on: ["mail"], agent: "scout" }],
		},
		{ scope: [], order: ["main", "dev", "scout"], filters: [], main: "main" },
	);
	assert.deepEqual(
		auto.map((s) => [s.key, s.children?.map((c) => c.key)]),
		[
			["agent:dev", ["agent:dev/source", "agent:dev/schedule"]],
			["agent:scout", ["agent:scout/route"]],
		],
	);
});

test("conversationTree handles single-level groupings and revealSectionKeys matches every path", () => {
	const now = new Date(2026, 11, 7, 15, 0, 0).getTime();
	const today = now - 60_000;
	const yesterday = now - DAY_MS;
	const entries: Entry[] = [
		{ agent: "dev", c: conv("a", today, { folder: "/repo/pine", group: "Core" }) },
		{ agent: "dev", c: conv("b", yesterday) },
	];

	// Flat "none"
	const flat = conversationTree(["none"], entries, { now, order: ["dev"], pins: new Set() });
	assert.deepEqual(flat.map((n) => [n.kind, n.key, n.entries.map((e) => e.c.session)]), [["none", "all", ["a", "b"]]]);

	// Single-level "time"
	const byTime = conversationTree(["time"], entries, { now, order: ["dev"], pins: new Set() });
	assert.deepEqual(byTime.map((n) => [n.kind, n.key]), [["time", "today"], ["time", "yesterday"]]);

	// Single-level "agent" in sole mode keeps empty manual groups when unfiltered
	const byGroups = conversationTree(["agent"], entries, {
		now,
		order: ["dev"],
		sole: "dev",
		groupsOf: () => ({ order: "recent", groups: [{ name: "Core", conversations: 1 }, { name: "Empty", conversations: 0 }] }),
		pins: new Set(),
	});
	assert.deepEqual(
		byGroups.map((n) => (n.kind === "group" ? [n.key, n.group ?? null, n.entries.length] : null)),
		[
			["group:Core", "Core", 1],
			["group:Empty", "Empty", 0],
			["ungrouped", null, 1],
		],
	);

	// revealSectionKeys matches keys at every depth
	const c = entries[0].c;
	assert.deepEqual(revealSectionKeys(["folder", "time"], "dev", c, false, now), [projectKey("/repo/pine"), `${projectKey("/repo/pine")}/today`]);
	assert.deepEqual(revealSectionKeys(["agent", "folder", "time"], "dev", c, false, now), ["agent:dev", `agent:dev/${projectKey("/repo/pine")}`, `agent:dev/${projectKey("/repo/pine")}/today`]);
	assert.deepEqual(revealSectionKeys(["folder", "agent"], "dev", c, true, now), [projectKey("/repo/pine"), `${projectKey("/repo/pine")}/group:Core`]);
	assert.deepEqual(revealSectionKeys(["none"], "dev", c, false, now), []);
});

test("workSections and automationSections apply match after scope and filters, dropping empty sections", () => {
	const workLists = {
		boards: [{ id: 1, scope: "local" as const, agent: "dev", session: "s1", name: "release checklist", counts: { open: 1, taken: 0, done: 0, failed: 0, blocked: 0, notes: 0 } }],
		todos: [{ agent: "dev", session: "s2", items: [{ text: "rotate API keys", status: "in_progress" as const }] }],
		goals: [
			{ agent: "dev", session: "g1", objective: "cut latency", status: "met" as const, round: 2, until: 5, note: "done" },
			{ agent: "scout", session: "g2", objective: "cut latency for search", status: "active" as const, round: 1, until: 5, note: "benchmarking" },
		],
		swarms: [{ agent: "dev", session: "sw1", objective: "audit deps", status: "active" as const, round: 1, until: 3, note: "checking lockfile" }],
	};
	const titleOf = (_a: string, s: string) => s;

	// Matches step list contents ("rotate api") and swarm note ("lockfile"), keeping only non-empty kind sections.
	const byContent = workSections(["kind"], workLists, { scope: ["dev"], order: ["dev"], filters: ["active"], match: (w) => matchesWorkItem(w, "rotate api", titleOf) });
	assert.deepEqual(byContent.map((s) => s.key), ["todos"]);
	const byNote = workSections(["kind"], workLists, { scope: ["dev"], order: ["dev"], filters: ["active"], match: (w) => matchesWorkItem(w, "lockfile", titleOf) });
	assert.deepEqual(byNote.map((s) => s.key), ["swarm"]);
	// Scope ("dev") + filter ("active") exclude met dev goal and scout's active goal even though both match "latency".
	const filteredOut = workSections(["kind"], workLists, { scope: ["dev"], order: ["dev"], filters: ["active"], match: (w) => matchesWorkItem(w, "latency", titleOf) });
	assert.deepEqual(filteredOut, []);

	const autoLists = {
		sources: [
			{ name: "inbox", type: "mail", scope: "dev", trust: "untrusted", topic: "mail/inbox", events: 0, description: "customer invoices", subscribers: ["dev"], running: true, error: "auth failed" },
			{ name: "scans", type: "folder", scope: "scout", trust: "owner", topic: "folder/scans", events: 0, description: "scanned invoices", subscribers: ["scout"], running: true },
		],
		schedules: [{ name: "morning", scope: "dev", when: "every 1d", task: "summarize overnight invoices", every: "1d", topic: "timer/morning" }],
		routes: [{ name: "triage", on: ["mail/inbox"], agent: "dev", prompt: "classify urgent billing" }],
	};
	// Searching contents ("invoices") with scope ["dev"] and filter ["errors"] keeps only the failing dev source.
	const errInvoices = automationSections(["kind"], autoLists, { scope: ["dev"], order: ["dev"], filters: ["errors"], main: "main", match: (a) => matchesAutomation(a, "invoices") });
	assert.deepEqual(errInvoices.map((s) => [s.key, s.items.length]), [["source", 1]]);
	// Searching route prompt ("billing") matches the route under dev.
	const billing = automationSections(["kind"], autoLists, { scope: ["dev"], order: ["dev"], filters: [], main: "main", match: (a) => matchesAutomation(a, "billing") });
	assert.deepEqual(billing.map((s) => s.key), ["route"]);
});

test("standing priority puts waits (!) over failed, unread (green), working (grey), and queued", () => {
	const standings: Record<string, Standing> = {
		queuedAgent: "queued",
		workingAgent: "working",
		unreadAgent: "unread",
		failedAgent: "failed",
		waitsAgent: "waits",
	};
	const ordered = activity(["queuedAgent", "workingAgent", "unreadAgent", "failedAgent", "waitsAgent"], (id) => standings[id]);
	assert.deepEqual(
		ordered.map((c) => [c.agent, c.standing]),
		[
			["waitsAgent", "waits"],
			["failedAgent", "failed"],
			["unreadAgent", "unread"],
			["workingAgent", "working"],
			["queuedAgent", "queued"],
		],
	);
	assert.equal(mostStanding(["queued", "working", "unread", "failed", "waits"]), "waits");
	assert.equal(mostStanding(["queued", "working", "unread"]), "unread");
	assert.equal(mostStanding(["queued", "working"]), "working");
});

test("activityLayout steps cleanly from unstacked to stacked to +N overflow as width shrinks", () => {
	// Single agent is always unstacked with no overflow.
	assert.deepEqual(activityLayout(1, 0), { mode: "unstacked", visible: 1, overflow: 0 });
	// Two agents unstack when 64px+ is free and stack (never collapsing into 1 + `+1`) when narrower.
	assert.deepEqual(activityLayout(2, 80), { mode: "unstacked", visible: 2, overflow: 0 });
	assert.deepEqual(activityLayout(2, 56), { mode: "stacked", visible: 2, overflow: 0 });
	assert.deepEqual(activityLayout(2, 10), { mode: "stacked", visible: 2, overflow: 0 });
	// Four agents transition smoothly across all 4 tiers: 4 unstacked -> 4 stacked -> 2 + `+2` -> 1 + `+3`.
	assert.deepEqual(activityLayout(4, 140), { mode: "unstacked", visible: 4, overflow: 0 });
	assert.deepEqual(activityLayout(4, 96), { mode: "stacked", visible: 4, overflow: 0 });
	assert.deepEqual(activityLayout(4, 76), { mode: "stacked", visible: 2, overflow: 2 });
	assert.deepEqual(activityLayout(4, 30), { mode: "stacked", visible: 1, overflow: 3 });
	// Twelve agents cap the stacked preview at 4 + `+8` even on very wide sidebars once unstacked doesn't fit.
	assert.deepEqual(activityLayout(12, 180), { mode: "stacked", visible: 4, overflow: 8 });
});
