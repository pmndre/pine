import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";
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
];

const LAYOUTS = [
	{ value: "curved", label: "Curved rail" },
	{ value: "tree", label: "Straight rail" },
	{ value: "flush", label: "Flush" },
];

const ROWS = [
	{ value: "compact", label: "Compact" },
	{ value: "two", label: "Two lines" },
];

type Args = Parameters<typeof Menu<string, string, string>>[0];

const meta = {
	title: "Components/ViewMenu",
	component: Menu,
	parameters: { layout: "centered" },
	args: { groups: GROUPS, group: ["agent"], onGroup: fn(), onToggleGroup: fn(), filters: FILTERS, active: [], count: () => ({ unread: 3, working: 1, pinned: 4 }), onToggle: fn(), atDefault: true, onReset: fn() },
	render: (args) => <Held {...(args as Args)} />,
} satisfies Meta<typeof Menu>;
export default meta;
type Story = StoryObj<typeof meta>;

function Held(args: Args) {
	const initial = Array.isArray(args.group) ? [...args.group] : [args.group];
	const [group, setGroup] = useState<string[]>(initial);
	const [active, setActive] = useState(args.active);
	const [by, setBy] = useState("last");
	const [up, setUp] = useState(false);
	const [layout, setLayout] = useState("curved");
	const [rows, setRows] = useState("compact");
	const toggleGroup = (g: string) => {
		args.onToggleGroup?.(g);
		if (g === "none") return setGroup(["none"]);
		const active = group.filter((x) => x !== "none");
		if (active.includes(g)) {
			const rest = active.filter((x) => x !== g);
			return setGroup(rest.length ? rest : ["none"]);
		}
		setGroup([...active, g]);
	};
	return (
		<SidebarProvider className="min-h-0 w-64">
			<SidebarMenu>
				<SidebarMenuItem className="flex justify-end">
					<Menu
						{...args}
						group={group}
						onGroup={(g) => (args.onGroup(g), setGroup([g]))}
						onToggleGroup={toggleGroup}
						sort={{ options: SORTS, by, up, onBy: setBy, onUp: setUp }}
						active={active}
						onToggle={(v) => (args.onToggle(v), setActive(active.includes(v) ? active.filter((x) => x !== v) : [...active, v]))}
						layout={{ options: LAYOUTS, value: layout, onChange: setLayout, rows: { options: ROWS, value: rows, onChange: setRows } }}
						atDefault={group.length === 1 && group[0] === "agent" && by === "last" && !up && active.length === 0}
						onReset={() => (args.onReset(), setGroup(["agent"]), setBy("last"), setUp(false), setActive([]))}
					/>
				</SidebarMenuItem>
			</SidebarMenu>
		</SidebarProvider>
	);
}

/** At its defaults: grouped by agent, the last used first, no filter on. */
export const ViewMenu: Story = {};

/** Open: Group by, Sort by, Show and Layout each say what they are at, and Reset to defaults has nothing to do. */
export const ViewMenuOpen: Story = {
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button"));
		const body = within(document.body);
		await expect(await body.findByRole("menuitem", { name: /Group by/ })).toHaveTextContent("Agent");
		await expect(body.getByRole("menuitem", { name: /Layout/ })).toHaveTextContent("Compact · Curved rail");
		await expect(body.getByRole("menuitem", { name: "Reset to defaults" })).toHaveAttribute("aria-disabled", "true");
	},
};

/** Layout submenu open: offers Rows (Compact / Two lines) and Rails radios and updates the Layout summary live. */
export const ViewMenuLayout: Story = {
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button"));
		const body = within(document.body);
		const layoutItem = await body.findByRole("menuitem", { name: /Layout/ });
		await expect(layoutItem).toHaveTextContent("Compact · Curved rail");
		await userEvent.hover(layoutItem);
		const two = await waitFor(() => {
			const el = document.querySelector<HTMLElement>('[data-sidebar-rows="two"]');
			expect(el).not.toBeNull();
			return el!;
		});
		await expect(document.querySelector('[data-sidebar-rows="compact"]')).not.toBeNull();
		await expect(document.querySelectorAll("[data-sidebar-layout]")).toHaveLength(LAYOUTS.length);
		await userEvent.click(two);
		await expect(layoutItem).toHaveTextContent("Two lines · Curved rail");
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

/** Multiple group-by levels combined: shows the nesting order on the Group by line and numbered badges in the submenu. */
export const ViewMenuMultiGroup: Story = {
	args: { group: ["folder", "time"] },
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button"));
		const body = within(document.body);
		await expect(await body.findByRole("menuitem", { name: /Group by/ })).toHaveTextContent("Folder › Time");
	},
};
