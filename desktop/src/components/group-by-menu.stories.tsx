import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, within } from "storybook/test";
import { SidebarMenu, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar";
import { GroupByMenu as Menu } from "./group-by-menu.tsx";

// How a lens cuts its list into sections, in the side bar's toolbar.
const OPTIONS = [
	{ value: "time", label: "Time" },
	{ value: "agent", label: "Agent" },
	{ value: "none", label: "None" },
];

const meta = {
	title: "Components/GroupByMenu",
	component: Menu,
	parameters: { layout: "centered" },
	args: { options: OPTIONS, value: "time", changed: false, onChange: fn() },
	render: (args) => <Held {...args} />,
} satisfies Meta<typeof Menu>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The default kept until another mode is picked: then the button is marked. */
function Held(args: Parameters<typeof Menu<string>>[0]) {
	const [value, setValue] = useState(args.value);
	return (
		<SidebarProvider className="min-h-0 w-64">
			<SidebarMenu>
				<SidebarMenuItem className="flex justify-end">
					<Menu {...args} value={value} changed={value !== args.value} onChange={(v) => (args.onChange(v), setValue(v))} />
				</SidebarMenuItem>
			</SidebarMenu>
		</SidebarProvider>
	);
}

/** The default mode: the button is not marked. */
export const GroupByMenu: Story = {};

/** Another mode picked: the menu checks it, and the button is marked. */
export const GroupByMenuChanged: Story = {
	play: async ({ canvas, userEvent, args }) => {
		await userEvent.click(canvas.getByRole("button", { name: /Group by/ }));
		await userEvent.click(await within(document.body).findByRole("menuitemradio", { name: "None" }));
		await expect(args.onChange).toHaveBeenCalledWith("none");
		await expect(canvas.getByRole("button", { name: /Group by none/ })).toHaveAttribute("data-active");
	},
};
