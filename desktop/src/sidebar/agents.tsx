import { Listbox } from "@ui-sdk/react/listbox";
import { ChevronDownIcon, ChevronRightIcon, EllipsisIcon, FolderInputIcon, PlusIcon } from "lucide-react";
import { cn } from "cn";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { SidebarMenu, SidebarMenuAction, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentAvatar } from "@/components/agent-avatar";
import { AgentAvatarPicker, AgentNameInput } from "@/components/agent-identity";
import { HoverTooltip } from "@/components/hover-tooltip";
import { contextMenu } from "@/components/page-menu";
import { StatusMark } from "@/components/status-mark";
import type { AgentInfo } from "../api.ts";
import { type BodyItem, sectionStanding, type Threaded } from "../lenses.ts";
import { LISTBOX } from "../lists.tsx";
import { store } from "../model.ts";
import { plural, shortAgo } from "../text.ts";
import { agentItems, agentMenu, agentPicked, pickFolder } from "./agent-menu.ts";
import { DROP_TARGET, endDrag, lineKey, type Spot, startDrag, useDrop, useDropLine, useReorder } from "./drag.ts";
import { conversationItems, conversationPicked, ConversationRow, ConversationsSkeleton, DropMark, DRAGGABLE, indent, rowsPick, slot, UNDER_ACTIONS } from "./rows.tsx";

function spotsOf(rows: Threaded[], list: string | null): Spot[] {
	let root = "";
	return rows.map(({ c, depth }) => {
		if (depth === 0) root = c.session;
		return { kind: "row", session: root, list, root: depth === 0 };
	});
}

/**
 * A group of an agent's conversations: its line folds it, by the chevron at its start as every line does (Enter or
 * Space where the keyboard is on it), and is where conversations are dropped; under it its conversations, one step
 * in, each with its branches. Its right click and More are the group's menu. Folded, its line shows what its
 * conversations call for; open, only that one waits, since its rows show the rest.
 */
function ConversationGroup({ agent, name, rows, wide = false, ordering = false }: { agent: string; name: string; rows: Threaded[]; wide?: boolean; ordering?: boolean }) {
	const s = store;
	const folded = s.folded.has(`${agent}:group:${name}`);
	const drop = useDrop(agent, name);
	const reorder = useReorder(agent, ordering ? { kind: "group", name, folded } : undefined);
	const line = useDropLine(lineKey.group(agent, name));
	const below = useDropLine(lineKey.box(agent, name));
	const spots = spotsOf(rows, name);
	const standing = sectionStanding(s.standing(agent, rows.map((r) => r.c.session)), !folded);
	const count = rows.length;
	// What a drag of the group holds: its conversations, each with its branches (which go where it goes).
	const held = rows.filter((r) => r.depth === 0 && !r.c.session.endsWith("~u")).map((r) => ({ agent, session: r.c.session, group: r.c.group, pinned: r.c.pinned }));
	const menu = async (where?: { x: number; y: number }) => {
		const steps = ordering ? [{ id: "up", label: "Move Up", enabled: Boolean(s.stepOf(agent, { group: name }, null, -1)) }, { id: "down", label: "Move Down", enabled: Boolean(s.stepOf(agent, { group: name }, null, 1)) }] : [];
		const picked = await contextMenu(
			[
				{ id: "new", label: `New Conversation in ${name}` },
				...steps,
				{ id: "sep", label: "", separator: true },
				{ id: "rename", label: "Rename…" },
				{ id: "remove", label: "Remove Group…", danger: true },
			],
			where,
		);
		if (picked === "up" || picked === "down") await s.step(agent, { group: name }, null, picked === "up" ? -1 : 1);
		if (picked === "new") await s.newConversationIn(agent, name);
		if (picked === "rename") await s.renameGroup(agent, name);
		if (picked === "remove") await s.removeGroup(agent, name);
	};
	return (
		<div data-slot="conversation-group" data-state={folded ? "closed" : "open"} {...drop} className={cn(DROP_TARGET, "relative")}>
			{below ? <DropMark line={below} wide={wide} /> : null}
			<Collapsible open={!folded} onOpenChange={() => s.toggleGroupFold(agent, name)}>
				<SidebarMenu>
					{/* The group is picked up by its line: put in order among the agent's list, or with its conversations onto Pinned or another agent. */}
					<SidebarMenuItem className="[-webkit-app-region:no-drag]" onContextMenu={(e) => (e.preventDefault(), void menu())} draggable onDragStart={(e) => startDrag(e, held, name, { agent, name })} onDragEnd={endDrag} {...reorder}>
							{line ? <DropMark line={line} wide={wide} /> : null}
							{/* Room for both buttons with the pointer or the keyboard on the line (see the agent's line). */}
							<CollapsibleTrigger render={<SidebarMenuButton className={cn(indent(0, wide), DRAGGABLE, "group-hover/menu-item:pr-14! group-focus-within/menu-item:pr-14! max-md:pr-14!")} title={`${name}: ${count === 1 ? "1 conversation" : `${count} conversations`}, kept even when unused`} />}>
								<span className={slot(wide)}>{folded ? <ChevronRightIcon className="text-faint" /> : <ChevronDownIcon className="text-faint" />}</span>
								<span data-slot="group-label" className="min-w-0 flex-1 truncate font-medium">{name}</span>
								{standing ? <StatusMark standing={standing} /> : null}
							</CollapsibleTrigger>
							<SidebarMenuBadge className={UNDER_ACTIONS}>{count}</SidebarMenuBadge>
							<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover className="right-7" data-group-action="more" aria-haspopup="menu" aria-label={`More for ${name}`} onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); void menu({ x: at.left, y: at.bottom }); }} />}><EllipsisIcon /></TooltipTrigger><TooltipContent>{`Rename or remove ${name}`}</TooltipContent></HoverTooltip>
							<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover data-group-action="new" onClick={() => void s.newConversationIn(agent, name)} aria-label={`New conversation in ${name}`} />}><PlusIcon /></TooltipTrigger><TooltipContent>{`New conversation in ${name}`}</TooltipContent></HoverTooltip>
					</SidebarMenuItem>
				</SidebarMenu>
				<CollapsibleContent>
					<Listbox aria-label={`Conversations in ${name}`} className="outline-none" {...LISTBOX} {...rowsPick()} render={<SidebarMenu />}>
						{rows.map(({ c, depth }, i) => <ConversationRow key={c.session} agent={agent} c={c} depth={depth} inset={1} wide={wide} spot={ordering ? spots[i] : undefined} />)}
					</Listbox>
				</CollapsibleContent>
			</Collapsible>
		</div>
	);
}

/** The conversations of the agent the side bar shows: its groups, then the others; with `skeleton`, their shape while they load. */
export function AgentConversations(props: { skeleton?: false; a: AgentInfo } | { skeleton: true; a?: AgentInfo }) {
	if (props.skeleton) return <ConversationsSkeleton />;
	return <Conversations a={props.a} />;
}

/**
 * `wide` says that the list hangs under the agent's own line: what it holds then stands under that line column by
 * column (`WIDE_INDENT`). Where the picker is the agent's line there is none, and the list starts at the edge.
 */
function Conversations({ a, wide = false }: { a: AgentInfo; wide?: boolean }) {
	const s = store;
	const { head, items } = s.agentBody(a.id);
	const ordering = s.lensView("all").filters.length === 0;
	const ownDrop = useDrop(a.id, null);
	const pick = rowsPick();
	const runs: Array<BodyItem | { kind: "loose"; rows: Threaded[] }> = [];
	for (const item of items) {
		const last = runs.at(-1);
		if (item.kind === "group") runs.push(item);
		else if (last?.kind === "loose") last.rows.push(...item.rows);
		else runs.push({ kind: "loose", rows: [...item.rows] });
	}
	return (
		<>
			{head.length ? (
				<div data-slot="own-conversation" {...ownDrop} className={DROP_TARGET}>
					<Listbox aria-label={`${a.id}'s own conversation`} className="outline-none" {...LISTBOX} {...pick} render={<SidebarMenu />}>
						{head.map(({ c, depth }) => <ConversationRow key={c.session} agent={a.id} c={c} depth={depth} wide={wide} spot={ordering && c.session === "main" ? { kind: "main" } : undefined} />)}
					</Listbox>
				</div>
			) : null}
			{runs.map((run) => (run.kind === "group" ? <ConversationGroup key={`group:${run.name}`} agent={a.id} name={run.name} rows={run.rows} wide={wide} ordering={ordering} /> : run.kind === "loose" ? <LooseConversations key={`loose:${run.rows[0].c.session}`} agent={a.id} rows={run.rows} wide={wide} ordering={ordering} /> : null))}
		</>
	);
}

function LooseConversations({ agent, rows, wide, ordering }: { agent: string; rows: Threaded[]; wide: boolean; ordering: boolean }) {
	const drop = useDrop(agent, null);
	const spots = spotsOf(rows, null);
	return (
		<div data-slot="loose-conversations" {...drop} className={DROP_TARGET}>
			<Listbox aria-label={`Conversations with ${agent}`} className="outline-none" {...LISTBOX} {...rowsPick()} render={<SidebarMenu />}>
				{rows.map(({ c, depth }, i) => <ConversationRow key={c.session} agent={agent} c={c} depth={depth} wide={wide} spot={ordering ? spots[i] : undefined} />)}
			</Listbox>
		</div>
	);
}


/**
 * An agent in the list by agent: its line, then its conversations. The line folds them and is the agent itself: its
 * avatar, its name and what it is for, what its conversations call for, and its own buttons (a new conversation, a
 * folder to open, More). Its right click and More are the agent's menu (`agentItems`); from it the name turns into a
 * field on the line and the color opens over the avatar. A conversation dropped on the line leaves its group.
 *
 * An agent that has only its own conversation, and no group, is one line: the line is that conversation. A click
 * opens it, it shows what that conversation's row would (its mark, when it was last used), it has no chevron since
 * nothing folds, and its menu starts with that conversation's own items. Once it has a second conversation or a
 * group, it is a line that folds again.
 *
 * `sessions` are the conversations the filters keep, where a filter is on: the line's mark counts those alone.
 */
export function AgentSection({ a, sessions }: { a: AgentInfo; sessions?: string[] }) {
	const s = store;
	const { setOpenMobile } = useSidebar();
	const key = `agent:${a.id}`;
	const only = s.soleConversation(a.id);
	const open = s.sectionOpen(key);
	const standing = s.standing(a.id, sessions);
	const mark = only ? standing : sectionStanding(standing, open);
	const editing = s.editingAgent?.id === a.id ? s.editingAgent.what : undefined;
	const drop = useDrop(a.id, null);
	const what = a.description || a.model;
	const count = (s.conversations.get(a.id) ?? []).length;
	const front = only && s.active?.kind === "chat" && s.active.agent === a.id && s.active.session === only.session;
	const menu = async (where?: { x: number; y: number }) => {
		if (!only) return agentMenu(a, where);
		const own = conversationItems(only, false)
			.filter((i) => !("separator" in i && i.separator) && i.id !== "remove")
			.map((i) => ({ ...i, id: `conv:${i.id}`, label: i.id === "rename" ? "Rename Conversation…" : i.label }));
		const picked = await contextMenu([...own, { id: "sep-conversation", label: "", separator: true }, ...agentItems(a)], where);
		if (picked?.startsWith("conv:")) return conversationPicked(a.id, only, picked.slice("conv:".length));
		await agentPicked(a, picked);
	};
	const label = (
		<span data-slot="agent-label" className="flex min-w-0 flex-1 items-baseline gap-2">
			<span data-slot="agent-name" className="min-w-0 flex-initial truncate font-semibold">{a.id}</span>
			{what ? <span className="min-w-0 flex-1 truncate text-xs text-faint">{what}</span> : null}
		</span>
	);
	// With the pointer or the keyboard on the line it makes room for its three buttons: `!`, since the stock button's room for one (pr-8) comes later in the stylesheet and would win.
	const room = "group-hover/menu-item:pr-20! group-focus-within/menu-item:pr-20! max-md:pr-20!";
	const line = (
		<SidebarMenu>
			<SidebarMenuItem {...drop} className={cn(DROP_TARGET, "[-webkit-app-region:no-drag]")} onContextMenu={(e) => (e.preventDefault(), void menu())}>
				<AgentAvatarPicker agent={a} open={editing === "color"} onOpenChange={(now) => now || s.doneEditingAgent()} onChange={(c) => void s.colorAgent(a.id, c)} onInitials={(i) => void s.initialsAgent(a.id, i)} nativeButton={false} trigger={<span aria-hidden tabIndex={-1} className="pointer-events-none absolute top-1 left-8 size-6" />} />
				{editing === "rename" ? (
					<div className="flex h-8 items-center gap-2 px-2">
						<span aria-hidden className="size-4 flex-none" />
						<AgentAvatar agent={a} size="sm" />
						<AgentNameInput id={a.id} className="h-7" onDone={(to) => (s.doneEditingAgent(), to && void s.renameAgent(a.id, to))} />
					</div>
				) : (
					<>
						{only ? (
							<SidebarMenuButton data-slot="agent-line" data-agent={a.id} data-session={only.session} isActive={Boolean(front)} className={room} title={`${a.id}: ${a.description || "no description"}\n${a.model} · ${a.mode}`} onClick={() => (setOpenMobile(false), void s.openFromSidebar(a.id, only.session))}>
								{/* Where the chevron of a line that folds stands, so that the avatars stay in one column. */}
								<span aria-hidden className="size-4 flex-none" />
								<AgentAvatar agent={a} size="sm" />
								{label}
								{mark ? <StatusMark standing={mark} /> : only.tasks ? <span data-slot="row-time" className="flex-none text-xs text-faint tabular-nums">{shortAgo(only.last)}</span> : null}
							</SidebarMenuButton>
						) : (
							<CollapsibleTrigger render={<SidebarMenuButton data-slot="agent-line" className={room} title={`${a.id}: ${a.description || "no description"}\n${a.model} · ${a.mode}\n${plural(count, "conversation")}`} />}>
								{open ? <ChevronDownIcon className="text-faint" /> : <ChevronRightIcon className="text-faint" />}
								<AgentAvatar agent={a} size="sm" />
								{label}
								{mark ? <StatusMark standing={mark} /> : null}
							</CollapsibleTrigger>
						)}
						<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover className="right-13" data-agent-action="more" aria-haspopup="menu" aria-label={`More for ${a.id}`} onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); void menu({ x: at.left, y: at.bottom }); }} />}><EllipsisIcon /></TooltipTrigger><TooltipContent>{`Rename ${a.id}, its color, its settings and more`}</TooltipContent></HoverTooltip>
						<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover className="right-7" data-agent-action="folder" aria-label={`Open a folder with ${a.id}`} onClick={() => void pickFolder(a.id)} />}><FolderInputIcon /></TooltipTrigger><TooltipContent>{`Open a folder with ${a.id}`}</TooltipContent></HoverTooltip>
						<HoverTooltip><TooltipTrigger render={<SidebarMenuAction data-agent-action="new" aria-label={`New conversation with ${a.id}`} onClick={() => void s.newConversation(a.id)} />}><PlusIcon /></TooltipTrigger><TooltipContent>{`New conversation with ${a.id}`}</TooltipContent></HoverTooltip>
					</>
				)}
			</SidebarMenuItem>
		</SidebarMenu>
	);
	if (only) return <div data-slot="agent-section" data-section={key} data-agent={a.id} data-only="" className="flex flex-col">{line}</div>;
	return (
		<Collapsible open={open} onOpenChange={() => s.toggleSection(key)} render={<div data-slot="agent-section" data-section={key} data-agent={a.id} data-state={open ? "open" : "closed"} className="flex flex-col" />}>
			{line}
			<CollapsibleContent>
				<Conversations a={a} wide />
			</CollapsibleContent>
		</Collapsible>
	);
}
