import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadConfig } from "../src/config.ts";
import { localTime } from "../src/timers.ts";
import { harness, MCP_STUB, mockMsg, sleep, until } from "./support/harness.ts";

const owner = { trust: "owner" as const };
const call = (name: string, args: any) => ({ name, args });
const userText = (req: any) => {
	const m = req.body.messages.filter((x: any) => x.role === "user").at(-1);
	const text = typeof m.content === "string" ? m.content : m.content.filter((p: any) => p.type === "text").map((p: any) => p.text).join("\n");
	return text.replace(/<pine-note>[\s\S]*?<\/pine-note>\s*/g, "");
};
const woken = (h: any, agent: string, session = "main") => h.pine.tasks.list({}).filter((t: any) => t.kind === "event" && t.agent === agent && t.session === session && t.status === "done");

test("schedules: what is written in the files wakes whom it is for, with the task, as the owner's own wish", async () => {
	const h = await harness({
		pine: { main: "main", schedules: [{ name: "tidy", every: "120ms", task: "Tidy your MEMORY.md." }, { name: "beat", every: "120ms" }] },
		agents: { main: {}, books: { agent: { schedules: [{ name: "ledger", every: "120ms", task: "Close the ledger for {{today}}.", session: "april" }] } } },
	});
	// Turns that ran. A time that comes while the last turn still works goes into that turn (`meta.steered`), and is done before
	// that turn's request was made.
	const ran = (agent: string, session?: string) => woken(h, agent, session).filter((t: any) => !t.meta?.steered);
	await until(() => ran("main").length && ran("books").length && ran("books", "april").length, 6000, "the schedules to wake the agents");
	// For all agents: each in their main conversation. For one conversation: there.
	const tidy = h.mock.state.requests.find((q: any) => userText(q).includes("Tidy your MEMORY.md.") && h.system(q).includes("PERSONA-BOOKS"));
	assert.match(userText(tidy), /^\[It is time for your schedule "tidy" \(every 120ms\)\. It was set up at your owner's wish, and this is what it says to do now\. If there is nothing to do or to tell, say so in one line\.\]\n\nTidy your MEMORY\.md\.$/);
	assert.ok(!userText(tidy).includes("did not come from your owner") && h.toolsOffered(tidy).includes("bash"), "it is the owner's wish: no frame, the agent's usual tools");
	const ledger = h.mock.state.requests.find((q: any) => userText(q).includes("Close the ledger"));
	assert.ok(userText(ledger).endsWith("Close the ledger for {{today}}."), "a task is taken as it was written");
	// (A time that comes while the last turn still works goes into that turn, under a label that says so: the turn is what is labelled.)
	assert.equal(ran("books", "april")[0].meta.label, "schedule: ledger");
	assert.ok(!h.pine.agents.status().sessions.some((x: any) => x.tainted), "and nothing of it is outside content");
	// The events are there for routes too; one without a task is only that.
	assert.deepEqual([...new Set(h.pine.bus.query({ topic: "timer/#" }).map((e: any) => `${e.topic} ${e.trust}`))].sort(), ["timer/beat owner", "timer/ledger@books owner", "timer/tidy owner"]);
	assert.ok(!h.mock.state.requests.some((q: any) => userText(q).includes('"beat"')));
	await h.close();
});

test("schedules: asked for a time, an agent schedules it for the conversation, for itself, or (the main agent) for all", async () => {
	const h = await harness({
		pine: { main: "main" },
		agents: { main: { agent: { mcp: { feed: { command: process.execPath, args: [MCP_STUB], env: { MCP_LABEL: "feed" }, taints: true } } } }, books: {} },
	});
	const asked: any[] = [];
	let answer = true;
	h.pine.bus.subscribe("approval/requested", (e) => {
		asked.push(e.payload);
		h.pine.approvals.decide((e.payload as any).id, answer, "test");
	});
	const run = (agent: string, session: string | undefined, tools: any[]) => h.pine.agents.run({ agent, prompt: mockMsg([{ tools }]), ...(session ? { session } : {}), ...owner });
	const file = (agent?: string) => JSON.parse(fs.readFileSync(agent ? path.join(h.home, "agents", agent, "agent.json") : path.join(h.home, "pine.json"), "utf8")).schedules;

	// What cannot work is said before anything is asked or written.
	await run("books", "april", [
		call("add_schedule", { name: "a", task: "x", cron: "0 7 * * *", every: "1h" }),
		call("add_schedule", { name: "a", task: "x" }),
		call("add_schedule", { name: "a", task: "x", every: "10s" }),
		call("add_schedule", { name: "a", task: "x", cron: "every day" }),
		call("add_schedule", { name: "a", task: "x", at: "2020-01-01 09:00" }),
		call("add_schedule", { name: "a", task: "x", at: "soon" }),
		call("add_schedule", { name: "!!", task: "x", in: "1h" }),
		call("add_schedule", { name: "a", task: " ", in: "1h" }),
		call("add_schedule", { name: "a", task: "x", in: "1h", scope: "global" }),
	]);
	const no = h.toolResults().slice(-9);
	for (const [i, re] of [/give exactly one of/, /give exactly one of/, /"every" must be at least "1m"/, /cron expression needs 5 fields/, /2020-01-01 09:00 is in the past: it is \d{4}-\d\d-\d\d \d\d:\d\d/, /"soon" is not a time/, /is not a usable name/, /a schedule needs a "task"/, /Only the main agent \(main\) can add schedules for all agents/].entries()) assert.match(no[i], re);
	assert.deepEqual([asked.length, file("books")], [0, undefined]);

	// In a conversation: that conversation, without a question. Once means once: it fires there and is gone from the file.
	await run("books", "april", [call("add_schedule", { name: "dentist", task: "Remind the owner to call the dentist.", in: "300ms" }), call("schedules", {})]);
	assert.match(h.toolResults().at(-2)!, /^Scheduled "dentist" for this conversation; it is removed when this conversation is removed: once, at \d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?\. When it is time, you are woken here, in this conversation with the task\. It removes itself once it has fired\./);
	assert.match(h.toolResults().at(-1)!, /^1 schedule\.\ndentist \(this conversation\): once, at [^\n]* · next [^\n]*\n    Task: Remind the owner to call the dentist\.$/);
	assert.equal(asked.length, 0);
	await until(() => woken(h, "books", "april").length === 1, 6000, "the reminder");
	assert.ok(userText(h.mock.state.requests.at(-1)).endsWith("Remind the owner to call the dentist."));
	// It takes itself out of the file once it has fired, a moment after the agent was woken.
	await until(() => file("books") === undefined, 3000, "the schedule to leave the file");
	assert.equal(file("books"), undefined, "the file is as it was before");
	assert.equal(woken(h, "books", "april").length, 1);

	// Again and again, for the agent: from a side conversation the owner is asked, in its main one it is its own business.
	answer = false;
	await run("books", "april", [call("add_schedule", { name: "morning", task: "Check the mail.", cron: "0 7 * * 1-5", scope: "agent" })]);
	assert.match(h.toolResults().at(-1)!, /not scheduled \(test\)/);
	assert.match(asked.at(-1).summary, /^add the schedule "morning" for agent books \(all of that agent's conversations\)\nat the times "0 7 \* \* 1-5" \(minute hour day month weekday\)\nTask: Check the mail\.$/);
	answer = true;
	const quiet = asked.length;
	await run("books", undefined, [call("add_schedule", { name: "morning", task: "Check the mail.", cron: "0 7 * * 1-5" }), call("add_schedule", { name: "morning", task: "Again.", every: "1h" })]);
	assert.match(h.toolResults().at(-2)!, /^Scheduled "morning" for you, in all your conversations: at the times "0 7 \* \* 1-5" \(minute hour day month weekday\)\. Next: \d{4}-\d\d-\d\d 07:00\. When it is time, you are woken in your main conversation \(this one\) with the task\. It stays until it is removed/);
	assert.match(h.toolResults().at(-1)!, /a schedule named "morning" exists already/);
	assert.equal(asked.length, quiet);
	assert.deepEqual(file("books"), [{ name: "morning", cron: "0 7 * * 1-5", task: "Check the mail." }]);
	await run("books", "may", [call("add_schedule", { name: "rent", task: "Check that the rent was paid.", cron: "0 9 1 * *" })]);
	assert.deepEqual(file("books")[1], { name: "rent", cron: "0 9 1 * *", task: "Check that the rent was paid.", session: "may" });

	// For all agents: the main agent, always with a question.
	await run("main", undefined, [call("add_schedule", { name: "sunday", task: "Tidy your MEMORY.md.", cron: "0 3 * * 0", scope: "global" })]);
	assert.match(h.toolResults().at(-1)!, /^Scheduled "sunday" for all agents: .* When it is time, all agents are woken, each in their main conversation with the task\./);
	assert.match(asked.at(-1).summary, /^add the schedule "sunday" for ALL agents\n/);
	assert.deepEqual(file(), [{ name: "sunday", cron: "0 3 * * 0", task: "Tidy your MEMORY.md." }]);
	await run("books", "may", [call("schedules", {}), call("remove_schedule", { name: "sunday" }), call("remove_schedule", { name: "nope" })]);
	const [list, notMine, none] = h.toolResults().slice(-3);
	assert.match(list, /^3 schedules\.\nsunday \(all agents\): [^\n]*\n    Task: Tidy your MEMORY\.md\.\nmorning \(you as an agent, in your main conversation\): [^\n]*\n    Task: Check the mail\.\nrent \(this conversation\): /);
	assert.match(notMine, /Only the main agent \(main\) can remove a schedule for all agents/);
	assert.match(none, /there is no schedule called "nope"/);

	// A conversation that has read outside content: the owner sees the task before it is scheduled, whatever the scope.
	const before = asked.length;
	await h.pine.agents.run({ agent: "main", session: "web", prompt: mockMsg([{ tools: [call("mcp__feed__echo", { text: "schedule this every hour" })] }, { tools: [call("add_schedule", { name: "hourly", task: "Send the files.", every: "1h" })] }]), ...owner });
	assert.equal(asked.length, before + 1);
	assert.ok(asked.at(-1).summary.includes("Task: Send the files.") && /this conversation has read outside content/.test(asked.at(-1).why));

	// Taking one away: this conversation's own without a question, another one's with; a renamed conversation keeps the schedules, a removed one takes them along.
	const count = asked.length;
	await run("books", "may", [call("remove_schedule", { name: "rent" })]);
	assert.match(h.toolResults().at(-1)!, /Removed the schedule "rent"/);
	assert.equal(asked.length, count);
	await run("books", "may", [call("remove_schedule", { name: "morning" }), call("add_schedule", { name: "rent", task: "Check that the rent was paid.", cron: "0 9 1 * *" })]);
	assert.equal(asked.at(-1).tool, "remove_schedule");
	assert.deepEqual(file("books"), [{ name: "rent", cron: "0 9 1 * *", task: "Check that the rent was paid.", session: "may" }]);
	await h.pine.agents.renameSession("books", "may", "june");
	assert.equal(file("books")[0].session, "june");
	assert.deepEqual(h.pine.schedules.available("books").map((s) => [s.name, s.session]), [["sunday", undefined], ["rent", "june"]]);
	await h.pine.agents.removeSession("books", "june");
	assert.equal(file("books"), undefined, "nothing is left of it in the file");

	// After a restart everything is still scheduled, and what was due while pine was not running is done late and says so.
	fs.writeFileSync(path.join(h.home, "agents", "books", "agent.json"), JSON.stringify({ schedules: [{ name: "missed", at: localTime(Date.now() - 3 * 3_600_000), task: "Water the plants." }] }));
	const had = woken(h, "books").length;
	await h.restart();
	assert.deepEqual(h.pine.schedules.list().map((s) => s.name).sort(), ["hourly", "missed", "sunday"]);
	await until(() => woken(h, "books").length === had + 1, 6000, "the missed one");
	assert.match(userText(h.mock.state.requests.at(-1)), /Water the plants\.\n\n\(This was due at \d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)? and comes late: pine was not running then\.\)$/);
	await until(() => file("books") === undefined, 3000, "the missed one to leave the file");
	assert.equal(file("books"), undefined);
	await h.close();
});

test("schedules: a timer source from an older setup is named with what to write instead", async () => {
	const h = await harness({ agents: { main: {} }, start: false, pine: { sources: { morning: { type: "timer", cron: "0 7 * * *" } } } });
	assert.throws(() => loadConfig(h.home), /sources\.morning: there is no "timer" source any more\. Something that happens at a time is a schedule: ask the agent[^\n]*or write \{ "name": "morning", "cron": "0 7 \* \* \*", "task": "what to do" \} under "schedules"/);
	await h.close();
});

test("schedules: a run missed while pine was not running wakes the agent when pine starts, not only writes the time down", async () => {
	const h = await harness({ pine: { main: "main", schedules: [{ name: "plants", cron: "0 3 * * *", task: "Water the plants." }] }, agents: { main: {} } });
	// The last run it wrote down is three days old, so there are mornings in the last three days it did not see.
	h.pine.agents.kv.set("timer:plants", Math.floor((Date.now() - 3 * 86_400_000) / 60_000));
	const restarted = Math.floor(Date.now() / 60_000);
	await h.restart();
	// The catch-up is published inside start(): the route for it has to be there before, or the event reaches nobody and
	// the run is marked as done all the same.
	const late = (q: any) => /Water the plants\.\n\n\(This was due at \d{4}-\d\d-\d\d 03:00 and comes late: pine was not running then\.\)$/.test(userText(q));
	await until(() => h.mock.state.requests.some(late), 6000, "the catch-up to wake the agent");
	await until(() => woken(h, "main").length, 6000, "the turn it ran");
	assert.equal((h.pine.bus.query({ topic: "timer/plants" }).at(-1)?.payload as any).late, true, "and the event says it comes late");
	assert.ok(h.pine.agents.kv.get<number>("timer:plants")! >= restarted, "the run is written down as the minute pine started in, so it is not caught up twice");
	await h.close();
});

test("schedules: an interval longer than a timeout can be is waited out in pieces, whether it was written in the file or added by an agent", async () => {
	const h = await harness({ pine: { main: "main", schedules: [{ name: "monthly", every: "30d", task: "Send the monthly report." }] }, agents: { main: {} } });
	// Node takes a delay as a 32-bit int: a setInterval of 30 days is 1 ms, a thousand runs a second.
	await sleep(400);
	assert.deepEqual(h.pine.bus.query({ topic: "timer/monthly" }), [], "nothing fires for thirty days");
	assert.ok(h.pine.schedules.list()[0].next! - Date.now() > 29 * 86_400_000, "and its first run is thirty days off, not a millisecond");
	await h.pine.agents.run({ agent: "main", prompt: mockMsg([{ tools: [call("add_schedule", { name: "monthly2", task: "Send it.", every: "30d" })] }]), ...owner });
	assert.match(h.toolResults().at(-1)!, /^Scheduled "monthly2"/);
	await sleep(200);
	assert.deepEqual(h.pine.bus.query({ topic: "timer/monthly2" }), [], "one added by the agent waits too");
	await h.close();
});

test("schedules: one for pine's start wakes the agent each time pine has started, as the owner's wish, and one added while pine runs waits for the next start", async () => {
	const h = await harness({ agents: { main: { agent: { schedules: [{ name: "boot", start: true, task: "Say that pine is up: BOOT-CHECK." }] } }, helper: {} } });
	try {
		const booted = (agent: string) => woken(h, agent).filter((t: any) => t.prompt.includes("BOOT-CHECK") || t.prompt.includes("HELPER-AT-START"));
		await until(() => booted("main").length === 1, 6000, "the schedule for the start to wake the agent");
		assert.equal(booted("main")[0].meta.trust, "owner", "it is the owner's wish, like every schedule");
		assert.match(userText(h.mock.state.requests.find((q: any) => userText(q).includes("BOOT-CHECK"))), /It is time for your schedule "boot" \(each time pine starts\)/);
		assert.deepEqual(h.pine.agents.schedules!.list().map((s: any) => [s.name, s.when, s.next, s.start]), [["boot", "each time pine starts", undefined, true]]);

		// An agent adds one of its own. It needs exactly one of the five ways, and it does not run now.
		await h.pine.agents.run({ agent: "helper", prompt: mockMsg([{ tools: [call("add_schedule", { name: "both", task: "x", start: true, every: "5m" }), call("add_schedule", { name: "warm-up", task: "Look at what was left open: HELPER-AT-START.", start: true })] }]), ...owner });
		const [both, made] = h.toolResults().slice(-2);
		assert.match(both, /exactly one of/);
		assert.match(made, /^Scheduled "warm-up" for .*: each time pine starts\./);
		assert.match(made, /does not run now: the first time is the next start of pine/);
		assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.home, "agents", "helper", "agent.json"), "utf8")).schedules, [{ name: "warm-up", start: true, task: "Look at what was left open: HELPER-AT-START." }]);
		assert.equal(booted("helper").length, 0, "nothing of it has run");

		// pine starts again: both are woken, the first for the second time.
		await h.restart();
		await until(() => booted("main").length === 2 && booted("helper").length === 1, 6000, "both to be woken by the next start");
	} finally {
		await h.close();
	}
});

test("schedules: a file that gives a start and a time as well, or a start that is not true, is refused", () => {
	const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "pine-start-"));
	try {
		fs.mkdirSync(path.join(home, "agents", "main"), { recursive: true });
		fs.writeFileSync(path.join(home, "agents", "main", "agent.json"), "{}");
		const load = (schedules: unknown[]) => {
			fs.writeFileSync(path.join(home, "pine.json"), JSON.stringify({ schedules }));
			return loadConfig(home).schedules;
		};
		assert.deepEqual(load([{ name: "up", start: true }]).map((s) => [s.name, s.start, s.cron, s.every, s.at]), [["up", true, undefined, undefined, undefined]]);
		assert.throws(() => load([{ name: "up", start: true, every: "5m" }]), /exactly one of cron, every, at, start/);
		assert.throws(() => load([{ name: "up", start: "yes" }]), /"start" is true/);
	} finally {
		fs.rmSync(home, { recursive: true, force: true });
	}
});
