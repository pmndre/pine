// A message of the owner's taken back, gone back to, brought back and branched from, without a
// window: what the conversation's tab holds after each, what is in the input again, and what the
// agent is told next (test/support/page.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { sandboxAvailable } from "../../../src/security.ts";
import { mockMsg, textOf } from "../../../test/support/harness.ts";
import type { Tab } from "../../src/model.ts";
import { openPage, type Page } from "../support/page.ts";

// Taking a message back puts the conversation's folder back too, which pine does inside its sandbox.
const undoes = { skip: !sandboxAvailable() && "no sandbox on this system" };

/** A message that scripts its own answer, as the owner sends it: `WORD ` and what the model is to say. */
const message = (word: string) => mockMsg([{ text: `answer to ${word}` }], `${word} `);

/** The owner's messages a tab holds, by the word each began with, and the one that began with a word. */
const words = (tab: Tab) => tab.items.flatMap((i) => (i.t === "user" ? [i.text.split(" ")[0]] : []));
const turn = (tab: Tab, word: string) => {
	const item = tab.items.find((i) => i.t === "user" && i.text.startsWith(`${word} `));
	assert.ok(item?.t === "user" && item.task !== undefined, `${word} is a message of the owner's that can be gone back to`);
	return item as typeof item & { task: number };
};

/** Says these in a tab, one after the other, each answered before the next. */
async function says(p: Page, tab: Tab, ...all: string[]): Promise<void> {
	for (const word of all) {
		await p.store.submit(tab, message(word));
		await p.until(() => p.answers(tab).includes(`answer to ${word}`) && !tab.busy, `the answer to ${word}`);
	}
}

/** What the agent was told in its last request: every message of the conversation, as one text. */
const told = (p: Page) => (p.h.mock.state.requests.at(-1).body.messages as Array<{ role: string; content: unknown }>).filter((m) => m.role === "user").map((m) => textOf(m.content)).join("\n");

test("the last message is taken back: it and its answer leave the conversation, and its text is in the input again", undoes, async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await says(p, tab, "KEPT", "TAKEN-BACK");
	// The menu's Undo.
	await p.store.command("undo");
	assert.deepEqual(words(tab), ["KEPT"]);
	assert.deepEqual(p.answers(tab), ["answer to KEPT"]);
	assert.equal(tab.draft, message("TAKEN-BACK"), "what was sent is back to be edited");
	// The conversation says that it went back, with the way forward again.
	const note = tab.items.find((i) => i.t === "note" && i.kind === "undo");
	assert.ok(note?.t === "note" && note.action, "the line of the undo offers a redo");
	// The daemon's record of the conversation is the same.
	const history = (await p.api.history("main", "main")).filter((x) => x.depth === 0);
	assert.deepEqual(history.map((x) => x.prompt.split(" ")[0]), ["KEPT"]);
	// What is said next, the agent reads without what was taken back.
	tab.draft = "";
	await says(p, tab, "AFTER");
	assert.ok(told(p).includes("KEPT ") && told(p).includes("AFTER "));
	assert.ok(!told(p).includes("TAKEN-BACK"), "the agent is not told what was taken back");
});

test("a page loaded anew after a message was taken back shows the conversation without it", undoes, async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await says(p, p.tab(), "FIRST", "SECOND");
	await p.store.undo(p.tab(), false);
	p = await p.reload();
	await p.until(() => p.tab().loaded, "the conversation to be read again");
	assert.deepEqual(words(p.tab()), ["FIRST"]);
	assert.deepEqual(p.answers(), ["answer to FIRST"]);
});

test("a message further back is gone back to: it and every later one are taken back, and its text is in the input", undoes, async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await says(p, tab, "BEFORE", "REWIND-ONE", "REWIND-TWO", "REWIND-THREE");
	// From the first one's own actions.
	await p.store.undo(tab, false, turn(tab, "REWIND-ONE").task);
	assert.deepEqual(words(tab), ["BEFORE"]);
	assert.deepEqual(p.answers(tab), ["answer to BEFORE"]);
	assert.equal(tab.draft, message("REWIND-ONE"), "the message gone back to is the one in the input");
	assert.equal(tab.items.filter((i) => i.t === "note" && i.kind === "undo").length, 1);
	assert.deepEqual((await p.api.history("main", "main")).filter((x) => x.depth === 0).map((x) => x.prompt.split(" ")[0]), ["BEFORE"]);
});

test("a redo brings the message back into the conversation and takes its text out of the input, one message at a time", undoes, async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await says(p, tab, "BEFORE", "REDO-ONE", "REDO-TWO");
	await p.store.undo(tab, false, turn(tab, "REDO-ONE").task);
	assert.deepEqual(words(tab), ["BEFORE"]);
	// The menu's Redo: the first of the two is back, with its answer, and the input is empty again.
	await p.store.command("redo");
	assert.deepEqual(words(tab), ["BEFORE", "REDO-ONE"]);
	assert.deepEqual(p.answers(tab), ["answer to BEFORE", "answer to REDO-ONE"]);
	assert.equal(tab.draft, "");
	assert.equal(tab.items.filter((i) => i.t === "note" && i.kind === "undo").length, 0, "a redo says nothing of an undo");
	await p.store.command("redo");
	assert.deepEqual(words(tab), ["BEFORE", "REDO-ONE", "REDO-TWO"]);
	assert.deepEqual(p.answers(tab), ["answer to BEFORE", "answer to REDO-ONE", "answer to REDO-TWO"]);
	// Brought back, a message can be gone back to again.
	await p.store.undo(tab, false, turn(tab, "REDO-TWO").task);
	assert.deepEqual(words(tab), ["BEFORE", "REDO-ONE"]);
	assert.equal(tab.draft, message("REDO-TWO"));
});

test("a redo leaves the input alone when the text put there was edited", undoes, async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await says(p, tab, "EDITED");
	await p.store.undo(tab, false);
	assert.equal(tab.draft, message("EDITED"));
	tab.draft = "something else by now";
	await p.store.undo(tab, true);
	assert.deepEqual(words(tab), ["EDITED"]);
	assert.equal(tab.draft, "something else by now");
});

test("with nothing to take back, the conversation stays as it is and the owner is told", undoes, async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	const had = p.toasts.length;
	await p.store.undo(tab, false);
	assert.deepEqual(tab.items.map((i) => i.t), []);
	assert.equal(tab.draft, "");
	assert.equal(p.toasts.length, had + 1);
	assert.equal(p.toasts.at(-1)?.type, "error");
});

test("a message is branched from: a new conversation with what was said up to it, and what is said there stays there", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await p.store.newConversation();
	const from = p.tab();
	await says(p, from, "BRANCH-ONE", "BRANCH-TWO");
	// From a message of the owner's.
	await p.store.branch("main", from.session, turn(from, "BRANCH-ONE").task);
	const branch = p.tab();
	assert.notEqual(branch, from);
	assert.equal(branch.agent, "main");
	assert.ok(branch.session !== from.session && branch.session !== "main", "another conversation of the same agent comes to the front");
	// It has what was said up to that message, and nothing after it.
	assert.deepEqual(words(branch), ["BRANCH-ONE"]);
	assert.deepEqual(p.answers(branch), ["answer to BRANCH-ONE"]);
	// The daemon says what it was made from, which is what the side bar lists it under.
	await p.until(() => p.store.conversations.get("main")?.some((c) => c.session === branch.session), "the side bar's list to have the branch");
	assert.equal(p.store.conversations.get("main")?.find((c) => c.session === branch.session)?.branch?.from, from.session);
	const kept = (await p.call("GET", "/agents/main/sessions")) as Array<{ session: string; branch?: { from: string } }>;
	assert.equal(kept.find((c) => c.session === branch.session)?.branch?.from, from.session);
	assert.equal(kept.find((c) => c.session === from.session)?.branch, undefined, "the original has nothing before it");
	// The original is as it was.
	assert.deepEqual(words(from), ["BRANCH-ONE", "BRANCH-TWO"]);
	// What is said in the branch stays there, and the agent reads it after what the branch holds.
	await says(p, branch, "BRANCH-THREE");
	assert.ok(told(p).includes("BRANCH-ONE ") && told(p).includes("BRANCH-THREE "));
	assert.ok(!told(p).includes("BRANCH-TWO"), "what was said after the message branched from is not the branch's");
	assert.deepEqual(words(branch), ["BRANCH-ONE", "BRANCH-THREE"]);
	assert.deepEqual(words(from), ["BRANCH-ONE", "BRANCH-TWO"]);
	const original = (await p.api.history("main", from.session)).filter((x) => x.depth === 0).map((x) => x.prompt.split(" ")[0]);
	assert.deepEqual(original.sort(), ["BRANCH-ONE", "BRANCH-TWO"]);
});

test("a whole conversation is branched: the new one holds everything said so far", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await p.store.newConversation();
	const from = p.tab();
	await says(p, from, "ALL-ONE", "ALL-TWO");
	// The menu's Branch, on the conversation in front.
	await p.store.command("branch");
	const branch = p.tab();
	assert.notEqual(branch.session, from.session);
	assert.deepEqual(words(branch), ["ALL-ONE", "ALL-TWO"]);
	assert.deepEqual(p.answers(branch), ["answer to ALL-ONE", "answer to ALL-TWO"]);
	assert.equal(p.store.tabs.length, 3, "the original stays open");
});
