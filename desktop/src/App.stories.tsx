import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";
import { useEffect } from "react";
import { SidebarFooter, SidebarMenu, SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import type { AgentInfo, Conversation } from "./api.ts";
import { freshLensViews, type Lens, type LensView } from "./lenses.ts";
import { AgentConversations, ConversationRow, Machines, Sidebar, TitleBar } from "./App.tsx";
import { store, Tab } from "./model.ts";

// The foot of the side bar, open on its list of machines, without a daemon: the store is set as
// the bridge's state would set it. `local` stands for what the bridge's `state()` says: false
// under a bridge with no "this computer" (the phone), where the list holds only the machines added.

function Foot({ local }: { local: boolean }) {
	store.local = local;
	store.prefs = { ...store.prefs, hosts: ["me@build-box", "studio"], use: "me@build-box" };
	store.service = { status: "ready", mode: "on build-box", started: false, home: "build-box:~/.pine", version: "0.23.0", from: "ssh me@build-box", host: "me@build-box", label: "build-box" };
	store.connected = true;
	return (
		<SidebarProvider className="min-h-0 w-64">
			<SidebarFooter className="w-full">
				<SidebarMenu>
					<Machines />
				</SidebarMenu>
			</SidebarFooter>
		</SidebarProvider>
	);
}

const meta = {
	component: Foot,
	parameters: { layout: "padded" },
	// What a story sets on the store is put back after it: the next story starts from the store as it was.
	beforeEach: () => {
		const { local, service, prefs, connected, agents, conversations, groups, busy, folded, titled, openHosts, sidebar, scope, lens, lensViews, lensPins, foldedSections } = store;
		return () => void Object.assign(store, { local, service, prefs, connected, agents, conversations, groups, busy, folded, titled, openHosts, sidebar, scope, lens, lensViews, lensPins, foldedSections });
	},
	// Opened, so that the snapshot shows the list of machines.
	play: async ({ canvas, userEvent }) => await userEvent.click(canvas.getByRole("button", { name: /The pine this app uses/ })),
} satisfies Meta<typeof Foot>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The desktop app: this computer first, then the machines added in Settings > Environments, the one in use checked. */
export const MachinesWithThisComputer: Story = {
	args: { local: true },
	play: async (context) => {
		await meta.play(context);
		const items = await within(document.body).findAllByRole("menuitemradio");
		await expect(items.filter((item) => !item.hasAttribute("data-host"))).toHaveLength(1);
		// This computer is there to go back to: nothing to disconnect.
		await expect(within(document.body).queryByRole("menuitem", { name: "Disconnect" })).toBeNull();
	},
};

const disconnected = fn(async () => ({ ...store.prefs, use: undefined }));

/** A bridge with no local machine: only the machines added, no "This Mac" or "This computer" to pick, and Disconnect, back to the list (the web client's). */
export const MachinesWithoutLocal: Story = {
	args: { local: false },
	beforeEach: () => {
		disconnected.mockClear();
		window.pine.disconnect = disconnected;
		return () => void delete (window.pine as Partial<typeof window.pine>).disconnect;
	},
	play: async (context) => {
		await meta.play(context);
		// The menu is drawn outside the story's root.
		const items = await within(document.body).findAllByRole("menuitemradio");
		await expect(items.map((item) => item.getAttribute("data-host"))).toEqual(["me@build-box", "studio"]);
		await expect(within(document.body).queryAllByText(/This (Mac|computer)/)).toHaveLength(0);
		await context.userEvent.click(await within(document.body).findByRole("menuitem", { name: "Disconnect" }));
		await expect(disconnected).toHaveBeenCalledTimes(1);
		// Opened again for the snapshot.
		await meta.play(context);
	},
};

/**
 * The page as it is drawn on a system: what the bridge's `state()` says (`store.platform`, and
 * `data-platform` on the root element, which the shortcuts are written by). Put back after the story.
 */
const onSystem = (platform: string) => () => {
	const was = { store: store.platform, root: document.documentElement.dataset.platform };
	store.platform = platform;
	document.documentElement.dataset.platform = platform;
	return () => {
		store.platform = was.store;
		if (was.root === undefined) delete document.documentElement.dataset.platform;
		else document.documentElement.dataset.platform = was.root;
	};
};

/** The bar along the top, without tabs: its buttons, and the tooltip of the one that starts a conversation, with its key. */
const bar = (key: string): Story => ({
	args: { local: true },
	parameters: { layout: "fullscreen" },
	render: () => {
		store.tabs = [];
		store.active = undefined;
		return (
			<SidebarProvider className="min-h-0 w-full" open={false}>
				<div className="flex w-full flex-col bg-muted">
					<TitleBar />
				</div>
			</SidebarProvider>
		);
	},
	// Reached with the keyboard, as a tooltip shows for a button the keyboard brought it to.
	play: async ({ canvas, userEvent }) => {
		// (In a phone-wide window the button that shows the side bar comes first.)
		const button = canvas.getByRole("button", { name: /^New conversation/ });
		for (let i = 0; i < 4 && document.activeElement !== button; i++) await userEvent.tab();
		await expect(document.activeElement).toBe(button);
		// A tooltip opens after a moment, the first one of a page later than the next, and fades in.
		const shown = await within(document.body).findByText(key, undefined, { timeout: 4000 });
		await waitFor(() => expect(shown).toBeVisible());
		// Off a Mac the window has no menu bar: the bar has a button that opens its menus.
		if (key.startsWith("⌘")) await expect(canvas.queryByRole("button", { name: "Menu" })).toBeNull();
		else await expect(canvas.getByRole("button", { name: "Menu" })).toBeVisible();
	},
});

/** On a Mac: the keys as the Mac writes them. */
export const TitleBarOnMac: Story = { ...bar("⌘T"), beforeEach: onSystem("darwin") };

/**
 * Off a Mac (Windows here; Linux is drawn the same): the keys are Ctrl chords, the menu button (☰) opens the app's
 * menus, which the window shows in no menu bar there, and the bar keeps room at its right for
 * the system's window controls, which the window draws over it there (`pr-window-controls`; in an ordinary browser,
 * which has no such controls, the room is the bar's own).
 */
export const TitleBarOffMac: Story = { ...bar("Ctrl+T"), beforeEach: onSystem("win32") };

/** On a remote environment with the side bar open: the clickable environment pill identifies the machine and opens the machine menu. */
export const TitleBarWithRemoteEnvironment: Story = {
	args: { local: true },
	parameters: { layout: "fullscreen" },
	beforeEach: onSystem("darwin"),
	render: () => {
		store.local = true;
		store.sidebar = true;
		store.prefs = { ...store.prefs, hosts: ["me@build-box", "studio"], use: "me@build-box" };
		store.service = { status: "ready", mode: "on build-box", started: false, home: "build-box:~/.pine", version: "0.23.0", from: "ssh me@build-box", host: "me@build-box", label: "build-box" };
		store.connected = true;
		return (
			<SidebarProvider className="min-h-0 w-full" open={true}>
				<div className="flex w-full flex-col bg-muted">
					<TitleBar />
				</div>
			</SidebarProvider>
		);
	},
	play: async ({ canvas, userEvent }) => {
		const pill = canvas.getByRole("button", { name: /Environment: build-box/ });
		await expect(pill).toBeVisible();
		await userEvent.click(pill);
		await expect(await within(document.body).findByRole("menuitemradio", { name: "me@build-box" })).toBeVisible();
	},
};

/** The bar with tabs: stock tabs, one stop for the keyboard, where the arrows go from tab to tab and Enter brings one to the front. */
export const TitleBarWithTabs: Story = {
	args: { local: true },
	parameters: { layout: "fullscreen" },
	beforeEach: onSystem("darwin"),
	render: () => {
		store.local = true;
		store.tabs = [new Tab("chat", "main", "main"), new Tab("events", "events", ""), new Tab("settings", "settings", "")];
		store.active = store.tabs[0];
		return (
			<SidebarProvider className="min-h-0 w-full" open={false}>
				<div className="flex w-full flex-col bg-muted">
					<TitleBar />
				</div>
			</SidebarProvider>
		);
	},
	play: async ({ canvas, userEvent }) => {
		const tabs = canvas.getAllByRole("tab");
		await expect(tabs).toHaveLength(3);
		await expect(tabs[0]).toHaveAttribute("data-active");
		tabs[0].focus();
		await userEvent.keyboard("{ArrowRight}{Enter}");
		await waitFor(() => expect(canvas.getAllByRole("tab")[1]).toHaveAttribute("data-active"));
	},
};

// The side bar itself, with agents as the daemon would list them: a lens on the agents its picker names, in the
// sections its group-by makes.

const agent = (id: string, description: string, main = false): AgentInfo => ({ id, main, description, workspace: `/home/agents/${id}`, model: "claude-sonnet", mode: "safe", thinking: "medium", delegates: [] });
const AGENTS = [agent("main", "Administers pine and is the one to ask", true), agent("scout", "Looks things up on the web"), agent("books", "Keeps the books")];
const HOUR = 3_600_000;
const said = (session: string, hoursAgo: number, more: Partial<Conversation> = {}): Conversation => ({ session, tasks: 4, last: Date.now() - hoursAgo * HOUR, pinned: false, open: false, ...more });
const tree = (name: string, repo: string) => ({ branch: `pine/${name}`, base: "main", path: `${repo}/.pine/worktrees/${name}`, repo });

/** In a phone-wide window the side bar is a sheet, closed until it is asked for: opened here, so that the snapshot shows it. */
function Opened() {
	const { isMobile, setOpenMobile } = useSidebar();
	useEffect(() => void (isMobile && setOpenMobile(true)), [isMobile, setOpenMobile]);
	return null;
}

/** The side bar on a lens; `view` sets the side bar's scope (one agent, main, by default) and that lens's group-by and filters, `folded` its folded sections ("<lens>:<key>"). */
function Side({ conversations, working = [], lens = "all", view = { scope: ["main"], filters: [] }, folded = [] }: { conversations: Record<string, Conversation[]>; working?: string[]; lens?: Lens; view?: LensView & { scope: string[] }; folded?: string[] }) {
	const { scope, ...lensView } = view;
	store.local = true;
	store.service = { status: "ready", mode: "started here", started: true, home: "~/.pine", version: "0.23.0" } as typeof store.service;
	store.connected = true;
	store.agents = AGENTS;
	// Every agent's conversations are loaded, and what was said: no skeleton here.
	store.conversations = new Map(AGENTS.map((a) => [a.id, conversations[a.id] ?? []]));
	store.titled = true;
	store.groups = new Map([["books", { order: "recent", groups: conversations.books?.some((c) => c.group) ? [{ name: "Taxes", conversations: 2 }] : [] }]]);
	store.busy = new Map(working.map((key) => [key, new Set([1])]));
	store.folded = new Set();
	store.scope = scope;
	store.lens = lens;
	store.lensViews = { ...freshLensViews(), [lens]: lensView };
	store.lensPins = new Set();
	store.foldedSections = new Set(folded);
	return (
		<SidebarProvider className="h-140 min-h-0 w-72 rounded-lg border bg-sidebar">
			<Opened />
			<Sidebar />
		</SidebarProvider>
	);
}

const side = { args: { local: true }, parameters: { layout: "centered" } } as const;

/** The main agent, with one conversation: the picker names it, and the activity row says that another agent is at work. */
export const OneAgentShown: Story = {
	...side,
	render: () => <Side conversations={{ main: [said("main", 2)], scout: [said("main", 0)] }} working={["scout:main"]} />,
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=agent-picker]")).toHaveAttribute("data-scope", "main"));
		await expect(document.querySelector("[data-slot=activity-row] [data-activity=scout]")).toHaveAttribute("data-standing", "working");
		await expect(document.querySelectorAll("[data-slot=lens-list] [data-slot=sidebar-menu-item][data-session]")).toHaveLength(1);
	},
};

/** An agent with a group of conversations and others in none, one of them at work: only that agent's conversations are listed. */
export const AgentWithGroups: Story = {
	...side,
	render: () => (
		<Side
			view={{ scope: ["books"], filters: [] }}
			conversations={{
				main: [said("main", 2), said("release notes", 5), said("the okapi invoice", 30, { pinned: true })],
				scout: [said("main", 1)],
				books: [said("main", 50), said("vat 2026", 3, { group: "Taxes" }), said("receipts", 26, { group: "Taxes" }), said("payroll", 8)],
			}}
			working={["books:vat 2026"]}
		/>
	),
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=agent-picker]")).toHaveAttribute("data-scope", "books"));
		await expect(document.querySelectorAll("[data-slot=conversation-group]")).toHaveLength(1);
		await expect(document.querySelectorAll("[data-slot=sidebar-menu-button][data-agent]:not([data-agent=books])")).toHaveLength(0);
	},
};

/** The picker open: All agents, then every agent with what it calls for, the shown one's actions, and New agent. */
export const PickerOpen: Story = {
	...side,
	render: () => <Side conversations={{ main: [said("main", 2)], scout: [said("main", 0)], books: [said("main", 50)] }} working={["scout:main"]} />,
	play: async ({ userEvent }) => {
		await userEvent.click(await within(document.body).findByRole("button", { name: /Pick others/ }));
		await waitFor(() => expect(document.querySelectorAll("[data-slot=agent-option]")).toHaveLength(4));
		await expect(document.querySelector("[data-slot=agent-option][data-agent=scout]")).toHaveAttribute("data-standing", "working");
		await expect(document.querySelector("[data-agent-action=rename]")).not.toBeNull();
		await expect(document.querySelector("[data-agent-action=remove]")).toBeNull();
	},
};

const MANY = {
	main: [said("main", 2), said("release notes", 5, { folder: "/home/me/dev/pine" }), said("lens switcher", 1, { folder: "/home/me/dev/pine", worktree: tree("lens-proto", "/home/me/dev/pine") }), said("the okapi invoice", 30, { pinned: true })],
	scout: [said("main", 1), said("manifest v3 perms", 28, { folder: "/home/me/dev/zen-ext", worktree: tree("mv3-perms", "/home/me/dev/zen-ext") }), said("tauri spike", 400, { folder: "/home/me/dev/pine", worktree: tree("tauri-spike", "/home/me/dev/pine") })],
	books: [said("main", 50), said("vat 2026", 3, { group: "Taxes" }), said("receipts", 26, { group: "Taxes" }), said("payroll", 8, { folder: "/home/me/Documents/finance" })],
};

export const LensAll: Story = {
	...side,
	render: () => <Side conversations={MANY} working={["books:vat 2026"]} view={{ scope: [], filters: [] }} />,
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=lens-section][data-section=pinned]")).not.toBeNull());
		await expect(document.querySelectorAll("[data-slot=lens-list] [data-slot=sidebar-menu-item][data-session]")).toHaveLength(11);
		await expect(document.querySelector("[data-slot=agent-picker]")).toHaveAttribute("data-scope", "");
	},
};

export const LensAllWorking: Story = {
	...side,
	render: () => <Side conversations={MANY} working={["books:vat 2026"]} view={{ scope: [], filters: ["working"] }} />,
	play: async () => {
		await waitFor(() => expect(document.querySelectorAll("[data-slot=lens-list] [data-slot=sidebar-menu-item][data-session]")).toHaveLength(1));
	},
};

/** Conversations of every agent, by agent: each agent's own list in a section labelled with its avatar, rows without it. */
export const LensAllByAgent: Story = {
	...side,
	render: () => <Side conversations={MANY} working={["books:vat 2026"]} view={{ scope: [], group: "agent", filters: [] }} />,
	play: async () => {
		await waitFor(() => expect([...document.querySelectorAll("[data-slot=lens-section]")].map((s) => s.getAttribute("data-section"))).toEqual(["agent:main", "agent:books", "agent:scout"]));
		await expect(document.querySelectorAll("[data-slot=conversation-group]")).toHaveLength(1);
		await expect(document.querySelectorAll("[data-slot=lens-list] [data-slot=sidebar-menu-badge] [data-agent]")).toHaveLength(0);
	},
};

/** Conversations in one list, the newest first: no section header, each row with its agent's avatar. */
export const LensAllOneList: Story = {
	...side,
	render: () => <Side conversations={MANY} view={{ scope: [], group: "none", filters: [] }} />,
	play: async () => {
		await waitFor(() => expect(document.querySelectorAll("[data-slot=lens-list] [data-slot=sidebar-menu-item][data-session]")).toHaveLength(11));
		await expect(document.querySelectorAll("[data-slot=lens-section][data-state]")).toHaveLength(0);
		await expect(document.querySelectorAll("[data-slot=lens-list] [data-slot=sidebar-menu-badge] [data-agent]")).toHaveLength(11);
	},
};

/** By time with Today folded: its rows are put away, the other days stay open. */
export const LensAllFolded: Story = {
	...side,
	render: () => <Side conversations={MANY} view={{ scope: [], filters: [] }} folded={["all:today"]} />,
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=lens-section][data-section=today]")).toHaveAttribute("data-state", "closed"));
		await expect(document.querySelector("[data-slot=lens-section][data-section=today] [data-session]")).toBeNull();
		await expect(document.querySelector("[data-slot=lens-section][data-section=pinned]")).toHaveAttribute("data-state", "open");
	},
};

/** Projects by folder: each project a section, its worktrees and their conversations inside. */
export const LensProjects: Story = {
	...side,
	render: () => <Side lens="projects" conversations={MANY} view={{ scope: [], filters: [] }} />,
	play: async () => {
		await waitFor(() => expect(document.querySelectorAll("[data-slot=lens-section][data-folder]")).toHaveLength(3));
		await expect(document.querySelector('[data-folder=""]')).toBeNull();
		await expect(document.querySelectorAll('[data-slot=lens-section][data-folder="/home/me/dev/pine"] [data-slot=worktree-line]')).toHaveLength(2);
	},
};

/** Projects by agent: each agent's projects in its section, as groups that fold. */
export const LensProjectsByAgent: Story = {
	...side,
	render: () => <Side lens="projects" conversations={MANY} view={{ scope: [], group: "agent", filters: [] }} />,
	play: async () => {
		await waitFor(() => expect([...document.querySelectorAll("[data-slot=lens-section]")].map((s) => s.getAttribute("data-section"))).toEqual(["agent:main", "agent:books", "agent:scout"]));
		await expect(document.querySelectorAll("[data-slot=project]")).toHaveLength(4);
	},
};

// What the Automations lens loads, answered here as the daemon would.
const SOURCES = [
	{ name: "inbox", scope: "global", type: "mail", trust: "untrusted", running: true, subscribers: ["main", "books"], topic: "inbox", last: { ts: Date.now() - 20_000, topic: "inbox" }, events: 12 },
	{ name: "scans", scope: "books", type: "folder", trust: "untrusted", running: false, error: "the folder is gone", subscribers: ["books"], topic: "scans", events: 0 },
];
const SCHEDULES = [{ name: "morning", scope: "global", when: "0 7 * * *", cron: "0 7 * * *", task: "Read my mail", next: Date.now() + 5 * HOUR, topic: "morning" }];
const ROUTES = [{ name: "invoices", on: ["inbox"], agent: "books", of: "books" }];
const LISTED: Record<string, unknown> = { "/sources": SOURCES, "/schedules": SCHEDULES, "/routes": ROUTES };

const automations = (group: "kind" | "agent" | "none"): Story => ({
	...side,
	beforeEach: () => {
		const call = window.pine.call;
		window.pine.call = async (_method, url) => (url in LISTED ? { ok: true, status: 200, data: LISTED[url] } : call(_method, url));
		return () => void (window.pine.call = call);
	},
	render: () => <Side lens="automations" conversations={MANY} view={{ scope: [], group, filters: [] }} />,
});

/** Automations by kind: sources, schedules, routes, then the conversations they woke. */
export const LensAutomations: Story = {
	...automations("kind"),
	play: async () => {
		await waitFor(() => expect([...document.querySelectorAll("[data-slot=lens-section]")].map((s) => s.getAttribute("data-section"))).toEqual(["source", "schedule", "route", "woke"]));
	},
};

/** Automations by agent: what is for all agents first, a source subscribed by two agents under each, "Recently woke" last. */
export const LensAutomationsByAgent: Story = {
	...automations("agent"),
	play: async () => {
		await waitFor(() => expect([...document.querySelectorAll("[data-slot=lens-section]")].map((s) => s.getAttribute("data-section"))).toEqual(["agent:all agents", "agent:main", "agent:books", "woke"]));
		await expect(document.querySelectorAll('[data-automation=source][data-name=inbox]')).toHaveLength(2);
	},
};

/** Automations in one list, without a header, "Recently woke" still last. */
export const LensAutomationsOneList: Story = {
	...automations("none"),
	play: async () => {
		await waitFor(() => expect([...document.querySelectorAll("[data-slot=lens-section]")].map((s) => s.getAttribute("data-section"))).toEqual(["all", "woke"]));
	},
};

/** Opens a lens's "+" and, with `sub`, the submenu of that item. */
const openAdd = async (userEvent: { click: (e: Element) => Promise<void>; hover: (e: Element) => Promise<void> }, sub?: string) => {
	await userEvent.click(await waitFor(() => document.querySelector("[data-actions=lens]")!));
	if (sub) await userEvent.hover(await waitFor(() => document.querySelector(`[data-lens-action=${sub}]`)!));
};

/** Conversations' "+" for several agents: each item a submenu of the agents, those at work first. */
export const AddConversations: Story = {
	...side,
	render: () => <Side conversations={MANY} working={["books:vat 2026"]} view={{ scope: [], filters: [] }} />,
	play: async ({ userEvent }) => {
		await openAdd(userEvent, "conversation");
		await waitFor(() => expect([...document.querySelectorAll("[role=menu] [role=menuitem][data-agent]")].map((a) => a.getAttribute("data-agent"))).toEqual(["books", "main", "scout"]));
	},
};

/** Conversations' "+" for one agent: both items act on it, the new conversation naming it. */
export const AddConversationsOneAgent: Story = {
	...side,
	render: () => <Side conversations={MANY} view={{ scope: ["books"], filters: [] }} />,
	play: async ({ userEvent }) => {
		await openAdd(userEvent);
		await waitFor(() => expect([...document.querySelectorAll("[data-lens-action]")].map((a) => a.getAttribute("data-agent"))).toEqual(["books", "books"]));
		await expect(document.querySelector("[data-lens-action=group]")).toHaveTextContent("New Group…");
	},
};

/** Projects' "+": open a folder with an agent, or a new conversation in one of the projects. */
export const AddProjects: Story = {
	...side,
	render: () => <Side lens="projects" conversations={MANY} view={{ scope: [], filters: [] }} />,
	play: async ({ userEvent }) => {
		await openAdd(userEvent, "in-project");
		await waitFor(() => expect(document.querySelectorAll("[role=menu] [data-folder]")).toHaveLength(3));
	},
};

/** Automations' "+": a source for all agents or one of them. */
export const AddAutomations: Story = {
	...automations("kind"),
	play: async ({ userEvent }) => {
		await openAdd(userEvent, "source");
		await waitFor(() => expect(document.querySelector("[role=menu] [role=menuitem][data-agent]")).toHaveAttribute("data-agent", "all agents"));
	},
};

/** Conversations when nothing was said yet: icon, foreground title, description, direct actions, and disabled Filter/Group-by. */
export const LensAllEmpty: Story = {
	...side,
	render: () => <Side conversations={{}} view={{ scope: [], filters: [] }} />,
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=lens-empty] [data-slot=empty-icon]")).not.toBeNull());
		await expect(document.querySelector("[data-slot=lens-empty] [data-empty-action=new-conversation]")).not.toBeNull();
		await expect(document.querySelector("[data-slot=lens-empty] [data-empty-action=open-agent]")).not.toBeNull();
		await expect(document.querySelector("[data-slot=filter-menu]")).toBeDisabled();
		await expect(document.querySelector("[data-slot=group-by-menu]")).toBeDisabled();
	},
};

/** Conversations when active filters match nothing: Filter stays enabled while Group-by is disabled, and Clear filters resets them. */
export const LensAllFilteredEmpty: Story = {
	...side,
	render: () => <Side conversations={MANY} view={{ scope: ["scout"], filters: ["pinned"] }} />,
	play: async ({ userEvent }) => {
		const clear = await waitFor(() => document.querySelector("[data-slot=lens-empty] [data-empty-action=clear-filters]")!);
		await expect(document.querySelector("[data-slot=filter-menu]")).toBeEnabled();
		await expect(document.querySelector("[data-slot=group-by-menu]")).toBeDisabled();
		await expect(document.querySelector("[data-slot=lens-empty] [data-empty-action=all-agents]")).not.toBeNull();
		await userEvent.click(clear);
		await waitFor(() => expect(store.lensViews.all.filters).toEqual([]));
	},
};

/** Projects when no conversation works in a folder yet: Open a folder directly from the empty state, toolbar menus disabled. */
export const LensProjectsEmpty: Story = {
	...side,
	render: () => <Side lens="projects" conversations={{ main: [said("main", 2)] }} view={{ scope: [], filters: [] }} />,
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=lens-empty] [data-empty-action=open-folder]")).not.toBeNull());
		await expect(document.querySelector("[data-slot=filter-menu]")).toBeDisabled();
		await expect(document.querySelector("[data-slot=group-by-menu]")).toBeDisabled();
	},
};

/** Automations when nothing runs by itself yet: one New automation menu button, toolbar menus disabled. */
export const LensAutomationsEmpty: Story = {
	...side,
	beforeEach: () => {
		const call = window.pine.call;
		const empty: Record<string, unknown> = { "/sources": [], "/schedules": [], "/routes": [] };
		window.pine.call = async (_method, url) => (url in empty ? { ok: true, status: 200, data: empty[url] } : call(_method, url));
		return () => void (window.pine.call = call);
	},
	render: () => <Side lens="automations" conversations={{}} view={{ scope: [], filters: [] }} />,
	play: async ({ userEvent }) => {
		const btn = await waitFor(() => document.querySelector("[data-slot=lens-empty] [data-empty-action=new-automation]")!);
		await expect(document.querySelector("[data-slot=filter-menu]")).toBeDisabled();
		await expect(document.querySelector("[data-slot=group-by-menu]")).toBeDisabled();
		await userEvent.click(btn);
		await waitFor(() => expect(document.querySelectorAll("[role=menu] [data-lens-action]")).toHaveLength(3));
	},
};

/** Automations when With errors finds no failing source: Filter stays enabled, Group-by is disabled, and Clear filters resets it. */
export const LensAutomationsFilteredEmpty: Story = {
	...side,
	beforeEach: () => {
		const call = window.pine.call;
		const okOnly: Record<string, unknown> = { "/sources": [SOURCES[0]], "/schedules": SCHEDULES, "/routes": ROUTES };
		window.pine.call = async (_method, url) => (url in okOnly ? { ok: true, status: 200, data: okOnly[url] } : call(_method, url));
		return () => void (window.pine.call = call);
	},
	render: () => <Side lens="automations" conversations={MANY} view={{ scope: [], filters: ["errors"] }} />,
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=lens-empty] [data-empty-action=clear-filters]")).not.toBeNull());
		await expect(document.querySelector("[data-slot=filter-menu]")).toBeEnabled();
		await expect(document.querySelector("[data-slot=group-by-menu]")).toBeDisabled();
	},
};

/** Folding sections or switching from a scrollable lens to an empty one hides the vertical scrollbar without breaking horizontal row truncation. */
export const SidebarScrollbarHidesOnShrink: Story = {
	...side,
	beforeEach: () => {
		const call = window.pine.call;
		const empty: Record<string, unknown> = { "/sources": [], "/schedules": [], "/routes": [] };
		window.pine.call = async (_method, url) => (url in empty ? { ok: true, status: 200, data: empty[url] } : call(_method, url));
		return () => void (window.pine.call = call);
	},
	render: () => (
		<Side
			conversations={{
				...MANY,
				main: [...MANY.main, said("a conversation whose title is far too long to fit inside the sidebar without truncating", 4)],
			}}
			view={{ scope: [], filters: [] }}
		/>
	),
	play: async ({ userEvent }) => {
		const viewport = await waitFor(() => document.querySelector<HTMLElement>("[data-slot=sidebar-content] [data-slot=scroll-area-viewport]")!);
		const scrollbar = () => document.querySelector("[data-slot=sidebar-content] [data-slot=scroll-area-scrollbar][data-orientation=vertical]");
		await waitFor(() => expect(scrollbar()).not.toBeNull());
		await expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
		// A long title truncates inside the sidebar rather than widening the viewport.
		await expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth);

		// Folding every section shrinks content below viewport height and hides the scrollbar.
		for (const trigger of [...document.querySelectorAll("[data-slot=lens-section][data-state=open] [aria-expanded]")]) {
			await userEvent.click(trigger);
		}
		await waitFor(() => expect(viewport.scrollHeight).toBeLessThanOrEqual(viewport.clientHeight));
		await waitFor(() => expect(scrollbar()).toBeNull());

		// Unfolding restores scrolling, Projects is scrollable too, and switching to empty Automations hides the scrollbar again.
		for (const trigger of [...document.querySelectorAll("[data-slot=lens-section][data-state=closed] [aria-expanded]")]) {
			await userEvent.click(trigger);
		}
		await waitFor(() => expect(scrollbar()).not.toBeNull());
		await userEvent.click(document.querySelector("[data-slot=lens-bar] [data-lens=projects]")!);
		await waitFor(() => expect(document.querySelector("[data-slot=lens-list][data-lens=projects]")).not.toBeNull());
		await waitFor(() => expect(scrollbar()).not.toBeNull());
		await expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth);
		await userEvent.click(document.querySelector("[data-slot=lens-bar] [data-lens=automations]")!);
		await waitFor(() => expect(document.querySelector("[data-slot=lens-empty]")).not.toBeNull());
		await waitFor(() => expect(viewport.scrollHeight).toBeLessThanOrEqual(viewport.clientHeight));
		await waitFor(() => expect(scrollbar()).toBeNull());
	},
};

/** A conversation's row in the side bar while the conversations load. */
export const ConversationRowSkeleton: Story = {
	args: { local: true },
	play: async () => {},
	render: () => (
		<SidebarProvider className="min-h-0 w-64">
			<SidebarMenu>
				<ConversationRow skeleton />
			</SidebarMenu>
		</SidebarProvider>
	),
};

/** The shown agent's conversations in the side bar while they load. */
export const AgentConversationsSkeleton: Story = {
	args: { local: true },
	play: async () => {},
	render: () => (
		<SidebarProvider className="min-h-0 w-64">
			<AgentConversations skeleton />
		</SidebarProvider>
	),
};
