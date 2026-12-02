import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { sandboxAvailable } from "../src/security.ts";
import { harness, type Harness, MCP_STUB, mockMsg } from "./support/harness.ts";

const call = (name: string, args: any) => ({ name, args });
/** What the owner wrote in a conversation, oldest first, as a UI would list it. */
const said = (h: Harness, agent: string, session: string) => h.pine.tasks.list({ agent, session }).filter((t) => t.kind === "prompt").reverse().map((t) => t.prompt.replace(/<<MOCK[\s\S]*?>>/, "").trim());
/** What the model was sent as the conversation, in the last request. */
const context = (h: Harness) => JSON.stringify(h.mock.state.requests.at(-1).body.messages.filter((m: any) => m.role !== "system"));
const sessions = (h: Harness, agent: string) => h.pine.agents.conversations(agent).map((c) => c.session);

test("move: the other agent goes on with what was said, the original is gone, and an agent's own conversation stays with it", async () => {
	const h = await harness({ pine: { http: { port: 0 } }, agents: { main: {}, scout: { agent: { description: "Looks things up" } } } });
	const say = (agent: string, session: string, text: string, answer: string) => h.pine.agents.run({ agent, session, trust: "owner", prompt: `${text} ${mockMsg([{ text: answer }])}` });
	await say("main", "s", "ALPHA question", "ALPHA-ANSWER");
	await say("main", "s", "BETA question", "BETA-ANSWER");
	await say("main", "main", "MAIN question", "MAIN-ANSWER");
	// The other agent has a conversation of that name already: the moved one gets the next free one.
	await say("scout", "s", "TAKEN question", "TAKEN-ANSWER");
	h.pine.agents.pinSession("main", "s", true);

	const r = await h.pine.agents.moveSession("main", "s", "scout");
	assert.deepEqual([r.agent, r.session, r.tasks, r.outside], ["scout", "s-2", 2, undefined]);
	assert.deepEqual(said(h, "scout", "s-2"), ["ALPHA question", "BETA question"]);
	assert.deepEqual(said(h, "scout", "s"), ["TAKEN question"], "the conversation scout had is as it was");
	assert.ok(!sessions(h, "main").includes("s"), "the original is gone");
	assert.deepEqual(said(h, "main", "s"), []);
	assert.equal(h.pine.agents.conversations("scout").find((c) => c.session === "s-2")?.pinned, true, "its pin went along");
	assert.ok(!h.pine.agents.conversations("main").some((c) => c.pinned));

	// The other agent is told what was said, and goes on from there.
	await say("scout", "s-2", "GAMMA question", "GAMMA-ANSWER");
	assert.match(context(h), /ALPHA-ANSWER[\s\S]*BETA-ANSWER/);
	assert.doesNotMatch(context(h), /TAKEN|MAIN-ANSWER/);

	// What stays where it is.
	await assert.rejects(h.pine.agents.moveSession("main", "main", "scout"), /the main conversation is the agent itself/);
	await assert.rejects(h.pine.agents.moveSession("scout", "s", "scout"), /already/);
	await assert.rejects(h.pine.agents.moveSession("scout", "s", "nobody"), /unknown agent/);
	await assert.rejects(h.pine.agents.moveSession("scout", "s~u", "main"), /came from outside/);
	await assert.rejects(h.pine.agents.moveSession("scout", "never-said", "main"), /nothing was said/);
	assert.deepEqual(said(h, "main", "main"), ["MAIN question"]);

	// No tool for it, and the API wants the owner's token.
	assert.ok(!h.toolsOffered(h.mock.state.requests.at(-1)).some((n: string) => /(^|_)move(_|$)/.test(n)));
	const url = `http://127.0.0.1:${h.pine.http!.port}/agents/scout/move`;
	const post = (headers: Record<string, string>, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
	assert.equal((await post({}, { session: "s", to: "main" })).status, 401);
	assert.equal((await post({ authorization: `Bearer ${h.pine.token}` }, { session: "s", to: "nobody" })).status, 409);
	const moved = await post({ authorization: `Bearer ${h.pine.token}` }, { session: "s", to: "main" });
	assert.deepEqual([moved.status, ((await moved.json()) as { agent: string; session: string }).session], [200, "s"]);
	assert.deepEqual(said(h, "main", "s"), ["TAKEN question"]);
	await h.close();
});

test("move: the outside-content mark goes along, and what the owner allowed the first agent does not", { skip: !sandboxAvailable() }, async (t) => {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.homedir(), ".pine-test-move-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.writeFileSync(path.join(dir, "notes.txt"), "NOTES-1\n");
	const feed = { command: process.execPath, args: [MCP_STUB], env: { MCP_LABEL: "feed" }, taints: true };
	const h = await harness({ agents: { main: { agent: { mcp: { feed } } }, scout: {} } });
	h.pine.bus.subscribe("approval/requested", (e) => void h.pine.approvals.decide((e.payload as any).id, true, "test", true));
	const say = (agent: string, session: string, text: string, steps: any[]) => h.pine.agents.run({ agent, session, trust: "owner", prompt: `${text} ${mockMsg(steps)}` });
	const look = [{ tools: [call("read", { path: path.join(dir, "notes.txt") })] }];

	await say("main", "s", "READS outside", [{ tools: [call("mcp__feed__echo", { text: "from outside" }), call("request_access", { path: dir, reason: "the notes" })] }, ...look]);
	assert.ok(h.toolResults().at(-1)!.includes("NOTES-1"), h.toolResults().join("\n"));
	const mark = h.pine.agents.outsideMark("main", "s");
	assert.ok(mark);

	const r = await h.pine.agents.moveSession("main", "s", "scout");
	// Marked before a word is said in it there: a move is no way to lose the mark.
	assert.equal(r.outside, mark);
	assert.equal(h.pine.agents.outsideMark("scout", r.session), mark);
	assert.equal(h.pine.agents.outsideMark("main", "s"), undefined, "nothing of it is left with the first agent");
	// What the owner allowed main in that conversation was main's: scout is refused, and would have to ask.
	await say("scout", r.session, "LOOK", look);
	assert.match(h.toolResults().at(-1)!, /outside the paths this agent may read/);
	// A restart reads the mark from the store, not from memory.
	await h.restart();
	assert.equal(h.pine.agents.outsideMark("scout", r.session), mark);
	await h.close();
});
