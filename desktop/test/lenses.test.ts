import assert from "node:assert/strict";
import test from "node:test";
import type { Conversation } from "../src/api.ts";
import { automationSections, conversationTree, type Entry, formatGroupBy, groupBysOf, parseGroupBy, projectKey, revealSectionKeys, toggleGroupByIn, workSections } from "../src/lenses.ts";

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
