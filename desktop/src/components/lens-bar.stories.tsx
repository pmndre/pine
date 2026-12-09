import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, waitFor } from "storybook/test";
import { LensBar as Bar } from "./lens-bar.tsx";
import type { Lens } from "../lenses.ts";

function Shown({ start }: { start: Lens }) {
	const [lens, setLens] = useState(start);
	return (
		<div className="flex w-64 items-center text-sm">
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
		const trigger = canvas.getByRole("button", { name: /Sidebar view: Conversations/ });
		await userEvent.click(trigger);
		await userEvent.click(await waitFor(() => document.querySelector<HTMLElement>("[role=menuitemradio][data-lens=work]")!));
		await expect(canvasElement.querySelector("[data-slot=lens-bar]")).toHaveAttribute("data-lens", "work");
		await userEvent.click(canvas.getByRole("button", { name: /Sidebar view: Work/ }));
		await userEvent.click(await waitFor(() => document.querySelector<HTMLElement>("[role=menuitemradio][data-lens=automations]")!));
		await expect(canvasElement.querySelector("[data-slot=lens-bar]")).toHaveAttribute("data-lens", "automations");
		await userEvent.click(canvas.getByRole("button", { name: /Sidebar view: Automations/ }));
		await expect(document.querySelector("[role=menuitemradio][data-lens=search]")).toBeNull();
	},
};
