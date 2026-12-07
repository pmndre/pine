import assert from "node:assert/strict";
import { test } from "node:test";
import { harness, mockMsg, until } from "./support/harness.ts";

const owner = { trust: "owner" as const };
const big = (tag: string) => `${tag} ${"word ".repeat(12_000)}`;

test("compact stores the summary on the task, emits it on done, and serves it via transcript (including older tasks)", async (t) => {
	const h = await harness({ agents: { main: {} } });
	t.after(() => h.close());

	// Seed enough conversation history to cross pi's keepRecentTokens threshold (~20k tokens).
	await h.pine.agents.run({ agent: "main", session: "work", prompt: mockMsg([{ text: big("first-reply") }], big("first-turn")), ...owner });
	await h.pine.agents.run({ agent: "main", session: "work", prompt: mockMsg([{ text: big("second-reply") }], big("second-turn")), ...owner });

	const events: any[] = [];
	h.pine.bus.subscribe("agent/main/done", (e) => void events.push(e.payload));

	const task = h.pine.agents.compact("main", "work");
	await until(() => h.pine.tasks.get(task.id)?.status === "done", 5000, "compaction task finishes");

	const stored = h.pine.tasks.get(task.id)!;
	assert.equal(stored.meta.compact, true);
	assert.ok(stored.meta.compaction?.summary.includes("SUMMARY-OK"), "summary stored on task.meta.compaction");
	assert.ok((stored.meta.compaction?.tokensBefore ?? 0) > 0, "tokensBefore recorded");

	const doneEv = events.find((e) => e.task === task.id);
	assert.ok(doneEv, "done event published");
	assert.equal(doneEv.compact, true);
	assert.equal(doneEv.compaction?.summary, stored.meta.compaction?.summary);

	const tr = h.pine.agents.transcript(task.id);
	assert.ok(tr, "transcript exists for compact task");
	assert.deepEqual(tr.entries, [{ kind: "text", text: stored.meta.compaction?.summary }]);

	// Simulate an older compaction saved before `meta.compaction` existed: transcript falls back to the session JSONL.
	const { compaction: _dropped, ...oldMeta } = stored.meta;
	h.pine.tasks.update(task.id, { meta: oldMeta });
	const fallback = h.pine.agents.transcript(task.id);
	assert.ok(fallback?.entries[0]?.text?.includes("SUMMARY-OK"), "older compaction recovers summary from session file");

	// Compacting a tiny session produces no summary and does not accidentally return another session's entry.
	const small = h.pine.agents.compact("main", "tiny");
	await until(() => h.pine.tasks.get(small.id)?.status === "done", 5000, "tiny compaction finishes");
	const smallTask = h.pine.tasks.get(small.id)!;
	assert.equal(smallTask.meta.compaction, undefined);
	assert.deepEqual(h.pine.agents.transcript(small.id)?.entries, []);
});
