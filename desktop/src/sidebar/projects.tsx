import { FolderClosedIcon, FolderOpenIcon, GitBranchIcon, PlusIcon, StarIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { SidebarGroup, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { FilterChips, type LensScope } from "@/components/lens-bar";
import { type Project, projectKey, projects, type WorktreeGroup, worktreeKey } from "../lenses.ts";
import { store } from "../model.ts";
import { baseName, plural, tilde } from "../text.ts";
import { ConversationsSkeleton, EntryRows, INDENT, LensEmpty, pinnedFirst, pinMenu } from "./rows.tsx";

const PROJECT_CHIPS = [{ id: "pinned", label: "Pinned" }] as const;

export function ProjectsHeader() {
	const s = store;
	const f = s.lensFilters.projects;
	const scope: LensScope = {
		every: "All agents",
		label: "Show one agent's conversations",
		value: f.agent,
		options: s.agents.map((a) => ({ value: a.id, label: a.id })),
		onChange: (agent) => s.updateProjectsFilter({ agent }),
	};
	return (
		<FilterChips
			scope={scope}
			chips={PROJECT_CHIPS}
			pressed={f.pinned ? ["pinned"] : []}
			onChange={(values) => s.updateProjectsFilter({ pinned: values.includes("pinned") })}
		/>
	);
}

export function ProjectsAdd() {
	const s = store;
	const agent = s.lensFilters.projects.agent;
	const label = agent ? `Open a folder with ${agent}` : "Open a folder";
	const pickFolder = async () => {
		const dir = await s.chooseFolder(agent ? `Choose a folder for a conversation with ${agent}` : "Choose a folder for a conversation");
		if (dir) await s.openFolder(dir, agent);
	};
	return (
		<HoverTooltip>
			<TooltipTrigger render={<SidebarMenuButton data-actions="lens" data-lens-action="folder" className="w-8 flex-none" aria-label={label} aria-busy={s.choosingFolder || undefined} disabled={s.choosingFolder} onClick={() => void pickFolder()} />}>
				{s.choosingFolder ? <Spinner /> : <PlusIcon />}
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</HoverTooltip>
	);
}

function WorktreeLine({ group, inset = 0 }: { group: WorktreeGroup; inset?: number }) {
	const s = store;
	const holder = group.entries[0];
	const key = worktreeKey(group.path);
	const pinned = s.lensPins.has(key);
	return (
		<SidebarMenu>
			<SidebarMenuItem data-slot="worktree-line" data-worktree={group.branch} data-pinned={pinned || undefined} className="[-webkit-app-region:no-drag]" onContextMenu={(e) => (e.preventDefault(), void pinMenu(key))}>
				<SidebarMenuButton className={INDENT[Math.min(inset, INDENT.length - 1)]} title={`${group.branch} in ${tilde(group.repo)}, made from ${group.base}. Merge, update or discard it`} onClick={() => holder && void s.openWorktree(holder.agent, holder.c.session)}>
					{pinned ? <StarIcon className="text-faint" /> : <GitBranchIcon className="text-faint" />}
					<code className="min-w-0 flex-1 truncate">{group.branch}</code>
				</SidebarMenuButton>
			</SidebarMenuItem>
		</SidebarMenu>
	);
}

function ProjectGroup({ project }: { project: Project }) {
	const s = store;
	const key = projectKey(project.folder);
	const open = !s.folded.has(key);
	const name = baseName(project.folder);
	const within = tilde(project.folder).slice(0, -name.length).replace(/\/+$/, "");
	const pinned = s.lensPins.has(key);
	const Icon = pinned ? StarIcon : open ? FolderOpenIcon : FolderClosedIcon;
	const inWorktree = async () => {
		const worktree = await s.pick({ title: `Name of the new worktree in ${name}`, items: [], free: true, placeholder: "A short name, such as dark-mode" });
		if (worktree?.trim()) await s.openFolder(project.folder, s.lensFilters.projects.agent, worktree.trim());
	};
	return (
		<div data-slot="project" data-folder={project.folder} data-state={open ? "open" : "closed"} data-pinned={pinned || undefined} className="flex flex-col gap-1">
			<Collapsible open={open} onOpenChange={() => s.toggleFold(key)}>
				<SidebarMenu>
					<SidebarMenuItem className="[-webkit-app-region:no-drag]" onContextMenu={(e) => (e.preventDefault(), void pinMenu(key))}>
						<CollapsibleTrigger render={<SidebarMenuButton title={`${project.folder}: ${plural(project.count, "conversation")}`} />}>
							<Icon className="text-faint" />
							<span data-slot="project-name" className="truncate">{name}</span>
							<span className="min-w-0 flex-1 truncate text-muted-foreground">{within}</span>
						</CollapsibleTrigger>
						<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover data-project-action="worktree" onClick={() => void inWorktree()} aria-label={`New worktree in ${name}`} />}><PlusIcon /></TooltipTrigger><TooltipContent>{`New worktree in ${name}`}</TooltipContent></HoverTooltip>
					</SidebarMenuItem>
				</SidebarMenu>
				<CollapsibleContent>
					<div className="flex flex-col gap-1">
						{project.entries.length ? <EntryRows label={`Conversations in ${name}`} entries={project.entries} inset={1} /> : null}
						{pinnedFirst(project.worktrees, (w) => worktreeKey(w.path)).map((w) => (
							<div key={w.path} className="flex flex-col gap-1">
								<WorktreeLine group={w} inset={1} />
								<EntryRows label={`Conversations in the worktree ${w.branch}`} entries={w.entries} inset={2} />
							</div>
						))}
					</div>
				</CollapsibleContent>
			</Collapsible>
		</div>
	);
}

export function ProjectsBody() {
	const s = store;
	const listRef = useRef<HTMLDivElement>(null);
	const reveal = s.pendingProjectReveal;
	useEffect(() => {
		if (!reveal) return;
		const folder = s.consumeProjectReveal();
		if (!folder) return;
		listRef.current?.querySelector(`[data-slot=project][data-folder="${CSS.escape(folder)}"]`)?.scrollIntoView({ block: "nearest" });
	}, [reveal]);

	if (s.agents.length > 0 && s.conversations.size === 0) return <SidebarGroup className="gap-1"><ConversationsSkeleton /></SidebarGroup>;
	const f = s.lensFilters.projects;
	const entries = s.allEntries();
	const allProjects = projects(entries);
	const scoped = f.agent ? projects(entries.filter((e) => e.agent === f.agent)) : allProjects;
	const ordered = pinnedFirst(scoped, (p) => projectKey(p.folder));
	const pinnedOf = (p: Project): Project[] => {
		if (s.lensPins.has(projectKey(p.folder))) return [p];
		const worktrees = p.worktrees.filter((w) => s.lensPins.has(worktreeKey(w.path)));
		return worktrees.length ? [{ ...p, entries: [], worktrees }] : [];
	};
	const listed = f.pinned ? ordered.flatMap(pinnedOf) : ordered;
	return (
		<div ref={listRef} data-slot="lens-list" data-lens="projects" className="flex flex-col">
			<SidebarGroup className="gap-1" data-slot="lens-projects">
				{listed.length ? listed.map((p) => <ProjectGroup key={p.folder} project={p} />) : <LensEmpty title="No projects">{allProjects.length ? "No project matches the filters above." : "Open a folder with an agent, and its conversations show here by folder."}</LensEmpty>}
			</SidebarGroup>
		</div>
	);
}
