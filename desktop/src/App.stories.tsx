import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";
import { useEffect } from "react";
import { SidebarFooter, SidebarMenu, SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import type { AgentInfo, Conversation, GroupList } from "./api.ts";
import type { Lens } from "./lenses.ts";
import { AgentConversations, ConversationRow, Machines, Sidebar, TitleBar } from "./App.tsx";
import { defaultLensFilters, type LensFilters, store, Tab } from "./model.ts";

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
		const { local, service, prefs, connected, agents, conversations, groups, busy, folded, titled, openHosts, sidebar, sidebarAgent, lens, lensFilters, lensPins } = store;
		return () => void Object.assign(store, { local, service, prefs, connected, agents, conversations, groups, busy, folded, titled, openHosts, sidebar, sidebarAgent, lens, lensFilters, lensPins });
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

// The side bar itself, with agents as the daemon would list them. It shows one agent at a time, the one its
// switcher names, with that agent's groups and conversations under it.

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

function Side({ conversations, working = [], shown = "main", groups, lens = "agents", filters }: { conversations: Record<string, Conversation[]>; working?: string[]; shown?: string; groups?: Record<string, GroupList>; lens?: Lens; filters?: Partial<LensFilters> }) {
	store.local = true;
	store.service = { status: "ready", mode: "started here", started: true, home: "~/.pine", version: "0.23.0" } as typeof store.service;
	store.connected = true;
	store.agents = AGENTS;
	// Every agent's conversations are loaded, and what was said: no skeleton here.
	store.conversations = new Map(AGENTS.map((a) => [a.id, conversations[a.id] ?? []]));
	store.titled = true;
	store.groups = new Map(Object.entries(groups ?? { books: { order: "recent", groups: conversations.books?.some((c) => c.group) ? [{ name: "Taxes", conversations: 2 }] : [] } }));
	store.busy = new Map(working.map((key) => [key, new Set([1])]));
	store.folded = new Set();
	store.sidebarAgent = shown;
	store.lens = lens;
	store.lensFilters = { ...defaultLensFilters(), ...filters };
	store.lensPins = new Set();
	return (
		<SidebarProvider className="h-140 min-h-0 w-72 rounded-lg border bg-sidebar">
			<Opened />
			<Sidebar />
		</SidebarProvider>
	);
}

const side = { args: { local: true }, parameters: { layout: "centered" } } as const;

/** The main agent, with one conversation: the switcher names it, and says that another agent is at work. */
export const OneAgentShown: Story = {
	...side,
	render: () => <Side conversations={{ main: [said("main", 2)], scout: [said("main", 0)] }} working={["scout:main"]} />,
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=agent-switcher]")).toHaveAttribute("data-agent", "main"));
		await expect(document.querySelector("[data-slot=agent-switcher]")).toHaveAttribute("data-standing", "working");
		await expect(document.querySelectorAll("[data-slot=sidebar-agent-conversations] [data-slot=sidebar-menu-item][data-session]")).toHaveLength(1);
	},
};

/** An agent with a group of conversations and others in none, one of them at work: only that agent's conversations are listed. */
export const AgentWithGroups: Story = {
	...side,
	render: () => (
		<Side
			shown="books"
			conversations={{
				main: [said("main", 2), said("release notes", 5), said("the okapi invoice", 30, { pinned: true })],
				scout: [said("main", 1)],
				books: [said("main", 50), said("vat 2026", 3, { group: "Taxes" }), said("receipts", 26, { group: "Taxes" }), said("payroll", 8)],
			}}
			working={["books:vat 2026"]}
		/>
	),
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=agent-switcher]")).toHaveAttribute("data-agent", "books"));
		await expect(document.querySelectorAll("[data-slot=conversation-group]")).toHaveLength(1);
		await expect(document.querySelectorAll("[data-slot=sidebar-menu-button][data-agent]:not([data-agent=books])")).toHaveLength(0);
	},
};

/** The switcher open: every agent with what it calls for, the shown one's actions, and New agent. */
export const SwitcherOpen: Story = {
	...side,
	render: () => <Side conversations={{ main: [said("main", 2)], scout: [said("main", 0)], books: [said("main", 50)] }} working={["scout:main"]} />,
	play: async ({ userEvent }) => {
		await userEvent.click(await within(document.body).findByRole("button", { name: /switch to another agent/ }));
		await waitFor(() => expect(document.querySelectorAll("[data-slot=agent-option]")).toHaveLength(3));
		await expect(document.querySelector("[data-slot=agent-option][data-agent=scout]")).toHaveAttribute("data-standing", "working");
		await expect(document.querySelector("[data-agent-action=remove]")).toBeNull();
	},
};

/** The head of the list of conversations, its `+` open: a new conversation, one in a folder, a group, and the order. */
export const ConversationsActionsOpen: Story = {
	...side,
	render: () => <Side shown="books" conversations={{ main: [said("main", 2)], books: [said("main", 50), said("vat 2026", 3, { group: "Taxes" }), said("payroll", 8)] }} />,
	play: async ({ userEvent }) => {
		await userEvent.click(await within(document.body).findByRole("button", { name: /Conversations with books/ }));
		await waitFor(() => expect(document.querySelector("[data-agent-action=recent]")).toHaveAttribute("aria-checked", "true"));
		await expect(document.querySelectorAll("[data-agent-action=new], [data-agent-action=folder], [data-agent-action=group]")).toHaveLength(3);
	},
};

export const CustomOrder: Story = {
	...side,
	render: () => (
		<Side
			shown="books"
			conversations={{
				main: [said("main", 2)],
				books: [said("main", 50), said("payroll", 40, { pinned: true }), said("vat 2026", 3, { group: "Taxes" }), said("receipts", 26, { group: "Taxes" }), said("invoices", 1), said("old ledger", 80, { group: "Archive" })],
			}}
			groups={{
				books: {
					order: "manual",
					layout: [{ session: "payroll" }, { group: "Taxes" }, { session: "invoices" }, { group: "Archive" }],
					groups: [
						{ name: "Taxes", conversations: 2, sessions: ["receipts", "vat 2026"] },
						{ name: "Archive", conversations: 1, sessions: ["old ledger"] },
					],
				},
			}}
		/>
	),
};

const MANY = {
	main: [said("main", 2), said("release notes", 5, { folder: "/home/me/dev/pine" }), said("lens switcher", 1, { folder: "/home/me/dev/pine", worktree: tree("lens-proto", "/home/me/dev/pine") }), said("the okapi invoice", 30, { pinned: true })],
	scout: [said("main", 1), said("manifest v3 perms", 28, { folder: "/home/me/dev/zen-ext", worktree: tree("mv3-perms", "/home/me/dev/zen-ext") }), said("tauri spike", 400, { folder: "/home/me/dev/pine", worktree: tree("tauri-spike", "/home/me/dev/pine") })],
	books: [said("main", 50), said("vat 2026", 3, { group: "Taxes" }), said("receipts", 26, { group: "Taxes" }), said("payroll", 8, { folder: "/home/me/Documents/finance" })],
};

export const LensAll: Story = {
	...side,
	render: () => <Side lens="all" conversations={MANY} working={["books:vat 2026"]} />,
	play: async () => {
		await waitFor(() => expect(document.querySelector("[data-slot=lens-section][data-section=pinned]")).not.toBeNull());
		await expect(document.querySelectorAll("[data-slot=lens-list] [data-slot=sidebar-menu-item][data-session]")).toHaveLength(11);
		await expect(document.querySelectorAll("[data-slot=lens-chips] [data-chip]")).toHaveLength(3);
		await expect(document.querySelector("[data-slot=agent-switcher]")).toBeNull();
	},
};

export const LensAllWorking: Story = {
	...side,
	render: () => <Side lens="all" conversations={MANY} working={["books:vat 2026"]} filters={{ all: { unread: false, working: true, pinned: false } }} />,
	play: async () => {
		await waitFor(() => expect(document.querySelectorAll("[data-slot=lens-list] [data-slot=sidebar-menu-item][data-session]")).toHaveLength(1));
		await expect(document.querySelector("[data-slot=lens-chips] [data-chip=working]")).toHaveAttribute("aria-pressed", "true");
	},
};

export const LensProjects: Story = {
	...side,
	render: () => <Side lens="projects" conversations={MANY} />,
	play: async () => {
		await waitFor(() => expect(document.querySelectorAll("[data-slot=project]")).toHaveLength(3));
		await expect(document.querySelector('[data-slot=project][data-folder=""]')).toBeNull();
		await expect(document.querySelectorAll('[data-slot=project][data-folder="/home/me/dev/pine"] [data-slot=worktree-line]')).toHaveLength(2);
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
