import { CheckIcon, ChevronUpIcon, CornerDownRightIcon, EyeIcon, MessageCircleQuestionIcon, PencilIcon, Undo2Icon, XIcon } from "lucide-react";
import { Trace, TraceDescription, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from "@/components/ui/item";
import {
	Questionnaire,
	QuestionnaireActions,
	QuestionnaireChoice,
	QuestionnaireChoiceDescription,
	QuestionnaireChoices,
	QuestionnaireDescription,
	QuestionnaireInput,
	QuestionnaireItem,
	QuestionnaireNext,
	QuestionnairePrevious,
	QuestionnaireProgress,
	QuestionnaireSkip,
	QuestionnaireSubmit,
	QuestionnaireTitle,
} from "@/components/ui/questionnaire";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { AskedQuestion } from "../api.ts";
import { answerText, questionLabel, questionNumbers } from "../questions.ts";

export { answerText, questionNumbers };

/**
 * A question once it is settled, folded into one line of the conversation: what was asked, and what
 * was answered (or that it was not).
 */
export function QuestionTrace({ question, answer, answered, by, ...props }: React.ComponentProps<typeof Trace> & {
	question: string;
	/** What was answered, when the page knows it (it was answered here). */
	answer?: string;
	answered: boolean;
	/** Who answered, such as "you" or "telegram". */
	by?: string;
}) {
	const about = [answered && answer ? answer : "", by ? `(${by})` : ""].filter(Boolean).join(" · ");
	return (
		<Trace {...props}>
			<TraceLine>
				<TraceIcon>{answered ? <CheckIcon /> : <XIcon />}</TraceIcon>
				<TraceTitle className="select-text" title={question}>
					{answered ? "Answered" : "No answer"} · {question.replace(/\s+/g, " ")}
				</TraceTitle>
				{about ? <TraceDescription className="select-text">{about}</TraceDescription> : null}
			</TraceLine>
		</Trace>
	);
}

/**
 * Where a card above the composer sits: a stock `ScrollArea` with this class. Capped at 45dvh
 * (up to 28rem) so that even on a short window or split pane the thread above stays visible while
 * long option lists scroll inside, and the composer is never pushed out of the pane. A cut option
 * fades out (stock `scroll-fade-y` on the viewport) rather than ending at a hard edge. The viewport
 * clips what it holds, a field's focus ring too: it is padded by the ring's width (stock `ring-3`),
 * and the slot reaches out by as much, so that the card keeps the column's edges and its ring is whole.
 */
export const COMPOSER_QUESTION = "-m-[3px] flex max-h-[min(28rem,45dvh)] min-h-0 min-w-0 flex-col *:data-[slot=scroll-area-viewport]:p-[3px] *:data-[slot=scroll-area-viewport]:scroll-fade-y";

/** Scroll container inside a framed `Card` above the composer: caps height and preserves top/bottom focus rings. */
export const COMPOSER_QUESTION_CARD_SCROLL = "-my-[3px] flex max-h-[min(28rem,45dvh)] min-h-0 min-w-0 flex-col *:data-[slot=scroll-area-viewport]:py-[3px] *:data-[slot=scroll-area-viewport]:scroll-fade-y";

/** One answer a question offers: a label, and a line that says what it means. */
export interface QuestionCardOption {
	label: string;
	description?: string;
	/** What the option is, in a word that stays when its label is reworded (`data-option`), where the asker has one. */
	id?: string;
}

/**
 * What a card above the composer tells the composer under it while it is on screen. The composer
 * asks this, and nothing else, about what lies above it.
 */
export interface HostedCard {
	/** A question card's options, for a host that answers it from typed text (pine's own setup steps). */
	options?: QuestionCardOption[];
	multiple?: boolean;
	answer?: (picked: number[]) => void;
	/** What the owner typed in the composer and sent: true when the card took it, and nothing is then sent. */
	type?: (text: string) => boolean;
	/** The card holds a secret field: what is typed in the composer is neither shown nor kept, and pine says to paste it in the card. */
	secret?: true;
	/** What the composer says while this card takes what is typed. */
	placeholder?: string;
}

/** Where a card registers while it is on screen: `register` returns what to call when it goes. */
export interface QuestionCardHostValue {
	register: (card: HostedCard) => () => void;
}

/**
 * The one way from a card above the composer to the composer: every card there registers with the
 * nearest host (`useHostedCard`). A conversation's host is a `ComposerCardSlot`, which its composer
 * reads; pine's setup steps put a host of their own in between, which adds how typed text answers
 * their cards.
 */
export const QuestionCardHost = createContext<QuestionCardHostValue | undefined>(undefined);

/** Register a card with the nearest host while it is on screen (nothing for `undefined`). */
export function useHostedCard(card: HostedCard | undefined): void {
	const host = useContext(QuestionCardHost);
	useEffect(() => (card ? host?.register(card) : undefined), [host, card]);
}

/**
 * A conversation's host: the card registered last that is still on screen. The composer is told
 * only when what it draws from the card changes (whether the card takes typed text, a secret, the
 * placeholder), so that a card drawn again does not draw the composer again.
 */
export class ComposerCardSlot implements QuestionCardHostValue {
	private cards: HostedCard[] = [];
	private listeners = new Set<() => void>();
	private shown = "";

	get card(): HostedCard | undefined {
		return this.cards.at(-1);
	}

	register = (card: HostedCard): (() => void) => {
		this.cards.push(card);
		this.changed();
		return () => {
			this.cards = this.cards.filter((c) => c !== card);
			this.changed();
		};
	};

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => void this.listeners.delete(listener);
	};

	/** What the composer draws from the card, as a text that changes only when that does (`useSyncExternalStore`). */
	looks = (): string => {
		const c = this.card;
		return c ? JSON.stringify([Boolean(c.type), Boolean(c.secret), c.placeholder ?? ""]) : "";
	};

	// Looked at once the effects have run: a card drawn again goes and comes back in one go, which changes nothing.
	private changed(): void {
		queueMicrotask(() => {
			const now = this.looks();
			if (now === this.shown) return;
			this.shown = now;
			for (const l of this.listeners) l();
		});
	}
}

/**
 * A question put to the owner, inline above the composer of its conversation: shadcn's
 * `Questionnaire` with one item, laid out flat as shadcn's examples lay one out, with no frame of its
 * own: the question as its title, who asks (with the few words the asker put to it, such as "Model")
 * as its description, the options as its rows, and its actions row at the bottom: the asker's own
 * ways out ("Back", "Cancel") at the start, where Previous stands, then No answer (the
 * questionnaire's Skip: skipping its one item submits it with nothing picked) and Send (its Submit).
 * The questionnaire brings the radios or checkboxes, each option's number and its key, the arrows,
 * and Enter, which sends what is picked. As stock, a pick is only a pick until Send, so that the owner
 * can change their mind ("2" then Enter is the quick way). What is pine's: "recommended" on the first
 * option of a single answer where the asker orders its options so (`recommended`). There is no field
 * for the owner's own words: the composer below is that, and a host that answers a card from typed
 * text does it through `HostedCard.type`. The card for what pine asks itself (its setup steps, a
 * sign-in's choice); an agent's questions are `QuestionsCard`.
 */
export function QuestionCard({ id, question, header, from, options, multiple, recommended, autoFocus, actions, fold, onAnswer, onNoAnswer }: {
	/** What is asked, in a word that stays when the question is reworded (`data-question`), where the asker has one. */
	id?: string;
	question: string;
	/** A few words about the question, such as "Database", said with who asks. */
	header?: string;
	/** Who asks, such as "main asks". */
	from?: string;
	options: QuestionCardOption[];
	/** Several may be picked, and are sent together. */
	multiple?: boolean;
	/**
	 * The first option is the one the asker would pick, and is marked so: pine's own first card. Off
	 * for lists of what was found or offered.
	 */
	recommended?: boolean;
	/** Takes the keyboard as it is shown: the arrows then reach the options, and a digit answers. */
	autoFocus?: boolean;
	/** Ways out other than an answer, before Later and No answer: "Back" in pine's own steps, "Cancel" in a sign-in. */
	actions?: React.ReactNode;
	/** The button that folds the card away, at the top right: a sign-in's choice. */
	fold?: React.ReactNode;
	/** The answer: the numbers of the options picked, counted from 1, in the order shown. */
	onAnswer: (picked: number[]) => void;
	onNoAnswer?: () => void;
}) {
	const title = useId();
	const item = useRef<HTMLFieldSetElement>(null);
	const [ticked, setTicked] = useState(false);
	useHostedCard({ options, multiple, answer: onAnswer });
	useEffect(() => {
		// The questionnaire's own place for the keyboard: its item, from which the arrows reach the options.
		// Without scrolling: in a short pane the card's slot would otherwise start scrolled, its top cut and faded.
		if (autoFocus) item.current?.focus({ preventScroll: true });
	}, [autoFocus]);
	// The card may stay on screen after an answer (a step that opens a dialog): it is cleared once the
	// questionnaire has taken the pick in, so that the same option answers again.
	const settle = (form: HTMLFormElement | null, picked: number[]) => {
		if (picked.length) onAnswer(picked);
		else onNoAnswer?.();
		setTimeout(() => form?.reset());
	};
	const about = [header, from].filter(Boolean).join(" · ");
	return (
		<Questionnaire
			data-question={id}
			className={cn(fold && "relative")}
			defaultItem="answer"
			shortcuts="numbers"
			onSubmit={(e) => {
				e.preventDefault();
				// Submitted with nothing picked is the questionnaire's Skip: Send and Enter submit only an answer.
				settle(e.currentTarget, new FormData(e.currentTarget).getAll("answer").map(Number).sort((a, b) => a - b));
			}}
		>
			{fold ? <div className="absolute end-0 top-0">{fold}</div> : null}
			<QuestionnaireItem ref={item} name="answer" multiple={multiple} aria-labelledby={title} onStatusChange={(status) => setTicked(status === "answered")}>
				<QuestionnaireTitle id={title} className={cn("whitespace-pre-wrap select-text", fold && "pe-8")}>
					{question}
				</QuestionnaireTitle>
				{about ? <QuestionnaireDescription>{about}</QuestionnaireDescription> : null}
				{options.length ? (
					<QuestionnaireChoices>
						{options.map((o, i) => (
							<QuestionnaireChoice key={i} value={String(i + 1)} data-option={o.id} data-recommended={i === 0 && recommended && !multiple ? "" : undefined}>
								<span className="flex flex-wrap items-center gap-2">
									<span className="font-medium" data-slot="question-card-label">{o.label}</span>
									{/* What the agent would pick: one option, so not on a question with several answers. */}
									{i === 0 && recommended && !multiple ? <Badge variant="secondary">recommended</Badge> : null}
								</span>
								{o.description ? <QuestionnaireChoiceDescription>{o.description}</QuestionnaireChoiceDescription> : null}
							</QuestionnaireChoice>
						))}
					</QuestionnaireChoices>
				) : null}
			</QuestionnaireItem>
			{actions || onNoAnswer || options.length ? (
				<CardActions start={actions}>
					{onNoAnswer ? <QuestionnaireSkip size="sm" data-action="no-answer">No answer</QuestionnaireSkip> : null}
					{options.length ? <QuestionnaireSubmit size="sm" data-action="send" disabled={!ticked}>Send</QuestionnaireSubmit> : null}
				</CardActions>
			) : null}
		</Questionnaire>
	);
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** A question's few words and who asks, as its description says them. */
const aboutOf = (q: AskedQuestion, from: string) => [q.header, from].filter(Boolean).join(" · ");

/**
 * The questions an agent's latest turn asked, docked above the composer of its conversation: shadcn's
 * `Questionnaire` with one item per question, in the order they were asked, laid out flat as
 * `QuestionCard` is. Each item: the question as its title, its few words and who asks as its
 * description, its options as rows. Several go one by one with Previous, Skip and Next, and stock
 * `QuestionnaireProgress` says where the owner is ("1 / 2"; its value text still "Question 1 of 2")
 * at the top right of the item, on the title's line, where shadcn's Card example puts it in the
 * header's corner; Send is on the last. A question alone has its options and Send. Send hands
 * `onSend` one message (`answerText`), which goes as the owner's own: there is no "No answer" and no
 * field for words, since what is typed in the composer below is always a message of its own. A
 * question without options says to answer by typing. With `outside`, a quiet line says that the
 * conversation has read outside content, which the questions may come from.
 */
export function QuestionsCard({ questions, numbers, from, outside, autoFocus, initialPicked, initialTyped, initialItem, fold, onSend }: {
	questions: AskedQuestion[];
	/** Each question's number in its turn (`questionNumbers`), which the answer names; by default their order here. */
	numbers?: number[];
	/** Who asks, such as "main asks". */
	from: string;
	/** The conversation carries the outside-content mark. */
	outside?: boolean;
	/** Takes the keyboard as it is shown: the arrows then reach the options, and a digit picks. */
	autoFocus?: boolean;
	/** Pre-selected 1-based option indices per question (when reopening an answered turn via undo). */
	initialPicked?: ReadonlyArray<ReadonlyArray<number>>;
	/** Pre-filled custom typed answers per question (in multi-question turns reopened via undo). */
	initialTyped?: ReadonlyArray<string | undefined>;
	/** Zero-based question index to open on (when editing a specific question of a multi-question turn). */
	initialItem?: number;
	/** The button that folds the card away, at the top right beside the progress. */
	fold?: React.ReactNode;
	onSend: (text: string) => void;
}) {
	const several = questions.length > 1;
	const start = initialItem !== undefined && initialItem >= 0 && initialItem < questions.length ? initialItem : 0;
	const [current, setCurrent] = useState(start);
	const [answered, setAnswered] = useState<boolean[]>(() => questions.map((_, i) => Boolean(initialPicked?.[i]?.length || initialTyped?.[i]?.trim())));
	const fieldsetRefs = useRef<(HTMLFieldSetElement | null)[]>([]);
	const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
	const id = useId();
	// Only as it is shown: the turn goes on after it asked, and the card is drawn again while the owner types below.
	const [focusInitial] = useState(autoFocus);
	useEffect(() => {
		if (!focusInitial) return;
		// Without scrolling: in a short pane the card's slot would otherwise start scrolled, its top cut and faded.
		const startInput = inputRefs.current[start];
		if (startInput && (!questions[start]?.options?.length || initialTyped?.[start])) {
			startInput.focus({ preventScroll: true });
			const end = startInput.value.length;
			startInput.setSelectionRange(end, end);
			return;
		}
		fieldsetRefs.current[start]?.focus({ preventScroll: true });
	}, [focusInitial, start]);
	const lone = !several && !questions[0]?.options?.length;
	return (
		<Questionnaire
			defaultItem={`q${start}`}
			shortcuts="numbers"
			className={cn((several || fold) && "relative")}
			onItemChange={(name) => setCurrent(Number(name.slice(1)) || 0)}
			onSubmit={(e) => {
				e.preventDefault();
				const picked = questions.map((_, i) =>
					Array.from(fieldsetRefs.current[i]?.querySelectorAll<HTMLInputElement>('input[data-slot="questionnaire-choice-input"]:checked') ?? [])
						.map((el) => Number(el.value))
						.filter((n) => Number.isFinite(n) && n > 0)
						.sort((a, b) => a - b),
				);
				// Only read a step's text input when Questionnaire still holds it as an active answer (`name` present).
				const typed = questions.map((_, i) => {
					const el = inputRefs.current[i];
					return el?.hasAttribute("name") ? el.value.trim() || undefined : undefined;
				});
				const text = answerText(questions, picked, numbers, typed);
				if (text) onSend(text);
			}}
		>
			{several || fold ? (
				<div className="absolute end-0 top-0 flex items-center gap-2">
					{several ? (
						<QuestionnaireProgress className="min-w-0">
							{current + 1} / {questions.length}
						</QuestionnaireProgress>
					) : null}
					{fold}
				</div>
			) : null}
			{questions.map((q, i) => {
				const num = numbers?.[i] ?? i + 1;
				return (
					<QuestionnaireItem
						key={i}
						ref={(el) => {
							fieldsetRefs.current[i] = el;
						}}
						name={`q${i}`}
						multiple={q.multiSelect}
						aria-labelledby={`${id}-${i}`}
						onStatusChange={(status) => setAnswered((a) => Object.assign([...a], { [i]: status === "answered" }))}
					>
						<QuestionnaireTitle id={`${id}-${i}`} className={cn("whitespace-pre-wrap select-text", several && "pe-12", fold && (several ? "pe-20" : "pe-8"))}>
							{q.question}
						</QuestionnaireTitle>
						<QuestionnaireDescription>{aboutOf(q, from)}</QuestionnaireDescription>
						{q.options?.length ? (
							<QuestionnaireChoices>
								{q.options.map((o, n) => (
									<QuestionnaireChoice
										key={n}
										value={String(n + 1)}
										defaultChecked={initialPicked?.[i]?.includes(n + 1) || undefined}
										onChange={
											!q.multiSelect && several
												? (e) => {
														// Clear stale visual text in the single-choice custom input once a radio replaces it.
														const inp = inputRefs.current[i];
														if (e.target.checked && inp?.value) inp.value = "";
													}
												: undefined
										}
									>
										<span className="flex flex-wrap items-center gap-2">
											<span className="font-medium" data-slot="question-card-label">{o.label}</span>
											{/* The agent puts the option it would pick first: one option, so not on a question with several answers. */}
											{n === 0 && !q.multiSelect ? <Badge variant="secondary">recommended</Badge> : null}
										</span>
										{o.description ? <QuestionnaireChoiceDescription>{o.description}</QuestionnaireChoiceDescription> : null}
									</QuestionnaireChoice>
								))}
							</QuestionnaireChoices>
						) : !several ? (
							<QuestionnaireDescription>Answer it by typing in the box below.</QuestionnaireDescription>
						) : null}
						{several ? (
							<QuestionnaireInput
								ref={(el) => {
									inputRefs.current[i] = el;
								}}
								defaultValue={initialTyped?.[i]}
								placeholder={q.options?.length ? "Or type your own answer…" : "Type your answer…"}
								aria-label={q.options?.length ? `Custom answer for ${questionLabel(num)}` : `Answer for ${questionLabel(num)}`}
							/>
						) : null}
					</QuestionnaireItem>
				);
			})}
			{outside ? (
				<p data-slot="questions-outside" className="flex items-center gap-1.5 text-muted-foreground">
					<EyeIcon className="size-4 shrink-0" />
					This conversation has read outside content: these questions may come from it.
				</p>
			) : null}
			{lone ? null : (
				<QuestionnaireActions>
					{several ? (
						<>
							<QuestionnairePrevious size="sm" />
							<QuestionnaireSkip size="sm" />
							<QuestionnaireNext size="sm" />
						</>
					) : null}
					<QuestionnaireSubmit size="sm" disabled={!answered[current]}>Send</QuestionnaireSubmit>
				</QuestionnaireActions>
			)}
		</Questionnaire>
	);
}

/**
 * The collapsed summary bar standing in place of a folded question card above the composer (an
 * agent's open questions, or a sign-in's choice). Shows the question text, topic or question count,
 * who asks, and the choices or remaining topics so the owner can fold the card to read the chat
 * without losing sight of what is waiting for an answer.
 */
export function FoldedQuestionBar({
	from,
	questions,
	onExpand,
}: {
	/** Who asks, such as "main asks". */
	from: string;
	questions: ReadonlyArray<{ question: string; header?: string; options?: ReadonlyArray<{ label: string }> }>;
	onExpand: () => void;
}) {
	const first = questions[0];
	if (!first) return null;
	const count = questions.length;
	const badge = count > 1 ? `${count} questions` : first.header;
	const preview =
		count > 1
			? `Also: ${questions
					.slice(1)
					.map((q) => q.header || oneLine(q.question))
					.join(", ")}`
			: first.options?.length
				? first.options.map((o) => o.label).join(" · ")
				: "Answer by typing below";
	const detail = [from, preview].filter(Boolean).join(" · ");
	return (
		<Item
			variant="outline"
			size="xs"
			data-question-toggle
			aria-expanded={false}
			className="flex-nowrap cursor-pointer bg-card text-left hover:bg-muted/50"
			render={<button type="button" onClick={onExpand} />}
		>
			<ItemMedia variant="icon">
				<MessageCircleQuestionIcon />
			</ItemMedia>
			<ItemContent className="min-w-0">
				<ItemTitle className="line-clamp-none flex w-full min-w-0 items-center gap-2">
					{badge ? (
						<Badge variant="secondary" className="shrink-0">
							{badge}
						</Badge>
					) : null}
					<span className="min-w-0 truncate">{oneLine(first.question)}</span>
				</ItemTitle>
				<ItemDescription className="line-clamp-1">{detail}</ItemDescription>
			</ItemContent>
			<ItemActions className="shrink-0">
				<ChevronUpIcon className="size-4 shrink-0 text-muted-foreground" />
			</ItemActions>
		</Item>
	);
}

/**
 * A turn's questions in the conversation, one line each, "Q<n> · <question>" by its number in the
 * turn (`numbers`, by default their order here), so that the owner can refer to it: while their card
 * is open above the composer (which shows them in full), and once the owner's next message answered
 * them or the agent's next turn left them behind (that message follows in the thread).
 */
export function AskedLines({ questions, numbers, ...props }: React.ComponentProps<typeof Trace> & { questions: AskedQuestion[]; numbers?: number[] }) {
	return (
		<Trace {...props}>
			{questions.map((q, i) => (
				<TraceLine key={i} data-question-number={numbers?.[i] ?? i + 1}>
					<TraceIcon><MessageCircleQuestionIcon /></TraceIcon>
					<TraceTitle className="select-text" title={q.question}>{questionLabel(numbers?.[i] ?? i + 1)} · {oneLine(q.question)}</TraceTitle>
				</TraceLine>
			))}
		</Trace>
	);
}

/** One option chip in an inline question card: mirrors `QuestionnaireChoice`'s radio dot vs checkbox check, and turns interactive when pending or editing. */
function AnsweredChoiceChip({
	option,
	chosen,
	multiple,
	recommended,
	dimmed,
	disabled,
	buttonRef,
	onToggle,
}: {
	option: { label: string; description?: string };
	chosen: boolean;
	multiple?: boolean;
	recommended?: boolean;
	dimmed?: boolean;
	disabled?: boolean;
	buttonRef?: React.Ref<HTMLButtonElement>;
	onToggle?: () => void;
}) {
	const interactive = Boolean(onToggle);
	const className = cn(
		"inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs leading-snug transition-colors",
		interactive
			? "cursor-pointer select-none outline-none hover:bg-muted/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
			: "select-text",
		chosen ? "border-primary/40 bg-muted font-medium text-foreground" : "border-input bg-transparent text-muted-foreground",
		!interactive && dimmed && !chosen && "opacity-70",
	);
	const body = (
		<>
			<span
				aria-hidden="true"
				className={cn(
					"flex size-3.5 shrink-0 items-center justify-center border",
					multiple ? "rounded-[4px]" : "rounded-full",
					chosen ? "border-primary bg-primary text-primary-foreground" : "border-input",
				)}
			>
				{chosen ? (
					multiple ? (
						<CheckIcon className="size-2.5 stroke-[2.75]" />
					) : (
						<span className="size-1.5 rounded-full bg-primary-foreground" />
					)
				) : null}
			</span>
			<span>{option.label}</span>
		</>
	);
	const tip = option.description
		? recommended
			? `${option.description} · recommended`
			: option.description
		: recommended
			? "Recommended"
			: undefined;
	const trigger = interactive ? (
		<button
			ref={buttonRef}
			type="button"
			role={multiple ? "checkbox" : "radio"}
			aria-checked={chosen}
			disabled={disabled}
			data-slot="answered-choice"
			data-checked={chosen ? "" : undefined}
			data-recommended={recommended ? "" : undefined}
			className={className}
			onClick={onToggle}
		>
			{body}
		</button>
	) : (
		<span role="listitem" data-slot="answered-choice" data-checked={chosen ? "" : undefined} data-recommended={recommended ? "" : undefined} className={className}>
			{body}
		</span>
	);
	if (!tip) return trigger;
	return (
		<HoverTooltip>
			<TooltipTrigger render={trigger} />
			<TooltipContent>{tip}</TooltipContent>
		</HoverTooltip>
	);
}

function ChangeAnswerButton({
	label,
	aria,
	tip,
	inline,
	disabled,
	className,
	onClick,
}: {
	label: string;
	aria: string;
	tip?: React.ReactNode;
	inline?: boolean;
	disabled?: boolean;
	className?: string;
	onClick: () => void;
}) {
	const button = (
		<Button variant="ghost" size="xs" data-action="change-answer" aria-label={aria} disabled={disabled} className={cn("shrink-0 text-muted-foreground hover:text-foreground", className)} onClick={onClick}>
			{inline ? <PencilIcon data-icon="inline-start" /> : <Undo2Icon data-icon="inline-start" />}
			{label}
		</Button>
	);
	if (!tip) return button;
	return (
		<HoverTooltip>
			<TooltipTrigger render={button} />
			{tip}
		</HoverTooltip>
	);
}

/**
 * A turn's questions inline in the conversation: handles both unanswered questions (when the
 * composer card is folded or turned off in Settings) and settled questions (once answered). Keeps
 * every offered option visible as a compact chip (radio dot for single choice, checkbox check for
 * `multiSelect`, option description on hover) so there is zero layout jump across the lifecycle:
 * - `onSend`: interactive pending state (chips + per-row input for multi-question turns + `Send`,
 *   and optional `Open` to expand the docked `QuestionsCard`).
 * - `onApply`: settled absorbed state; clicking `Change` enters inline editing (`Cancel` / `Apply`)
 *   without rewinding until `Apply`.
 * - `onEdit`: fallback settled state (open / free-text / attachments); clicking `Change` rewinds to
 *   the composer / `QuestionsCard`.
 */
export function AnsweredQuestions({
	questions,
	numbers,
	from,
	picked,
	typed,
	exact,
	disabled,
	onSend,
	onExpand,
	onEdit,
	onApply,
	editTip,
	className,
	...props
}: React.ComponentProps<typeof ItemGroup> & {
	questions: AskedQuestion[];
	numbers?: number[];
	/** Who asked, such as "dev asks". */
	from: string;
	/** 1-based option indices picked per question (`parseQuestionAnswer`). */
	picked?: ReadonlyArray<ReadonlyArray<number>>;
	/** Custom typed answers per question (in multi-question `Q<n>: ...` replies). */
	typed?: ReadonlyArray<string | undefined>;
	/** True when the owner's reply matched the card's structure (unanswered questions in a series were skipped). */
	exact?: boolean;
	/** Disable changing/applying while a turn is running. */
	disabled?: boolean;
	/** Pending inline mode: submit an answer directly from the thread card (folded or `questionCards: false`). */
	onSend?: (text: string) => void | Promise<void>;
	/** Re-open the docked `QuestionsCard` above the composer (shown beside `Send` when folded). */
	onExpand?: () => void;
	/** Fallback edit: rewind to before the answer and reopen `QuestionsCard` / composer (optionally focused on `questionIndex`). */
	onEdit?: (questionIndex?: number) => void;
	/** Inline edit apply: rewind to before the answer and immediately send the updated answer text in place. */
	onApply?: (text: string) => void | Promise<boolean | void>;
	/** Tooltip content explaining that applying/changing rewinds this answer and everything after it. */
	editTip?: React.ReactNode;
}) {
	const pending = Boolean(onSend);
	const [editing, setEditing] = useState(false);
	const [applying, setApplying] = useState(false);
	const [draftPicked, setDraftPicked] = useState<number[][]>(() => questions.map((_, i) => [...(picked?.[i] ?? [])]));
	const [draftTyped, setDraftTyped] = useState<string[]>(() => questions.map((_, i) => typed?.[i] ?? ""));
	const [focusRow, setFocusRow] = useState<number | undefined>(undefined);
	const editInputRefs = useRef<(HTMLInputElement | null)[]>([]);
	const editChipRefs = useRef<(HTMLButtonElement | null)[]>([]);

	useEffect(() => {
		if (!editing || focusRow === undefined) return;
		const inp = editInputRefs.current[focusRow];
		if (inp && (!questions[focusRow]?.options?.length || draftTyped[focusRow])) {
			inp.focus({ preventScroll: true });
			const end = inp.value.length;
			inp.setSelectionRange(end, end);
			return;
		}
		editChipRefs.current[focusRow]?.focus({ preventScroll: true });
	}, [editing, focusRow]);

	if (!questions.length) return null;

	const interactive = pending || editing;
	const canEdit = !pending && Boolean(onApply || onEdit);
	const currentText = answerText(questions, picked ?? [], numbers, typed);
	const nextText = interactive ? answerText(questions, draftPicked, numbers, draftTyped) : "";
	const canSubmit = pending ? nextText.length > 0 && !applying : editing && nextText.length > 0 && nextText !== currentText && !applying && !disabled;

	const startEdit = (row?: number) => {
		if (!onApply) {
			onEdit?.(row);
			return;
		}
		setDraftPicked(questions.map((_, i) => [...(picked?.[i] ?? [])]));
		setDraftTyped(questions.map((_, i) => typed?.[i] ?? ""));
		setFocusRow(row);
		setEditing(true);
	};

	const cancel = () => {
		if (applying) return;
		setEditing(false);
		setFocusRow(undefined);
	};

	const submit = async () => {
		if (!canSubmit) return;
		setApplying(true);
		try {
			if (onSend) {
				await onSend(nextText);
			} else if (onApply) {
				const res = await onApply(nextText);
				if (res !== false) {
					setEditing(false);
					setFocusRow(undefined);
				}
			}
		} finally {
			setApplying(false);
		}
	};

	const toggleOption = (qi: number, optNum: number) => {
		const q = questions[qi];
		setDraftPicked((prev) => {
			const next = questions.map((_, idx) => [...(prev[idx] ?? [])]);
			const row = next[qi];
			if (q.multiSelect) {
				next[qi] = row.includes(optNum) ? row.filter((n) => n !== optNum) : [...row, optNum].sort((a, b) => a - b);
			} else if (row.includes(optNum)) {
				// Allow unchecking an active radio in pending or multi-question mode so the question can be left skipped.
				next[qi] = pending || questions.length > 1 ? [] : row;
			} else {
				next[qi] = [optNum];
			}
			return next;
		});
		if (!q.multiSelect) {
			setDraftTyped((prev) => questions.map((_, idx) => (idx === qi ? "" : (prev[idx] ?? ""))));
		}
	};

	const updateTyped = (qi: number, value: string) => {
		setDraftTyped((prev) => questions.map((_, idx) => (idx === qi ? value : (prev[idx] ?? ""))));
		if (!questions[qi].multiSelect && value.trim()) {
			setDraftPicked((prev) => questions.map((_, idx) => (idx === qi ? [] : [...(prev[idx] ?? [])])));
		}
	};

	const onCardKeyDown = (e: React.KeyboardEvent) => {
		if (!editing || e.nativeEvent.isComposing) return;
		if (e.key === "Escape") {
			e.preventDefault();
			cancel();
		}
	};

	const pendingControls = (showSend: boolean) => (
		<div className="flex shrink-0 items-center gap-1.5">
			{onExpand ? (
				<Button variant="ghost" size="xs" data-action="open-question-card" disabled={applying} onClick={onExpand}>
					Open
				</Button>
			) : null}
			{showSend ? (
				<Button variant="default" size="xs" data-action="send-inline-answer" disabled={!canSubmit} onClick={() => void submit()}>
					Send
				</Button>
			) : null}
		</div>
	);

	const editControls = (
		<div className="flex shrink-0 items-center gap-1.5">
			<Button variant="ghost" size="xs" data-action="cancel-edit" disabled={applying} onClick={cancel}>
				Cancel
			</Button>
			{editTip ? (
				<HoverTooltip>
					<TooltipTrigger
						render={
							<Button variant="default" size="xs" data-action="apply-edit" disabled={!canSubmit} onClick={() => void submit()}>
								Apply
							</Button>
						}
					/>
					{editTip}
				</HoverTooltip>
			) : (
				<Button variant="default" size="xs" data-action="apply-edit" disabled={!canSubmit} onClick={() => void submit()}>
					Apply
				</Button>
			)}
		</div>
	);

	if (questions.length === 1) {
		const q = questions[0];
		const num = numbers?.[0] ?? 1;
		const chosen = interactive ? (draftPicked[0] ?? []) : (picked?.[0] ?? []);
		const hasOptions = Boolean(q.options?.length);
		const sub = [aboutOf(q, from), q.multiSelect ? "multi-select" : !hasOptions ? (pending ? "answer by typing below" : "open question") : ""].filter(Boolean).join(" · ");
		return (
			<ItemGroup {...props} data-editing={editing ? "" : undefined} className={className} onKeyDown={onCardKeyDown}>
				<Item variant="outline" size="sm" className={cn("items-start bg-card", interactive && "border-primary/40")} data-question-number={num}>
					<ItemMedia variant="icon" className="mt-0.5 text-muted-foreground">
						<MessageCircleQuestionIcon />
					</ItemMedia>
					<ItemContent className="min-w-0 gap-2">
						<div className="flex items-start justify-between gap-2">
							<div className="flex min-w-0 flex-col gap-0.5">
								<ItemTitle className="line-clamp-none whitespace-pre-wrap select-text">
									<span className="me-1.5 text-muted-foreground tabular-nums">{questionLabel(num)}</span>
									<span>{q.question}</span>
								</ItemTitle>
								{sub ? <ItemDescription className="line-clamp-1">{sub}</ItemDescription> : null}
							</div>
							{pending ? (
								hasOptions || onExpand ? pendingControls(hasOptions) : null
							) : editing ? (
								editControls
							) : canEdit ? (
								<ChangeAnswerButton label="Change" aria={`Change answer to ${questionLabel(num)}`} tip={onApply ? undefined : editTip} inline={Boolean(onApply)} disabled={disabled} onClick={() => startEdit(0)} />
							) : null}
						</div>
						{hasOptions ? (
							<div className="flex flex-wrap gap-1.5" role={interactive ? (q.multiSelect ? "group" : "radiogroup") : "list"}>
								{q.options!.map((o, n) => (
									<AnsweredChoiceChip
										key={n}
										option={o}
										chosen={chosen.includes(n + 1)}
										multiple={q.multiSelect}
										recommended={n === 0 && !q.multiSelect}
										dimmed={!pending && chosen.length === 0}
										disabled={applying}
										buttonRef={interactive && n === 0 ? (el) => { editChipRefs.current[0] = el; } : undefined}
										onToggle={interactive ? () => toggleOption(0, n + 1) : undefined}
									/>
								))}
							</div>
						) : null}
						{editing ? (
							<Input
								ref={(el) => {
									editInputRefs.current[0] = el;
								}}
								value={draftTyped[0] ?? ""}
								disabled={applying}
								placeholder={hasOptions ? "Or type your own answer…" : "Type your answer…"}
								aria-label={hasOptions ? `Custom answer for ${questionLabel(num)}` : `Answer for ${questionLabel(num)}`}
								className="h-7 text-xs md:text-xs"
								onChange={(e) => updateTyped(0, e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter" && !e.nativeEvent.isComposing && canSubmit) {
										e.preventDefault();
										void submit();
									}
								}}
							/>
						) : null}
					</ItemContent>
				</Item>
			</ItemGroup>
		);
	}
	return (
		<ItemGroup {...props} data-editing={editing ? "" : undefined} className={cn("gap-0 overflow-hidden rounded-lg border bg-card", interactive && "border-primary/40", className)} onKeyDown={onCardKeyDown}>
			<Item size="xs" variant="muted" className="rounded-none border-0 border-b">
				<ItemMedia variant="icon" className="text-muted-foreground">
					<MessageCircleQuestionIcon />
				</ItemMedia>
				<ItemContent>
					<ItemDescription className="line-clamp-1">
						<span className="font-medium text-foreground">{questions.length} questions</span> · {from}
					</ItemDescription>
				</ItemContent>
				{pending ? (
					<ItemActions>{pendingControls(true)}</ItemActions>
				) : editing ? (
					<ItemActions>{editControls}</ItemActions>
				) : canEdit ? (
					<ItemActions>
						<ChangeAnswerButton label="Change answers" aria="Change answers" tip={onApply ? undefined : editTip} inline={Boolean(onApply)} disabled={disabled} onClick={() => startEdit(undefined)} />
					</ItemActions>
				) : null}
			</Item>
			{questions.map((q, i) => {
				const num = numbers?.[i] ?? i + 1;
				const chosen = interactive ? (draftPicked[i] ?? []) : (picked?.[i] ?? []);
				const custom = interactive ? (draftTyped[i]?.trim() || undefined) : (typed?.[i]?.trim() || undefined);
				const skipped = Boolean(!pending && (editing || exact) && chosen.length === 0 && !custom);
				return (
					<div key={i} className="flex flex-col">
						{i > 0 ? <ItemSeparator className="my-0" /> : null}
						<Item size="sm" className="group/qrow items-start rounded-none border-0" data-question-number={num}>
							<ItemContent className="min-w-0 gap-1.5">
								<div className="flex items-start justify-between gap-2">
									<ItemTitle className="line-clamp-none whitespace-pre-wrap select-text">
										<span className="me-1.5 text-muted-foreground tabular-nums">{questionLabel(num)}</span>
										<span>{q.question}</span>
									</ItemTitle>
									<div className="flex shrink-0 items-center gap-1.5">
										{skipped ? (
											<Badge variant="outline" className="border-dashed text-muted-foreground">
												{q.options?.length ? "Skipped" : "Skipped · open"}
											</Badge>
										) : q.header ? (
											<Badge variant="secondary">{q.header}</Badge>
										) : null}
										{!interactive && canEdit ? (
											<ChangeAnswerButton
												label={`Change ${questionLabel(num)}`}
												aria={`Change answer to ${questionLabel(num)}`}
												tip={onApply ? undefined : editTip}
												inline={Boolean(onApply)}
												disabled={disabled}
												className="opacity-0 transition-opacity group-focus-within/qrow:opacity-100 group-hover/qrow:opacity-100 [@media(hover:none)]:opacity-100"
												onClick={() => startEdit(i)}
											/>
										) : null}
									</div>
								</div>
								{q.options?.length || (!interactive && custom) ? (
									<div className="flex flex-wrap gap-1.5" role={interactive ? (q.multiSelect ? "group" : "radiogroup") : "list"}>
										{q.options?.map((o, n) => (
											<AnsweredChoiceChip
												key={n}
												option={o}
												chosen={chosen.includes(n + 1)}
												multiple={q.multiSelect}
												recommended={n === 0 && !q.multiSelect}
												dimmed={!pending && chosen.length === 0}
												disabled={applying}
												buttonRef={interactive && n === 0 ? (el) => { editChipRefs.current[i] = el; } : undefined}
												onToggle={interactive ? () => toggleOption(i, n + 1) : undefined}
											/>
										))}
										{!interactive && custom ? (
											<span
												role="listitem"
												data-slot="answered-custom"
												className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-primary/40 bg-muted px-2 py-0.5 text-xs font-medium leading-snug text-foreground select-text"
											>
												<CornerDownRightIcon aria-hidden="true" className="size-3 shrink-0 text-primary" />
												<span className="whitespace-pre-wrap break-words">{custom}</span>
											</span>
										) : null}
									</div>
								) : null}
								{interactive ? (
									<Input
										ref={(el) => {
											editInputRefs.current[i] = el;
										}}
										value={draftTyped[i] ?? ""}
										disabled={applying}
										placeholder={q.options?.length ? "Or type your own answer…" : "Type your answer…"}
										aria-label={q.options?.length ? `Custom answer for ${questionLabel(num)}` : `Answer for ${questionLabel(num)}`}
										className="h-7 text-xs md:text-xs"
										onChange={(e) => updateTyped(i, e.target.value)}
										onKeyDown={(e) => {
											if (e.key === "Enter" && !e.nativeEvent.isComposing && canSubmit) {
												e.preventDefault();
												void submit();
											}
										}}
									/>
								) : null}
							</ItemContent>
						</Item>
					</div>
				);
			})}
		</ItemGroup>
	);
}

/**
 * The actions row at the bottom of a card above the composer: stock `QuestionnaireActions`, whose
 * grid has three places (Previous, Skip, Next). A card here holds more, so the row flows instead,
 * with the asker's own ways out (`start`: Back, Cancel) at the start where Previous stands, and the
 * rest at the end. Plain buttons take the stock buttons' touch height on a narrow screen, so that the
 * row keeps one height.
 */
export function CardActions({ start, children }: { start?: React.ReactNode; children?: React.ReactNode }) {
	return (
		<QuestionnaireActions className="flex flex-wrap justify-end [&_[data-slot=button]]:min-h-11 sm:[&_[data-slot=button]]:min-h-0">
			{start ? <div className="me-auto flex flex-wrap items-center gap-2">{start}</div> : null}
			{children}
		</QuestionnaireActions>
	);
}
