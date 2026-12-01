// What pine publishes, as the page follows it without a window: the event log's tab, an event
// published as the owner, and the one warning about skill files pine cannot read, which pine's own
// event brings and takes away (test/support/page.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

type Kept = { topic: string; payload: unknown; trust: string };
/** The events the daemon keeps on a topic. */
const keptOn = async (p: Page, topic: string) => (await p.call("GET", `/events?topic=${topic}`)) as Kept[];
/** The topics the log's tab holds, oldest first. */
const topics = (p: Page) => p.tab().log.map((e) => e.topic);

test("the event log opens as a tab that holds what happened so far, and follows what happens next", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	// What happened before the log was open: an event by another hand, and a conversation's turn.
	await p.call("POST", "/events", { topic: "test/before", payload: 1 });
	await p.store.submit(tab, "said before the log was open");
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer");
	// The menu's Events, the palette's command.
	await p.store.command("events");
	const log = p.tab();
	assert.equal(log.kind, "events");
	assert.equal(log.logLoading, false);
	assert.equal(log.logError, undefined);
	assert.ok(topics(p).includes("test/before"), "what happened before it opened is in it");
	assert.ok(topics(p).some((x) => x.startsWith("agent/main/")), "and so is what the agent did");
	// The newest is last, and the text of an answer as it was written, piece by piece, is not a line of the log.
	const ids = log.log.map((e) => e.id);
	assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
	assert.ok(!topics(p).some((x) => /\/(delta|thinking|message)$/.test(x)));

	await p.call("POST", "/events", { topic: "test/follow", payload: { n: 2 } });
	await p.until(() => topics(p).includes("test/follow"), "the new event in the log");
	assert.ok(topics(p).indexOf("test/follow") > topics(p).indexOf("test/before"), "what came later stands later");
	assert.deepEqual(log.log.find((e) => e.topic === "test/follow")?.payload, { n: 2 });
	// It follows while another tab is in front, and what a conversation does meanwhile is in it once.
	p.store.activate(tab);
	await p.store.submit(tab, "said while the log was behind");
	await p.until(() => p.answers(tab).length === 2 && !tab.busy, "the second answer");
	await p.call("POST", "/events", { topic: "test/behind", payload: null });
	await p.until(() => log.log.some((e) => e.topic === "test/behind"), "an event that came while the log was behind");
	assert.equal(new Set(log.log.map((e) => e.id)).size, log.log.length, "no event is in it twice");
	// Asked for again, it is the same tab.
	await p.store.command("events");
	assert.equal(p.store.active, log);
	assert.equal(p.store.tabs.filter((x) => x.kind === "events").length, 1);
});

test("an event is published from the page as the owner, with its topic and its payload as JSON", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await p.store.openEvents();
	// The form is the store's to open and close.
	p.store.setPublishing(true);
	assert.equal(p.store.publishing, true);
	assert.deepEqual(await keptOn(p, "house/mode"), [], "opening the form sends nothing");
	assert.equal(await p.store.publish("house/mode", { value: "away" }), true);
	p.store.setPublishing(false);
	assert.equal(p.store.publishing, false);
	// The daemon got the topic, the payload as JSON, from the owner.
	assert.deepEqual((await keptOn(p, "house/mode")).map((e) => [e.payload, e.trust]), [[{ value: "away" }, "owner"]]);
	await p.until(() => topics(p).includes("house/mode"), "the published event in the log");
	assert.deepEqual(p.tab().log.find((e) => e.topic === "house/mode")?.payload, { value: "away" });
	// With no payload it is null, as from the form left empty.
	assert.equal(await p.store.publish("house/empty", null), true);
	assert.deepEqual((await keptOn(p, "house/empty")).map((e) => [e.payload, e.trust]), [[null, "owner"]]);
});

test("a request that waits for an answer opens no dialog while the form to publish is open, and is asked once it closes", async (t) => {
	const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } } } });
	t.after(() => p.close());
	const tab = p.tab();
	p.store.setPublishing(true);
	await p.store.submit(tab, mockMsg([{ tools: [{ name: "bash", args: { command: "echo meanwhile" } }] }, { text: "done" }], "run it "));
	await p.until(() => tab.approvals.size === 1, "the approval to be asked");
	assert.equal(p.store.asking, undefined, "the form is not covered by a dialog");
	p.store.setPublishing(false);
	assert.equal(p.store.asking, [...tab.approvals.keys()][0]);
	await p.store.decide(p.store.asking!, true);
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer after the yes");
});

test("skill files pine cannot read are said in one warning however many there are, which goes once they are put right", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());
	const names = ["otter-kit", "heron-kit"];
	const file = (name: string) => path.join(p.h.home, "skills", name, "SKILL.md");
	const skill = (name: string, description: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\nhub\n`;
	const write = (name: string, description: string) => {
		fs.mkdirSync(path.dirname(file(name)), { recursive: true });
		fs.writeFileSync(file(name), skill(name, description));
	};
	// pine looks again when a run starts or ends: any conversation's will do.
	const run = () => p.call("POST", "/agents/scout/prompt", { prompt: "hello", session: "unread" });
	const about = (name: string) => p.toasts.filter((x) => `${String(x.title ?? "")} ${String(x.description ?? "")}`.includes(name));
	assert.equal(about("-kit").length, 0);
	// A colon and a space in an unquoted value is not YAML.
	for (const name of names) write(name, "Kit: for tests");
	await run();
	await p.until(() => about(names[0]).length === 1, "the warning about the skill files");
	assert.equal(about("-kit").length, 1, "one for all of them");
	assert.deepEqual(about(names[1]), about(names[0]), "which names both");
	const warning = about("-kit")[0];
	assert.equal(warning.type, "warning");
	assert.equal(warning.timeout, 0, "it stays until they are put right or the owner closes it");
	// Another run with the same files: it is not said again.
	await run();
	await p.until(async () => ((await p.call("GET", "/tasks?agent=scout&limit=20")) as Array<{ status: string }>).filter((x) => x.status === "done").length === 2, "the second run to end");
	await p.store.checkSkills();
	assert.deepEqual(about("-kit"), [warning]);

	for (const name of names) write(name, '"Kit: for tests"');
	await run();
	await p.until(() => about("-kit").length === 0, "the warning to go once the files can be read");
});

test("the warning about unread skill files is said again when they are other files than before, also after the owner closed it", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	/** The owner closes a toast: it is no longer among the open ones. */
	const close = (id: string) => void p.toasts.splice(p.toasts.findIndex((x) => x.id === id), 1);
	const bad = (name: string) => {
		const dir = path.join(p.h.home, "skills", name);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Kit: for tests\n---\n\nhub\n`);
	};
	const about = (name: string) => p.toasts.filter((x) => String(x.description ?? "").includes(name));
	bad("otter-kit");
	await p.store.checkSkills();
	assert.equal(about("otter-kit").length, 1);
	// Closed by the owner: the same files are not said again.
	close(about("otter-kit")[0].id);
	await p.store.checkSkills();
	assert.equal(about("otter-kit").length, 0);
	// One more: said again, once, for both.
	bad("heron-kit");
	await p.store.checkSkills();
	assert.equal(about("heron-kit").length, 1);
	assert.deepEqual(about("otter-kit"), about("heron-kit"));
});
