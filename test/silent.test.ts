import assert from "node:assert/strict";
import { test } from "node:test";
import { indentBullet } from "../src/agents.ts";
import { createReplyStreamFilter, splitReplySuggestion } from "../src/reply-suggest.ts";
import { maybeSilent, parseRouteDirective, silent, stripGoalMarkers, stripLeadingGoalMarkers } from "../src/silent.ts";

test("silent: suppresses NO_REPLY and SILENT with trailing, leading, or mixed goal markers", () => {
	assert.equal(silent("NO_REPLY"), true);
	assert.equal(silent("  SILENT  \n"), true);
	assert.equal(silent("NO_REPLY\n<!-- GOAL_COMPLETE -->"), true);
	assert.equal(silent("NO_REPLY\r\n<!-- GOAL_COMPLETE -->\r\n"), true);
	assert.equal(silent("NO_REPLY\n<!-- GOAL_CANCELLED -->"), true);
	assert.equal(silent("NO_REPLY <!-- GOAL_CANCELED -->"), true);
	assert.equal(silent("NO_REPLY<!--GOAL_COMPLETE-->"), true);
	assert.equal(silent("<!-- GOAL_COMPLETE -->\nNO_REPLY"), true);
	assert.equal(silent("  <!-- GOAL_COMPLETE --> \n  NO_REPLY  \n <!-- GOAL_CANCELLED -->  "), true);
	assert.equal(silent("SILENT\n<!--  goal_complete  -->"), true);
});

test("silent: suppresses bare goal-marker-only replies while keeping empty and prose replies non-silent", () => {
	assert.equal(silent("<!-- GOAL_COMPLETE -->"), true);
	assert.equal(silent("  <!-- GOAL_CANCELLED -->\n"), true);
	assert.equal(silent("<!-- GOAL_COMPLETE -->\n<!-- GOAL_CANCELLED -->"), true);
	assert.equal(silent("<!--GOAL_COMPLETE-->"), true);

	assert.equal(silent(undefined), false);
	assert.equal(silent(""), false);
	assert.equal(silent("   \n\t  "), false);
	assert.equal(silent("Done.\n<!-- GOAL_COMPLETE -->"), false);
	assert.equal(silent("<!-- GOAL_COMPLETE -->\nDone."), false);
	assert.equal(silent("<!-- other comment -->"), false);
	assert.equal(silent("```text\nNO_REPLY\n<!-- GOAL_COMPLETE -->\n```"), false);
});

test("stripGoalMarkers and stripLeadingGoalMarkers: strip edge markers without touching prose or code fences", () => {
	assert.equal(stripGoalMarkers("NO_REPLY\n<!-- GOAL_COMPLETE -->"), "NO_REPLY");
	assert.equal(stripGoalMarkers("<!-- GOAL_CANCELLED -->\nDone."), "Done.");
	assert.equal(stripGoalMarkers("Done.\n\n<!-- GOAL_COMPLETE -->\n"), "Done.");
	assert.equal(stripGoalMarkers("<!-- GOAL_COMPLETE -->"), "");
	assert.equal(stripGoalMarkers("Pine strips <!-- GOAL_COMPLETE --> markers."), "Pine strips <!-- GOAL_COMPLETE --> markers.");
	assert.equal(stripGoalMarkers("<!-- pr-reel -->"), "<!-- pr-reel -->");
	const fenced = "Example:\n```text\nNO_REPLY\n<!-- GOAL_COMPLETE -->\n```";
	assert.equal(stripGoalMarkers(fenced), fenced);
	assert.equal(stripLeadingGoalMarkers("<!-- GOAL_COMPLETE -->\nHello\n<!-- GOAL_CANCELLED -->"), "Hello\n<!-- GOAL_CANCELLED -->");
});

test("maybeSilent: holds streaming prefixes of NO_REPLY + goal markers and releases non-silent text immediately", () => {
	for (const full of [
		"NO_REPLY\n<!-- GOAL_COMPLETE -->",
		"NO_REPLY\n<!--\nGOAL_COMPLETE\n-->",
		"NO_REPLY <!-- GOAL_CANCELLED -->",
		"<!-- GOAL_COMPLETE -->\nNO_REPLY",
		"<!-- GOAL_COMPLETE -->",
		"ROUTE:@dev\n<!-- GOAL_COMPLETE -->",
	]) {
		for (let i = 1; i <= full.length; i++) {
			assert.equal(maybeSilent(full.slice(0, i)), true, `should hold prefix ${JSON.stringify(full.slice(0, i))}`);
		}
	}

	assert.equal(maybeSilent("Hello"), false);
	assert.equal(maybeSilent("NO_REPLY\nActually, one thing"), false);
	assert.equal(maybeSilent("NO_REPLY\n<!-- GOAL_COMPLETE -->\nHello"), false);
	assert.equal(maybeSilent("<!-- GOAL_COMPLETE -->\nHello"), false);
	assert.equal(maybeSilent("<!-- note -->"), false);
	assert.equal(maybeSilent("silent mode is off"), false);
});

test("parseRouteDirective: handles trailing and leading goal markers", () => {
	assert.equal(parseRouteDirective("ROUTE:@dev"), "dev");
	assert.equal(parseRouteDirective("ROUTE:@dev\n<!-- GOAL_COMPLETE -->"), "dev");
	assert.equal(parseRouteDirective("<!-- GOAL_CANCELLED -->\nROUTE:@pine-reels:mm"), "pine-reels:mm");
	assert.equal(parseRouteDirective("<!-- GOAL_COMPLETE -->"), undefined);
});

test("reply-suggest: strips trailing goal markers alone or alongside directives, preserving fenced blocks", () => {
	assert.deepEqual(splitReplySuggestion("Done.\n<!-- GOAL_COMPLETE -->"), { text: "Done.", suggestion: undefined, title: undefined });
	assert.deepEqual(splitReplySuggestion("Done.\n<pine-next>Open PR</pine-next>\n<!-- GOAL_COMPLETE -->"), {
		text: "Done.",
		suggestion: "Open PR",
		title: undefined,
	});
	assert.deepEqual(splitReplySuggestion("Done.\n<!-- GOAL_CANCELLED -->\n<pine-title>Fix leak</pine-title>"), {
		text: "Done.",
		suggestion: undefined,
		title: "Fix leak",
	});
	const fenced = "Quote:\n```text\nNO_REPLY\n<!-- GOAL_COMPLETE -->\n```";
	assert.equal(splitReplySuggestion(fenced).text, fenced);
	assert.equal(splitReplySuggestion("Keep <!-- note --> here").text, "Keep <!-- note --> here");

	// Character-by-character streaming filter never emits trailing goal marker.
	const filter = createReplyStreamFilter();
	const streamed = "Rendered cleanly.\n<pine-next>Ship it</pine-next>\n<!-- GOAL_COMPLETE -->";
	let emitted = "";
	for (const ch of streamed) {
		filter.push(ch);
		emitted += filter.take(false).emit;
	}
	const end = filter.take(true);
	emitted += end.emit;
	assert.equal(emitted, "Rendered cleanly.");
	assert.equal(end.suggestion, "Ship it");
});

test("indentBullet: indents continuation lines so embedded /goal snippets never start at column 0", () => {
	assert.equal(indentBullet("single line"), "single line");
	assert.equal(indentBullet("snippet:\n/goal run tests\nline 3"), "snippet:\n  /goal run tests\n  line 3");
	assert.equal(indentBullet("a\r\n/goal b"), "a\n  /goal b");
});
