// Dock tree serialization, sanitization, and pruning invariants (src/dock.ts): pure functions, no window.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dragEdge, findGroup, group, itemsOf, type Node, prune, remove, restore, same, save, split } from "../src/dock.ts";

const show = (n: Node): string => (n.kind === "group" ? `[${n.items.map((i) => (i === n.front ? `${i}*` : i)).join(" ")}]` : `${n.dir === "row" ? "row" : "col"}(${n.children.map(show).join(" ")})`);

test("dock tree serialization round-trips valid items, rejects malformed input, and caps nesting depth", () => {
	const g = group(["a", "b", "c"], "b");
	const t = split(g, g.id, "right", "c", 0.25);
	const kept = JSON.parse(JSON.stringify(save(t, (i) => (i === "a" ? undefined : { name: i }))));
	const back = restore(kept, (x) => (x && typeof x === "object" && typeof (x as { name?: unknown }).name === "string" ? (x as { name: string }).name : undefined))!;
	assert.equal(show(back), "row([b*] [c*])");
	assert.ok(Math.abs((back as { sizes: number[] }).sizes[1] - 0.25) < 1e-9);

	for (const bad of [null, 1, "x", [], { kind: "split", dir: "diagonal", children: [], sizes: [] }, { kind: "group" }]) {
		assert.equal(restore(bad, () => "a"), undefined);
	}
	assert.deepEqual(itemsOf(restore(kept, () => undefined)!), []);

	let deep: unknown = { kind: "group", items: ["a"] };
	for (let i = 0; i < 20; i++) deep = { kind: "split", dir: i % 2 ? "row" : "column", children: [deep, { kind: "group", items: [`x${i}`] }], sizes: [1, 1] };
	const depthOf = (n: Node): number => (n.kind === "group" ? 0 : 1 + Math.max(...n.children.map(depthOf)));
	const read = restore(deep, (x) => (typeof x === "string" ? x : undefined))!;
	assert.ok(depthOf(read) <= 9);
	assert.ok(!itemsOf(read).includes("a"));
});

test("pruning collapses empty branches, keeps surviving group ids, and leaves one empty group when all items go", () => {
	const g = group(["a"]);
	const p = prune({ kind: "split", id: "s", dir: "row", children: [g, { kind: "group", id: "e", items: [] }], sizes: [3, 1] });
	assert.equal(p.id, g.id);
	assert.ok(findGroup(p, g.id));
	assert.deepEqual(itemsOf(p), ["a"]);
	assert.ok(same(p, g));
	assert.equal(show(remove(group(["a"]), "a")), "[]");
});

test("dragEdge cascades into further panels once the immediate neighbour hits its minimum", () => {
	const px = (sizes: number[], length: number) => sizes.map((s) => Math.round(s * length));
	// Dragging right past B's floor (420) pushes C; clamped once both B and C hit their floors.
	assert.deepEqual(px(dragEdge([1 / 3, 1 / 3, 1 / 3], 0, 150, 1500, [420, 420, 420]), 1500), [650, 420, 430]);
	assert.deepEqual(px(dragEdge([1 / 3, 1 / 3, 1 / 3], 0, 300, 1500, [420, 420, 420]), 1500), [660, 420, 420]);
	// Symmetrically, dragging left on the second edge pushes A once B hits its floor.
	assert.deepEqual(px(dragEdge([1 / 3, 1 / 3, 1 / 3], 1, -150, 1500, [420, 420, 420]), 1500), [430, 420, 650]);
	// Below combined minimums, already-compressed panels do not shrink further.
	assert.deepEqual(px(dragEdge([0.5, 0.5], 0, 50, 800, [420, 420]), 800), [400, 400]);
});
