// The runs a turn's work is drawn in (`runs`, desktop/src/work-runs.ts): while a running turn is folded,
// its last lines slide as parts come, and a run of steps must keep its key so that what it holds
// (an open thought, a thought's scroll) is not drawn anew.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Part } from "../src/model.ts";
import { runs, workShown } from "../src/work-runs.ts";

const tool = (n: number): Part => ({ p: "tool", key: `t${n}`, tool: "bash", status: "ok", depth: 0 });
const words = (text: string): Part => ({ p: "words", text });

test("a run of steps keeps its key while the folded window slides over it", () => {
	const parts: Part[] = [words("first"), tool(1), tool(2), tool(3), tool(4), tool(5), tool(6), tool(7)];
	const keysOf = (all: Part[]) => {
		const from = Math.max(0, all.length - 6);
		const shown = runs(all, from);
		return shown.map((r) => r.key);
	};
	const before = keysOf(parts);
	const after = keysOf([...parts, tool(8)]);
	assert.deepEqual(after, before);
	// Words and the steps after them never share a key.
	const both = runs([words("a"), tool(1), words("b"), tool(2)], 0).map((r) => r.key);
	assert.equal(new Set(both).size, both.length);
	// The steps keep their places in the turn.
	assert.deepEqual(runs([...parts, tool(8)], 3).flatMap((r) => (r.steps ?? []).map((s) => s.at)), [3, 4, 5, 6, 7, 8]);
});

test("while a turn runs, compact shows none of its steps, standard the last six and extended all; once it is over none, unless opened by hand", () => {
	const parts = Array.from({ length: 9 }, (_, n) => tool(n));
	const keys = (x: { shown: Part[] }) => x.shown.map((p) => (p.p === "tool" ? p.key : ""));
	const running = { parts, done: false };
	assert.deepEqual(keys(workShown(running, "compact")), []);
	assert.deepEqual(keys(workShown(running, "standard")), ["t3", "t4", "t5", "t6", "t7", "t8"]);
	assert.deepEqual(keys(workShown(running, "extended")), parts.map((p) => (p.p === "tool" ? p.key : "")));
	assert.deepEqual([workShown(running, "standard").open, workShown(running, "extended").open], [false, true]);
	// Over: folded to its line in every mode.
	for (const mode of ["compact", "standard", "extended"] as const) assert.deepEqual(workShown({ parts, done: true }, mode), { open: false, shown: [] }, mode);
	// What the owner did by hand holds over the mode, while it runs and after.
	assert.deepEqual(keys(workShown({ parts, done: false, open: false }, "extended")), []);
	assert.equal(workShown({ parts, done: false, open: true }, "compact").shown.length, 9);
	assert.equal(workShown({ parts, done: true, open: true }, "standard").shown.length, 9);
});
