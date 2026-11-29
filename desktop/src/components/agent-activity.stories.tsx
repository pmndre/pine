import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AgentActivity as Activity } from "./agent-activity.tsx";

// The other agents that call for something, a line each under the switcher.
const meta = {
	title: "Components/AgentActivity",
	component: Activity,
	parameters: { layout: "centered" },
	args: {
		calling: [
			{ agent: { id: "finance", color: "#7a6ff0" }, standing: "waits" },
			{ agent: { id: "scout", color: "#e0805a" }, standing: "working" },
			{ agent: { id: "coder" }, standing: "failed" },
		],
		onOpen: fn(),
		onMore: fn(),
	},
	render: (args) => (
		<SidebarProvider className="min-h-0 w-64">
			<Activity {...args} />
		</SidebarProvider>
	),
} satisfies Meta<typeof Activity>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Three agents call for something: one needs the owner, one works, one's run failed. */
export const AgentActivity: Story = {};

/** More than fit: three lines, and one that says how many are left and opens the switcher. */
export const AgentActivityMore: Story = {
	args: {
		calling: [
			{ agent: { id: "finance", color: "#7a6ff0" }, standing: "waits" },
			{ agent: { id: "scout", color: "#e0805a" }, standing: "working" },
			{ agent: { id: "home" }, standing: "working" },
			{ agent: { id: "coder" }, standing: "failed" },
			{ agent: { id: "mail" }, standing: "unread" },
		],
	},
};

/** Nothing called for anywhere else: nothing is drawn. */
export const AgentActivityQuiet: Story = { args: { calling: [] } };
