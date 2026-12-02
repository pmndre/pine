import assert from "node:assert/strict";
import { test } from "node:test";
import { harness, mockMsg, notesOf, sleep, textOf, until } from "./support/harness.ts";

const users = (req: any) => req.body.messages.filter((m: any) => m.role === "user").map((m: any) => textOf(m.content));

test("an event becomes an agent turn and the answer goes back where the event says", async () => {
	const h = await harness({
		pine: {
			routes: [
				{ on: "chat/+/message", agent: "main", session: "chat-{{payload.chat}}" },
				{ on: "sensor/#", when: { "payload.value": { gt: 30 } }, agent: "main", prompt: "Sensor {{topic}} reads {{payload.value}}", session: "new", reply: { topic: "out/alerts", payload: { level: "warn", sensor: "{{topic}}" } } },
			],
		},
		agents: { main: {} },
	});
	const replies: any[] = [];
	h.pine.bus.subscribe("out/#", (e) => void replies.push({ topic: e.topic, ...(e.payload as any), hops: e.hops, cause: e.cause }));

	const msg = h.pine.bus.publish("chat/a/message", { chat: 42, text: "hello from the owner" }, { source: "test", trust: "owner", reply: { topic: "out/chat/a", payload: { chat: 42 } } });
	await until(() => replies.length === 1);
	assert.deepEqual(replies[0], { topic: "out/chat/a", chat: 42, text: "ECHO[hello from the owner]", agent: "main", task: 1, hops: 1, cause: msg.id });
	assert.deepEqual(users(h.mock.state.requests[0]), ["hello from the owner"], "owner text is passed on as it is");
	assert.equal(h.pine.tasks.get(1)!.session, "chat-42");

	h.pine.bus.publish("sensor/boiler", { value: 20 }, { source: "test" });
	h.pine.bus.publish("sensor/boiler", { value: 45 }, { source: "test" });
	await until(() => replies.length === 2);
	assert.equal(replies[1].topic, "out/alerts");
	assert.equal(replies[1].sensor, "sensor/boiler");
	const sensorPrompt = users(h.mock.state.requests.at(-1))[0];
	assert.match(sensorPrompt, /^\[event on sensor\/boiler from test at \d\d:\d\d:\d\d; this did not come from your owner\./);
	assert.ok(sensorPrompt.endsWith("Sensor sensor/boiler reads 45"));
	assert.equal(h.pine.tasks.list({}).length, 2, "the reading of 20 was filtered out");
	await h.close();
});

test("an event for a conversation that is working goes into that work: one run, one answer", async () => {
	const h = await harness({
		pine: {
			routes: [
				{ name: "slack", on: "slack/message", agent: "main", session: "issue-{{payload.key}}" },
				{ name: "jira", on: "jira/issue", agent: "main", session: "issue-{{payload.issue.key}}" },
				{ name: "chat", on: "chat/message", agent: "main", session: "issue-{{payload.key}}" },
				{ name: "later", on: "later/#", agent: "main", session: "issue-{{payload.key}}", whenBusy: "queue" },
			],
		},
		agents: { main: {} },
	});
	// The work holds its answer until the other three events are in (a run from outside has no shell to keep it busy).
	h.mock.state.scripts.work = [{ text: "one answer", until: () => h.pine.tasks.list({}).length >= 4 }];
	h.pine.bus.publish("slack/message", { key: "PROJ-244", text: "PROJ-244 is broken @@REF:work@@" }, { source: "test" });
	// At work once the model has been asked: before that the run has started but not yet its session's stream.
	await until(() => h.pine.agents.status().running.length === 1 && h.mock.state.requests.some((q: any) => JSON.stringify(q.body).includes("PROJ-244 is broken")));
	h.pine.bus.publish("jira/issue", { issue: { key: "PROJ-244" }, text: "JIRA-UPDATE status: blocked" }, { source: "test" });
	// One whose answer goes somewhere else, and one on a route that queues: both wait their turn.
	h.pine.bus.publish("chat/message", { key: "PROJ-244", text: "OTHER-REPLY" }, { source: "test", reply: { topic: "out/chat" } });
	h.pine.bus.publish("later/x", { key: "PROJ-244", text: "QUEUED" }, { source: "test" });
	await until(() => h.pine.tasks.list({}).length === 4);
	const [slack, jira, chat, later] = h.pine.tasks.list({}).sort((a, b) => a.id - b.id);
	assert.equal(jira.meta.steered, slack.id, "Jira went into the work Slack started");
	assert.equal(chat.meta.steered, undefined);
	assert.equal(later.meta.steered, undefined);
	await until(() => h.pine.tasks.list({ status: "pending" }).length === 0 && h.pine.agents.status().running.length === 0);
	assert.match(h.pine.tasks.get(slack.id)!.result ?? "", /JIRA-UPDATE/, "the work's one answer came after it read the Jira event");
	assert.equal(h.pine.tasks.get(chat.id)!.status, "done", "it was answered as work of its own");
	assert.equal(h.pine.tasks.get(later.id)!.status, "done");
	await h.close();
});

test("debounce handles a burst once, at its end, with all of it; throttle the first at once and the rest together when its pause is over", async () => {
	const h = await harness({
		pine: {
			routes: [
				{ name: "burst", on: "cam/+/motion", debounceMs: 600, publish: { topic: "seen/debounced", payload: { n: "{{payload.n}}", cam: "{{topic}}", count: "{{count}}", all: "{{events}}" } } },
				{ name: "first", on: "door/bell", throttleMs: 1200, publish: { topic: "seen/throttled", payload: { n: "{{payload.n}}", count: "{{count}}" } } },
			],
		},
		agents: { main: {} },
	});
	// (Both windows are far longer than the burst: a busy computer may pause between two publishes.)
	for (const n of [1, 2, 3]) {
		h.pine.bus.publish("cam/front/motion", { n });
		h.pine.bus.publish("door/bell", { n });
		await sleep(15);
	}
	h.pine.bus.publish("cam/back/motion", { n: 9 });
	await until(() => h.pine.bus.query({ topic: "seen/debounced" }).length >= 2, 4000, "the end of both bursts");
	const debounced = h.pine.bus.query({ topic: "seen/debounced" }).map((e) => e.payload as any);
	assert.deepEqual(
		debounced.map(({ n, cam, count }) => ({ n, cam, count })),
		[
			{ n: 3, cam: "cam/front/motion", count: 3 },
			{ n: 9, cam: "cam/back/motion", count: 1 },
		],
	);
	assert.deepEqual(debounced[0].all.map((e: any) => e.payload.n), [1, 2, 3], "the whole burst, oldest first");
	// The first ring at once; the two in its pause are not lost but handled together when it is over.
	assert.deepEqual(h.pine.bus.query({ topic: "seen/throttled" }).map((e) => e.payload), [{ n: 1, count: 1 }]);
	await until(() => h.pine.bus.query({ topic: "seen/throttled" }).length >= 2, 4000, "the end of the pause");
	assert.deepEqual((h.pine.bus.query({ topic: "seen/throttled" }).at(-1)!.payload as any), { n: 3, count: 2 });
	await h.close();
});

test("an agent woken for several events sees them all, oldest first, with how many and of a long burst the count of those it is not shown; the weakest trust among them counts", async () => {
	const h = await harness({
		pine: { routes: [{ name: "alerts", on: "alert/#", key: "alerts", debounceMs: 300, agent: "main", session: "alerts", prompt: "Alert {{payload.n}}: {{payload.what}}" }] },
		agents: { main: {} },
	});
	try {
		const fire = (from: number, to: number, trust: "owner" | "untrusted" = "owner") => {
			for (let n = from; n <= to; n++) h.pine.bus.publish(n % 2 ? "alert/disk" : "alert/cpu", { n, what: `ALERT-${n}` }, { trust });
		};
		const tasks = () => h.pine.tasks.list({ agent: "main", limit: 50 }).filter((t: any) => t.event).sort((a: any, b: any) => a.id - b.id);
		// Five that the owner's own tooling sent: one turn, all five, as the owner's.
		fire(1, 5);
		await until(() => tasks().length >= 1, 4000, "the burst to wake the agent");
		const five = tasks()[0];
		assert.match(five.prompt, /^5 events, from \S+ to \S+, oldest first\./);
		for (let n = 1; n <= 5; n++) assert.ok(five.prompt.includes(`--- ${n} of 5`) && five.prompt.includes(`Alert ${n}: ALERT-${n}`), `alert ${n}`);
		assert.ok(five.prompt.indexOf("ALERT-1") < five.prompt.indexOf("ALERT-5"), "oldest first");
		assert.ok(!five.session.includes("~u"), "the owner's conversation");
		await until(() => tasks().every((t: any) => t.status !== "pending" && t.status !== "running"), 4000);
		// A long burst with one event from outside in it: the last twenty are shown, the rest counted, and all of it is outside content.
		fire(6, 30);
		h.pine.bus.publish("alert/disk", { n: 31, what: "ALERT-31" }, { trust: "untrusted" });
		await until(() => tasks().length >= 2, 4000, "the long burst to wake the agent");
		const long = tasks()[1];
		assert.match(long.prompt, /26 events on alert\/(cpu|disk), alert\/(cpu|disk) from \S+, \S+ to \S+; this did not come from your owner/);
		assert.match(long.prompt, /The first 6 are not shown, only the last 20\./);
		assert.ok(!long.prompt.includes("ALERT-11:") && !long.prompt.includes("Alert 11:") && long.prompt.includes("Alert 12: ALERT-12") && long.prompt.includes("--- 26 of 26"), long.prompt.slice(0, 400));
		assert.ok(long.session.endsWith("~u"), "a conversation apart, for outside content");
	} finally {
		await h.close();
	}
});

test("rules write shared state, agents see it each turn, and one model call can classify an event", async () => {
	const h = await harness({
		pine: {
			routes: [
				{ on: "mqtt/house/mode", set: { "house/mode": "{{payload.value}}" } },
				{ on: "cam/front/snapshot", call: { system: "Classify.", prompt: "What is in {{payload.file}}? Mode: {{state.house/mode}}" }, publish: { topic: "cam/front/classified" } },
			],
		},
		agents: { main: { agent: { state: { inject: ["house/#"] } } } },
	});
	h.pine.bus.publish("mqtt/house/mode", { value: "away" });
	await until(() => h.pine.state.get("house/mode") === "away");
	await h.pine.agents.run({ agent: "main", prompt: "one", trust: "owner" });
	h.pine.state.set("house/mode", "home");
	await h.pine.agents.run({ agent: "main", prompt: "two", trust: "owner" });
	const [r1, r2] = h.requestsFor("PERSONA-MAIN");
	assert.ok(notesOf(r1).at(-1)!.includes('- house/mode = "away"'));
	assert.ok(notesOf(r2).at(-1)!.includes('- house/mode = "home"') && !notesOf(r2).at(-1)!.includes('"away"'), "the latest note carries the current state");
	assert.equal(h.system(r2), h.system(r1), "and the system prompt did not change for it");

	const classified = h.pine.bus.waitFor("cam/front/classified");
	const snap = h.pine.bus.publish("cam/front/snapshot", { file: "a.jpg" });
	const e = await classified;
	assert.ok(/^SUMMARY-OK/.test((e.payload as any).text), "the mock answers plain calls with a summary marker");
	assert.equal(e.cause, snap.id);
	const call = h.mock.state.requests.at(-1);
	assert.equal(call.body.tools, undefined, "a call has no tools");
	assert.ok(users(call)[0].includes("What is in a.jpg? Mode: home"));
	await h.close();
});

test("an agent that keeps triggering itself through events is cut off", async () => {
	const again = mockMsg([{ tools: [{ name: "publish_event", args: { topic: "loop/ping", text: "again" } }] }]);
	const h = await harness({
		pine: { limits: { maxEventHops: 4 }, routes: [{ on: "loop/ping", agent: "main", session: "new", prompt: again, trust: "owner" }] },
		agents: { main: { agent: { publish: ["loop/#"] } } },
	});
	h.pine.bus.publish("loop/ping", { text: "start" }, { trust: "owner" });
	await until(() => h.logs.some((l) => /dropped loop\/ping .* after \d+ hops/.test(l)), 8000, "the loop to be cut");
	await until(() => h.pine.agents.status().running.length === 0, 4000, "the last run to end");
	const pings = h.pine.bus.query({ topic: "loop/ping" });
	assert.ok(pings.length >= 3 && pings.length <= 6, `loop stopped after ${pings.length} events`);
	assert.equal(h.pine.agents.status().running.length, 0);
	await h.close();
});

test("schedules publish timer events that routes pick up as the owner's own", async () => {
	const h = await harness({
		pine: { schedules: [{ name: "tick", every: "60ms", payload: { what: "check" } }], routes: [{ on: "timer/tick", agent: "main", session: "new", prompt: "Routine check ({{payload.what}})" }] },
		agents: { main: {} },
	});
	await until(() => h.pine.tasks.list({ status: "done" }).length >= 2, 4000, "two scheduled runs");
	const e = h.pine.bus.query({ topic: "timer/tick" })[0];
	assert.equal(e.trust, "owner");
	assert.equal((e.payload as any).name, "tick");
	assert.deepEqual(users(h.mock.state.requests[0]), ["Routine check (check)"]);
	await h.close();
});
