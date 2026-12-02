import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor } from "storybook/test";
import { Button } from "@/components/ui/button";
import { SidebarProvider } from "@/components/ui/sidebar";
import type { Standing } from "../standing.ts";
import { ActivityRow as Row } from "./activity-row.tsx";

// The agents that call for something, a line of avatars under the agent picker, in a side bar 256 px wide.
const calling = (list: Array<[string, Standing, string?]>) => list.map(([id, standing, color]) => ({ agent: { id, color }, standing }));

/** Twelve agents call: two need the owner, more than fit at 256 px. */
const TWELVE = calling([
	["finance", "waits", "#7a6ff0"],
	["mail", "waits"],
	["scout", "working", "#e0805a"],
	["home", "working"],
	["coder", "working", "#3aa675"],
	["books", "working"],
	["web", "working", "#d4a72c"],
	["ops", "working"],
	["notes", "failed"],
	["calendar", "failed", "#4c8bf5"],
	["news", "unread"],
	["photos", "unread", "#c0508a"],
]);

const meta = {
	title: "Components/ActivityRow",
	component: Row,
	parameters: { layout: "centered" },
	args: {
		calling: calling([
			["finance", "waits", "#7a6ff0"],
			["scout", "working", "#e0805a"],
			["coder", "failed"],
			["mail", "unread"],
		]),
		onOpen: fn(),
		onMore: fn(),
	},
	render: (args) => (
		<SidebarProvider className="min-h-0 w-64 flex-col p-2">
			<Row {...args} />
		</SidebarProvider>
	),
} satisfies Meta<typeof Row>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One of each: needs you, working, failed, a new answer, the weightiest first. */
export const ActivityRow: Story = {};

/** More agents call than fit: as many avatars as the line holds, then "+N", which opens the picker. */
export const ActivityRowOverflow: Story = {
	args: { calling: TWELVE },
	play: async ({ canvasElement }) => {
		await waitFor(() => expect(canvasElement.querySelector("[data-activity-more]")).not.toBeNull());
		const shown = canvasElement.querySelectorAll("[data-activity]");
		await expect(shown.length).toBeGreaterThan(0);
		await expect(Number(canvasElement.querySelector("[data-activity-more]")?.getAttribute("data-activity-more"))).toBe(TWELVE.length - shown.length);
	},
};

/** Nobody calls: nothing is drawn. */
export const ActivityRowQuiet: Story = { args: { calling: [] } };

/** Nobody calls, then twelve agents do: the line that comes measures itself and shows avatars, not "+N" alone. */
export const ActivityRowComesUp: Story = {
	render: (args) => <ComesUp onOpen={args.onOpen} onMore={args.onMore} />,
	play: async ({ canvasElement, userEvent, canvas }) => {
		await expect(canvasElement.querySelector("[data-slot=activity-row]")).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Twelve agents call" }));
		await waitFor(() => expect(canvasElement.querySelector("[data-activity-more]")).not.toBeNull());
		const first = canvasElement.querySelector<HTMLElement>("[data-activity]");
		await expect(first).not.toBeNull();
		await expect(first?.offsetWidth).toBeGreaterThan(0);
	},
};

function ComesUp({ onOpen, onMore }: { onOpen: (id: string) => void; onMore: () => void }) {
	const [list, setList] = useState<typeof TWELVE>([]);
	return (
		<SidebarProvider className="min-h-0 w-64 flex-col gap-2 p-2">
			<Button variant="outline" onClick={() => setList(TWELVE)}>Twelve agents call</Button>
			<Row calling={list} onOpen={onOpen} onMore={onMore} />
		</SidebarProvider>
	);
}
