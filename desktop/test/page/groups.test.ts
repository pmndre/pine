// An agent's conversations kept in groups, without a window: made, filled, sorted, renamed and
// removed with what is in them. The daemon keeps the groups; what is asked here is what the store
// holds of them for the side bar, and what the daemon says after each change (test/support/page.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { openPage, type Page } from "../support/page.ts";

type Kept = { session: string; group?: string; branch?: { from: string } };

/** The conversations the daemon keeps for scout, and the group of one of them. */
const kept = async (p: Page): Promise<Kept[]> => (await p.call("GET", "/agents/scout/sessions")) as Kept[];
const groupOf = async (p: Page, session: string) => (await kept(p)).find((c) => c.session === session)?.group;
/** The groups the store holds for scout, by name; and the group it holds a conversation in. */
const names = (p: Page) => (p.store.groups.get("scout")?.groups ?? []).map((g) => g.name);
const shownIn = (p: Page, session: string) => p.store.conversations.get("scout")?.find((c) => c.session === session)?.group;

/** The picker the store has open, once it lists its choices: what its dialog shows and answers through. */
async function picker(p: Page, with_?: string) {
	await p.until(() => p.store.picker && !p.store.picker.loading && (with_ === undefined || p.store.picker.items.some((i) => i.value === with_)), `a picker to open${with_ ? ` that offers ${with_}` : ""}`);
	return p.store.picker!;
}
/** The picker that takes whatever is typed: a name. */
async function typed(p: Page) {
	await p.until(() => p.store.picker?.free, "a picker that takes a name");
	return p.store.picker!;
}

/** A page on a pine whose agent scout has these conversations, something said in each (by another hand than the page's). */
async function withConversations(sessions: string[]): Promise<Page> {
	const p = await openPage({ agents: { main: {}, scout: {} } });
	for (const session of sessions) await p.call("POST", "/agents/scout/prompt", { prompt: `work on ${session}`, session });
	await p.until(async () => {
		const tasks = (await p.call("GET", "/tasks?agent=scout&limit=50")) as Array<{ session: string; status: string }>;
		return sessions.every((s) => tasks.some((t) => t.session === s && t.status === "done"));
	}, "the conversations of the test to be answered");
	await p.store.refreshConversations("scout");
	return p;
}

/** A group of scout's, made as the owner makes one: its name typed. */
async function makeGroup(p: Page, name: string): Promise<void> {
	const made = p.store.newGroup("scout");
	(await typed(p)).done(name);
	await made;
}

test("a group is made empty, with the name the owner types", async (t) => {
	const p = await withConversations([]);
	t.after(() => p.close());
	assert.deepEqual(names(p), []);
	// Closed without a name: no group.
	const none = p.store.newGroup("scout");
	(await typed(p)).done(undefined);
	await none;
	assert.deepEqual(names(p), []);
	await makeGroup(p, "Okapi");
	assert.deepEqual(p.store.groups.get("scout")?.groups, [{ name: "Okapi", conversations: 0, sessions: [] }]);
	assert.deepEqual(((await p.call("GET", "/agents/scout/groups")) as { groups: unknown[] }).groups, [{ name: "Okapi", conversations: 0, sessions: [] }]);
	// The groups are an agent's own.
	assert.deepEqual((p.store.groups.get("main")?.groups ?? []).map((g) => g.name), []);
});

test("a conversation put into a group goes there with what was branched from it, and comes out again the same way", async (t) => {
	const p = await withConversations(["okapi-api", "okapi-web"]);
	t.after(() => p.close());
	await p.call("POST", "/agents/scout/branch", { session: "okapi-api", to: "okapi-try" });
	await makeGroup(p, "Okapi");
	// What a drop on the group ends in.
	await p.store.moveToGroup("scout", "okapi-api", "Okapi");
	assert.deepEqual([shownIn(p, "okapi-api"), shownIn(p, "okapi-try"), shownIn(p, "okapi-web")], ["Okapi", "Okapi", undefined]);
	assert.deepEqual([await groupOf(p, "okapi-api"), await groupOf(p, "okapi-try"), await groupOf(p, "okapi-web")], ["Okapi", "Okapi", undefined]);
	assert.equal(p.store.groups.get("scout")?.groups.find((g) => g.name === "Okapi")?.conversations, 2);
	// What a drop among the conversations in no group ends in.
	await p.store.moveToGroup("scout", "okapi-api", null);
	assert.deepEqual([shownIn(p, "okapi-api"), shownIn(p, "okapi-try")], [undefined, undefined]);
	assert.deepEqual([await groupOf(p, "okapi-api"), await groupOf(p, "okapi-try")], [undefined, undefined]);
	assert.deepEqual(names(p), ["Okapi"], "the group stays, empty");
});

test("a conversation put into a group there is none of yet makes that group", async (t) => {
	const p = await withConversations(["llama"]);
	t.after(() => p.close());
	await p.store.moveToGroup("scout", "llama", "Camelids");
	assert.deepEqual(names(p), ["Camelids"]);
	assert.equal(await groupOf(p, "llama"), "Camelids");
});

test("the agent's own conversation is put into no group, and the daemon is not asked", async (t) => {
	const p = await withConversations(["llama"]);
	t.after(() => p.close());
	// (Said something first, so that the daemon lists it.)
	await p.call("POST", "/agents/scout/prompt", { prompt: "work on main", session: "main" });
	await p.until(async () => (await kept(p)).some((c) => c.session === "main"), "the daemon to list scout's main conversation");
	await makeGroup(p, "Okapi");
	const said = p.toasts.length;
	await p.store.moveToGroup("scout", "main", "Okapi");
	assert.equal(await groupOf(p, "main"), undefined);
	assert.equal(p.toasts.length, said + 1, "the owner is told why not");
	// Asked where it should go, nothing is offered either.
	await p.store.askMoveToGroup("scout", "main");
	assert.equal(p.store.picker, undefined);
	assert.equal(await groupOf(p, "main"), undefined);
});

test("asked where a conversation goes, the agent's groups are offered, a new one, and the way out of the one it is in", async (t) => {
	const p = await withConversations(["okapi-web"]);
	t.after(() => p.close());
	await makeGroup(p, "Okapi");
	await makeGroup(p, "Llama");
	// In no group: every group, or a new one; no way out of none.
	const into = p.store.askMoveToGroup("scout", "okapi-web");
	const first = await picker(p, "new");
	assert.deepEqual(first.items.map((i) => i.value).sort(), ["in:Llama", "in:Okapi", "new"]);
	first.done("in:Okapi");
	await into;
	assert.equal(await groupOf(p, "okapi-web"), "Okapi");
	assert.equal(shownIn(p, "okapi-web"), "Okapi");
	// In a group: the other groups, a new one, or out of this one.
	const on = p.store.askMoveToGroup("scout", "okapi-web", "Okapi");
	const second = await picker(p, "out");
	assert.deepEqual(second.items.map((i) => i.value).sort(), ["in:Llama", "new", "out"]);
	// A new one asks for its name.
	second.done("new");
	(await typed(p)).done("Fresh");
	await on;
	assert.equal(await groupOf(p, "okapi-web"), "Fresh");
	assert.deepEqual(names(p).sort(), ["Fresh", "Llama", "Okapi"]);
	const out = p.store.askMoveToGroup("scout", "okapi-web", "Fresh");
	(await picker(p, "out")).done("out");
	await out;
	assert.equal(await groupOf(p, "okapi-web"), undefined);
	assert.equal(shownIn(p, "okapi-web"), undefined);
	// Closed without a pick: it stays where it is.
	const closed = p.store.askMoveToGroup("scout", "okapi-web");
	(await picker(p, "new")).done(undefined);
	await closed;
	assert.equal(await groupOf(p, "okapi-web"), undefined);
});

test("a conversation moved by another hand is shown in its group here too", async (t) => {
	const p = await withConversations(["llama"]);
	t.after(() => p.close());
	await makeGroup(p, "Okapi");
	await p.call("POST", "/agents/scout/group", { session: "llama", group: "Okapi" });
	await p.until(() => shownIn(p, "llama") === "Okapi", "the move made elsewhere to be followed");
	await p.call("POST", "/agents/scout/group", { session: "llama", group: null });
	await p.until(() => shownIn(p, "llama") === undefined, "the move out made elsewhere to be followed");
});

test("a new conversation started in a group is in it at once, and the daemon lists it there once something was said", async (t) => {
	const p = await withConversations([]);
	t.after(() => p.close());
	await makeGroup(p, "Okapi");
	await p.store.newConversationIn("scout", "Okapi");
	const tab = p.tab();
	assert.equal(tab.agent, "scout");
	assert.notEqual(tab.session, "main");
	// Nothing was said in it yet, so the daemon does not list it: the page knows where it was started.
	assert.equal(p.store.placed.get(tab.key), "Okapi");
	await p.store.submit(tab, "started in the group");
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
	await p.until(() => shownIn(p, tab.session) === "Okapi", "the daemon to list it in its group");
	assert.equal(await groupOf(p, tab.session), "Okapi");
	assert.equal(p.store.placed.has(tab.key), false, "what the daemon lists, the page no longer keeps by itself");
});

test("how an agent's conversations are sorted is kept by the daemon: by name, and by when they were last used again", async (t) => {
	const p = await withConversations(["llama"]);
	t.after(() => p.close());
	const order = async () => ((await p.call("GET", "/agents/scout/groups")) as { order: string }).order;
	assert.equal(p.store.groups.get("scout")?.order, "recent");
	await p.store.sortConversations("scout", "name");
	assert.equal(p.store.groups.get("scout")?.order, "name");
	assert.equal(await order(), "name");
	// It is the agent's, not every agent's.
	await p.store.refreshConversations("main");
	assert.equal(p.store.groups.get("main")?.order, "recent");
	await p.store.sortConversations("scout", "recent");
	assert.equal(p.store.groups.get("scout")?.order, "recent");
	assert.equal(await order(), "recent");
});

test("a group is renamed with what is in it, and stays folded if it was", async (t) => {
	let p = await withConversations(["okapi-api", "llama"]);
	t.after(() => p.close());
	await p.store.moveToGroup("scout", "okapi-api", "Okapi");
	p.store.toggleGroupFold("scout", "Okapi");
	assert.ok(p.store.folded.has("scout:group:Okapi"));
	// The same name, or none: nothing changes.
	const same = p.store.renameGroup("scout", "Okapi");
	(await typed(p)).done("Okapi");
	await same;
	assert.deepEqual(names(p), ["Okapi"]);
	const renamed = p.store.renameGroup("scout", "Okapi");
	(await typed(p)).done("Okapi 2026");
	await renamed;
	assert.deepEqual(names(p), ["Okapi 2026"]);
	assert.equal(shownIn(p, "okapi-api"), "Okapi 2026");
	assert.equal(await groupOf(p, "okapi-api"), "Okapi 2026");
	assert.equal(await groupOf(p, "llama"), undefined);
	assert.deepEqual([...p.store.folded], ["scout:group:Okapi 2026"], "the fold follows the name");
	// Folded is the window's to keep: a page loaded anew has it so.
	p = await p.reload();
	assert.deepEqual([...p.store.folded], ["scout:group:Okapi 2026"]);
	p.store.toggleGroupFold("scout", "Okapi 2026");
	assert.equal(p.store.folded.size, 0);
});

test("removing a group asks first; with a yes its conversations go with it, their tabs too, and what was taken out before stays", async (t) => {
	const p = await withConversations(["okapi-api", "okapi-web", "llama"]);
	t.after(() => p.close());
	await p.call("POST", "/agents/scout/branch", { session: "okapi-api", to: "okapi-try" });
	for (const session of ["okapi-api", "okapi-web", "llama"]) await p.store.moveToGroup("scout", session, "Okapi");
	await p.store.moveToGroup("scout", "okapi-web", null);
	await p.store.openTab("scout", "llama");
	const tab = p.tab();
	// It asks first, with a way back, and what cannot be undone is marked.
	const backedOut = p.store.removeGroup("scout", "Okapi");
	const ask = await picker(p, "yes");
	assert.deepEqual(ask.items.map((i) => i.value), ["yes", "no"]);
	assert.equal(ask.items.find((i) => i.value === "yes")?.tone, "bad");
	assert.equal(ask.items.find((i) => i.value === "no")?.tone, undefined);
	ask.done("no");
	await backedOut;
	assert.deepEqual(names(p), ["Okapi"]);
	assert.deepEqual((await kept(p)).map((c) => c.session).sort(), ["llama", "okapi-api", "okapi-try", "okapi-web"]);

	const removed = p.store.removeGroup("scout", "Okapi");
	(await picker(p, "yes")).done("yes");
	await removed;
	assert.deepEqual(names(p), []);
	assert.deepEqual((await kept(p)).map((c) => c.session), ["okapi-web"], "what was in the group is gone, and what was taken out before stays");
	assert.deepEqual((p.store.conversations.get("scout") ?? []).map((c) => c.session), ["okapi-web"]);
	assert.ok(!p.store.tabs.includes(tab), "the tab of a conversation that went with the group is closed");
	assert.equal(p.tab().key, "main:main");
});

test("an empty group is removed after a yes, with nothing marked as lost", async (t) => {
	const p = await withConversations(["llama"]);
	t.after(() => p.close());
	await makeGroup(p, "Okapi");
	const removed = p.store.removeGroup("scout", "Okapi");
	const ask = await picker(p, "yes");
	assert.deepEqual(ask.items.map((i) => [i.value, i.tone]), [["yes", undefined], ["no", undefined]]);
	ask.done("yes");
	await removed;
	assert.deepEqual(names(p), []);
	assert.deepEqual((await kept(p)).map((c) => c.session), ["llama"]);
});
