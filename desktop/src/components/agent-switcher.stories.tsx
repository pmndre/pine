import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { PaletteIcon, PencilLineIcon } from "lucide-react";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { SidebarMenu, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar";
import { AgentSwitcher as Switcher } from "./agent-switcher.tsx";
import type { Standing } from "../standing.ts";

// The agent the side bar shows, and the way to another, at the top of the side bar.
const AGENTS = [
	{ id: "main", main: true, description: "Administers pine and is the one to ask", model: "claude-sonnet" },
	{ id: "scout", color: "#e0805a", description: "Looks things up on the web", model: "claude-sonnet" },
	{ id: "books", model: "qwen3-8b" },
];

/** Fifty agents, a few of which call for something: the list scrolls, the actions stay in reach. */
const MANY = [...AGENTS, ...Array.from({ length: 47 }, (_, i) => ({ id: `agent-${i + 1}`, model: "qwen3-8b" }))];
const MANY_STANDING = (id: string): Standing | undefined => ({ "agent-31": "waits", "agent-12": "working", "agent-40": "failed", books: "unread" } as Record<string, Standing>)[id];

const ACTIONS = (close: () => void) => (
	<CommandGroup forceMount>
		<CommandItem forceMount value="rename" onSelect={close}><PencilLineIcon />Rename…</CommandItem>
		<CommandItem forceMount value="color" onSelect={close}><PaletteIcon />Color…</CommandItem>
	</CommandGroup>
);

const meta = {
	title: "Components/AgentSwitcher",
	component: Switcher,
	parameters: { layout: "centered" },
	args: { agents: AGENTS, current: AGENTS[0], onSelect: fn(), onNewAgent: fn() },
	render: (args) => (
		<SidebarProvider className="min-h-0 w-64">
			<SidebarMenu>
				<SidebarMenuItem>
					<Switcher {...args} />
				</SidebarMenuItem>
			</SidebarMenu>
		</SidebarProvider>
	),
} satisfies Meta<typeof Switcher>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The main agent shown, nothing called for elsewhere. */
export const AgentSwitcher: Story = {};

/** Open: a field to find an agent, every agent with what it calls for (the weightiest first), the shown one checked, its actions, New agent. */
export const AgentSwitcherOpen: Story = {
	args: { standing: (id: string): Standing | undefined => (id === "scout" ? "working" : id === "books" ? "failed" : undefined), children: ACTIONS },
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button", { name: /switch to another agent/ }));
		const body = within(document.body);
		await expect(await body.findAllByRole("option", { name: /main|scout|books/ })).toHaveLength(3);
		await expect(document.querySelector("[data-slot=agent-option]")).toHaveAttribute("data-agent", "scout");
	},
};

/** Fifty agents: the ones that call for something come first, the list scrolls on its own, a word finds one. */
export const AgentSwitcherMany: Story = {
	args: { agents: MANY, standing: MANY_STANDING, children: ACTIONS },
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button", { name: /switch to another agent/ }));
		await within(document.body).findByRole("combobox");
		await expect(document.querySelector("[data-slot=agent-option]")).toHaveAttribute("data-agent", "agent-31");
		await userEvent.keyboard("agent-4");
		await expect(document.querySelector("[data-slot=agent-option][data-agent=main]")).toBeNull();
		await expect(document.querySelector("[data-action=new-agent]")).not.toBeNull();
	},
};
