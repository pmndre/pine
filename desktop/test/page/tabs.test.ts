// Core tab contracts without a window: pending-approval close protection, draft/pin persistence,
// and read-only sub-agent task tabs (test/support/page.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import type { Tab } from "../../src/model.ts";
import { openPage, type Page } from "../support/page.ts";

const call = (name: string, args: Record<string, unknown>) => ({ name, args });
const say = (word: string, answer: string) => mockMsg([{ text: answer }], `${word} `);

async function fresh(p: Page): Promise<Tab> {
	const had = p.store.tabs.length;
	await p.until(async () => (await p.store.newConversation(), p.store.tabs.length > had), "a new conversation's tab");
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

test("tabs preserve drafts on close, persist pins and open tabs across reload, and refuse pinning main", async (t) => {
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

	// Non-main conversation can be pinned and unpinned; main cannot.
	const pinned = async () => ((await p.call("GET", "/agents/main/sessions")) as Array<{ session: string; pinned: boolean }>).find((c) => c.session === reopened.session)?.pinned;
	await p.store.pin(reopened, true);
	assert.equal(await pinned(), true);
	await p.store.command("pin");
	assert.equal(await pinned(), false);
	await p.store.pin(main, true);
	assert.ok(!p.store.pins.has(main.key));

	// Open tabs and active selection persist across reload.
	await p.store.openTab("scout", "main");
	p.store.activate(reopened);
	const keys = p.store.tabs.map((x) => x.key);
	await p.until(async () => ((await p.call("GET", "/ui/tabs")) as { active: number }).active === 1, "active tab persisted");
	p = await p.reload();
	assert.deepEqual(p.store.tabs.map((x) => x.key), keys);
	assert.equal(p.tab().key, reopened.key);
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
