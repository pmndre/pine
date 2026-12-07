// Inline compaction summary in the page store: live transition, reload, older-task fallback, and full export.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { openPage } from "../support/page.ts";

const big = (tag: string) => `${tag} ${"word ".repeat(12_000)}`;

test("compaction updates one inline compact item with summary, survives reload, and loads older summaries on demand", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();

	await p.store.submit(tab, mockMsg([{ text: big("first-reply") }], big("first-turn")));
	await p.until(() => p.answers().length === 1 && !tab.busy, "first reply");
	await p.store.submit(tab, mockMsg([{ text: big("second-reply") }], big("second-turn")));
	await p.until(() => p.answers().length === 2 && !tab.busy, "second reply");

	const { task } = await p.api.compact("main", "main");
	await p.until(() => {
		const row = tab.items.find((i) => i.t === "compact" && i.task === task);
		return row?.t === "compact" && row.status === "done";
	}, "live compaction item to finish");

	// Must not create a fake assistant answer or duplicate note.
	assert.equal(p.answers().length, 2, "compaction does not add an answer item");
	const compactRows = tab.items.filter((i) => i.t === "compact");
	assert.equal(compactRows.length, 1, "one compact row");
	const liveRow = compactRows[0];
	assert.equal(liveRow.status, "done");
	assert.equal(liveRow.hasSummary, true);
	assert.ok(liveRow.summary?.includes("SUMMARY-OK"), "live compact item carries summary");
	assert.ok((liveRow.tokensBefore ?? 0) > 0, "tokensBefore populated");

	// Export (full) includes the compaction summary in a details block.
	const md = await p.store.markdownOf(tab, true);
	assert.ok(md.includes("<details><summary>Summary</summary>"), "full export includes summary details");
	assert.ok(md.includes("SUMMARY-OK"), "full export includes summary text");

	// Reload keeps the compact item and its summary.
	p = await p.reload();
	await p.until(() => p.tab().loaded, "reloaded conversation");
	const reloaded = p.tab().items.find((i) => i.t === "compact");
	assert.ok(reloaded && reloaded.t === "compact", "compact item restored on reload");
	assert.equal(reloaded.status, "done");
	assert.ok(reloaded.summary?.includes("SUMMARY-OK"), "summary restored on reload");

	// Older compaction without `meta.compaction` still advertises `hasSummary` and loads lazily via transcript.
	const stored = p.h.pine.tasks.get(task)!;
	const { compaction: _dropped, ...oldMeta } = stored.meta;
	p.h.pine.tasks.update(task, { meta: oldMeta });
	p = await p.reload();
	await p.until(() => p.tab().loaded, "reloaded conversation with older compaction");
	const older = p.tab().items.find((i) => i.t === "compact");
	assert.ok(older && older.t === "compact");
	assert.equal(older.summary, undefined, "older task starts without inline summary");
	assert.equal(older.hasSummary, true, "older task can still expand");
	assert.ok((older.tokensBefore ?? 0) > 0, "tokens parsed from result text");
	await p.store.loadCompactionSummary(p.tab(), older);
	const loaded = p.tab().items.find((i) => i.t === "compact");
	assert.ok(loaded && loaded.t === "compact" && loaded.summary?.includes("SUMMARY-OK"), "lazy fetch fills summary from session file");
});
