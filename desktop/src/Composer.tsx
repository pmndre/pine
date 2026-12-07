// Where the owner writes: the message, the files that go with it, and under it what the
// conversation runs on (folder, model, reasoning, mode), each a click away.
import { Combobox as ComboboxPrimitive } from "@base-ui/react";
import { ArchiveIcon, ArrowUpIcon, ChevronDownIcon, ClockIcon, CpuIcon, CrosshairIcon, EyeIcon, FolderIcon, MapPinIcon, MicIcon, PlusIcon, ShieldCheckIcon, ShieldIcon, SparkleIcon, SquareIcon, XIcon } from "lucide-react";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Attachment as Chip, AttachmentAction, AttachmentActions, AttachmentGroup, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@/components/ui/attachment";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Combobox, ComboboxContent, ComboboxGroup, ComboboxItem, ComboboxList, useComboboxAnchor } from "@/components/ui/combobox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { fileIconOf } from "@/components/file-icon";
import { HoverTooltip } from "@/components/hover-tooltip";
import { contextMenu } from "@/components/page-menu";
import { QuoteChip, QuoteReply } from "@/components/quote-chip";
import { StashChip } from "@/components/stash-chip";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ComposerCardSlot } from "@/components/question-card";
import { useMediaQuery } from "usehooks-ts";
import { api } from "./api.ts";
import { bridge } from "./bridge.ts";
import { SHOW_IN } from "./FileActions.tsx";
import { COMMANDS, runSlash } from "./commands.ts";
import { type Attachment, attachmentMention, REASONING_ABOUT, store, type Tab, useModel, useSignal } from "./model.ts";
import { baseName, enterInsertsNewline, MODES, shortcut, size, submitsOnEnter, tilde } from "./text.ts";
import { activeSkillsFor, isSkillInvocation, isSkillSubmenu, searchSkillsForSlash, skillCommandEntry, suggestSkills } from "../../src/skill-suggest.ts";

const MAX_FILE = 20 * 1024 * 1024;
const MAX_FILES = 10;
/**
 * The systems on which the app listens (src/tui/voice.ts in its main process): not a phone. Where a
 * piece is missing there (whisper.cpp on Linux, a recogniser for the language on Windows), the
 * press says in a sentence what to install, and nothing is started.
 */
const DICTATES = ["darwin", "win32", "linux"];
/** For a composer with no card host (a story). */
const noSubscribe = () => () => {};
const noLooks = () => "";

const toBase64 = (buf: ArrayBuffer) => {
	const bytes = new Uint8Array(buf);
	let out = "";
	for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(out);
};

/** Files for the next message. A folder is not attached: it is opened for the conversation. */
export async function attach(tab: Tab, files: File[]): Promise<void> {
	for (const file of files) {
		if (tab.attachments.length >= MAX_FILES) return store.flash("At most 10 files per message.", "bad");
		if (file.size > MAX_FILE) {
			store.flash(`${file.name} is larger than 20 MB.`, "bad");
			continue;
		}
		const name = file.name || `pasted-${Date.now()}.png`;
		if (tab.attachments.some((a) => a.name === name && a.size === file.size)) continue;
		const item: Attachment = { name, size: file.size, data: toBase64(await file.arrayBuffer()) };
		if (/^image\/(png|jpeg|gif|webp)$/.test(file.type)) item.preview = URL.createObjectURL(file);
		tab.attachments.push(item);
	}
	tab.touchDraft();
}

interface Suggestion {
	value: string;
	label: string;
	about?: string;
	/** Namespace step ending in `:` (`/skill:`, `/skill:<pack>:`): inserts without a trailing space and opens the next level. */
	submenu?: boolean;
}

/** A key event that went through Base UI: `preventBaseUIHandler` keeps the combobox's own handling out of it. */
type ListKeyEvent = React.KeyboardEvent<HTMLTextAreaElement> & { preventBaseUIHandler: () => void };

/** `host`: what the card above the composer says (`HostedCard`): whether it takes what is typed, and how. */
export function Composer({ tab, host }: { tab: Tab; host?: ComposerCardSlot }) {
	useModel(tab);
	useModel(tab.draftModel);
	useModel(store);
	const area = useRef<HTMLTextAreaElement>(null);
	const anchor = useComboboxAnchor();
	const picker = useRef<HTMLInputElement>(null);
	const replyArea = useRef<HTMLTextAreaElement>(null);
	const [over, setOver] = useState(false);
	const [items, setItems] = useState<Suggestion[]>([]);
	const highlighted = useRef<Suggestion | undefined>(undefined);
	const [kind, setKind] = useState<"slash" | "file" | undefined>();
	const recall = useRef(-1);
	// Dictating: what is heard is put after what was typed, and is text in the input and nothing
	// more. It is never sent by itself.
	const [voice, setVoice] = useState<"off" | "starting" | "listening">("off");
	const [voiceNote, setVoiceNote] = useState("");
	const typed = useRef("");
	const hearing = useRef(false);
	const text = tab.draft;
	const info = store.agent(tab.agent);

	const set = (value: string) => {
		tab.draft = value;
		tab.touchDraft();
	};

	const findTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useEffect(() => () => clearTimeout(findTimer.current), []);

	const close = () => {
		clearTimeout(findTimer.current);
		setItems((prev) => (prev.length ? [] : prev));
		setKind((prev) => (prev !== undefined ? undefined : prev));
	};

	// On a touch screen a focus nobody asked for raises the on-screen keyboard, which covers half the
	// page and pushes it under the status bar: there the owner taps into the input when they write.
	const touch = useMediaQuery("(pointer: coarse)");
	const newlineByDefault = enterInsertsNewline(touch, store.platform);
	useEffect(() => {
		if (!touch) area.current?.focus();
	}, [tab.id, touch]);

	const heard = (said: string) => `${typed.current}${typed.current && !/\s$/.test(typed.current) && said ? " " : ""}${said}`;
	/** `cancel`: nothing more is put into the input. Otherwise "that was all": the last words still arrive. */
	const endVoice = (cancel: boolean) => {
		if (cancel) {
			hearing.current = false;
			setVoice("off");
			setVoiceNote("");
		}
		void bridge.voiceStop(cancel);
	};
	const dictate = async () => {
		if (voice !== "off") return endVoice(false);
		if (!DICTATES.includes(store.platform)) return store.flash("Voice input needs macOS, Windows or Linux, which recognise speech on the computer itself.");
		typed.current = tab.draft;
		hearing.current = true;
		setVoice("starting");
		try {
			await bridge.voiceStart(store.voiceLanguage);
		} catch (e) {
			hearing.current = false;
			setVoice("off");
			store.flash(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""), "bad", 9000);
		}
	};
	useEffect(
		() =>
			bridge.onVoice((m: { type: string; text?: string; state?: string; error?: string }) => {
				if (!hearing.current) return;
				if (m.type === "ready") setVoice("listening");
				else if (m.type === "model") setVoiceNote(m.state === "downloading" ? "macOS is downloading the speech model for this language (only once)" : "");
				else if (m.type === "partial") set(heard(m.text ?? ""));
				else if (m.type === "done") {
					hearing.current = false;
					setVoice("off");
					setVoiceNote("");
					if (m.text) set(heard(m.text));
					if (m.error) store.flash(m.error, "bad", 8000);
					area.current?.focus();
				}
			}),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[tab],
	);
	// Leaving the conversation ends the listening.
	useEffect(() => () => void (hearing.current && bridge.voiceStop(true)), []);

	// A menu asked for something only this part can do.
	useSignal("voice", () => void dictate());
	useSignal("attach", () => picker.current?.click());
	useSignal("focus-input", () => area.current?.focus());
	useSignal("focus-reply", () => replyArea.current?.focus());

	const stash = () => {
		if (!tab.stash()) return;
		recall.current = -1;
		close();
		area.current?.focus();
	};
	const unstash = (id: number) => {
		tab.unstash(id);
		recall.current = -1;
		close();
		area.current?.focus();
	};

	const replying = tab.quotes.find((q) => q.id === tab.replying);
	const openReply = (id: number) => {
		if (tab.replying === id) return replyArea.current?.focus();
		tab.replying = id;
		tab.touchDraft();
	};
	const doneReply = () => {
		tab.replying = undefined;
		tab.touchDraft();
		area.current?.focus();
	};

	const slashItemsFor = (before: string, skills = activeSkillsFor(store.skills, tab.agent, tab.session)): Suggestion[] | undefined => {
		const skillItems = suggestSkills(skills, before);
		if (skillItems !== undefined) return skillItems;
		if (/^\/[a-z0-9._-]*$/i.test(before)) {
			const word = before.slice(1).toLowerCase();
			const cmds: Suggestion[] = COMMANDS.filter((c) => c.name.startsWith(word)).map((c) => ({ value: c.name, label: `/${c.name}${c.hint ? ` ${c.hint}` : ""}`, about: c.about }));
			if ("skill:".startsWith(word)) cmds.push(skillCommandEntry(skills.length));
			// Non-empty `/<query>` also searches skills below native commands so `/foo` finds `/skill:<pack>:foo`.
			if (word) cmds.push(...searchSkillsForSlash(skills, word));
			return cmds;
		}
		return undefined;
	};

	/** What is being typed right before the cursor: a command or `/skill:` path at the start of the input, or a file after an @. */
	const suggest = async (value: string, cursor: number) => {
		const before = value.slice(0, cursor);
		const slash = slashItemsFor(before);
		if (slash !== undefined) {
			setKind("slash");
			setItems(slash);
			if (!store.skillsLoaded && (/^\/skill:/i.test(before) || /^\/[a-z0-9._-]+$/i.test(before))) {
				const loaded = await store.refreshSkills();
				if (area.current && area.current.value.slice(0, area.current.selectionStart) !== before) return;
				const next = slashItemsFor(before, activeSkillsFor(loaded, tab.agent, tab.session));
				if (next !== undefined) setItems(next);
			}
			return;
		}
		const designArg = /^\/design\s+([^\s@]*)$/i.exec(before);
		if (designArg) {
			const q = designArg[1].toLowerCase();
			const buildDesignItems = (workspaces: Array<{ slug: string; name: string; frames: unknown[] }>): Suggestion[] => {
				const out: Suggestion[] = [];
				for (const w of workspaces) {
					if (q && !w.slug.toLowerCase().includes(q) && !w.name.toLowerCase().includes(q)) continue;
					const frames = w.frames.length === 1 ? "1 frame" : `${w.frames.length} frames`;
					out.push({
						value: `design ${w.slug}`,
						label: w.slug,
						about: w.slug === tab.design.workspace ? `${w.name} · open in Design` : `${w.name} · ${frames}`,
					});
				}
				if (!q || "off".includes(q)) out.push({ value: "design off", label: "off", about: "Close Design in the code panel" });
				return out.slice(0, 12);
			};
			const known = tab.design.workspace ? [{ slug: tab.design.workspace, name: tab.design.workspace, frames: tab.design.files }] : [];
			setKind("slash");
			setItems(buildDesignItems(known));
			clearTimeout(findTimer.current);
			findTimer.current = setTimeout(async () => {
				const res = await api.designWorkspaces(tab.agent).catch(() => ({ workspaces: [] }));
				if (area.current && area.current.value.slice(0, area.current.selectionStart) !== before) return;
				setKind("slash");
				setItems(buildDesignItems(res.workspaces));
			}, 60);
			return;
		}
		const mention = /(?:^|\s)@([^\s@]*)$/.exec(before);
		if (mention) {
			const query = mention[1].split("#")[0];
			const q = query.toLowerCase();
			const seen = new Set<string>();
			const attached: Suggestion[] = [];
			for (const a of tab.attachments) {
				if (seen.has(a.name) || (q && !a.name.toLowerCase().includes(q))) continue;
				const value = attachmentMention(a.name).slice(1);
				seen.add(a.name);
				seen.add(value);
				attached.push({ value, label: a.name, about: "attached" });
			}
			clearTimeout(findTimer.current);
			if (attached.length) {
				setKind("file");
				setItems(attached.slice(0, 12));
			}
			findTimer.current = setTimeout(async () => {
				const found = await api.find(tab.agent, tab.session, query).catch(() => ({ files: [] as string[] }));
				// What was typed meanwhile decides whether the answer is still wanted.
				if (area.current && area.current.value.slice(0, area.current.selectionStart) !== before) return;
				for (const f of found.files) tab.files.add(f);
				const files = found.files.filter((f) => !seen.has(f)).map((f) => ({ value: f, label: f }));
				setKind("file");
				setItems([...attached, ...files].slice(0, 12));
			}, 120);
			return;
		}
		close();
	};

	const focusAt = (el: HTMLTextAreaElement, whole: string, pos: number) => {
		// The caret goes after what was inserted at once: a key typed before the next frame would land at the
		// end, and the caret be put back in front of it. (React writes no value that the field already has.)
		el.value = whole;
		el.focus();
		el.setSelectionRange(pos, pos);
		// A closing popup or click target may still move it: put back once more, unless something was typed meanwhile.
		requestAnimationFrame(() => {
			if (el.value !== whole) return;
			el.focus();
			el.setSelectionRange(pos, pos);
		});
	};

	const callout = (name: string) => {
		if (voice !== "off") endVoice(true);
		recall.current = -1;
		close();
		const el = area.current;
		const start = el ? (el.selectionStart ?? tab.draft.length) : tab.draft.length;
		const end = el ? (el.selectionEnd ?? start) : start;
		const pos = tab.mentionAttachment(name, start, end);
		if (el) focusAt(el, tab.draft, pos);
	};

	const take = (s: Suggestion, forcedKind?: "slash" | "file") => {
		const el = area.current!;
		const cursor = el.selectionStart;
		const before = text.slice(0, cursor);
		const activeKind = forcedKind ?? kind;
		if (activeKind === "slash" && s.submenu) {
			const whole = `/${s.value}`;
			set(whole);
			highlighted.current = undefined;
			focusAt(el, whole, whole.length);
			void suggest(whole, whole.length);
			return;
		}
		if (activeKind === "slash" && s.value === "design") {
			const whole = "/design ";
			set(whole);
			highlighted.current = undefined;
			focusAt(el, whole, whole.length);
			void suggest(whole, whole.length);
			return;
		}
		const next = activeKind === "slash" ? `/${s.value} ` : `${before.replace(/@([^\s@]*)$/, `@${s.value} `)}`;
		const whole = activeKind === "slash" ? next : next + text.slice(cursor);
		const pos = activeKind === "slash" ? whole.length : next.length;
		set(whole);
		close();
		focusAt(el, whole, pos);
	};

	// The card above, as it says itself (`HostedCard`): drawn again only when what the composer shows of it changes.
	useSyncExternalStore(host?.subscribe ?? noSubscribe, host?.looks ?? noLooks);
	const card = host?.card;
	const send = async (whenBusy: "steer" | "queue") => {
		const value = text.trim();
		const skillRun = isSkillInvocation(value);
		const command = value.startsWith("/") && !value.startsWith("//") && !skillRun;
		if (!value && !tab.quotes.length && !tab.attachments.length && !tab.design.pins.length) return;
		recall.current = -1;
		close();
		const above = host?.card;
		// A card with a secret field above: what was typed here may be that secret. It is neither shown, nor
		// kept for the arrows, nor sent.
		if (above?.secret && value) {
			set("");
			return store.flash("Paste the key into the card above. Text typed here is not saved.", "warn", 7000);
		}
		if (isSkillSubmenu(value)) {
			// An unfinished `/skill:` or `/skill:<pack>:`: open its sub-menu instead of discarding what was typed.
			if (area.current) void suggest(text, area.current.selectionStart ?? text.length);
			return;
		}
		if (command) {
			tab.inputs.push(value);
			set("");
			return runSlash(value.slice(1), tab);
		}
		// The card above takes what is typed (pine's own step in "Onboarding" before a model answers): it does
		// not wait behind the work, and is the card's. An agent's questions take nothing: what is typed is a message.
		if (value && above?.type?.(value)) return set("");
		await store.submit(tab, value, whenBusy);
	};

	const onKey = (e: ListKeyEvent) => {
		if (e.nativeEvent.isComposing) return;
		if (voice !== "off") {
			// Enter says "that was all" and sends nothing; escape throws away what was heard.
			if (e.key === "Enter") return (e.preventBaseUIHandler(), e.preventDefault(), endVoice(false));
			if (e.key === "Escape") return (e.preventBaseUIHandler(), e.preventDefault(), endVoice(true), set(typed.current));
		}
		// While suggestions show, the arrows, Enter and Escape are the combobox's: they move the
		// highlight, pick it (`take`) and close the list. Everything else is the composer's.
		// The list highlights its first line by itself, a moment after it shows: a Tab in that moment takes that line too.
		const s = highlighted.current ?? (e.key === "Tab" ? items[0] : undefined);
		if (items.length && s && !e.altKey) {
			if (e.key === "Tab" && !e.shiftKey) {
				e.preventBaseUIHandler();
				e.preventDefault();
				return take(s);
			}
			// A command typed out whole is run, not picked again (namespace sub-menus always drill down).
			const whole = e.key === "Enter" && !e.shiftKey && kind === "slash" && !s.submenu && s.value === text.slice(1).trim();
			if (!whole && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Escape" || (e.key === "Enter" && !e.shiftKey && !newlineByDefault))) return;
		}
		// Tab when the popup was closed (e.g. after Escape or moving the cursor back) re-triggers completion for `/` or `@`.
		if (!items.length && e.key === "Tab" && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && area.current) {
			const cursor = area.current.selectionStart ?? text.length;
			const before = text.slice(0, cursor);
			const slash = slashItemsFor(before);
			if (slash && slash.length) {
				e.preventBaseUIHandler();
				e.preventDefault();
				if (slash.length === 1) return take(slash[0], "slash");
				setKind("slash");
				setItems(slash);
				return;
			}
			if (/(?:^|\s)@([^\s@]*)$/.test(before)) {
				e.preventBaseUIHandler();
				e.preventDefault();
				void suggest(text, cursor);
				return;
			}
		}
		e.preventBaseUIHandler();
		if (e.code === "KeyS" && e.shiftKey && (e.metaKey || e.ctrlKey) && !e.altKey) {
			e.preventDefault();
			return stash();
		}
		if (submitsOnEnter(e, newlineByDefault)) {
			e.preventDefault();
			return void send(e.altKey ? "queue" : "steer");
		}
		if (e.key === "Escape" && tab.busy) {
			e.preventDefault();
			return void store.stop(tab);
		}
		// Next mode, as in the terminal UI: while the input is empty.
		if (e.key === "Tab" && e.shiftKey && !text) {
			e.preventDefault();
			const order = ["auto", "plan", "safe", "manual", "bypass"];
			return void store.setMode(tab, order[(order.indexOf(store.modeOf(tab)) + 1) % order.length]);
		}
		// Earlier inputs, while nothing was typed or one of them is shown.
		if ((e.key === "ArrowUp" || e.key === "ArrowDown") && tab.inputs.length && (!text || recall.current >= 0) && !text.includes("\n")) {
			const next = e.key === "ArrowUp" ? (recall.current < 0 ? tab.inputs.length - 1 : Math.max(0, recall.current - 1)) : recall.current + 1;
			if (e.key === "ArrowDown" && recall.current < 0) return;
			e.preventDefault();
			if (next >= tab.inputs.length) {
				recall.current = -1;
				return set("");
			}
			recall.current = next;
			return set(tab.inputs[next]);
		}
	};

	const onDrop = async (e: React.DragEvent) => {
		e.preventDefault();
		setOver(false);
		const list = [...e.dataTransfer.items].filter((i) => i.kind === "file");
		const files: File[] = [];
		for (const entry of list) {
			const file = entry.getAsFile();
			if (!file) continue;
			// A folder is opened for the conversation, as with /folder.
			if (entry.webkitGetAsEntry()?.isDirectory) {
				// A folder from the Finder is one of this computer's, which another machine's pine does not have.
				if (store.remote) store.flash(`That folder is on this computer, but ${tab.agent} works on ${store.remote}. Choose a folder there instead.`, "warn", 7000);
				else {
					const dir = bridge.pathOf(file);
					if (dir) await store.setFolder(tab, dir);
				}
			} else files.push(file);
		}
		if (files.length) await attach(tab, files);
		area.current?.focus();
	};

	const mode = store.modeOf(tab);
	const paused = store.bypassPaused(tab);
	const tainted = store.taints.get(`${tab.agent}:${tab.session}`);
	const untrusted = tab.session.endsWith("~u");
	const goal = tab.goal && tab.goal.status !== "met" ? tab.goal : undefined;
	const swarm = tab.swarm && (tab.swarm.status === "paused" || tab.swarm.status === "limit") ? tab.swarm : undefined;

	const currentModel = store.modelOf(tab);
	const model = currentModel ?? "none";
	const thinking = store.thinkingOf(tab);
	// A menu's popup lies elsewhere on the page but inside the Input Group's addon for React, so a
	// click in it would reach the addon's own handler (a click there puts focus into the input) and
	// take focus from the button the menu gives it back to.
	const inMenu = (e: React.MouseEvent) => e.stopPropagation();

	// shadcn's Prompt Input pattern: an Input Group with the files above the text and the tools
	// under it; the reasoning and the mode are the Model Selector pattern's menus.
	return (
		<>
			{goal && goal.status !== "active" ? (
				<Alert>
					<ClockIcon />
					<AlertTitle>Goal {goal.status === "paused" ? "paused" : goal.status === "blocked" ? "waiting for you" : "limit reached"}</AlertTitle>
					<AlertDescription className="truncate">{goal.note}</AlertDescription>
					<AlertAction>
						<Button variant="link" size="xs" onClick={() => void store.setGoal(tab, "resume")}>Resume</Button>
						<Button variant="link" size="xs" onClick={() => void store.setGoal(tab, "clear")}>Clear</Button>
					</AlertAction>
				</Alert>
			) : null}
			{swarm ? (
				<Alert data-notice="swarm" data-state={swarm.status}>
					<ClockIcon />
					<AlertTitle>Swarm {swarm.status === "paused" ? "paused" : "limit reached"}</AlertTitle>
					<AlertDescription className="truncate">{swarm.note}</AlertDescription>
					<AlertAction>
						<Button variant="link" size="xs" data-action="resume" onClick={() => void store.setSwarm(tab, "resume")}>Resume</Button>
						<Button variant="link" size="xs" data-action="clear" onClick={() => void store.setSwarm(tab, "clear")}>Clear</Button>
					</AlertAction>
				</Alert>
			) : null}
			{paused && tainted && !untrusted ? (
				<Alert data-notice="bypass-paused">
					<EyeIcon />
					<AlertTitle>Bypass paused after outside content</AlertTitle>
					<AlertDescription className="truncate">This conversation read outside content ({tainted}), so critical actions and sending out ask again.</AlertDescription>
					<AlertAction>
						<Button variant="link" size="xs" data-action="untaint" onClick={() => void store.untaint(tab.agent, tab.session)}>Trust thread</Button>
					</AlertAction>
				</Alert>
			) : null}
			{voice !== "off" ? (
				<Alert data-notice="voice" data-state={voice}>
					<MicIcon />
					<AlertTitle>{voice === "starting" ? "getting ready to listen…" : "listening"}</AlertTitle>
					<AlertDescription>{voice === "starting" ? "" : "speak · ↩ when you are done · esc to discard"}{voiceNote ? ` · ${voiceNote}` : ""}</AlertDescription>
				</Alert>
			) : null}
			{/* The files are pine's own (`attach`: its limits, a folder opened instead, base64 for the daemon).
			    Not a form: the web client's page runs in a frame that may not submit one (no `allow-forms`,
			    AGENTS.md rule 10), so the Send button sends by its click and Enter by `onKey`. */}
			<div
				data-slot="composer"
				className="relative"
				onDragOver={(e) => {
					if (![...e.dataTransfer.types].includes("Files")) return;
					e.preventDefault();
					setOver(true);
				}}
				onDragLeave={() => setOver(false)}
				onDrop={(e) => void onDrop(e)}
			>
				{tab.stashes.length ? (
					<div data-slot="stashes" className="mb-2 flex flex-wrap gap-1.5">
						{tab.stashes.map((s) => (
							<StashChip key={s.id} stash={s} swaps={tab.drafted} onRestore={() => unstash(s.id)} onRemove={() => tab.dropStash(s.id)} />
						))}
					</div>
				) : null}
				<InputGroup ref={anchor} className="overflow-hidden has-[[data-slot=input-group-control]:focus-visible]:ring-0 md:[&_[data-slot=input-group-control]]:text-read">
					{tab.attachments.length || tab.quotes.length || tab.design.pins.length || (tab.design.open && tab.design.selection) || over ? (
						<InputGroupAddon align="block-start" className="flex-col items-stretch">
							{/* The quotes, design pins/selection and files, as a stock row of attachments; the reply being written under them. */}
							<AttachmentGroup className="empty:hidden">
							{tab.design.open && tab.design.selection ? (
								<Chip size="sm" data-slot="design-selection-chip">
									<HoverTooltip>
										<TooltipTrigger
											render={
												<AttachmentTrigger
													onMouseDown={(e) => e.preventDefault()}
													onClick={() => {
														const sel = tab.design.selection!;
														if (sel.source !== "browser") store.focusDesignElement(tab, sel.file, sel.nodeId);
														else (store.setCodeView("browser"), store.open("code"));
													}}
													aria-label="Jump to selected element"
												/>
											}
										/>
										<TooltipContent>Selected in Design ({tab.design.selection.selector}) — the agent sees this automatically</TooltipContent>
									</HoverTooltip>
									<AttachmentMedia><CrosshairIcon /></AttachmentMedia>
									<AttachmentContent>
										<AttachmentTitle>&lt;{tab.design.selection.tag}&gt;{tab.design.selection.id ? `#${tab.design.selection.id}` : ""}</AttachmentTitle>
										<AttachmentDescription>{tab.design.selection.source === "browser" ? (tab.design.selection.file || "browser") : `${tab.design.selection.file}${tab.design.selection.lines ? `:${tab.design.selection.lines.start}` : ""}`}</AttachmentDescription>
									</AttachmentContent>
									<AttachmentActions>
										<HoverTooltip>
											<TooltipTrigger render={<AttachmentAction onClick={() => void store.updateDesign(tab, { selection: null })} aria-label="Clear selected element" />}><XIcon /></TooltipTrigger>
											<TooltipContent>Clear selection</TooltipContent>
										</HoverTooltip>
									</AttachmentActions>
								</Chip>
							) : null}
							{tab.design.pins.map((pin, idx) => (
								<Chip size="sm" key={`pin:${pin.id}`} data-slot="design-pin-chip" data-pin={idx + 1}>
									<HoverTooltip>
										<TooltipTrigger
											render={
												<AttachmentTrigger
													onMouseDown={(e) => e.preventDefault()}
													onClick={() => {
														if (pin.source !== "browser") store.focusDesignElement(tab, pin.file, pin.nodeId);
														else (store.setCodeView("browser"), store.open("code"));
													}}
													aria-label={`Jump to annotation #${idx + 1}`}
												/>
											}
										/>
										<TooltipContent>#{idx + 1} {pin.selector}: {pin.note}</TooltipContent>
									</HoverTooltip>
									<AttachmentMedia><MapPinIcon /></AttachmentMedia>
									<AttachmentContent>
										<AttachmentTitle>#{idx + 1} &lt;{pin.tag}&gt; · {pin.note}</AttachmentTitle>
										<AttachmentDescription>{pin.source === "browser" ? (pin.file || "browser") : `${pin.file}${pin.lines ? `:${pin.lines.start}` : ""}`}</AttachmentDescription>
									</AttachmentContent>
									<AttachmentActions>
										<HoverTooltip>
											<TooltipTrigger render={<AttachmentAction onClick={() => void store.removeDesignPin(tab, pin.id)} aria-label={`Remove annotation #${idx + 1}`} />}><XIcon /></TooltipTrigger>
											<TooltipContent>Remove annotation #{idx + 1}</TooltipContent>
										</HoverTooltip>
									</AttachmentActions>
								</Chip>
							))}
							{tab.quotes.map((q, i) => (
								<QuoteChip
									key={`quote:${q.id}`}
									text={q.text}
									reply={q.reply}
									replying={q.id === tab.replying}
									onOpen={q.source ? store.showQuote.bind(store, q.tab, q.source) : undefined}
									onReply={() => openReply(q.id)}
									onRemove={() => {
										tab.quotes.splice(i, 1);
										if (tab.replying === q.id) tab.replying = undefined;
										tab.touchDraft();
									}}
								/>
							))}
							{tab.attachments.map((f, i) => {
								const token = attachmentMention(f.name);
								const Kind = fileIconOf(f.name);
								return (
									<Chip size="sm" key={`${f.name}:${i}`}>
										<HoverTooltip>
											<TooltipTrigger render={<AttachmentTrigger onMouseDown={(e) => e.preventDefault()} onClick={() => callout(f.name)} data-action="callout" aria-label={`Mention ${token} in the message`} />} />
											<TooltipContent>Insert {token} into the message</TooltipContent>
										</HoverTooltip>
										<AttachmentMedia variant={f.preview ? "image" : "icon"}>{f.preview ? <img src={f.preview} alt="" /> : <Kind />}</AttachmentMedia>
										<AttachmentContent>
											<AttachmentTitle>{f.name}</AttachmentTitle>
											<AttachmentDescription>{size(f.size)}</AttachmentDescription>
										</AttachmentContent>
										<AttachmentActions>
											<HoverTooltip>
												<TooltipTrigger render={<AttachmentAction onClick={() => (tab.attachments.splice(i, 1), tab.touchDraft())} aria-label={`Remove ${f.name}`} />}><XIcon /></TooltipTrigger>
												<TooltipContent>Remove {f.name}</TooltipContent>
											</HoverTooltip>
										</AttachmentActions>
									</Chip>
								);
							})}
							{/* While files are dragged over the input: where they go, as an attachment still to come. */}
							{over ? (
								<Chip size="sm" state="idle">
									<AttachmentMedia><PlusIcon /></AttachmentMedia>
									<AttachmentContent>
										<AttachmentTitle>Drop to attach</AttachmentTitle>
										<AttachmentDescription>drop a folder to open it for this conversation</AttachmentDescription>
									</AttachmentContent>
								</Chip>
							) : null}
							</AttachmentGroup>
							{replying ? (
								<QuoteReply
									key={`reply:${replying.id}`}
									autoFocus
									inputRef={replyArea}
									text={replying.text}
									value={replying.reply ?? ""}
									onChange={(value) => ((replying.reply = value), tab.touchDraft())}
									onDone={doneReply}
								/>
							) : null}
						</InputGroupAddon>
					) : null}
					{/* The `/` commands and `@` files: pine finds them (`suggest`) and the combobox shows them. */}
					<Combobox<Suggestion>
						items={items}
						filter={null}
						autoHighlight
						open={items.length > 0}
						onOpenChange={(open) => void (!open && close())}
						inputValue={text}
						value={null}
						onValueChange={(s) => void (s && take(s))}
						onItemHighlighted={(s) => void (highlighted.current = s)}
						itemToStringLabel={(s) => s.label}
					>
						<ComboboxPrimitive.Input
							ref={area as unknown as React.Ref<HTMLInputElement>}
							render={<InputGroupTextarea rows={1} enterKeyHint={newlineByDefault ? "enter" : undefined} className="max-h-48 p-3 leading-snug" />}
							data-above={card?.secret ? "secret" : card?.type ? "typed" : undefined}
							placeholder={card?.placeholder && (card.type || card.secret) ? card.placeholder : tab.busy ? `Say something to ${tab.agent} while it works…` : `Message ${tab.agent} · / for commands · @ for files`}
							onChange={(e) => {
								// A key that types ends the listening: what was heard stays, and nothing more is put into the input.
								if (voice !== "off") endVoice(true);
								recall.current = -1;
								set(e.target.value);
								void suggest(e.target.value, e.target.selectionStart ?? e.target.value.length);
							}}
							onKeyDown={(e) => onKey(e as unknown as ListKeyEvent)}
							onPaste={(e) => {
								const files = [...e.clipboardData.files];
								if (!files.length) return;
								e.preventDefault();
								void attach(tab, files);
							}}
						/>
						<ComboboxContent side="top" anchor={anchor}>
							<ComboboxList>
								<ComboboxGroup>
									{items.map((s, i) => (
										<ComboboxItem key={s.value} value={s} index={i}>
											<span data-part="label" className="shrink-0 font-mono">{s.label}</span>
											{s.about ? <span className="truncate text-muted-foreground">{s.about}</span> : null}
										</ComboboxItem>
									))}
								</ComboboxGroup>
							</ComboboxList>
						</ComboboxContent>
					</Combobox>
					{/* Principled progressive disclosure across `@container/bar` widths:
					    each control hides its label and chevron at the exact same breakpoint where its button
					    becomes icon-only, so labels never collapse into 1-letter fragments and chevrons never orphan.
					    < @xs (320px): wraps onto two rows inside the input; @xs–@sm: compact 28px icons on one row;
					    @sm: full 32px icons; @md: +Model; @lg: +Folder; @xl: +Reasoning; @2xl: +Mode; @[46rem]: +Tainted label. */}
					<InputGroupAddon align="block-end" className="@container/bar min-w-0 justify-between gap-x-2 gap-y-1.5 @max-xs/bar:flex-wrap @max-sm/bar:gap-x-1.5 @max-sm/bar:px-2">
						<div className="flex min-w-0 flex-1 items-center gap-1 @max-xs/bar:basis-full @max-xs/bar:flex-wrap @max-sm/bar:gap-0.5">
							<HoverTooltip>
								<TooltipTrigger render={<InputGroupButton size="icon-sm" variant="outline" className="rounded-full @max-sm/bar:size-7" onClick={() => picker.current?.click()} aria-label="Attach files (or drop them here)" />}><PlusIcon /></TooltipTrigger>
								<TooltipContent>Attach files (or drop them here)</TooltipContent>
							</HoverTooltip>
							<HoverTooltip>
								<TooltipTrigger render={<InputGroupButton size="sm" className="min-w-0 shrink max-w-44 @max-md/bar:size-8 @max-md/bar:shrink-0 @max-md/bar:px-0! @max-sm/bar:size-7" onClick={() => void store.pickModel(tab)} data-control="model" data-value={model} aria-label={`Model: ${model}`} />}>
									<CpuIcon data-icon="inline-start" />
									<span className="truncate @max-md/bar:hidden">{currentModel?.split("/").pop() ?? "model"}</span>
								</TooltipTrigger>
								<TooltipContent>Model: {model}{tab.model ? ` (for this conversation; ${tab.agent}'s default is ${info?.model ?? "none"})` : ""}</TooltipContent>
							</HoverTooltip>
							<DropdownMenu>
								<HoverTooltip>
									<TooltipTrigger render={<DropdownMenuTrigger render={<InputGroupButton size="sm" className="@max-xl/bar:size-8 @max-xl/bar:px-0! @max-sm/bar:size-7" data-control="reasoning" data-value={thinking} aria-label={`Reasoning: ${thinking}, how much the model thinks before answering`} />} />}>
										<SparkleIcon data-icon="inline-start" />
										<span className="@max-xl/bar:hidden">{thinking}</span>
										<ChevronDownIcon data-icon="inline-end" className="@max-xl/bar:hidden" />
									</TooltipTrigger>
									<TooltipContent>Reasoning: {thinking}{tab.reasoning ? ` (for this conversation; ${tab.agent}'s default is ${info?.thinking ?? "medium"})` : ""}, how much the model thinks before answering</TooltipContent>
								</HoverTooltip>
								<DropdownMenuContent side="top" className="w-72" onClick={inMenu}>
									<DropdownMenuGroup>
										<DropdownMenuLabel>Reasoning for this conversation</DropdownMenuLabel>
										<DropdownMenuRadioGroup value={thinking} onValueChange={(level: string) => void store.setReasoning(tab, level)}>
											{/* Two columns, each row on one line: the level, and what it means beside it. */}
											{Object.entries(REASONING_ABOUT).map(([level, about]) => (
												<DropdownMenuRadioItem key={level} value={level} closeOnClick>
													<span className="w-16 shrink-0">{level}</span>
													<span className="truncate text-muted-foreground">{about}</span>
												</DropdownMenuRadioItem>
											))}
										</DropdownMenuRadioGroup>
									</DropdownMenuGroup>
								</DropdownMenuContent>
							</DropdownMenu>
							<DropdownMenu>
								<HoverTooltip>
									<TooltipTrigger render={<DropdownMenuTrigger render={<InputGroupButton size="sm" className="@max-2xl/bar:size-8 @max-2xl/bar:px-0! @max-sm/bar:size-7" variant={mode === "bypass" && !paused ? "destructive" : "ghost"} aria-label={`Mode: ${mode}${paused ? " (paused)" : ""}, how much this agent does without asking`} />} />}>
										<ShieldIcon data-icon="inline-start" />
										<span className="@max-2xl/bar:hidden">{mode}{paused ? " (paused)" : ""}</span>
										<ChevronDownIcon data-icon="inline-end" className="@max-2xl/bar:hidden" />
									</TooltipTrigger>
									<TooltipContent>Mode: {mode}{paused ? " (paused)" : ""}{tab.mode ? ` (for this conversation; ${tab.agent}'s default is ${info?.mode ?? "auto"})` : ""}, how much this agent does without asking</TooltipContent>
								</HoverTooltip>
								<DropdownMenuContent side="top" className="w-80" onClick={inMenu}>
									<DropdownMenuGroup>
										<DropdownMenuLabel>Mode for this conversation</DropdownMenuLabel>
										<DropdownMenuRadioGroup value={mode} onValueChange={(next: string) => void store.setMode(tab, next)}>
											{MODES.map((m) => (
												<DropdownMenuRadioItem key={m.value} value={m.value} closeOnClick>
													<span className="flex flex-col">
														{m.label}
														<span className="text-muted-foreground">{m.about}</span>
													</span>
												</DropdownMenuRadioItem>
											))}
										</DropdownMenuRadioGroup>
									</DropdownMenuGroup>
									{tainted && !untrusted ? (
										<>
											<DropdownMenuSeparator />
											<DropdownMenuGroup>
												<DropdownMenuItem data-action="untaint" onClick={() => void store.untaint(tab.agent, tab.session)}>
													<ShieldCheckIcon />
													<span className="flex flex-col">
														Trust thread
														<span className="text-muted-foreground">Clear the outside-content mark ({tainted})</span>
													</span>
												</DropdownMenuItem>
											</DropdownMenuGroup>
										</>
									) : null}
								</DropdownMenuContent>
							</DropdownMenu>
							<HoverTooltip>
								<TooltipTrigger
									render={
										<InputGroupButton
											size="sm"
											className="min-w-0 shrink max-w-36 @max-lg/bar:size-8 @max-lg/bar:shrink-0 @max-lg/bar:px-0! @max-sm/bar:size-7"
											data-control="folder"
											onClick={() => void store.pickFolder(tab)}
											onContextMenu={(e) => {
												const dir = tab.folder ?? tab.workspace;
												const branch = store.branchOf(tab);
												if (!dir && !branch) return;
												e.preventDefault();
												const showIn = SHOW_IN[store.platform] ?? SHOW_IN.darwin;
												void contextMenu([
													...(branch ? [{ id: "copy-branch", label: "Copy Branch" }] : []),
													...(dir ? [{ id: "copy-path", label: "Copy Path" }] : []),
													...(!store.remote && dir ? [{ id: "reveal", label: showIn }] : []),
													{ id: "sep", label: "", separator: true },
													{ id: "change", label: "Change Folder…" },
												]).then((picked) => {
													if (picked === "copy-branch" && branch) void store.copyText(branch, `Copied ${branch}.`);
													else if (picked === "copy-path" && dir) void store.copyText(dir, "Copied the path.");
													else if (picked === "reveal" && dir) void bridge.reveal(dir);
													else if (picked === "change") void store.pickFolder(tab);
												});
											}}
											aria-label={tab.folder ? `Works in ${tab.folder}` : "Where this conversation works: the agent's workspace or one of your folders"}
										/>
									}
								>
									<FolderIcon data-icon="inline-start" />
									<span className="truncate @max-lg/bar:hidden">{tab.folder ? baseName(tab.folder) : "workspace"}</span>
								</TooltipTrigger>
								<TooltipContent>{tab.folder ? `Works in ${tab.folder}` : "Where this conversation works: the agent's workspace or one of your folders"}</TooltipContent>
							</HoverTooltip>
							{tainted ? (
								<div className="flex shrink-0 items-center gap-1 @max-sm/bar:gap-0.5" data-mark="tainted">
									<HoverTooltip>
										<TooltipTrigger
											render={
												<Badge
													variant="secondary"
													className={untrusted ? "@max-[46rem]/bar:px-1.5" : "px-1.5"}
													tabIndex={0}
													aria-label={`Outside content: ${tainted}`}
												/>
											}
										>
											<EyeIcon data-icon="inline-start" />
											{untrusted ? <span className="@max-[46rem]/bar:hidden">outside content</span> : null}
										</TooltipTrigger>
										<TooltipContent>This conversation has read outside content ({tainted}), so the agent asks before sending anything out.</TooltipContent>
									</HoverTooltip>
									{!untrusted ? (
										<HoverTooltip>
											<TooltipTrigger
												render={
													<InputGroupButton
														size="xs"
														variant="ghost"
														className="@max-[46rem]/bar:size-6 @max-[46rem]/bar:px-0!"
														data-action="untaint"
														aria-label="Trust thread"
														onClick={() => void store.untaint(tab.agent, tab.session)}
													/>
												}
											>
												<ShieldCheckIcon data-icon="inline-start" />
												<span className="@max-[46rem]/bar:hidden">Trust thread</span>
											</TooltipTrigger>
											<TooltipContent>Clear the outside-content mark for this conversation (/untaint)</TooltipContent>
										</HoverTooltip>
									) : null}
								</div>
							) : null}
						</div>
						<div className="ml-auto flex shrink-0 items-center gap-1 @max-sm/bar:gap-0.5">
							<HoverTooltip>
								<TooltipTrigger render={<InputGroupButton size="icon-sm" className="@max-sm/bar:size-7 aria-disabled:opacity-50" onClick={stash} aria-disabled={!tab.drafted || undefined} aria-label="Stash the message to bring it back later" />}><ArchiveIcon /></TooltipTrigger>
								<TooltipContent>
									Stash the message to bring it back later
									<Kbd>{shortcut("⇧⌘S")}</Kbd>
								</TooltipContent>
							</HoverTooltip>
							{DICTATES.includes(store.platform) ? (
								<HoverTooltip>
									<TooltipTrigger render={<InputGroupButton size="icon-sm" className="@max-sm/bar:size-7" variant={voice !== "off" ? "destructive" : "ghost"} onClick={() => void dictate()} aria-label={voice === "off" ? "Dictate the message" : "Stop listening"} />}><MicIcon /></TooltipTrigger>
									<TooltipContent>
										{voice === "off" ? "Dictate the message" : "Stop listening"}
										{voice === "off" ? <Kbd>{shortcut("⌃R")}</Kbd> : null}
									</TooltipContent>
								</HoverTooltip>
							) : null}
							{tab.busy && !text.trim() && !tab.quotes.length && !tab.attachments.length && !tab.design.pins.length ? (
								<HoverTooltip>
									<TooltipTrigger render={<InputGroupButton size="icon-sm" variant="default" className="rounded-full @max-sm/bar:size-7" onClick={() => void store.stop(tab)} data-action="stop" aria-label="Stop" />}><SquareIcon /></TooltipTrigger>
									<TooltipContent>
										Stop
										<Kbd>esc</Kbd>
									</TooltipContent>
								</HoverTooltip>
							) : (
								<HoverTooltip>
									{/* Said as disabled, not disabled: a disabled button inside an InputGroup dims the whole
									    composer (`has-disabled:`). With nothing to send, `send` does nothing. */}
									<TooltipTrigger render={<InputGroupButton size="icon-sm" variant="default" className="rounded-full @max-sm/bar:size-7 aria-disabled:opacity-50" onClick={() => void send("steer")} data-action="send" aria-disabled={(!text.trim() && !tab.quotes.length && !tab.attachments.length && !tab.design.pins.length) || undefined} aria-label={tab.busy ? `Send to the agent while it works · ${shortcut(newlineByDefault ? "⌥⌘↩" : "⌥↩")} queues it until the agent is done` : "Send"} />}><ArrowUpIcon /></TooltipTrigger>
									<TooltipContent>
										{tab.busy ? `Send to the agent while it works · ${shortcut(newlineByDefault ? "⌥⌘↩" : "⌥↩")} queues it until the agent is done` : "Send"}
										<Kbd>{shortcut(newlineByDefault ? "⌘↩" : "↩")}</Kbd>
									</TooltipContent>
								</HoverTooltip>
							)}
						</div>
					</InputGroupAddon>
				</InputGroup>
			</div>
			<input ref={picker} type="file" multiple hidden onChange={(e) => (void attach(tab, [...(e.target.files ?? [])]), (e.target.value = ""))} />
			{tab.folder && !tab.items.length ? <div className="px-1 text-faint text-xs">{tab.agent}'s tools start in {tilde(tab.folder)} and can read and change the files there.</div> : null}
		</>
	);
}
