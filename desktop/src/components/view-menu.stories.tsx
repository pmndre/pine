import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, within } from "storybook/test";
import { SidebarMenu, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar";
import { ViewMenu as Menu } from "./view-menu.tsx";

// How the side bar's list is grouped and filtered, in its toolbar.
const GROUPS = [
	{ value: "agent", label: "Agent" },
	{ value: "folder", label: "Folder" },
	{ value: "time", label: "Time" },
	{ value: "none", label: "None" },
];
const FILTERS = [
	{ value: "unread", label: "Unread" },
	{ value: "working", label: "Working" },
	{ value: "pinned", label: "Pinned" },
];

const SORTS = [
	{ value: "last", label: "Last used" },
	{ value: "name", label: "Name" },
	{ value: "custom", label: "Custom" },
];

type Args = Parameters<typeof Menu<string, string, string>>[0];

const meta = {
	title: "Components/ViewMenu",
	component: Menu,
	parameters: { layout: "centered" },
	args: { groups: GROUPS, group: "agent", onGroup: fn(), filters: FILTERS, active: [], count: () => ({ unread: 3, working: 1, pinned: 4 }), onToggle: fn(), atDefault: true, onReset: fn() },
	render: (args) => <Held {...(args as Args)} />,
} satisfies Meta<typeof Menu>;
export default meta;
type Story = StoryObj<typeof meta>;

function Held(args: Args) {
	const [group, setGroup] = useState(args.group);
	const [active, setActive] = useState(args.active);
	const [by, setBy] = useState("last");
	const [up, setUp] = useState(false);
	return (
		<SidebarProvider className="min-h-0 w-64">
			<SidebarMenu>
				<SidebarMenuItem className="flex justify-end">
					<Menu
						{...args}
						group={group}
						onGroup={(g) => (args.onGroup(g), setGroup(g))}
						sort={{ options: SORTS, by, up, ways: by !== "custom", onBy: setBy, onUp: setUp }}
						active={active}
						onToggle={(v) => (args.onToggle(v), setActive(active.includes(v) ? active.filter((x) => x !== v) : [...active, v]))}
						atDefault={group === "agent" && by === "last" && !up && active.length === 0}
						onReset={() => (args.onReset(), setGroup("agent"), setBy("last"), setUp(false), setActive([]))}
					/>
				</SidebarMenuItem>
			</SidebarMenu>
		</SidebarProvider>
	);
}

/** At its defaults: grouped by agent, the last used first, no filter on. */
export const ViewMenu: Story = {};

/** Open: Group by, Sort by and Show each say what they are at, and Reset to defaults has nothing to do. */
export const ViewMenuOpen: Story = {
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button"));
		const body = within(document.body);
		await expect(await body.findByRole("menuitem", { name: /Group by/ })).toHaveTextContent("Agent");
		await expect(body.getByRole("menuitem", { name: "Reset to defaults" })).toHaveAttribute("aria-disabled", "true");
	},
};

export const ViewMenuCustom: Story = {
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button"));
		const body = within(document.body);
		await userEvent.click(await body.findByRole("menuitem", { name: /Sort by/ }));
		await userEvent.click(await body.findByRole("menuitemradio", { name: "Custom" }));
		await userEvent.click(await body.findByRole("menuitem", { name: /Sort by/ }));
		await expect(await body.findByRole("menuitemradio", { name: "Custom" })).toHaveAttribute("aria-checked", "true");
		await expect(body.queryByRole("menuitemradio", { name: "Descending" })).toBeNull();
	},
};

/** Two filters on: the button says how many and is lit, and Reset to defaults clears them. */
export const ViewMenuFiltered: Story = {
	args: { active: ["unread", "pinned"] },
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button"));
		const body = within(document.body);
		await userEvent.click(await body.findByRole("menuitem", { name: "Reset to defaults" }));
		await expect(canvas.getByRole("button")).not.toHaveAttribute("data-active");
	},
};
