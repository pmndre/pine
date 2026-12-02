import type { Meta, StoryObj } from "@storybook/react-vite";
import { BotsIcon as Icon } from "./bots-icon.tsx";

// "All agents", at the sizes the page draws icons at.
const meta = {
	title: "Components/BotsIcon",
	component: Icon,
	parameters: { layout: "centered" },
	render: () => (
		<div className="flex items-center gap-4">
			<Icon className="size-4" />
			<Icon className="size-5" />
			<Icon className="size-6" />
		</div>
	),
} satisfies Meta<typeof Icon>;
export default meta;
type Story = StoryObj<typeof meta>;

/** At 16, 20 and 24 px. */
export const BotsIcon: Story = {};
