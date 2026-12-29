import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type BoardMentionBoard,
	type BoardMentionItem,
	boardMentionToken,
	boardMentionValue,
	formatBoardItemMentionAbout,
	formatBoardMentionAbout,
	matchBoardItemsForMention,
	matchBoardsForMention,
	parseBoardMentionQuery,
} from "../src/board-mentions.ts";

describe("board mentions (@board / @board:<name> / @board:<name>#<id>)", () => {
	const boards: BoardMentionBoard[] = [
		{ id: 3, name: "ops", scope: "global", counts: { open: 1, taken: 0, done: 0, failed: 0, blocked: 0, notes: 0 } },
		{ id: 2, name: "renders", scope: "local", counts: { open: 1, taken: 1, done: 0, failed: 0, blocked: 0, notes: 1 } },
		{ id: 1, name: "", scope: "local", counts: { open: 2, taken: 0, done: 1, failed: 0, blocked: 0, notes: 0 } },
		{ id: 4, name: "qa", scope: "local", counts: { open: 0, taken: 0, done: 2, failed: 0, blocked: 1, notes: 0 } },
		{ id: 5, name: "backlog", scope: "agent", agent: "dev", counts: { open: 3, taken: 0, done: 0, failed: 0, blocked: 0, notes: 0 } },
	];

	const items: BoardMentionItem[] = [
		{ id: 10, boardId: 2, boardName: "renders", kind: "task", text: "Render shot A", state: "done" },
		{ id: 12, boardId: 2, boardName: "renders", kind: "task", text: "Render shot B", state: "taken", holder: "pine-social:mm" },
		{ id: 15, boardId: 2, boardName: "renders", kind: "task", text: "Upload final mp4", state: "open" },
		{ id: 16, boardId: 2, boardName: "renders", kind: "note", text: "Target -14 LUFS loudness" },
		{ id: 21, boardId: 4, boardName: "qa", kind: "task", text: "Check audio sync", state: "blocked" },
		{ id: 120, boardId: 1, boardName: "", kind: "task", text: "Default queue check", state: "open" },
	];

	it("formats canonical tokens for default and named boards and their items", () => {
		assert.equal(boardMentionValue(""), "board");
		assert.equal(boardMentionToken(""), "@board");
		assert.equal(boardMentionToken("", 120), "@board#120");
		assert.equal(boardMentionValue("renders"), "board:renders");
		assert.equal(boardMentionToken("renders"), "@board:renders");
		assert.equal(boardMentionToken("renders", 12), "@board:renders#12");
	});

	it("parses general queries and # item drill-down queries", () => {
		assert.deepEqual(parseBoardMentionQuery(""), { mode: "all", query: "" });
		assert.deepEqual(parseBoardMentionQuery("Ren"), { mode: "all", query: "ren" });
		assert.deepEqual(parseBoardMentionQuery("board:ren"), { mode: "all", query: "board:ren" });
		assert.deepEqual(parseBoardMentionQuery("renders#"), {
			mode: "items",
			boardQuery: "renders",
			itemQuery: "",
			explicitBoardPrefix: false,
		});
		assert.deepEqual(parseBoardMentionQuery("board:renders#12"), {
			mode: "items",
			boardQuery: "renders",
			itemQuery: "12",
			explicitBoardPrefix: true,
		});
		assert.deepEqual(parseBoardMentionQuery("board#4"), {
			mode: "items",
			boardQuery: "board",
			itemQuery: "4",
			explicitBoardPrefix: true,
		});
		assert.deepEqual(parseBoardMentionQuery("#lufs"), {
			mode: "items",
			boardQuery: "",
			itemQuery: "lufs",
			explicitBoardPrefix: false,
		});
	});

	it("matches and orders boards cleanly and never hijacks non-board file#line queries", () => {
		// Bare `@` orders: default local "" -> named local ("qa", "renders") -> agent -> global.
		const all = matchBoardsForMention(boards, parseBoardMentionQuery(""));
		assert.deepEqual(
			all.map((b) => b.name),
			["", "qa", "renders", "backlog", "ops"],
		);

		// Short name or `board:` prefix matches cleanly.
		assert.deepEqual(
			matchBoardsForMention(boards, parseBoardMentionQuery("ren")).map((b) => b.name),
			["renders"],
		);
		assert.deepEqual(
			matchBoardsForMention(boards, parseBoardMentionQuery("board:ren")).map((b) => b.name),
			["renders"],
		);
		assert.equal(matchBoardsForMention(boards, parseBoardMentionQuery("board")).length, boards.length);

		// Explicit `#` drill-down scoping.
		assert.deepEqual(
			matchBoardsForMention(boards, parseBoardMentionQuery("renders#")).map((b) => b.name),
			["renders"],
		);
		assert.deepEqual(
			matchBoardsForMention(boards, parseBoardMentionQuery("board#")).map((b) => b.name),
			[""],
		);
		assert.equal(matchBoardsForMention(boards, parseBoardMentionQuery("#")).length, boards.length);

		// File line anchors like `@src/shares.ts#L10` must NOT match any board.
		assert.deepEqual(matchBoardsForMention(boards, parseBoardMentionQuery("src/shares.ts#L10")), []);
	});

	it("matches board items on # drill-down and non-empty general queries without flooding bare @", () => {
		// Bare `@` returns no items.
		assert.deepEqual(matchBoardItemsForMention(items, parseBoardMentionQuery("")), []);

		// `@renders#` returns renders items ordered by active state: taken -> open -> note -> done.
		const rendersOnly = items.filter((i) => i.boardName === "renders");
		assert.deepEqual(
			matchBoardItemsForMention(rendersOnly, parseBoardMentionQuery("renders#")).map((i) => i.id),
			[12, 15, 16, 10],
		);

		// `@#12` prioritizes exact #12 before prefix #120.
		assert.deepEqual(
			matchBoardItemsForMention(items, parseBoardMentionQuery("#12")).map((i) => i.id),
			[12, 120],
		);

		// Text & holder search inside `#` drill-down.
		assert.deepEqual(
			matchBoardItemsForMention(items, parseBoardMentionQuery("#lufs")).map((i) => i.id),
			[16],
		);
		assert.deepEqual(
			matchBoardItemsForMention(items, parseBoardMentionQuery("renders#mm")).map((i) => i.id),
			[12],
		);

		// Non-empty general query (`@audio` or `@12`) surfaces matching items inline.
		assert.deepEqual(
			matchBoardItemsForMention(items, parseBoardMentionQuery("audio")).map((i) => i.id),
			[21],
		);
		assert.deepEqual(
			matchBoardItemsForMention(items, parseBoardMentionQuery("12")).map((i) => i.id),
			[12, 120],
		);
	});

	it("formats concise board and item suggestion descriptions", () => {
		assert.equal(formatBoardMentionAbout(boards[1]), "this conversation · 1 in progress · 1 open");
		assert.equal(formatBoardMentionAbout(boards[1], { remoteRoom: true }), "room board · 1 in progress · 1 open");
		assert.equal(formatBoardMentionAbout(boards[2]), "default board · 2 open · 1 done");
		assert.equal(formatBoardItemMentionAbout(items[1]), "Render shot B · taken by pine-social:mm");
		assert.equal(formatBoardItemMentionAbout(items[3], { includeBoard: true }), "Target -14 LUFS loudness · renders · note");
	});
});
