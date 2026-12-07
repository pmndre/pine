// Pure model + reasoning effort picker logic shared by ModelEffortPicker and its unit tests.
import { narrow } from "./text.ts";

/** Short labels for the 7-step ToggleGroup so every level fits cleanly on one line. */
export const EFFORT_SHORT: Record<string, string> = {
	off: "off",
	minimal: "min",
	low: "low",
	medium: "med",
	high: "high",
	xhigh: "xhigh",
	max: "max",
};

export interface ModelEntry {
	value: string;
	label: string;
	provider: string;
	about: string;
	words: string;
}

export interface ModelGroup {
	provider: string;
	items: ModelEntry[];
}

/** Split `provider/model` ids, filter with `narrow()`, and group by provider in original order. */
export function groupModels(models: readonly string[], query: string): ModelGroup[] {
	const entries: ModelEntry[] = models.map((m) => {
		const slash = m.indexOf("/");
		const provider = slash > 0 ? m.slice(0, slash) : "Models";
		const label = slash > 0 ? m.slice(slash + 1) : m;
		return { value: m, label, provider, about: provider, words: m };
	});
	const matched = narrow(query, entries);
	const byProvider = new Map<string, ModelEntry[]>();
	for (const entry of matched) {
		const bucket = byProvider.get(entry.provider);
		if (bucket) bucket.push(entry);
		else byProvider.set(entry.provider, [entry]);
	}
	return [...byProvider.entries()].map(([provider, items]) => ({ provider, items }));
}

/** Decide what `setSessionModel` call a model pick translates to (`null` clears an override back to the agent default). */
export function resolveModelPick(picked: string, current?: string, defaultModel?: string, modelOverride?: boolean): { changed: boolean; next: string | null } {
	if (picked === current) return { changed: false, next: null };
	return { changed: true, next: picked === defaultModel && modelOverride ? null : picked };
}

/** Decide what `setReasoning` call an effort toggle translates to (`null` clears an override back to the agent default). */
export function resolveThinkingPick(picked: string | undefined, current: string, defaultThinking?: string, thinkingOverride?: boolean): { changed: boolean; next: string | null } {
	if (!picked || picked === current) return { changed: false, next: null };
	return { changed: true, next: picked === defaultThinking && thinkingOverride ? null : picked };
}
