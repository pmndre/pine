import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ConfigError, effectiveMcp, loadConfig } from "../src/config.ts";
import { Limiter } from "../src/limiter.ts";
import { Bus, Kv, openDb, TaskStore } from "../src/store.ts";
import { parseCron } from "../src/timers.ts";
import { callTiming, createLogger, matchWhen, parseDuration, render, renderDeep, speedOf, speedText, topicMatches } from "../src/util.ts";
import { harness, sleep } from "./support/harness.ts";

test("topic patterns follow MQTT rules", () => {
	assert.ok(topicMatches("cam/+/motion", "cam/front/motion"));
	assert.ok(!topicMatches("cam/+/motion", "cam/front/door/motion"));
	assert.ok(topicMatches("cam/#", "cam/front/door/motion"));
	assert.ok(topicMatches("cam/#", "cam"));
	assert.ok(topicMatches("#", "anything/at/all"));
	assert.ok(!topicMatches("cam/front", "cam/front/motion"));
});

test("templates and filters", () => {
	const ctx = { payload: { text: "hi", n: 3, nested: { a: [1, 2] } }, topic: "t/x" };
	assert.equal(render("{{payload.text}} on {{topic}} {{payload.missing}}|{{payload.nested}}", ctx), 'hi on t/x |{"a":[1,2]}');
	assert.deepEqual(renderDeep({ a: "{{payload.n}}", b: ["x{{payload.n}}"] }, ctx), { a: 3, b: ["x3"] });
	assert.ok(matchWhen({ "payload.n": 3, "payload.text": { regex: "^h" } }, ctx));
	assert.ok(!matchWhen({ "payload.n": { gt: 3 } }, ctx));
	assert.ok(matchWhen({ "payload.missing": { exists: false }, "payload.n": { in: [1, 3] } }, ctx));
	assert.equal(parseDuration("15m"), 900_000);
});

test("cron expressions", () => {
	const at = (s: string) => new Date(s);
	assert.ok(parseCron("0 9 * * *")(at("2026-11-10T09:00:00")));
	assert.ok(!parseCron("0 9 * * *")(at("2026-11-10T09:01:00")));
	assert.ok(parseCron("*/15 8-18 * * 1-5")(at("2026-11-10T08:45:00")));
	assert.ok(!parseCron("*/15 8-18 * * 1-5")(at("2026-11-08T08:45:00"))); // a Sunday
	assert.ok(parseCron("0 9 * * 2,5")(at("2026-11-10T09:00:00"))); // a Tuesday
	assert.ok(parseCron("0 0 1 * 7")(at("2026-11-08T00:00:00"))); // day-of-month OR Sunday
	assert.throws(() => parseCron("61 * * * *"));
});

test("the limiter orders by priority and lends a slot while a run waits for others", async () => {
	const lim = new Limiter(1);
	const order: string[] = [];
	const parent = await lim.acquire(0);
	const low = lim.acquire(0).then((s) => (order.push("low"), s.release()));
	const high = lim.acquire(5).then((s) => (order.push("high"), s.release()));
	// The parent waits for two "children" at once; both need the single slot.
	await parent.suspend(async () => {
		await Promise.all([low, high]);
	});
	assert.deepEqual(order, ["high", "low"]);
	assert.equal(lim.stats.active, 1);
	parent.release();
	assert.equal(lim.stats.active, 0);
});

test("the limiter applies a new limit live: raising wakes waiting runs in priority order and lowering holds them until below the new limit", async () => {
	const lim = new Limiter(1);
	const order: string[] = [];
	const first = await lim.acquire(0);
	const low = lim.acquire(0).then((s) => (order.push("low"), s));
	const high = lim.acquire(10).then((s) => (order.push("high"), s));
	const mid = lim.acquire(5).then((s) => (order.push("mid"), s));
	assert.deepEqual(lim.stats, { active: 1, waiting: 3, max: 1 });

	// Raising from 1 to 3 wakes the two highest-priority waiters immediately.
	lim.setMax(3);
	const [sHigh, sMid] = await Promise.all([high, mid]);
	assert.deepEqual(order, ["high", "mid"]);
	assert.deepEqual(lim.stats, { active: 3, waiting: 1, max: 3 });

	// Lowering below active holds the remaining waiter until active drops below the new limit.
	lim.setMax(1);
	assert.deepEqual(lim.stats, { active: 3, waiting: 1, max: 1 });
	first.release();
	assert.deepEqual(lim.stats, { active: 2, waiting: 1, max: 1 });
	sHigh.release();
	assert.deepEqual(lim.stats, { active: 1, waiting: 1, max: 1 });
	sMid.release();
	const sLow = await low;
	assert.deepEqual(order, ["high", "mid", "low"]);
	assert.deepEqual(lim.stats, { active: 1, waiting: 0, max: 1 });
	sLow.release();

	// Non-positive values clamp to 1; non-finite values are ignored.
	lim.setMax(0);
	assert.equal(lim.stats.max, 1);
	lim.setMax(4);
	lim.setMax(Number.NaN);
	lim.setMax(Number.POSITIVE_INFINITY);
	assert.equal(lim.stats.max, 4);
});

test("configuration problems are reported together and name the file", async () => {
	const h = await harness({ agents: { main: {} }, start: false });
	fs.writeFileSync(path.join(h.home, "pine.json"), JSON.stringify({ main: "nobody", routes: [{ on: "x", agent: "ghost" }, { on: "y" }], mcp: { bad: {} }, http: { hooks: { open: {} } }, plugins: ["pine:telegram"], ui: { toolCalls: "all" } }));
	fs.writeFileSync(path.join(h.home, "agents", "main", "agent.json"), JSON.stringify({ delegates: ["ghost"], token: "${PINE_TEST_UNSET_VAR}" }));
	assert.throws(() => loadConfig(h.home), (e: any) => {
		assert.ok(e instanceof ConfigError);
		const all = e.problems.join("\n");
		for (const expected of ['main agent "nobody"', 'unknown agent "ghost"', "needs one of agent, call, ask, publish, set, run", 'mcp.bad needs "command", "url" or "pine"', "PINE_TEST_UNSET_VAR is not set", 'needs a "secret"', "pine.json: plugins: plugins are gone. Telegram, MQTT and watched folders are event sources now", "ui.toolCalls is one of compact, standard, extended"]) assert.ok(all.includes(expected), `missing: ${expected}\n${all}`);
		assert.ok(!all.includes("no model"), "no model is how a new home starts, not a problem");
		return true;
	});
	await h.close();
});

test("secrets from .env fill the configuration but never enter the process environment", async () => {
	const h = await harness({
		pine: { mcp: { g: { command: "x", env: { KEY: "${PINE_TEST_SECRET}" } } } },
		agents: { main: {} },
		files: { ".env": "PINE_TEST_SECRET=s3cr3t-value-123\n" },
		start: false,
	});
	const cfg = loadConfig(h.home);
	assert.equal(cfg.mcp.g.env?.KEY, "s3cr3t-value-123");
	assert.equal(process.env.PINE_TEST_SECRET, undefined);
	assert.ok(cfg.secrets.includes("s3cr3t-value-123"));
	await h.close();
});

test("MCP servers: global ones reach the agents they name, own ones only their agent", async () => {
	const h = await harness({
		pine: { mcp: { everyone: { command: "a" }, onlyb: { command: "b", agents: ["b"] }, off: { command: "c", enabled: false } } },
		agents: { a: { agent: { mcp: { mine: { command: "d" } } } }, b: { agent: { globalMcp: ["everyone"] } }, c: { agent: { globalMcp: false, mcp: { everyone: { command: "override" } } } } },
		start: false,
	});
	const cfg = loadConfig(h.home);
	assert.deepEqual(Object.keys(effectiveMcp(cfg, cfg.agents.a)).sort(), ["everyone", "mine"]);
	assert.deepEqual(Object.keys(effectiveMcp(cfg, cfg.agents.b)), ["everyone"]);
	assert.deepEqual(effectiveMcp(cfg, cfg.agents.c), { everyone: { command: "override" } });
	await h.close();
});

test("events are stored, delivered by pattern, and a failing subscriber does not affect others", async () => {
	const h = await harness({ agents: { main: {} } });
	const { bus } = h.pine;
	const seen: string[] = [];
	bus.subscribe("cam/+/motion", () => {
		throw new Error("boom");
	});
	bus.subscribe("cam/#", (e) => void seen.push(e.topic));
	const first = bus.publish("cam/front/motion", { n: 1 }, { source: "test" });
	const second = bus.publish("cam/front/idle", { n: 2 }, { source: "test", cause: first, hop: true });
	bus.publish("telemetry/x", 1, { persist: false });
	await bus.drain();
	assert.deepEqual(seen, ["cam/front/motion", "cam/front/idle"]);
	assert.equal(second.cause, first.id);
	assert.equal(second.hops, 1);
	assert.equal(first.trust, "untrusted");
	assert.deepEqual(bus.query({ topic: "cam/#" }).map((e) => e.id), [first.id, second.id]);
	assert.equal(bus.query({ topic: "telemetry/#" }).length, 0);
	assert.throws(() => bus.publish("cam/+/x"));
	assert.ok(h.logs.some((l) => l.includes("boom")));
	await h.close();
});

test("event queries find matches past any number of other rows, and an exact topic is matched exactly", (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-events-"));
	const db = openDb(dir);
	t.after(() => {
		db.close();
		fs.rmSync(dir, { recursive: true, force: true });
	});
	const bus = new Bus(db, createLogger("silent"));
	const ids = (q: Parameters<Bus["query"]>[0]) => bus.query(q).map((e) => e.id);
	const noise = (topic: string, n = 50) => {
		for (let i = 0; i < n; i++) bus.publish(topic);
	};
	const start = bus.publish("start").id;
	noise("cam/a/idle");
	const old = [bus.publish("cam/a/motion", { n: 1 }).id, bus.publish("cam/b/motion", { n: 2 }).id];
	noise("cam/b/idle");
	noise("a/bc");
	noise("a/b/c");
	const exact = bus.publish("a/b").id;
	noise("pq", 1);
	const root = bus.publish("p").id;
	noise("pq", 1);
	const child = bus.publish("p/q").id;
	assert.deepEqual(ids({ topic: "cam/+/motion", after: start, limit: 2 }), old, "forward");
	assert.deepEqual(bus.query({ topic: "cam/+/motion", limit: 2 }).map((e) => [e.id, e.payload]), [[old[0], { n: 1 }], [old[1], { n: 2 }]], "latest, oldest first, with payloads");
	assert.deepEqual(ids({ topic: "p/#", after: start }), [root, child], "trailing # matches the parent topic, not a sibling sharing its letters");
	assert.deepEqual(ids({ topic: "a/b", after: start }), [exact]);

	// %, _ and \ in a topic are literal characters, not wildcards of SQL.
	const literal = ["a%c", "a_c", "a\\c"].map((s) => {
		bus.publish(`${s.replace(/[^a-z]/g, "z")}/x`);
		bus.publish(`${s.replace(/[^a-z]/g, "")}/x`);
		return [s, bus.publish(`${s}/x`).id] as const;
	});
	for (const [s, id] of literal) {
		assert.deepEqual(ids({ topic: `${s}/+`, after: start }), [id], `${s}/+`);
		assert.deepEqual(ids({ topic: `${s}/x`, after: start }), [id], `${s}/x`);
	}

	// Limits: none below 1, the default for what is not a number, at most 1000.
	noise("many/x", 1001);
	assert.deepEqual(bus.query({ topic: "many/+", limit: 0 }), []);
	assert.deepEqual(bus.query({ topic: "many/+", limit: -1 }), []);
	assert.equal(bus.query({ topic: "many/+", limit: Number.NaN }).length, 100);
	assert.equal(bus.query({ topic: "many/+", limit: 5000 }).length, 1000);
	assert.equal(bus.query({ topic: "many/x", limit: 5000 }).length, 1000);

	// A scan that stopped at its limit leaves nothing open: writes, queries and VACUUM go on.
	assert.equal(bus.query({ topic: "many/#", limit: 1 }).length, 1);
	const later = bus.publish("many/y").id;
	assert.deepEqual(ids({ topic: "many/+", limit: 1 }), [later]);
	db.exec("VACUUM");
});

test("event trace queries follow the causal tree in order, combine with filters and limits, and resist cycles", (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-trace-"));
	const db = openDb(dir);
	t.after(() => {
		db.close();
		fs.rmSync(dir, { recursive: true, force: true });
	});
	const bus = new Bus(db, createLogger("silent"));
	const causeIndex = (db.prepare("PRAGMA index_list('events')").all() as Array<{ name: string; partial: number }>).find((r) => r.name === "events_cause");
	assert.equal(causeIndex?.partial, 1, "events_cause is a partial index on events(cause) WHERE cause IS NOT NULL");

	const root = bus.publish("in/mail", { n: 0 });
	const unrelated = bus.publish("other/root", { n: 99 });
	const branchA = bus.publish("route/a", { n: 1 }, { cause: root, hop: true });
	const unrelatedChild = bus.publish("other/child", { n: 100 }, { cause: unrelated, hop: true });
	const branchB = bus.publish("route/b", { n: 2 }, { cause: root, hop: true });
	const leafA1 = bus.publish("work/a/done", { n: 3 }, { cause: branchA, hop: true });
	const leafB1 = bus.publish("work/b/done", { n: 4 }, { cause: branchB, hop: true });
	const leafA2 = bus.publish("work/a/failed", { n: 5 }, { cause: branchA, hop: true });

	const traceIds = (q: Parameters<Bus["query"]>[0]) => bus.query(q).map((e) => e.id);
	assert.deepEqual(traceIds({ trace: root.id }), [root.id, branchA.id, branchB.id, leafA1.id, leafB1.id, leafA2.id], "full causal tree oldest first, excluding unrelated events");
	assert.deepEqual(traceIds({ trace: branchA.id }), [branchA.id, leafA1.id, leafA2.id], "tracing a descendant returns its own subtree");
	assert.deepEqual(traceIds({ trace: unrelated.id }), [unrelated.id, unrelatedChild.id]);

	// Topic (exact and wildcard) filters the matched tree without stopping traversal at non-matching parents.
	assert.deepEqual(traceIds({ trace: root.id, topic: "work/+/done" }), [leafA1.id, leafB1.id]);
	assert.deepEqual(traceIds({ trace: root.id, topic: "work/a/failed" }), [leafA2.id]);
	assert.deepEqual(traceIds({ trace: root.id, topic: "other/#" }), []);

	// Forward paging with after + limit starts from the root, not the tail.
	assert.deepEqual(traceIds({ trace: root.id, limit: 2 }), [root.id, branchA.id]);
	assert.deepEqual(traceIds({ trace: root.id, after: branchA.id, limit: 2 }), [branchB.id, leafA1.id]);
	assert.deepEqual(traceIds({ trace: root.id, topic: "work/+/done", after: leafA1.id }), [leafB1.id]);

	// Missing or invalid trace ids and non-positive limits return empty.
	assert.deepEqual(traceIds({ trace: 999_999 }), []);
	for (const bad of [0, -1, 1.5, Number.NaN]) assert.deepEqual(traceIds({ trace: bad }), []);
	assert.deepEqual(traceIds({ trace: root.id, limit: 0 }), []);
	assert.deepEqual(traceIds({ trace: root.id, limit: -5 }), []);

	// Cycle protection: a corrupt back-edge terminates cleanly without duplicating rows.
	db.prepare("UPDATE events SET cause = ? WHERE id = ?").run(leafA1.id, root.id);
	assert.deepEqual(traceIds({ trace: root.id }), [root.id, branchA.id, branchB.id, leafA1.id, leafB1.id, leafA2.id]);

	// Bounded by the 1000-row cap even when a tree exceeds 1000 events, and early stop leaves no open cursor.
	const wide = bus.publish("wide/root");
	for (let i = 0; i < 1005; i++) bus.publish("wide/leaf", i, { cause: wide, hop: true });
	assert.equal(traceIds({ trace: wide.id }).length, 1000);
	assert.equal(traceIds({ trace: wide.id, limit: Number.NaN }).length, 1000);
	assert.equal(traceIds({ trace: wide.id, limit: 5000 }).length, 1000);
	assert.equal(traceIds({ trace: wide.id, topic: "wide/+", limit: 5000 }).length, 1000);
	assert.equal(traceIds({ trace: wide.id, topic: "wide/#", limit: 1 }).length, 1);
	db.exec("VACUUM");
});

test("GET /events?trace=<id> returns the causal tree over HTTP and rejects invalid trace ids", async (t) => {
	const h = await harness({
		pine: {
			http: { port: 0 },
			routes: [
				{ name: "step1", on: "in/start", set: { "trace/seen": "{{payload.n}}" }, publish: { topic: "mid/step", payload: { n: "{{payload.n}}" } } },
				{ name: "step2", on: "mid/step", publish: { topic: "out/done", payload: { n: "{{payload.n}}" } } },
			],
		},
		agents: { main: {} },
	});
	t.after(() => h.close());
	const base = `http://127.0.0.1:${h.pine.http!.port}`;
	const auth = { authorization: `Bearer ${h.pine.token}` };
	const get = async (url: string, headers: Record<string, string> = auth) => {
		const res = await fetch(`${base}${url}`, { headers });
		return { status: res.status, body: (await res.json()) as any };
	};

	const pub = await fetch(`${base}/events`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ topic: "in/start", payload: { n: 7 } }) });
	assert.equal(pub.status, 202);
	const rootId = ((await pub.json()) as { id: number }).id;
	h.pine.bus.publish("unrelated/ping", { ok: true });
	await h.pine.bus.drain();

	const full = await get(`/events?trace=${rootId}`);
	assert.equal(full.status, 200);
	assert.deepEqual(
		full.body.map((e: any) => e.topic),
		["in/start", "state/trace/seen", "mid/step", "out/done"],
	);
	assert.ok(full.body.every((e: any, i: number) => i === 0 || e.id > full.body[i - 1].id), "oldest first");

	const filtered = await get(`/events?trace=${rootId}&topic=${encodeURIComponent("+/done")}`);
	assert.equal(filtered.status, 200);
	assert.deepEqual(filtered.body.map((e: any) => e.topic), ["out/done"]);

	const paged = await get(`/events?trace=${rootId}&limit=2`);
	assert.equal(paged.status, 200);
	assert.deepEqual(paged.body.map((e: any) => e.topic), ["in/start", "state/trace/seen"]);
	const next = await get(`/events?trace=${rootId}&after=${paged.body[1].id}&limit=2`);
	assert.equal(next.status, 200);
	assert.deepEqual(next.body.map((e: any) => e.topic), ["mid/step", "out/done"]);

	const missing = await get("/events?trace=999999");
	assert.equal(missing.status, 200);
	assert.deepEqual(missing.body, []);

	for (const bad of ["", "0", "-1", "abc", "1.5"]) {
		const r = await get(`/events?trace=${encodeURIComponent(bad)}`);
		assert.equal(r.status, 400, `trace=${JSON.stringify(bad)}`);
		assert.match(r.body.error, /trace must be an event id/);
	}
	assert.equal((await get(`/events?trace=${rootId}`, {})).status, 401);
	assert.equal((await get(`/events?trace=${rootId}`, { ...auth, origin: "https://example.com" })).status, 403);
});

test("shared state: writes are events, deletes work, patterns list", async () => {
	const h = await harness({ agents: { main: {} } });
	const { state, bus } = h.pine;
	state.set("house/mode", "away", { source: "test" });
	state.set("house/mode", "away", { source: "test" }); // unchanged: no second event
	state.set("house/door", { open: true });
	assert.equal(state.get("house/mode"), "away");
	assert.deepEqual(state.list("house/#").map((s) => s.key), ["house/door", "house/mode"]);
	assert.equal(bus.query({ topic: "state/house/mode" }).length, 1);
	state.set("house/door", null);
	assert.equal(state.get("house/door"), undefined);
	await sleep(10);
	await h.close();
});

test("the claude -p stand-in: conversation rendering and reply parsing", async () => {
	const { buildPrompt, parseReply } = await import("../src/dev/claude-model.ts");
	const prompt = buildPrompt({
		messages: [
			{ role: "system", content: "SYS" },
			{ role: "user", content: [{ type: "text", text: "hi" }, { type: "image_url", image_url: { url: "data:..." } }] },
			{ role: "assistant", content: "", tool_calls: [{ id: "c1", function: { name: "bash", arguments: '{"command":"ls"}' } }] },
			{ role: "tool", tool_call_id: "c1", content: "a.txt" },
		],
		tools: [{ type: "function", function: { name: "bash", description: "run", parameters: { type: "object" } } }],
	});
	for (const part of ["<harness_system_prompt>\nSYS", '"name": "bash"', "<user>\nhi[image_url omitted]", '<tool_call id="c1" name="bash">{"command":"ls"}</tool_call>', '<tool_result id="c1">\na.txt']) assert.ok(prompt.includes(part), part);
	assert.deepEqual(parseReply('{"text":"","tool_calls":[{"name":"bash","arguments":{"command":"ls"}}]}'), { text: "", tool_calls: [{ name: "bash", arguments: { command: "ls" } }] });
	assert.deepEqual(parseReply('```json\n{"text":"done","tool_calls":[]}\n```'), { text: "done", tool_calls: [] });
	assert.deepEqual(parseReply("plain words, no JSON"), { text: "plain words, no JSON", tool_calls: [] });
	// A model that writes its calls as blocks, the way it does with tools of its own, is understood too.
	assert.deepEqual(parseReply('Looking.\n<invoke name="bash">\n<parameter name="command">ls -la src</parameter>\n</invoke>\n<invoke name="subagent">\n<parameter name="tasks">["a", "b"]</parameter>\n<parameter name="pool">true</parameter>\n<parameter name="note">3 files</parameter>\n</invoke>\n</tool_calls>'), {
		text: "Looking.",
		tool_calls: [
			{ name: "bash", arguments: { command: "ls -la src" } },
			{ name: "subagent", arguments: { tasks: ["a", "b"], pool: true, note: "3 files" } },
		],
	});
	assert.deepEqual(parseReply('{"unrelated": 1}'), { text: '{"unrelated": 1}', tool_calls: [] });
});

test("a model call is split at its first token into reading the prompt and writing, and a half that says nothing is left out", () => {
	// 18000 new tokens read in 12 s, then 420 written in 10 s.
	const call = callTiming(18_000, 420, 1000, 13_000, 23_000);
	assert.deepEqual(call, { readTokens: 18_000, readMs: 12_000, writeTokens: 420, writeMs: 10_000 });
	assert.deepEqual(speedOf(call), { read: 1500, write: 42 });
	assert.equal(speedText(speedOf(call)), "↑ 1.5k t/s ↓ 42 t/s");
	// After a cache hit the few new tokens measure the round trip, not the model: only the writing counts.
	assert.deepEqual(speedOf(callTiming(17, 420, 1000, 1300, 11_300)), { write: 42 });
	assert.equal(speedText({ write: 8.44 }), "↓ 8.4 t/s");
	// An answer that arrived in one piece, or was a few tokens, has no speed.
	assert.deepEqual(speedOf(callTiming(18_000, 420, 1000, 0, 13_000)), { read: 1500 }, "no token was seen before the end: all of it was waiting");
	assert.deepEqual(speedOf(callTiming(18_000, 3, 1000, 13_000, 13_900)), { read: 1500 });
	assert.deepEqual(speedOf(callTiming(120, 4, 1000, 1010, 1020)), {});
	assert.equal(speedText({}), "");
	assert.equal(speedText(undefined), "");
	assert.equal(speedText({ read: 23_456, write: 150.4 }), "↑ 23k t/s ↓ 150 t/s");
	// Several calls of a task: tokens over time, not the mean of the rates.
	const sum = { readTokens: 18_000 + 2000, readMs: 12_000 + 8000, writeTokens: 420 + 80, writeMs: 10_000 + 10_000 };
	assert.deepEqual(speedOf(sum), { read: 1000, write: 25 });
});

test("renaming a conversation or agent updates meta.board on stored tasks", (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-store-"));
	const db = openDb(dir);
	t.after(() => {
		db.close();
		fs.rmSync(dir, { recursive: true, force: true });
	});
	const tasks = new TaskStore(db);
	const add = (agent: string, session: string, meta: Record<string, unknown>) =>
		tasks.insert({ agent, session, kind: "delegate", prompt: "do work", status: "pending", priority: 0, created: 1, hops: 0, depth: 1, meta });

	const boardOnly = add("helper", "_t1", { board: "main:work" });
	const withNotify = add("helper", "_t2", { board: "main:work", notify: { agent: "main", session: "work" } });
	const otherAgent = add("main", "_t3", { board: "helper:work" });
	const otherSession = add("helper", "_t4", { board: "main:work2" });

	tasks.rename("main", "work", "renamed");
	assert.equal(tasks.get(boardOnly.id)!.meta.board, "main:renamed", "meta.board updates even without meta.notify");
	assert.deepEqual(tasks.get(withNotify.id)!.meta, { board: "main:renamed", notify: { agent: "main", session: "renamed" } });
	assert.equal(tasks.get(otherAgent.id)!.meta.board, "helper:work", "another agent's board is untouched");
	assert.equal(tasks.get(otherSession.id)!.meta.board, "main:work2", "another conversation's board is untouched");

	const agentBoardOnly = add("main", "_t5", { board: "helper:notes" });
	const agentChain = add("main", "_t6", { board: "helper:notes", chain: ["helper", "main"], notify: { agent: "helper", session: "notes" } });
	const sessionNamedHelper = add("main", "_t7", { board: "main:helper" });

	tasks.renameAgent("helper", "scholar");
	assert.equal(tasks.get(agentBoardOnly.id)!.meta.board, "scholar:notes", "renameAgent updates meta.board even without chain or notify");
	assert.deepEqual(tasks.get(agentChain.id)!.meta, { board: "scholar:notes", chain: ["scholar", "main"], notify: { agent: "scholar", session: "notes" } });
	assert.equal(tasks.get(otherAgent.id)!.meta.board, "scholar:work");
	assert.equal(tasks.get(sessionNamedHelper.id)!.meta.board, "main:helper", "a session named like the renamed agent is untouched");
});

test("Kv prefix range scans (keys, entries, forget) match exact prefixes across ASCII, adjacent bytes, and Unicode", (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-kv-"));
	const db = openDb(dir);
	t.after(() => {
		db.close();
		fs.rmSync(dir, { recursive: true, force: true });
	});
	const kv = new Kv(db);
	kv.set("a:1", 1);
	kv.set("a:2", { ok: true });
	kv.set("a;other", 3);
	kv.set("b:1", 4);
	kv.set("α:1", "greek");
	kv.set("α;2", "other");
	kv.set("🚀:1", "emoji");
	kv.set("🚀;2", "emoji-other");

	assert.deepEqual(kv.keys("a:").sort(), ["a:1", "a:2"]);
	assert.deepEqual(kv.entries("a:").sort((x, y) => x[0].localeCompare(y[0])), [["a:1", 1], ["a:2", { ok: true }]]);
	assert.deepEqual(kv.keys("α:"), ["α:1"]);
	assert.deepEqual(kv.entries("α:"), [["α:1", "greek"]]);
	assert.deepEqual(kv.keys("🚀:"), ["🚀:1"]);
	assert.deepEqual(kv.entries("🚀:"), [["🚀:1", "emoji"]]);
	assert.equal(kv.keys("").length, 8);
	assert.equal(kv.entries("").length, 8);

	kv.forget("a:");
	assert.deepEqual(kv.keys("a:"), []);
	assert.equal(kv.get("a;other"), 3, "adjacent prefix byte is untouched");
	assert.equal(kv.get("b:1"), 4);

	kv.forget("🚀:");
	assert.deepEqual(kv.keys("🚀:"), []);
	assert.equal(kv.get("🚀;2"), "emoji-other");
});
