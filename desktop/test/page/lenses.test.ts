// Sidebar lenses tested through the real store on a real pine daemon (test/support/page.ts).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { sandboxAvailable } from "../../../src/security.ts";
import { mockMsg } from "../../../test/support/harness.ts";
import { projectKey, projects, worktreeKey } from "../../src/lenses.ts";
import { openPage } from "../support/page.ts";

const SCOUT = { agent: { description: "Looks things up on the web" } };
// pine makes a worktree with git in its sandbox, so without one (Windows) none is made.
const worktrees = { skip: !sandboxAvailable() && "a worktree needs pine's sandbox, and this computer has none" };

test("switching lenses, pinning projects/worktrees, and revealing a project update store and window layout", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());

	assert.equal(p.store.lens, "all", "Agents is the lens a window starts on");
	p.store.setLens("automations");
	assert.equal(p.store.lens, "automations");
	assert.equal(localStorage.getItem("pine.lens"), "automations");

	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-lens-proj-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

	p.store.toggleLensPin(projectKey(dir));
	assert.ok(p.store.lensPins.has(projectKey(dir)));
	assert.deepEqual(JSON.parse(localStorage.getItem("pine.lensPins") ?? "[]"), [projectKey(dir)]);

	p.store.toggleSection(projectKey(dir), "all");
	assert.equal(p.store.sectionOpen(projectKey(dir), "all"), false);
	p.store.setScope(["scout"]);
	p.store.toggleLensFilter("pinned", "all");
	p.store.sidebar = false;

	// From the Automations lens, with one agent shown and a filter on: a project is brought into view.
	p.store.showProject(dir);
	assert.equal(p.store.sidebar, true);
	assert.equal(p.store.lens, "all");
	assert.deepEqual(p.store.scope, []);
	assert.deepEqual(p.store.lensViews.all, { group: "folder", filters: [] }, "the list is by folder, of every agent, with no filter");
	assert.equal(p.store.sectionOpen(projectKey(dir), "all"), true, "the project shown is unfolded");
	assert.equal(p.store.consumeProjectReveal(), dir);
	assert.equal(p.store.consumeProjectReveal(), undefined);

	p.store.toggleLensPin(projectKey(dir));
	assert.equal(p.store.lensPins.has(projectKey(dir)), false);
	assert.deepEqual(JSON.parse(localStorage.getItem("pine.lensPins") ?? "[]"), []);
});

test("a section is open until folded, each lens its own, and a fold is kept with the window like a folded group", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());

	assert.equal(p.store.sectionOpen("today"), true, "open by default");
	p.store.toggleSection("today");
	p.store.toggleSection("agent:scout", "automations");
	assert.equal(p.store.sectionOpen("today"), false);
	assert.equal(p.store.sectionOpen("today", "automations"), true, "the same key in another lens is another section");
	assert.equal(p.store.sectionOpen("agent:scout", "automations"), false);
	assert.equal(p.store.sectionOpen("agent:scout"), true);
	p.store.setGroupBy("none");
	p.store.setGroupBy("time");
	assert.equal(p.store.sectionOpen("today"), false, "a section stays folded across a change of group-by");
	p.store.toggleSection("today");
	assert.equal(p.store.sectionOpen("today"), true);

	// An agent's line folded, and how the list is grouped, are still so when the page is loaded again.
	p.store.toggleSection("agent:scout");
	p.store.setGroupBy("folder");
	const again = await p.reload();
	assert.equal(again.store.sectionOpen("agent:scout"), false, "the fold is kept");
	assert.equal(again.store.sectionOpen("agent:main"), true);
	assert.equal(again.store.groupBy(), "folder", "the grouping is kept");

	// An agent renamed keeps its fold.
	again.store.setGroupBy("agent");
	assert.equal(await again.store.renameAgent("scout", "finder"), true);
	assert.equal(again.store.sectionOpen("agent:finder"), false);
});

test("a new conversation in a project is a new one beside those already working in its folder", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-lens-new-in-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

	await p.store.openFolder(dir, "scout");
	const first = p.tab();
	await p.store.openFolder(dir, "scout");
	assert.equal(p.tab().key, first.key, "opening the folder again goes to the conversation that works there");
	await p.store.openFolder(dir, "scout", false, true);
	const second = p.tab();
	assert.notEqual(second.key, first.key);
	assert.equal(second.agent, "scout");
	await p.until(() => second.folder !== undefined, "the new conversation's folder");
	assert.equal(second.folder, first.folder, "in the same folder");
});

test("allEntries aggregates across agents and projects() groups folders and named worktrees", worktrees, async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());

	const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-lens-repo-")));
	t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
	fs.writeFileSync(path.join(repo, "README.md"), "# repo\n");
	const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@pine.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: repo, stdio: "ignore" });
	git("init", "-b", "main");
	git("add", ".");
	git("commit", "-m", "init");

	await p.store.openFolder(repo, "scout");
	const tab = p.tab();
	await p.store.submit(tab, "hello in repo");
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "answer in repo");

	await p.store.openFolder(repo, "main", "dark-mode");
	const wtTab = p.tab();
	await p.store.submit(wtTab, "hello in worktree");
	await p.until(() => p.answers(wtTab).length === 1 && !wtTab.busy, "answer in worktree");

	await p.store.refreshConversations();
	const entries = p.store.allEntries();
	assert.ok(entries.some((e) => e.agent === "scout" && e.c.session === tab.session));
	assert.ok(entries.some((e) => e.agent === "main" && e.c.session === wtTab.session));

	const grouped = projects(entries);
	const proj = grouped.find((g) => g.folder === repo);
	assert.ok(proj, `expected project for ${repo}`);
	assert.equal(proj.entries.length, 1);
	assert.equal(proj.worktrees.length, 1);
	assert.equal(proj.worktrees[0].branch, "pine/dark-mode");

	// Pinning the worktree persists its key cleanly.
	const wtKey = worktreeKey(proj.worktrees[0].path);
	p.store.toggleLensPin(wtKey);
	assert.ok(p.store.lensPins.has(wtKey));
});

test("the agent scope is shared across every lens, follows an agent renamed, and loses one removed here or elsewhere", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT, spare: {}, extra: {} } });
	t.after(() => p.close());

	p.store.setScope(["scout"]);
	p.store.toggleScope("spare");
	p.store.toggleScope("extra");
	assert.deepEqual(p.store.scope, ["scout", "spare", "extra"]);
	for (const lens of ["all", "automations"] as const) {
		p.store.setLens(lens);
		assert.deepEqual(p.store.scopedAgents().map((a) => a.id), ["scout", "spare", "extra"], `${lens} shows the same picked agents`);
	}
	p.store.setLens("all");

	const dirMain = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-lens-main-")));
	const dirScout = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-lens-scout-")));
	t.after(() => fs.rmSync(dirMain, { recursive: true, force: true }));
	t.after(() => fs.rmSync(dirScout, { recursive: true, force: true }));
	await p.store.openFolder(dirMain, "main");
	await p.store.openFolder(dirScout, "scout");
	// A tab of another agent came to the front, and the side bar followed it: back to the three picked.
	p.store.setScope(["scout", "spare", "extra"]);
	assert.deepEqual(p.store.folderView().projects.map((proj) => proj.folder), [dirScout], "by folder, only the folders of the agents shown");

	const schedules = [{ name: "main-job", scope: "main", when: "every 1h", topic: "schedule/main-job" }, { name: "scout-job", scope: "scout", when: "every 1h", topic: "schedule/scout-job" }];
	assert.deepEqual(p.store.automationSections({ sources: [], schedules, routes: [] }).sections.flatMap((s) => s.items.map((x) => (x.kind === "schedule" ? x.schedule.name : ""))), ["scout-job"], "Automations filters by the same shared scope");

	assert.equal(await p.store.renameAgent("scout", "finder"), true);
	assert.deepEqual(p.store.scope, ["finder", "spare", "extra"]);

	const removed = p.store.removeAgent("spare");
	await p.until(() => p.store.picker && !p.store.picker.loading, "the question of how to remove it");
	p.store.picker!.done("erase");
	assert.equal(await removed, true);
	assert.deepEqual(p.store.scope, ["finder", "extra"]);

	// Removed elsewhere (CLI, another UI, the main agent): refreshAgents drops it from the scope too.
	await p.call("POST", "/agents/extra/erase", { agent: "extra", keepFiles: false });
	await p.store.refreshAgents();
	assert.deepEqual(p.store.scope, ["finder"]);
	assert.equal(p.store.soleAgent()?.id, "finder");

	p.store.toggleScope("finder");
	assert.deepEqual(p.store.scope, [], "taking the last one out shows all agents again");
	assert.deepEqual(p.store.scopedAgents().map((a) => a.id), ["main", "finder"], "all agents: main first, then by name");
});

test("the list is by agent whatever the scope until the owner chooses, and the choice then sticks", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());

	assert.equal(p.store.groupBy(), "agent", "every agent with its conversations, as a window starts");
	assert.equal(p.store.rowShowsAgent(), false, "under an agent's line, rows do not repeat it");
	p.store.setScope(["scout"]);
	assert.equal(p.store.groupBy(), "agent");
	p.store.setGroupBy("folder");
	assert.equal(p.store.rowShowsAgent(), false, "one agent shown: rows do not repeat it");
	p.store.setScope([]);
	assert.equal(p.store.groupBy(), "folder", "a change of scope never overrides the choice");
	assert.equal(p.store.rowShowsAgent(), true, "by folder across agents, a row says whose it is");
	p.store.setGroupBy("kind");
	assert.equal(p.store.lensViews.all.group, "folder", "a mode the lens does not have is not taken");

	p.store.setGroupBy("agent", "automations");
	p.store.setScope(["scout"]);
	assert.equal(p.store.groupBy("automations"), "kind");
	p.store.toggleScope("main");
	assert.equal(p.store.groupBy("automations"), "agent", "the choice returns when the scope widens");
});

test("an agent is renamed and colored on its own line where the list has one, and at the picker where it has none", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	await p.store.refreshConversations();

	assert.equal(p.store.agentLineShown("scout"), true, "by agent, with every agent shown");
	p.store.editAgent("scout", "rename");
	assert.deepEqual(p.store.editingAgent, { id: "scout", what: "rename" });
	p.store.doneEditingAgent();
	assert.equal(p.store.editingAgent, undefined);

	p.store.setGroupBy("time");
	assert.equal(p.store.agentLineShown("scout"), false, "by time there are no agents' lines");
	p.store.setGroupBy("agent");
	p.store.setScope(["scout"]);
	assert.equal(p.store.agentLineShown("scout"), false, "shown alone, the picker is its line");
	p.store.setScope([]);
	p.store.toggleLensFilter("pinned");
	assert.equal(p.store.agentLineShown("scout"), false, "the filters left it no section");
	p.store.clearLensFilters();
	p.store.setLens("automations");
	assert.equal(p.store.agentLineShown("scout"), false, "another lens");
});

test("Conversations lists the agents in scope, by agent with each one's own list and groups, and its filters", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	await p.store.newConversation("scout");
	const tab = p.tab();
	await p.store.submit(tab, "hello scout");
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
	await p.store.refreshConversations();

	const keysOf = () => p.store.conversationSections().flatMap((s) => ("entries" in s ? s.entries.map((e) => `${e.agent}:${e.c.session}`) : []));
	p.store.setGroupBy("time");
	assert.ok(keysOf().includes(`scout:${tab.session}`));
	p.store.setScope(["main"]);
	assert.ok(!keysOf().some((k) => k.startsWith("scout:")), "scout is out of scope");

	p.store.setScope(["scout", "main"]);
	p.store.setGroupBy("agent");
	assert.deepEqual(p.store.conversationSections().map((s) => s.key), ["agent:scout", "agent:main"], "in scope order");
	const scout = p.store.agentBody("scout");
	assert.deepEqual([scout.head.map((r) => r.c.session), scout.rest.map((r) => r.c.session)], [["main"], [tab.session]]);

	p.store.toggleLensFilter("pinned");
	assert.deepEqual(p.store.conversationSections(), [], "nothing is pinned");
	assert.deepEqual(p.store.lensEmpty(), { empty: true, unfilteredEmpty: false }, "empty only because of the filter");
	await p.store.pin({ agent: "scout", session: tab.session }, true);
	await p.store.refreshConversations("scout");
	assert.deepEqual(p.store.pinnedEntries().map((e) => `${e.agent}:${e.c.session}`), [`scout:${tab.session}`], "what is pinned is in the Pinned section");
	assert.deepEqual(p.store.conversationSections().map((s) => s.key), ["agent:scout"], "and under its agent as before");
	assert.deepEqual(p.store.lensEmpty(), { empty: false, unfilteredEmpty: false });
	p.store.clearLensFilters();
	await p.store.pin({ agent: "scout", session: tab.session }, false);
	await p.store.refreshConversations("scout");
	p.store.setGroupBy("folder");
	assert.deepEqual(p.store.folderView().projects, []);
	assert.ok(p.store.folderView().loose.some((e) => e.agent === "scout" && e.c.session === tab.session), "by folder, what works in no folder is listed after the folders");
	assert.deepEqual(p.store.lensEmpty(), { empty: false, unfilteredEmpty: false });
	p.store.setGroupBy("agent");
	await p.store.pin({ agent: "scout", session: tab.session }, true);
	await p.store.refreshConversations("scout");
	p.store.toggleLensFilter("pinned");
	// What the filter menu counts: each filter on its own, in the lens's scope.
	assert.equal(p.store.filterCounts().pinned, 1);
	p.store.setScope(["main"]);
	assert.equal(p.store.filterCounts().pinned, 0, "scout's pinned conversation is out of scope");
	assert.deepEqual(Object.keys(p.store.filterCounts("automations", { sources: [], schedules: [], routes: [] })), ["errors"]);
	p.store.clearLensFilters();
	assert.deepEqual(p.store.lensViews.all.filters, []);
	p.store.toggleLensFilter("errors");
	assert.deepEqual(p.store.lensViews.all.filters, [], "a filter of another lens is not taken");
});

test("the side bar comes back as it was left: the agents shown, the filters, the order, the grouping and the lens", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT, spare: {} } });
	t.after(() => p.close());

	assert.equal(p.store.viewAtDefault(), true);
	p.store.setScope(["scout", "spare"]);
	p.store.toggleLensFilter("unread");
	p.store.setSort({ by: "name" });
	p.store.setSort({ up: true });
	p.store.setGroupBy("time");
	p.store.toggleLensFilter("errors", "automations");
	p.store.setLens("automations");
	assert.equal(p.store.viewAtDefault("all"), false);

	const again = await p.reload();
	assert.equal(again.store.lens, "automations");
	assert.deepEqual(again.store.scope, ["scout", "spare"]);
	assert.deepEqual(again.store.lensViews.all, { group: "time", sort: { by: "name", up: true }, filters: ["unread"] });
	assert.deepEqual(again.store.lensViews.automations.filters, ["errors"]);

	// An agent that is gone when the window comes back is not shown, and the others still are.
	await again.call("POST", "/agents/spare/erase", { agent: "spare", keepFiles: false });
	const later = await again.reload();
	assert.deepEqual(later.store.scope, ["scout"]);

	// Reset to defaults puts the list back, and leaves the agents shown.
	later.store.resetView("all");
	assert.equal(later.store.viewAtDefault("all"), true);
	assert.deepEqual([later.store.groupBy("all"), later.store.sort(), later.store.lensViews.all.filters], ["agent", { by: "last", up: false }, []]);
	assert.deepEqual(later.store.scope, ["scout"]);
});

test("an agent with only its own conversation is one line, until it has a second conversation or a group", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	await p.store.refreshConversations();

	assert.equal(p.store.soleConversation("scout")?.session, "main");
	// A filter that hides it changes whether the line shows, not what the agent is.
	p.store.toggleLensFilter("working");
	assert.equal(p.store.soleConversation("scout")?.session, "main");
	p.store.clearLensFilters();

	await p.store.newConversation("scout");
	assert.equal(p.store.soleConversation("scout"), undefined, "a second conversation, open in a tab: its line folds again");
	assert.equal(p.store.soleConversation("main")?.session, "main");
});

test("an agent nothing was said to yet is never without a conversation: shown alone, its own one is listed in every grouping", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	await p.store.refreshConversations();
	p.store.setScope(["scout"]);

	const listed = (): string[] => {
		const view = p.store.groupBy() === "folder" ? p.store.folderView() : undefined;
		if (view) return [...view.projects.flatMap((x) => x.entries), ...view.loose].map((e) => `${e.agent}:${e.c.session}`);
		return p.store.conversationSections().flatMap((s) => ("agent" in s ? [...s.body.head, ...s.body.groups.flatMap((g) => g.rows), ...s.body.rest].map((r) => `${s.agent}:${r.c.session}`) : s.entries.map((e) => `${e.agent}:${e.c.session}`)));
	};
	for (const group of ["agent", "folder", "time", "none"] as const) {
		p.store.setGroupBy(group);
		assert.deepEqual(listed(), ["scout:main"], `grouped by ${group}`);
		assert.equal(p.store.lensEmpty().empty, false, `grouped by ${group}, the list is not empty`);
	}
	p.store.setGroupBy("time");
	assert.deepEqual(p.store.conversationSections().map((s) => s.key), ["never"], "by time it has no day yet");
});

test("what is pinned is one section above the list in every grouping, and stays where it belongs in the list below", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	const talk = async (words: string) => {
		await p.store.newConversation("scout");
		const tab = p.tab();
		await p.store.submit(tab, words);
		await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
		return tab.session;
	};
	const kept = await talk("keep this one");
	const loose = await talk("and this one not");
	await p.store.pin({ agent: "scout", session: kept }, true);
	await p.store.refreshConversations();

	const below = (): string[] => {
		const view = p.store.groupBy() === "folder" ? p.store.folderView() : undefined;
		if (view) return [...view.projects.flatMap((x) => x.entries), ...view.loose].map((e) => e.c.session);
		return p.store.conversationSections().flatMap((s) => ("agent" in s ? [...s.body.head, ...s.body.groups.flatMap((g) => g.rows), ...s.body.rest].map((r) => r.c.session) : s.entries.map((e) => e.c.session)));
	};
	for (const group of ["agent", "folder", "time", "none"] as const) {
		p.store.setGroupBy(group);
		assert.deepEqual(p.store.pinnedEntries().map((e) => `${e.agent}:${e.c.session}`), [`scout:${kept}`], `Pinned, grouped by ${group}`);
		assert.ok(below().includes(loose) && below().includes(kept), `grouped by ${group}, the list below is complete: pinning takes a conversation from nowhere`);
	}

	// It follows the agents shown and the filters, like the list.
	p.store.setScope(["main"]);
	assert.deepEqual(p.store.pinnedEntries(), []);
	p.store.setScope([]);
	p.store.toggleLensFilter("working");
	assert.deepEqual(p.store.pinnedEntries(), [], "nothing pinned is at work");
	p.store.clearLensFilters();
	await p.store.pin({ agent: "scout", session: kept }, false);
	await p.store.refreshConversations("scout");
	assert.deepEqual(p.store.pinnedEntries(), []);
	assert.ok(below().includes(kept), "unpinned, it is in the list as before");
});

test("a folder is given a name of the owner's in the side bar, kept with the window, and takes its own back", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const dir = "/dev/some-long-folder-name";
	assert.equal(p.store.projectName(dir), "some-long-folder-name");
	p.store.nameProject(dir, "  Site  ");
	assert.equal(p.store.projectName(dir), "Site");
	assert.deepEqual(JSON.parse(localStorage.getItem("pine.projectNames") ?? "{}"), { [dir]: "Site" });
	const again = await p.reload();
	assert.equal(again.store.projectName(dir), "Site", "a page loaded again still calls it so");
	again.store.nameProject(dir, "some-long-folder-name");
	assert.equal(again.store.projectNames.has(dir), false, "its own name is no name given");
	again.store.nameProject(dir, "Site");
	again.store.nameProject(dir);
	assert.equal(again.store.projectName(dir), "some-long-folder-name");
});

test("a tab brought to the front is shown in the side bar: its agent is shown, and what holds its row is unfolded", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT, spare: {} } });
	t.after(() => p.close());
	await p.store.newConversation("scout");
	const scoutTab = p.tab();
	await p.store.openTab("main", "main");
	const mainTab = p.tab();
	await p.store.refreshConversations();

	// One agent shown, and a tab of another comes to the front: that agent is the one shown.
	p.store.setScope(["main"]);
	p.store.activate(scoutTab);
	assert.deepEqual(p.store.scope, ["scout"]);
	assert.deepEqual([p.store.revealed?.agent, p.store.revealed?.session], ["scout", scoutTab.session]);

	// Several shown, the tab's agent not among them: it joins them.
	p.store.setScope(["main", "spare"]);
	p.store.activate(scoutTab);
	assert.deepEqual(p.store.scope, ["main", "spare", "scout"]);

	// All agents: nothing to change, and its agent's folded line is unfolded.
	p.store.setScope([]);
	p.store.activate(mainTab);
	p.store.toggleSection("agent:scout");
	assert.equal(p.store.sectionOpen("agent:scout"), false);
	const before = p.store.revealed?.n ?? 0;
	p.store.activate(scoutTab);
	assert.deepEqual(p.store.scope, []);
	assert.equal(p.store.sectionOpen("agent:scout"), true);
	assert.equal(p.store.revealed?.n, before + 1, "asked again, shown again");

	// By time, its day is unfolded; a filter the owner set stays.
	p.store.setGroupBy("time");
	p.store.activate(mainTab);
	p.store.toggleSection("today");
	p.store.toggleLensFilter("pinned");
	p.store.activate(scoutTab);
	assert.equal(p.store.sectionOpen("today"), true);
	assert.deepEqual(p.store.lensViews.all.filters, ["pinned"]);

	// A row of the side bar that opens its conversation moves nothing: the owner is on it.
	p.store.clearLensFilters();
	p.store.setScope(["scout"]);
	const asked = p.store.revealed?.n;
	await p.store.openFromSidebar("main", "main");
	assert.equal(p.tab(), mainTab);
	assert.deepEqual([p.store.scope, p.store.revealed?.n], [["scout"], asked]);
});

test("several conversations are selected and removed, pinned or moved at once; an agent's own conversation is started over where the others are removed", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	const talk = async (agent: string, words: string) => {
		await p.store.newConversation(agent);
		const tab = p.tab();
		await p.store.submit(tab, words);
		await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
		return tab.session;
	};
	const a = await talk("scout", "one");
	const b = await talk("scout", "two");
	const c = await talk("scout", "three");
	const m = await talk("main", "of another agent");
	await p.store.refreshConversations();
	const sessions = (agent: string) => (p.store.conversations.get(agent) ?? []).map((x) => x.session);
	const order = [`scout:main`, `scout:${a}`, `scout:${b}`, `scout:${c}`, `main:main`, `main:${m}`];

	p.store.toggleSelected("scout", "main");
	assert.equal(p.store.selected.size, 1, "an agent's own conversation can be selected too");
	p.store.clearSelection();
	p.store.toggleSelected("scout", a);
	p.store.selectTo("scout", c, order);
	assert.deepEqual([...p.store.selected].sort(), [`scout:${a}`, `scout:${b}`, `scout:${c}`].sort(), "a range, from the row selected first");
	p.store.toggleSelected("scout", b);
	assert.deepEqual([...p.store.selected].sort(), [`scout:${a}`, `scout:${c}`].sort());
	assert.equal(p.store.selectedAgent(), "scout");

	// As in an editor's file list: a plain click on a row, then a click with Shift on another, selects all between.
	p.store.clearSelection({ agent: "scout", session: c });
	assert.equal(p.store.selected.size, 0);
	p.store.selectTo("scout", a, order);
	assert.deepEqual([...p.store.selected].sort(), [`scout:${a}`, `scout:${b}`, `scout:${c}`].sort(), "from the row clicked to the row clicked with Shift, either way round");
	p.store.selectTo("scout", b, order);
	assert.deepEqual([...p.store.selected].sort(), [`scout:${b}`, `scout:${c}`].sort(), "again with Shift: from the same row, and the range takes the selection's place");
	// With no row clicked before, the range starts at the conversation in front.
	p.store.clearSelection();
	await p.store.openTab("scout", a);
	p.store.selectTo("scout", c, order);
	assert.deepEqual([...p.store.selected].sort(), [`scout:${a}`, `scout:${b}`, `scout:${c}`].sort());
	// A range runs over everything between, agents' own conversations too.
	p.store.selectTo("main", m, order);
	assert.ok(p.store.selected.has("main:main") && p.store.selected.has(`main:${m}`) && p.store.selected.has(`scout:${c}`));
	p.store.clearSelection();
	p.store.toggleSelected("scout", a);
	p.store.toggleSelected("scout", c);

	// A drag of a selected row takes the selection; of another row, that row alone.
	assert.deepEqual(p.store.dragged("scout", a).map((h) => h.session).sort(), [a, c].sort());
	assert.deepEqual(p.store.dragged("scout", b).map((h) => h.session), [b]);
	assert.deepEqual(p.store.dragged("scout", "main"), [], "an agent's own conversation is not moved");

	// Dropped on a group: both go there. Dropped on Pinned: both are pinned.
	assert.ok(await p.call("POST", "/agents/scout/groups", { action: "add", name: "Work" }));
	await p.store.moveManyToGroup("scout", [a, c], "Work");
	const groupOf = (session: string) => (p.store.conversations.get("scout") ?? []).find((x) => x.session === session)?.group;
	assert.deepEqual([groupOf(a), groupOf(b), groupOf(c)], ["Work", undefined, "Work"]);
	await p.store.pinSelected();
	await p.until(() => (p.store.conversations.get("scout") ?? []).filter((x) => x.pinned).length === 2, "both pinned");
	assert.equal(p.store.selected.size, 0, "done with, the selection is cleared");

	// Across agents there is no one group, and removing asks once for all.
	p.store.toggleSelected("scout", a);
	p.store.toggleSelected("main", m);
	assert.equal(p.store.selectedAgent(), undefined);
	const removing = p.store.removeSelected();
	await p.until(() => p.store.picker && !p.store.picker.loading, "the one question");
	p.store.picker!.done("yes");
	await removing;
	await p.until(() => !sessions("scout").includes(a) && !sessions("main").includes(m), "both gone");
	assert.ok(sessions("scout").includes(b) && sessions("scout").includes(c), "the others stay");
	assert.equal(p.store.selected.size, 0);

	// An agent's own conversation among them is not removed but started over: the agent is never without it.
	const mainTab = p.store.tabs.find((t) => t.kind === "chat" && t.agent === "scout" && t.session === "main");
	await p.store.openTab("scout", "main");
	const own = p.tab();
	await p.store.submit(own, "something to forget");
	await p.until(() => p.answers(own).length === 1 && !own.busy, "the answer in scout's own conversation");
	await p.store.refreshConversations("scout");
	assert.ok(((p.store.conversations.get("scout") ?? []).find((x) => x.session === "main")?.tasks ?? 0) > 0);
	p.store.toggleSelected("scout", "main");
	p.store.toggleSelected("scout", b);
	const both = p.store.removeSelected();
	await p.until(() => p.store.picker && !p.store.picker.loading, "the one question");
	p.store.picker!.done("yes");
	await both;
	await p.until(() => !sessions("scout").includes(b), "the other one gone");
	await p.store.refreshConversations("scout");
	assert.equal((p.store.conversations.get("scout") ?? []).find((x) => x.session === "main")?.tasks ?? 0, 0, "scout's own conversation is fresh");
	assert.equal(p.answers(own).length, 0, "and the tab that shows it is empty");
	assert.ok(mainTab === undefined || mainTab === own);
	assert.deepEqual(p.store.dragged("scout", "main"), [], "it is still not moved");

	// What is selected is what is listed: another set of agents, another lens or a filter forgets it.
	p.store.toggleSelected("scout", c);
	p.store.setScope(["main"]);
	assert.equal(p.store.selected.size, 0);
});

test("a conversation is handed to another agent after one yes: its tab goes on under that agent, and an agent's own conversation stays", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	await p.store.newConversation("scout");
	const tab = p.tab();
	await p.store.submit(tab, "hand this on");
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
	await p.store.refreshConversations();
	const session = tab.session;
	const of = (agent: string) => (p.store.conversations.get(agent) ?? []).map((x) => x.session);

	// Asked first, and a no moves nothing.
	const no = p.store.moveToAgent([{ agent: "scout", session }], "main");
	await p.until(() => p.store.picker && !p.store.picker.loading, "the question");
	assert.match(p.store.picker!.title, /to main\? main will read all/);
	p.store.picker!.done("no");
	await no;
	assert.ok(of("scout").includes(session) && !of("main").includes(session));

	const yes = p.store.moveToAgent([{ agent: "scout", session }, { agent: "scout", session: "main" }], "main");
	await p.until(() => p.store.picker && !p.store.picker.loading, "the question");
	p.store.picker!.done("yes");
	await yes;
	assert.ok(!of("scout").includes(session) && of("main").includes(session), "it is main's now");
	assert.equal(p.store.titleOf("main", session), "hand this on", "and is called what it was called");
	assert.ok(of("scout").includes("main") || p.store.soleConversation("scout")?.session === "main", "scout's own conversation stays");
	assert.deepEqual([p.tab().agent, p.tab().session], ["main", session], "the tab in front shows it under the other agent");
	assert.ok(!p.store.tabs.some((x) => x.kind === "chat" && x.agent === "scout" && x.session === session));

	// With this agent already, or an agent's own: nothing is asked and nothing moves.
	await p.store.moveToAgent([{ agent: "main", session }, { agent: "scout", session: "main" }], "main");
	assert.equal(p.store.picker, undefined);
});

test("an agent that waits for an approval is in the activity as needing the owner, except where it is the one agent in scope", async (t) => {
	const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } }, scout: SCOUT } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.submit(tab, mockMsg([{ tools: [{ name: "bash", args: { command: "echo asked" } }] }, { text: "done" }], "run it "));
	await p.until(() => p.store.asking !== undefined, "the approval to be asked");
	assert.deepEqual(p.store.activity(), [["main", "waits"]].map(([id, standing]) => ({ agent: p.store.agent(id)!, standing })));
	assert.deepEqual(p.store.agentsActivityFirst().map((a) => a.id), ["main", "scout"]);
	p.store.setScope(["main"]);
	assert.deepEqual(p.store.activity(), [], "the agent shown alone is not repeated");
	// A click on it opens the conversation that waits, and the side bar follows the tab that came to the front.
	await p.store.openEvents();
	p.store.setScope(["scout"]);
	await p.store.openCalling("main");
	assert.equal(p.tab().key, tab.key);
	assert.deepEqual(p.store.scope, ["main"]);
	await p.store.decide(p.store.asking!, false);
	await p.until(() => !tab.busy, "the turn to end");
	assert.deepEqual(p.store.activity(), []);
});

test("entriesStanding picks the weightiest standing across entries of different agents", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	await p.call("POST", "/agents/scout/prompt", { prompt: mockMsg([{ text: "quiet" }], "Q "), session: "quiet" });
	await p.until(() => p.store.standing("scout") === "unread", "scout unread");
	await p.store.refreshConversations();
	const entries = p.store.allEntries();
	assert.equal(p.store.entriesStanding(entries), "unread");
	p.h.mock.state.failNext.push({ status: 400, body: { error: { message: "boom" } } });
	await p.call("POST", "/agents/main/prompt", { prompt: "fail", session: "broken" });
	await p.until(() => p.store.standing("main", ["broken"]) === "failed", "main broken failed");
	await p.store.refreshConversations();
	assert.equal(p.store.entriesStanding(p.store.allEntries()), "failed");
});
