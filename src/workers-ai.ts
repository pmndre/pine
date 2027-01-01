import { setTimeout as delay } from "node:timers/promises";
import { CLOUDFLARE_WORKERS_AI_CLASSIFIER_MODELS } from "@earendil-works/pi-ai/providers/cloudflare-workers-ai.models";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { type Agent, fetch } from "undici";
import type { AskQuestions } from "./ask.ts";
import { WORKERS_AI, WORKERS_AI_MODEL } from "./config.ts";
import { refusal } from "./systemone.ts";

// Cloudflare Workers AI as a place decision models are (src/decisions.ts): Clef 2, asked through pi's
// classifier with the sign-in of pi's provider, the one agents use for the chat models there. What is pine's
// own is what the other decision models have too: no redirect is followed, the guard of the web is on, a busy
// answer is tried again, and an error is said in pine's words, never with what the server wrote.

const WHO = "Cloudflare Workers AI";

/** What is asked of pi: whether it is signed in, and the request with that sign-in's token and account. */
export type Classifier = Pick<ModelRuntime, "classify" | "hasConfiguredAuth">;
type Classify = Parameters<ModelRuntime["classify"]>;

/** Where Clef 2 is, from pi's catalog and never from the configuration; only a test moves it. */
export const clef = { baseUrl: CLOUDFLARE_WORKERS_AI_CLASSIFIER_MODELS[WORKERS_AI_MODEL].baseUrl as string };

/** pine's questions in pi's words: yesno is bool (`noul` on the wire), question is instructions, options and levels are criteria. */
const toPi = (questions: AskQuestions) =>
	Object.fromEntries(
		Object.entries(questions).map(([name, q]) => [
			name,
			q.type === "yesno" ? { type: "bool", instructions: q.question } : q.type === "choice" ? { type: "choice", instructions: q.question, criteria: q.options } : { type: "score", instructions: q.question, criteria: q.levels },
		]),
	) as Classify[1]["questions"];

/** Put all questions to Clef 2 in one request. What comes back is unchecked; the router checks it (src/ask.ts). */
export async function askWorkersAi(o: { pi: Classifier; questions: AskQuestions; data: unknown; signal: AbortSignal; timeoutMs: number; guard?: Agent; retries: number[]; send?: typeof fetch }): Promise<Record<string, unknown>> {
	if (!o.pi.hasConfiguredAuth(WORKERS_AI)) throw new Error(`pine is not signed in to ${WHO}. Your owner signs in under Settings > Models, or with: pine login ${WORKERS_AI}`);
	const model = { ...CLOUDFLARE_WORKERS_AI_CLASSIFIER_MODELS[WORKERS_AI_MODEL], baseUrl: clef.baseUrl };
	const send = o.send ?? fetch;
	// A route's data may be text, which the API takes as it is; pi's type names only objects and hands on either.
	const context = { state: (o.data ?? "") as Classify[1]["state"], questions: toPi(o.questions) };
	for (let attempt = 0; ; attempt++) {
		let status: number | undefined;
		const late = AbortSignal.timeout(o.timeoutMs);
		const result = await o.pi.classify(model, context, {
			maxRetries: 0,
			signal: AbortSignal.any([o.signal, late]),
			fetch: ((url: string | URL, init: object) => send(url, { ...init, redirect: "error", ...(o.guard ? { dispatcher: o.guard } : {}) })) as unknown as typeof globalThis.fetch,
			onResponse: (res) => void (status = res.status),
		});
		if (result.stopReason === "stop")
			return Object.fromEntries(
				Object.entries(result.answers).map(([name, a]) => [name, a.type === "bool" ? { yes: a.probability } : a.type === "choice" ? { choice: a.choice, confidence: a.confidence } : { score: a.score, confidence: a.confidence }]),
			);
		o.signal.throwIfAborted();
		if (late.aborted) throw new Error(`${WHO} did not answer within ${o.timeoutMs / 1000} s`);
		if ((status === 429 || status === 529) && attempt < o.retries.length) {
			await delay(o.retries[attempt], undefined, { signal: o.signal });
			continue;
		}
		// pi's message repeats what the server wrote, so it is used only where no server answered.
		if (status === undefined) throw new Error(`${WHO} could not be reached: ${result.errorMessage ?? "no answer"}`);
		if (status === 401 || status === 403) throw new Error(`${WHO} did not accept the account ID and API token (${status}). Sign in again under Settings > Models with a token that has the permission Workers AI Read for that account`);
		if (status === 429) throw new Error(`${WHO} is busy, or the account reached its limit (429), also after waiting`);
		if (status < 400) throw new Error(`${WHO} did not answer every question as it was asked`);
		throw new Error(refusal(WHO, WORKERS_AI_MODEL, status));
	}
}
