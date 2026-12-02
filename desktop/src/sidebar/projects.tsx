import { ChevronDownIcon, ChevronRightIcon, EllipsisIcon, FolderIcon, GitBranchIcon, GitBranchPlusIcon, GitMergeIcon, PlusIcon, StarIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "cn";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { SidebarGroup, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { contextMenu } from "@/components/page-menu";
import { StatusMark } from "@/components/status-mark";
import { type FolderView, type Project, projectEntries, projectKey, sectionStanding, type WorktreeGroup, worktreeKey } from "../lenses.ts";
import { store } from "../model.ts";
import { baseName, plural, tilde } from "../text.ts";
import { agentEntries, oneAgent, StartWith } from "./add-menu.tsx";
import { EntryRows, indent, slot } from "./rows.tsx";
import { LensSection } from "./section.tsx";

/**
 * A worktree under its folder: its line folds the conversations in it, as every line does. What is done with the
 * worktree (merge it, update it, discard it) is on its own button and in its menu (right click, or More), with its pin.
 */
function WorktreeLine({ group }: { group: WorktreeGroup }) {
	const s = store;
	const holder = group.entries[0];
	const key = worktreeKey(group.path);
	const open = s.sectionOpen(key);
	const pinned = s.lensPins.has(key);
	const mark = sectionStanding(s.entriesStanding(group.entries), open);
	const act = async () => {
		if (holder) await s.openWorktree(holder.agent, holder.c.session);
	};
	const menu = async (where?: { x: number; y: number }) => {
		const picked = await contextMenu(
			[
				{ id: "act", label: "Merge, Update or Discard…" },
				{ id: "sep", label: "", separator: true },
				{ id: "pin", label: pinned ? "Unpin" : "Pin" },
			],
			where,
		);
		if (picked === "act") await act();
		if (picked === "pin") s.toggleLensPin(key);
	};
	return (
		<Collapsible open={open} onOpenChange={() => s.toggleSection(key)} render={<div data-slot="worktree" data-state={open ? "open" : "closed"} className="flex flex-col" />}>
			<SidebarMenu>
				<SidebarMenuItem data-slot="worktree-line" data-worktree={group.branch} data-pinned={pinned || undefined} className="[-webkit-app-region:no-drag]" onContextMenu={(e) => (e.preventDefault(), void menu())}>
					<CollapsibleTrigger render={<SidebarMenuButton className={cn(indent(0, true), "group-hover/menu-item:pr-14! group-focus-within/menu-item:pr-14! max-md:pr-14!")} title={`${group.branch} in ${tilde(group.repo)}, made from ${group.base}`} />}>
						{/* Under the folder's icon, in a slot of its width: the branch and its name then start where the folder's name starts. */}
						<span className={slot(true)}>{open ? <ChevronDownIcon className="text-faint" /> : <ChevronRightIcon className="text-faint" />}</span>
						{pinned ? <StarIcon className="text-faint" /> : <GitBranchIcon className="text-faint" />}
						<code className="min-w-0 flex-1 truncate">{group.branch}</code>
						{mark ? <StatusMark standing={mark} /> : null}
					</CollapsibleTrigger>
					<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover className="right-7" data-worktree-action="more" aria-haspopup="menu" aria-label={`More for ${group.branch}`} onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); void menu({ x: at.left, y: at.bottom }); }} />}><EllipsisIcon /></TooltipTrigger><TooltipContent>{`Pin ${group.branch} and more`}</TooltipContent></HoverTooltip>
					<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover data-worktree-action="act" aria-label={`Merge, update or discard ${group.branch}`} onClick={() => void act()} />}><GitMergeIcon /></TooltipTrigger><TooltipContent>{`Merge, update or discard ${group.branch}`}</TooltipContent></HoverTooltip>
				</SidebarMenuItem>
			</SidebarMenu>
			<CollapsibleContent>
				<EntryRows label={`Conversations in the worktree ${group.branch}`} entries={group.entries} inset={1} wide />
			</CollapsibleContent>
		</Collapsible>
	);
}

/**
 * A folder in the list by folder, drawn as an agent's line is in the list by agent: the line folds what is under it
 * (its conversations, and each of its worktrees with the conversations in it) and is the folder itself: its name (the
 * owner's, where they gave it one) and where it lies, what its conversations call for, and its own buttons (a new
 * conversation in it, a new worktree of it, More). Its right click and More are the folder's menu.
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
	const fresh = (agent: string) => s.openFolder(project.folder, agent, false, true);
	const inWorktree = async (agent: string) => {
		const worktree = await s.pick({ title: `Name of the new worktree in ${name}`, items: [], free: true, placeholder: "A short name, such as dark-mode" });
		if (worktree?.trim()) await s.openFolder(project.folder, agent, worktree.trim());
	};
	const menu = async (where?: { x: number; y: number }) => {
		// With one agent shown both are with it; with several, each is a submenu of the agents, as on the line's buttons.
		const one = oneAgent();
		const picked = await contextMenu(
			[
				{ id: one ? `new:${one.id}` : "new", label: `New Conversation in ${name}`, ...(one ? {} : { items: agentEntries("new:") }) },
				{ id: one ? `worktree:${one.id}` : "worktree", label: "New Worktree…", ...(one ? {} : { items: agentEntries("worktree:") }) },
				{ id: "sep", label: "", separator: true },
				{ id: "rename", label: "Rename…" },
				...(name === own ? [] : [{ id: "own-name", label: `Call It ${own} Again` }]),
				{ id: "pin", label: pinned ? "Unpin" : "Pin" },
			],
			where,
		);
		if (picked?.startsWith("new:")) await fresh(picked.slice(4));
		if (picked?.startsWith("worktree:")) await inWorktree(picked.slice(9));
		if (picked === "rename") await s.renameProject(project.folder);
		if (picked === "own-name") s.nameProject(project.folder);
		if (picked === "pin") s.toggleLensPin(key);
	};
	return (
		<Collapsible open={open} onOpenChange={() => s.toggleSection(key)} render={<div data-slot="project" data-section={key} data-folder={project.folder} data-state={open ? "open" : "closed"} data-pinned={pinned || undefined} className="flex flex-col" />}>
			<SidebarMenu>
				<SidebarMenuItem className="[-webkit-app-region:no-drag]" onContextMenu={(e) => (e.preventDefault(), void menu())}>
					{/* Room for its three buttons with the pointer or the keyboard on the line (see the agent's line). */}
					<CollapsibleTrigger render={<SidebarMenuButton data-slot="project-line" className="group-hover/menu-item:pr-20! group-focus-within/menu-item:pr-20! max-md:pr-20!" title={`${project.folder}: ${plural(project.count, "conversation")}`} />}>
						{open ? <ChevronDownIcon className="text-faint" /> : <ChevronRightIcon className="text-faint" />}
						{/* The icon stands where an agent's avatar stands, so that names start at the same place in both lists. */}
						<span className="grid size-6 flex-none place-items-center"><Icon className="text-faint" /></span>
						<span className="flex min-w-0 flex-1 items-baseline gap-2">
							<span data-slot="project-name" className="min-w-0 flex-initial truncate font-semibold">{name}</span>
							{within ? <span className="min-w-0 flex-1 truncate text-xs text-faint">{within}</span> : null}
						</span>
						{mark ? <StatusMark standing={mark} /> : null}
					</CollapsibleTrigger>
					<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover className="right-13" data-project-action="more" aria-haspopup="menu" aria-label={`More for ${name}`} onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); void menu({ x: at.left, y: at.bottom }); }} />}><EllipsisIcon /></TooltipTrigger><TooltipContent>{`Rename ${name}, pin it and more`}</TooltipContent></HoverTooltip>
					<StartWith render={<SidebarMenuAction showOnHover className="right-7" data-project-action="worktree" aria-label={`New worktree in ${name}`} />} label={`New worktree in ${name} with`} tooltip={(agent) => (agent ? `New worktree in ${name}, with ${agent}` : `New worktree in ${name}: pick the agent`)} onPick={(agent) => void inWorktree(agent)}><GitBranchPlusIcon /></StartWith>
					<StartWith render={<SidebarMenuAction data-project-action="new" aria-label={`New conversation in ${name}`} />} label={`New conversation in ${name} with`} tooltip={(agent) => (agent ? `New conversation in ${name}, with ${agent}` : `New conversation in ${name}: pick the agent`)} onPick={(agent) => void fresh(agent)}><PlusIcon /></StartWith>
				</SidebarMenuItem>
			</SidebarMenu>
			<CollapsibleContent className="flex flex-col">
				{project.entries.length ? <EntryRows label={`Conversations in ${name}`} entries={project.entries} wide /> : null}
				{project.worktrees.map((w) => <WorktreeLine key={w.path} group={w} />)}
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
				<LensSection name="no-folder" label="No folder" standing={s.entriesStanding(view.loose)}>
					<EntryRows label="Conversations that work in no folder" entries={view.loose} inset={1} />
				</LensSection>
			) : null}
		</div>
	);
}
