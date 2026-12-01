// The side bar without a window: the agents it lists and the one it shows, what an agent calls for,
// and conversations opened, found, renamed and removed. What is asked is what the store holds for
// the side bar to draw, and what the daemon kept (test/support/page.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

/** A message that scripts its own answer. `word` is the test's, to find the message by. */
const say = (word: string, answer: string) => mockMsg([{ text: answer }], `${word} `);
const SCOUT = { agent: { description: "Looks things up on the web" } };

/** The conversations the daemon keeps for an agent, by name. */
const kept = async (p: Page, agent: string): Promise<string[]> => ((await p.call("GET", `/agents/${agent}/sessions`)) as Array<{ session: string }>).map((c) => c.session);

/** The picker the store has open, once it lists its choices: what its dialog shows and answers through. */
async function picker(p: Page) {
	await p.until(() => p.store.picker && !p.store.picker.loading, "a picker to open");
	return p.store.picker!;
}

/** A conversation of an agent's by another hand than the page's, said something in and answered. */
async function elsewhere(p: Page, agent: string, session: string, prompt: string): Promise<void> {
	await p.call("POST", `/agents/${agent}/prompt`, { prompt, session });
	await p.until(async () => ((await p.call("GET", `/tasks?agent=${agent}&limit=50`)) as Array<{ session: string; status: string }>).some((t) => t.session === session && (t.status === "done" || t.status === "failed")), `the run in ${agent}/${session} to end`);
}

test("an agent made elsewhere is listed once the agents are asked for again, and picked it is the one the side bar shows", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	// Another hand makes it (the main agent, a `pine agent add`): asked of the daemon, not through the page.
	await p.call("POST", "/agents", { id: "made-elsewhere", description: "Made outside the app", instructions: "You are made elsewhere." });
	// The page asks which agents there are when its window comes to the front, and now and then.
	await p.store.refreshAgents();
	const made = p.store.agent("made-elsewhere");
	assert.ok(made, "the agent made elsewhere is one of the page's");
	assert.equal(made.description, "Made outside the app");
	assert.equal(made.main, false);
	await p.until(() => p.store.conversations.has("made-elsewhere"), "its conversations to be asked for");
	await p.store.showAgent("made-elsewhere");
	assert.equal(p.store.scopedAgent?.id, "made-elsewhere");
	assert.equal(p.tab().key, "made-elsewhere:main", "its main conversation is in front");
});

test("the side bar shows the agent picked in its switcher, and then the agent of whichever tab comes to the front", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	const main = p.tab();
	assert.equal(p.store.scopedAgent?.id, "main");
	await p.store.showAgent("scout");
	assert.equal(p.store.scopedAgent?.id, "scout");
	const scout = p.tab();
	assert.equal(scout.key, "scout:main", "an agent nothing was said to yet shows its main conversation");
	p.store.activate(main);
	assert.equal(p.store.scopedAgent?.id, "main");
	p.store.activate(scout);
	assert.equal(p.store.scopedAgent?.id, "scout");
});

test("an agent picked for its list alone is the one the side bar shows, and the conversation in front stays", async (t) => {
	// What the switcher does in a phone-wide window, where the list lies over the conversation.
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	const front = p.tab();
	p.store.listAgent("scout");
	assert.equal(p.store.scopedAgent?.id, "scout");
	assert.equal(p.store.active, front);
	assert.equal(p.store.tabs.length, 1, "no tab was opened for it");
	// One of its conversations picked there comes to the front.
	await p.store.openTab("scout", "main");
	assert.equal(p.tab().key, "scout:main");
});

test("a new conversation is with the agent the side bar shows, and one closed before anything was said in it is gone", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	await p.store.showAgent("scout");
	await p.store.newConversation("scout");
	const fresh = p.tab();
	assert.equal(fresh.agent, "scout");
	assert.notEqual(fresh.session, "main");
	assert.equal(p.store.agent(fresh.agent)?.description, "Looks things up on the web", "what the agent is for, as its home says it");
	p.store.closeTab(fresh);
	assert.ok(!p.store.tabs.includes(fresh));
	await p.until(async () => !(await kept(p, "scout")).includes(fresh.session), "the empty conversation not to be one of scout's");
	await p.store.refreshConversations("scout");
	assert.ok(!(p.store.conversations.get("scout") ?? []).some((c) => c.session === fresh.session));
});

test("a conversation is called by the first thing said in it, and is found by words of its answer", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	await p.store.newConversation("scout");
	const tab = p.tab();
	await p.store.submit(tab, "where is the okapi invoice");
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
	assert.deepEqual(p.answers(tab), ["ECHO[where is the okapi invoice]"]);
	// What was said is asked for after each answer, a few seconds apart at most: here at once.
	await p.store.refreshSaid(true);
	assert.equal(p.store.titleOf("scout", tab.session), "where is the okapi invoice");
	p.store.closeTab(tab);
	// By words that are only in the agent's answer, never in a name: the conversation, and the place in it.
	const found = p.store.searchSaid("echo[where");
	assert.deepEqual(found.map((f) => [f.agent, f.session, f.who]), [["scout", tab.session, "scout"]]);
	assert.ok(found[0].snippet.includes("ECHO[where is the okapi invoice]"), "the line shows the words where they were said");
	// By words the owner said: once, as theirs.
	assert.deepEqual(p.store.searchSaid("okapi invoice").map((f) => [f.session, f.who]), [[tab.session, "you"]]);
	// Opened from there, it is in front with find asked for on the words.
	await p.store.openFound("scout", tab.session, "okapi invoice");
	assert.equal(p.tab().key, `scout:${tab.session}`);
	assert.deepEqual(p.store.pendingFind, { key: `scout:${tab.session}`, query: "okapi invoice" });
	assert.equal(p.store.lastSignal, "find");
	await p.until(() => p.tab().loaded, "the conversation to be read");
	assert.deepEqual(p.answers(), ["ECHO[where is the okapi invoice]"]);
});

test("a conversation no tab shows is among its agent's, and opens in front with what was said in it", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	await elsewhere(p, "scout", "heron-count", say("COUNT", "seven herons"));
	await p.store.refreshConversations("scout");
	// What the palette and the side bar list it from.
	assert.ok(p.store.conversations.get("scout")?.some((c) => c.session === "heron-count"));
	assert.ok(!p.store.tabs.some((x) => x.session === "heron-count"));
	await p.store.openTab("scout", "heron-count");
	assert.equal(p.tab().key, "scout:heron-count");
	assert.equal(p.store.scopedAgent?.id, "scout");
	assert.deepEqual(p.answers(), ["seven herons"]);
});

test("new conversations asked for in one moment are as many conversations", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const before = p.store.tabs.length;
	// Nothing waits between them: they are asked for within the same millisecond.
	await Promise.all([p.store.newConversation("main"), p.store.newConversation("main"), p.store.newConversation("main")]);
	const made = p.store.tabs.slice(before).map((x) => x.session);
	assert.equal(made.length, 3);
	assert.equal(new Set(made).size, 3, "each has a name of its own");
});

test("asked from where no agent is in front, a new conversation asks with whom, every agent offered", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	const had = p.store.tabs.length;
	// With an agent's conversation in front it is that agent's, and nothing is asked.
	await p.store.newConversation();
	assert.equal(p.store.picker, undefined);
	assert.equal(p.tab().agent, "main");
	assert.equal(p.store.tabs.length, had + 1);
	// The event log is nobody's.
	await p.store.openEvents();
	const made = p.store.newConversation();
	const ask = await picker(p);
	assert.deepEqual(ask.items.map((i) => i.value).sort(), ["main", "scout"]);
	ask.done("scout");
	await made;
	assert.equal(p.store.picker, undefined);
	assert.equal(p.tab().agent, "scout");
	assert.notEqual(p.tab().session, "main");
});

test("an answer or a failure in a conversation no tab shows stays marked until it is looked at, and the agent's line leads to what calls for the most", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	assert.equal(p.store.standing("scout"), undefined);
	// An answer in a conversation of scout's that no tab shows: once the run is over, scout has something new.
	await p.call("POST", "/agents/scout/prompt", { prompt: say("QUIET", "quiet answer"), session: "quiet" });
	await p.until(() => p.store.standing("scout") === "unread", "scout to have something new");
	assert.ok(!p.store.tabs.some((x) => x.agent === "scout"), "no tab was opened for it");
	// A run that fails in another one: the failure weighs more than something new.
	p.h.mock.state.failNext.push({ status: 400, body: { error: { message: "refused by the test" } } });
	await p.call("POST", "/agents/scout/prompt", { prompt: "this one fails", session: "broken" });
	await p.until(() => p.store.standing("scout") === "failed", "scout's failure to weigh more");
	assert.deepEqual(p.store.calling("scout"), { agent: "scout", session: "broken", standing: "failed" });
	// The agent in front calls for nothing by that.
	assert.equal(p.store.standing("main"), undefined);
	// The line leads there: scout is the agent shown, with the conversation that failed in front.
	const at = p.store.calling("scout")!;
	await p.store.showAgent(at.agent, at.session);
	assert.equal(p.store.scopedAgent?.id, "scout");
	assert.equal(p.tab().key, "scout:broken");
	// Looked at, the failure is gone; the answer no tab showed is still marked, until it is opened.
	assert.equal(p.store.standing("scout", ["broken"]), undefined);
	assert.equal(p.store.standing("scout", ["quiet"]), "unread");
	assert.deepEqual(p.store.calling("scout"), { agent: "scout", session: "quiet", standing: "unread" });
	await p.store.openTab("scout", "quiet");
	assert.equal(p.store.standing("scout", ["quiet"]), undefined);
	assert.equal(p.store.standing("scout"), undefined);
	assert.deepEqual(p.answers(), ["quiet answer"]);
});

test("an answer that arrives in the conversation in front leaves nothing marked", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.store.submit(tab, say("SEEN", "seen at once"));
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
	assert.equal(p.store.standing("main"), undefined);
	assert.equal(p.store.ended.size, 0);
});

test("an agent is renamed and everything of it follows: its tab, the side bar, its folder", async (t) => {
	const p = await openPage({ agents: { main: {}, spare: {} } });
	t.after(() => p.close());
	await p.store.showAgent("spare");
	const tab = p.tab();
	// The name as it was: nothing is renamed, and nothing is said.
	const told = p.toasts.length;
	assert.equal(await p.store.renameAgent("spare", " spare "), false);
	assert.equal(p.toasts.length, told);
	// A name that is no id (the field that takes the name makes one of it): the daemon refuses, which is said.
	assert.equal(await p.store.renameAgent("spare", "Spare Hands"), false);
	assert.equal(p.toasts.length, told + 1);
	assert.equal(p.toasts.at(-1)?.type, "error");
	assert.ok(p.store.agent("spare"), "refused, it keeps its name");
	assert.equal(await p.store.renameAgent("spare", "spare-hands"), true);
	assert.equal(tab.agent, "spare-hands");
	assert.equal(p.store.scopedAgent?.id, "spare-hands");
	assert.ok(p.store.agent("spare-hands"));
	assert.equal(p.store.agent("spare"), undefined);
	assert.ok(fs.existsSync(path.join(p.h.home, "agents", "spare-hands", "agent.json")), "the agent's folder follows its new name");
	assert.ok(!fs.existsSync(path.join(p.h.home, "agents", "spare")));
	// What is said in its tab goes to it under its new name.
	await p.store.submit(tab, say("RENAMED", "still here"));
	await p.until(() => p.answers(tab).includes("still here") && !tab.busy, "an answer under the new name");
});

test("an agent's color is kept at once, in its settings and for the page", async (t) => {
	const p = await openPage({ agents: { main: {}, spare: {} } });
	t.after(() => p.close());
	await p.store.colorAgent("spare", "#3366cc");
	assert.equal(p.store.agent("spare")?.color, "#3366cc");
	assert.equal(JSON.parse(fs.readFileSync(path.join(p.h.home, "agents", "spare", "agent.json"), "utf8")).color, "#3366cc");
	// The main agent is colored like any other.
	await p.store.colorAgent("main", "#cc6633");
	assert.equal(p.store.agent("main")?.color, "#cc6633");
});

test("removing an agent asks first and how, and removed it is gone with its folder, the side bar showing another", async (t) => {
	const p = await openPage({ agents: { main: {}, spare: {} } });
	t.after(() => p.close());
	await p.store.showAgent("spare");
	const folder = path.join(p.h.home, "agents", "spare");
	// It asks first: nothing is removed by the menu alone, and there is a way back.
	const backedOut = p.store.removeAgent("spare");
	const first = await picker(p);
	assert.deepEqual(first.items.map((i) => i.value), ["erase", "keep", "no"]);
	assert.equal(first.items.find((i) => i.value === "erase")?.tone, "bad", "what cannot be undone is marked");
	assert.ok(fs.existsSync(folder));
	first.done("no");
	assert.equal(await backedOut, false);
	assert.ok(p.store.agent("spare") && fs.existsSync(folder), "the way back removes nothing");
	// Closed without an answer, the same.
	const closed = p.store.removeAgent("spare");
	(await picker(p)).done(undefined);
	assert.equal(await closed, false);
	assert.ok(fs.existsSync(folder));

	const removed = p.store.removeAgent("spare");
	(await picker(p)).done("erase");
	assert.equal(await removed, true);
	assert.equal(p.store.agent("spare"), undefined);
	assert.ok(!p.store.tabs.some((x) => x.agent === "spare"), "its tabs are gone");
	assert.equal(p.store.scopedAgent?.id, "main", "the side bar shows the agent of the conversation now in front");
	assert.ok(!fs.existsSync(folder), "the removed agent's folder is gone");
	assert.ok(!((await p.call("GET", "/agents")) as Array<{ id: string }>).some((a) => a.id === "spare"));
});

test("an agent removed with its folder kept leaves the folder in pine's home, and is gone all the same", async (t) => {
	const p = await openPage({ agents: { main: {}, spare: { files: { "notes.md": "kept\n" } } } });
	t.after(() => p.close());
	const removed = p.store.removeAgent("spare");
	(await picker(p)).done("keep");
	assert.equal(await removed, true);
	assert.equal(p.store.agent("spare"), undefined);
	assert.ok(!fs.existsSync(path.join(p.h.home, "agents", "spare")));
	assert.ok(fs.existsSync(path.join(p.h.home, "removed")), "the folder was moved, not deleted");
});

test("the main agent is never removed: nothing is asked, and the daemon refuses it too", async (t) => {
	const p = await openPage({ agents: { main: {}, spare: {} } });
	t.after(() => p.close());
	const told = p.toasts.length;
	assert.equal(await p.store.removeAgent("main"), false);
	assert.equal(p.store.picker, undefined, "no question of how");
	assert.equal(p.toasts.length, told + 1, "the owner is told why not");
	// Asked for all the same, by another road.
	await assert.rejects(p.call("POST", "/agents/main/erase", { agent: "main", keepFiles: false }));
	assert.ok(fs.existsSync(path.join(p.h.home, "agents", "main", "agent.json")));
	assert.ok(p.store.agent("main"));
});

test("a conversation is renamed: its tab follows, and the daemon keeps it under the new name", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await p.store.newConversation();
	const tab = p.tab();
	const was = tab.session;
	await p.store.submit(tab, say("NAMED", "named later"));
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
	// The owner types the name into a picker that takes any text.
	const asked = p.store.askRename(tab);
	const ask = await picker(p);
	assert.equal(ask.free, true);
	ask.done("okapi plans");
	await asked;
	assert.notEqual(tab.session, was);
	await p.until(async () => (await kept(p, "main")).includes(tab.session), "the daemon to list it under its new name");
	assert.ok(!(await kept(p, "main")).includes(was));
	assert.ok(p.store.titleOf("main", tab.session).includes("okapi"), "it is called by the name it was given");
	// It is the same conversation: what was said is in it.
	const again = await p.reload();
	t.after(() => again.close());
	const back = again.store.tabs.find((x) => x.session === tab.session);
	assert.ok(back, "a page loaded anew opens it by its new name");
	await again.until(() => back.loaded, "the renamed conversation to be read");
	assert.deepEqual(again.answers(back), ["named later"]);
});

test("a conversation renamed, pinned or removed in another UI is followed: its tab takes the new name, its pin shows, and removed its tab is gone", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await p.store.openTab("main", "notes");
	const tab = p.tab();
	await p.store.submit(tab, say("ELSEWHERE", "kept for later"));
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
	// Another UI's hand, through the control API.
	await p.call("POST", "/agents/main/rename", { session: "notes", to: "kept" });
	await p.until(() => tab.session === "kept", "the tab to take the new name");
	await p.call("POST", "/agents/main/pin", { session: "kept", pinned: true });
	await p.until(() => p.store.pins.has("main:kept"), "the pin to show");
	await p.call("POST", "/agents/main/remove", { session: "kept" });
	await p.until(() => !p.store.tabs.includes(tab), "the tab of the removed conversation to go");
	assert.equal(p.tab().session, "main", "another tab is in front");
});

test("an agent's main conversation is not renamed: nothing is asked", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const told = p.toasts.length;
	await p.store.askRename(p.tab());
	assert.equal(p.store.picker, undefined);
	assert.equal(p.tab().session, "main");
	assert.equal(p.toasts.length, told + 1, "the owner is told why not");
});

test("a removed conversation is gone from the daemon, and the tab that showed it closes", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());
	const main = p.tab();
	await p.store.newConversation("scout");
	const tab = p.tab();
	await p.store.submit(tab, say("REMOVE", "a conversation to remove"));
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
	await p.until(async () => (await kept(p, "scout")).includes(tab.session), "the conversation to be one of scout's");
	await p.store.removeConversation("scout", tab.session);
	assert.ok(!p.store.tabs.includes(tab));
	assert.equal(p.store.active, main, "another tab is in front");
	assert.ok(!(await kept(p, "scout")).includes(tab.session), "the daemon no longer has it");
	await p.until(() => !(p.store.conversations.get("scout") ?? []).some((c) => c.session === tab.session), "the side bar's list to follow");
});

test("the side bar hidden is still hidden when the page is loaded again, and shown it is shown", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	assert.equal(p.store.sidebar, true);
	p.store.showSidebar(false);
	p = await p.reload();
	assert.equal(p.store.sidebar, false);
	p.store.showSidebar(true);
	p = await p.reload();
	assert.equal(p.store.sidebar, true);
});
