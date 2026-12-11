import type { AskedQuestion } from "./api.ts";

/** A question's label in the thread and multi-question answers: its number in its turn. */
export const questionLabel = (n: number) => `Q${n}`;

/**
 * The number each of `shown` has in its turn, counted from 1 in the order the turn asked them: its
 * place in the turn's record (`all`, which may have gaps while the turn still asks). The thread says
 * it ("Q2 · ..."), the card's answer names it ("Q2: ..."), and the agent was told it ("Asked as Q2").
 */
export function questionNumbers(all: ReadonlyArray<AskedQuestion | undefined>, shown: ReadonlyArray<AskedQuestion>): number[] {
	return shown.map((q, i) => all.indexOf(q) + 1 || i + 1);
}

/**
 * What the questions' card sends, as the owner's message: for a question alone, the label picked (the
 * ticks joined by ", "); for several, one line per question answered, "Q<n>: <answer>", by the number
 * the agent was told for it (`numbers`, by default their order here). A question skipped, or one
 * without options, adds nothing. `picked` holds the numbers of the options picked for each question,
 * counted from 1.
 */
export function answerText(questions: ReadonlyArray<AskedQuestion>, picked: ReadonlyArray<ReadonlyArray<number>>, numbers?: ReadonlyArray<number>): string {
	const answers = questions.map((q, i) => (picked[i] ?? []).map((n) => q.options?.[n - 1]?.label).filter(Boolean).join(", "));
	if (questions.length === 1) return answers[0] ?? "";
	return questions.flatMap((_, i) => (answers[i] ? [`${questionLabel(numbers?.[i] ?? i + 1)}: ${answers[i]}`] : [])).join("\n");
}

/** Result of parsing an owner's reply against a turn's asked questions. */
export interface ParsedQuestionAnswer {
	/** 1-based option indices picked for each question, in ascending order (empty when skipped or unmatched). */
	picked: number[][];
	/**
	 * True when every line of the reply matched offered option labels with no extra free text,
	 * and at least one option was picked (so the reply carries nothing beyond the checked chips).
	 */
	exact: boolean;
}

/**
 * Match a single question's answer text against its offered option labels.
 * For `multiSelect`, matches comma-space separated labels greedily (longest label first) so labels
 * containing ", " are still recognized cleanly.
 */
function matchOptions(q: AskedQuestion, raw: string): number[] | undefined {
	const options = q.options;
	if (!options?.length) return undefined;
	const value = raw.trim();
	if (!value) return undefined;
	if (!q.multiSelect) {
		const idx = options.findIndex((o) => o.label === value);
		return idx >= 0 ? [idx + 1] : undefined;
	}
	// Try longer labels first so a label that itself contains ", " is never split prematurely.
	const order = options.map((o, i) => ({ label: o.label, num: i + 1 })).sort((a, b) => b.label.length - a.label.length);
	const used = new Set<number>();
	const walk = (rest: string): number[] | undefined => {
		for (const item of order) {
			if (used.has(item.num) || !item.label) continue;
			if (rest === item.label) return [item.num];
			if (rest.startsWith(`${item.label}, `)) {
				used.add(item.num);
				const tail = walk(rest.slice(item.label.length + 2));
				used.delete(item.num);
				if (tail) return [item.num, ...tail];
			}
		}
		return undefined;
	};
	const found = walk(value);
	return found ? found.sort((a, b) => a - b) : undefined;
}

/**
 * Inverse of `answerText`: parse an owner's reply back into 1-based option picks per question.
 * Returns `exact: true` only when the entire reply is explained by the matched option picks (no free
 * text, no unmatched lines, at least one option matched).
 */
export function parseQuestionAnswer(
	questions: ReadonlyArray<AskedQuestion>,
	text: string,
	numbers?: ReadonlyArray<number>,
): ParsedQuestionAnswer {
	const empty: ParsedQuestionAnswer = { picked: questions.map(() => []), exact: false };
	const trimmed = text.trim();
	if (!trimmed || !questions.length) return empty;
	if (questions.length === 1) {
		const q = questions[0];
		const num = numbers?.[0] ?? 1;
		const prefix = `${questionLabel(num)}:`;
		let nums = matchOptions(q, trimmed);
		if (!nums && trimmed.startsWith(prefix)) nums = matchOptions(q, trimmed.slice(prefix.length).trim());
		return nums?.length ? { picked: [nums], exact: true } : empty;
	}
	const byNum = new Map<number, number>();
	for (let i = 0; i < questions.length; i++) byNum.set(numbers?.[i] ?? i + 1, i);
	const picked = questions.map(() => [] as number[]);
	const seen = new Set<number>();
	let allMatched = true;
	let anyMatched = false;
	for (const line of trimmed.split(/\r?\n/)) {
		const m = /^Q(\d+):\s*(.+)$/.exec(line.trim());
		if (!m) {
			allMatched = false;
			continue;
		}
		const idx = byNum.get(Number(m[1]));
		if (idx === undefined || seen.has(idx)) {
			allMatched = false;
			continue;
		}
		seen.add(idx);
		const nums = matchOptions(questions[idx], m[2]);
		if (nums?.length) {
			picked[idx] = nums;
			anyMatched = true;
		} else {
			allMatched = false;
		}
	}
	return { picked, exact: allMatched && anyMatched };
}
