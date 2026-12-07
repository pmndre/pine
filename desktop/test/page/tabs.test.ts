// Core tab contracts without a window: pending-approval close protection, draft/pin persistence,
// and read-only sub-agent task tabs (test/support/page.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import type { Tab } from "../../src/model.ts";
import { openPage, type Page } from "../support/page.ts";

const call = (name: string, args: Record<string, unknown>) => ({ name, args });
const say = (word: string, answer: string) => mockMsg([{ text: answer }], `${word} `);

async function fresh(p: Page): Promise<Tab> {
	const had = p.store.tabs.length;
	await p.until(async () => (await p.store.openDraft({ reuse: false }), p.store.tabs.length > had), "a new conversation's tab");
	return p.tab();
}

async function waiting(p: Page, tab: Tab, command: string): Promise<string> {
	await p.store.submit(tab, mockMsg([{ tools: [call("bash", { command })] }, { text: "ran it" }], "ask first "));
	await p.until(() => tab.approvals.size === 1, "approval requested");
	const id = [...tab.approvals.keys()][0];
	if (p.store.asking === id) p.store.closeAsking();
	assert.ok(p.store.waits(tab));
	return id;
}

test("pending-approval tab protection: bulk close preserves it, single close hands approval over, and last tab cannot close until decided", async (t) => {
	const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } } } });
	t.after(() => p.close());
	const main = p.tab();
	const asks = await fresh(p);
	const other = await fresh(p);

	// Bulk close leaves a tab waiting for approval open.
	const id1 = await waiting(p, asks, "echo keep-open");
	p.store.closeTabs("others", other);
	assert.deepEqual(p.store.tabs, [asks, other]);
	assert.ok(!p.store.tabs.includes(main));
	assert.ok(p.store.waits(asks));

	// Closing the waiting tab individually hands its open approval to a remaining tab where it can be approved.
	p.store.closeTab(asks);
	assert.deepEqual(p.store.tabs, [other]);
	await p.until(() => other.approvals.has(id1), "approval handed to remaining tab");
	assert.equal(p.store.ownAsk(other, other.approvals.get(id1)!.req), false);
	await p.store.decide(id1, true);
	await p.until(() => !p.store.waits(other), "approval settled");
	await p.until(
		async () => ((await p.call("GET", "/tasks?agent=main&limit=20")) as Array<{ session: string; status: string; result?: string }>).some((x) => x.session === asks.session && x.status === "done" && x.result === "ran it"),
		"closed tab conversation finished after approval",
	);

	// The last tab cannot be closed while waiting for an approval until decided.
	const id2 = await waiting(p, other, "echo last");
	p.store.closeTab(other);
	assert.deepEqual(p.store.tabs, [other]);
	p.store.closeTabs("all");
	assert.deepEqual(p.store.tabs, [other]);
	await p.store.decide(id2, false);
	await p.until(() => !p.store.waits(other), "denial settled");
	p.store.closeTab(other);
	assert.deepEqual(p.store.tabs, []);
});

test("tabs preserve drafts on close and persist pins (including main) and open tabs across reload", async (t) => {
	let p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());
	const main = p.tab();
	const tab = await fresh(p);
	await p.store.submit(tab, say("KEEP", "kept answer"));
	await p.until(() => p.answers(tab).includes("kept answer") && !tab.busy, "reply");

	// Draft survives closing and reopening the tab.
	tab.draft = "unsent draft";
	p.store.closeTab(tab);
	await p.store.openTab("main", tab.session);
	const reopened = p.tab();
	assert.equal(reopened.draft, "unsent draft");

	// Conversations, including main, can be pinned and unpinned.
	const pinned = async (session: string) => ((await p.call("GET", "/agents/main/sessions")) as Array<{ session: string; pinned: boolean }>).find((c) => c.session === session)?.pinned;
	await p.store.pin(reopened, true);
	assert.equal(await pinned(reopened.session), true);
	await p.store.command("pin");
	assert.equal(await pinned(reopened.session), false);
	await p.store.pin(main, true);
	assert.ok(p.store.pins.has(main.key));
	assert.equal(await pinned("main"), true);

	// Open tabs, active selection, and main pin persist across reload.
	await p.store.openTab("scout", "main");
	p.store.activate(reopened);
	const keys = p.store.tabs.map((x) => x.key);
	await p.until(async () => ((await p.call("GET", "/ui/tabs")) as { active: number }).active === 1, "active tab persisted");
	p = await p.reload();
	assert.deepEqual(p.store.tabs.map((x) => x.key), keys);
	assert.equal(p.tab().key, reopened.key);
	await p.until(() => p.store.pins.has("main:main"), "main pin persisted across reload");
	await p.until(() => p.tab().loaded, "active tab loaded after reload");
	assert.deepEqual(p.answers(), ["kept answer"]);
});

test("sub-agent work opens in a read-only task tab and missing tasks fail cleanly", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	p.h.mock.state.scripts.child = [{ text: "hi from child" }];
	await p.store.submit(tab, mockMsg([{ tools: [call("subagent", { tasks: ["@@REF:child@@ say hi"] })] }, { text: "parent done" }], "spawn "));
	await p.until(() => p.answers(tab).includes("parent done") && !tab.busy, "parent finished");

	const child = tab.items.flatMap((i) => (i.t === "work" ? i.parts : [])).find((x) => x.p === "child");
	assert.ok(child?.p === "child" && child.status === "done");

	await p.store.openTask(child.task);
	const work = p.tab();
	assert.equal(work.kind, "task");
	assert.equal(work.task, child.task);
	assert.equal(work.loaded, true);
	const text = work.items.map((i) => (i.t === "entry" ? (i.entry.text ?? "") : i.t === "answer" || i.t === "user" ? i.text : "")).join("\n");
	assert.ok(text.includes("hi from child"));

	// Re-opening focuses the same tab; submitting to a task tab is ignored.
	p.store.activate(tab);
	await p.store.openTask(child.task);
	assert.equal(p.store.active, work);
	await p.store.submit(work, "ignored");
	assert.ok(!work.items.some((i) => i.t === "user" && i.text === "ignored"));
	p.store.closeTab(work);

	// Unknown task ID leaves no tab and keeps focus.
	await p.store.openTask(987_654);
	assert.equal(p.store.active, tab);
	assert.ok(!p.store.tabs.some((x) => x.kind === "task"));
});

test("sub-agent tool calls update its child row in place without interleaving into parent work", async (t) => {
	const p = await openPage({ agents: { main: { files: { "needle.txt": "found" } } } });
	t.after(() => p.close());
	const tab = p.tab();

	let release = false;
	p.h.mock.state.scripts.worker = [
		{ tools: [call("read", { path: "needle.txt" })] },
		{ text: "worker done", until: () => release },
	];
	await p.store.submit(tab, mockMsg([{ tools: [call("subagent", { tasks: ["@@REF:worker@@ check needle"] })] }, { text: "parent wrapped" }], "go "));

	const childParts = () => tab.items.flatMap((i) => (i.t === "work" ? i.parts.filter((x) => x.p === "child") : []));
	const toolParts = () => tab.items.flatMap((i) => (i.t === "work" ? i.parts.filter((x) => x.p === "tool") : []));

	// Wait until the child has executed its read tool and is paused before answering.
	await p.until(() => childParts().some((c) => c.status === "run" && c.tools === 1), "live child tool count updated");
	assert.equal(childParts().length, 1, "single child row while running");
	assert.ok(toolParts().every((x) => x.depth === 0), "no child tool calls interleaved into parent work");
	assert.equal(tab.toolCalls, 1, "parent toolCalls counts only parent tools");

	release = true;
	await p.until(() => p.answers(tab).includes("parent wrapped") && !tab.busy, "parent finished");

	const children = childParts();
	assert.equal(children.length, 1, "child row updated in place on completion");
	assert.equal(children[0].status, "done");
	assert.equal(children[0].tools, 1);
	assert.ok(toolParts().every((x) => x.depth === 0), "still no child tool calls in parent work");

	// Child's own task tab still has its tool call and output.
	await p.store.openTask(children[0].task);
	const taskTab = p.tab();
	assert.ok(taskTab.items.some((i) => i.t === "entry" && i.entry.tool === "read"));
});

test("desktop window layout persists split groups, non-chat tabs, active tab, code panel state, and scroll positions across reload", async (t) => {
	let p = await openPage({ agents: { main: {}, scout: {} }, desktopLayout: true });
	t.after(() => p.close());
	const dock = await p.load<typeof import("../../src/dock.ts")>("dock.ts");

	// Open another chat tab plus non-chat tabs and arrange them in a split with the code panel.
	await p.store.openTab("scout", "main");
	p.store.openFiles();
	const filesTab = p.tab();
	await p.store.openEvents();
	p.store.openManual();
	p.store.openSettings("agents", "scout");
	const settingsTab = p.tab();

	// Split the files tab into a second group to the right of the main group, and open the code panel on terminal.
	const mainGroup = dock.groupHolding(p.store.dock, settingsTab.item)!;
	p.store.splitGroup(filesTab.item, mainGroup.id, "right");
	p.store.open("code");
	p.store.setCodeView("terminal");
	p.store.setCodeFile("scout:main", "src/index.ts");
	p.store.setCodeFile("home", "AGENTS.md");
	p.store.activate(settingsTab);

	// Record scroll positions (debounced into windowLayout).
	p.store.setScroll("sidebar", 180);
	p.store.setScroll("chat:scout:main", 420);
	p.store.setScroll("file:scout:main:src/index.ts", 95);
	await p.until(() => p.windowLayout()?.scroll?.["chat:scout:main"] === 420, "debounced scroll persisted");

	const beforeGroups = dock.groupsOf(p.store.dock).length;
	assert.ok(beforeGroups >= 2);
	assert.equal(p.windowLayout()?.activeItem, "settings");
	assert.equal(p.windowLayout()?.codeView, "terminal");
	assert.deepEqual(p.windowLayout()?.settings, { section: "agents", agent: "scout" });

	// Reload and confirm the full desktop layout restores faithfully.
	p = await p.reload();
	const dockAfter = await p.load<typeof import("../../src/dock.ts")>("dock.ts");
	assert.equal(dockAfter.groupsOf(p.store.dock).length, beforeGroups);
	assert.equal(p.tab().kind, "settings");
	assert.equal(p.store.section, "agents");
	assert.equal(p.store.settingsAgent, "scout");
	assert.ok(p.store.tabs.some((x) => x.kind === "files"));
	assert.ok(p.store.tabs.some((x) => x.kind === "events"));
	assert.ok(p.store.tabs.some((x) => x.kind === "manual"));
	assert.ok(p.store.tabs.some((x) => x.kind === "chat" && x.key === "scout:main"));
	assert.equal(p.store.isOpen("code"), true);
	assert.equal(p.store.codeView, "terminal");
	assert.equal(p.store.codeFile("scout:main"), "src/index.ts");
	assert.equal(p.store.codeFile("home"), "AGENTS.md");
	assert.equal(p.store.scrollOf("sidebar"), 180);
	assert.equal(p.store.scrollOf("chat:scout:main"), 420);
	assert.equal(p.store.scrollOf("file:scout:main:src/index.ts"), 95);

	// Renaming an agent migrates its saved open file, scroll positions, and settingsAgent.
	assert.equal(await p.store.renameAgent("scout", "watcher"), true);
	assert.equal(p.store.settingsAgent, "watcher");
	assert.equal(p.store.codeFile("scout:main"), undefined);
	assert.equal(p.store.codeFile("watcher:main"), "src/index.ts");
	assert.equal(p.store.scrollOf("chat:scout:main"), 0);
	assert.equal(p.store.scrollOf("chat:watcher:main"), 420);
	assert.equal(p.store.scrollOf("file:watcher:main:src/index.ts"), 95);
});

test("removing or closing a conversation stays in the current agent scope and returns to the last active tab in that space", async (t) => {
	const p = await openPage({ agents: { main: {}, models: {}, dev: {} } });
	t.after(() => p.close());
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-page-tabs-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

	// Open a models tab first (so another agent's tab sits at the front of the bar), then work in dev's space.
	await p.store.openTab("models", "main");
	const modelsMain = p.tab();
	p.store.closeTab(p.store.tabs.find((x) => x.key === "main:main")!);
	p.store.setScope(["dev"]);

	await p.store.newConversation("dev");
	const devFirst = p.tab();
	await p.store.submit(devFirst, say("FIRST", "one"));
	await p.until(() => p.answers(devFirst).length === 1 && !devFirst.busy, "first dev reply");

	await p.store.newConversation("dev");
	const devSecond = p.tab();
	await p.store.submit(devSecond, say("SECOND", "two"));
	await p.until(() => p.answers(devSecond).length === 1 && !devSecond.busy, "second dev reply");

	// Switch back to devFirst so it is the most recently active tab in dev's space, then open a folder with dev.
	p.store.activate(devFirst);
	assert.deepEqual(p.store.scope, ["dev"]);
	await p.store.openFolder(dir, "dev", false, true);
	const devFolder = p.tab();
	assert.equal(devFolder.agent, "dev");
	assert.deepEqual(p.store.scope, ["dev"]);

	// Removing the folder conversation keeps dev's scope and returns to devFirst (last active in dev's space), not models:main.
	await p.store.removeConversation("dev", devFolder.session);
	assert.deepEqual(p.store.scope, ["dev"]);
	assert.equal(p.store.active, devFirst);

	// Closing a tab in dev's space skips an adjacent tab of another agent and returns to the last active tab in dev's space.
	await p.store.openTab("models", "extra", false);
	p.store.activate(devFirst);
	p.store.activate(devSecond);
	p.store.closeTab(devSecond);
	assert.deepEqual(p.store.scope, ["dev"]);
	assert.equal(p.store.active, devFirst);

	// Removing the last open tab in dev's space falls back to a remaining tab without ripping the sidebar out of dev's scope.
	await p.store.removeConversation("dev", devFirst.session);
	assert.deepEqual(p.store.scope, ["dev"]);
	assert.ok(p.store.active && p.store.active.agent === "models");

	// Explicitly activating another agent's tab still follows it in the sidebar.
	p.store.activate(modelsMain);
	assert.deepEqual(p.store.scope, ["models"]);
});
