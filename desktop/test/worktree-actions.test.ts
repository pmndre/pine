import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorktreeInfo } from "../src/api.ts";
import { commonWorktreeActions, multiWorktreePicker, parseWorktreeAction, singleWorktreePicker, worktreeActions, worktreeMenuEntries, worktreeSummary } from "../src/worktree-actions.ts";

const wt = (over: Partial<WorktreeInfo> = {}): WorktreeInfo => ({
	branch: "pine/a",
	base: "next",
	path: "/repo/.pine/worktrees/a",
	repo: "/repo",
	ahead: 0,
	behind: 0,
	dirty: 0,
	merged: true,
	mergeable: true,
	...over,
});

test("worktreeActions reflects what each worktree chip can safely do", () => {
	assert.deepEqual(worktreeActions(wt()), ["discard", "keep"]);
	assert.deepEqual(worktreeActions(wt({ ahead: 2, merged: false })), ["merge", "squash", "discard", "keep"]);
	assert.deepEqual(worktreeActions(wt({ behind: 5 })), ["update", "discard", "keep"]);
	assert.deepEqual(worktreeActions(wt({ ahead: 2, behind: 3, merged: false })), ["merge", "squash", "update", "discard", "keep"]);
	// Uncommitted changes block merge, squash and update (daemon rejects them) and offer commit instead.
	assert.deepEqual(worktreeActions(wt({ ahead: 2, behind: 3, dirty: 1, merged: false })), ["commit", "discard", "keep"]);
	// Detached base (not mergeable) hides merge/squash even when ahead.
	assert.deepEqual(worktreeActions(wt({ ahead: 2, mergeable: false, merged: false })), ["discard", "keep"]);
	// Missing folder hides update and commit.
	assert.deepEqual(worktreeActions(wt({ behind: 4, dirty: 1, gone: true })), ["discard", "keep"]);
});

test("commonWorktreeActions returns the strict intersection of chip options", () => {
	const aheadClean = wt({ branch: "pine/a", ahead: 2, behind: 4, merged: false });
	const mergedBehind = wt({ branch: "pine/b", ahead: 0, behind: 16, merged: true });
	const dirtyAhead = wt({ branch: "pine/c", ahead: 1, behind: 2, dirty: 3, merged: false });
	const dirtyOnly = wt({ branch: "pine/d", ahead: 0, behind: 0, dirty: 1, merged: true });
	const detachedAhead = wt({ branch: "pine/e", ahead: 3, mergeable: false, merged: false });
	const goneBehind = wt({ branch: "pine/f", behind: 4, gone: true });

	assert.deepEqual(commonWorktreeActions([]), []);
	// One ahead + one merged (both behind): only update + discard/keep, never merge/squash.
	assert.deepEqual(commonWorktreeActions([aheadClean, mergedBehind]), ["update", "discard", "keep"]);
	// Both ahead & clean: merge/squash included; update excluded if one is not behind.
	assert.deepEqual(commonWorktreeActions([aheadClean, wt({ branch: "pine/b", ahead: 1, merged: false })]), ["merge", "squash", "discard", "keep"]);
	// One clean ahead + one dirty ahead: neither merge nor commit is common.
	assert.deepEqual(commonWorktreeActions([aheadClean, dirtyAhead]), ["discard", "keep"]);
	// Both dirty: commit is common.
	assert.deepEqual(commonWorktreeActions([dirtyAhead, dirtyOnly]), ["commit", "discard", "keep"]);
	// One detached + one mergeable ahead: merge/squash excluded.
	assert.deepEqual(commonWorktreeActions([aheadClean, detachedAhead]), ["discard", "keep"]);
	// One gone + one behind: update excluded.
	assert.deepEqual(commonWorktreeActions([mergedBehind, goneBehind]), ["discard", "keep"]);
});

test("multiWorktreePicker marks discard safe only when every worktree is merged and clean", () => {
	const merged1 = wt({ branch: "pine/a", base: "next", behind: 16, merged: true });
	const merged2 = wt({ branch: "pine/b", base: "next", behind: 4, merged: true });
	const allMerged = multiWorktreePicker([merged1, merged2]);
	assert.equal(allMerged.sameBase, "next");
	assert.equal(allMerged.unsafe.length, 0);
	assert.deepEqual(allMerged.items.map((i) => i.value), ["update", "discard", "keep"]);
	assert.equal(allMerged.items.find((i) => i.value === "discard")?.tone, undefined);

	// Mix of one merged and one unmerged: discard becomes bad and unsafe tracks the unmerged one.
	const unmerged = wt({ branch: "pine/c", base: "main", ahead: 2, behind: 1, merged: false });
	const mixed = multiWorktreePicker([merged1, unmerged]);
	assert.equal(mixed.sameBase, undefined);
	assert.equal(mixed.unsafe.length, 1);
	assert.deepEqual(mixed.items.map((i) => i.value), ["update", "discard", "keep"]);
	assert.equal(mixed.items.find((i) => i.value === "discard")?.tone, "bad");

	// Single picker shares the exact same rules for dirty worktrees.
	const dirtySingle = singleWorktreePicker(wt({ ahead: 1, behind: 2, dirty: 2, merged: false }));
	assert.deepEqual(dirtySingle.items.map((i) => i.value), ["commit", "discard", "keep"]);
	assert.equal(dirtySingle.items.find((i) => i.value === "discard")?.tone, "bad");
});

test("worktreeMenuEntries builds submenu items from the common denominator and parseWorktreeAction decodes them", () => {
	assert.deepEqual(worktreeMenuEntries([]), []);
	assert.equal(parseWorktreeAction("worktree:merge"), "merge");
	assert.equal(parseWorktreeAction("worktree:keep"), "keep");
	assert.equal(parseWorktreeAction("worktree:bogus"), undefined);
	assert.equal(parseWorktreeAction("pin"), undefined);

	// 2 merged worktrees behind next: update + separator + safe discard + keep.
	const merged = worktreeMenuEntries([wt({ behind: 10, merged: true }), wt({ branch: "pine/b", behind: 3, merged: true })]);
	assert.deepEqual(
		merged.map((m) => [m.id, Boolean(m.separator), Boolean(m.danger)]),
		[
			["worktree:update", false, false],
			["sep-worktree", true, false],
			["worktree:discard", false, false],
			["worktree:keep", false, false],
		],
	);

	// 2 clean worktrees ahead on different bases: merge/squash + separator + dangerous discard + keep.
	const ahead = worktreeMenuEntries([
		wt({ base: "next", ahead: 1, merged: false }),
		wt({ branch: "pine/b", base: "main", ahead: 2, merged: false }),
	]);
	assert.deepEqual(
		ahead.map((m) => [m.id, Boolean(m.separator), Boolean(m.danger)]),
		[
			["worktree:merge", false, false],
			["worktree:squash", false, false],
			["sep-worktree", true, false],
			["worktree:discard", false, true],
			["worktree:keep", false, false],
		],
	);

	// Mixed clean ahead + dirty: only dangerous discard and keep, with no leading separator.
	const mixed = worktreeMenuEntries([wt({ ahead: 1, merged: false }), wt({ branch: "pine/b", dirty: 2, merged: true })]);
	assert.deepEqual(
		mixed.map((m) => [m.id, Boolean(m.separator), Boolean(m.danger)]),
		[
			["worktree:discard", false, true],
			["worktree:keep", false, false],
		],
	);
});

test("worktreeSummary formats concise human status lines for header menus", () => {
	assert.equal(worktreeSummary(wt()), "up to date with next");
	assert.equal(worktreeSummary(wt({ merged: false })), "from next");
	assert.equal(worktreeSummary(wt({ ahead: 2, merged: false })), "2 commits ahead of next");
	assert.equal(worktreeSummary(wt({ behind: 3 })), "3 commits behind next");
	assert.equal(worktreeSummary(wt({ ahead: 1, behind: 2, dirty: 1, merged: false })), "1 commit ahead of next · 2 behind · 1 file not committed");
	assert.equal(worktreeSummary(wt({ dirty: 2 })), "2 files not committed");
	assert.equal(worktreeSummary(wt({ gone: true })), "missing folder · base next");
});
