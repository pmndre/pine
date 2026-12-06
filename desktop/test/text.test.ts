// Multiline Enter behavior on desktop vs mobile/touch (src/text.ts): pure functions, no window.
import assert from "node:assert/strict";
import { test } from "node:test";
import { enterInsertsNewline, submitsOnEnter } from "../src/text.ts";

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
