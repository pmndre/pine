// Core sidebar store contracts without a window: conversation create/rename/delete,
// cross-UI conversation sync, and agent rename/remove propagation (test/support/page.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

const say = (word: string, answer: string) => mockMsg([{ text: answer }], `${word} `);
const kept = async (p: Page, agent: string): Promise<string[]> => ((await p.call("GET", `/agents/${agent}/sessions`)) as Array<{ session: string }>).map((c) => c.session);

async function picker(p: Page) {
	await p.until(() => p.store.picker && !p.store.picker.loading, "a picker to open");
	return p.store.picker!;
}

test("conversation create, empty-close cleanup, rename, cross-UI sync, and remove", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());

	// Empty new conversation closed before anything is sent leaves nothing on the daemon.
	await p.store.newConversation("scout");
	const unused = p.tab();
	assert.equal(unused.agent, "scout");
	p.store.closeTab(unused);
	await p.until(async () => !(await kept(p, "scout")).includes(unused.session), "empty conversation dropped");

	// Active conversation rename persists on the daemon and across reload; main cannot be renamed.
	await p.store.newConversation("main");
	const tab = p.tab();
	const original = tab.session;
	await p.store.submit(tab, say("NAMED", "named later"));
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "reply before rename");
	const renaming = p.store.askRename(tab);
	(await picker(p)).done("okapi plans");
	await renaming;
	assert.notEqual(tab.session, original);
	await p.until(async () => (await kept(p, "main")).includes(tab.session) && !(await kept(p, "main")).includes(original), "daemon reflects renamed session");

	const mainTab = p.store.tabs.find((x) => x.key === "main:main")!;
	// main auto-titles on first prompt and can be renamed while keeping internal session key "main".
	assert.equal(p.store.hasTitle("main", "main"), false);
	await p.store.submit(mainTab, say("MAIN_TOPIC", "main reply"));
	assert.equal(p.store.hasTitle("main", "main"), true);
	await p.until(() => p.answers(mainTab).length === 1 && !mainTab.busy, "main reply before rename");
	const renameMain = p.store.askRename(mainTab);
	(await picker(p)).done("Command Center");
	await renameMain;
	assert.equal(mainTab.session, "main");
	assert.equal(p.store.titleOf("main", "main"), "Command Center");

	// External rename, pin, and remove via control API propagate to open tabs.
	await p.call("POST", "/agents/main/rename", { session: tab.session, to: "kept" });
	await p.until(() => tab.session === "kept", "external rename synced");
	await p.call("POST", "/agents/main/pin", { session: "kept", pinned: true });
	await p.until(() => p.store.pins.has("main:kept"), "external pin synced");
	await p.call("POST", "/agents/main/remove", { session: "kept" });
	await p.until(() => !p.store.tabs.includes(tab), "external remove closes tab");

	// Removing a conversation from the store deletes it on the daemon and closes its tab.
	await p.store.newConversation("scout");
	const toRemove = p.tab();
	await p.store.submit(toRemove, say("REMOVE", "bye"));
	await p.until(() => p.answers(toRemove).length === 1 && !toRemove.busy, "reply before remove");
	await p.store.removeConversation("scout", toRemove.session);
	assert.ok(!p.store.tabs.includes(toRemove));
	assert.ok(!(await kept(p, "scout")).includes(toRemove.session));

	// Removing main agent's main conversation removes it cleanly without leaving a phantom main row.
	await p.store.newConversation("main");
	const otherMain = p.tab();
	await p.store.submit(otherMain, say("OTHER", "still here"));
	await p.until(() => p.answers(otherMain).length === 1 && !otherMain.busy, "second main conversation answered");
	await p.store.removeConversation("main", "main");
	assert.ok(!p.store.tabs.includes(mainTab));
	assert.deepEqual(await kept(p, "main"), [otherMain.session]);
	await p.until(() => p.store.agentBody("main").rest.map((r) => r.c.session).join(",") === otherMain.session, "no phantom main row left in sidebar");

	// Selecting a non-main agent's main conversation and removing it removes only the conversation, keeping the agent.
	await p.store.openTab("scout", "main");
	const scoutMain = p.tab();
	await p.store.submit(scoutMain, say("SCOUT_MAIN", "hello"));
	await p.until(() => p.answers(scoutMain).length === 1 && !scoutMain.busy, "scout main answered");
	p.store.toggleSelected("scout", "main");
	const removeScoutMain = p.store.removeSelected();
	const askConv = await picker(p);
	assert.ok(askConv.title.includes("scout"));
	askConv.done("yes");
	await removeScoutMain;
	assert.ok(p.store.agent("scout"), "scout agent stays after removing its main conversation");
	assert.deepEqual(await kept(p, "scout"), []);
	assert.ok(p.store.soleConversation("scout"), "empty agent collapses to single untouched row");

	// Bulk remove and move-to-agent include main conversations without skipping them.
	await p.store.openTab("scout", "main");
	const scoutMain2 = p.tab();
	await p.store.submit(scoutMain2, say("MOVE_ME", "moving"));
	await p.until(() => p.answers(scoutMain2).length === 1 && !scoutMain2.busy, "scout main2 answered");
	const moving = p.store.moveToAgent([{ agent: "scout", session: "main" }], "main");
	(await picker(p)).done("yes");
	await moving;
	assert.deepEqual(await kept(p, "scout"), []);
	assert.equal((await kept(p, "main")).length, 2);

	await p.store.openTab("main", "main");
	const mainAgain = p.tab();
	await p.store.submit(mainAgain, say("BULK_MAIN", "bulk"));
	await p.until(() => p.answers(mainAgain).length === 1 && !mainAgain.busy, "main again answered");
	p.store.toggleSelected("main", "main");
	p.store.toggleSelected("main", otherMain.session);
	const removeBulk = p.store.removeSelected();
	(await picker(p)).done("yes");
	await removeBulk;
	assert.ok(!(await kept(p, "main")).includes("main"));
	assert.ok(!(await kept(p, "main")).includes(otherMain.session));
});

test("agent refresh, rename, and remove propagate to tabs, scope, and disk; main cannot be removed", async (t) => {
	const p = await openPage({ agents: { main: {}, spare: {}, keeper: { files: { "notes.md": "kept\n" } } } });
	t.after(() => p.close());

	// External agent creation appears after refreshAgents().
	await p.call("POST", "/agents", { id: "external", description: "Added via API", instructions: "Help." });
	await p.store.refreshAgents();
	assert.ok(p.store.agent("external"));

	// Rename updates tab, scope, folder, and continues accepting prompts under the new name.
	await p.store.openTab("spare", "main");
	p.store.setScope(["spare"]);
	const tab = p.tab();
	assert.equal(await p.store.renameAgent("spare", "Invalid Name"), false);
	assert.equal(await p.store.renameAgent("spare", "spare-hands"), true);
	assert.equal(tab.agent, "spare-hands");
	assert.equal(p.store.soleAgent()?.id, "spare-hands");
	assert.ok(fs.existsSync(path.join(p.h.home, "agents", "spare-hands", "agent.json")));
	assert.ok(!fs.existsSync(path.join(p.h.home, "agents", "spare")));
	await p.store.submit(tab, say("RENAMED", "still here"));
	await p.until(() => p.answers(tab).includes("still here") && !tab.busy, "reply under new agent name");

	// Remove asks for confirmation: cancelling keeps agent, erasing removes folder/tabs, keeping preserves folder.
	const folder = path.join(p.h.home, "agents", "spare-hands");
	const cancel = p.store.removeAgent("spare-hands");
	(await picker(p)).done("no");
	assert.equal(await cancel, false);
	assert.ok(fs.existsSync(folder));

	const erase = p.store.removeAgent("spare-hands");
	(await picker(p)).done("erase");
	assert.equal(await erase, true);
	assert.equal(p.store.agent("spare-hands"), undefined);
	assert.ok(!p.store.tabs.some((x) => x.agent === "spare-hands"));
	assert.deepEqual(p.store.scope, []);
	assert.ok(!fs.existsSync(folder));

	const keep = p.store.removeAgent("keeper");
	(await picker(p)).done("keep");
	assert.equal(await keep, true);
	assert.equal(p.store.agent("keeper"), undefined);
	assert.ok(fs.existsSync(path.join(p.h.home, "removed")));

	// Main agent cannot be removed via store or control API.
	assert.equal(await p.store.removeAgent("main"), false);
	assert.equal(p.store.picker, undefined);
	await assert.rejects(p.call("POST", "/agents/main/erase", { agent: "main", keepFiles: false }));
	assert.ok(p.store.agent("main"));
});

test("all-agents and each single agent keep their own group-by, filters, and sort across switches, reload, rename, and remove", async (t) => {
	let p = await openPage({ agents: { main: {}, dev: {}, scout: {} } });
	t.after(() => p.close());

	assert.equal(p.store.groupBy("all"), "agent");
	assert.equal(p.store.viewAtDefault("all"), true);

	// Set All agents to Time + Unread + Name ascending.
	p.store.setGroupBy("time", "all");
	p.store.toggleLensFilter("unread", "all");
	p.store.setSort({ by: "name", up: true });
	assert.equal(p.store.groupBy("all"), "time");
	assert.deepEqual(p.store.lensView("all").filters, ["unread"]);
	assert.deepEqual(p.store.sort(), { by: ["name"], up: true });

	// Narrowing to dev starts at dev's own defaults (Folder, no filters, Last used descending).
	p.store.setScope(["dev"]);
	assert.equal(p.store.groupBy("all"), "folder");
	assert.deepEqual(p.store.lensView("all").filters, []);
	assert.deepEqual(p.store.sort(), { by: ["last"], up: false });
	assert.equal(p.store.viewAtDefault("all"), true);

	// Customize dev (Working filter) and scout (Groups + Pinned) independently.
	p.store.toggleLensFilter("working", "all");
	p.store.setScope(["scout"]);
	assert.equal(p.store.groupBy("all"), "folder");
	assert.deepEqual(p.store.lensView("all").filters, []);
	p.store.setGroupBy("agent", "all");
	p.store.toggleLensFilter("pinned", "all");
	assert.equal(p.store.viewAtDefault("all"), false);

	// Switching back retains each view separately.
	p.store.setScope(["dev"]);
	assert.equal(p.store.groupBy("all"), "folder");
	assert.deepEqual(p.store.lensView("all").filters, ["working"]);
	p.store.setScope([]);
	assert.equal(p.store.groupBy("all"), "time");
	assert.deepEqual(p.store.lensView("all").filters, ["unread"]);
	assert.deepEqual(p.store.sort(), { by: ["name"], up: true });

	// Reload persists All agents and each single agent's view.
	p = await p.reload();
	assert.equal(p.store.groupBy("all"), "time");
	assert.deepEqual(p.store.lensView("all").filters, ["unread"]);
	assert.deepEqual(p.store.sort(), { by: ["name"], up: true });
	p.store.setScope(["dev"]);
	assert.equal(p.store.groupBy("all"), "folder");
	assert.deepEqual(p.store.lensView("all").filters, ["working"]);
	p.store.setScope(["scout"]);
	assert.equal(p.store.groupBy("all"), "agent");
	assert.deepEqual(p.store.lensView("all").filters, ["pinned"]);

	// Resetting scout only resets scout, leaving dev and All agents untouched.
	p.store.resetView("all");
	assert.equal(p.store.groupBy("all"), "folder");
	assert.equal(p.store.viewAtDefault("all"), true);
	p.store.setScope(["dev"]);
	assert.deepEqual(p.store.lensView("all").filters, ["working"]);

	// Renaming dev carries its saved view to the new name; removing drops it.
	assert.equal(await p.store.renameAgent("dev", "coder"), true);
	assert.deepEqual(p.store.lensView("all").filters, ["working"]);
	assert.equal(p.store.lensViews["all:dev"], undefined);
	const erase = p.store.removeAgent("coder");
	(await picker(p)).done("erase");
	assert.equal(await erase, true);
	assert.equal(p.store.lensViews["all:coder"], undefined);
});

test("sidebar search narrows only what is in the sidebar (scope, filters, group-by) by titles and contents", async (t) => {
	const p = await openPage({ agents: { main: {}, dev: {}, scout: {} } });
	t.after(() => p.close());

	const now = Date.now();
	p.store.conversations = new Map([
		[
			"main",
			[
				{ session: "s-title", name: "Invoice Q4", tasks: 2, last: now - 1000, pinned: true, open: false },
				{ session: "s-body", name: "Weekly sync", tasks: 2, last: now - 2000, pinned: false, open: false },
			],
		],
		[
			"dev",
			[
				{ session: "s-dev", name: "Build pipeline", tasks: 2, last: now - 3000, pinned: true, open: false, folder: "/repo/app" },
				{ session: "s-other", name: "Lint cleanup", tasks: 2, last: now - 4000, pinned: false, open: false, folder: "/repo/docs" },
			],
		],
		[
			"scout",
			[{ session: "s-scout", name: "Invoice vendors", tasks: 2, last: now - 5000, pinned: true, open: false }],
		],
	]);
	p.store.said = [
		{ id: 1, agent: "main", session: "s-body", kind: "prompt", prompt: "Please check the invoice PDF", result: "Checked it.", status: "done", created: now - 2000, depth: 0, meta: {} },
		{ id: 2, agent: "dev", session: "s-dev", kind: "prompt", prompt: "Fix CI", result: "Added invoice generator step", status: "done", created: now - 3000, depth: 0, meta: {} },
		{ id: 3, agent: "dev", session: "s-other", kind: "prompt", prompt: "Run eslint", result: "All clean", status: "done", created: now - 4000, depth: 0, meta: {} },
	];
	p.store.titled = true;

	// Scope to main + dev (excludes scout even though scout's title matches "invoice").
	p.store.setScope(["main", "dev"]);
	p.store.setSearchQuery("invoice");
	assert.equal(p.store.searchQuery, "invoice");
	assert.equal(p.store.isSearching(), true);

	// Grouped by agent: main matches by title (s-title) and prompt content (s-body); dev matches by answer content (s-dev); scout excluded by scope.
	const byAgent = p.store.conversationTree();
	assert.deepEqual(
		byAgent.map((n) => (n.kind === "agent" ? [n.agent, n.entries.map((e) => e.c.session)] : null)),
		[
			["main", ["s-title", "s-body"]],
			["dev", ["s-dev"]],
		],
	);
	assert.deepEqual(p.store.agentBody("dev").rest.map((r) => r.c.session), ["s-dev"]);
	assert.deepEqual(p.store.pinnedEntries().map((e) => `${e.agent}:${e.c.session}`), ["main:s-title", "dev:s-dev"]);

	// Active filter (pinned) applies before search: s-body (unpinned) drops out even though its contents match.
	p.store.toggleLensFilter("pinned", "all");
	assert.deepEqual(
		p.store.conversationTree().map((n) => (n.kind === "agent" ? [n.agent, n.entries.map((e) => e.c.session)] : null)),
		[
			["main", ["s-title"]],
			["dev", ["s-dev"]],
		],
	);
	assert.deepEqual(p.store.agentBody("main").rest.map((r) => r.c.session), ["s-title"]);

	// Group-by folder preserves matching folders and omits folders with no matches (/repo/docs).
	p.store.clearLensFilters("all");
	p.store.setGroupBy("folder", "all");
	assert.deepEqual(
		p.store.conversationTree().map((n) => (n.kind === "folder" ? [n.project?.folder ?? null, n.entries.map((e) => e.c.session)] : null)),
		[
			["/repo/app", ["s-dev"]],
			[null, ["s-title", "s-body"]],
		],
	);

	// Clicking a content-matched conversation sets pendingFind; a title-only match does not.
	await p.store.openFromSidebar("main", "s-body");
	assert.deepEqual(p.store.pendingFind, { key: "main:s-body", query: "invoice" });
	p.store.pendingFind = undefined;
	await p.store.openFromSidebar("main", "s-title");
	assert.equal(p.store.pendingFind, undefined);

	// Non-matching query makes lensEmpty().empty true without marking unfilteredEmpty true (keeps ViewMenu enabled).
	p.store.setSearchQuery("zzzz-no-hit");
	assert.deepEqual(p.store.lensEmpty(), { empty: true, unfilteredEmpty: false });

	// Clearing search restores the full scoped list.
	p.store.setSearchQuery("");
	assert.equal(p.store.isSearching(), false);
	assert.equal(p.store.lensEmpty().empty, false);
});

test("running sub-agents appear under their parent conversation, open in a task tab, survive status sync, and disappear when done", async (t) => {
	const p = await openPage({ agents: { main: { agent: { subagents: { maxParallel: 2 } } } } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "conversation loaded");

	let releaseA = false;
	let releaseB = false;
	t.after(() => {
		releaseA = true;
		releaseB = true;
	});
	p.h.mock.state.scripts.subA = [{ until: () => releaseA, text: "sub A done" }];
	p.h.mock.state.scripts.subB = [{ until: () => releaseB, text: "sub B done" }];

	await p.store.submit(
		tab,
		mockMsg(
			[{ tools: [{ name: "subagent", args: { tasks: ["audit auth @@REF:subA@@", "audit billing @@REF:subB@@"] } }] }, { text: "both audited" }],
			"Run two parallel audits. ",
		),
	);

	await p.until(() => p.store.subtasksOf("main", tab.session).length === 2, "both running sub-agents appear under parent conversation");
	const active = p.store.subtasksOf("main", tab.session);
	assert.ok(active.some((s) => s.label.includes("audit auth")));
	assert.ok(active.some((s) => s.label.includes("audit billing")));

	// Reconciling from GET /status (e.g. fresh window or reconnect) preserves active subtasks with their origin.
	p.store.subtasks.clear();
	await p.store.refreshTaints();
	assert.equal(p.store.subtasksOf("main", tab.session).length, 2, "GET /status restores active subtasks");

	// Opening a running sub-agent from the sidebar opens its live read-only task tab.
	const picked = p.store.subtasksOf("main", tab.session)[0]!;
	await p.store.openTask(picked.task);
	assert.equal(p.store.active?.kind, "task");
	assert.equal(p.store.active?.task, picked.task);

	// As each sub-agent finishes, it disappears from under the parent conversation.
	releaseA = true;
	await p.until(() => p.store.subtasksOf("main", tab.session).length === 1, "first finished sub-agent disappears");
	releaseB = true;
	await p.until(() => p.store.subtasksOf("main", tab.session).length === 0, "second finished sub-agent disappears");
	await p.until(() => p.answers(tab).includes("both audited") && !tab.busy, "parent turn completes");
});

test("sidebarLayout defaults to curved, persists via prefs, and stays independent of view reset", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	assert.equal(p.store.sidebarLayout, "curved");
	assert.equal(p.store.viewAtDefault("all"), true);

	await p.store.setSidebarLayout("flush");
	assert.equal(p.store.sidebarLayout, "flush");
	assert.equal(p.prefs().sidebarLayout, "flush");
	// Layout is a global presentation preference, not a lens filter or grouping override.
	assert.equal(p.store.viewAtDefault("all"), true);

	// Resetting the view (group/sort/filters) leaves sidebarLayout intact.
	p.store.setGroupBy("time");
	assert.equal(p.store.viewAtDefault("all"), false);
	p.store.resetView();
	assert.equal(p.store.viewAtDefault("all"), true);
	assert.equal(p.store.sidebarLayout, "flush");

	await p.store.setSidebarLayout("tree");
	assert.equal(p.store.sidebarLayout, "tree");
	assert.equal(p.prefs().sidebarLayout, "tree");

	await p.store.setSidebarLayout("curved");
	assert.equal(p.store.sidebarLayout, "curved");
	assert.equal(p.prefs().sidebarLayout, "curved");
});

test("sidebarRows defaults to compact, persists via prefs and reload, and stays independent of view reset", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	assert.equal(p.store.sidebarRows, "compact");
	assert.equal(p.prefs().sidebarRows, "compact");
	assert.equal(p.store.viewAtDefault("all"), true);

	await p.store.setSidebarRows("two");
	assert.equal(p.store.sidebarRows, "two");
	assert.equal(p.prefs().sidebarRows, "two");
	// Row density is a global presentation preference, not a lens filter or grouping override.
	assert.equal(p.store.viewAtDefault("all"), true);

	// Resetting the view (group/sort/filters) leaves sidebarRows intact.
	p.store.setGroupBy("time");
	assert.equal(p.store.viewAtDefault("all"), false);
	p.store.resetView();
	assert.equal(p.store.viewAtDefault("all"), true);
	assert.equal(p.store.sidebarRows, "two");

	// Reloading keeps the saved row density from prefs.
	p = await p.reload();
	assert.equal(p.store.sidebarRows, "two");
	assert.equal(p.prefs().sidebarRows, "two");

	await p.store.setSidebarRows("compact");
	assert.equal(p.store.sidebarRows, "compact");
	assert.equal(p.prefs().sidebarRows, "compact");
});

test("toggleGroupBy combines levels in order, persists across reload, updates rowShowsAgent/agentLineShown, and unfolds nested sections on reveal", async (t) => {
	let p = await openPage({ agents: { main: {}, dev: {} } });
	t.after(() => p.close());

	// Default on All agents is ["agent"]; modifier-toggling "folder" makes ["agent", "folder"].
	assert.deepEqual(p.store.groupBys("all"), ["agent"]);
	p.store.toggleGroupBy("folder", "all");
	assert.deepEqual(p.store.groupBys("all"), ["agent", "folder"]);
	assert.equal(p.store.groupBy("all"), "agent");
	assert.equal(p.store.viewAtDefault("all"), false);
	assert.equal(p.store.rowShowsAgent("all"), false);

	// Reordering by setting Folder then toggling Agent puts Folder first: rowShowsAgent still false, agentLineShown false.
	p.store.setGroupBy("folder", "all");
	p.store.toggleGroupBy("agent", "all");
	assert.deepEqual(p.store.groupBys("all"), ["folder", "agent"]);
	assert.equal(p.store.rowShowsAgent("all"), false);
	assert.equal(p.store.agentLineShown("dev"), false);

	// Work lens combines Kind + Agent uniformly.
	p.store.toggleGroupBy("agent", "work");
	assert.deepEqual(p.store.groupBys("work"), ["kind", "agent"]);

	// Persists across reload.
	p = await p.reload();
	assert.deepEqual(p.store.groupBys("all"), ["folder", "agent"]);
	assert.deepEqual(p.store.groupBys("work"), ["kind", "agent"]);

	// Unfolding on reveal opens every ancestor section in a nested grouping.
	p.store.setGroupBy(["folder", "time"], "all");
	p.store.toggleSection("no-folder");
	p.store.toggleSection("no-folder/never");
	assert.equal(p.store.sectionOpen("no-folder"), false);
	assert.equal(p.store.sectionOpen("no-folder/never"), false);
	p.store.revealConversation("main", "main");
	assert.equal(p.store.sectionOpen("no-folder"), true);
	assert.equal(p.store.sectionOpen("no-folder/never"), true);

	// Removing back to the scope's default returns viewAtDefault to true.
	p.store.setGroupBy(["agent", "folder"], "all");
	p.store.toggleGroupBy("folder", "all");
	assert.deepEqual(p.store.groupBys("all"), ["agent"]);
	assert.equal(p.store.viewAtDefault("all"), true);

	// Unchecking the last remaining level switches to ungrouped ("none"); checking another starts from it.
	p.store.toggleGroupBy("agent", "all");
	assert.deepEqual(p.store.groupBys("all"), ["none"]);
	assert.equal(p.store.viewAtDefault("all"), false);
	p.store.toggleGroupBy("time", "all");
	assert.deepEqual(p.store.groupBys("all"), ["time"]);
	p.store.toggleGroupBy("folder", "all");
	assert.deepEqual(p.store.groupBys("all"), ["time", "folder"]);
	// Reordering checked levels directly updates the nesting order.
	p.store.setGroupBy(["folder", "time"], "all");
	assert.deepEqual(p.store.groupBys("all"), ["folder", "time"]);

	// Sort by supports checkboxes (Last used, Name, Active), reordering, empty ("none"), and reload persistence.
	p.store.resetView("all");
	assert.deepEqual(p.store.sort(), { by: ["last"], up: false });
	p.store.toggleSortBy("active");
	assert.deepEqual(p.store.sort(), { by: ["last", "active"], up: false });
	p.store.setSort({ by: ["active", "last"] });
	assert.deepEqual(p.store.sort(), { by: ["active", "last"], up: false });
	p = await p.reload();
	assert.deepEqual(p.store.sort(), { by: ["active", "last"], up: false });
	p.store.toggleSortBy("active");
	assert.deepEqual(p.store.sort(), { by: ["last"], up: false });
	assert.equal(p.store.viewAtDefault("all"), true);
	p.store.toggleSortBy("last");
	assert.deepEqual(p.store.sort(), { by: [], up: false });
	assert.equal(p.store.viewAtDefault("all"), false);
});

test("clearUnread clears unread marks across tabs and background runs while keeping waits, failed, and working", async (t) => {
	const p = await openPage({ agents: { main: {}, dev: {}, scout: {}, ops: {} } });
	t.after(() => p.close());

	// Open a chat tab for dev and mark it unread, plus background ended unread/failed and busy working.
	await p.store.openTab("dev", "main");
	const devTab = p.tab();
	await p.store.openTab("main", "main");
	devTab.unread = true;
	const internal = p.store as unknown as { ended: Map<string, "unread" | "failed">; busy: Map<string, Set<string>> };
	internal.ended.set("scout:main", "unread");
	internal.ended.set("ops:main", "failed");
	internal.busy.set("main:main", new Set(["task-1"]));
	p.store.touch();

	assert.deepEqual(
		p.store.activity().map((c) => [c.agent.id, c.standing]),
		[
			["ops", "failed"],
			["dev", "unread"],
			["scout", "unread"],
			["main", "working"],
		],
	);

	p.store.clearUnread();

	assert.equal(devTab.unread, false);
	assert.equal(internal.ended.has("scout:main"), false);
	assert.equal(internal.ended.get("ops:main"), "failed");
	assert.deepEqual(
		p.store.activity().map((c) => [c.agent.id, c.standing]),
		[
			["ops", "failed"],
			["main", "working"],
		],
	);
});

test("working background conversation stays working in sidebar and active agents through thinking/tools and turns unread only when done", async (t) => {
	const p = await openPage({ agents: { main: {}, dev: {} } });
	t.after(() => p.close());

	await p.store.openTab("dev", "main");
	const devTab = p.tab();
	await p.until(() => devTab.loaded, "dev tab loaded");

	let finishFirst = false;
	let finishSecond = false;
	t.after(() => {
		finishFirst = true;
		finishSecond = true;
	});
	p.h.mock.state.scripts.step1 = [
		{ reasoning: "planning the edit", tools: [{ name: "ls", args: {} }] },
		{ until: () => finishFirst, reasoning: "wrapping up", text: "FIRST-DONE" },
	];
	p.h.mock.state.scripts.step2 = [
		{ until: () => finishSecond, reasoning: "second round", text: "SECOND-DONE" },
	];

	// Start turn 1 in dev:main and immediately switch to main:main while dev:main streams thinking + tool calls.
	await p.store.submit(devTab, "@@REF:step1@@ work ");
	await p.until(() => devTab.busy, "dev turn 1 started");
	await p.store.openTab("main", "main");
	assert.notEqual(p.store.active, devTab);

	// Wait until the background tab has processed mid-turn thinking + completed tool call while still running.
	await p.until(
		() => devTab.items.some((i) => i.t === "work" && i.parts.some((part) => part.p === "thought") && i.parts.some((part) => part.p === "tool" && part.status !== "run")),
		"background thinking and tool call finished mid-turn",
	);
	assert.equal(devTab.busy, true, "dev turn 1 is still working");
	assert.equal(devTab.unread, false, "mid-turn thinking and tool events must not mark the tab unread");
	assert.equal(p.store.standing("dev", ["main"]), "working", "sidebar row stays working while turn is running");
	assert.equal(p.store.standing("dev"), "working", "active agents dot stays working while turn is running");
	assert.deepEqual(p.store.activity().map((c) => [c.agent.id, c.standing]), [["dev", "working"]]);

	// Once turn 1 completes, both sidebar and active agents turn green ("unread").
	finishFirst = true;
	await p.until(() => !devTab.busy && p.answers(devTab).includes("FIRST-DONE"), "dev turn 1 finished");
	assert.equal(devTab.unread, true);
	assert.equal(p.store.standing("dev", ["main"]), "unread", "sidebar row shows unread once done");
	assert.equal(p.store.standing("dev"), "unread", "active agents shows unread once done");
	assert.deepEqual(p.store.activity().map((c) => [c.agent.id, c.standing]), [["dev", "unread"]]);

	// Starting a second turn on that still-unread conversation must switch it back to working until turn 2 finishes.
	const secondRun = p.call("POST", "/agents/dev/prompt", { prompt: "@@REF:step2@@ again ", session: "main" });
	await p.until(() => devTab.busy, "dev turn 2 started");
	assert.equal(devTab.unread, false, "starting a new turn clears stale unread");
	assert.equal(p.store.standing("dev", ["main"]), "working", "sidebar row returns to working during turn 2");
	assert.equal(p.store.standing("dev"), "working", "active agents returns to working during turn 2");

	// Even if another conversation on the same agent is unread, the working conversation stays working and clicking the agent opens the finished unread one.
	const internal = p.store as unknown as { ended: Map<string, "unread" | "failed"> };
	internal.ended.set("dev:finished-other", "unread");
	p.store.touch();
	assert.equal(p.store.standing("dev", ["main"]), "working");
	assert.equal(p.store.standing("dev", ["finished-other"]), "unread");
	assert.equal(p.store.standing("dev"), "unread");
	assert.equal(p.store.calling("dev")?.session, "finished-other");
	internal.ended.delete("dev:finished-other");
	p.store.touch();

	finishSecond = true;
	await secondRun;
	await p.until(() => !devTab.busy && p.answers(devTab).includes("SECOND-DONE"), "dev turn 2 finished");
	assert.equal(p.store.standing("dev", ["main"]), "unread");
	assert.equal(p.store.standing("dev"), "unread");

	// Clicking the finished conversation clears its unread mark.
	p.store.activate(devTab);
	assert.equal(devTab.unread, false);
	assert.equal(p.store.standing("dev", ["main"]), undefined);
	assert.equal(p.store.standing("dev"), undefined);
});

test("previewOf reads daemon /sessions preview, falls back to refreshSaid on older daemons, updates live on done, and skips NO_REPLY and ~u", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());

	const mainTab = p.tab();
	await p.until(() => mainTab.loaded, "main tab loaded");

	// 1. Daemon /agents/<id>/sessions preview flows into previewOf(), while ~u sessions stay undefined.
	await p.store.submit(mainTab, say("PREVIEW_DAEMON", "**Ready** with `preview`"));
	await p.until(() => !mainTab.busy && p.answers(mainTab).length === 1, "first reply finished");
	await p.until(
		() => p.store.conversations.get("main")?.find((c) => c.session === "main")?.preview === "Ready with preview",
		"sessions refresh populates conv.preview",
	);

	const sessions = (await p.call("GET", "/agents/main/sessions")) as Array<{ session: string; preview?: string }>;
	assert.equal(sessions.find((s) => s.session === "main")?.preview, "Ready with preview");

	// Clear client-side previews map to prove previewOf() reads directly from the daemon's /sessions preview.
	p.store.previews.clear();
	assert.equal(p.store.previewOf("main", "main"), "Ready with preview");

	// Untrusted (~u) sessions have no preview from the daemon and are always omitted by previewOf().
	await p.h.pine.agents.run({
		agent: "main",
		session: "outside",
		prompt: mockMsg([{ text: "Untrusted secret reply" }]),
		trust: "untrusted",
	});
	await p.store.refreshConversations("main");
	const outsideConv = p.store.conversations.get("main")?.find((c) => c.session === "outside~u");
	assert.ok(outsideConv, "outside~u session listed");
	assert.equal(outsideConv.preview, undefined);
	assert.equal(p.store.previewOf("main", "outside~u"), undefined);
	p.store.previews.set("main:outside~u", "should stay hidden");
	assert.equal(p.store.previewOf("main", "outside~u"), undefined);
	p.store.previews.delete("main:outside~u");

	// 2. Old-daemon fallback: when conversations lack `preview` and saidAt === 0,
	// switching to two-line rows triggers refreshSaid() and skips NO_REPLY and ~u.
	await p.store.submit(mainTab, say("PREVIEW_SILENT", "NO_REPLY"));
	await p.until(
		() => !mainTab.busy && p.store.conversations.get("main")?.find((c) => c.session === "main")?.tasks === 2,
		"NO_REPLY follow-up finished",
	);
	await p.store.refreshConversations("main");

	const internal = p.store as unknown as { saidAt: number };
	const stripped = (p.store.conversations.get("main") ?? []).map(({ preview: _preview, ...rest }) => rest);
	p.store.conversations.set("main", stripped);
	p.store.previews.clear();
	internal.saidAt = 0;

	assert.equal(p.store.sidebarRows, "compact");
	assert.equal(p.store.previewOf("main", "main"), undefined);
	assert.equal(p.store.previewOf("main", "outside~u"), undefined);

	await p.store.setSidebarRows("two");
	await p.until(() => p.store.previewOf("main", "main") === "Ready with preview", "old-daemon fallback populates preview via refreshSaid");
	assert.ok(internal.saidAt > 0, "setSidebarRows('two') triggered refreshSaid");
	assert.equal(p.store.previewOf("main", "outside~u"), undefined);
	assert.equal(p.store.previews.has("main:outside~u"), false);

	// 3. Live update: receiving a done event updates previewOf() and ignores NO_REPLY (and ~u).
	await p.store.openTab("scout", "main");
	const scoutTab = p.tab();
	await p.until(() => scoutTab.loaded, "scout tab loaded");

	await p.store.submit(scoutTab, say("LIVE_1", "First **live** answer"));
	await p.until(() => !scoutTab.busy && p.store.previewOf("scout", "main") === "First live answer", "live done updates previewOf");
	assert.equal(p.store.previews.get("scout:main"), "First live answer");

	await p.store.submit(scoutTab, say("LIVE_SILENT", "NO_REPLY"));
	await p.until(
		() => !scoutTab.busy && p.store.conversations.get("scout")?.find((c) => c.session === "main")?.tasks === 2,
		"silent live turn finished",
	);
	assert.equal(p.store.previewOf("scout", "main"), "First live answer");
	assert.equal(p.store.previews.get("scout:main"), "First live answer");

	await p.store.submit(scoutTab, say("LIVE_2", "Second live answer"));
	await p.until(() => !scoutTab.busy && p.store.previewOf("scout", "main") === "Second live answer", "second live done updates previewOf");
	assert.equal(p.store.previews.get("scout:main"), "Second live answer");

	// Direct live done events also update previewOf() immediately without waiting for /sessions.
	const doneEvent = (id: number, session: string, text: string) => ({
		id,
		ts: Date.now(),
		topic: "agent/scout/done",
		source: "agent",
		trust: "owner" as const,
		payload: { agent: "scout", session, task: id, root: id, depth: 0, status: "done", text },
	});
	p.store.onEvents([doneEvent(9001, "live-only", "Direct **done** preview")]);
	assert.equal(p.store.previewOf("scout", "live-only"), "Direct done preview");
	p.store.onEvents([doneEvent(9002, "live-only", "NO_REPLY")]);
	assert.equal(p.store.previewOf("scout", "live-only"), "Direct done preview");
	p.store.onEvents([doneEvent(9003, "live-only", "Replaced done preview")]);
	assert.equal(p.store.previewOf("scout", "live-only"), "Replaced done preview");
	p.store.onEvents([doneEvent(9004, "live-only~u", "Untrusted done preview")]);
	assert.equal(p.store.previewOf("scout", "live-only~u"), undefined);
	assert.equal(p.store.previews.has("scout:live-only~u"), false);
	await p.store.refreshConversations("scout");
});
