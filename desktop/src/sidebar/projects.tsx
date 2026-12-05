import { ChevronDownIcon, ChevronRightIcon, EllipsisIcon, FolderIcon, GitBranchIcon, GitBranchPlusIcon, MessageSquarePlusIcon, PlusIcon, StarIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarGroup, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { contextMenu } from "@/components/page-menu";
import { StatusMark } from "@/components/status-mark";
import { bridge } from "../bridge.ts";
import { SHOW_IN } from "../FileActions.tsx";
import { type FolderView, type Project, projectEntries, projectKey, sectionStanding } from "../lenses.ts";
import { store } from "../model.ts";
import { baseName, plural, tilde } from "../text.ts";
import { agentEntries, AgentItems, oneAgent, StartWith } from "./add-menu.tsx";
import { GitCounts, gitTitle } from "./git.tsx";
import { EntryRows } from "./rows.tsx";
import { LensSection } from "./section.tsx";

/**
 * The `+` button on a git repository folder's line: a menu to start a new conversation in the folder or as a new
 * worktree. With one agent shown each acts directly with it; with several, each is a submenu of the agents shown.
 */
function ProjectAdd({ name, onNew, onWorktree }: { name: string; onNew: (agent: string) => void; onWorktree: (agent: string) => void }) {
	const one = oneAgent();
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuAction data-project-action="new" aria-label={`New in ${name}`} />} />}>
					<PlusIcon />
				</TooltipTrigger>
				<TooltipContent side="bottom">{one ? `New in ${name}, with ${one.id}` : `New in ${name}`}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="end" className="w-fit min-w-44">
				<DropdownMenuGroup>
					{one ? (
						<>
							<DropdownMenuItem data-project-action="new-conversation" data-agent={one.id} onClick={() => onNew(one.id)}>
								<MessageSquarePlusIcon />
								New conversation
							</DropdownMenuItem>
							<DropdownMenuItem data-project-action="new-worktree" data-agent={one.id} onClick={() => onWorktree(one.id)}>
								<GitBranchPlusIcon />
								As worktree
							</DropdownMenuItem>
						</>
					) : (
						<>
							<DropdownMenuSub>
								<DropdownMenuSubTrigger data-project-action="new-conversation">
									<MessageSquarePlusIcon />
									New conversation
								</DropdownMenuSubTrigger>
								<DropdownMenuSubContent className="w-fit min-w-44">
									<DropdownMenuGroup>
										<AgentItems onPick={(agent) => agent && onNew(agent)} />
									</DropdownMenuGroup>
								</DropdownMenuSubContent>
							</DropdownMenuSub>
							<DropdownMenuSub>
								<DropdownMenuSubTrigger data-project-action="new-worktree">
									<GitBranchPlusIcon />
									As worktree
								</DropdownMenuSubTrigger>
								<DropdownMenuSubContent className="w-fit min-w-44">
									<DropdownMenuGroup>
										<AgentItems onPick={(agent) => agent && onWorktree(agent)} />
									</DropdownMenuGroup>
								</DropdownMenuSubContent>
							</DropdownMenuSub>
						</>
					)}
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/**
 * A folder in the list by folder, drawn as an agent's line is in the list by agent: the line folds what is under it
 * (its conversations, including those running in a worktree of the repository) and is the folder itself: its name (the
 * owner's, where they gave it one) and where it lies, what its conversations call for, and its own buttons (`+` to
 * start a new conversation — or a worktree, on a git repository — and More). Its right click and More are the folder's
 * menu.
 */
function ProjectLine({ project }: { project: Project }) {
	const s = store;
	const key = projectKey(project.folder);
	const open = s.sectionOpen(key);
	const own = baseName(project.folder);
	const name = s.projectName(project.folder);
	const pinned = s.lensPins.has(key);
	// Where it lies: the folders above it; under a name of the owner's, the whole path, since the name no longer says the last part.
	const within = name === own ? tilde(project.folder).slice(0, -own.length).replace(/\/+$/, "") : tilde(project.folder);
	const mark = sectionStanding(s.entriesStanding(projectEntries(project)), open);
	const Icon = pinned ? StarIcon : FolderIcon;
	const isRepo = project.entries.some((e) => e.c.repo || e.c.worktree);
	const git = s.folderGit(project.folder);
	const gitSummary = git ? gitTitle(git, "folder") : "";
	const fresh = (agent: string) => s.openFolder(project.folder, agent, false, true);
	const inWorktree = (agent: string) => s.openFolder(project.folder, agent, true);
	const menu = async (where?: { x: number; y: number }) => {
		// With one agent shown both are with it; with several, each is a submenu of the agents, as on the line's buttons.
		const one = oneAgent();
		const showIn = SHOW_IN[s.platform] ?? SHOW_IN.darwin;
		const picked = await contextMenu(
			[
				{ id: one ? `new:${one.id}` : "new", label: `New Conversation in ${name}`, ...(one ? {} : { items: agentEntries("new:") }) },
				...(isRepo ? [{ id: one ? `worktree:${one.id}` : "worktree", label: "New Worktree", ...(one ? {} : { items: agentEntries("worktree:") }) }] : []),
				{ id: "sep-copy", label: "", separator: true },
				{ id: "copy-path", label: "Copy Path" },
				...(git?.branch ? [{ id: "copy-branch", label: "Copy Branch" }] : []),
				...(!s.remote ? [{ id: "reveal", label: showIn }] : []),
				{ id: "sep", label: "", separator: true },
				{ id: "rename", label: "Rename…" },
				...(name === own ? [] : [{ id: "own-name", label: `Call It ${own} Again` }]),
				{ id: "pin", label: pinned ? "Unpin" : "Pin" },
			],
			where,
		);
		if (picked?.startsWith("new:")) await fresh(picked.slice(4));
		if (picked?.startsWith("worktree:")) await inWorktree(picked.slice(9));
		if (picked === "copy-path") await s.copyText(project.folder, "Copied the path.");
		if (picked === "copy-branch" && git?.branch) await s.copyText(git.branch, `Copied ${git.branch}.`);
		if (picked === "reveal") void bridge.reveal(project.folder);
		if (picked === "rename") await s.renameProject(project.folder);
		if (picked === "own-name") s.nameProject(project.folder);
		if (picked === "pin") s.toggleLensPin(key);
	};
	return (
		<Collapsible open={open} onOpenChange={() => s.toggleSection(key)} render={<div data-slot="project" data-section={key} data-folder={project.folder} data-state={open ? "open" : "closed"} data-pinned={pinned || undefined} className="flex flex-col" />}>
			<SidebarMenu>
				<SidebarMenuItem onContextMenu={(e) => (e.preventDefault(), void menu())}>
					{/* Room for its buttons with the pointer or the keyboard on the line (see the agent's line). */}
					<CollapsibleTrigger render={<SidebarMenuButton data-slot="project-line" className="group-hover/menu-item:pr-14! group-focus-within/menu-item:pr-14! max-md:pr-14!" title={`${project.folder}: ${plural(project.count, "conversation")}${gitSummary ? ` · ${gitSummary}` : ""}`} />}>
						{open ? <ChevronDownIcon className="text-faint" /> : <ChevronRightIcon className="text-faint" />}
						{/* The icon stands where an agent's avatar stands, so that names start at the same place in both lists. */}
						<span className="grid size-6 flex-none place-items-center"><Icon className="text-faint" /></span>
						<span className="flex min-w-0 flex-1 items-center gap-2">
							<span data-slot="project-name" className="min-w-0 flex-initial truncate font-semibold">{name}</span>
							{git?.branch ? (
								<Badge variant="secondary" data-slot="project-branch" className="min-w-0 max-w-24">
									<GitBranchIcon data-icon="inline-start" />
									<span className="truncate font-mono">{git.branch}</span>
								</Badge>
							) : within ? (
								<span className="min-w-0 flex-1 truncate text-xs text-faint">{within}</span>
							) : null}
						</span>
						{git ? <GitCounts git={git} /> : null}
						{mark ? <StatusMark standing={mark} /> : null}
					</CollapsibleTrigger>
					<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover className="right-7" data-project-action="more" aria-haspopup="menu" aria-label={`More for ${name}`} onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); void menu({ x: at.left, y: at.bottom }); }} />}><EllipsisIcon /></TooltipTrigger><TooltipContent>{`Rename ${name}, pin it and more`}</TooltipContent></HoverTooltip>
					{isRepo ? (
						<ProjectAdd name={name} onNew={(agent) => void fresh(agent)} onWorktree={(agent) => void inWorktree(agent)} />
					) : (
						<StartWith render={<SidebarMenuAction data-project-action="new" aria-label={`New conversation in ${name}`} />} label={`New conversation in ${name} with`} tooltip={(agent) => (agent ? `New conversation in ${name}, with ${agent}` : `New conversation in ${name}: pick the agent`)} onPick={(agent) => void fresh(agent)}><PlusIcon /></StartWith>
					)}
				</SidebarMenuItem>
			</SidebarMenu>
			<CollapsibleContent className="flex flex-col">
				{project.entries.length ? <EntryRows label={`Conversations in ${name}`} entries={project.entries} wide /> : null}
			</CollapsibleContent>
		</Collapsible>
	);
}

/** The list by folder: every folder with its conversations and worktrees, pinned ones first, then what works in no folder. */
export function FolderSections({ view }: { view: FolderView }) {
	const s = store;
	const list = useRef<HTMLDivElement>(null);
	const reveal = s.pendingProjectReveal;
	useEffect(() => {
		if (!reveal) return;
		const folder = s.consumeProjectReveal();
		if (folder) list.current?.querySelector(`[data-folder="${CSS.escape(folder)}"]`)?.scrollIntoView({ block: "nearest" });
	}, [reveal, s]);
	return (
		<div ref={list} className="flex flex-col">
			{view.projects.length ? <SidebarGroup data-slot="lens-section" data-section="folders" className="gap-2 pt-0">{view.projects.map((p) => <ProjectLine key={p.folder} project={p} />)}</SidebarGroup> : null}
			{view.loose.length ? (
				<LensSection name="no-folder" label={view.projects.length ? "No folder" : undefined} standing={s.entriesStanding(view.loose)}>
					<EntryRows label={view.projects.length ? "Conversations that work in no folder" : "Conversations"} entries={view.loose} inset={view.projects.length ? 1 : 0} />
				</LensSection>
			) : null}
		</div>
	);
}
