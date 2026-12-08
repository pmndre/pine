// A conversation in the page, without a window: what the store holds for a message, its answer,
// the turn's work and what the agent asks for (test/support/page.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { openPage } from "../support/page.ts";

const call = (name: string, args: Record<string, unknown>) => ({ name, args });

test("a message is answered, and the turn's work is one item that is done", async (t) => {
	const p = await openPage({ agents: { main: { files: { "notes.md": "first line\n" } } } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.store.submit(tab, mockMsg([{ tools: [call("read", { path: "notes.md" })], text: "Let me look." }, { text: "The notes say first line." }], "What do the notes say? "));
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	assert.deepEqual(p.answers(), ["The notes say first line."]);
	// The owner's message, then everything the turn did on the way as one item, then the answer.
	assert.deepEqual(tab.items.map((i) => i.t), ["user", "work", "answer"]);
	const work = tab.items.find((i) => i.t === "work")!;
	await p.until(() => work.done, "the turn's work to be closed once the answer is there");
	const tools = work.parts.filter((x) => x.p === "tool");
	assert.deepEqual(tools.map((x) => [x.tool, x.status]), [["read", "ok"]]);
});

test("what a tool needs the owner's yes for is asked once, and the answer goes on with it", async (t) => {
	const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } } } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.store.submit(tab, mockMsg([{ tools: [call("bash", { command: "echo hello-from-the-test" })] }, { text: "done" }], "run it "));
	await p.until(() => p.store.asking !== undefined, "the approval to be asked");
	const asked = tab.approvals.get(p.store.asking!)!;
	assert.equal(asked.req.tool, "bash");
	assert.ok(asked.req.summary.includes("echo hello-from-the-test"), "the question says what would run");
	assert.equal(asked.state, "open");
	await p.store.decide(asked.req.id, true);
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer after the yes");
	assert.equal(asked.state, "allowed");
	assert.equal(p.store.asking, undefined, "nothing is asked any more");
	assert.equal(tab.approvals.size, 0);
});

test("a page loaded anew shows what was said before", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await p.store.submit(p.tab(), "remember-this-line");
	await p.until(() => p.answers().length === 1 && !p.tab().busy, "the answer");
	p = await p.reload();
	await p.until(() => p.tab().loaded, "the conversation to be read again");
	assert.deepEqual(p.tab().items.filter((i) => i.t === "user").map((i) => i.text), ["remember-this-line"]);
	assert.equal(p.answers().length, 1);
});

/** A conversation whose tab is open and not yet filled: its history is held back until `read()` is called. */
async function opening(p: Awaited<ReturnType<typeof openPage>>, session: string) {
	const history = p.api.history;
	let read!: () => void;
	const held = new Promise<void>((go) => (read = go));
	p.api.history = async (...args: Parameters<typeof history>) => (await held, history(...args));
	const filled = p.store.openTab("main", session);
	const tab = p.store.tabs.find((x) => x.session === session)!;
	assert.equal(tab.loaded, false, "the tab is used before it is filled");
	// (`tasks` asks pine itself, as another UI would.)
	return { tab, read: () => (read(), filled), tasks: () => history("main", session) };
}
const mine = (tab: { items: Array<{ t: string; text?: string }> }) => tab.items.filter((i) => i.t === "user").map((i) => i.text);

test("a message sent while its conversation is still being read shows once, and so does its answer", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const { tab, read, tasks } = await opening(p, "early");
	await p.store.submit(tab, mockMsg([{ tools: [call("ls", { path: "." })] }, { text: "answered-before-it-was-read" }], "said-before-it-was-read "));
	// The whole turn is over before the history comes: the history shows all of it.
	const task = [...tab.roots][0];
	await p.until(async () => (await tasks()).some((x) => x.id === task && x.status === "done"), "the turn to be over");
	await read();
	assert.equal(mine(tab).length, 1, "the message stands once");
	assert.deepEqual(p.answers(tab), ["answered-before-it-was-read"]);
	assert.equal(tab.busy, false);
	assert.deepEqual(tab.awaiting, [], "no message is waited for");
});

test("a turn that is still at work when its conversation has been read goes on live, and ends", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const { tab, read, tasks } = await opening(p, "early");
	let go = false;
	p.h.mock.state.scripts.slow = [{ tools: [call("ls", { path: "." })] }, { text: "answered-after-it-was-read", until: () => go }];
	await p.store.submit(tab, "said-before-it-was-read @@REF:slow@@");
	const task = [...tab.roots][0];
	await p.until(async () => (await tasks()).some((x) => x.id === task && x.status === "running"), "the turn to be at work");
	await read();
	assert.equal(mine(tab).length, 1, "the message stands once");
	assert.equal(tab.busy, true, "the tab knows the turn is at work");
	go = true;
	await p.until(() => !tab.busy, "the turn to end");
	assert.deepEqual(p.answers(tab), ["answered-after-it-was-read"]);
	assert.equal(mine(tab).length, 1);
});

test("the job of a swarm and the objective of a goal, given while the conversation is still being read, show once", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const swarm = await opening(p, "swarm");
	await p.store.setSwarm(swarm.tab, "job-given-before-it-was-read");
	await swarm.read();
	assert.deepEqual(mine(swarm.tab), ["job-given-before-it-was-read"]);
	assert.equal(swarm.tab.items.filter((i) => i.t === "swarm").length, 1, "and the swarm says once that it started");
	const goal = await opening(p, "goal");
	await p.store.setGoal(goal.tab, "objective-given-before-it-was-read");
	await goal.read();
	assert.deepEqual(mine(goal.tab), ["objective-given-before-it-was-read"]);
});

test("an unread steered message can be cancelled or pulled back into the composer to edit", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	let go = false;
	t.after(() => void (go = true));
	p.h.mock.state.scripts.held = [{ tools: [call("ls", { path: "." })], until: () => go }, { text: "held-done" }];
	await p.store.submit(tab, "work on it @@REF:held@@");
	await p.until(() => tab.busy && p.h.mock.state.requests.length >= 1, "the work to be at the model");

	// Cancel: removes the unread steered message without touching the composer.
	await p.store.submit(tab, "cancel-this-steer");
	const first = tab.items.findLast((i) => i.t === "user")!;
	await p.until(() => first.steer !== undefined, "first steered message");
	tab.draft = "keep-my-draft";
	await p.store.withdrawWaiting(tab, first.steer!.task, false);
	assert.ok(!tab.items.includes(first), "the cancelled steered message is gone");
	assert.equal(tab.draft, "keep-my-draft", "cancel leaves the composer draft alone");

	// Edit: withdraws it, stashes the current draft, restores text, quotes and attachments into the composer.
	tab.quotes.push({ id: 1, text: "quoted line", tab: tab.key });
	tab.attachments.push({ name: "note.txt", data: Buffer.from("hi").toString("base64"), size: 2 });
	await p.store.submit(tab, "typo-steer");
	const second = tab.items.findLast((i) => i.t === "user")!;
	await p.until(() => second.steer !== undefined, "second steered message");
	tab.draft = "another-draft";
	await p.store.withdrawWaiting(tab, second.steer!.task, true);
	assert.ok(!tab.items.includes(second), "the edited steered message left the thread");
	assert.equal(tab.stashes.length, 1, "the draft that was in the composer was stashed");
	assert.equal(tab.stashes[0].draft, "another-draft");
	assert.equal(tab.draft, "typo-steer");
	assert.deepEqual(tab.quotes.map((q) => q.text), ["quoted line"]);
	assert.deepEqual(tab.attachments.map((f) => f.name), ["note.txt"]);

	// Re-send the corrected message and let the held work finish.
	await p.store.submit(tab, "fixed-steer");
	const third = tab.items.findLast((i) => i.t === "user")!;
	await p.until(() => third.steer !== undefined, "third steered message");
	go = true;
	await p.until(() => !tab.busy && p.answers().length >= 1, "held work to finish");
	const all = JSON.stringify(p.h.mock.state.requests);
	assert.ok(!all.includes("cancel-this-steer") && !all.includes("typo-steer"), "withdrawn messages never reached the model");
	assert.ok(all.includes("fixed-steer"), "the edited message reached the model");
	assert.equal(typeof third.steer!.read, "number", "the edited message was read");
	// Withdrawing after it was read flashes instead of removing it.
	await p.store.withdrawWaiting(tab, third.steer!.task, false);
	assert.ok(tab.items.includes(third), "a read message stays");
	assert.equal(p.toasts.at(-1)?.description, "The agent has already read it.");
});

test("a queued message (⌥↩) can be cancelled or pulled back into the composer to edit", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	let go = false;
	t.after(() => void (go = true));
	p.h.mock.state.scripts.held = [{ until: () => go, text: "first-done" }];
	await p.store.submit(tab, "work @@REF:held@@");
	await p.until(() => tab.busy && p.h.mock.state.requests.length >= 1, "first task running");

	await p.store.submit(tab, "cancel-queued", "queue");
	const q1 = tab.items.findLast((i) => i.t === "user")!;
	await p.until(() => typeof q1.waits === "number", "q1 queued");
	await p.store.submit(tab, "edit-queued", "queue");
	const q2 = tab.items.findLast((i) => i.t === "user")!;
	await p.until(() => typeof q2.waits === "number", "q2 queued");

	await p.store.withdrawWaiting(tab, q1.waits as number, false);
	assert.ok(!tab.items.includes(q1), "cancelled queued message is gone");
	await p.store.withdrawWaiting(tab, q2.waits as number, true);
	assert.ok(!tab.items.includes(q2), "edited queued message left the thread");
	assert.equal(tab.draft, "edit-queued");
	assert.deepEqual(tab.awaiting, [], "withdrawn queued messages leave awaiting");

	go = true;
	await p.until(() => !tab.busy && p.answers().includes("first-done"), "first task to finish");
	const all = JSON.stringify(p.h.mock.state.requests);
	assert.ok(!all.includes("cancel-queued") && !all.includes("edit-queued"), "neither withdrawn queued message ran");
});

test("fresh conversation opens immediately without history fetch, and draft/stream/disk updates stay isolated", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	let historyCalls = 0;
	const origHistory = p.api.history;
	p.api.history = async (...args: Parameters<typeof origHistory>) => {
		historyCalls++;
		return origHistory(...args);
	};

	await p.store.newConversation("main");
	const tab = p.tab();
	assert.equal(tab.loaded, true, "new conversation is ready immediately with no skeleton");
	assert.equal(historyCalls, 0, "new conversation skips empty history fetch");

	// Draft changes only bump draftModel, not tab.v.
	const tabVBeforeDraft = tab.v;
	const draftVBefore = tab.draftModel.v;
	tab.draft = "typing";
	tab.touchDraft();
	assert.equal(tab.v, tabVBeforeDraft, "typing does not re-render the conversation transcript");
	assert.equal(tab.draftModel.v, draftVBefore + 1, "typing notifies composer subscribers");

	// Disk change notifications bump DISK and diskTick, not root store.v.
	await p.until(() => p.store.browserChecked, "startup browser check");
	const { DISK } = await p.load<typeof import("../../src/model.ts")>("model.ts");
	const storeVBeforeDisk = p.store.v;
	const diskVBefore = DISK.v;
	const tickBefore = p.store.diskTick;
	p.store.diskChanged();
	await p.until(() => p.store.diskTick > tickBefore, "diskTick to advance");
	assert.equal(p.store.v, storeVBeforeDisk, "diskChanged does not re-render root store subscribers");
	assert.equal(DISK.v, diskVBefore + 1);
	assert.equal(p.store.diskTick, tickBefore + 1);

	// First delta creates the answer row (touching tab.v); steady-state deltas touch only tab.streamModel.
	tab.roots.add(999);
	p.store.onEvents([{ id: 0, topic: `agent/${tab.agent}/delta`, ts: Date.now(), payload: { agent: tab.agent, session: tab.session, task: 999, root: 999, depth: 0, text: "Hello" } } as any]);
	const vBeforeStream = tab.v;
	const streamVBefore = tab.streamModel.v;
	p.store.onEvents([{ id: 1, topic: `agent/${tab.agent}/delta`, ts: Date.now(), payload: { agent: tab.agent, session: tab.session, task: 999, root: 999, depth: 0, text: " world" } } as any]);
	assert.equal(tab.v, vBeforeStream, "steady-state delta does not bump tab.v");
	assert.equal(tab.streamModel.v, streamVBefore + 1, "steady-state delta bumps tab.streamModel");
	assert.equal((tab.items.at(-1) as any).text, "Hello world");
});

test("when all model slots are full, an idle conversation shows queued status with live line position and can cancel or run when freed", async (t) => {
	const p = await openPage({ pine: { limits: { maxConcurrentRuns: 1 } }, agents: { main: {} } });
	t.after(() => p.close());

	let release = false;
	t.after(() => void (release = true));
	p.h.mock.state.scripts.hold = [{ until: () => release, text: "holder-done" }];

	// Occupy the only slot in a background session.
	const holder = p.h.pine.agents.submit({ agent: "main", session: "holder", prompt: "go @@REF:hold@@", trust: "owner" });
	await p.until(() => p.h.pine.agents.limiter.stats.active === 1, "holder occupies the sole slot");

	// User sends a prompt in an idle tab: it immediately reports queued at #1 of 1.
	const tab1 = p.tab();
	await p.until(() => tab1.loaded, "tab1 loaded");
	await p.store.submit(tab1, mockMsg([{ text: "first-done" }], "first-in-line "));
	await p.until(() => tab1.firstQueued?.position === 1 && tab1.firstQueued?.waiting === 1, "tab1 queued at #1 of 1");
	assert.equal(tab1.busy, false, "not actively running yet");
	assert.equal(tab1.isQueued, true);
	assert.equal(tab1.firstQueued?.active, 1);
	assert.equal(tab1.firstQueued?.max, 1);
	assert.equal(p.store.standing("main", [tab1.session]), "queued");

	// A second idle conversation queues behind it: #1 of 2 and #2 of 2 update live.
	await p.store.newConversation("main");
	const tab2 = p.tab();
	await p.store.submit(tab2, mockMsg([{ text: "second-done" }], "second-in-line "));
	await p.until(
		() => tab1.firstQueued?.position === 1 && tab1.firstQueued?.waiting === 2 && tab2.firstQueued?.position === 2 && tab2.firstQueued?.waiting === 2,
		"both tabs show live waiting line positions",
	);
	assert.equal(p.store.standing("main", [tab2.session]), "queued");

	// Cancelling tab1's queued prompt withdraws it and shifts tab2 to #1 of 1 immediately.
	await p.store.cancelQueued(tab1);
	await p.until(() => !tab1.isQueued && tab2.firstQueued?.position === 1 && tab2.firstQueued?.waiting === 1, "tab2 shifts to #1 after tab1 cancels");
	assert.ok(!tab1.items.some((i) => i.t === "user" && i.text.includes("first-in-line")), "cancelled queued owner prompt was withdrawn");

	// Reconciling with GET /status keeps queued state intact (as after a reload or reconnect).
	await p.store.refreshTaints();
	assert.equal(tab2.firstQueued?.position, 1);
	assert.equal(tab2.firstQueued?.waiting, 1);

	// Releasing the holder lets tab2 transition cleanly from queued to working to done.
	release = true;
	await p.h.pine.agents.wait(holder.id);
	await p.until(() => !tab2.isQueued && !tab2.busy && p.answers(tab2).includes("second-done"), "tab2 finishes after slot opens");
});
