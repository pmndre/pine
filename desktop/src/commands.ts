// What can be asked for by name: in the palette, from a menu, or typed with a slash in front, as
// in the terminal UI. One list, so that the three never differ.
import { api, type Skill } from "./api.ts";
import { isPick, store, type Tab } from "./model.ts";
import { ago, errText, MODES, oneLine, plural, REASONING, short } from "./text.ts";

export interface Command {
	name: string;
	/** What the palette calls it. */
	title: string;
	about: string;
	hint?: string;
	keys?: string;
	/** Needs a conversation in front. */
	chat?: boolean;
	run(args: string, tab: Tab | undefined): void | Promise<void>;
}

const chat = (tab: Tab | undefined): Tab | undefined => (tab?.kind === "chat" ? tab : (store.flash("Switch to a conversation first."), undefined));
const menu = (name: string) => () => store.command(name);

export const COMMANDS: Command[] = [
	{ name: "new", title: "New conversation", about: "A new conversation with this agent, in a new tab", hint: "[name]", keys: "⌘T", run: (args, tab) => (args.trim() && tab ? store.openTab(tab.agent, args.trim()) : store.newConversation()) },
	{
		name: "agent", title: "New conversation with another agent", about: "Open a tab with another agent", hint: "<id> [session]", keys: "⇧⌘T",
		run: (args) => {
			const [id, session] = args.trim().split(/\s+/);
			if (!id) return store.command("agent");
			if (!store.agent(id)) return store.flash(`There is no agent "${id}".`, "bad");
			return store.openTab(id, session || "main");
		},
	},
	{
		name: "sessions", title: "Open a conversation", about: "This agent's conversations", hint: "[name]", chat: true,
		run: async (args, tab) => {
			const t = chat(tab);
			if (!t) return;
			if (args.trim()) return store.openTab(t.agent, args.trim());
			const list = await api.sessions(t.agent).catch(() => []);
			const session = await store.pick({ title: `Conversations with ${t.agent}`, items: list.map((s) => ({ value: s.session, label: `${s.pinned ? "★ " : ""}${store.titleOf(t.agent, s.session)}`, about: `${plural(s.tasks, "message")} · ${ago(s.last)}${s.folder ? ` · ${s.folder}` : ""}` })), current: t.session, placeholder: "Search conversations" });
			if (session) await store.openTab(t.agent, session);
		},
	},
	{ name: "close", title: "Close tab", about: "Close this tab. The conversation stays in the list", keys: "⌘W", run: menu("close") },
	{ name: "close-others", title: "Close other tabs", about: "Close all tabs except this one. The conversations stay in the list", run: (_a, tab) => store.closeTabs("others", tab) },
	{ name: "close-right", title: "Close tabs to the right", about: "Close the tabs to the right of this one", run: (_a, tab) => store.closeTabs("right", tab) },
	{ name: "close-all", title: "Close all tabs", about: "Close all tabs, including the agent's main conversation. A tab waiting for your answer stays open", run: (_a, tab) => store.closeTabs("all", tab) },
	{ name: "rename", title: "Rename conversation", about: "Give this conversation a new name", hint: "<name>", chat: true, run: (args, tab) => (chat(tab) ? (args.trim() ? store.rename(tab!.agent, tab!.session, args.trim()) : store.askRename(tab!)) : undefined) },
	{ name: "pin", title: "Pin conversation", about: "Keep this conversation even when it goes unused", chat: true, run: (_a, tab) => (chat(tab) ? store.pin(tab!, true) : undefined) },
	{
		name: "group", title: "Move conversation to group", about: "Put this conversation, with the conversations branched from it, into a group of the agent's conversations, or take it out of one", hint: "[name | -]", chat: true,
		run: (args, tab) => {
			const t = chat(tab);
			if (!t) return;
			const name = args.trim();
			const now = store.conversations.get(t.agent)?.find((c) => c.session === t.session)?.group;
			if (!name) return store.askMoveToGroup(t.agent, t.session, now);
			return store.moveToGroup(t.agent, t.session, name === "-" ? null : name);
		},
	},
	{ name: "unpin", title: "Unpin conversation", about: "Let pine remove this conversation after it goes unused for a while", chat: true, run: (_a, tab) => (chat(tab) ? store.pin(tab!, false) : undefined) },
	{ name: "reset", title: "Start over", about: "Forget this conversation and start fresh", chat: true, run: menu("reset") },
	{ name: "undo", title: "Undo last message", about: "Restore the files the agent changed and put your message back in the message box", keys: "⇧⌘Z", chat: true, run: menu("undo") },
	{ name: "branch", title: "Branch conversation", about: "Continue in a new conversation that starts as a copy of this one, which stays unchanged. You can also branch from one of your messages. --worktree puts the new conversation in a separate worktree", hint: "[--worktree]", chat: true, run: (args) => store.command(/(^|\s)(--worktree|-w)(\s|$)/.test(args) ? "branch-worktree" : "branch") },
	{ name: "worktree", title: "Worktree", about: "Work in a separate checkout of the folder's repository, apart from other conversations. In a worktree, this merges, updates or discards it", chat: true, run: menu("worktree") },
	{ name: "redo", title: "Redo", about: "Bring back the message you undid, until you send a new one", keys: "⇧⌘Y", chat: true, run: menu("redo") },
	{ name: "compact", title: "Shorten the conversation", about: "Replace the earlier part with a summary to free up the model's context", chat: true, run: menu("compact") },
	{
		name: "folder", title: "Conversation folder", about: "Open one of your folders for this conversation, or none", hint: "[path|none]", chat: true,
		run: (args, tab) => {
			const t = chat(tab);
			if (!t) return;
			const wanted = args.trim();
			return wanted ? store.setFolder(t, /^(none|off|-)$/i.test(wanted) ? null : wanted) : store.pickFolder(t);
		},
	},
	{
		name: "code", title: "Code panel", about: "Agent, files, changes, tool output, running programs, board, terminal and browser for the current conversation", hint: "[agent|files|changes|turn|output|running|board|terminal|browser|off]", keys: "⌥⌘B",
		run: (args) => {
			const word = args.trim().toLowerCase();
			if (!word) return store.command("code");
			if (word === "off") return void (store.close("code"), store.touch());
			if (!["agent", "changes", "turn", "files", "output", "running", "board", "terminal", "browser"].includes(word)) return store.flash("The panel shows: agent, files, changes, turn, output, running, board, terminal, browser.");
			return store.command(`code-${word}`);
		},
	},
	{ name: "terminal", title: "Terminal", about: "Your own shell in the conversation's folder, in the code panel", keys: "⌃`", chat: true, run: () => store.command("code-terminal") },
	{ name: "browser", title: "Browser", about: "The agent's browser, in the code panel", keys: "⇧⌘B", run: menu("browser") },
	{ name: "view", title: "View", about: "All of pine at a glance in a panel on the right, drawn by the view in pine's views folder", keys: "⇧⌘O", run: menu("view") },
	{ name: "goal", title: "Goal", about: "Keep the agent working until a goal is met", hint: "[objective|pause|resume|clear]", chat: true, run: (args, tab) => (chat(tab) ? (args.trim() ? store.setGoal(tab!, args) : store.askGoal(tab!)) : undefined) },
	{ name: "swarm", title: "Swarm", about: "Have the agent lead a job. Sub-agents work through it on the board, and the answer is checked", hint: "[what is to be done|pause|resume|clear]", chat: true, run: (args, tab) => (chat(tab) ? store.setSwarm(tab!, args) : undefined) },
	{ name: "stop", title: "Stop", about: "Stop what the agent is doing", keys: "⌘.", run: (_a, tab) => (tab?.busy ? store.stop(tab) : store.flash("Nothing is running.")) },
	{
		name: "model", title: "Model", about: "Show or switch this conversation's model", hint: "[provider/id|default]", keys: "⇧⌘M", chat: true,
		run: async (args, tab) => {
			const t = chat(tab);
			if (!t) return;
			const wanted = args.trim();
			if (!wanted) return store.pickModel(t);
			if (wanted.toLowerCase() === "default") return void (await store.setSessionModel(t, null));
			const models = await api.models().catch(() => [] as string[]);
			const hit = models.find((m) => m === wanted) ?? (models.filter((m) => m.includes(wanted)).length === 1 ? models.find((m) => m.includes(wanted)) : undefined);
			if (!hit) return store.flash(`No single model matches "${wanted}".`, "bad");
			await store.setSessionModel(t, hit);
		},
	},
	{
		name: "reasoning", title: "Reasoning", about: "How much this agent's model thinks before answering", hint: `[${REASONING.join("|")}]`, chat: true,
		run: async (args, tab) => {
			const t = chat(tab);
			if (!t) return;
			const level = args.trim().toLowerCase();
			if (!level) return store.pickReasoning(t);
			if (!REASONING.includes(level)) return store.flash(`Reasoning must be one of ${REASONING.join(", ")}.`, "bad");
			if (await store.attempt(() => api.setThinking(t.agent, level))) {
				const info = store.agent(t.agent);
				if (info) info.thinking = level;
				store.touch();
			}
		},
	},
	{
		name: "mode", title: "Mode", about: "How much this agent may do without asking", hint: "[auto|safe|manual|bypass|plan]", keys: "⇧⌘P", chat: true,
		run: (args, tab) => {
			const t = chat(tab);
			if (!t) return;
			const mode = args.trim().toLowerCase();
			if (!mode) return store.pickMode(t);
			if (!MODES.some((m) => m.value === mode)) return store.flash("Modes: auto, safe, plan, manual, bypass.", "bad");
			return store.setMode(t, mode);
		},
	},
	{
		name: "voice", title: "Dictate the message", about: "Speak the message instead of typing it. Speech is recognised on this computer", hint: "[language, for example de-DE]", keys: "⌃R", chat: true,
		run: (args) => {
			if (args.trim()) store.voiceLanguage = args.trim();
			return store.command("voice");
		},
	},
	{ name: "stash", title: "Stash the message", about: "Put the message aside, with its quotes and files, to bring it back later", keys: "⇧⌘S", chat: true, run: menu("stash") },
	{ name: "attach", title: "Attach files", about: "Attach files to your next message", keys: "⇧⌘A", chat: true, run: menu("attach") },
	{ name: "detach", title: "Remove attached files", about: "Remove the files attached to the next message", hint: "[n]", chat: true, run: (args, tab) => {
		if (!tab) return;
		const n = Number(args.trim());
		if (n >= 1) tab.attachments.splice(n - 1, 1);
		else tab.attachments = [];
		tab.touch();
	} },
	{
		name: "status", title: "Status", about: "Running tasks and live sessions",
		run: async (_a, tab) => {
			const s = await store.attempt(() => api.status());
			if (!s || !tab) return;
			tab.note(`${plural(s.running.length, "task")} running, ${plural(s.sessions.length, "live session")}, ${plural(s.approvals, "approval")} waiting, ${plural(s.questions ?? 0, "open question")}`, "muted", {
				lines: [...s.running.map((r) => ({ text: `#${r.task} ${r.agent}/${r.session} (${r.kind})` })), ...s.sessions.map((x) => ({ text: `${x.agent}/${x.session} · ${x.busy ? "busy" : "idle"} · ${x.mode}${x.tainted ? ` · outside content: ${x.tainted}` : ""}` }))],
			});
			tab.touch();
		},
	},
	{ name: "sources", title: "Event sources", about: "Sources that can wake an agent, whether each is running, and who is subscribed", run: menu("settings:events") },
	{
		name: "subscribe", title: "Subscribe to an event source", about: "Wake on events from a source: this conversation (local), the agent, or all agents (global)", hint: "[local|agent|global] <source> [what to do]", chat: true,
		run: async (args, tab) => {
			const t = chat(tab);
			if (!t) return;
			const words = args.trim().split(/\s+/).filter(Boolean);
			const scope = ["local", "agent", "global"].includes(words[0]) ? words.shift()! : "local";
			const source = words.shift();
			if (!source) return store.command("settings:events");
			const note = words.join(" ") || undefined;
			try {
				if (scope === "global") await api.subscribeAll(source, { note });
				else await api.subscribe(t.agent, source, { note, session: scope === "agent" ? "main" : t.session });
				t.note(scope === "global" ? `All agents are subscribed to ${source}.` : `${scope === "agent" || t.session === "main" ? `${t.agent} is` : "This conversation is"} subscribed to ${source}${scope === "local" && t.session !== "main" ? "; the subscription ends when this tab is closed" : ""}.`);
			} catch (e) {
				t.note(`Not subscribed: ${errText(e)}`, "bad");
			}
			t.touch();
		},
	},
	{
		name: "unsubscribe", title: "End a subscription", about: "End a subscription for this conversation, the agent, or all agents", hint: "[local|agent|global] <source>", chat: true,
		run: async (args, tab) => {
			const t = chat(tab);
			if (!t) return;
			const words = args.trim().split(/\s+/).filter(Boolean);
			const scope = ["local", "agent", "global"].includes(words[0]) ? words.shift()! : "local";
			const source = words.shift();
			if (!source) return store.flash("Name the source: /unsubscribe [local|agent|global] <source>");
			try {
				const done = scope === "global" ? (await api.unsubscribeAll(source)).unsubscribed : (await api.unsubscribe(t.agent, source, scope === "agent" ? "main" : t.session)).unsubscribed;
				t.note(done ? `No longer subscribed to ${source}.` : `There was no such subscription to ${source}.`);
			} catch (e) {
				t.note(`Not changed: ${errText(e)}`, "bad");
			}
			t.touch();
		},
	},
	{ name: "mcp", title: "MCP servers", about: "List them, add one, or sign in to one", run: menu("settings:mcp") },
	{ name: "events", title: "Event log", about: "Watch everything that happens, live", keys: "⇧⌘L", run: menu("events") },
	{ name: "files", title: "Files", about: "Look through the files in pine's home", run: menu("files") },
	{ name: "manual", title: "Manual", about: "Read pine's manual: what pine can do and how", run: menu("manual") },
	{
		name: "tasks", title: "Recent tasks", about: "This agent's recent tasks", chat: true,
		run: async (_a, tab) => {
			const t = chat(tab);
			if (!t) return;
			const list = await store.attempt(() => api.tasks(t.agent, 15));
			if (!list) return;
			const id = await store.pick({ title: `Recent tasks for ${t.agent}`, items: list.map((x) => ({ value: String(x.id), label: `#${x.id} ${x.status}`, about: `${x.kind} · ${x.session} · ${short(oneLine(x.meta?.label ?? x.prompt), 80)}` })), placeholder: "Search tasks" });
			if (id) await store.openTask(Number(id));
		},
	},
	{ name: "task", title: "Show one task", about: "Show the steps of one task, such as a sub-agent's", hint: "<id>", run: (args) => (Number(args) > 0 ? store.openTask(Number(args)) : store.flash("Enter the task number, like /task 12")) },
	{
		name: "approve", title: "Allow pending request", about: "Allow the action waiting for approval", hint: "[id] [always]",
		run: async (args) => answer(args, true),
	},
	{ name: "deny", title: "Refuse pending request", about: "Refuse the action waiting for approval", hint: "[id]", run: async (args) => answer(args, false) },
	{
		name: "state", title: "Shared state", about: "Small facts that agents and routes share", hint: "[key pattern]",
		run: async (args, tab) => {
			const list = await store.attempt(() => api.state(args.trim() || "#"));
			if (!list || !tab) return;
			tab.note(list.length ? `Shared state (${list.length})` : "No shared state matches.", "muted", { lines: list.slice(0, 60).map((s) => ({ text: `${s.key} = ${short(JSON.stringify(s.value), 160)}` })) });
			tab.touch();
		},
	},
	{
		name: "emit", title: "Publish an event", about: "Publish an event as yourself, through a form or directly with a topic and JSON", hint: "[topic] [json]",
		run: async (args) => {
			const at = args.trim().indexOf(" ");
			const topic = at < 0 ? args.trim() : args.trim().slice(0, at);
			if (!topic) return store.setPublishing(true);
			let payload: unknown = null;
			if (at >= 0) {
				try {
					payload = JSON.parse(args.trim().slice(at + 1));
				} catch {
					return store.flash("The payload is not JSON.", "bad");
				}
			}
			await store.publish(topic, payload);
		},
	},
	{ name: "copy", title: "Copy last answer", about: "Copy the agent's last answer as Markdown", keys: "⇧⌘C", chat: true, run: menu("copy") },
	{
		name: "export", title: "Export conversation", about: "Save this conversation as Markdown, or copy it", hint: "[copy] [full]", keys: "⇧⌘E", chat: true,
		run: async (args, tab) => {
			const t = chat(tab);
			if (!t) return;
			const full = /\bfull\b/.test(args);
			if (!/\bcopy\b/.test(args)) return store.exportConversation(t, full);
			const text = await store.attempt(() => store.markdownOf(t, full));
			if (text) (await navigator.clipboard.writeText(text), store.flash("Copied the conversation as Markdown."));
		},
	},
	{
		name: "notify", title: "Notifications", about: "Notify you when the agent is done or needs you while the window is in the background", hint: "[on|off]",
		run: async (args) => {
			const word = args.trim().toLowerCase();
			const on = word === "on" ? true : word === "off" ? false : !store.prefs.notify;
			store.prefs = await window.pine.prefs({ notify: on });
			store.touch();
			store.flash(on ? "Notifications are on." : "Notifications are off.");
		},
	},
	{ name: "clear", title: "Clear the view", about: "Clear this tab's view. The conversation is kept", chat: true, run: menu("clear") },
	{ name: "settings", title: "Settings", about: "Agents, models, MCP servers, skills, events and pine's own settings", keys: "⌘,", run: menu("settings") },
	{ name: "sidebar", title: "Toggle sidebar", about: "Show or hide the list of agents and conversations", keys: "⌘B", run: menu("sidebar") },
	{ name: "open", title: "Open a folder", about: "Start a conversation that works in one of your folders", keys: "⌘O", run: menu("open-folder") },
	{ name: "device", title: "Add a device", about: "Pair a phone or browser with this computer by scanning a code or opening a link", keys: "⇧⌘D", run: menu("add-device") },
	{ name: "updates", title: "Check for updates", about: "Ask GitHub whether there is a newer Pine app", run: menu("updates") },
	{ name: "help", title: "Keys and commands", about: "Keyboard shortcuts and slash commands", run: menu("help") },
];

async function answer(args: string, allow: boolean): Promise<void> {
	const words = args.split(/\s+/).filter(Boolean);
	const always = allow && words.includes("always");
	const id = words.find((w) => w !== "always") ?? "";
	const pending = await api.approvals().catch(() => []);
	const target = id || (pending.length === 1 ? pending[0].id : "");
	if (!target) return store.flash(pending.length ? `Several requests are waiting: ${pending.map((p) => p.id).join(", ")}` : "Nothing is waiting for approval.");
	const req = pending.find((p) => p.id === target);
	// One that needs a value is answered in its dialog, a sign-in's choice from its card above the composer.
	if (allow && req && (req.inputs?.length || isPick(req))) return store.ask(target);
	await store.decide(target, allow, always);
}

const safeSession = (s: string) => s.replace(/[^a-zA-Z0-9._-]/g, "_");

/** Skills available in one conversation tab, nearest scope first (local > agent > global), deduplicated by name. */
export function skillsForTab(skills: Skill[], tab: Tab | undefined): Skill[] {
	if (!tab || tab.kind !== "chat") return [];
	const safe = safeSession(tab.session);
	const local = skills.filter((s) => s.scope === "local" && s.agent === tab.agent && (s.session === tab.session || s.session === safe));
	const agent = skills.filter((s) => s.scope === "agent" && s.agent === tab.agent);
	const global = skills.filter((s) => s.scope === "global");
	const out: Skill[] = [];
	const seen = new Set<string>();
	for (const s of [...local, ...agent, ...global]) {
		if (seen.has(s.name)) continue;
		seen.add(s.name);
		out.push(s);
	}
	return out;
}

/** The slash token for a skill: `/<name>`, or `/skill:<name>` when a built-in Pine command owns `/<name>`. */
export const skillSlashValue = (name: string): string => (COMMANDS.some((c) => c.name === name) ? `skill:${name}` : name);

/** Run what was typed after a slash. Built-in Pine commands take priority; matching skills are sent to the daemon. */
export async function runSlash(text: string, tab: Tab | undefined, whenBusy: "steer" | "queue" = "steer"): Promise<void> {
	const trimmed = text.trim();
	const [raw, ...rest] = trimmed.split(/\s+/);
	const lower = (raw ?? "").toLowerCase();
	const cmd = COMMANDS.find((c) => c.name === lower);
	if (!cmd) {
		const explicit = lower.startsWith("skill:");
		const skillName = explicit ? lower.slice(6) : lower;
		const matched = tab?.kind === "chat" && skillName ? skillsForTab(store.skills, tab).find((s) => s.name === skillName) : undefined;
		if (tab?.kind === "chat" && (matched || (explicit && skillName))) {
			await store.submit(tab, `/${trimmed}`, whenBusy);
			return;
		}
		return store.flash(`There is no command /${raw}. Type / to see them.`, "bad");
	}
	try {
		await cmd.run(trimmed.slice(raw.length).trim() || rest.join(" "), tab);
	} catch (e) {
		store.flash(errText(e), "bad");
	}
}
