import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect } from "storybook/test";
import { LensBar as Bar } from "./lens-bar.tsx";
import type { Lens } from "../lenses.ts";

function Shown({ start }: { start: Lens }) {
	const [lens, setLens] = useState(start);
	return (
		<div className="w-64 text-sm">
			<Bar lens={lens} onChange={setLens} />
		</div>
	);
}

const meta = { title: "Components/LensBar", component: Shown, parameters: { layout: "centered" } } satisfies Meta<typeof Shown>;
export default meta;
type Story = StoryObj<typeof meta>;

export const LensBar: Story = { args: { start: "all" } };

export const LensBarPicked: Story = {
	args: { start: "all" },
	play: async ({ canvas, canvasElement, userEvent }) => {
		await userEvent.click(canvas.getByRole("tab", { name: "Work" }));
		await expect(canvasElement.querySelector("[data-slot=lens-bar]")).toHaveAttribute("data-lens", "work");
		await userEvent.click(canvas.getByRole("tab", { name: "Automations" }));
		await expect(canvasElement.querySelector("[data-slot=lens-bar]")).toHaveAttribute("data-lens", "automations");
		await userEvent.click(canvas.getByRole("tab", { name: "Automations" }));
		await expect(canvasElement.querySelector("[data-slot=lens-bar]")).toHaveAttribute("data-lens", "automations");
		await expect(canvas.queryByRole("tab", { name: "Search" })).toBeNull();
	},
};
