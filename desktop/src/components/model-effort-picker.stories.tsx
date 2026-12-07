import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { fn } from "storybook/test";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { ModelEffortPicker, type ModelEffortPickerProps } from "./model-effort-picker.tsx";

const MODELS = [
	"anthropic/claude-opus-4-6",
	"anthropic/claude-sonnet-4-6",
	"acp-antigravity-acp/default",
	"openai-codex/gpt-5.4",
	"openai-codex/gpt-5.4-mini",
];

function Held(args: ModelEffortPickerProps) {
	const [model, setModel] = useState<string | undefined>(args.model);
	const [thinking, setThinking] = useState<string>(args.thinking);
	const modelOverride = Boolean(model && args.defaultModel && model !== args.defaultModel);
	const thinkingOverride = Boolean(args.defaultThinking && thinking !== args.defaultThinking);
	return (
		<div className="flex h-112 w-120 items-end">
			<InputGroup>
				<InputGroupAddon align="block-end" className="@container/bar">
					<ModelEffortPicker
						{...args}
						model={model}
						modelOverride={args.modelOverride ?? modelOverride}
						thinking={thinking}
						thinkingOverride={args.thinkingOverride ?? thinkingOverride}
						onPickModel={(next) => {
							args.onPickModel(next);
							setModel(next ?? args.defaultModel);
						}}
						onPickThinking={(next) => {
							args.onPickThinking(next);
							setThinking(next ?? args.defaultThinking ?? "medium");
						}}
					/>
				</InputGroupAddon>
			</InputGroup>
		</div>
	);
}

const meta = {
	title: "Components/ModelEffortPicker",
	component: ModelEffortPicker,
	parameters: { layout: "centered" },
	args: {
		agent: "dev",
		model: "acp-antigravity-acp/default",
		defaultModel: "acp-antigravity-acp/default",
		thinking: "medium",
		defaultThinking: "medium",
		models: MODELS,
		onPickModel: fn(),
		onPickThinking: fn(),
		onConnectModel: fn(),
	},
	render: (args) => <Held {...args} />,
} satisfies Meta<typeof ModelEffortPicker>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Open: Story = {
	args: { open: true },
};

export const Overridden: Story = {
	args: {
		open: true,
		model: "anthropic/claude-opus-4-6",
		thinking: "xhigh",
	},
};

export const Empty: Story = {
	args: {
		open: true,
		model: undefined,
		defaultModel: undefined,
		models: [],
	},
};
