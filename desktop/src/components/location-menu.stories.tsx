import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import type { WorktreeInfo } from "../api.ts";
import { LocationMenu as Menu, type LocationMenuProps, type LocationWorktree } from "./location-menu.tsx";

const meta = { title: "Components/LocationMenu", component: Menu, parameters: { layout: "padded" } } satisfies Meta<typeof Menu>;
export default meta;
type Story = StoryObj<typeof meta>;

const worktree: LocationWorktree = {
	branch: "pine/smxaiy8xb",
	base: "next",
	path: "/Users/owner/code/pmndre/pine/.pine/worktrees/smxaiy8xb",
	repo: "/Users/owner/code/pmndre/pine",
};

const ahead: WorktreeInfo = {
	...worktree,
	ahead: 2,
	behind: 1,
	dirty: 0,
	merged: false,
	mergeable: true,
};

const merged: WorktreeInfo = {
	...worktree,
	ahead: 0,
	behind: 0,
	dirty: 0,
	merged: true,
	mergeable: true,
};

const dirty: WorktreeInfo = {
	...worktree,
	ahead: 1,
	behind: 0,
	dirty: 3,
	merged: false,
	mergeable: true,
};

function Head(props: LocationMenuProps) {
	return (
		<div className="flex h-10 max-w-xl items-center gap-2 rounded-xl border bg-background px-2 text-xs">
			<Breadcrumb className="min-w-0 shrink">
				<BreadcrumbList className="flex-nowrap text-xs">
					<BreadcrumbItem className="max-w-56 shrink-0">
						<Menu {...props} />
					</BreadcrumbItem>
					<BreadcrumbSeparator className="shrink-0" />
					<BreadcrumbItem className="min-w-0 shrink">
						<BreadcrumbPage className="truncate">new conversation</BreadcrumbPage>
					</BreadcrumbItem>
				</BreadcrumbList>
			</Breadcrumb>
		</div>
	);
}

const common = {
	revealLabel: "Show in Finder",
	onCopy: fn(),
	onReveal: fn(),
	onOpenTerminal: fn(),
	onWorktreeAction: fn(),
	onManageWorktree: fn(),
	onMakeWorktree: fn(),
	onChangeFolder: fn(),
};

export const WorktreeAhead: Story = {
	args: { ...common, folder: worktree.path, worktree, worktreeInfo: ahead, defaultOpen: true },
	render: (args) => <Head {...args} />,
};

export const WorktreeMerged: Story = {
	args: { ...common, folder: worktree.path, worktree, worktreeInfo: merged, defaultOpen: true },
	render: (args) => <Head {...args} />,
};

export const WorktreeDirty: Story = {
	args: { ...common, folder: worktree.path, worktree, worktreeInfo: dirty, defaultOpen: true },
	render: (args) => <Head {...args} />,
};

export const GitFolder: Story = {
	args: { ...common, folder: "/Users/owner/code/pmndre/pine", branch: "next", defaultOpen: true },
	render: (args) => <Head {...args} />,
};

export const PlainFolder: Story = {
	args: { ...common, folder: "/Users/owner/Documents/notes", onMakeWorktree: undefined, defaultOpen: true },
	render: (args) => <Head {...args} />,
};
