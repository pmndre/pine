import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar";
import type { AgentInfo, Conversation } from "../api.ts";
import { type Entry, freshLensViews } from "../lenses.ts";
import { store, useModel } from "../model.ts";
import { DropMark, EntryRows } from "./rows.tsx";

// Conversation rows as a lens lists them: what each calls for or is (status, star, branch, conversation), its title on
// one line, and at the end how long ago it was used and its agent's avatar, flush with the right edge.

const agent = (id: string, color?: string): AgentInfo => ({ id, color, main: id === "main", description: "", workspace: `/home/agents/${id}`, model: "claude-sonnet", mode: "safe", thinking: "medium", delegates: [] });
const AGENTS = [agent("main"), agent("scout", "#e0805a"), agent("books", "#3aa675")];
const MINUTE = 60_000;
const DAY = 86_400_000;
const said = (session: string, ago: number, more: Partial<Conversation> = {}): Conversation => ({ session, tasks: 4, last: Date.now() - ago, pinned: false, open: false, ...more });

const ENTRIES: Entry[] = [
	{ agent: "scout", c: said("just asked", 20_000) },
	{ agent: "books", c: said("vat 2026", 7 * MINUTE) },
	{ agent: "main", c: said("a conversation whose title is far too long to fit on one line", 5 * 60 * MINUTE, { pinned: true }) },
	{ agent: "scout", c: said("manifest v3 perms", 3 * DAY, { folder: "/home/me/dev/zen-ext", worktree: { branch: "pine/mv3-perms", base: "main", path: "/home/me/dev/zen-ext/.pine/worktrees/mv3-perms", repo: "/home/me/dev/zen-ext" } }) },
	{ agent: "books", c: said("the okapi invoice", 400 * DAY) },
	{ agent: "main", c: { session: "not said yet", tasks: 0, last: Date.now(), pinned: false, open: true } },
	{ agent: "main", c: { session: "main", tasks: 0, last: 0, pinned: false, open: false } },
];

function Rows() {
	useModel(store);
	return (
		<SidebarProvider className="min-h-0 w-64 flex-col p-2">
			<EntryRows label="Conversations" entries={ENTRIES} />
		</SidebarProvider>
	);
}

const meta = {
	title: "Sidebar/Rows",
	component: Rows,
	parameters: { layout: "centered" },
	beforeEach: () => {
		const { agents, titled, scope, lens, lensViews, busy } = store;
		store.agents = AGENTS;
		store.titled = true;
		store.scope = [];
		store.lens = "all";
		store.lensViews = { ...freshLensViews(), all: { group: "time", filters: [] } };
		store.busy = new Map([["books:vat 2026", new Set([1])]]);
		return () => void Object.assign(store, { agents, titled, scope, lens, lensViews, busy });
	},
} satisfies Meta<typeof Rows>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Several agents in one list: each row ends with its time ("now", minutes, hours, days, an old day) and its agent's avatar flush with the right edge; unused rows carry no time slot. */
export const WithAgents: Story = {
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll("[data-slot=sidebar-menu-badge] [data-agent]")).toHaveLength(ENTRIES.length));
		const items = [...canvasElement.querySelectorAll("[data-slot=sidebar-menu-item]")];
		const avatars = [...canvasElement.querySelectorAll("[data-slot=sidebar-menu-badge] [data-agent]")];
		const times = [...canvasElement.querySelectorAll("[data-slot=row-time]")];
		await expect(times).toHaveLength(ENTRIES.filter((e) => e.c.tasks > 0).length);
		// Every avatar stands in one column flush against the row's right edge, centered on the More button's icon, with any time immediately to its left.
		const avatarRights = avatars.map((a) => Math.round(a.getBoundingClientRect().right));
		await expect(new Set(avatarRights).size).toBe(1);
		const rowRight = Math.round(items[0]!.getBoundingClientRect().right);
		await expect(rowRight - avatarRights[0]!).toBeLessThanOrEqual(12);
		for (const item of items) {
			const titleRect = item.querySelector("[data-sidebar=menu-button] > span:last-child")!.getBoundingClientRect();
			const avatarRect = item.querySelector("[data-slot=sidebar-menu-badge] [data-agent]")!.getBoundingClientRect();
			const actionEl = item.querySelector("[data-sidebar=menu-action]");
			if (actionEl) {
				const actionRect = actionEl.getBoundingClientRect();
				await expect(Math.round((avatarRect.left + avatarRect.right) / 2)).toBe(Math.round((actionRect.left + actionRect.right) / 2));
				await expect(Math.round((avatarRect.top + avatarRect.bottom) / 2)).toBe(Math.round((actionRect.top + actionRect.bottom) / 2));
			}
			const timeEl = item.querySelector("[data-slot=row-time]");
			if (timeEl) {
				const timeRect = timeEl.getBoundingClientRect();
				await expect(titleRect.right).toBeLessThanOrEqual(timeRect.left);
				await expect(timeRect.right).toBeLessThanOrEqual(avatarRect.left);
			} else {
				await expect(titleRect.right).toBeLessThanOrEqual(avatarRect.left);
			}
		}
	},
};

export const DropLines: Story = {
	render: () => (
		<SidebarProvider className="min-h-0 w-64 flex-col p-2">
			<SidebarMenu>
				<SidebarMenuItem><SidebarMenuButton>Taxes</SidebarMenuButton></SidebarMenuItem>
				<SidebarMenuItem><SidebarMenuButton className="pl-8">vat 2026</SidebarMenuButton><DropMark line={{ key: "", edge: "bottom", depth: 1 }} /></SidebarMenuItem>
				<SidebarMenuItem><SidebarMenuButton>the okapi invoice</SidebarMenuButton><DropMark line={{ key: "", edge: "top", depth: 0 }} /></SidebarMenuItem>
			</SidebarMenu>
		</SidebarProvider>
	),
	play: async ({ canvasElement }) => {
		const lines = [...canvasElement.querySelectorAll("[data-slot=drop-line]")].map((l) => l.getBoundingClientRect());
		await expect(lines).toHaveLength(2);
		await expect(lines[0].left).toBeGreaterThan(lines[1].left);
	},
};

/** One agent in scope: the rows do not repeat it, and the times stand flush with the right edge. */
export const OneAgent: Story = {
	beforeEach: () => {
		store.scope = ["main"];
		store.lensViews = { ...freshLensViews(), all: { group: "time", filters: [] } };
	},
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll("[data-slot=row-time]")).toHaveLength(ENTRIES.filter((e) => e.c.tasks > 0).length));
		await expect(canvasElement.querySelectorAll("[data-slot=sidebar-menu-badge] [data-agent]")).toHaveLength(0);
		const times = [...canvasElement.querySelectorAll("[data-slot=row-time]")];
		const timeRights = times.map((t) => Math.round(t.getBoundingClientRect().right));
		await expect(new Set(timeRights).size).toBe(1);
		const rowRight = Math.round(canvasElement.querySelector("[data-slot=sidebar-menu-item]")!.getBoundingClientRect().right);
		await expect(rowRight - timeRights[0]!).toBeLessThanOrEqual(12);
	},
};
