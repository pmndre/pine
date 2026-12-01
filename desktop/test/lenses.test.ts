import assert from "node:assert/strict";
import { test } from "node:test";
import type { Conversation } from "../src/api.ts";
import { dayOf, type Entry, isLens, projects, timeline, woken, worktreeGroups } from "../src/lenses.ts";

const HOUR = 3_600_000;
const NOW = new Date(2026, 10, 30, 15, 0, 0).getTime();

const said = (agent: string, session: string, hoursAgo: number, more: Partial<Conversation> = {}): Entry => ({ agent, c: { session, tasks: 2, last: NOW - hoursAgo * HOUR, pinned: false, open: false, ...more } });
const tree = (name: string, repo: string) => ({ branch: `pine/${name}`, base: "main", path: `${repo}/.pine/worktrees/${name}`, repo });
const keys = (entries: Entry[]) => entries.map((e) => `${e.agent}:${e.c.session}`);

test("a lens is one of the four names and nothing else", () => {
	assert.equal(isLens("projects"), true);
	assert.equal(isLens("worktrees"), false);
	assert.equal(isLens("Projects"), false);
	assert.equal(isLens(null), false);
	assert.equal(isLens(undefined), false);
});

test("the All lens puts what is pinned first, then each day's conversations of every agent, the newest first", () => {
	assert.equal(dayOf(NOW - HOUR, NOW), "today");
	assert.equal(dayOf(NOW - 20 * HOUR, NOW), "yesterday");
	assert.equal(dayOf(NOW - 4 * 24 * HOUR, NOW), "week");
	assert.equal(dayOf(NOW - 30 * 24 * HOUR, NOW), "earlier");
	const shown = timeline([said("main", "old", 300), said("scout", "kept", 50, { pinned: true }), said("main", "first", 1), said("scout", "second", 2), said("books", "evening", 20)], NOW);
	assert.deepEqual(keys(shown.pinned), ["scout:kept"]);
	assert.deepEqual(shown.days.map((d) => [d.day, keys(d.entries)]), [["today", ["main:first", "scout:second"]], ["yesterday", ["books:evening"]], ["earlier", ["main:old"]]]);
});

test("the Projects lens groups by folder across agents, a worktree under its repository, and leaves out what has no folder", () => {
	const list = projects([
		said("main", "main", 1),
		said("main", "notes", 9, { folder: "/dev/pine" }),
		said("scout", "proto", 3, { folder: "/dev/pine", worktree: tree("proto", "/dev/pine") }),
		said("books", "tax", 2, { folder: "/docs/finance" }),
	]);
	assert.deepEqual(list.map((p) => p.folder), ["/docs/finance", "/dev/pine"]);
	const pine = list[1];
	assert.equal(pine.count, 2);
	assert.deepEqual(keys(pine.entries), ["main:notes"]);
	assert.deepEqual(pine.worktrees.map((w) => [w.branch, keys(w.entries)]), [["pine/proto", ["scout:proto"]]]);
});

test("a worktree has one line, with every conversation that works in it", () => {
	const groups = worktreeGroups([said("main", "a", 5, { worktree: tree("x", "/r") }), said("scout", "b", 1, { worktree: tree("x", "/r") }), said("main", "c", 2, { worktree: tree("y", "/r") }), said("main", "plain", 0)]);
	assert.deepEqual(groups.map((g) => [g.branch, keys(g.entries)]), [["pine/x", ["scout:b", "main:a"]], ["pine/y", ["main:c"]]]);
});

test("the conversations automations wake are those they name in which something was said, the newest first", () => {
	const entries = [said("inbox", "main", 4), said("scout", "main", 1), said("scout", "other", 0), said("books", "main", 2, { tasks: 0 })];
	assert.deepEqual(keys(woken([{ agent: "inbox", session: "main" }, { agent: "scout", session: "main" }, { agent: "books", session: "main" }, { agent: "gone", session: "main" }], entries)), ["scout:main", "inbox:main"]);
});
