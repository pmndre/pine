import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";
import { PaletteIcon, PencilLineIcon } from "lucide-react";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { SidebarMenu, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar";
import { toggledIn } from "../lenses.ts";
import type { Standing } from "../standing.ts";
import { AgentPicker as Picker } from "./agent-picker.tsx";

// Which agents a lens shows, at the top of the side bar.
const AGENTS = [
	{ id: "main", main: true, description: "Administers pine and is the one to ask", model: "claude-sonnet" },
	{ id: "scout", color: "#e0805a", description: "Looks things up on the web", model: "claude-sonnet" },
	{ id: "books", model: "qwen3-8b" },
	{ id: "coder", color: "#3aa675", model: "qwen3-8b" },
	{ id: "mail", model: "qwen3-8b" },
];

/** Fifty agents, a few of which call for something: the list scrolls, the actions stay in reach. */
const MANY = [...AGENTS, ...Array.from({ length: 45 }, (_, i) => ({ id: `agent-${i + 1}`, model: "qwen3-8b" }))];

/** Books needs the owner, scout works. */
const STANDING = (id: string): Standing | undefined => (id === "books" ? "waits" : id === "scout" ? "working" : undefined);

const ACTIONS = (close: () => void) => (
	<CommandGroup forceMount>
		<CommandItem forceMount value="rename" onSelect={close}><PencilLineIcon />Rename…</CommandItem>
		<CommandItem forceMount value="color" onSelect={close}><PaletteIcon />Avatar…</CommandItem>
	</CommandGroup>
);

const meta = {
	title: "Components/AgentPicker",
	component: Picker,
	parameters: { layout: "centered" },
	args: { agents: AGENTS, scope: [], standing: (_id: string): Standing | undefined => undefined, onPick: fn(), onToggle: fn(), onNewAgent: fn() },
	render: (args) => <Held {...args} />,
} satisfies Meta<typeof Picker>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The picker with its scope kept here, as the store keeps a lens's. */
function Held(args: Parameters<typeof Picker>[0]) {
	const [scope, setScope] = useState(args.scope);
	return (
		<SidebarProvider className="min-h-0 w-64">
			<SidebarMenu>
				<SidebarMenuItem>
					<Picker {...args} scope={scope} onPick={(to) => (args.onPick(to), setScope(to))} onToggle={(id) => (args.onToggle(id), setScope(toggledIn(scope, id)))} />
				</SidebarMenuItem>
			</SidebarMenu>
		</SidebarProvider>
	);
}

/** No agent picked: all agents, and how many. */
export const AgentPickerAll: Story = {};

/** One agent picked: that agent and what it is for. */
export const AgentPickerOne: Story = { args: { scope: ["scout"] } };

/** Several picked: their avatars (three, then how many more), how many, and their names. */
export const AgentPickerSeveral: Story = { args: { scope: ["main", "scout", "books", "coder"] } };

/** Open: All agents, then every agent with what it calls for, the picked one checked, its actions, New agent. */
export const AgentPickerOpen: Story = {
	args: { scope: ["main"], standing: STANDING, children: ACTIONS },
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button", { name: /Pick others/ }));
		await within(document.body).findByRole("combobox");
		const options = [...document.querySelectorAll("[data-slot=agent-option]")].map((o) => o.getAttribute("data-agent"));
		await expect(options).toEqual([null, "main", "scout", "books", "coder", "mail"]);
		await expect(document.querySelector("[data-slot=agent-option][data-agent=main]")).toHaveAttribute("data-checked", "true");
	},
};

/** The trailing button adds an agent and leaves the picker open; ⌘Return takes the highlighted one away again. */
export const AgentPickerToggle: Story = {
	args: { scope: ["main"], standing: STANDING },
	play: async ({ canvas, userEvent, args }) => {
		await userEvent.click(canvas.getByRole("button", { name: /Pick others/ }));
		const body = within(document.body);
		// The button shows on the row the pointer is over.
		const coder = await body.findByRole("option", { name: /coder/ });
		await userEvent.hover(coder);
		await userEvent.click(within(coder).getByRole("button", { name: "Add coder" }));
		await expect(args.onToggle).toHaveBeenCalledWith("coder");
		await expect(args.onPick).not.toHaveBeenCalled();
		await waitFor(() => expect(document.querySelector("[data-slot=agent-option][data-agent=coder]")).toHaveAttribute("data-checked", "true"));
		await userEvent.keyboard("coder");
		await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
		await waitFor(() => expect(document.querySelector("[data-slot=agent-option][data-agent=coder]")).toHaveAttribute("data-checked", "false"));
		await expect(body.queryByRole("combobox")).not.toBeNull();
	},
};

/** Fifty agents: the list scrolls on its own, a word finds one, New agent stays in reach. */
export const AgentPickerMany: Story = {
	args: { agents: MANY, standing: STANDING },
	play: async ({ canvas, userEvent }) => {
		const scrollbar = () => document.querySelector("[data-slot=agent-list] [data-slot=scroll-area-scrollbar]");
		await userEvent.click(canvas.getByRole("button", { name: /Pick others/ }));
		await within(document.body).findByRole("combobox");
		await waitFor(() => expect(scrollbar()).not.toBeNull());
		await userEvent.keyboard("agent-4");
		await expect(document.querySelector("[data-slot=agent-option][data-agent=main]")).toBeNull();
		await expect(document.querySelector("[data-action=new-agent]")).not.toBeNull();
		await userEvent.keyboard("5");
		await waitFor(() => expect(scrollbar()).toBeNull());
	},
};
