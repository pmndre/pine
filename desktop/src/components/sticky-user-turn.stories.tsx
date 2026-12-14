import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChatScrollArea, ChatScrollButton, ChatScrollContent, ChatScrollItem, ChatScrollProvider, ChatScrollViewport } from "@/components/chat-scroll";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent } from "@/components/ui/message";
import { StickyUserTurn, type StickyUserTurnProps } from "./sticky-user-turn";

const SVG_SHOT_1 =
	"data:image/svg+xml;utf8," +
	encodeURIComponent(
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="120" height="80" fill="#10131a"/><rect x="8" y="8" width="104" height="12" rx="3" fill="#1c212e"/><rect x="8" y="26" width="60" height="44" rx="4" fill="#171c26" stroke="#2c3344"/><circle cx="62" cy="56" r="12" fill="none" stroke="#d0679d" stroke-width="2.5"/></svg>',
	);

const SVG_SHOT_2 =
	"data:image/svg+xml;utf8," +
	encodeURIComponent(
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="120" height="80" fill="#111520"/><rect x="8" y="8" width="104" height="22" rx="4" fill="#1f2636"/><rect x="8" y="36" width="76" height="34" rx="4" fill="#1c2e26" stroke="#366248"/></svg>',
	);

const SVG_SHOT_3 =
	"data:image/svg+xml;utf8," +
	encodeURIComponent(
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="120" height="80" fill="#131622"/><rect x="10" y="10" width="46" height="8" rx="2" fill="#7bb4f5"/><rect x="10" y="26" width="100" height="18" rx="4" fill="#23293a"/><rect x="10" y="50" width="68" height="18" rx="4" fill="#23293a"/></svg>',
	);

const NOOP = () => {};

function Frame({
	width = "760px",
	height = "92px",
	children,
}: {
	width?: string;
	height?: string;
	children: React.ReactNode;
}) {
	return (
		<div
			className="@container relative max-w-[calc(100vw-2rem)] overflow-visible rounded-xl border bg-background"
			style={{ width, height }}
		>
			{children}
		</div>
	);
}

const meta: Meta<typeof StickyUserTurn> = {
	title: "Components/StickyUserTurn",
	component: StickyUserTurn,
	parameters: { layout: "centered" },
};

export default meta;
type Story = StoryObj<typeof StickyUserTurn>;

export const ShortText: Story = {
	render: () => (
		<Frame>
			<StickyUserTurn
				alwaysVisible
				text="Add a keyboard shortcut to toggle the Design pane."
				onJump={NOOP}
			/>
		</Frame>
	),
};

export const LongMultiline: Story = {
	render: () => (
		<Frame>
			<StickyUserTurn
				alwaysVisible
				text={"Check https://drafts.csswg.org/scroll-animations-1/ first, then:\n1. Add a dedicated stuck view with zero layout shift\n2. Avoid duplicating Turn 1 under ConvHead\n3. Support full-message peek popover on click"}
				at={Date.now() - 6 * 60_000}
				onJump={NOOP}
			/>
		</Frame>
	),
};

export const SingleImageOnly: Story = {
	render: () => (
		<Frame>
			<StickyUserTurn
				alwaysVisible
				text=""
				images={[{ url: SVG_SHOT_1, name: "CleanShot 2026-12-14 at 10.32.40@2x.png" }]}
				onJump={NOOP}
			/>
		</Frame>
	),
};

export const MultiImageOnly: Story = {
	render: () => (
		<Frame>
			<StickyUserTurn
				alwaysVisible
				text=""
				images={[
					{ url: SVG_SHOT_1, name: "CleanShot 10.32.png" },
					{ url: SVG_SHOT_2, name: "scroll-viewport.png" },
					{ url: SVG_SHOT_3, name: "peek-popover.png" },
				]}
				onJump={NOOP}
			/>
		</Frame>
	),
};

export const ImagesAndText: Story = {
	render: () => (
		<Frame>
			<StickyUserTurn
				alwaysVisible
				text="Make the last owner message sticky with a pure CSS scroll-driven animation and a dedicated stuck view."
				images={[
					{ url: SVG_SHOT_1, name: "CleanShot 10.32.png" },
					{ url: SVG_SHOT_2, name: "scroll-viewport.png" },
				]}
				at={Date.now() - 11 * 60_000}
				onJump={NOOP}
			/>
		</Frame>
	),
};

export const FilesAndReferences: Story = {
	render: () => (
		<Frame>
			<StickyUserTurn
				alwaysVisible
				text="Reuse the same progressive @supports timeline-scope pattern and keep the chips interactive."
				files={["Conversation.tsx", "index.css", "chat-scroll.tsx"]}
				references={[
					{ agent: "dev", session: "sticky-steps", title: "sticky steps breadcrumb", group: "pine" },
					{ agent: "dev", session: "design-chips", title: "design conv chips", group: "pine" },
				]}
				onJump={NOOP}
			/>
		</Frame>
	),
};

export const QuotesWithReplies: Story = {
	render: () => (
		<Frame>
			<StickyUserTurn
				alwaysVisible
				text=""
				quotes={[
					{
						text: "Option B floats a compact right-aligned bubble mirroring OwnerTurn and ChatScrollButton.",
						reply: "Yes, keep the right alignment and match ChatScrollButton's surface.",
					},
					{
						text: "Degrade cleanly with display: none outside @supports (timeline-scope).",
						reply: "Agreed, zero JS scroll listener fallback.",
					},
				]}
				onJump={NOOP}
			/>
		</Frame>
	),
};

const KITCHEN_SINK_PROPS: Omit<StickyUserTurnProps, "onJump"> = {
	alwaysVisible: true,
	text: "Combine the screenshots, referenced conversations, files, and quoted constraints into one compact stuck bar.\n\nEverything stays one line high when collapsed and opens in full when clicked.",
	images: [
		{ url: SVG_SHOT_1, name: "CleanShot 10.32.png" },
		{ url: SVG_SHOT_2, name: "scroll-viewport.png" },
	],
	files: ["Conversation.tsx", "index.css"],
	references: [{ agent: "dev", session: "sticky-steps", title: "sticky steps breadcrumb", group: "pine" }],
	quotes: [{ text: "Zero layout shift in ChatScrollViewport and zero JS scroll listeners." }],
	at: Date.now() - 11 * 60_000,
};

export const KitchenSink: Story = {
	render: () => (
		<Frame>
			<StickyUserTurn {...KITCHEN_SINK_PROPS} onJump={NOOP} />
		</Frame>
	),
};

export const ExpandedInPlace: Story = {
	render: () => (
		<div className="pb-64">
			<Frame height="280px">
				<StickyUserTurn {...KITCHEN_SINK_PROPS} defaultExpanded onJump={NOOP} />
			</Frame>
		</div>
	),
};

export const QueuedAndQuestionAnswer: Story = {
	render: () => (
		<div className="flex flex-col gap-4">
			<Frame>
				<StickyUserTurn
					alwaysVisible
					status="queued"
					text="Export the validated mockups at 2x once the build is green."
					onJump={NOOP}
				/>
			</Frame>
			<Frame>
				<StickyUserTurn
					alwaysVisible
					text="Q1: Option B\nQ2: Conversation"
					questionAnswer={{ count: 2, summary: "Placement: Option B · Scope: Conversation" }}
					onJump={NOOP}
				/>
			</Frame>
		</div>
	),
};

export const MobileNarrow: Story = {
	render: () => (
		<Frame width="360px">
			<StickyUserTurn {...KITCHEN_SINK_PROPS} onJump={NOOP} />
		</Frame>
	),
};

/** Interactive live CSS scroll-driven morph inside a real `ChatScrollArea`. Scroll down past the bubble and hover to expand in place. */
export const LiveScrollAnimation: Story = {
	render: () => (
		<div className="flex h-[520px] w-[720px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border bg-background">
			<div className="flex h-10 shrink-0 items-center justify-between border-b px-4 text-xs text-muted-foreground">
				<span className="truncate text-foreground">Scroll down past the last owner message to morph into the stuck bubble; hover to expand</span>
				<span className="tabular-nums">95k · 9%</span>
			</div>
			<ChatScrollProvider defaultScrollPosition="start">
				<ChatScrollArea className="@container-size min-h-0 flex-1" data-has-sticky-user="">
					<ChatScrollViewport>
						<ChatScrollContent className="mx-auto max-w-3xl px-7 pt-7 pb-12 [&_[data-slot=bubble-content]]:text-read [&_[data-slot=message]]:text-read">
							<ChatScrollItem messageId="1">
								<Message align="end">
									<MessageContent>
										<Bubble align="end" variant="muted">
											<BubbleContent>Earlier turn in the conversation (scroll above the last message to see the stuck view hide again).</BubbleContent>
										</Bubble>
									</MessageContent>
								</Message>
							</ChatScrollItem>
							<ChatScrollItem messageId="2">
								<p className="text-sm text-muted-foreground">Earlier assistant reply covering the initial scaffolding and design review.</p>
							</ChatScrollItem>
							<ChatScrollItem messageId="3" data-last-user-anchor="">
								<Message align="end">
									<MessageContent>
										<Bubble align="end" variant="muted">
											<BubbleContent className="whitespace-pre-wrap">{KITCHEN_SINK_PROPS.text}</BubbleContent>
										</Bubble>
									</MessageContent>
								</Message>
							</ChatScrollItem>
							{Array.from({ length: 14 }, (_, i) => (
								<ChatScrollItem key={i} messageId={`reply-${i}`}>
									<p className="text-sm leading-relaxed text-foreground">
										Step {i + 1}: long assistant trace and explanation scrolling below the last owner message so you can test the 1:1 CSS
										scroll-driven morph (`view-timeline` + `timeline-scope`) in real time.
									</p>
								</ChatScrollItem>
							))}
						</ChatScrollContent>
					</ChatScrollViewport>
					<StickyUserTurn alwaysVisible={false} text={KITCHEN_SINK_PROPS.text} onJump={NOOP} />
					<ChatScrollButton />
				</ChatScrollArea>
			</ChatScrollProvider>
		</div>
	),
};
