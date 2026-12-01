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

	assert.equal(p.store.lens, "all", "Conversations is the lens a window starts on");
	p.store.setLens("automations");
	assert.equal(p.store.lens, "automations");
	assert.equal(localStorage.getItem("pine.lens"), "automations");

	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-lens-proj-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

	p.store.toggleLensPin(projectKey(dir));
	assert.ok(p.store.lensPins.has(projectKey(dir)));
	assert.deepEqual(JSON.parse(localStorage.getItem("pine.lensPins") ?? "[]"), [projectKey(dir)]);

	p.store.toggleSection(projectKey(dir), "projects");
	assert.equal(p.store.sectionOpen(projectKey(dir), "projects"), false);
	p.store.setScope(["scout"], "projects");
	p.store.toggleLensFilter("pinned", "projects");
	p.store.setGroupBy("agent", "projects");
	p.store.sidebar = false;

	p.store.showProject(dir);
	assert.equal(p.store.sidebar, true);
	assert.equal(p.store.lens, "projects");
	assert.deepEqual(p.store.lensViews.projects, { scope: [], group: "agent", filters: [] }, "every project shows, the group-by the owner chose stays");
	assert.equal(p.store.sectionOpen(projectKey(dir), "projects"), true, "the project shown is unfolded");
	assert.equal(p.store.consumeProjectReveal(), dir);
	assert.equal(p.store.consumeProjectReveal(), undefined);

	p.store.toggleLensPin(projectKey(dir));
	assert.equal(p.store.lensPins.has(projectKey(dir)), false);
	assert.deepEqual(JSON.parse(localStorage.getItem("pine.lensPins") ?? "[]"), []);
});

test("a lens's sections are open until folded, each lens its own, in memory only", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());

	assert.equal(p.store.sectionOpen("today"), true, "open by default");
	p.store.toggleSection("today");
	p.store.toggleSection("agent:scout", "automations");
	assert.equal(p.store.sectionOpen("today"), false);
	assert.equal(p.store.sectionOpen("today", "projects"), true, "the same key in another lens is another section");
	assert.equal(p.store.sectionOpen("agent:scout", "automations"), false);
	assert.equal(p.store.sectionOpen("agent:scout"), true);
	p.store.setGroupBy("none");
	p.store.setGroupBy("time");
	assert.equal(p.store.sectionOpen("today"), false, "a section stays folded across a change of group-by");
	p.store.toggleSection("today");
	assert.equal(p.store.sectionOpen("today"), true);

	const folded = [...p.store.folded];
	p.store.toggleSection("yesterday");
	assert.deepEqual([...p.store.folded], folded, "nothing is kept with the window's layout");
	const again = await p.reload();
	assert.equal(again.store.sectionOpen("yesterday"), true, "a page loaded again starts with every section open");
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

test("each lens keeps its own scope, which follows an agent renamed and loses one removed", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT, spare: {} } });
	t.after(() => p.close());

	p.store.setScope(["scout"]);
	p.store.toggleScope("spare");
	p.store.toggleScope("spare", "projects");
	p.store.toggleScope("scout", "automations");
	assert.deepEqual([p.store.lensViews.all.scope, p.store.lensViews.projects.scope, p.store.lensViews.automations.scope], [["scout", "spare"], ["spare"], ["scout"]]);
	assert.deepEqual(p.store.scopedAgents().map((a) => a.id), ["scout", "spare"]);
	p.store.toggleScope("scout", "automations");
	assert.deepEqual(p.store.lensViews.automations.scope, [], "taking the last one out shows all agents again");
	assert.deepEqual(p.store.scopedAgents("automations").map((a) => a.id), ["main", "scout", "spare"], "all agents: main first, then by name");

	assert.equal(await p.store.renameAgent("scout", "finder"), true);
	assert.deepEqual(p.store.lensViews.all.scope, ["finder", "spare"]);

	const removed = p.store.removeAgent("spare");
	await p.until(() => p.store.picker && !p.store.picker.loading, "the question of how to remove it");
	p.store.picker!.done("erase");
	assert.equal(await removed, true);
	assert.deepEqual([p.store.lensViews.all.scope, p.store.lensViews.projects.scope], [["finder"], []]);
	assert.equal(p.store.soleAgent()?.id, "finder");
});

test("the group-by follows the scope until the owner chooses one, which then sticks, and Projects for one agent draws by folder", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());

	assert.equal(p.store.groupBy(), "time");
	assert.equal(p.store.rowShowsAgent(), true);
	p.store.setScope(["scout"]);
	assert.equal(p.store.groupBy(), "agent", "one agent: its own list, with its groups");
	assert.equal(p.store.rowShowsAgent(), false, "one agent in scope: rows do not repeat it");
	p.store.setGroupBy("none");
	p.store.setScope([]);
	assert.equal(p.store.groupBy(), "none");
	p.store.setScope(["main"]);
	assert.equal(p.store.groupBy(), "none", "a change of scope never overrides the choice");

	p.store.setGroupBy("agent", "projects");
	p.store.setScope(["scout"], "projects");
	assert.equal(p.store.groupBy("projects"), "folder");
	p.store.toggleScope("main", "projects");
	assert.equal(p.store.groupBy("projects"), "agent", "the choice returns when the scope widens");
	p.store.setGroupBy("time", "projects");
	assert.equal(p.store.lensViews.projects.group, "agent", "a mode the lens does not have is not taken");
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
	assert.ok(keysOf().includes(`scout:${tab.session}`));
	p.store.setScope(["main"]);
	p.store.setGroupBy("time");
	assert.ok(!keysOf().some((k) => k.startsWith("scout:")), "scout is out of scope");

	p.store.setScope(["scout", "main"]);
	p.store.setGroupBy("agent");
	assert.deepEqual(p.store.conversationSections().map((s) => s.key), ["agent:scout", "agent:main"], "in scope order");
	const scout = p.store.agentBody("scout");
	assert.deepEqual([scout.head.map((r) => r.c.session), scout.rest.map((r) => r.c.session)], [["main"], [tab.session]]);

	p.store.toggleLensFilter("pinned");
	assert.deepEqual(p.store.conversationSections(), [], "nothing is pinned");
	await p.store.pin({ agent: "scout", session: tab.session }, true);
	await p.store.refreshConversations("scout");
	assert.deepEqual(p.store.conversationSections().map((s) => s.key), ["agent:scout"]);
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

test("an agent that waits for an approval is in the activity as needing the owner, except where it is the one agent in scope", async (t) => {
	const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } }, scout: SCOUT } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.submit(tab, mockMsg([{ tools: [{ name: "bash", args: { command: "echo asked" } }] }, { text: "done" }], "run it "));
	await p.until(() => p.store.asking !== undefined, "the approval to be asked");
	assert.deepEqual(p.store.activity("all").map((c) => [c.agent.id, c.standing]), [["main", "waits"]]);
	assert.deepEqual(p.store.agentsActivityFirst().map((a) => a.id), ["main", "scout"]);
	p.store.setScope(["main"]);
	assert.deepEqual(p.store.activity("all"), [], "the agent the lens shows alone is not repeated");
	// A click on it opens the conversation that waits, and leaves every scope as it was.
	await p.store.openEvents();
	p.store.setScope(["scout"], "projects");
	await p.store.openCalling("main");
	assert.equal(p.tab().key, tab.key);
	assert.deepEqual([p.store.lensViews.all.scope, p.store.lensViews.projects.scope], [["main"], ["scout"]]);
	await p.store.decide(p.store.asking!, false);
	await p.until(() => !tab.busy, "the turn to end");
	assert.deepEqual(p.store.activity(), []);
});
