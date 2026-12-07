import assert from "node:assert/strict";
import { test } from "node:test";
import { EFFORT_SHORT, groupModels, resolveModelPick, resolveThinkingPick } from "../src/model-effort.ts";
import { REASONING } from "../src/text.ts";

test("groupModels groups by provider preserving order, filters by provider or model id, and falls back when unprefixed", () => {
	const models = [
		"anthropic/claude-opus-4-6",
		"openai-codex/gpt-5.4",
		"anthropic/claude-sonnet-4-6",
		"acp-antigravity-acp/default",
		"local-custom",
	];

	const all = groupModels(models, "");
	assert.deepEqual(
		all.map((g) => [g.provider, g.items.map((i) => i.label)]),
		[
			["anthropic", ["claude-opus-4-6", "claude-sonnet-4-6"]],
			["openai-codex", ["gpt-5.4"]],
			["acp-antigravity-acp", ["default"]],
			["Models", ["local-custom"]],
		],
	);

	// Filtering matches provider names and model names alike.
	const byProvider = groupModels(models, "codex");
	assert.deepEqual(byProvider.map((g) => g.items.map((i) => i.value)), [["openai-codex/gpt-5.4"]]);

	const byModel = groupModels(models, "sonnet");
	assert.deepEqual(byModel.map((g) => g.items.map((i) => i.value)), [["anthropic/claude-sonnet-4-6"]]);

	assert.deepEqual(groupModels(models, "does-not-exist"), []);
});

test("resolveModelPick skips no-op picks and clears overrides when choosing the agent default", () => {
	assert.deepEqual(resolveModelPick("anthropic/opus", "anthropic/opus", "anthropic/opus", false), { changed: false, next: null });
	assert.deepEqual(resolveModelPick("openai/gpt-5.4", "anthropic/opus", "anthropic/opus", false), { changed: true, next: "openai/gpt-5.4" });
	// Returning to the agent's default clears the conversation override instead of pinning it.
	assert.deepEqual(resolveModelPick("anthropic/opus", "openai/gpt-5.4", "anthropic/opus", true), { changed: true, next: null });
});

test("resolveThinkingPick skips empty/same values, clears overrides on agent default, and EFFORT_SHORT covers all levels", () => {
	assert.deepEqual(resolveThinkingPick(undefined, "high", "medium", true), { changed: false, next: null });
	assert.deepEqual(resolveThinkingPick("high", "high", "medium", true), { changed: false, next: null });
	assert.deepEqual(resolveThinkingPick("xhigh", "high", "medium", true), { changed: true, next: "xhigh" });
	assert.deepEqual(resolveThinkingPick("medium", "high", "medium", true), { changed: true, next: null });

	for (const level of REASONING) {
		assert.ok(EFFORT_SHORT[level], `missing short label for reasoning level "${level}"`);
	}
});
