import assert from "node:assert/strict";
import test from "node:test";
import { bgCircuitTiming } from "../src/agents.ts";
import { harness, mockMsg, until } from "./support/harness.ts";

const owner = { trust: "owner" as const, kind: "prompt" as const, priority: 10 };

test("multi-topic background events from the same sourceKey coalesce under one cap and keep drop counts", async () => {
	const h = await harness({ agents: { main: { agent: { taskTimeoutSec: 2 } } } });
	let release = false;
	h.mock.state.scripts.busy = [{ until: () => release, text: "NEVER" }];
	const first = h.pine.agents.submit({ agent: "main", session: "s", prompt: "@@REF:busy@@", ...owner });
	await until(() => h.pine.tasks.get(first.id)?.status === "running" && h.mock.state.requests.length >= 1, 5000, "first task at model");

	// Distinct topic labels, same canonical event.source -> must share one 3-item steering cap.
	for (let i = 1; i <= 6; i++) {
		h.pine.agents.submit({
			agent: "main",
			session: "s",
			kind: "event",
			label: `mqtt: sensor/${i}`,
			event: { id: i, topic: `source/mqtt/sensor/${i}`, payload: {}, ts: Date.now(), source: "source:mqtt", hops: 0, trust: "untrusted" },
			prompt: `sensor-msg #${i}`,
			whenBusy: "steer",
			trust: "owner",
		});
	}
	await until(() => h.pine.tasks.get(first.id)?.status === "failed", 8000, "first timed out");
	release = true;
	await until(() => h.pine.tasks.list({ agent: "main", limit: 30 }).some((t) => t.meta.requeued && t.kind === "event" && t.status === "done"), 5000, "coalesced requeued turn done");

	const requeued = h.pine.tasks.list({ agent: "main", limit: 30 }).filter((t) => t.meta.requeued && t.kind === "event");
	assert.equal(requeued.length, 1, "all 6 multi-topic events coalesced into 1 turn");
	assert.equal(requeued[0].meta.coalesced?.dropped, 3, "drop count preserved in structured metadata");
	for (const i of [1, 2, 3]) assert.ok(!requeued[0].prompt.includes(`sensor-msg #${i}`), `earlier event #${i} dropped`);
	for (const i of [4, 5, 6]) assert.ok(requeued[0].prompt.includes(`sensor-msg #${i}`), `latest event #${i} kept`);
	await h.close();
});

test("pending background events from the same source coalesce in-place and never lock out owner prompts", async () => {
	const h = await harness({ pine: { limits: { maxQueuedPerAgent: 2 } }, agents: { main: {} } });
	let release = false;
	h.mock.state.scripts.hold = [{ until: () => release, text: "FIRST" }];
	const first = h.pine.agents.submit({ agent: "main", session: "s", prompt: "@@REF:hold@@", ...owner });
	await until(() => h.pine.tasks.get(first.id)?.status === "running" && h.mock.state.requests.length >= 1, 5000, "first running");

	// Queue 6 background events from the same source while lane "s" is busy -> coalesced into 1 pending task.
	const ids = new Set<number>();
	for (let i = 1; i <= 6; i++) {
		const t = h.pine.agents.submit({
			agent: "main",
			session: "s",
			kind: "event",
			label: `syslog: line-${i}`,
			event: { id: i, topic: "source/syslog/line", payload: {}, ts: Date.now(), source: "source:syslog", hops: 0, trust: "untrusted" },
			prompt: `syslog #${i}`,
			whenBusy: "queue",
			trust: "owner",
		});
		ids.add(t.id);
	}
	assert.equal(ids.size, 1, "6 queued alerts from one source collapsed into 1 pending task");

	// Fill remaining background queue slot with a second source, hitting maxQueuedPerAgent=2.
	h.pine.agents.submit({
		agent: "main",
		session: "s",
		kind: "event",
		label: "other: alert",
		event: { id: 99, topic: "source/other/alert", payload: {}, ts: Date.now(), source: "source:other", hops: 0, trust: "untrusted" },
		prompt: "other alert",
		whenBusy: "queue",
		trust: "owner",
	});
	// A third distinct background source is rejected at maxQueuedPerAgent=2...
	assert.throws(() =>
		h.pine.agents.submit({
			agent: "main",
			session: "s",
			kind: "event",
			label: "third: alert",
			event: { id: 100, topic: "source/third/alert", payload: {}, ts: Date.now(), source: "source:third", hops: 0, trust: "untrusted" },
			prompt: "third alert",
			whenBusy: "queue",
			trust: "owner",
		}),
	);
	// ...but an interactive owner prompt is still accepted!
	const ownerTask = h.pine.agents.submit({ agent: "main", session: "s", prompt: mockMsg([{ text: "OWNER-OK" }]), ...owner });
	assert.ok(ownerTask.id > 0);

	release = true;
	await until(() => h.pine.tasks.get(ownerTask.id)?.status === "done", 5000, "owner prompt completed");
	const coalesced = h.pine.tasks.get([...ids][0])!;
	assert.equal(coalesced.status, "done");
	assert.equal(coalesced.meta.coalesced?.dropped, 3);
	for (const i of [1, 2, 3]) assert.ok(!coalesced.prompt.includes(`syslog #${i}`));
	for (const i of [4, 5, 6]) assert.ok(coalesced.prompt.includes(`syslog #${i}`));
	await h.close();
});

test("finally requeue failure when queue is full does not wedge the conversation", async () => {
	const h = await harness({ pine: { limits: { maxQueuedPerAgent: 1 } }, agents: { main: { agent: { taskTimeoutSec: 2 } } } });
	let releaseA = false;
	let releaseB = false;
	h.mock.state.scripts.a = [{ until: () => releaseA, text: "A" }];
	h.mock.state.scripts.b = [{ until: () => releaseB, text: "B" }];
	const a = h.pine.agents.submit({ agent: "main", session: "sa", prompt: "@@REF:a@@", ...owner });
	await until(() => h.pine.tasks.get(a.id)?.status === "running" && h.mock.state.requests.length >= 1, 5000, "a at model");
	const b = h.pine.agents.submit({ agent: "main", session: "sb", prompt: "@@REF:b@@", ...owner });
	await until(() => h.pine.tasks.get(b.id)?.status === "running" && h.mock.state.requests.length >= 2, 5000, "b at model");

	// Steer a background event into "sa" (which will time out and try to requeue in finally),
	// and occupy the 1 pending slot on "sb" so submit() throws "too many queued tasks".
	h.pine.agents.submit({ agent: "main", session: "sa", kind: "event", label: "srcA: x", prompt: "alert A", whenBusy: "steer", trust: "owner" });
	h.pine.agents.submit({ agent: "main", session: "sb", kind: "event", label: "srcB: y", prompt: "alert B", whenBusy: "queue", trust: "owner" });

	await until(() => h.pine.tasks.get(a.id)?.status === "failed", 8000, "sa timed out cleanly despite queue-full requeue");
	releaseA = true;
	releaseB = true;

	// Conversation "sa" must NOT be wedged: a new owner prompt runs and finishes immediately.
	const follow = await h.pine.agents.run({ agent: "main", session: "sa", prompt: mockMsg([{ text: "RECOVERED" }]), ...owner });
	assert.equal(follow.status, "done");
	assert.equal(follow.text, "RECOVERED");
	await h.close();
});

test("background circuit breaker pauses failing agent events and resets on owner prompt", async (t) => {
	const orig = { ...bgCircuitTiming };
	t.after(() => Object.assign(bgCircuitTiming, orig));
	bgCircuitTiming.threshold = 2;
	bgCircuitTiming.baseMs = 60_000;

	const h = await harness({ agents: { main: {} } });
	const opened: any[] = [];
	h.pine.bus.subscribe("pine/circuit-open", (e) => void opened.push(e.payload));

	// Two consecutive background failures trip the breaker.
	h.mock.state.failNext.push({ status: 401, body: { error: { message: "expired oauth" } } });
	const t1 = h.pine.agents.submit({ agent: "main", session: "s", kind: "event", label: "alerts: 1", prompt: "alert 1", trust: "owner" });
	await until(() => h.pine.tasks.get(t1.id)?.status === "failed", 5000, "first bg failure");

	h.mock.state.failNext.push({ status: 401, body: { error: { message: "expired oauth" } } });
	const t2 = h.pine.agents.submit({ agent: "main", session: "s", kind: "event", label: "alerts: 2", prompt: "alert 2", trust: "owner" });
	await until(() => h.pine.tasks.get(t2.id)?.status === "failed", 5000, "second bg failure");
	assert.equal(opened.length, 1, "circuit-open event published once");

	// Next background event is dropped immediately without touching the model or SQLite.
	const reqsBefore = h.mock.state.requests.length;
	const dropped = h.pine.agents.submit({ agent: "main", session: "s", kind: "event", label: "alerts: 3", prompt: "alert 3", trust: "owner" });
	assert.equal(dropped.id, 0);
	assert.equal(dropped.status, "cancelled");
	assert.equal(h.mock.state.requests.length, reqsBefore);

	// An interactive owner prompt resets the breaker so subsequent events work again.
	const recovered = await h.pine.agents.run({ agent: "main", session: "s", prompt: mockMsg([{ text: "BACK" }]), ...owner });
	assert.equal(recovered.status, "done");
	const t4 = h.pine.agents.submit({ agent: "main", session: "s", kind: "event", label: "alerts: 4", prompt: mockMsg([{ text: "ALERT-OK" }]), trust: "owner" });
	assert.ok(t4.id > 0);
	await until(() => h.pine.tasks.get(t4.id)?.status === "done", 5000, "background event works after reset");
	await h.close();
});

test("fresh background events respect maxBackgroundPerAgent and never starve interactive owner prompts", async () => {
	const h = await harness({
		pine: { limits: { maxConcurrentRuns: 4, maxBackgroundPerAgent: 1 } },
		agents: { main: {} },
	});
	let releaseBg = false;
	h.mock.state.scripts.bg = [{ until: () => releaseBg, text: "BG-DONE" }];

	const bg1 = h.pine.agents.submit({ agent: "main", session: "new", kind: "event", label: "alerts: 1", prompt: "@@REF:bg@@", trust: "owner", priority: 0 });
	const bg2 = h.pine.agents.submit({ agent: "main", session: "new", kind: "event", label: "alerts: 2", prompt: "@@REF:bg@@", trust: "owner", priority: 0 });
	const bg3 = h.pine.agents.submit({ agent: "main", session: "new", kind: "event", label: "alerts: 3", prompt: "@@REF:bg@@", trust: "owner", priority: 0 });

	await until(() => h.pine.tasks.get(bg1.id)?.status === "running" && h.mock.state.requests.length >= 1, 5000, "first bg running");
	// Even while bg1..bg3 are active/queued, an interactive owner prompt completes immediately.
	const interactive = await h.pine.agents.run({ agent: "main", session: "chat", prompt: mockMsg([{ text: "FAST-OWNER" }]), ...owner });
	assert.equal(interactive.status, "done");
	assert.equal(interactive.text, "FAST-OWNER");
	// Verify bg2 and bg3 stayed pending behind maxBackgroundPerAgent=1.
	assert.equal(h.pine.tasks.get(bg2.id)?.status, "pending");
	assert.equal(h.pine.tasks.get(bg3.id)?.status, "pending");

	releaseBg = true;
	await until(() => [bg1, bg2, bg3].every((t) => h.pine.tasks.get(t.id)?.status === "done"), 5000, "all bg finished");
	await h.close();
});

test("unauthenticated webhook probes do not exhaust a signed webhook source's delivery quota", async () => {
	const h = await harness({
		pine: {
			http: { port: 0 },
			sources: { gh: { type: "webhook", secret: "signed-hook-secret-1234", start: "always" } },
		},
		agents: { main: {} },
	});
	const received: any[] = [];
	h.pine.bus.subscribe("source/gh/#", (e) => void received.push(e.payload));

	const url = `http://127.0.0.1:${h.pine.http!.port}/hook/gh`;
	// Send 50 unauthenticated probes (below per-peer 60/min fail cap) -> each returns 401 and must NOT consume the "gh" delivery bucket.
	for (let i = 0; i < 50; i++) {
		const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer wrong" }, body: JSON.stringify({ probe: i }) });
		assert.equal(res.status, 401);
	}
	// Send 80 signed deliveries: 50 + 80 = 130 > 120, so this would hit 429 if bad probes counted against the "gh" bucket.
	for (let i = 0; i < 80; i++) {
		const good = await fetch(url, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer signed-hook-secret-1234" }, body: JSON.stringify({ n: i }) });
		assert.equal(good.status, 202, `signed delivery #${i} should succeed`);
	}
	await until(() => received.length === 80, 2000, "all 80 signed deliveries received");
	await h.close();
});
