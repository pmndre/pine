// Quotes, without a window: text the owner picked in a conversation, put in front of their next
// message (test/support/page.ts). Picking the text is the page's (a selection and its bar); from
// there on it is the store's: the quote above the input, what the agent reads, what the sent
// message keeps, and what a take-back gives back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sandboxAvailable } from "../../../src/security.ts";
import { mockMsg, textOf } from "../../../test/support/harness.ts";
import type { Item, QuoteSource, Tab } from "../../src/model.ts";
import { openPage, type Page } from "../support/page.ts";

// Taking a message back goes through pine's undo, which records and restores with git in a sandbox.
const undo = { skip: !sandboxAvailable() && "taking a message back needs pine's sandbox, and this computer has none" };

let quotes = 0;
/**
 * What the bar over selected text does with "Quote" (`quote` in src/Conversation.tsx): the text joins the
 * quotes above the input, with the place it was taken from where pine finds that place again.
 */
function quote(tab: Tab, text: string, source?: QuoteSource): void {
	tab.quotes.push({ id: ++quotes, text, tab: tab.key, ...(source ? { source } : {}) });
	tab.touch();
}

/** The notes in a conversation that say a message was taken back. */
const wentBack = (tab: Tab) => tab.items.filter((i): i is Extract<Item, { t: "note" }> => i.t === "note" && i.kind === "undo");

/** The owner's message that says `words`, as the model was given it. */
function given(p: Page, words: string): string | undefined {
	for (const r of [...p.h.mock.state.requests].reverse()) {
		const said = r.body.messages.filter((m: any) => m.role === "user").map((m: any) => textOf(m.content)).find((text: string) => text.includes(words));
		if (said !== undefined) return said;
	}
	return undefined;
}

/** A conversation with one answer in it, and where that answer is found again. */
async function answered(p: Page, text: string): Promise<{ tab: Tab; source: QuoteSource }> {
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.submit(tab, mockMsg([{ text }], "say something to quote "));
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer to quote from");
	const answer = tab.items.find((i) => i.t === "answer")!;
	return { tab, source: { task: answer.task, part: "answer" } };
}

test("text quoted from an answer goes to the agent as a markdown quote in front of what was typed", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const { tab, source } = await answered(p, "QUOTE-SOURCE The cache held an old copy of the lockfile.");
	quote(tab, "old copy of the lockfile", source);
	await p.store.submit(tab, mockMsg([{ text: "QUOTE-ANSWER" }], "why is that? "));
	await p.until(() => p.answers().includes("QUOTE-ANSWER") && !tab.busy, "the answer to the message with the quote");
	const said = given(p, "why is that?");
	assert.ok(said?.startsWith("> old copy of the lockfile\n\nwhy is that?"), `the agent read: ${said}`);
	// Sent, the quote is no longer above the input.
	assert.deepEqual(tab.quotes, []);
});

test("the sent message keeps its quote apart from what was typed, with where it came from, also when the page is loaded anew", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const { tab, source } = await answered(p, "QUOTE-SOURCE The cache held an old copy of the lockfile.");
	quote(tab, "old copy of the lockfile", source);
	await p.store.submit(tab, mockMsg([{ text: "QUOTE-ANSWER" }], "why is that? "));
	await p.until(() => p.answers().includes("QUOTE-ANSWER") && !tab.busy, "the answer to the message with the quote");
	const sent = (of: Tab) => of.items.filter((i) => i.t === "user").at(-1)!;
	const kept = [{ text: "old copy of the lockfile", source }];
	assert.deepEqual(sent(tab).quotes, kept);
	assert.ok(sent(tab).text.startsWith("why is that?"), "what was typed stands without the quote in it");
	// A click on the quote goes back to the answer it was taken from: the page is asked to show that place.
	p.store.showQuote(tab.key, source);
	assert.deepEqual(p.store.pendingQuote, { key: tab.key, source });
	assert.equal(p.store.lastSignal, "show-quote");
	// Read again from pine's record, the message is the same: a quote, and the words after it.
	p = await p.reload();
	await p.until(() => p.tab().loaded, "the conversation to be read again");
	assert.deepEqual(sent(p.tab()).quotes, kept);
	assert.ok(sent(p.tab()).text.startsWith("why is that?"), sent(p.tab()).text);
});

test("a message with nothing typed but a quote is sent, and the quote is what the agent reads", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const { tab, source } = await answered(p, "ALONE-SOURCE The cache held an old copy of the lockfile.");
	quote(tab, "old copy of the lockfile", source);
	await p.store.submit(tab, "");
	await p.until(() => p.answers().length === 2 && !tab.busy, "the answer to the quote alone");
	assert.equal(given(p, "> old copy of the lockfile"), "> old copy of the lockfile");
	const sent = tab.items.filter((i) => i.t === "user").at(-1)!;
	assert.deepEqual([sent.text, sent.quotes], ["", [{ text: "old copy of the lockfile", source }]]);
});

test("a message taken back gives its quote back above the input, with its place, and its words to the input", undo, async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const { tab, source } = await answered(p, "QUOTE-SOURCE The cache held an old copy of the lockfile.");
	quote(tab, "old copy of the lockfile", source);
	await p.store.submit(tab, mockMsg([{ text: "QUOTE-ANSWER" }], "why is that? "));
	await p.until(() => p.answers().includes("QUOTE-ANSWER") && !tab.busy, "the answer to the message with the quote");
	await p.store.undo(tab, false);
	// The conversation is back to before that message, and says that it went back.
	assert.deepEqual(p.answers(), ["QUOTE-SOURCE The cache held an old copy of the lockfile."]);
	assert.equal(wentBack(tab).length, 1);
	assert.deepEqual(tab.quotes.map((q) => ({ text: q.text, source: q.source, tab: q.tab })), [{ text: "old copy of the lockfile", source, tab: tab.key }]);
	assert.ok(tab.draft.startsWith("why is that?"), tab.draft);
	assert.ok(!tab.draft.includes("> old copy"), "the quote is not written into the input as text");
	// Its badge still finds the answer.
	p.store.showQuote(tab.quotes[0].tab, tab.quotes[0].source!);
	assert.deepEqual(p.store.pendingQuote, { key: tab.key, source });
});

test("text quoted from a note of pine's is quoted too, as text alone: the agent reads it, and it names no place to go back to", undo, async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const { tab } = await answered(p, "NOTE-SOURCE");
	await p.store.undo(tab, false);
	const note = wentBack(tab)[0];
	// Two words of the note, whatever it says: the whole of it may repeat the message taken back.
	const words = note.text.split(/\s+/).slice(0, 2).join(" ");
	assert.ok(words.length > 2, `the note says something: ${JSON.stringify(note.text)}`);
	quote(tab, words);
	await p.store.submit(tab, mockMsg([{ text: "NOTE-ANSWER" }], "about that "));
	await p.until(() => p.answers().includes("NOTE-ANSWER") && !tab.busy, "the answer to the message with the quote");
	assert.ok(given(p, "about that")?.startsWith(`> ${words}\n\nabout that`), `the agent read: ${given(p, "about that")}`);
	assert.deepEqual(tab.items.filter((i) => i.t === "user").at(-1)!.quotes?.map((q) => [q.text, q.source]), [[words, undefined]]);
});

test("a long quote given to work that runs is the owner's own message: shown once, with its quote, the work it went into and that the work read it", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	// Longer than the 2000 characters of a message that pine's events carry.
	const long = `LONG-QUOTE ${"every word of this answer is quoted ".repeat(75).trim()}`;
	const { tab, source } = await answered(p, long);
	// Work that runs until the test lets it go: what is sent meanwhile is given to it.
	let go = false;
	t.after(() => void (go = true));
	p.h.mock.state.scripts.held = [{ until: () => go, text: "LONG-QUOTE-HELD-DONE" }];
	const asked = p.h.mock.state.requests.length;
	await p.store.submit(tab, "@@REF:held@@ hold on ");
	await p.until(() => tab.busy && p.h.mock.state.requests.length > asked, "the work to be with the model");
	const running = [...tab.running][0];
	const before = tab.items.filter((i) => i.t === "user").length;
	quote(tab, long, source);
	await p.store.submit(tab, "and that? ");
	const mine = tab.items.filter((i) => i.t === "user").at(-1)!;
	await p.until(() => mine.steer !== undefined, "the message to be known as given to the running work");
	assert.equal(mine.steer!.into, running);
	assert.deepEqual(mine.quotes, [{ text: long, source }]);
	assert.equal(mine.steer!.read, undefined, "the work is held: it has not read it yet");
	go = true;
	await p.until(() => p.answers().includes("LONG-QUOTE-HELD-DONE") && !tab.busy, "the held work to end");
	// Shown once, and as the owner's own: not a second time as a message that came from another place.
	const owners = tab.items.filter((i) => i.t === "user");
	assert.equal(owners.length, before + 1);
	assert.deepEqual(owners.map((i) => i.from), owners.map(() => undefined));
	assert.equal(typeof mine.steer!.read, "number", "the work read it once it went on");
	assert.ok(given(p, "and that?")?.startsWith("> LONG-QUOTE"), "the work was given the quote as a markdown quote");
});
