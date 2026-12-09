import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import type { SentDesignPin, SentDesignSelection } from "../../../src/design.ts";
import { DesignPinChip, DesignSelectionChip } from "./design-chip.tsx";

const meta = { title: "Components/DesignChip", component: DesignSelectionChip } satisfies Meta<typeof DesignSelectionChip>;
export default meta;
type Story = StoryObj<typeof meta>;

const canvasSelection: SentDesignSelection = {
	file: "flyer.html",
	nodeId: "n4",
	tag: "h1",
	id: "hero",
	selector: "main#flyer > h1#hero.title",
	lines: { start: 18, end: 18 },
	text: "Spring Meetup",
	source: "canvas",
};

const browserSelection: SentDesignSelection = {
	file: "https://example.com/pricing",
	tag: "button",
	selector: "section.plans > button.cta",
	text: "Start free trial",
	source: "browser",
};

const canvasPin: SentDesignPin = {
	id: "p1",
	file: "flyer.html",
	nodeId: "n4",
	tag: "h1",
	selector: "main#flyer > h1#hero.title",
	lines: { start: 18, end: 18 },
	text: "Spring Meetup",
	note: "Use Playfair Display and warm terracotta",
	source: "canvas",
};

const browserPin: SentDesignPin = {
	id: "p2",
	file: "https://example.com/pricing",
	tag: "button",
	selector: "section.plans > button.cta",
	text: "Start free trial",
	note: "Increase contrast on hover",
	source: "browser",
};

export const Selection: Story = {
	args: {
		selection: canvasSelection,
		tooltip: `Selected in Design (${canvasSelection.selector}) — attached to your next message`,
		onOpen: fn(),
		onRemove: fn(),
	},
};

/** In a sent message: no ×. */
export const SelectionSent: Story = { args: { selection: canvasSelection, onOpen: fn() } };

/** In a read-only summary card (e.g. FirstPromptTitle): no button or hover state. */
export const SelectionStatic: Story = { args: { selection: canvasSelection } };

export const BrowserSelection: Story = {
	args: {
		selection: browserSelection,
		tooltip: `Selected in Browser (${browserSelection.selector}) — attached to your next message`,
		onOpen: fn(),
		onRemove: fn(),
	},
};

export const Pin: Story = {
	args: { selection: canvasSelection },
	render: () => <DesignPinChip pin={canvasPin} index={1} showNote onOpen={fn()} onRemove={fn()} />,
};

/** In a sent message: no ×, note shown below the chip. */
export const PinSent: Story = {
	args: { selection: canvasSelection },
	render: () => <DesignPinChip pin={canvasPin} index={1} onOpen={fn()} />,
};

export const PinStatic: Story = {
	args: { selection: canvasSelection },
	render: () => <DesignPinChip pin={canvasPin} index={1} />,
};

export const BrowserPin: Story = {
	args: { selection: browserSelection },
	render: () => <DesignPinChip pin={browserPin} index={2} showNote onOpen={fn()} onRemove={fn()} />,
};
