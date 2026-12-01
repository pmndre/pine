import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, within } from "storybook/test";
import { SidebarMenu, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar";
import { FilterMenu as Menu } from "./filter-menu.tsx";

// A lens's filters, in the side bar's toolbar.
const OPTIONS = [
	{ value: "unread", label: "Unread" },
	{ value: "working", label: "Working" },
	{ value: "pinned", label: "Pinned" },
];

const meta = {
	title: "Components/FilterMenu",
	component: Menu,
	parameters: { layout: "centered" },
	args: { options: OPTIONS, active: [], count: () => ({ unread: 3, working: 1, pinned: 4 }), onToggle: fn(), onClear: fn() },
	render: (args) => <Held {...args} />,
} satisfies Meta<typeof Menu>;
export default meta;
type Story = StoryObj<typeof meta>;

function Held(args: Parameters<typeof Menu<string>>[0]) {
	const [active, setActive] = useState(args.active);
	return (
		<SidebarProvider className="min-h-0 w-64">
			<SidebarMenu>
				<SidebarMenuItem className="flex justify-end">
					<Menu {...args} active={active} onToggle={(v) => (args.onToggle(v), setActive(active.includes(v) ? active.filter((x) => x !== v) : [...active, v]))} onClear={() => (args.onClear(), setActive([]))} />
				</SidebarMenuItem>
			</SidebarMenu>
		</SidebarProvider>
	);
}

/** No filter on. */
export const FilterMenu: Story = {};

/** Two on: the button says how many and is marked; the menu, open, checks them and offers to clear them. */
export const FilterMenuOn: Story = {
	args: { active: ["unread", "pinned"] },
	play: async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole("button", { name: /Filter, 2 on/ }));
		const body = within(document.body);
		await expect(await body.findAllByRole("menuitemcheckbox", { checked: true })).toHaveLength(2);
		await userEvent.click(body.getByRole("menuitem", { name: "Clear filters" }));
		await expect(canvas.getByRole("button", { name: "Filter" })).not.toHaveAttribute("data-active");
	},
};
