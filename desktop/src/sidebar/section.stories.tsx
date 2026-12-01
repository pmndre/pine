import type { Meta, StoryObj } from "@storybook/react-vite";
import { FolderOpenIcon, MessageSquareIcon, PlusIcon } from "lucide-react";
import { expect, waitFor } from "storybook/test";
import { SidebarGroupAction, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar";
import type { AgentInfo } from "../api.ts";
import { EVERY } from "../lenses.ts";
import { store, useModel } from "../model.ts";
import { AgentLabel, LensSection, SHOW_ON_SECTION } from "./section.tsx";

// The one way every lens draws a section: the stock collapsible side-bar group, open until folded (in the store).

const AGENTS: AgentInfo[] = [{ id: "books", main: false, color: "#3aa675", description: "Keeps the books", workspace: "/home/agents/books", model: "claude-sonnet", mode: "safe", thinking: "medium", delegates: [] }];

function Rows() {
	return (
		<SidebarMenu>
			{["vat 2026", "receipts"].map((title) => (
				<SidebarMenuItem key={title}>
					<SidebarMenuButton><MessageSquareIcon className="text-faint" /><span className="truncate">{title}</span></SidebarMenuButton>
				</SidebarMenuItem>
			))}
		</SidebarMenu>
	);
}

function Sections() {
	useModel(store);
	return (
		<SidebarProvider className="min-h-0 w-64 flex-col">
			<LensSection name="today" label="Today" standing="unread"><Rows /></LensSection>
			<LensSection name="agent:books" label={<AgentLabel id="books" />} standing="waits"><Rows /></LensSection>
			<LensSection name={`agent:${EVERY}`} label={<AgentLabel id={EVERY} />}><Rows /></LensSection>
			<LensSection
				name="project:/home/me/dev/pine"
				label={<><FolderOpenIcon /><span className="truncate">pine</span><span className="min-w-0 flex-1 truncate">~/dev</span></>}
				action={<SidebarGroupAction className={SHOW_ON_SECTION} aria-label="New worktree in pine"><PlusIcon /></SidebarGroupAction>}
			>
				<Rows />
			</LensSection>
			<LensSection name="earlier" label="Earlier" standing="unread"><Rows /></LensSection>
			<LensSection name="older" label="Older"><Rows /></LensSection>
			<LensSection name="all"><Rows /></LensSection>
		</SidebarProvider>
	);
}

const meta = {
	title: "Sidebar/LensSection",
	component: Sections,
	parameters: { layout: "centered" },
	beforeEach: () => {
		const { lens, agents, foldedSections } = store;
		store.lens = "all";
		store.agents = AGENTS;
		// Earlier and Older are folded back to back, the others open.
		store.foldedSections = new Set(["all:earlier", "all:older"]);
		return () => void Object.assign(store, { lens, agents, foldedSections });
	},
} satisfies Meta<typeof Sections>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A label of each kind: words, an agent (its avatar and id), all agents, a project with its button; one folded, and the one list without a label. */
export const Kinds: Story = {
	play: async ({ canvasElement, userEvent }) => {
		const section = (name: string) => canvasElement.querySelector(`[data-slot=lens-section][data-section="${name}"]`)!;
		await expect(section("earlier")).toHaveAttribute("data-state", "closed");
		await expect(section("earlier").querySelector("[data-slot=status-mark]")).toHaveAttribute("data-standing", "unread");
		await expect(section("today")).toHaveAttribute("data-state", "open");
		await expect(section("today").querySelector("[data-slot=status-mark]")).toBeNull();
		await expect(section("agent:books").querySelector("[data-slot=status-mark]")).toHaveAttribute("data-standing", "waits");
		await expect(section("all")).not.toHaveAttribute("data-state");
		// The label folds its section, and the fold is the store's.
		await userEvent.click(section("today").querySelector("[aria-expanded]")!);
		await waitFor(() => expect(section("today")).toHaveAttribute("data-state", "closed"));
		await expect(section("today").querySelector("[data-slot=status-mark]")).toHaveAttribute("data-standing", "unread");
		await expect(store.sectionOpen("today")).toBe(false);
		await userEvent.click(section("today").querySelector("[aria-expanded]")!);
		await waitFor(() => expect(section("today")).toHaveAttribute("data-state", "open"));
		await expect(section("today").querySelector("[data-slot=status-mark]")).toBeNull();
	},
};
