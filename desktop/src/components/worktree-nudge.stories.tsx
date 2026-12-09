import type { Meta, StoryObj } from "@storybook/react-vite";
import { WorktreeNudgeBar } from "./worktree-nudge.tsx";

const meta = {
	component: WorktreeNudgeBar,
	decorators: [(Story) => <div className="mx-auto max-w-3xl p-6"><Story /></div>],
	args: {
		onAttach: () => {},
		onDismiss: () => {},
		onOpenFolderMenu: () => {},
	},
} satisfies Meta<typeof WorktreeNudgeBar>;
export default meta;

type Story = StoryObj<typeof meta>;

/** One orphan linked worktree detected, with an open PR. */
export const SingleWorktreeWithPr: Story = {
	args: {
		candidates: [
			{
				kind: "worktree",
				path: "/Users/dev/code/pine/.pine/worktrees/fix-pr-chip",
				repo: "/Users/dev/code/pine",
				label: "pine",
				branch: "pine/fix-pr-chip",
				pr: { number: 418, state: "open" },
				at: 1,
			},
		],
	},
};

/** One orphan linked worktree queued to attach after the active turn completes. */
export const AttachingAfterTurn: Story = {
	args: {
		candidates: [
			{
				kind: "worktree",
				path: "/Users/dev/code/pine/.pine/worktrees/fix-pr-chip",
				repo: "/Users/dev/code/pine",
				label: "pine",
				branch: "pine/fix-pr-chip",
				at: 1,
			},
		],
		pendingPath: "/Users/dev/code/pine/.pine/worktrees/fix-pr-chip",
	},
};

/** Multiple orphan linked worktrees touched in the same conversation. */
export const MultipleWorktrees: Story = {
	args: {
		candidates: [
			{
				kind: "worktree",
				path: "/Users/dev/code/pine/.pine/worktrees/fix-pr-chip",
				repo: "/Users/dev/code/pine",
				label: "pine",
				branch: "pine/fix-pr-chip",
				pr: { number: 418, state: "open" },
				at: 2,
			},
			{
				kind: "worktree",
				path: "/Users/dev/code/pine/.pine/worktrees/docs-nudge",
				repo: "/Users/dev/code/pine",
				label: "pine",
				branch: "pine/docs-nudge",
				at: 1,
			},
		],
	},
};

/** Main repository checkout edited directly without a linked worktree: info-only reminder. */
export const MainRepoInfoOnly: Story = {
	args: {
		candidates: [
			{
				kind: "repo",
				path: "/Users/dev/code/pine",
				repo: "/Users/dev/code/pine",
				label: "pine",
				at: 1,
			},
		],
	},
};
