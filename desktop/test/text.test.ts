// The page's own words for things (src/text.ts): pure functions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { baseName, commaList, sameList } from "../src/text.ts";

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
