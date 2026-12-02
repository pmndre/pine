import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, waitFor } from "storybook/test";
import { Button } from "@/components/ui/button";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { ScrollContent } from "./scroll-content.tsx";

function VerticalDemo() {
	const [many, setMany] = useState(true);
	const items = many ? Array.from({ length: 16 }, (_, i) => `item-${i + 1}`) : ["item-1", "item-2"];
	return (
		<div className="flex w-56 flex-col gap-2">
			<Button size="sm" variant="outline" data-action="toggle" onClick={() => setMany((v) => !v)}>
				{many ? "Shorten" : "Expand"}
			</Button>
			<ScrollArea className="flex h-40 min-w-0 flex-col rounded-md border *:data-[slot=scroll-area-viewport]:scroll-fade">
				<ScrollContent className="flex flex-col gap-1 p-2">
					<div className="flex min-w-0 items-center gap-2">
						<span className="min-w-0 flex-1 truncate">a-very-long-single-line-item-that-must-truncate-inside-a-vertical-scroll-area</span>
					</div>
					{items.map((item) => (
						<div key={item} className="text-sm">
							{item}
						</div>
					))}
				</ScrollContent>
			</ScrollArea>
		</div>
	);
}

function HorizontalDemo() {
	const [wide, setWide] = useState(true);
	return (
		<div className="flex w-56 flex-col gap-2">
			<Button size="sm" variant="outline" data-action="toggle" onClick={() => setWide((v) => !v)}>
				{wide ? "Narrow" : "Widen"}
			</Button>
			<ScrollArea className="flex min-w-0 flex-col rounded-md border *:data-[slot=scroll-area-viewport]:scroll-fade-x">
				<ScrollContent className="min-w-fit p-2">
					<div className={wide ? "w-96 whitespace-nowrap" : "w-32 whitespace-nowrap"}>{wide ? "wide-content" : "short"}</div>
				</ScrollContent>
				<ScrollBar orientation="horizontal" />
			</ScrollArea>
		</div>
	);
}

const meta = {
	title: "Components/ScrollContent",
	component: VerticalDemo,
	parameters: { layout: "centered" },
} satisfies Meta<typeof VerticalDemo>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Shrinking content inside a fixed-height ScrollArea hides the vertical scrollbar without breaking horizontal truncation. */
export const VerticalShrink: Story = {
	play: async ({ canvasElement, userEvent }) => {
		const viewport = await waitFor(() => canvasElement.querySelector<HTMLElement>("[data-slot=scroll-area-viewport]")!);
		const scrollbar = () => canvasElement.querySelector("[data-slot=scroll-area-scrollbar][data-orientation=vertical]");
		await waitFor(() => expect(scrollbar()).not.toBeNull());
		await expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth);

		await userEvent.click(canvasElement.querySelector("[data-action=toggle]")!);
		await waitFor(() => expect(viewport.scrollHeight).toBeLessThanOrEqual(viewport.clientHeight));
		await waitFor(() => expect(scrollbar()).toBeNull());

		await userEvent.click(canvasElement.querySelector("[data-action=toggle]")!);
		await waitFor(() => expect(scrollbar()).not.toBeNull());
	},
};

/** With `min-w-fit`, horizontal content overflow updates the horizontal scrollbar when narrowed or widened. */
export const HorizontalShrink: Story = {
	render: () => <HorizontalDemo />,
	play: async ({ canvasElement, userEvent }) => {
		const viewport = await waitFor(() => canvasElement.querySelector<HTMLElement>("[data-slot=scroll-area-viewport]")!);
		const scrollbar = () => canvasElement.querySelector("[data-slot=scroll-area-scrollbar][data-orientation=horizontal]");
		await waitFor(() => expect(scrollbar()).not.toBeNull());

		await userEvent.click(canvasElement.querySelector("[data-action=toggle]")!);
		await waitFor(() => expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth));
		await waitFor(() => expect(scrollbar()).toBeNull());

		await userEvent.click(canvasElement.querySelector("[data-action=toggle]")!);
		await waitFor(() => expect(scrollbar()).not.toBeNull());
	},
};
