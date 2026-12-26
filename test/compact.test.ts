import assert from "node:assert/strict";
import { test } from "node:test";
import {
	buildConsolidationPrompt,
	clampCompactionSummary,
	collectCompactionFiles,
	COMPACTION_CONSOLIDATE_CHARS,
	COMPACTION_SUMMARY_MAX_CHARS,
	shouldConsolidateCompaction,
	stripCompactionFileTags,
} from "../src/compaction.ts";
import type { PineEvent } from "../src/types.ts";
import { harness, mockMsg, until } from "./support/harness.ts";

const owner = { trust: "owner" as const };
const big = (tag: string) => `${tag} ${"word ".repeat(12_000)}`;

test("compact stores the summary on the task, emits it on done, publishes agent/<id>/compacted, and serves it via transcript (including older tasks)", async (t) => {
	const h = await harness({ agents: { main: {} } });
	t.after(() => h.close());

	// Seed enough conversation history to cross pi's keepRecentTokens threshold (~20k tokens).
	await h.pine.agents.run({ agent: "main", session: "work", prompt: mockMsg([{ text: big("first-reply") }], big("first-turn")), ...owner });
	await h.pine.agents.run({ agent: "main", session: "work", prompt: mockMsg([{ text: big("second-reply") }], big("second-turn")), ...owner });

	const events: any[] = [];
	const compacted: PineEvent[] = [];
	h.pine.bus.subscribe("agent/main/done", (e) => void events.push(e.payload));
	h.pine.bus.subscribe("agent/main/compacted", (e) => void compacted.push(e));

	const task = h.pine.agents.compact("main", "work");
	await until(() => h.pine.tasks.get(task.id)?.status === "done", 5000, "compaction task finishes");
	await h.pine.bus.drain();

	const stored = h.pine.tasks.get(task.id)!;
	assert.equal(stored.meta.compact, true);
	assert.ok(stored.meta.compaction?.summary.includes("SUMMARY-OK"), "summary stored on task.meta.compaction");
	assert.ok((stored.meta.compaction?.tokensBefore ?? 0) > 0, "tokensBefore recorded");

	const doneEv = events.find((e) => e.task === task.id);
	assert.ok(doneEv, "done event published");
	assert.equal(doneEv.compact, true);
	assert.equal(doneEv.compaction?.summary, stored.meta.compaction?.summary);

	// Persisted bus event carries the daemon compaction fact.
	const compactEv = compacted.find((e) => (e.payload as any)?.task === task.id);
	assert.ok(compactEv, "agent/main/compacted event published");
	assert.ok(compactEv.id > 0, "compacted event is persisted");
	assert.equal(compactEv.trust, "untrusted");
	assert.equal((compactEv.payload as any).agent, "main");
	assert.equal((compactEv.payload as any).session, "work");
	assert.equal((compactEv.payload as any).depth, 0);
	assert.equal((compactEv.payload as any).reason, "manual");
	assert.ok(((compactEv.payload as any).tokensBefore ?? 0) > 0);
	assert.ok(String((compactEv.payload as any).summary).includes("SUMMARY-OK"));

	const tr = h.pine.agents.transcript(task.id);
	assert.ok(tr, "transcript exists for compact task");
	assert.deepEqual(tr.entries, [{ kind: "text", text: stored.meta.compaction?.summary }]);

	// Simulate an older compaction saved before `meta.compaction` existed: transcript falls back to the session JSONL.
	const { compaction: _dropped, ...oldMeta } = stored.meta;
	h.pine.tasks.update(task.id, { meta: oldMeta });
	const fallback = h.pine.agents.transcript(task.id);
	assert.ok(fallback?.entries[0]?.text?.includes("SUMMARY-OK"), "older compaction recovers summary from session file");

	// Compacting a tiny session produces no summary, no compacted event, and does not accidentally return another session's entry.
	const small = h.pine.agents.compact("main", "tiny");
	await until(() => h.pine.tasks.get(small.id)?.status === "done", 5000, "tiny compaction finishes");
	await h.pine.bus.drain();
	const smallTask = h.pine.tasks.get(small.id)!;
	assert.equal(smallTask.meta.compaction, undefined);
	assert.deepEqual(h.pine.agents.transcript(small.id)?.entries, []);
	assert.equal(compacted.filter((e) => (e.payload as any)?.session === "tiny").length, 0);
});

test("automatic compaction publishes agent/<id>/compacted", async (t) => {
	const h = await harness({
		agents: { main: {} },
		model: { contextWindow: 40_000 },
	});
	t.after(() => h.close());

	const compacted: PineEvent[] = [];
	h.pine.bus.subscribe("agent/main/compacted", (e) => void compacted.push(e));

	// Two large turns overflow the context window so pi auto-compacts without /compact.
	await h.pine.agents.run({ agent: "main", session: "auto", prompt: mockMsg([{ text: big("turn-one") }], big("prompt-one")), ...owner });
	const second = await h.pine.agents.run({ agent: "main", session: "auto", prompt: mockMsg([{ text: big("turn-two") }], big("prompt-two")), ...owner });
	await h.pine.bus.drain();

	const autoEv = compacted.find((e) => (e.payload as any)?.session === "auto");
	assert.ok(autoEv, "automatic compaction publishes agent/main/compacted");
	assert.ok(autoEv.id > 0, "automatic compaction event is persisted");
	assert.equal((autoEv.payload as any).reason, "overflow");
	assert.equal((autoEv.payload as any).task, second.id);
	assert.ok(((autoEv.payload as any).tokensBefore ?? 0) > 0);
	assert.ok(String((autoEv.payload as any).summary).includes("SUMMARY-OK"));
});

test("compaction consolidation helpers bound summary size and preserve file lists across hook compactions", () => {
	assert.equal(shouldConsolidateCompaction({ previousSummary: undefined }), false);
	assert.equal(shouldConsolidateCompaction({ previousSummary: "short summary" }), false);
	assert.equal(shouldConsolidateCompaction({ previousSummary: "x".repeat(COMPACTION_CONSOLIDATE_CHARS) }), true);

	const stripped = stripCompactionFileTags("## Goal\nShip it\n\n<read-files>\na.ts\n</read-files>\n\n<modified-files>\nb.ts\n</modified-files>");
	assert.equal(stripped, "## Goal\nShip it");

	const huge = `## Goal\nKeep this goal.\n${"line of stale exploration\n".repeat(1200)}## Next Steps\n1. Write the fix.`;
	const clamped = clampCompactionSummary(huge);
	assert.ok(clamped.length <= COMPACTION_SUMMARY_MAX_CHARS, `clamped length ${clamped.length} <= ${COMPACTION_SUMMARY_MAX_CHARS}`);
	assert.ok(clamped.includes("Keep this goal."), "keeps opening goal");
	assert.ok(clamped.includes("Write the fix."), "keeps trailing next steps");
	assert.ok(clamped.includes("trimmed to preserve context window"), "includes trim marker");

	const files = collectCompactionFiles(
		{ fileOps: { read: new Set(["c.ts", "b.ts"]), edited: new Set(["b.ts"]), written: new Set(["d.ts"]) } },
		[
			{ type: "compaction", fromHook: true, details: { readFiles: ["a.ts", "b.ts"], modifiedFiles: ["m.ts"] } },
		],
	);
	assert.deepEqual(files.readFiles, ["a.ts", "c.ts"]);
	assert.deepEqual(files.modifiedFiles, ["b.ts", "d.ts", "m.ts"]);

	const { systemPrompt, userPrompt } = buildConsolidationPrompt(
		{
			messagesToSummarize: [],
			turnPrefixMessages: [],
			previousSummary: "## Goal\nOld\n\n<read-files>\nfoo.ts\n</read-files>",
		},
		"focus on tests",
	);
	assert.ok(systemPrompt.includes("Consolidate"));
	assert.ok(userPrompt.includes("REWRITE AND CONSOLIDATE"));
	assert.ok(userPrompt.includes("Additional focus: focus on tests"));
	assert.ok(!userPrompt.includes("<read-files>"), "strips old file tags from previous summary");
});

test("repeated compaction consolidates and clamps growing summaries via session_before_compact", async (t) => {
	let summaryCall = 0;
	const seenPrompts: string[] = [];
	const h = await harness({
		agents: { main: {} },
		mockOptions: {
			withoutTools: ({ user }: { user: string }) => {
				if (!user.includes("<conversation>")) return "SUMMARY-OK";
				summaryCall++;
				seenPrompts.push(user);
				if (summaryCall === 1) {
					// First compaction produces a large summary that crosses COMPACTION_CONSOLIDATE_CHARS.
					return `## Goal\nBuild widget\n\n## Critical Context\n${"detail ".repeat(1400)}`;
				}
				// Second compaction simulates an uncooperative model returning an oversized summary.
				return `## Goal\nBuild widget\n\n## Critical Context\n${"verbose ".repeat(3500)}\n\n## Next Steps\n1. Finish widget.`;
			},
		},
	});
	t.after(() => h.close());

	await h.pine.agents.run({ agent: "main", session: "long", prompt: mockMsg([{ text: big("r1") }], big("u1")), ...owner });
	await h.pine.agents.run({ agent: "main", session: "long", prompt: mockMsg([{ text: big("r2") }], big("u2")), ...owner });

	const first = h.pine.agents.compact("main", "long");
	await until(() => h.pine.tasks.get(first.id)?.status === "done", 5000, "first compaction finishes");
	const firstSummary = h.pine.tasks.get(first.id)?.meta.compaction?.summary ?? "";
	assert.ok(firstSummary.length >= COMPACTION_CONSOLIDATE_CHARS, "first compaction crossed consolidation threshold");
	assert.ok(!seenPrompts[0].includes("REWRITE AND CONSOLIDATE"), "first compaction used pi default prompt");

	// Add enough new turns to cross keepRecentTokens (~20k) without triggering auto-compaction before manual compact.
	const med = (tag: string) => `${tag} ${"word ".repeat(6_000)}`;
	await h.pine.agents.run({ agent: "main", session: "long", prompt: mockMsg([{ text: med("r3") }], med("u3")), ...owner });
	await h.pine.agents.run({ agent: "main", session: "long", prompt: mockMsg([{ text: med("r4") }], med("u4")), ...owner });

	const second = h.pine.agents.compact("main", "long");
	await until(() => h.pine.tasks.get(second.id)?.status === "done", 5000, "second compaction finishes");
	const secondSummary = h.pine.tasks.get(second.id)?.meta.compaction?.summary ?? "";
	assert.ok(seenPrompts[1]?.includes("REWRITE AND CONSOLIDATE"), "second compaction used Pine consolidating prompt");
	assert.ok(secondSummary.length <= COMPACTION_SUMMARY_MAX_CHARS, `second summary clamped (${secondSummary.length} <= ${COMPACTION_SUMMARY_MAX_CHARS})`);
	assert.ok(secondSummary.includes("Build widget"), "preserved goal");
	assert.ok(secondSummary.includes("Finish widget."), "preserved next steps");
});
