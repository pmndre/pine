import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn } from "storybook/test";
import type { DraftLoop } from "../model.ts";
import { DraftLoopStripView } from "./composer-footer-bar.tsx";

const meta = {
	title: "Components/DraftLoopStrip",
	component: DraftLoopStripView,
	decorators: [(Story) => <div className="w-[42rem] max-w-full p-6"><Story /></div>],
	args: {
		loop: "goal" as DraftLoop,
		agent: "dev",
		onLoop: fn(),
		onDismiss: fn(),
	},
} satisfies Meta<typeof DraftLoopStripView>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Goal draft strip above the composer. */
export const Goal: Story = { args: { loop: "goal" } };

/** Swarm draft strip above the composer. */
export const Swarm: Story = { args: { loop: "swarm" } };

/** Board task draft strip above the composer. */
export const BoardTask: Story = { args: { loop: "board-task" } };

/** Interactive toggle between Goal, Swarm, and Board task, plus dismiss back to plain conversation. */
export const Interactive: Story = {
	render: (args) => {
		const [loop, setLoop] = useState<DraftLoop | undefined>(args.loop);
		if (!loop) return <div className="text-sm text-muted-foreground">Reverted to plain conversation.</div>;
		return (
			<DraftLoopStripView
				loop={loop}
				agent={args.agent}
				onLoop={(next) => (args.onLoop(next), setLoop(next))}
				onDismiss={() => (args.onDismiss(), setLoop(undefined))}
			/>
		);
	},
	play: async ({ canvas, userEvent, args }) => {
		await userEvent.click(canvas.getByRole("button", { name: "Swarm" }));
		await expect(args.onLoop).toHaveBeenCalledWith("swarm");
		await userEvent.click(canvas.getByRole("button", { name: "Board task" }));
		await expect(args.onLoop).toHaveBeenCalledWith("board-task");
		await userEvent.click(canvas.getByRole("button", { name: "Revert to plain conversation" }));
		await expect(args.onDismiss).toHaveBeenCalled();
	},
};
