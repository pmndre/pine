import { FolderClosedIcon, FolderIcon, FolderInputIcon, FolderOpenIcon, GitBranchIcon, MessageSquarePlusIcon, PlusIcon, StarIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { SidebarGroup, SidebarGroupAction, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { StatusMark } from "@/components/status-mark";
import { type Project, projectEntries, projectKey, sectionStanding, type WorktreeGroup, worktreeKey } from "../lenses.ts";
import { store } from "../model.ts";
import { baseName, plural, tilde } from "../text.ts";
import { AddMenu, ForAgent } from "./add-menu.tsx";
import { ConversationsSkeleton, EntryRows, INDENT, LensEmpty, pinMenu } from "./rows.tsx";
import { AgentLabel, LensSection, SHOW_ON_SECTION } from "./section.tsx";

const pickProjectFolder = async (agent?: string) => {
	const dir = await store.chooseFolder(agent ? `Choose a folder for a conversation with ${agent}` : "Choose a folder for a conversation");
	if (dir) await store.openFolder(dir, agent);
};

export function ProjectsAdd() {
	const s = store;
	const list = s.projectSections().flatMap((section) => section.projects);
	return (
		<AddMenu label="Open a folder, or a new conversation in a project">
			<ForAgent action="folder" icon={FolderInputIcon} label="Open a folder with" asks onPick={(agent) => void pickProjectFolder(agent)} />
			{list.length ? (
				<DropdownMenuSub>
					<DropdownMenuSubTrigger data-lens-action="in-project"><MessageSquarePlusIcon />New conversation in…</DropdownMenuSubTrigger>
					<DropdownMenuSubContent className="w-fit min-w-44">
						<DropdownMenuGroup>
							{list.map((p) => (
								<DropdownMenuItem key={p.folder} data-folder={p.folder} onClick={() => void s.openFolder(p.folder, s.soleAgent()?.id, false, true)}>
									<FolderClosedIcon />
									{baseName(p.folder)}
								</DropdownMenuItem>
							))}
						</DropdownMenuGroup>
					</DropdownMenuSubContent>
				</DropdownMenuSub>
			) : null}
		</AddMenu>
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

/** A project's conversations in no worktree, then each worktree's line with its conversations under it; `inset` steps in. */
function ProjectRows({ project, inset }: { project: Project; inset: number }) {
	const name = baseName(project.folder);
	return (
		<>
			{project.entries.length ? <EntryRows label={`Conversations in ${name}`} entries={project.entries} inset={inset} /> : null}
			{project.worktrees.map((w) => (
				<div key={w.path} className="flex flex-col gap-1">
					<WorktreeLine group={w} inset={inset} />
					<EntryRows label={`Conversations in the worktree ${w.branch}`} entries={w.entries} inset={inset + 1} />
				</div>
			))}
		</>
	);
}

/** What a project is called, where it lies, how it shows (a star when pinned, a folder open or closed), and its new worktree. */
function projectFacts(project: Project) {
	const s = store;
	const key = projectKey(project.folder);
	const open = s.sectionOpen(key);
	const name = baseName(project.folder);
	const pinned = s.lensPins.has(key);
	const inWorktree = async () => {
		const worktree = await s.pick({ title: `Name of the new worktree in ${name}`, items: [], free: true, placeholder: "A short name, such as dark-mode" });
		if (worktree?.trim()) await s.openFolder(project.folder, s.soleAgent()?.id, worktree.trim());
	};
	return { key, open, name, pinned, standing: s.entriesStanding(projectEntries(project)), within: tilde(project.folder).slice(0, -name.length).replace(/\/+$/, ""), Icon: pinned ? StarIcon : open ? FolderOpenIcon : FolderClosedIcon, inWorktree };
}

/** A project as a section of its own: the Folder mode. */
function ProjectSection({ project }: { project: Project }) {
	const { key, name, pinned, standing, within, Icon, inWorktree } = projectFacts(project);
	return (
		<LensSection
			name={key}
			standing={standing}
			data-folder={project.folder}
			data-pinned={pinned || undefined}
			onLabelMenu={() => void pinMenu(key)}
			label={
				<>
					<Icon />
					<span data-slot="project-name" className="truncate" title={`${project.folder}: ${plural(project.count, "conversation")}`}>{name}</span>
					<span className="min-w-0 flex-1 truncate">{within}</span>
				</>
			}
			action={
				<HoverTooltip>
					<TooltipTrigger render={<SidebarGroupAction data-project-action="worktree" className={SHOW_ON_SECTION} onClick={() => void inWorktree()} aria-label={`New worktree in ${name}`} />}>
						<PlusIcon />
					</TooltipTrigger>
					<TooltipContent>{`New worktree in ${name}`}</TooltipContent>
				</HoverTooltip>
			}
		>
			<ProjectRows project={project} inset={0} />
		</LensSection>
	);
}

/** A project as a group inside an agent's section: the Agent mode. */
function ProjectGroup({ project }: { project: Project }) {
	const s = store;
	const { key, open, name, pinned, standing, within, Icon, inWorktree } = projectFacts(project);
	const mark = sectionStanding(standing, open);
	return (
		<div data-slot="project" data-folder={project.folder} data-state={open ? "open" : "closed"} data-pinned={pinned || undefined} className="flex flex-col gap-1">
			<Collapsible open={open} onOpenChange={() => s.toggleSection(key)}>
				<SidebarMenu>
					<SidebarMenuItem className="[-webkit-app-region:no-drag]" onContextMenu={(e) => (e.preventDefault(), void pinMenu(key))}>
						<CollapsibleTrigger render={<SidebarMenuButton title={`${project.folder}: ${plural(project.count, "conversation")}`} />}>
							<span className="grid size-4 flex-none place-items-center">{mark ? <StatusMark standing={mark} /> : <Icon className="text-faint" />}</span>
							<span data-slot="project-name" className="truncate">{name}</span>
							<span className="min-w-0 flex-1 truncate text-muted-foreground">{within}</span>
						</CollapsibleTrigger>
						<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover data-project-action="worktree" onClick={() => void inWorktree()} aria-label={`New worktree in ${name}`} />}><PlusIcon /></TooltipTrigger><TooltipContent>{`New worktree in ${name}`}</TooltipContent></HoverTooltip>
					</SidebarMenuItem>
				</SidebarMenu>
				<CollapsibleContent className="flex flex-col gap-1">
					<ProjectRows project={project} inset={1} />
				</CollapsibleContent>
			</Collapsible>
		</div>
	);
}

/** Projects: each project a section (Folder), or each agent's projects in its section (Agent). */
export function ProjectsBody() {
	const s = store;
	const listRef = useRef<HTMLDivElement>(null);
	const reveal = s.pendingProjectReveal;
	useEffect(() => {
		if (!reveal) return;
		const folder = s.consumeProjectReveal();
		if (!folder) return;
		listRef.current?.querySelector(`[data-folder="${CSS.escape(folder)}"]`)?.scrollIntoView({ block: "nearest" });
	}, [reveal]);

	if (s.agents.length > 0 && s.conversations.size === 0) return <SidebarGroup className="gap-1 pt-0"><ConversationsSkeleton /></SidebarGroup>;
	const sections = s.projectSections();
	const view = s.lensViews.projects;
	const sole = s.soleAgent();
	const filtered = view.filters.length > 0;
	const scoped = s.scope.length > 0;
	return (
		<div ref={listRef} data-slot="lens-list" data-lens="projects" className="flex flex-col">
			{sections.length ? null : (
				<LensEmpty
					icon={FolderIcon}
					title="No projects"
					actions={
						filtered ? (
							<>
								<Button variant="outline" size="sm" data-empty-action="clear-filters" onClick={() => s.clearLensFilters("projects")}>Clear filters</Button>
								{scoped ? <Button variant="outline" size="sm" data-empty-action="all-agents" onClick={() => s.setScope([])}>All agents</Button> : null}
							</>
						) : (
							<>
								<Button size="sm" data-empty-action="open-folder" onClick={() => void pickProjectFolder(sole?.id)}><FolderInputIcon data-icon="inline-start" />Open a folder…</Button>
								{scoped ? <Button variant="outline" size="sm" data-empty-action="all-agents" onClick={() => s.setScope([])}>All agents</Button> : null}
							</>
						)
					}
				>
					{filtered ? "No project matches the filters." : sole ? `${sole.id} has no conversation working in a folder yet.` : scoped ? "None of the picked agents works in a folder yet." : "Open a folder with an agent, and its conversations show here by folder."}
				</LensEmpty>
			)}
			{sections.map((section) =>
				section.agent ? (
					<LensSection key={section.key} name={section.key} label={<AgentLabel id={section.agent} />} standing={s.entriesStanding(section.projects.flatMap(projectEntries))}>
						{section.projects.map((p) => <ProjectGroup key={p.folder} project={p} />)}
					</LensSection>
				) : (
					section.projects.map((p) => <ProjectSection key={p.folder} project={p} />)
				),
			)}
		</div>
	);
}
