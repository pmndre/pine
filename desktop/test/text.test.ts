// The page's own words for things (src/text.ts): pure functions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { baseName, commaList, sameList, shortAgo } from "../src/text.ts";

test("the last part of a path is the folder's name, on whatever system the path is from", () => {
	assert.equal(baseName("/Users/me/dev/okapi"), "okapi");
	assert.equal(baseName("/Users/me/dev/okapi/"), "okapi");
	assert.equal(baseName("okapi"), "okapi");
	assert.equal(baseName("/"), "/");
	// The page shows the folders of the pine it uses, which may run on Windows while the page does not.
	assert.equal(baseName("C:\\Users\\me\\dev\\okapi"), "okapi");
	assert.equal(baseName("C:\\Users\\me\\dev\\okapi\\"), "okapi");
	assert.equal(baseName("C:/Users/me/dev/okapi"), "okapi");
	assert.equal(baseName("\\\\server\\share\\okapi"), "okapi");
	// Elsewhere a backslash is a letter of a name like any other.
	assert.equal(baseName("/home/me/odd\\name"), "odd\\name");
});

test("a field that takes several things separated by commas gives each once, without the blanks, in the order typed", () => {
	assert.deepEqual(commaList("house/#, hook/door"), ["house/#", "hook/door"]);
	assert.deepEqual(commaList(" house/# ,, hook/door , house/# ,"), ["house/#", "hook/door"]);
	assert.deepEqual(commaList("  "), []);
	// A list typed back to what it was is no change.
	assert.equal(sameList(commaList("house/#,hook/door"), ["house/#", "hook/door"]), true);
	assert.equal(sameList(commaList("hook/door, house/#"), ["house/#", "hook/door"]), false);
	assert.equal(sameList([], []), true);
});

test("a row's time is short enough for its narrow column: now, minutes, hours, days, then the day of the month", () => {
	const now = new Date(2026, 10, 30, 12).getTime();
	assert.equal(shortAgo(now - 20_000, now), "now");
	assert.equal(shortAgo(now + 5_000, now), "now", "a clock a little ahead is now, not a time to come");
	assert.equal(shortAgo(now - 59 * 60_000, now), "59 min");
	assert.equal(shortAgo(now - 23 * 3_600_000, now), "23 h");
	assert.equal(shortAgo(now - 29 * 86_400_000, now), "29 d");
	assert.equal(shortAgo(new Date(2026, 9, 12, 9).getTime(), now), "Oct 12");
});
