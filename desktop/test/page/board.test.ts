// A conversation's board in the page, without a window: an agent that splits a job among a pool of
// sub-agents, what the tab holds of the board that results, the owner's hand on it (an answer to a
// task that waits for them, a task of their own, one removed, the board cleared), and a swarm
// started in the conversation (test/support/page.ts).
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

/** The tasks of a board, as the daemon has them: number, state, who gave it out. */
const tasksOf = async (p: Page, board: number) => (await p.api.board(board)).tasks.map((x) => [x.id, x.state, x.by]);

/**
 * A page whose main agent gave a job to a pool of two sub-agents: one leaves a note with markup in it and
 * is done, one asks a question and waits. The conversation's board is then the tab's.
 */
async function pooled(t: TestContext) {
	const p = await openPage({ agents: { main: { agent: { subagents: { maxParallel: 2 } } } } });
	t.after(() => p.close());
	p.h.mock.state.scripts.a = [{ tools: [{ name: "board_post", args: { type: "note", text: "The reference is tokens.css <b>not bold</b>" } }] }, { text: "a is consistent" }];
	p.h.mock.state.scripts.b = [{ tools: [{ name: "board_done", args: { id: 2, outcome: "blocked", result: "teal or blue?" } }] }, { text: "asked" }];
	const tab = p.tab();
	await p.until(() => tab.boardTick > 0, "the tab to have asked for its boards");
	assert.equal(tab.boards.length, 0, "no board before any work was given out");
	await p.store.submit(tab, mockMsg([{ tools: [{ name: "subagent", args: { pool: true, note: "Measure against tokens.css", tasks: ["check folder a @@REF:a@@", "check folder b @@REF:b@@"] } }] }, { text: "Both folders are checked." }], "Check the folders. "));
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	await p.until(() => tab.boards.length === 1 && tab.boards[0].counts.done === 1 && tab.boards[0].counts.blocked === 1, "the board to come to the tab by itself");
	return { p, tab, board: tab.boards[0].id };
}

test("a conversation's board comes to its tab with the work the agent gives out, and says who has what", async (t) => {
	const { p, tab, board } = await pooled(t);
	// The conversation's own board, with one task settled and one that waits for an answer.
	const brief = tab.boards[0];
	assert.deepEqual([brief.scope, brief.agent, brief.session], ["local", tab.agent, tab.session]);
	assert.deepEqual([brief.counts.open, brief.counts.taken, brief.counts.done, brief.counts.blocked, brief.counts.failed], [0, 0, 1, 1, 0]);
	const view = await p.api.board(board);
	// A task the agent gave out is the agent's; the one that is done has its result, the one that waits says what it asks.
	assert.deepEqual(view.tasks.map((x) => [x.id, x.state, x.by, x.result]), [[1, "done", "main", "a is consistent"], [2, "blocked", "main", "teal or blue?"]]);
	// What the agent told all of its sub-agents stands there once, and the board keeps which tasks it is for.
	const told = view.notes.filter((n) => n.text.includes("Measure against tokens.css"));
	assert.equal(told.length, 1);
	assert.deepEqual(told[0].data, { tasks: [1, 2] });
	// What a sub-agent wrote is handed to the page as the text it wrote, markup and all.
	assert.ok(view.notes.some((n) => n.text === "The reference is tokens.css <b>not bold</b>"), JSON.stringify(view.notes.map((n) => n.text)));
});

test("the owner answers a task that waits for them, adds a task of their own and takes it off again, and the tab follows each", async (t) => {
	const { p, tab, board } = await pooled(t);
	const counts = () => tab.boards[0]?.counts;
	// The answer: the task is open again, with the answer as a note of the owner's on what was asked.
	await p.api.boardAct(2, "answer", "teal");
	await p.until(() => counts()?.blocked === 0 && counts()?.open === 1, "the tab to show the answered task as open");
	const answered = await p.api.board(board);
	assert.equal(answered.tasks.find((x) => x.id === 2)!.state, "open");
	const note = answered.notes.at(-1)!;
	assert.deepEqual([note.text, note.data, note.by], ["teal", { question: "teal or blue?" }, "owner"]);

	// A task of the owner's own: open, and theirs. Then taken off the board again.
	const added = await p.api.boardPost(board, "look at the footer too");
	await p.until(() => counts()?.open === 2, "the tab to show the owner's task");
	const mine = (await p.api.board(board)).tasks.find((x) => x.id === added.id)!;
	assert.deepEqual([mine.text, mine.state, mine.by], ["look at the footer too", "open", "owner"]);
	await p.api.boardAct(added.id, "remove");
	await p.until(() => counts()?.open === 1, "the tab to show the board without the owner's task");
	assert.deepEqual(await tasksOf(p, board), [[1, "done", "main"], [2, "open", "main"]]);
});

test("a board that is cleared is gone from the tab, and a first task of the owner's makes the conversation a new one", async (t) => {
	const { p, tab, board } = await pooled(t);
	await p.api.boardRemove(board);
	await p.until(() => tab.boards.length === 0, "the tab to have no board");
	assert.deepEqual(await p.api.allBoards(), []);
	// With no board there is still somewhere to write a first task: the conversation itself.
	const first = await p.api.boardPost({ agent: tab.agent, session: tab.session }, "start over with the header");
	await p.until(() => tab.boards.length === 1 && tab.boards[0].counts.open === 1, "the new board to come to the tab");
	assert.equal(tab.boards[0].id, first.board);
	assert.deepEqual([tab.boards[0].agent, tab.boards[0].session], [tab.agent, tab.session]);
});

/** How a swarm stood each time pine reported it in the conversation: its status, and "checking" while its answer is checked. */
const stood = (p: Page) => p.tab().items.flatMap((i) => (i.t === "swarm" ? [i.swarm.status === "active" && i.swarm.checking ? "checking" : i.swarm.status] : []));

test("a swarm started in a conversation says how it stands until it is done, shows the job once as the owner's message, and has its work on the conversation's board", async (t) => {
	const p = await openPage({ agents: { main: { agent: { subagents: { maxParallel: 2 } } } } });
	t.after(() => p.close());
	const tab = p.tab();
	const { mock } = p.h;
	// The lead hands out one piece and answers; pine has that answer checked by a sub-agent it starts itself.
	// (Both are told the job, which names the script: who is asking is read from what it was told last.)
	Object.defineProperty(mock.state.scripts, "lead", {
		configurable: true,
		get: () => {
			const said = JSON.stringify(mock.state.requests.at(-1)?.body.messages.filter((m: any) => m.role === "user").at(-1) ?? "");
			if (said.includes("Check the answer below")) return [{ text: "Compared it with the shelves, it matches.\n\nPASS" }];
			return [{ tools: [{ name: "subagent", args: { tasks: ["sort the first shelf @@REF:piece@@"] } }] }, { text: "SWARM-ANSWER every shelf is sorted" }];
		},
	});
	mock.state.scripts.piece = [{ text: "shelf one sorted" }];
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.setSwarm(tab, "sort the archive @@REF:lead@@");
	await p.until(() => tab.swarm?.status === "done", "the swarm to be done");
	// Each step of it was said in the conversation: at work, its answer being checked, done.
	const states = stood(p);
	assert.equal(states[0], "active");
	assert.ok(states.includes("checking"), `the check of the answer was said: ${states}`);
	assert.equal(states.at(-1), "done");
	assert.equal((await p.api.swarm(tab.agent, tab.session)).swarm?.status, "done");
	assert.ok(p.answers().some((a) => a.includes("SWARM-ANSWER every shelf is sorted")), "the lead's answer is in the conversation");
	// The job is shown once, as the owner's message: what pine told the lead and the checker, which both quote the job, is no message.
	const owners = tab.items.filter((i) => i.t === "user");
	assert.deepEqual(owners.map((i) => i.text), ["sort the archive @@REF:lead@@"]);
	// The check ran after the lead's turn: no group of steps in the conversation is still at work.
	await p.until(() => !tab.busy && tab.items.every((i) => i.t !== "work" || i.done), "every group of steps to be closed");
	// Its work is on the conversation's board: the piece and the check of the answer, both done.
	await p.until(() => tab.boards.length === 1 && tab.boards[0].counts.done === 2, "the board with the piece and the check, both done");
	assert.deepEqual([tab.boards[0].agent, tab.boards[0].session], [tab.agent, tab.session]);
	const tasks = (await p.api.board(tab.boards[0].id)).tasks;
	assert.deepEqual(tasks.map((x) => x.state), ["done", "done"]);
	assert.ok(tasks[0].text.includes("sort the first shelf"), tasks[0].text);
});

test("a swarm that is paused is the tab's as paused, and ending it takes it off the conversation", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	// A lead that is still at its first step when the swarm is paused.
	let go = false;
	t.after(() => (go = true));
	p.h.mock.state.scripts.slow = [{ until: () => go, text: "never" }];
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.setSwarm(tab, "sort the cellar @@REF:slow@@");
	await p.until(() => tab.swarm?.status === "active" && tab.swarm.round >= 1, "the swarm to be at work");
	await p.store.setSwarm(tab, "pause");
	await p.until(() => tab.swarm?.status === "paused", "the tab to have the swarm as paused");
	assert.equal((await p.api.swarm(tab.agent, tab.session)).swarm?.status, "paused");
	assert.equal(stood(p).at(-1), "paused");
	await p.store.setSwarm(tab, "clear");
	await p.until(() => tab.swarm === undefined, "the swarm to be gone from the tab");
	assert.equal((await p.api.swarm(tab.agent, tab.session)).swarm, undefined);
	// Nothing to clear a second time: said, and nothing changes.
	const before = p.toasts.length;
	await p.store.setSwarm(tab, "clear");
	assert.equal(p.toasts.length, before + 1);
	go = true;
	await p.store.stop(tab);
	await p.until(() => !tab.busy, "the lead's turn to end");
});
