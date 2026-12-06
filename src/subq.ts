import { createProvider, envApiKeyAuth, type Model, type Provider } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";

export const SUBQ_PROVIDER_ID = "subq";
const SUBQ_BASE_URL = "https://api.subq.ai/v1";

const SAVANT_CONTEXT_TOKENS = 4_000_000;
const SAVANT_OUTPUT_TOKENS = 128_000;

const savant = (id: string, name: string): Model<"openai-completions"> => ({
	id,
	name,
	api: "openai-completions",
	provider: SUBQ_PROVIDER_ID,
	baseUrl: SUBQ_BASE_URL,
	reasoning: true,
	thinkingLevelMap: { off: null, minimal: "low", low: "low", medium: "high", high: "high", xhigh: "max", max: "max" },
	input: ["text", "image"],
	cost: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0 },
	contextWindow: SAVANT_CONTEXT_TOKENS,
	maxTokens: SAVANT_OUTPUT_TOKENS,
	compat: {
		supportsStore: false,
		supportsDeveloperRole: false,
		supportsReasoningEffort: true,
		thinkingFormat: "openai",
		maxTokensField: "max_tokens",
	},
});

export function subqProvider(): Provider<"openai-completions"> {
	return createProvider({
		id: SUBQ_PROVIDER_ID,
		name: "SubQ",
		baseUrl: SUBQ_BASE_URL,
		auth: { apiKey: envApiKeyAuth("SubQ API key", ["SUBQ_API_KEY"]) },
		models: [savant("subq-savant-latest", "SubQ Savant"), savant("subq-savant-1.4", "SubQ Savant 1.4")],
		api: openAICompletionsApi(),
	});
}

export async function registerSubq(runtime: ModelRuntime): Promise<void> {
	if (new Set<string>(getBuiltinProviders()).has(SUBQ_PROVIDER_ID)) return;
	const refresh = runtime.refresh.bind(runtime);
	const started: ReturnType<ModelRuntime["refresh"]>[] = [];
	runtime.refresh = (options) => {
		const run = refresh(options);
		started.push(run);
		return run;
	};
	runtime.registerNativeProvider(subqProvider());
	runtime.refresh = refresh;
	await Promise.all(started);
}
