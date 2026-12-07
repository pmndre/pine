import type { Meta, StoryObj } from "@storybook/react-vite";
import { FolderIcon, GitBranchIcon, MessageSquareIcon } from "lucide-react";
import { MarkedIcon, StatusMark as Mark } from "./status-mark.tsx";
import type { Standing } from "../standing.ts";

// What a side-bar line or a tab calls for: the owner is waited for, an agent works, a run failed, something is new.
const meta = { title: "Components/StatusMark", component: Mark } satisfies Meta<typeof Mark>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A conversation waits for the owner: an approval or a question. */
export const StatusMarkWaits: Story = { args: { standing: "waits" } };

/** An agent is at work. */
export const StatusMarkWorking: Story = { args: { standing: "working" } };

/** Something new that the owner has not seen. */
export const StatusMarkUnread: Story = { args: { standing: "unread" } };

/** The last run failed, and the owner has not looked at it. */
export const StatusMarkFailed: Story = { args: { standing: "failed" } };

const ALL: Standing[] = ["waits", "working", "failed", "unread"];

/** Every state in one column, as the side bar stacks them: each mark is the same box, and their centres line up. */
export const StatusMarkColumn: Story = {
	render: () => (
		<div data-marks="" className="flex flex-col gap-2 text-sm">
			{ALL.map((s) => (
				<div key={s} className="flex items-center gap-2">
					<span className="w-16 text-muted-foreground">{s}</span>
					<Mark standing={s} />
				</div>
			))}
		</div>
	),
};

const ICONS = [
	{ name: "Chat", icon: MessageSquareIcon },
	{ name: "Branch", icon: GitBranchIcon },
	{ name: "Folder", icon: FolderIcon },
] as const;

/** Base icons with pinned superscript (top-right) and standing subscript (bottom-right), alone and combined. */
export const MarkedIconMatrix: Story = {
	render: () => (
		<div className="flex flex-col gap-3 rounded-md bg-sidebar p-4 text-sm text-sidebar-foreground">
			{ICONS.map(({ name, icon }) => (
				<div key={name} className="flex items-center gap-4">
					<span className="w-14 text-xs text-muted-foreground">{name}</span>
					<MarkedIcon icon={icon} />
					<MarkedIcon icon={icon} pinned />
					{ALL.map((s) => (
						<MarkedIcon key={s} icon={icon} standing={s} />
					))}
					{ALL.map((s) => (
						<MarkedIcon key={`pinned-${s}`} icon={icon} pinned standing={s} />
					))}
				</div>
			))}
		</div>
	),
};
