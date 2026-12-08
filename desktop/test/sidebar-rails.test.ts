import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_RAIL, AGENT_RAIL_CURVED, AGENT_RAIL_CURVED_SM, AGENT_RAIL_CURVED_TWO, agentRail, isLastAtDepth, nest, TREE_RAIL, TREE_RAIL_CURVED, TREE_RAIL_CURVED_TWO, treeRail } from "../src/sidebar/rails.ts";

test("treeRail and agentRail pick curved, straight, or omitted rails across layouts", () => {
	assert.equal(treeRail("curved"), TREE_RAIL_CURVED);
	assert.equal(treeRail("tree"), TREE_RAIL);
	assert.equal(treeRail("flush"), undefined);
	assert.equal(treeRail("flush", true), TREE_RAIL_CURVED);

	assert.equal(agentRail("curved"), AGENT_RAIL_CURVED);
	assert.equal(agentRail("tree"), AGENT_RAIL);
	assert.equal(agentRail("flush"), undefined);
	assert.equal(agentRail("flush", true), AGENT_RAIL_CURVED);

	// Compact sm rows (h-7 subtasks) center the curved tail at bottom-3.5 (14px) instead of bottom-4 (16px).
	assert.equal(agentRail("curved", true, true), AGENT_RAIL_CURVED_SM);
	assert.equal(agentRail("flush", true, true), AGENT_RAIL_CURVED_SM);
	assert.equal(agentRail("tree", true, true), AGENT_RAIL);
	assert.ok(AGENT_RAIL_CURVED.includes("before:bottom-4"));
	assert.ok(AGENT_RAIL_CURVED_SM.includes("before:bottom-3.5"));

	// Two-line rows (h-13) align the curved tail to Line 1 (before:bottom-9), while sm subtasks stay at bottom-3.5 and compact rows stay at bottom-4.
	assert.equal(treeRail("curved", false, "two"), TREE_RAIL_CURVED_TWO);
	assert.equal(treeRail("flush", true, "two"), TREE_RAIL_CURVED_TWO);
	assert.equal(treeRail("flush", false, "two"), undefined);
	assert.equal(treeRail("tree", false, "two"), TREE_RAIL);
	assert.equal(treeRail("curved", false, "compact"), TREE_RAIL_CURVED);
	assert.ok(TREE_RAIL_CURVED.includes("before:bottom-4"));
	assert.ok(TREE_RAIL_CURVED_TWO.includes("before:bottom-9"));

	assert.equal(agentRail("curved", false, false, "two"), AGENT_RAIL_CURVED_TWO);
	assert.equal(agentRail("flush", true, false, "two"), AGENT_RAIL_CURVED_TWO);
	assert.equal(agentRail("flush", false, false, "two"), undefined);
	assert.equal(agentRail("tree", false, false, "two"), AGENT_RAIL);
	assert.equal(agentRail("curved", false, true, "two"), AGENT_RAIL_CURVED_SM);
	assert.equal(agentRail("flush", true, true, "two"), AGENT_RAIL_CURVED_SM);
	assert.equal(agentRail("curved", false, false, "compact"), AGENT_RAIL_CURVED);
	assert.ok(AGENT_RAIL_CURVED_TWO.includes("before:bottom-9"));
});

test("nest closes only the last sibling with a curved rail in curved and flush modes", () => {
	assert.equal(nest(0, "curved", true, true), "");
	assert.equal(nest(-1, "curved", true, true), "");

	// Intermediate siblings keep a straight vertical rail so the line continues cleanly to the next sibling.
	const mid = nest(1, "curved", false, true);
	assert.ok(mid.startsWith("ml-[15.5px] "));
	assert.ok(mid.includes("border-l"));
	assert.ok(!mid.includes("before:rounded-bl-"));

	// Last subtask sibling closes with the compact curved tail in both curved and flush modes.
	for (const layout of ["curved", "flush"] as const) {
		const lastSub = nest(1, layout, true, true);
		assert.ok(lastSub.startsWith("ml-[15.5px] "));
		assert.ok(lastSub.includes("before:rounded-bl-[6px]"));
		assert.ok(lastSub.includes("before:bottom-3.5"));

		// Default-height branched conversation uses bottom-4.
		const lastBranch = nest(2, layout, true, false);
		assert.ok(lastBranch.startsWith("ml-9 "));
		assert.ok(lastBranch.includes("before:rounded-bl-[6px]"));
		assert.ok(lastBranch.includes("before:bottom-4"));
	}

	// Straight rail mode never curves, even on the last sibling.
	const straight = nest(1, "tree", true, true);
	assert.ok(straight.startsWith("ml-[15.5px] "));
	assert.ok(straight.includes("border-l"));
	assert.ok(!straight.includes("before:rounded-bl-"));

	// Depth is capped at four levels.
	assert.equal(nest(9, "curved", true), nest(4, "curved", true));

	// Wide mode shifts nested rails +4px to drop from the center of a 24px wide slot in flush AgentSection rows.
	assert.equal(nest(0, "flush", true, false, true), "");
	assert.ok(nest(1, "flush", true, false, true).startsWith("ml-[19.5px] "));
	assert.ok(nest(1, "flush", true, true, true).includes("before:bottom-3.5"));
	assert.ok(nest(2, "flush", false, false, true).startsWith("ml-10 "));
	assert.equal(nest(9, "flush", true, false, true), nest(4, "flush", true, false, true));

	// Two-line rows align curved closing tails to Line 1 (before:bottom-9), preserving bottom-3.5 for sm subtasks and bottom-4 for compact rows.
	for (const layout of ["curved", "flush"] as const) {
		const lastTwo = nest(1, layout, true, false, false, "two");
		assert.ok(lastTwo.startsWith("ml-[15.5px] "));
		assert.ok(lastTwo.includes("before:rounded-bl-[6px]"));
		assert.ok(lastTwo.includes("before:bottom-9"));

		const lastTwoWide = nest(1, layout, true, false, true, "two");
		assert.ok(lastTwoWide.startsWith("ml-[19.5px] "));
		assert.ok(lastTwoWide.includes("before:bottom-9"));

		const lastTwoSm = nest(1, layout, true, true, false, "two");
		assert.ok(lastTwoSm.includes("before:bottom-3.5"));
		assert.ok(!lastTwoSm.includes("before:bottom-9"));

		const midTwo = nest(1, layout, false, false, false, "two");
		assert.ok(midTwo.includes("border-l"));
		assert.ok(!midTwo.includes("before:rounded-bl-"));

		const lastCompact = nest(1, layout, true, false, false, "compact");
		assert.ok(lastCompact.includes("before:bottom-4"));
	}
	const straightTwo = nest(1, "tree", true, false, false, "two");
	assert.ok(straightTwo.includes("border-l"));
	assert.ok(!straightTwo.includes("before:rounded-bl-"));
});

test("isLastAtDepth detects the closing sibling at each branch depth", () => {
	const rows = [
		{ depth: 0 }, // 0: A
		{ depth: 1 }, // 1: A1 (sibling A2 follows at index 3)
		{ depth: 2 }, // 2: A1a (last under A1)
		{ depth: 1 }, // 3: A2 (last under A)
		{ depth: 0 }, // 4: B
		{ depth: 1 }, // 5: B1 (last under B, has child B1a)
		{ depth: 2 }, // 6: B1a (last under B1)
	];
	assert.deepEqual(
		rows.map((_, i) => isLastAtDepth(rows, i)),
		[false, false, true, true, false, true, true],
	);
});
