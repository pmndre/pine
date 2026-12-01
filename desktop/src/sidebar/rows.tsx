import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import { Listbox, ListboxItem } from "@ui-sdk/react/listbox";
import { GitBranchIcon, type LucideIcon, MessageSquareIcon, StarIcon, Trash2Icon } from "lucide-react";
import { type CSSProperties, type DragEvent, type ReactNode, useState } from "react";
import { cn } from "cn";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { SidebarMenu, SidebarMenuAction, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentAvatar } from "@/components/agent-avatar";
import { HoverTooltip } from "@/components/hover-tooltip";
import { contextMenu } from "@/components/page-menu";
import { StatusMark } from "@/components/status-mark";
import type { Conversation as Conv } from "../api.ts";
import { bridge } from "../bridge.ts";
import { conversationKey, type Entry } from "../lenses.ts";
import { LISTBOX, onPick } from "../lists.tsx";
import { store } from "../model.ts";
import { shortAgo, until } from "../text.ts";

/** How far a conversation's row stands in: a branch one step under the one it was made from, four steps at most. */
export const INDENT = ["pl-2", "pl-8", "pl-14", "pl-20", "pl-26"];

/** Hides what a row's hover/focus action button takes the place of, keeping its room so that nothing beside it moves. */
export const UNDER_ACTIONS = "group-hover/menu-item:invisible group-focus-within/menu-item:invisible max-md:invisible";

/** The conversation being dragged in the side bar. One window, one drag: nothing of it rides on the event, which other pages could read. */
let dragging: { agent: string; session: string; group?: string } | undefined;

/**
 * A place in the side bar that a conversation of the agent's is dropped on: a group, or with null the
 * conversations in no group. Shown as a target while one is held over it.
 */
export function useDrop(agent: string, group: string | null) {
	const [over, setOver] = useState(false);
	const fits = () => dragging?.agent === agent && (dragging.group ?? null) !== group;
	return {
		"data-drop": over ? "" : undefined,
		onDragOver: (e: DragEvent) => {
			if (!fits()) return;
			e.preventDefault();
			e.stopPropagation();
			e.dataTransfer.dropEffect = "move";
			setOver(true);
		},
		onDragLeave: (e: DragEvent) => {
			if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
		},
		onDrop: (e: DragEvent) => {
			setOver(false);
			if (!fits()) return;
			e.preventDefault();
			e.stopPropagation();
			const held = dragging!;
			dragging = undefined;
			void store.moveToGroup(agent, held.session, group);
		},
	};
}

/** What a conversation's right click offers. */
function conversationItems(c: Conv, movable: boolean) {
	const main = c.session === "main";
	return [
		{ id: "open", label: "Open" },
		...(typeof bridge.newWindow === "function" ? [{ id: "open-in-new-window", label: "Open in New Window" }] : []),
		...(c.tasks ? [{ id: "branch", label: "Branch" }] : []),
		...(c.tasks && c.folder ? [{ id: "branch-worktree", label: "Branch into a Worktree" }] : []),
		...(c.worktree ? [{ id: "worktree", label: "Worktree…" }] : []),
		...(main ? [] : [{ id: "pin", label: c.pinned ? "Unpin" : "Pin" }, { id: "rename", label: "Rename…" }]),
		...(movable ? [{ id: "move", label: "Move to Group…" }] : []),
		{ id: "sep", label: "", separator: true },
		main ? { id: "reset", label: "Start over…" } : { id: "remove", label: "Remove…" },
	];
}

/** Does what was picked from a conversation's menu. */
async function conversationPicked(agent: string, c: Conv, picked: string | undefined | null): Promise<void> {
	const s = store;
	if (picked === "open") await s.openTab(agent, c.session);
	if (picked === "open-in-new-window") await s.openConversationInNewWindow(agent, c.session);
	if (picked === "move") await s.askMoveToGroup(agent, c.session, c.group);
	if (picked === "branch" || picked === "branch-worktree") await s.branch(agent, c.session, undefined, picked === "branch-worktree");
	if (picked === "worktree") {
		await s.openTab(agent, c.session);
		if (s.active?.kind === "chat") await s.worktreeMenu(s.active);
	}
	if (picked === "pin") await s.pin({ agent, session: c.session }, !c.pinned);
	if (picked === "rename") {
		const to = await s.pick({ title: `Rename ${c.session}`, items: [], free: true, placeholder: "New name" });
		if (to?.trim()) await s.rename(agent, c.session, to.trim());
	}
	if (picked === "remove") {
		const sure = await s.pick({ title: `Remove the conversation ${c.session} with ${agent}?`, items: [{ value: "yes", label: "Remove permanently", about: "This deletes the messages, the permissions you gave the agent here, the conversation's subscriptions, and anything set up only for this conversation.", tone: "bad" }, { value: "no", label: "Cancel" }] });
		if (sure === "yes") await s.removeConversation(agent, c.session);
	}
	if (picked === "reset") {
		await s.openTab(agent, c.session);
		if (s.active) await s.reset(s.active);
	}
}

/** A title that is not known yet (what was said is not loaded): a bar of a title's size in its place. */
export function Title({ agent, session }: { agent: string; session: string }) {
	const s = store;
	return s.titleKnown(agent, session) ? <>{s.titleOf(agent, session)}</> : <Skeleton data-slot="title-skeleton" className="inline-block h-3 w-24 align-middle" />;
}

/**
 * A side-bar row's shape while it loads: an icon and a label, as the stock menu skeleton draws them, but with a set
 * width (the stock one picks it at random, which a visual snapshot would see change at every run).
 */
export function RowSkeleton({ width, className }: { width: string; className?: string }) {
	return (
		<div data-slot="row-skeleton" className={cn("flex h-8 items-center gap-2 rounded-md px-2", className)}>
			<Skeleton className="size-4 rounded-md" />
			<Skeleton className="h-4 max-w-(--skeleton-width) flex-1" style={{ "--skeleton-width": width } as CSSProperties} />
		</div>
	);
}

export function ConversationsSkeleton() {
	return (
		<SidebarMenu data-slot="agent-conversations-skeleton">
			<ConversationRow skeleton />
			<ConversationRow skeleton depth={1} />
			<ConversationRow skeleton />
		</SidebarMenu>
	);
}

export type ConversationRowProps =
	| { skeleton?: false; agent: string; c: Conv; depth?: number; inset?: number; showAgent?: boolean }
	| { skeleton: true; agent?: string; c?: Conv; depth?: number; inset?: number; showAgent?: boolean };

/** A conversation's row in the side bar; with `skeleton`, a row of its shape while the conversations load. `inset` is the steps in of a group's rows. */
export function ConversationRow(props: ConversationRowProps) {
	if (props.skeleton) return <SidebarMenuItem role="none"><RowSkeleton width={(props.depth ?? 0) % 2 ? "60%" : "75%"} className={INDENT[Math.min((props.depth ?? 0) + (props.inset ?? 0), INDENT.length - 1)]} /></SidebarMenuItem>;
	return <Row {...props} />;
}

function Row({ agent, c, depth = 0, inset = 0, showAgent = false }: { agent: string; c: Conv; depth?: number; inset?: number; showAgent?: boolean }) {
	const s = store;
	// A conversation is moved with its branches: a branch shown under its original is not moved by itself. The agent's
	// own conversation stays at the top of the list, in no group.
	const movable = depth === 0 && c.session !== "main" && !c.session.endsWith("~u");
	const tab = s.tabs.find((t) => t.kind === "chat" && t.agent === agent && t.session === c.session);
	const main = c.session === "main";
	const { setOpenMobile } = useSidebar();
	const menu = async () => conversationPicked(agent, c, await contextMenu(conversationItems(c, movable)));
	const kept = main ? "the agent's main conversation, always kept" : c.pinned ? "pinned" : c.group ? `kept in the group ${c.group}` : c.open ? "open in a tab" : c.expires ? `removed ${until(c.expires)}` : "kept";
	const standing = s.standing(agent, [c.session]);
	const on = Boolean(tab && tab === s.active);
	return (
		// The row is the stock menu button drawn as the list's option, so the list keeps its one tab stop and its arrows.
		<SidebarMenuItem
			role="none"
			data-agent={agent}
			data-session={c.session}
			data-branch-of={c.branch?.from}
			data-worktree={c.worktree?.branch}
			className="[-webkit-app-region:no-drag]"
			onContextMenu={(e) => (e.preventDefault(), void menu())}
			draggable={movable}
			onDragStart={movable ? (e) => ((dragging = { agent, session: c.session, group: c.group }), (e.dataTransfer.effectAllowed = "move"), e.dataTransfer.setData("text/plain", s.titleOf(agent, c.session))) : undefined}
			onDragEnd={() => (dragging = undefined)}
		>
			{/* The badge is drawn over the button, so the button keeps its room (stock pr-8 fits an action alone; the same selector as stock, so it takes the place of its pr-8). */}
			<SidebarMenuButton isActive={on} data-agent={agent} data-session={c.session} data-pinned={c.pinned || undefined} onClick={() => setOpenMobile(false)} className={cn(INDENT[Math.min(depth + inset, INDENT.length - 1)], showAgent ? "pr-22 group-has-data-[sidebar=menu-action]/menu-item:pr-22" : "pr-16 group-has-data-[sidebar=menu-action]/menu-item:pr-16")} render={<ListboxItem value={conversationKey(agent, c.session)} label={s.titleOf(agent, c.session)} title={`${agent} · ${c.session} · ${kept}${c.branch ? ` · a branch of ${c.branch.from}` : ""}${c.worktree ? ` · in the worktree ${c.worktree.branch} of ${c.worktree.repo}` : c.folder ? ` · works in ${c.folder}` : ""}`} />}>
				<span className="grid size-4 flex-none place-items-center">{standing ? <StatusMark standing={standing} /> : main || c.pinned ? <StarIcon className="text-faint" /> : depth || c.worktree ? <GitBranchIcon className="text-faint" /> : <MessageSquareIcon className="text-faint" />}</span>
				<span className="min-w-0 flex-1 truncate"><Title agent={agent} session={c.session} /></span>
			</SidebarMenuButton>
			{/* The time keeps its column when there is none, so that the avatars stand in one column; the remove button takes its place. */}
			<SidebarMenuBadge className="gap-2">
				{showAgent ? <AgentAvatar agent={s.agent(agent) ?? { id: agent }} size="sm" className="data-[size=sm]:size-4" aria-label={agent} /> : null}
				<span data-slot="row-time" className={cn("w-11 text-left whitespace-nowrap tabular-nums", !main && UNDER_ACTIONS)}>{c.tasks ? shortAgo(c.last) : null}</span>
			</SidebarMenuBadge>
			{main ? null : (
				// A stop of its own after the row (Tab from the list), shown with the pointer or the keyboard on the row; its keys are not the list's.
				<AlertDialog>
					<HoverTooltip>
						<TooltipTrigger render={<AlertDialogTrigger render={<SidebarMenuAction showOnHover onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} />} data-action="remove" aria-label="Remove this conversation permanently"><Trash2Icon /></AlertDialogTrigger>} />
						<TooltipContent>Remove this conversation permanently</TooltipContent>
					</HoverTooltip>
					<AlertDialogContent>
						<AlertDialogHeader>
							<AlertDialogTitle>Remove the conversation {s.titleOf(agent, c.session)} permanently?</AlertDialogTitle>
						</AlertDialogHeader>
						<AlertDialogFooter>
							<AlertDialogCancel>Cancel</AlertDialogCancel>
							<AlertDialogPrimitive.Close render={<AlertDialogAction variant="destructive" />} onClick={() => void s.removeConversation(agent, c.session)}>Remove</AlertDialogPrimitive.Close>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialog>
			)}
		</SidebarMenuItem>
	);
}

/** What a list of rows has picked (the conversation in front) and does with a pick (opens it): the same for every list. */
export function rowsPick() {
	const s = store;
	return {
		value: s.active?.kind === "chat" ? conversationKey(s.active.agent, s.active.session) : null,
		onValueChange: onPick((key) => {
			const at = key.indexOf(":");
			void s.openTab(key.slice(0, at), key.slice(at + 1));
		}),
	};
}

/** A cross-agent list of conversation rows with arrow-key navigation, each with its agent's avatar where the lens shows several agents in one list. */
export function EntryRows({ label, entries, inset = 0 }: { label: string; entries: Entry[]; inset?: number }) {
	const showAgent = store.rowShowsAgent();
	return (
		<Listbox aria-label={label} className="outline-none" {...LISTBOX} {...rowsPick()} render={<SidebarMenu />}>
			{entries.map((e) => <ConversationRow key={conversationKey(e.agent, e.c.session)} agent={e.agent} c={e.c} inset={inset} showAgent={showAgent} />)}
		</Listbox>
	);
}

/** What a lens draws when it has no rows: stock `Empty`, with its icon, a foreground title, its description, and direct actions. */
export function LensEmpty({ icon: Icon, title, actions, children }: { icon: LucideIcon; title: string; actions?: ReactNode; children: ReactNode }) {
	return (
		<Empty data-slot="lens-empty">
			<EmptyHeader>
				<EmptyMedia variant="icon"><Icon /></EmptyMedia>
				<EmptyTitle className="text-foreground">{title}</EmptyTitle>
				<EmptyDescription>{children}</EmptyDescription>
			</EmptyHeader>
			{actions ? <EmptyContent className="flex-row flex-wrap justify-center [-webkit-app-region:no-drag]">{actions}</EmptyContent> : null}
		</Empty>
	);
}

export async function pinMenu(key: string): Promise<void> {
	const picked = await contextMenu([{ id: "pin", label: store.lensPins.has(key) ? "Unpin" : "Pin" }]);
	if (picked === "pin") store.toggleLensPin(key);
}
