// The window's tabs without a window: closing the others, those to the right or all of them,
// pinning, going from one to the next, a sub-agent's work in a tab of its own, and how the tabs are
// arranged in groups, in a wide window and a narrow one. What is asked is what the store holds and
// what the daemon keeps (test/support/page.ts). Where a group lies and how large it is, is the
// layout's (src/dock.ts, test/dock.test.ts): here only which tabs are together.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { groupHolding, groupsOf } from "../../src/dock.ts";
import type { Tab } from "../../src/model.ts";
import { openPage, type Page } from "../support/page.ts";

const call = (name: string, args: Record<string, unknown>) => ({ name, args });
/** A message that scripts its own answer. `word` is the test's, to find the message by. */
const say = (word: string, answer: string) => mockMsg([{ text: answer }], `${word} `);
/** What the side panel is in the layout (`PANE.code` in src/model.ts). */
const CODE = "@code";

/** A new conversation with the agent in front, as the `+` after the tabs makes one: its tab, which is in front. */
async function fresh(p: Page): Promise<Tab> {
	const had = p.store.tabs.length;
	// (A conversation is named by the millisecond it was started in: one asked for in the same one is that conversation.)
	await p.until(async () => (await p.store.newConversation(), p.store.tabs.length > had), "a new conversation's tab");
	return p.tab();
}

/** Something said in a tab and answered. */
async function said(p: Page, tab: Tab, word: string, answer: string): Promise<void> {
	await p.store.submit(tab, say(word, answer));
	await p.until(() => p.answers(tab).includes(answer) && !tab.busy, `the answer to ${word}`);
}

/** A tab made to wait for the owner: its agent asks to run a command, and the question is put off for later. */
async function waiting(p: Page, tab: Tab, command: string): Promise<string> {
	await p.store.submit(tab, mockMsg([{ tools: [call("bash", { command })] }, { text: "ran it" }], "ask first "));
	await p.until(() => tab.approvals.size === 1, "the approval to be asked");
	const id = [...tab.approvals.keys()][0];
	// Later: the dialog closes, what was asked stays open.
	if (p.store.asking === id) p.store.closeAsking();
	assert.equal(p.store.asking, undefined);
	assert.ok(p.store.waits(tab));
	return id;
}

/** The tabs the window has, as what each shows. */
const keys = (p: Page) => p.store.tabs.map((x) => x.key);
/** The groups of the window in the layout's order, each as what its tabs show (the side panel as "@code"). */
const groups = (p: Page) => groupsOf(p.store.dock).map((g) => g.items.map((i) => p.store.tabOf(i)?.key ?? i));
/** The window made too narrow for groups, or wide again: what the page learns by the media query it asks. */
const resize = (wide: boolean) => {
	(globalThis as any).window.matchMedia = () => ({ matches: wide, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
};

test("closing the tabs to the right of one closes those after it, and closing the others leaves it alone, in front", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const main = p.tab();
	const one = await fresh(p);
	const two = await fresh(p);
	const three = await fresh(p);
	assert.deepEqual(p.store.tabs, [main, one, two, three]);
	// To the right of the second new one: the third goes, and it was the one in front.
	p.store.closeTabs("right", two);
	assert.deepEqual(p.store.tabs, [main, one, two]);
	assert.equal(p.store.active, two, "the tab the others were closed from comes to the front");
	// To the right of the last: nothing.
	p.store.closeTabs("right", two);
	assert.equal(p.store.tabs.length, 3);
	// The others than the first new one: every other tab goes, the main agent's own too.
	p.store.closeTabs("others", one);
	assert.deepEqual(p.store.tabs, [one]);
	assert.equal(p.store.active, one);
	// Closed is the view alone: the daemon keeps one tab, and the main agent's conversation is as it was.
	await p.until(async () => ((await p.call("GET", "/ui/tabs")) as { tabs: unknown[] }).tabs.length === 1, "the daemon to keep the one tab left");
	assert.deepEqual(((await p.call("GET", "/ui/tabs")) as { tabs: unknown[] }).tabs, [{ agent: "main", session: one.session }]);
	await p.store.openTab("main", "main");
	assert.equal(p.tab().key, "main:main");
});

test("a tab that waits for an answer stays open when the others are closed, and the owner is told", async (t) => {
	const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } } } });
	t.after(() => p.close());
	const main = p.tab();
	const asks = await fresh(p);
	const other = await fresh(p);
	p.store.activate(asks);
	await waiting(p, asks, "echo tabs");
	const told = p.toasts.length;
	p.store.closeTabs("others", other);
	assert.deepEqual(p.store.tabs, [asks, other], "main's tab goes, the one that waits stays");
	assert.ok(!p.store.tabs.includes(main));
	assert.equal(p.store.active, other);
	assert.ok(p.store.waits(asks));
	assert.equal(p.toasts.length, told + 1);
	assert.equal(p.toasts.at(-1)?.type, "warning");
	// All of them: the same one stays.
	p.store.closeTabs("all", other);
	assert.deepEqual(p.store.tabs, [asks]);
	assert.equal(p.store.active, asks);
});

test("a tab that waits is closed by itself: what was asked goes to another tab, and is answered there", async (t) => {
	const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } } } });
	t.after(() => p.close());
	const main = p.tab();
	const asks = await fresh(p);
	const id = await waiting(p, asks, "echo moved-with-the-question");
	p.store.closeTab(asks);
	assert.deepEqual(p.store.tabs, [main]);
	await p.until(() => main.approvals.has(id), "what was asked to be shown in the tab that is left");
	const asked = main.approvals.get(id)!;
	assert.equal(asked.state, "open");
	assert.equal(asked.req.tool, "bash");
	assert.ok(asked.req.summary.includes("echo moved-with-the-question"), "the command the test asked for is the one put to the owner");
	assert.ok(p.store.waits(main));
	// It is not this tab's own conversation that asks.
	assert.equal(p.store.ownAsk(main, asked.req), false);
	await p.store.decide(id, true);
	await p.until(() => asked.state === "allowed" && !p.store.waits(main), "the yes to be taken");
	// The conversation went on without its tab.
	await p.until(async () => ((await p.call("GET", `/tasks?agent=main&limit=20`)) as Array<{ session: string; status: string; result?: string }>).some((x) => x.session === asks.session && x.status === "done" && x.result === "ran it"), "the conversation whose tab closed to be answered");
});

test("the last tab is not closed while it waits for an answer", async (t) => {
	const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } } } });
	t.after(() => p.close());
	const tab = p.tab();
	const id = await waiting(p, tab, "echo last");
	const told = p.toasts.length;
	p.store.closeTab(tab);
	assert.deepEqual(p.store.tabs, [tab]);
	assert.equal(p.toasts.length, told + 1);
	assert.equal(p.toasts.at(-1)?.type, "warning");
	p.store.closeTabs("all");
	assert.deepEqual(p.store.tabs, [tab]);
	// Answered, it closes.
	await p.store.decide(id, false);
	await p.until(() => !p.store.waits(tab), "the no to be taken");
	p.store.closeTab(tab);
	assert.deepEqual(p.store.tabs, []);
});

test("closing all tabs closes the last one too: none is in front, and one opens again from there", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await fresh(p);
	assert.equal(p.store.tabs.length, 2);
	p.store.closeTabs("all");
	assert.deepEqual(p.store.tabs, []);
	assert.equal(p.store.active, undefined);
	await p.until(async () => ((await p.call("GET", "/ui/tabs")) as { tabs: unknown[] }).tabs.length === 0, "the daemon to keep no tab");
	await p.store.openTab("main", "main");
	assert.equal(p.tab().key, "main:main");
	assert.equal(p.store.tabs.length, 1);
});

test("a closed tab's conversation keeps what was typed and not sent, and has it again when it opens", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = await fresh(p);
	await said(p, tab, "DRAFT", "there is more to say");
	tab.draft = "not sent yet";
	p.store.closeTab(tab);
	await p.store.openTab("main", tab.session);
	assert.notEqual(p.tab(), tab);
	assert.equal(p.tab().draft, "not sent yet");
	assert.deepEqual(p.answers(), ["there is more to say"]);
});

test("a conversation is pinned and unpinned from its tab, and an agent's main conversation is neither", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const main = p.tab();
	const tab = await fresh(p);
	// A conversation is kept by the daemon once something was said in it.
	await said(p, tab, "KEEP", "kept");
	const pinned = async () => ((await p.call("GET", "/agents/main/sessions")) as Array<{ session: string; pinned: boolean }>).find((c) => c.session === tab.session)?.pinned;
	await p.store.pin(tab, true);
	assert.ok(p.store.pins.has(tab.key));
	assert.equal(await pinned(), true);
	// The menu's one entry, which says which: on a pinned conversation it unpins.
	await p.store.command("pin");
	assert.ok(!p.store.pins.has(tab.key));
	assert.equal(await pinned(), false);
	const told = p.toasts.length;
	await p.store.pin(main, true);
	assert.ok(!p.store.pins.has(main.key));
	assert.equal(p.toasts.length, told + 1, "the owner is told that it always stays");
});

test("the next and the previous tab come to the front in the row's order and around its ends, and a tab by its place", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const main = p.tab();
	const one = await fresh(p);
	const two = await fresh(p);
	p.store.activate(main);
	// From the first tab, the one before it is the last of the row.
	await p.store.command("prev-tab");
	assert.equal(p.store.active, two);
	await p.store.command("next-tab");
	assert.equal(p.store.active, main);
	await p.store.command("next-tab");
	assert.equal(p.store.active, one);
	await p.store.command("tab-3");
	assert.equal(p.store.active, two);
	// A tab that is not a conversation's is one of the row like any other.
	await p.store.command("events");
	assert.equal(p.tab().kind, "events");
	await p.store.command("prev-tab");
	assert.equal(p.store.active, two);
	// By what it shows (a notification's click).
	await p.store.command(`focus:${one.key}`);
	assert.equal(p.store.active, one);
});

test("the tabs that are open, and the one in front, are the ones a page loaded anew opens", async (t) => {
	let p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());
	const tab = await fresh(p);
	await said(p, tab, "STAYS", "open next time");
	await p.store.openTab("scout", "main");
	p.store.activate(tab);
	const were = keys(p);
	assert.deepEqual(were, ["main:main", tab.key, "scout:main"]);
	await p.until(async () => ((await p.call("GET", "/ui/tabs")) as { tabs: unknown[]; active: number }).active === 1, "the daemon to keep which tab is in front");
	p = await p.reload();
	assert.deepEqual(keys(p), were);
	assert.equal(p.tab().key, tab.key);
	await p.until(() => p.tab().loaded, "the conversation in front to be read");
	assert.deepEqual(p.answers(), ["open next time"]);
});

test("a sub-agent's work opens in a tab of its own, which follows what it did and is closed like any other", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	p.h.mock.state.scripts.child = [{ text: "hi from the child" }];
	await p.store.submit(tab, mockMsg([{ tools: [call("subagent", { tasks: ["@@REF:child@@ say hi"] })] }, { text: "the sub-agent answered" }], "ask a helper "));
	await p.until(() => p.answers(tab).includes("the sub-agent answered") && !tab.busy, "the answer after the sub-agent's");
	// The turn's work holds the sub-agent as a line of its own, with how it ended.
	const child = tab.items.flatMap((i) => (i.t === "work" ? i.parts : [])).find((x) => x.p === "child");
	assert.ok(child?.p === "child", "the sub-agent is a part of the turn's work");
	assert.equal(child.status, "done");
	const turn = tab.items.find((i) => i.t === "user")!;
	assert.ok(turn.t === "user" && turn.task !== undefined);
	// A click on that line.
	await p.store.openTask(child.task);
	const work = p.tab();
	assert.equal(work.kind, "task");
	assert.equal(work.task, child.task);
	assert.equal(work.agent, "main");
	assert.equal(work.parent, turn.task, "it says which task started it");
	assert.equal(work.loaded, true);
	assert.equal(work.busy, false);
	const shown = work.items.map((i) => (i.t === "entry" ? (i.entry.text ?? "") : i.t === "answer" || i.t === "user" ? i.text : "")).join("\n");
	assert.ok(shown.includes("say hi"), "what it was given");
	assert.ok(shown.includes("hi from the child"), "what it answered");
	// Asked for again, it is the same tab.
	p.store.activate(tab);
	await p.store.openTask(child.task);
	assert.equal(p.store.active, work);
	assert.equal(p.store.tabs.length, 2);
	// It is no conversation: nothing is sent from it, and it is not among the tabs the daemon keeps.
	await p.store.submit(work, "into the void");
	assert.ok(!work.items.some((i) => i.t === "user" && i.text === "into the void"));
	p.store.closeTab(work);
	assert.deepEqual(p.store.tabs, [tab]);
	assert.equal(p.store.active, tab);
});

test("a task that cannot be read leaves no tab, and the tab it was asked from is in front again", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await fresh(p);
	p.store.activate(tab);
	await p.store.openTask(987_654);
	assert.equal(p.store.tabs.length, 2);
	assert.ok(!p.store.tabs.some((x) => x.kind === "task"));
	assert.equal(p.store.active, tab, "not a neighbour");
	assert.equal(p.toasts.at(-1)?.type, "error");
});

// ---- the arrangement of the window: groups of tabs ------------------------------------------------------------------

test("a tab split off is a group of its own, the side panel another, and a page loaded anew has them arranged as they were", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const main = p.tab();
	const other = await fresh(p);
	await said(p, other, "SPLIT", "beside main");
	assert.deepEqual(groups(p), [[main.key, other.key]]);
	// Split to the right, from the tab's menu or by a drop at the right edge of its group.
	p.store.splitGroup(other.item, groupHolding(p.store.dock, other.item)!.id, "right");
	assert.deepEqual(groups(p), [[main.key], [other.key]]);
	assert.equal(p.store.active, other);
	// Closing the others, or going to the next tab, is of the tab's own group: main's is another.
	assert.deepEqual(p.store.siblings(other), [other]);
	p.store.closeTabs("others", other);
	assert.equal(p.store.tabs.length, 2);
	// The side panel opens as a group at the right of the window, and shows the conversation in front.
	assert.equal(p.store.isOpen("code"), false);
	p.store.toggle("code");
	assert.deepEqual(groups(p), [[main.key], [other.key], [CODE]]);
	assert.ok(p.store.isOpen("code") && p.store.shown("code"));
	assert.equal(p.store.codeTab, other);
	// It follows the conversation that comes to the front, and stays with it when a tab that is none does.
	p.store.activate(main);
	assert.equal(p.store.codeTab, main);
	p.store.openSettings();
	assert.equal(p.tab().kind, "settings");
	assert.equal(p.store.codeTab, main);
	await p.store.command("settings");
	assert.ok(!p.store.tabs.some((x) => x.kind === "settings"), "the same key puts the settings away again");
	// A new tab goes into the group last clicked into.
	p.store.focusGroup(groupHolding(p.store.dock, other.item)!.id);
	assert.equal(p.store.active, other);
	const third = await fresh(p);
	assert.deepEqual(groups(p), [[main.key], [other.key, third.key], [CODE]]);
	p.store.closeTab(third);
	const were = groups(p);
	assert.deepEqual(were, [[main.key], [other.key], [CODE]]);

	p = await p.reload();
	assert.deepEqual(groups(p), were);
	assert.ok(p.store.isOpen("code"));
	// Put into the middle of main's group, the conversation is a tab there again, and its group is gone.
	const back = p.store.tabs.find((x) => x.key === other.key)!;
	const home = p.store.tabs.find((x) => x.key === main.key)!;
	p.store.putInGroup(back.item, groupHolding(p.store.dock, home.item)!.id);
	assert.deepEqual(groups(p), [[main.key, other.key], [CODE]]);
	assert.equal(p.store.active, back);
	// Before another tab of the row, it stands before it.
	p.store.putInGroup(back.item, groupHolding(p.store.dock, home.item)!.id, home.item);
	assert.deepEqual(groups(p), [[other.key, main.key], [CODE]]);
	// The side panel put under the conversations, then away: one group again.
	p.store.splitGroup(CODE, groupHolding(p.store.dock, home.item)!.id, "bottom");
	assert.deepEqual(groups(p), [[other.key, main.key], [CODE]]);
	p.store.toggle("code");
	assert.deepEqual(groups(p), [[other.key, main.key]]);
	assert.equal(p.store.isOpen("code"), false);
});

test("a window too narrow for groups shows one row of all their tabs and the side panel as a sheet, and the groups are as they were when it is wide again", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const main = p.tab();
	const other = await fresh(p);
	p.store.splitGroup(other.item, groupHolding(p.store.dock, other.item)!.id, "right");
	p.store.open("code");
	const arranged = groups(p);
	assert.deepEqual(arranged, [[main.key], [other.key], [CODE]]);
	assert.equal(p.store.sheets, false);
	assert.deepEqual(p.store.siblings(main), [main]);

	resize(false);
	assert.equal(p.store.sheets, true);
	// One row of every tab, in the groups' order; the side panel is no tab of it.
	assert.deepEqual(p.store.siblings(main), [main, other]);
	assert.deepEqual(p.store.ordered, [main, other]);
	// No sheet comes up by itself: the side panel is asked for, and put away again.
	assert.equal(p.store.sheet, undefined);
	assert.equal(p.store.isOpen("code"), false);
	p.store.toggle("code");
	assert.equal(p.store.sheet, "code");
	assert.ok(p.store.isOpen("code") && p.store.shown("code"));
	p.store.toggle("code");
	assert.equal(p.store.sheet, undefined);
	assert.equal(p.store.isOpen("code"), false);
	// The next tab is the next of that one row.
	p.store.activate(main);
	await p.store.command("next-tab");
	assert.equal(p.store.active, other);
	assert.deepEqual(groups(p), arranged, "nothing a narrow window does rearranges the groups");

	resize(true);
	assert.equal(p.store.sheets, false);
	assert.deepEqual(groups(p), arranged);
	assert.ok(p.store.isOpen("code"), "the side panel is beside the conversations again");
	assert.deepEqual(p.store.siblings(main), [main]);
});

test("a page opened in a narrow window has no pane open, and its side panel is a sheet that is never kept", async (t) => {
	let p = await openPage({ agents: { main: {} }, narrow: true });
	t.after(() => p.close());
	assert.equal(p.store.sheets, true);
	assert.equal(p.store.isOpen("code"), false);
	await p.store.command("code-agent");
	assert.equal(p.store.sheet, "code");
	assert.equal(p.store.codeView, "agent");
	// The browser is a part of the side panel: its key shows it there, and again puts the panel away.
	await p.store.command("browser");
	assert.equal(p.store.codeView, "browser");
	assert.ok(p.store.shown("code"));
	await p.store.command("browser");
	assert.equal(p.store.sheet, undefined);
	await p.store.command("code-files");
	assert.equal(p.store.sheet, "code");
	p = await p.reload();
	assert.equal(p.store.sheet, undefined, "a sheet is a matter of the moment");
	assert.equal(p.store.isOpen("code"), false);
});
