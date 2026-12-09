import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fireEvent, fn, waitFor, within } from "storybook/test";
import { SidebarMenu, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar";
import { ViewMenu as Menu } from "./view-menu.tsx";

// How the side bar's list is grouped and filtered, in its toolbar.
const GROUPS = [
	{ value: "agent", label: "Agent" },
	{ value: "folder", label: "Folder" },
	{ value: "time", label: "Time" },
];
const FILTERS = [
	{ value: "unread", label: "Unread" },
	{ value: "working", label: "Working" },
	{ value: "pinned", label: "Pinned" },
];

const SORTS = [
	{ value: "last", label: "Last used" },
	{ value: "name", label: "Name" },
	{ value: "active", label: "Active" },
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
	args: { groups: GROUPS, group: ["agent"], onToggleGroup: fn(), onReorderGroup: fn(), filters: FILTERS, active: [], count: () => ({ unread: 3, working: 1, pinned: 4 }), onToggle: fn(), atDefault: true, onReset: fn() },
	render: (args) => <Held {...(args as Args)} />,
} satisfies Meta<typeof Menu>;
export default meta;
type Story = StoryObj<typeof meta>;

function Held(args: Args) {
	const [group, setGroup] = useState<string[]>([...args.group]);
	const [active, setActive] = useState(args.active);
	const [by, setBy] = useState<string[]>(["last"]);
	const [up, setUp] = useState(false);
	const [layout, setLayout] = useState("curved");
	const [rows, setRows] = useState("compact");
	const toggleGroup = (g: string) => {
		args.onToggleGroup(g);
		setGroup((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]));
	};
	const reorderGroup = (next: readonly string[]) => {
		args.onReorderGroup(next);
		setGroup([...next]);
	};
	const toggleBy = (s: string) => {
		setBy((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
	};
	return (
		<SidebarProvider className="min-h-0 w-64">
			<SidebarMenu>
				<SidebarMenuItem className="flex justify-end">
					<Menu
						{...args}
						group={group}
						onToggleGroup={toggleGroup}
						onReorderGroup={reorderGroup}
						sort={{ options: SORTS, by, up, onToggleBy: toggleBy, onReorderBy: (next) => setBy([...next]), onUp: setUp }}
						active={active}
						onToggle={(v) => (args.onToggle(v), setActive(active.includes(v) ? active.filter((x) => x !== v) : [...active, v]))}
						layout={{ options: LAYOUTS, value: layout, onChange: setLayout, rows: { options: ROWS, value: rows, onChange: setRows } }}
						atDefault={group.length === 1 && group[0] === "agent" && by.length === 1 && by[0] === "last" && !up && active.length === 0}
						onReset={() => (args.onReset(), setGroup(["agent"]), setBy(["last"]), setUp(false), setActive([]))}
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
		await expect(body.getByRole("menuitem", { name: /Sort by/ })).toHaveTextContent("Last used");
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

/** Multiple group-by and sort-by levels: checked items sit at the top numbered 1, 2, … and reorder via drag or Alt+↑. */
export const ViewMenuMultiGroup: Story = {
	args: { group: ["folder", "time"] },
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button"));
		const body = within(document.body);
		const groupTrigger = await body.findByRole("menuitem", { name: /Group by/ });
		await expect(groupTrigger).toHaveTextContent("Folder › Time");
		await userEvent.hover(groupTrigger);
		const items = await body.findAllByRole("menuitemcheckbox");
		await expect(items.map((el) => el.getAttribute("data-group-by"))).toEqual(["folder", "time", "agent"]);
		await expect(items[0]).toHaveAttribute("aria-checked", "true");
		await expect(items[0]).toHaveAttribute("data-group-order", "1");
		await expect(items[0].querySelector("[data-slot=order-box]")).toHaveTextContent("1");
		await expect(items[1]).toHaveAttribute("aria-checked", "true");
		await expect(items[1]).toHaveAttribute("data-group-order", "2");
		await expect(items[1].querySelector("[data-slot=order-box]")).toHaveTextContent("2");
		await expect(items[2]).toHaveAttribute("aria-checked", "false");
		await expect(items[2].querySelector("[data-slot=order-box]")).toHaveTextContent("");
		// Alt+ArrowUp on Time moves it above Folder and renumbers both to 1, 2.
		fireEvent.keyDown(items[1], { key: "ArrowUp", altKey: true });
		await expect(groupTrigger).toHaveTextContent("Time › Folder");
		const reordered = body.getAllByRole("menuitemcheckbox");
		await expect(reordered[0]).toHaveAttribute("data-group-by", "time");
		await expect(reordered[0].querySelector("[data-slot=order-box]")).toHaveTextContent("1");
		await expect(reordered[1]).toHaveAttribute("data-group-by", "folder");
		await expect(reordered[1].querySelector("[data-slot=order-box]")).toHaveTextContent("2");
		// Unchecking both leaves Group by at None (no "None" checkbox row).
		await userEvent.click(body.getByRole("menuitemcheckbox", { name: "Time" }));
		await userEvent.click(body.getByRole("menuitemcheckbox", { name: "Folder" }));
		await expect(groupTrigger).toHaveTextContent("None");
		await expect(body.queryByRole("menuitemcheckbox", { name: "None" })).toBeNull();
		// Sort by supports checkboxes (Last used, Name, Active) and reordering.
		const sortTrigger = body.getByRole("menuitem", { name: /Sort by/ });
		await userEvent.hover(sortTrigger);
		await userEvent.click(await body.findByRole("menuitemcheckbox", { name: "Active" }));
		await expect(sortTrigger).toHaveTextContent("Last used › Active");
		const sortItems = body.getAllByRole("menuitemcheckbox");
		fireEvent.keyDown(sortItems[1], { key: "ArrowUp", altKey: true });
		await expect(sortTrigger).toHaveTextContent("Active › Last used");
	},
};
