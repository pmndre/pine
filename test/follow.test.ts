import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { sandboxAvailable, sandboxKind } from "../src/security.ts";
import { harness, mockMsg, until } from "./support/harness.ts";

const owner = { trust: "owner" as const };
const call = (name: string, args: any) => ({ name, args });
const MARK = `pine-follow-test-${process.pid}`;
const running = () => spawnSync("/bin/ps", ["-axww", "-o", "command="]).stdout.toString().split("\n").filter((l) => l.includes(MARK)).length;
const readers = (file: string) => spawnSync("/usr/sbin/lsof", ["-t", "--", file]).stdout.toString().split("\n").filter(Boolean).length;
const here = { skip: !sandboxAvailable() || sandboxKind() === "linux" };

test("command, followed: streams lines in the agent's sandbox, filters matches, and stops cleanly", here, async () => {
	const h = await harness({
		pine: { sources: { log: { type: "command", run: `tail -n 0 -F ${MARK}.log`, follow: true, start: "always" }, errors: { type: "command", run: `tail -n 0 -F ${MARK}.log`, follow: true, match: "ERROR (\\w+)", start: "always" }, away: { type: "command", run: "cat ../agent.json", follow: true, start: "always" } } },
		agents: { main: { files: { [`${MARK}.log`]: "old line\n" } } },
	});
	const events = (name: string): any[] => h.pine.bus.query({ topic: `source/${name}/#` }).sort((a: any, b: any) => a.id - b.id);
	const info = (name: string) => h.pine.sources.list().find((s) => s.name === name)!;
	const log = path.join(h.workspace("main"), `${MARK}.log`);
	await until(() => (info("log").status ?? "").includes("running"), 4000, "follow command running");
	await until(() => readers(log) >= 2, 6000, "both tails opened log");

	fs.appendFileSync(log, 'started\n{"state": "FINISH", "layer": 12}\n\x1b[31mERROR disk\x1b[0m full\n');
	await until(() => events("log").length === 3 && events("errors").length === 1, 6000, "streamed lines");
	assert.deepEqual(events("log").map((e: any) => [e.topic, e.payload.line, e.payload.value, e.trust]), [
		["source/log/line", "started", undefined, "untrusted"],
		["source/log/line", '{"state": "FINISH", "layer": 12}', { state: "FINISH", layer: 12 }, "untrusted"],
		["source/log/line", "ERROR disk full", undefined, "untrusted"],
	]);
	assert.deepEqual(events("errors").map((e: any) => [e.payload.line, e.payload.value]), [["ERROR disk full", "disk"]]);

	// Sandbox blocks reading pine files outside workspace.
	await until(() => events("away").some((e: any) => e.topic.endsWith("/ended")), 6000, "sandboxed failure");
	assert.equal(events("away").filter((e: any) => e.topic.endsWith("/line")).length, 0);
	assert.match(events("away")[0].payload.error, /Operation not permitted/);

	assert.ok(running() > 0);
	await h.close();
	await until(() => running() === 0, 3000, "followed command stopped");
});

test("command, followed: restarts on exit, deduplicates immediate exit reports, and enforces perMinute cap", here, async () => {
	const h = await harness({
		pine: { sources: { once: { type: "command", run: "echo one; echo two; exit 3", follow: true, start: "always" }, loud: { type: "command", run: "i=0; while [ $i -lt 200 ]; do echo line $i; i=$((i+1)); done; echo done > loud.done; sleep 30", follow: true, perMinute: 5, start: "always" } } },
		agents: { main: {} },
	});
	const events = (name: string): any[] => h.pine.bus.query({ topic: `source/${name}/#` }).sort((a: any, b: any) => a.id - b.id);
	await until(() => events("once").filter((e: any) => e.payload.line === "one").length >= 2, 6000, "second run");
	const ended = events("once").filter((e: any) => e.topic.endsWith("/ended"));
	assert.deepEqual(ended.map((e: any) => [e.payload.code, e.payload.ran]), [[3, 0]]);

	const doneFile = path.join(h.workspace("main"), "loud.done");
	await until(() => fs.existsSync(doneFile) && events("loud").length >= 5, 5000, "loud burst finished");
	await h.pine.bus.drain();
	assert.equal(events("loud").length, 5);
	await h.close();
});

test("command, followed: validates options before asking and shows command in approval summary", here, async () => {
	const h = await harness({ agents: { main: {} } });
	const asked: any[] = [];
	h.pine.bus.subscribe("approval/requested", (e) => {
		asked.push(e.payload);
		h.pine.approvals.decide((e.payload as any).id, true, "test");
	});
	const add = (name: string, options: any) => call("add_source", { name, type: "command", description: "x", options });
	await h.pine.agents.run({ agent: "main", prompt: mockMsg([{ tools: [add("a", { run: "tail -F x.log", follow: true, every: "1m" }), add("b", { run: "df -h", perMinute: 5 }), add("c", { run: "tail -F x.log", follow: true, perMinute: 0 }), add("log", { run: "tail -n0 -F x.log", follow: true, match: "ERROR" })] }]), ...owner });
	const out = h.toolResults();
	assert.match(out[0], /every/);
	assert.match(out[1], /perMinute/);
	assert.match(out[2], /perMinute/);
	assert.ok(out[3].includes("log"));
	assert.equal(asked.length, 1);
	assert.ok(asked[0].summary.includes("tail -n0 -F x.log") && asked[0].summary.includes("ERROR"));
	await h.close();
});
