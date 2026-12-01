// What the composer of a conversation does, without a window: what is sent and what is not, and
// the model and the reasoning chosen there (test/support/page.ts). A click on Send and Enter are
// the same call of the store (`submit`), so one test stands for both.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { mockMsg, textOf } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

/** What the owner said in the requests the model got, each message once, in order. */
const heard = (p: Page): string[] => [...new Set<string>(p.h.mock.state.requests.flatMap((r: any) => r.body.messages.filter((m: any) => m.role === "user").map((m: any) => textOf(m.content))))];
/** An agent's own settings, as pine keeps them. */
const kept = (p: Page, agent: string) => JSON.parse(fs.readFileSync(path.join(p.h.home, "agents", agent, "agent.json"), "utf8"));

test("an empty composer sends nothing: no message in the conversation, and nothing for the agent", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.submit(tab, "");
	await p.store.submit(tab, "  \n ");
	assert.equal(tab.items.length, 0);
	assert.equal(tab.awaiting.length, 0);
	assert.equal(tab.busy, false);
	// What is sent after it is the conversation's first message, for pine and for the model.
	await p.store.submit(tab, "the-first-real-message");
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	assert.deepEqual(tab.items.filter((i) => i.t === "user").map((i) => i.text), ["the-first-real-message"]);
	assert.deepEqual(p.h.pine.tasks.list({ agent: "main", session: tab.session }).map((x: any) => x.prompt), ["the-first-real-message"]);
	assert.deepEqual(heard(p), ["the-first-real-message"]);
});

test("what was typed is sent: it is the owner's message, the agent reads it, and the input is empty again", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	const typed = mockMsg([{ text: "sent-and-answered" }], "send-this-line ");
	tab.draft = typed;
	await p.store.submit(tab, typed);
	// At once, before the answer: the message stands in the conversation and the input holds nothing.
	assert.equal(tab.draft, "");
	assert.deepEqual(tab.items.map((i) => i.t), ["user"]);
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	assert.deepEqual(p.answers(), ["sent-and-answered"]);
	const mine = tab.items.find((i) => i.t === "user")!;
	assert.equal(mine.text, typed.trim());
	assert.equal(mine.from, undefined, "it is the owner's own, not one that came from elsewhere");
	assert.equal(typeof mine.task, "number", "it is a task of pine's, to go back to and to branch from");
	assert.ok(heard(p).some((said) => said.includes("send-this-line")), "the agent was given what was typed");
	// What was sent can be called back into the input (the arrows): the store keeps it.
	assert.deepEqual(tab.inputs, [typed.trim()]);
});

test("a model chosen in the picker is the agent's from then on: pine keeps it, and the next message goes to it", async (t) => {
	const p = await openPage({ agents: { main: {} }, models: [{ id: "other" }] });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	const picking = p.store.pickModel(tab);
	await p.until(() => p.store.picker && !p.store.picker.loading, "the picker with pine's models");
	const picker = p.store.picker!;
	// It lists the models pine has, the one in use marked.
	assert.equal(picker.current, "mock/m");
	const offered = picker.items.map((i) => i.value);
	assert.ok(offered.includes("mock/m") && offered.includes("mock/other"), JSON.stringify(offered));
	picker.done("mock/other");
	await picking;
	assert.equal(p.store.picker, undefined);
	assert.equal(p.store.agent("main")!.model, "mock/other");
	assert.equal(kept(p, "main").model, "mock/other");
	await p.store.submit(tab, "hello-other-model");
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	const asked = p.h.mock.state.requests.filter((r: any) => JSON.stringify(r.body.messages).includes("hello-other-model"));
	assert.deepEqual([...new Set(asked.map((r: any) => r.body.model))], ["other"]);
});

test("a picker closed without a choice leaves the agent's model as it was", async (t) => {
	const p = await openPage({ agents: { main: {} }, models: [{ id: "other" }] });
	t.after(() => p.close());
	const picking = p.store.pickModel(p.tab());
	await p.until(() => p.store.picker && !p.store.picker.loading, "the picker with pine's models");
	p.store.picker!.done(undefined);
	await picking;
	assert.equal(p.store.picker, undefined);
	assert.equal(p.store.agent("main")!.model, "mock/m");
	assert.equal(kept(p, "main").model, undefined);
});

test("the reasoning chosen in the composer is the agent's from then on, and pine keeps it", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	const before = p.store.agent("main")!.thinking;
	const wanted = before === "high" ? "low" : "high";
	await p.store.setReasoning(tab, wanted);
	assert.equal(p.store.agent("main")!.thinking, wanted);
	assert.equal(kept(p, "main").thinking, wanted);
	// The conversation says that something about the agent changed.
	assert.equal(tab.items.filter((i) => i.t === "note").length, 1);
	// Chosen again, nothing changes and nothing more is said.
	await p.store.setReasoning(tab, wanted);
	assert.equal(tab.items.filter((i) => i.t === "note").length, 1);
});

test("a message put aside keeps its quotes and files and comes back, and one in the input is put aside in its place", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	// An empty input has nothing to put aside.
	assert.equal(tab.stash(), false);
	assert.equal(tab.stashes.length, 0);
	const file = { name: "notes.txt", size: 5, data: "bm90ZXM=" };
	const quote = { id: 41, tab: tab.key, source: { task: 1, part: "answer" as const }, text: "the part quoted" };
	Object.assign(tab, { draft: "first thought", attachments: [file], quotes: [quote], replying: 41 });
	assert.equal(tab.stash(), true);
	assert.deepEqual([tab.draft, tab.attachments, tab.quotes, tab.replying], ["", [], [], undefined]);
	assert.deepEqual(tab.stashes.map((x) => [x.draft, x.attachments, x.quotes]), [["first thought", [file], [quote]]]);
	// Brought back while something else is written: nothing is lost, the other one is put aside.
	tab.draft = "second thought";
	tab.unstash(tab.stashes[0].id);
	assert.deepEqual([tab.draft, tab.attachments, tab.quotes], ["first thought", [file], [quote]]);
	assert.deepEqual(tab.stashes.map((x) => x.draft), ["second thought"]);
	tab.dropStash(tab.stashes[0].id);
	assert.equal(tab.stashes.length, 0);
	// Nothing of it reached the agent.
	assert.equal(tab.items.length, 0);
	assert.deepEqual(heard(p), []);
});

test("Stash Message in the menu puts the message aside, and what is put aside stays with the conversation when its tab is closed and opened again", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	tab.draft = "for later";
	await p.store.command("stash");
	assert.deepEqual([tab.draft, tab.stashes.map((x) => x.draft)], ["", ["for later"]]);
	tab.draft = "still typing";
	p.store.closeTab(tab);
	await p.store.openTab("main", tab.session);
	assert.notEqual(p.tab(), tab);
	assert.deepEqual([p.tab().draft, p.tab().stashes.map((x) => x.draft)], ["still typing", ["for later"]]);
});
