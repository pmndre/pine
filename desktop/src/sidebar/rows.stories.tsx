import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";
import { SidebarProvider } from "@/components/ui/sidebar";
import type { AgentInfo, Conversation } from "../api.ts";
import { type Entry, freshLensViews } from "../lenses.ts";
import { store, useModel } from "../model.ts";
import { EntryRows } from "./rows.tsx";

// Conversation rows as a lens lists them: what each calls for or is (status, star, branch, conversation), its title on
// one line, and at the end its agent's avatar and how long ago it was used, in columns that line up.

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
		const { agents, titled, lens, lensViews, busy } = store;
		store.agents = AGENTS;
		store.titled = true;
		store.lens = "all";
		store.lensViews = { ...freshLensViews(), all: { scope: [], group: "time", filters: [] } };
		store.busy = new Map([["books:vat 2026", new Set([1])]]);
		return () => void Object.assign(store, { agents, titled, lens, lensViews, busy });
	},
} satisfies Meta<typeof Rows>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Several agents in one list: each row ends with its agent's avatar and its time ("now", minutes, hours, days, an old day), one with none. */
export const WithAgents: Story = {
	play: async ({ canvasElement }) => {
		const times = [...canvasElement.querySelectorAll("[data-slot=row-time]")];
		await waitFor(() => expect(times).toHaveLength(ENTRIES.length));
		await expect(canvasElement.querySelectorAll("[data-slot=sidebar-menu-badge] [data-agent]")).toHaveLength(ENTRIES.length);
		// A row that was never used keeps the time's column, empty.
		await expect(times.filter((t) => !t.textContent)).toHaveLength(1);
	},
};

/** One agent in scope: the rows do not repeat it, and the times stay in their column. */
export const OneAgent: Story = {
	beforeEach: () => void (store.lensViews = { ...freshLensViews(), all: { scope: ["main"], group: "time", filters: [] } }),
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll("[data-slot=row-time]")).toHaveLength(ENTRIES.length));
		await expect(canvasElement.querySelectorAll("[data-slot=sidebar-menu-badge] [data-agent]")).toHaveLength(0);
	},
};
