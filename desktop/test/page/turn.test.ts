// A turn of a conversation, without a window: what the store holds while the agent thinks, writes
// and works, the pictures a tool returns, how full the context is, a conversation that is still
// being read, and a code block of an answer run in the owner's terminal (test/support/page.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { mockMsg, textOf } from "../../../test/support/harness.ts";
import type { Item, Tab } from "../../src/model.ts";
import { openPage } from "../support/page.ts";

const call = (name: string, args: Record<string, unknown>) => ({ name, args });
type Of<K extends Item["t"]> = Extract<Item, { t: K }>;
const answersOf = (tab: Tab) => tab.items.filter((i): i is Of<"answer"> => i.t === "answer");
/** The thoughts in a conversation's work. */
const thoughts = (tab: Tab) => tab.items.flatMap((i) => (i.t === "work" ? i.parts.flatMap((x) => (x.p === "thought" ? [x] : [])) : []));

/**
 * Holds back the page's calls of the control API that `match`, until they are let go: the daemon's
 * answer is on its way for as long as the test says.
 */
function hold(match: (url: string) => boolean): { waiting: () => number; release: () => void } {
	const bridge = (globalThis as any).window.pine;
	const call = bridge.call;
	const held: Array<() => void> = [];
	bridge.call = (method: string, url: string, body?: unknown) => (match(url) ? new Promise((done) => held.push(() => done(call(method, url, body)))) : call(method, url, body));
	return {
		waiting: () => held.length,
		release: () => {
			bridge.call = call;
			for (const go of held.splice(0)) go();
		},
	};
}

test("while the model thinks, its thought is part of the turn's work and not done; once the answer comes it is done, with all it thought", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	const reasoning = Array.from({ length: 60 }, (_, i) => `thinking line ${i + 1}`).join("\n");
	// The model has thought and says nothing more until the test has looked: no clock decides how long that is.
	let looked = false;
	p.h.mock.state.scripts.think = [{ reasoning, reasoningUntil: () => looked, text: "THOUGHT-DONE" }];
	await p.store.submit(tab, "think @@REF:think@@");
	await p.until(() => thoughts(tab)[0]?.text.endsWith("thinking line 60"), "the model's thinking, to its last line");
	const thought = thoughts(tab)[0];
	assert.equal(thought.done, false, "it is still thinking");
	assert.equal(tab.thinking, true);
	const work = tab.items.find((i) => i.t === "work")!;
	assert.equal(work.done, false);
	assert.deepEqual(p.answers(), [], "nothing is answered yet");
	looked = true;
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	assert.deepEqual(p.answers(), ["THOUGHT-DONE"]);
	assert.equal(thought.done, true);
	assert.equal(tab.thinking, false);
	assert.equal(thought.text, reasoning);
	assert.equal(thoughts(tab).length, 1, "one thought, not one for each piece of it");
	await p.until(() => work.done, "the turn's work to be closed");
});

test("an answer that is being written is one item that grows, live until it is whole", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	const text = `STREAM-START ${"and the answer goes on. ".repeat(40)}STREAM-END`;
	// Its first piece, and nothing more until the test has looked: no clock decides how long that is.
	let looked = false;
	p.h.mock.state.scripts.write = [{ text, textUntil: () => looked }];
	await p.store.submit(tab, "write @@REF:write@@");
	await p.until(() => answersOf(tab)[0]?.text.startsWith("STREAM-START"), "the beginning of the answer");
	const answer = answersOf(tab)[0];
	// (What the page has opened in it, a folded part, stays as it is: the item it draws is the same one to the end.)
	assert.equal(answer.live, true);
	assert.ok(!answer.text.includes("STREAM-END"), "it is not whole yet");
	const drawn = answer.v;
	looked = true;
	await p.until(() => !answer.live && !tab.busy, "the answer to be whole");
	assert.equal(answer.text, text);
	assert.ok(answer.v > drawn, "the item says that it changed");
	assert.deepEqual(answersOf(tab), [answer]);
});

test("a picture a tool returned stands in the conversation as a picture of its own, where it happened, not folded into the work", async (t) => {
	const dot = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	fs.writeFileSync(path.join(p.h.workspace("main"), "okapi.png"), Buffer.from(dot, "base64"));
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.submit(tab, mockMsg([{ tools: [call("read", { path: "okapi.png" })] }, { text: "an okapi" }], "picture "));
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	assert.deepEqual(tab.items.map((i) => i.t), ["user", "work", "media", "answer"]);
	const picture = tab.items.find((i) => i.t === "media")!;
	assert.equal(picture.kind, "image");
	// The address it is shown by is one pine serves that picture at.
	const served = await p.call("GET", new URL(picture.url).pathname);
	assert.deepEqual(served, { mime: "image/png", base64: dot });
	// The call it came from is in the work before it, ended.
	const work = tab.items.find((i) => i.t === "work")!;
	assert.deepEqual(work.parts.flatMap((x) => (x.p === "tool" ? [[x.tool, x.status]] : [])), [["read", "ok"]]);
	assert.equal(work.done, true);
});

test("an answer that arrives while its conversation is in front is marked as arrived; one that comes behind another tab, or from the record, is not", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const behind = p.tab();
	await p.until(() => behind.loaded, "the conversation to be read");
	let go = false;
	t.after(() => void (go = true));
	p.h.mock.state.scripts.held = [{ until: () => go, text: "ARRIVED-BEHIND" }];
	await p.store.submit(behind, "@@REF:held@@ wait ");
	await p.until(() => behind.busy, "the work to begin");
	// Another conversation comes to the front before the answer.
	await p.store.newConversation("main");
	const front = p.tab();
	assert.notEqual(front, behind);
	go = true;
	await p.until(() => p.answers(behind).length === 1 && !behind.busy, "the answer behind");
	assert.equal(answersOf(behind)[0].arrived, undefined);
	assert.equal(behind.unread, true, "its tab says there is something new");
	await p.store.submit(front, mockMsg([{ text: "ARRIVED-IN-FRONT" }], "say "));
	await p.until(() => p.answers(front).length === 1 && !front.busy, "the answer in front");
	// Its first sound plays by itself, once: the page notes there that it was heard.
	assert.deepEqual(answersOf(front)[0].arrived, { heard: false });
	assert.equal(front.unread, false);
	// Opened again, both are from earlier: neither plays by itself.
	p = await p.reload();
	await p.until(() => p.store.tabs.length === 2 && p.store.tabs.every((x) => x.loaded), "both conversations to be read again");
	assert.deepEqual(p.store.tabs.flatMap((x) => answersOf(x)).map((a) => [a.text, a.arrived]).sort(), [["ARRIVED-BEHIND", undefined], ["ARRIVED-IN-FRONT", undefined]]);
});

test("how full the context is follows what the model server said of the last request, up and down again", async (t) => {
	const WINDOW = 100_000;
	// A message that says "the context at N%" is counted by the model server as filling that much of the window.
	const at = (body: any): number | undefined => {
		const last = [...(body.messages ?? [])].reverse().find((m: any) => m.role === "user");
		const n = /the context at (\d+)%/.exec(textOf(last?.content))?.[1];
		return n ? Math.round((WINDOW * Number(n)) / 100) : undefined;
	};
	const p = await openPage({ agents: { main: {} }, model: { contextWindow: WINDOW }, mockOptions: { promptTokens: (body: any) => at(body) ?? 1000 } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	assert.equal(tab.context, undefined, "nothing is said of a conversation in which nothing was asked");
	for (const percent of [70, 86]) {
		await p.store.submit(tab, mockMsg([{ text: `full to ${percent}` }], `the context at ${percent}% `));
		await p.until(() => p.answers().at(-1) === `full to ${percent}` && !tab.busy, `the answer at ${percent}%`);
		// Waited for by itself: it is what pine says of the conversation once the turn is over.
		await p.until(() => (assert.equal(tab.context, percent), true), `the context to be ${percent}% full`);
	}
	// A conversation that has room again says so.
	await p.store.submit(tab, mockMsg([{ text: "room again" }], "small "));
	await p.until(() => p.answers().at(-1) === "room again" && !tab.busy, "the answer with room again");
	await p.until(() => (assert.equal(tab.context, 1), true), "the context to be 1% full");
});

test("a conversation that is opened is not loaded and holds nothing until its record is there, and then holds what was said", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());
	// Something was said to scout, in a tab that was closed again.
	await p.store.openTab("scout", "main");
	const first = p.tab();
	await p.store.submit(first, "said-to-scout-before");
	await p.until(() => p.answers().length === 1 && !first.busy, "scout's answer");
	p.store.closeTab(first);
	assert.ok(!p.store.tabs.includes(first));
	// Opened anew, it asks for its record, which the test holds back.
	const record = hold((url) => /^\/tasks\?.*session=/.test(url));
	t.after(record.release);
	const opening = p.store.openTab("scout", "main");
	await p.until(() => record.waiting() > 0, "the record to be asked for");
	const tab = p.tab();
	assert.deepEqual([tab.agent, tab.session], ["scout", "main"]);
	assert.equal(tab.loaded, false);
	assert.equal(tab.items.length, 0, "nothing is shown as said before the record is there");
	record.release();
	await opening;
	assert.equal(tab.loaded, true);
	assert.deepEqual(tab.items.map((i) => i.t), ["user", "answer"]);
	assert.equal(tab.items[0].t === "user" && tab.items[0].text, "said-to-scout-before");
});

test("a code block run from an answer waits for the terminal of its conversation, and the side panel shows the terminal", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	// As it is shown: a line end of Windows is a line end, and the empty lines at the end are not typed.
	p.store.runInTerminal(tab.agent, tab.session, "echo pine-ran-$((6*7))\r\necho twice\n\n");
	assert.deepEqual(tab.runs, ["echo pine-ran-$((6*7))\necho twice"]);
	assert.equal(p.store.codeView, "terminal");
	assert.equal(p.store.isOpen("code"), true);
	assert.deepEqual(p.toasts, []);
});

test("a code block with a character that does not show as itself is not run, and the owner is told which character", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	p.store.runInTerminal(tab.agent, tab.session, "echo shown‮hidden-ran");
	assert.deepEqual(tab.runs, [], "nothing waits to be typed");
	assert.equal(p.store.isOpen("code"), false);
	assert.equal(p.toasts.length, 1);
	assert.equal(p.toasts[0].type, "warning");
	assert.ok(String(p.toasts[0].description).includes("U+202E"), "the refusal names the character");
});

test("how a command of an answer went in the terminal is told to the agent as a note of pine's, never as the owner's message", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	// What the terminal reports when a block run with the button has ended (src/Terminal.tsx).
	await p.api.terminalRun(tab.agent, tab.session, { command: "echo pine-ran-$((6*7))", state: "ended", code: 0, seconds: 1, output: "pine-ran-42" });
	await p.until(() => p.answers().length === 1 && !tab.busy, "the agent to go on after the report");
	const told = textOf(p.h.mock.state.requests.at(-1).body.messages.findLast((m: any) => m.role === "user").content);
	assert.ok(told.includes("echo pine-ran-$((6*7))") && told.includes("pine-ran-42"), "the agent was told the command and what it printed");
	const shown = (of: Tab) => {
		const notes = of.items.filter((i): i is Of<"event"> => i.t === "event");
		assert.deepEqual(notes.map((n) => n.pine), [true]);
		assert.ok(notes[0].body.includes("echo pine-ran-$((6*7))"), "the note says which command it reports");
		assert.deepEqual(of.items.filter((i) => i.t === "user"), [], "what pine told the agent is not shown as the owner's message");
	};
	shown(tab);
	// Read again from pine's record, the note is the same.
	p = await p.reload();
	await p.until(() => p.tab().loaded, "the conversation to be read again");
	shown(p.tab());
});
