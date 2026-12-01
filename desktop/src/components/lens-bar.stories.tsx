import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect } from "storybook/test";
import { ChoiceChips, FilterChips, LensBar as Bar } from "./lens-bar.tsx";
import type { AutomationKind, Lens } from "../lenses.ts";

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
	args: { start: "agents" },
	play: async ({ canvas, canvasElement, userEvent }) => {
		await userEvent.click(canvas.getByRole("tab", { name: "Projects" }));
		await expect(canvasElement.querySelector("[data-slot=lens-bar]")).toHaveAttribute("data-lens", "projects");
		await userEvent.click(canvas.getByRole("tab", { name: "Projects" }));
		await expect(canvasElement.querySelector("[data-slot=lens-bar]")).toHaveAttribute("data-lens", "projects");
	},
};

function MultiFilters() {
	const [agent, setAgent] = useState<string>();
	const [pressed, setPressed] = useState<Array<"unread" | "working" | "pinned">>(["working"]);
	return (
		<div className="w-64 text-sm">
			<FilterChips
				scope={{ every: "All agents", label: "Agent", value: agent, options: [{ value: "main", label: "main" }, { value: "scout", label: "scout" }], onChange: setAgent }}
				chips={[{ id: "unread", label: "Unread" }, { id: "working", label: "Working" }, { id: "pinned", label: "Pinned" }]}
				pressed={pressed}
				onChange={setPressed}
			/>
		</div>
	);
}

function OneOfFilters() {
	const [kind, setKind] = useState<AutomationKind>("all");
	return (
		<div className="w-64 text-sm">
			<ChoiceChips
				chips={[{ id: "all", label: "All" }, { id: "sources", label: "Sources" }, { id: "schedules", label: "Schedules" }, { id: "routes", label: "Routes" }]}
				value={kind}
				onChange={setKind}
			/>
		</div>
	);
}

export const LensChips: Story = { args: { start: "all" }, render: () => <MultiFilters /> };

export const LensChipsOneOf: Story = { args: { start: "automations" }, render: () => <OneOfFilters /> };
