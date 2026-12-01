import { Listbox } from "@ui-sdk/react/listbox";
import { FolderClosedIcon, FolderOpenIcon, PlusIcon } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { SidebarMenu, SidebarMenuAction, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { contextMenu } from "@/components/page-menu";
import { StatusMark } from "@/components/status-mark";
import type { AgentInfo } from "../api.ts";
import type { Threaded } from "../lenses.ts";
import { LISTBOX } from "../lists.tsx";
import { store } from "../model.ts";
import { ConversationRow, ConversationsSkeleton, rowsPick, UNDER_ACTIONS, useDrop } from "./rows.tsx";

/**
 * A group of an agent's conversations: its line folds it (Enter or Space where the keyboard is on it)
 * and is where conversations are dropped, and under it its conversations, one step in, each with its branches.
 * Folded, its line shows what its conversations call for; open, only that one waits, since its rows show the rest.
 */
function ConversationGroup({ agent, name, rows }: { agent: string; name: string; rows: Threaded[] }) {
	const s = store;
	const folded = s.folded.has(`${agent}:group:${name}`);
	const drop = useDrop(agent, name);
	const all = s.standing(agent, rows.map((r) => r.c.session));
	const standing = folded || all === "waits" ? all : undefined;
	const count = rows.filter((r) => r.c.session !== "main" || r.c.tasks).length;
	const menu = async () => {
		const picked = await contextMenu([
			{ id: "new", label: `New Conversation in ${name}` },
			{ id: "sep", label: "", separator: true },
			{ id: "rename", label: "Rename…" },
			{ id: "remove", label: "Remove Group…" },
		]);
		if (picked === "new") await s.newConversationIn(agent, name);
		if (picked === "rename") await s.renameGroup(agent, name);
		if (picked === "remove") await s.removeGroup(agent, name);
	};
	return (
		<div data-slot="conversation-group" data-state={folded ? "closed" : "open"} {...drop} className="rounded-md data-[drop]:bg-accent">
			<Collapsible open={!folded} onOpenChange={() => s.toggleGroupFold(agent, name)}>
				<SidebarMenu>
					<SidebarMenuItem className="[-webkit-app-region:no-drag]" onContextMenu={(e) => (e.preventDefault(), void menu())}>
						<CollapsibleTrigger render={<SidebarMenuButton title={`${name}: ${count === 1 ? "1 conversation" : `${count} conversations`}, kept even when unused`} />}>
							<span className="grid size-4 flex-none place-items-center">{standing ? <StatusMark standing={standing} /> : folded ? <FolderClosedIcon className="text-faint" /> : <FolderOpenIcon className="text-faint" />}</span>
							<span data-slot="group-label" className="min-w-0 flex-1 truncate">{name}</span>
						</CollapsibleTrigger>
						<SidebarMenuBadge className={UNDER_ACTIONS}>{count}</SidebarMenuBadge>
						<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover onClick={() => void s.newConversationIn(agent, name)} aria-label={`New conversation in ${name}`} />}><PlusIcon /></TooltipTrigger><TooltipContent>{`New conversation in ${name}`}</TooltipContent></HoverTooltip>
					</SidebarMenuItem>
				</SidebarMenu>
				<CollapsibleContent>
					<Listbox aria-label={`Conversations in ${name}`} className="outline-none" {...LISTBOX} {...rowsPick()} render={<SidebarMenu />}>
						{rows.map(({ c, depth }) => <ConversationRow key={c.session} agent={agent} c={c} depth={depth} inset={1} />)}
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

function Conversations({ a }: { a: AgentInfo }) {
	const s = store;
	const { head, groups, rest } = s.agentBody(a.id);
	const looseDrop = useDrop(a.id, null);
	const ownDrop = useDrop(a.id, null);
	const pick = rowsPick();
	return (
		<>
			{head.length ? (
				<div data-slot="own-conversation" {...ownDrop} className="rounded-md data-[drop]:bg-accent">
					<Listbox aria-label={`${a.id}'s own conversation`} className="outline-none" {...LISTBOX} {...pick} render={<SidebarMenu />}>
						{head.map(({ c, depth }) => <ConversationRow key={c.session} agent={a.id} c={c} depth={depth} />)}
					</Listbox>
				</div>
			) : null}
			{groups.map((g) => <ConversationGroup key={g.name} agent={a.id} name={g.name} rows={g.rows} />)}
			{rest.length ? (
				<div data-slot="loose-conversations" {...looseDrop} className="rounded-md data-[drop]:bg-accent">
					<Listbox aria-label={`Conversations with ${a.id}`} className="outline-none" {...LISTBOX} {...pick} render={<SidebarMenu />}>
						{rest.map(({ c, depth }) => <ConversationRow key={c.session} agent={a.id} c={c} depth={depth} />)}
					</Listbox>
				</div>
			) : null}
		</>
	);
}

