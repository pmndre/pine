import assert from "node:assert/strict";
import { test } from "node:test";
import { CLEANUP_FIELDS, TIDY, protectChange, foldersChange, foldersText, numberChange, readFolders, sizeText, tidySummary } from "../src/cleanup-fields.ts";

test("cleanup fields: a typed number is a change only when it says something new; empty goes back to the setting for all agents", () => {
	assert.deepEqual(numberChange("conversationDays", "", undefined), {}, "nothing set, nothing typed");
	assert.deepEqual(numberChange("conversationDays", "3", undefined), { value: 3 });
	assert.deepEqual(numberChange("conversationDays", " 3 ", 3), {}, "as it was");
	assert.deepEqual(numberChange("conversationDays", "", 3), { value: "default" });
	assert.deepEqual(numberChange("trashDays", "0", undefined), { value: 0 }, "0 is a value of its own");
	assert.deepEqual(numberChange("cacheMb", "512", undefined), { value: 512 });
	for (const bad of ["-1", "0.5", "three", "1e3", "3 days", "4000"]) assert.deepEqual(numberChange("trashDays", bad, undefined), { invalid: true }, bad);
	assert.deepEqual(numberChange("cacheMb", "0.5", undefined), { invalid: true }, "only whole numbers");
	assert.deepEqual(CLEANUP_FIELDS.map((f) => f.key), ["conversationDays", "runDays", "scratchDays", "cacheMb", "idleDays", "trashDays", "receivedDays", "designDays"]);
	assert.deepEqual(TIDY.map((t) => t.value), ["auto", "ask", "off"]);
});

test("cleanup fields: folders and their days are read as they are typed, and written back the same way", () => {
	assert.deepEqual(readFolders("audio: 2, out/sound = 14"), { audio: 2, "out/sound": 14 });
	assert.deepEqual(readFolders("/audio/: 2"), { audio: 2 });
	assert.deepEqual(readFolders(""), {});
	for (const bad of ["audio", "audio: 0", "audio: 1.5", "audio: 4000", "audio: two", "../x: 2", ": 3", "a//b: 1", "a\\b: 2", `${"a".repeat(201)}: 2`]) {
		assert.equal(readFolders(bad), undefined, bad);
	}
	assert.equal(foldersText({ audio: 2, "out/sound": 14 }), "audio: 2, out/sound: 14");
	assert.deepEqual(foldersChange("audio: 2", { audio: 2 }), {}, "the list as it was is no change");
	assert.deepEqual(foldersChange("audio: 3", { audio: 2 }), { value: { audio: 3 } });
	assert.deepEqual(foldersChange("", { audio: 2 }), { value: {} }, "emptied: they are all taken away");
	assert.deepEqual(foldersChange("audio", {}), { invalid: true });
	assert.deepEqual(protectChange("projects, /contacts.csv/, projects", []), { value: ["projects", "contacts.csv"] });
	assert.deepEqual(protectChange("projects", ["projects"]), {}, "as it was");
	assert.deepEqual(protectChange("", ["projects"]), { value: [] });
	for (const bad of ["../x", "a\\b", "a//b", "a".repeat(201)]) assert.deepEqual(protectChange(bad, []), { invalid: true }, bad);
});

test("cleanup fields: a size is said in the unit a person would use", () => {
	assert.deepEqual([0, 12, 2048, 5 * 1024 ** 2, 3.25 * 1024 ** 3].map(sizeText), ["empty", "under 1 KB", "2 KB", "5 MB", "3.3 GB"]);
});

test("cleanup fields: tidySummary describes every kind of cleaned item and returns undefined when nothing was due", () => {
	assert.equal(tidySummary({}), undefined);
	const full = tidySummary({ conversations: 2, runs: 1, scratch: 3, caches: 10 * 1024 * 1024, folders: 4, trash: 1, sources: 5, worktrees: 1, events: 12, media: 2, logRolled: true });
	assert.ok(full);
	for (const piece of ["2 conversations", "1 sub-agent record", "3 temp files", "10 MB of caches", "4 swept files", "1 trashed item", "5 received files", "1 worktree", "12 old events", "2 tool pictures", "rolled log"]) {
		assert.ok(full.includes(piece), `missing "${piece}" in: ${full}`);
	}
});
