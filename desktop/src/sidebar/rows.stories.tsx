import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";
import { SidebarProvider } from "@/components/ui/sidebar";
import type { AgentInfo, Conversation } from "../api.ts";
import { type Entry, freshLensViews } from "../lenses.ts";
import { store, useModel } from "../model.ts";
import { EntryRows, InFolder } from "./rows.tsx";

// Conversation rows as a lens lists them: what each calls for or is (status, star, branch, conversation), its title on
// one line, and at the end how long ago it was used and its agent's avatar, flush with the right edge.

const agent = (id: string, color?: string): AgentInfo => ({ id, color, main: id === "main", description: "", workspace: `/home/agents/${id}`, model: "claude-sonnet", mode: "safe", thinking: "medium", delegates: [] });
const AGENTS = [agent("main"), agent("scout", "#e0805a"), agent("books", "#3aa675")];
const MINUTE = 60_000;
const DAY = 86_400_000;
const said = (session: string, ago: number, more: Partial<Conversation> = {}): Conversation => ({ session, tasks: 4, last: Date.now() - ago, pinned: false, open: false, ...more });

const ENTRIES: Entry[] = [
	{ agent: "scout", c: said("just asked", 20_000, { preview: "Checked the changelog and flagged two breaking API changes" }) },
	{ agent: "books", c: said("vat 2026", 7 * MINUTE, { preview: "Reconciled Q1 receipts against the draft VAT return" }) },
	{ agent: "main", c: said("a conversation whose title is far too long to fit on one line", 46 * MINUTE, { pinned: true, folder: "/home/me/dev/zen-ext", worktree: { branch: "pine/long-title", base: "main", path: "/home/me/dev/zen-ext/.pine/worktrees/long-title", repo: "/home/me/dev/zen-ext" } }) },
	{ agent: "scout", c: said("manifest v3 perms", 3 * DAY, { folder: "/home/me/dev/zen-ext", worktree: { branch: "pine/mv3-perms", base: "main", path: "/home/me/dev/zen-ext/.pine/worktrees/mv3-perms", repo: "/home/me/dev/zen-ext" }, preview: "Trimmed host_permissions down to activeTab and storage" }) },
	{ agent: "books", c: said("the okapi invoice", 400 * DAY, { preview: "Sent the revised PDF invoice with the corrected VAT number" }) },
	{ agent: "main", c: { session: "not said yet", tasks: 0, last: Date.now(), pinned: false, open: true } },
	{ agent: "main", c: { session: "main", tasks: 0, last: 0, pinned: false, open: false } },
];

function conversationsOf(entries: Entry[]): Map<string, Conversation[]> {
	const map = new Map<string, Conversation[]>();
	for (const { agent, c } of entries) {
		const list = map.get(agent) ?? [];
		list.push(c);
		map.set(agent, list);
	}
	return map;
}

function Rows({ width, entries = ENTRIES, inFolder = false, showAgent }: { width?: number; entries?: Entry[]; inFolder?: boolean; showAgent?: boolean }) {
	useModel(store);
	const list = <EntryRows label="Conversations" entries={entries} showAgent={showAgent} />;
	return (
		<SidebarProvider className={width ? "min-h-0 flex-col p-2" : "min-h-0 w-64 flex-col p-2"} style={width ? { width } : undefined}>
			{inFolder ? <InFolder value={true}>{list}</InFolder> : list}
		</SidebarProvider>
	);
}

const meta = {
	title: "Sidebar/Rows",
	component: Rows,
	parameters: { layout: "centered" },
	beforeEach: () => {
		const { agents, conversations, titled, scope, lens, lensViews, busy, busySince, subtasks, gitFolders, gitWorktrees, previews, prefs } = store;
		store.agents = AGENTS;
		store.conversations = conversationsOf(ENTRIES);
		store.titled = true;
		store.scope = [];
		store.lens = "all";
		store.lensViews = { ...freshLensViews(), all: { group: ["time"], filters: [] } };
		store.busy = new Map([["books:vat 2026", new Set([1])]]);
		store.busySince = new Map();
		store.subtasks = new Map();
		store.gitFolders = new Map();
		store.gitWorktrees = new Map();
		store.previews = new Map();
		store.prefs = { ...prefs, sidebarRows: "compact" };
		return () => void Object.assign(store, { agents, conversations, titled, scope, lens, lensViews, busy, busySince, subtasks, gitFolders, gitWorktrees, previews, prefs });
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

/** One agent in scope: the rows do not repeat it, and the times stand flush with the right edge. */
export const OneAgent: Story = {
	beforeEach: () => {
		store.scope = ["main"];
		store.lensViews = { ...freshLensViews(), all: { group: ["time"], filters: [] } };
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

const GIT_STATUS_ENTRIES: Entry[] = ENTRIES.map((e) =>
	e.c.session === "vat 2026"
		? { ...e, c: { ...e.c, folder: "/home/me/dev/zen-ext", worktree: { branch: "pine/vat-2026", base: "main", path: "/home/me/dev/zen-ext/.pine/worktrees/vat-2026", repo: "/home/me/dev/zen-ext" } } }
		: e,
);

/** Worktree rows with inline ahead/behind and +added/−removed git status plus a live turn elapsed timer: idle rows align in one column while running rows widen right padding cleanly with zero overlap. */
export const WithGitStatus: Story = {
	args: { entries: GIT_STATUS_ENTRIES },
	beforeEach: () => {
		store.scope = ["scout"];
		store.lensViews = { ...freshLensViews(), all: { group: ["folder"], filters: [] } };
		store.busy = new Map([["scout:manifest v3 perms", new Set([7])]]);
		store.busySince = new Map([["scout:manifest v3 perms", Date.now() - 84_000]]);
		store.gitWorktrees = new Map([
			["books:vat 2026", { branch: "pine/vat-2026", base: "main", ahead: 1, behind: 0, dirty: 0, added: 42, removed: 9 }],
			["main:a conversation whose title is far too long to fit on one line", { branch: "pine/long-title", base: "main", ahead: 0, behind: 0, dirty: 0, merged: true }],
			["scout:manifest v3 perms", { branch: "pine/mv3-perms", base: "main", ahead: 3, behind: 1, dirty: 45, added: 214, removed: 1820 }],
		]);
	},
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll("[data-slot=row-git]")).toHaveLength(3));
		const gitEls = [...canvasElement.querySelectorAll("[data-slot=row-git]")];
		await expect(gitEls.some((el) => el.textContent?.includes("+214") && el.textContent?.includes("−1.8k"))).toBe(true);
		// Idle worktree rows align their right edge to the exact same vertical column regardless of timestamp width ("7m" vs "46m").
		const idleGitEls = gitEls.filter((el) => !el.closest("[data-slot=sidebar-menu-item]")?.querySelector("[data-slot=row-time][data-running]"));
		const runningGitEls = gitEls.filter((el) => Boolean(el.closest("[data-slot=sidebar-menu-item]")?.querySelector("[data-slot=row-time][data-running]")));
		await expect(idleGitEls).toHaveLength(2);
		await expect(runningGitEls).toHaveLength(1);
		const idleGitRights = idleGitEls.map((el) => Math.round(el.getBoundingClientRect().right));
		await expect(new Set(idleGitRights).size).toBe(1);
		// Running rows widen right padding so git status never overlaps the live elapsed timer.
		for (const gitEl of gitEls) {
			const row = gitEl.closest("[data-slot=sidebar-menu-item]")!;
			const titleRect = row.querySelector("[data-slot=row-title]")!.getBoundingClientRect();
			const gitRect = gitEl.getBoundingClientRect();
			const timeRect = row.querySelector("[data-slot=row-time]")!.getBoundingClientRect();
			await expect(titleRect.right).toBeLessThanOrEqual(gitRect.left);
			await expect(gitRect.right).toBeLessThanOrEqual(timeRect.left);
		}
	},
};

/** Worktree rows with PR `#number`, CI dot, stack `index/size`, and merged PR replacement aligned beside the time column at 320px. */
export const WithPrAndStack: Story = {
	args: { width: 320 },
	beforeEach: () => {
		store.scope = ["scout"];
		store.lensViews = { ...freshLensViews(), all: { group: ["folder"], filters: [] } };
		store.busy = new Map([["scout:manifest v3 perms", new Set([7])]]);
		store.busySince = new Map([["scout:manifest v3 perms", Date.now() - 84_000]]);
		store.gitWorktrees = new Map([
			["main:a conversation whose title is far too long to fit on one line", { branch: "pine/long-title", base: "main", ahead: 0, behind: 4, dirty: 0, merged: true, pr: { number: 19, state: "merged", url: "https://github.com/org/zen-ext/pull/19", ci: "pass" } }],
			["scout:manifest v3 perms", { branch: "pine/mv3-perms", base: "pine/mv3-base", ahead: 3, behind: 1, dirty: 0, added: 214, removed: 1820, pr: { number: 24, state: "open", url: "https://github.com/org/zen-ext/pull/24", ci: "fail" }, stack: { index: 2, size: 3, root: "main", parent: "pine/mv3-base" } }],
		]);
	},
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll("[data-slot=row-git]")).toHaveLength(2));
		const gitEls = [...canvasElement.querySelectorAll("[data-slot=row-git]")];
		const mergedEl = gitEls[0]!;
		await expect(mergedEl.textContent).toContain("#19");
		await expect(mergedEl.textContent).not.toContain("merged");
		await expect(mergedEl.textContent).not.toContain("↓4");
		await expect(mergedEl.querySelector("[data-slot=git-ci]")).not.toBeNull();
		const activeEl = gitEls[1]!;
		await expect(activeEl.textContent).toContain("#24");
		await expect(activeEl.textContent).toContain("2/3");
		await expect(activeEl.textContent).toContain("↓1");
		await expect(getComputedStyle(activeEl.querySelector("[data-slot=git-diff]")!).display).toBe("none");
		await expect(activeEl.querySelector("[data-slot=git-ci]")).not.toBeNull();
		const idleGitRights = gitEls
			.filter((el) => !el.closest("[data-slot=sidebar-menu-item]")?.querySelector("[data-slot=row-time][data-running]"))
			.map((el) => Math.round(el.getBoundingClientRect().right));
		await expect(new Set(idleGitRights).size).toBe(1);
		for (const gitEl of gitEls) {
			const row = gitEl.closest("[data-slot=sidebar-menu-item]")!;
			const titleRect = row.querySelector("[data-slot=row-title]")!.getBoundingClientRect();
			const gitRect = gitEl.getBoundingClientRect();
			const timeRect = row.querySelector("[data-slot=row-time]")!.getBoundingClientRect();
			await expect(titleRect.right).toBeLessThanOrEqual(gitRect.left);
			await expect(gitRect.right).toBeLessThanOrEqual(timeRect.left);
		}
	},
};

/** At 256px (`w-64`, 240px row), deferred diff (`@[340px]`) stays hidden when PR/stack is present while stack `index/size` (`@[232px]`) and `#number` (`@[212px]`) stay visible without starving `row-title`. */
export const WithPrAndStackDeferredDiff: Story = {
	beforeEach: () => {
		store.scope = ["scout"];
		store.lensViews = { ...freshLensViews(), all: { group: ["folder"], filters: [] } };
		store.gitWorktrees = new Map([
			["scout:manifest v3 perms", { branch: "pine/mv3-perms", base: "pine/mv3-base", ahead: 2, behind: 0, dirty: 0, added: 214, removed: 1820, pr: { number: 24, state: "open", url: "https://github.com/org/zen-ext/pull/24", ci: "pending" }, stack: { index: 2, size: 3, root: "main", parent: "pine/mv3-base" } }],
		]);
	},
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll("[data-slot=row-git]")).toHaveLength(1));
		const gitEl = canvasElement.querySelector("[data-slot=row-git]")!;
		await expect(getComputedStyle(gitEl.querySelector("[data-slot=git-diff]")!).display).toBe("none");
		await expect(getComputedStyle(gitEl.querySelector("[data-slot=git-stack]")!).display).not.toBe("none");
		await expect(getComputedStyle(gitEl.querySelector("[data-slot=git-pr]")!).display).not.toBe("none");
	},
};

/** Running sub-agents and one-off delegated tasks appear indented directly beneath their parent conversation while active. */
export const WithSubtasks: Story = {
	beforeEach: () => {
		store.scope = ["books"];
		store.lensViews = { ...freshLensViews(), all: { group: ["time"], filters: [] } };
		store.busy = new Map([["books:vat 2026", new Set([1])]]);
		store.busySince = new Map([["books:vat 2026", Date.now() - 42_000]]);
		store.subtasks = new Map([
			[10, { task: 10, agent: "books", kind: "subagent", label: "reconcile Q1 receipts", started: Date.now() - 18_000, origin: { agent: "books", session: "vat 2026" } }],
			[11, { task: 11, agent: "scout", kind: "delegate", label: "check VAT filing deadline", started: Date.now() - 9_000, origin: { agent: "books", session: "vat 2026" } }],
		]);
	},
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll("[data-subtask][data-slot=sidebar-menu-item]")).toHaveLength(2));
		const parent = canvasElement.querySelector<HTMLElement>('[data-slot=sidebar-menu-item][data-agent="books"][data-session="vat 2026"]')!;
		const sub1 = canvasElement.querySelector<HTMLElement>('[data-slot=sidebar-menu-item][data-subtask="10"]')!;
		const sub2 = canvasElement.querySelector<HTMLElement>('[data-slot=sidebar-menu-item][data-subtask="11"]')!;
		await expect(parent.nextElementSibling).toBe(sub1);
		await expect(sub1.nextElementSibling).toBe(sub2);
		await expect(sub2.textContent).toContain("scout · check VAT filing deadline");
		// First subtask keeps a straight vertical rail; last subtask closes with the compact curved tail.
		await expect(sub1.className).toContain("border-l");
		await expect(sub1.className).not.toContain("before:rounded-bl-");
		await expect(sub2.className).toContain("before:rounded-bl-");
		await expect(sub2.className).toContain("before:bottom-3.5");
	},
};

const LONG_TIMER_ENTRIES: Entry[] = [
	{ agent: "scout", c: said("compact timer alignment fix", 4 * MINUTE, { folder: "/home/me/dev/zen-ext", worktree: { branch: "pine/timer-fix", base: "main", path: "/home/me/dev/zen-ext/.pine/worktrees/timer-fix", repo: "/home/me/dev/zen-ext" } }) },
	{ agent: "books", c: said("overnight migration sweep", 12 * 60 * MINUTE, { folder: "/home/me/dev/zen-ext", worktree: { branch: "pine/overnight-sweep", base: "main", path: "/home/me/dev/zen-ext/.pine/worktrees/overnight-sweep", repo: "/home/me/dev/zen-ext" } }) },
];

/** Compact 1-line rows with wide `MM:SS` (`40:57`) and `XXh YYm` (`12h 34m`) live timers beside dirty `+1.2k −85` git chips, both with and without agent avatars and zero overlap. */
export const CompactLongTimers: Story = {
	beforeEach: () => {
		store.prefs = { ...store.prefs, sidebarRows: "compact" };
		store.busy = new Map([
			["scout:compact timer alignment fix", new Set([1])],
			["books:overnight migration sweep", new Set([2])],
		]);
		store.busySince = new Map([
			["scout:compact timer alignment fix", Date.now() - 2_457_000],
			["books:overnight migration sweep", Date.now() - 45_240_000],
		]);
		store.gitWorktrees = new Map([
			["scout:compact timer alignment fix", { branch: "pine/timer-fix", base: "main", ahead: 4, behind: 0, dirty: 5, added: 1200, removed: 85 }],
			["books:overnight migration sweep", { branch: "pine/overnight-sweep", base: "main", ahead: 8, behind: 0, dirty: 3, added: 1200, removed: 85 }],
		]);
	},
	render: () => {
		useModel(store);
		return (
			<SidebarProvider className="min-h-0 flex-col gap-3 p-2" style={{ width: 320 }}>
				<EntryRows label="Without agent avatar" entries={LONG_TIMER_ENTRIES} showAgent={false} />
				<EntryRows label="With agent avatar" entries={LONG_TIMER_ENTRIES} showAgent={true} />
			</SidebarProvider>
		);
	},
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll("[data-slot=row-git]")).toHaveLength(4));
		const gitEls = [...canvasElement.querySelectorAll("[data-slot=row-git]")];
		for (const gitEl of gitEls) {
			const row = gitEl.closest("[data-slot=sidebar-menu-item]")!;
			await expect(gitEl.textContent).toContain("+1.2k");
			await expect(gitEl.textContent).toContain("−85");
			await expect(gitEl.querySelector("[data-slot=git-dirty]")).not.toBeNull();
			const titleRect = row.querySelector("[data-slot=row-title]")!.getBoundingClientRect();
			const gitRect = gitEl.getBoundingClientRect();
			const timeEl = row.querySelector("[data-slot=row-time][data-running]")!;
			const timeRect = timeEl.getBoundingClientRect();
			await expect(titleRect.right).toBeLessThanOrEqual(gitRect.left);
			await expect(gitRect.right).toBeLessThan(timeRect.left);
			const avatarEl = row.querySelector("[data-slot=sidebar-menu-badge] [data-agent]");
			if (avatarEl) {
				await expect(timeRect.right).toBeLessThanOrEqual(avatarEl.getBoundingClientRect().left);
			}
		}
		const times = [...canvasElement.querySelectorAll("[data-slot=row-time][data-running]")].map((el) => el.textContent ?? "");
		await expect(times.some((t) => /^40:5\d$|^41:0\d$/.test(t))).toBe(true);
		await expect(times.some((t) => t === "12h 34m")).toBe(true);
	},
};

/** Two-line sidebar rows: full title on line 1, folder context + expanded git/PR+diff + `40:57` live timer + agent avatar on line 2, with 1-line subtasks underneath. */
export const TwoLines: Story = {
	args: { width: 280 },
	beforeEach: () => {
		store.prefs = { ...store.prefs, sidebarRows: "two" };
		store.scope = [];
		store.lensViews = { ...freshLensViews(), all: { group: ["time"], filters: [] } };
		store.busy = new Map([
			["books:vat 2026", new Set([1])],
			["scout:manifest v3 perms", new Set([7])],
		]);
		store.busySince = new Map([
			["books:vat 2026", Date.now() - 42_000],
			["scout:manifest v3 perms", Date.now() - 2_457_000],
		]);
		store.subtasks = new Map([
			[10, { task: 10, agent: "books", kind: "subagent", label: "reconcile Q1 receipts", started: Date.now() - 18_000, origin: { agent: "books", session: "vat 2026" } }],
			[11, { task: 11, agent: "scout", kind: "delegate", label: "check VAT filing deadline", started: Date.now() - 9_000, origin: { agent: "books", session: "vat 2026" } }],
		]);
		store.gitWorktrees = new Map([
			["main:a conversation whose title is far too long to fit on one line", { branch: "pine/long-title", base: "main", ahead: 0, behind: 0, dirty: 0, merged: true, pr: { number: 19, state: "merged", url: "https://github.com/org/zen-ext/pull/19", ci: "pass" } }],
			["scout:manifest v3 perms", { branch: "pine/mv3-perms", base: "main", ahead: 3, behind: 1, dirty: 0, added: 214, removed: 1820, pr: { number: 24, state: "open", url: "https://github.com/org/zen-ext/pull/24", ci: "pass" } }],
		]);
	},
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll('[data-rows="two"]')).toHaveLength(ENTRIES.length));
		// Folder name (non-mono) shows as context when not inside a folder section.
		const mv3Row = canvasElement.querySelector<HTMLElement>('[data-slot=sidebar-menu-item][data-session="manifest v3 perms"]')!;
		const context = mv3Row.querySelector<HTMLElement>("[data-slot=row-context]")!;
		await expect(context).toHaveTextContent("zen-ext");
		await expect(context.className).not.toContain("font-mono");
		// Expanded git chip shows both diff and PR together at 280px alongside the 40:57 timer and agent avatar.
		const gitEl = mv3Row.querySelector<HTMLElement>("[data-slot=row-git]")!;
		await expect(getComputedStyle(gitEl.querySelector("[data-slot=git-diff]")!).display).not.toBe("none");
		await expect(getComputedStyle(gitEl.querySelector("[data-slot=git-pr]")!).display).not.toBe("none");
		await expect(mv3Row.querySelector("[data-slot=row-preview]")).toBeNull();
		const timeEl = mv3Row.querySelector<HTMLElement>("[data-slot=row-time][data-running]")!;
		await expect(timeEl.textContent ?? "").toMatch(/^40:5\d$|^41:0\d$/);
		await expect(gitEl.getBoundingClientRect().right).toBeLessThanOrEqual(timeEl.getBoundingClientRect().left);
		await expect(mv3Row.querySelector("[data-slot=row-meta] [data-agent]")).not.toBeNull();
		// Non-folder/non-git rows show the latest message preview to the left of the time column.
		const vatRow = canvasElement.querySelector<HTMLElement>('[data-slot=sidebar-menu-item][data-session="vat 2026"]')!;
		const vatPreview = vatRow.querySelector<HTMLElement>("[data-slot=row-preview]")!;
		await expect(vatPreview).toHaveTextContent("Reconciled Q1 receipts against the draft VAT return");
		const vatTime = vatRow.querySelector<HTMLElement>("[data-slot=row-time]")!;
		await expect(vatPreview.getBoundingClientRect().right).toBeLessThanOrEqual(vatTime.getBoundingClientRect().left);
		// Subtasks stay 1-line beneath their 2-line parent conversation.
		const subtasks = [...canvasElement.querySelectorAll<HTMLElement>("[data-subtask][data-slot=sidebar-menu-item]")];
		await expect(subtasks).toHaveLength(2);
		for (const sub of subtasks) {
			await expect(sub.querySelector('[data-rows="two"]')).toBeNull();
		}
	},
};

const IN_FOLDER_ENTRIES: Entry[] = [
	{ agent: "scout", c: said("manifest v3 perms", 3 * DAY, { folder: "/home/me/dev/zen-ext", worktree: { branch: "pine/mv3-perms", base: "main", path: "/home/me/dev/zen-ext/.pine/worktrees/mv3-perms", repo: "/home/me/dev/zen-ext" }, preview: "Trimmed host_permissions down to activeTab and storage" }) },
	{ agent: "scout", c: said("a conversation whose title is far too long to fit on one line", 46 * MINUTE, { pinned: true, folder: "/home/me/dev/zen-ext", worktree: { branch: "pine/long-title", base: "main", path: "/home/me/dev/zen-ext/.pine/worktrees/long-title", repo: "/home/me/dev/zen-ext" } }) },
	{ agent: "scout", c: said("release checklist", 2 * DAY, { folder: "/home/me/dev/zen-ext", preview: "Signed notarized builds and verified update feed" }) },
];

/** Two-line rows inside a folder section (`InFolder`): context switches to the worktree branch in mono rather than repeating the folder name, expanded git chips show diff + PR together at 280px, and non-worktree rows fall back to the latest message preview. */
export const TwoLinesInFolder: Story = {
	args: { width: 280, inFolder: true, entries: IN_FOLDER_ENTRIES },
	beforeEach: () => {
		store.conversations = conversationsOf(IN_FOLDER_ENTRIES);
		store.prefs = { ...store.prefs, sidebarRows: "two" };
		store.scope = ["scout"];
		store.lensViews = { ...freshLensViews(), all: { group: ["folder"], filters: [] } };
		store.busy = new Map([["scout:manifest v3 perms", new Set([7])]]);
		store.busySince = new Map([["scout:manifest v3 perms", Date.now() - 2_457_000]]);
		store.gitWorktrees = new Map([
			["scout:manifest v3 perms", { branch: "pine/mv3-perms", base: "main", ahead: 3, behind: 1, dirty: 0, added: 214, removed: 1820, pr: { number: 24, state: "open", url: "https://github.com/org/zen-ext/pull/24", ci: "pass" } }],
			["scout:a conversation whose title is far too long to fit on one line", { branch: "pine/long-title", base: "main", ahead: 0, behind: 0, dirty: 0, merged: true, pr: { number: 19, state: "merged", url: "https://github.com/org/zen-ext/pull/19", ci: "pass" } }],
		]);
	},
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelectorAll('[data-rows="two"]')).toHaveLength(IN_FOLDER_ENTRIES.length));
		const mv3Row = canvasElement.querySelector<HTMLElement>('[data-slot=sidebar-menu-item][data-session="manifest v3 perms"]')!;
		const context = mv3Row.querySelector<HTMLElement>("[data-slot=row-context]")!;
		await expect(context).toHaveTextContent("pine/mv3-perms");
		await expect(context.textContent).not.toContain("zen-ext");
		await expect(context.className).toContain("font-mono");
		await expect(mv3Row.querySelector("[data-slot=row-preview]")).toBeNull();
		const gitEl = mv3Row.querySelector<HTMLElement>("[data-slot=row-git]")!;
		await expect(getComputedStyle(gitEl.querySelector("[data-slot=git-diff]")!).display).not.toBe("none");
		await expect(getComputedStyle(gitEl.querySelector("[data-slot=git-pr]")!).display).not.toBe("none");
		const timeEl = mv3Row.querySelector<HTMLElement>("[data-slot=row-time][data-running]")!;
		await expect(gitEl.getBoundingClientRect().right).toBeLessThanOrEqual(timeEl.getBoundingClientRect().left);
		// Non-worktree rows inside a folder omit row-context instead of repeating the folder name and fall back to row-preview.
		const plainRow = canvasElement.querySelector<HTMLElement>('[data-slot=sidebar-menu-item][data-session="release checklist"]')!;
		await expect(plainRow.querySelector("[data-slot=row-context]")).toBeNull();
		const plainPreview = plainRow.querySelector<HTMLElement>("[data-slot=row-preview]")!;
		await expect(plainPreview).toHaveTextContent("Signed notarized builds and verified update feed");
	},
};
