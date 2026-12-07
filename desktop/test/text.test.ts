// Multiline Enter behavior on desktop vs mobile/touch (src/text.ts): pure functions, no window.
import assert from "node:assert/strict";
import { test } from "node:test";
import { enterInsertsNewline, formatCompactionSummary, formatCompactionTokens, parseCompactionTokens, submitsOnEnter } from "../src/text.ts";

const key = (overrides: Partial<{ key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }> = {}) => ({
	key: "Enter",
	shiftKey: false,
	metaKey: false,
	ctrlKey: false,
	...overrides,
});

test("enterInsertsNewline is true on touch screens and mobile platforms, false on desktop", () => {
	assert.equal(enterInsertsNewline(false, "darwin"), false);
	assert.equal(enterInsertsNewline(false, "win32"), false);
	assert.equal(enterInsertsNewline(false, "linux"), false);
	assert.equal(enterInsertsNewline(false, "web"), false);

	assert.equal(enterInsertsNewline(true, "web"), true);
	assert.equal(enterInsertsNewline(true, "darwin"), true);
	assert.equal(enterInsertsNewline(false, "ios"), true);
	assert.equal(enterInsertsNewline(false, "android"), true);
	assert.equal(enterInsertsNewline(true, "ios"), true);
	assert.equal(enterInsertsNewline(true, "android"), true);
});

test("submitsOnEnter sends on Enter on desktop, and inserts a newline by default on mobile/touch (Cmd/Ctrl+Enter sends)", () => {
	// Desktop: plain Enter sends, Shift+Enter inserts a newline.
	assert.equal(submitsOnEnter(key(), false), true);
	assert.equal(submitsOnEnter(key({ metaKey: true }), false), true);
	assert.equal(submitsOnEnter(key({ ctrlKey: true }), false), true);
	assert.equal(submitsOnEnter(key({ shiftKey: true }), false), false);
	assert.equal(submitsOnEnter(key({ key: "a" }), false), false);

	// Mobile/touch: plain Enter inserts a newline, Cmd/Ctrl+Enter sends.
	assert.equal(submitsOnEnter(key(), true), false);
	assert.equal(submitsOnEnter(key({ shiftKey: true }), true), false);
	assert.equal(submitsOnEnter(key({ metaKey: true }), true), true);
	assert.equal(submitsOnEnter(key({ ctrlKey: true }), true), true);
	assert.equal(submitsOnEnter(key({ metaKey: true, shiftKey: true }), true), false);
	assert.equal(submitsOnEnter(key({ ctrlKey: true, shiftKey: true }), true), false);
	assert.equal(submitsOnEnter(key({ key: "a", metaKey: true }), true), false);
});

test("parseCompactionTokens and formatCompactionTokens handle full, partial and non-compaction lines", () => {
	assert.deepEqual(
		parseCompactionTokens("The earlier part of this conversation is now a summary: about 645925 tokens before, about 61993 after."),
		{ tokensBefore: 645925, tokensAfter: 61993 },
	);
	assert.deepEqual(parseCompactionTokens("The earlier part of this conversation is now a summary: about 12000 tokens before."), { tokensBefore: 12000 });
	assert.equal(parseCompactionTokens("Nothing to shorten yet: this conversation is still small."), undefined);
	assert.equal(parseCompactionTokens(undefined), undefined);

	assert.equal(formatCompactionTokens(645925, 61993), "646k → 62k tokens");
	assert.equal(formatCompactionTokens(12000), "12k tokens before");
	assert.equal(formatCompactionTokens(undefined, undefined), "");
});

test("formatCompactionSummary turns pi XML file sections into Markdown lists", () => {
	const raw = [
		"## Goal",
		"Ship the summary viewer.",
		"",
		"<read-files>",
		"src/agents.ts",
		"desktop/src/Conversation.tsx",
		"</read-files>",
		"",
		"<modified-files>",
		"src/agents.ts",
		"</modified-files>",
	].join("\n");
	assert.equal(
		formatCompactionSummary(raw),
		[
			"## Goal",
			"Ship the summary viewer.",
			"",
			"### Read files",
			"",
			"- `src/agents.ts`",
			"- `desktop/src/Conversation.tsx`",
			"",
			"### Modified files",
			"",
			"- `src/agents.ts`",
		].join("\n"),
	);
});
