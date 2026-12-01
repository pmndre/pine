import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import { Listbox, ListboxItem } from "@ui-sdk/react/listbox";
import { FolderIcon, GitBranchIcon, MessageSquareIcon, StarIcon, Trash2Icon } from "lucide-react";
import { createContext, type CSSProperties, type ReactNode, useContext } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { cn } from "cn";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuAction, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentAvatar } from "@/components/agent-avatar";
import { HoverTooltip } from "@/components/hover-tooltip";
import { contextMenu } from "@/components/page-menu";
import { StatusMark } from "@/components/status-mark";
import type { Conversation as Conv } from "../api.ts";
import { bridge } from "../bridge.ts";
import { type Entry, entryKey } from "../lenses.ts";
import { LISTBOX, onPick } from "../lists.tsx";
import { store } from "../model.ts";
import { ago, until } from "../text.ts";
import type { OrderItem } from "../../../src/conversation-order.ts";

/** How far a conversation's row stands in: a branch one step under the one it was made from, four steps at most. */
export const INDENT = ["pl-2", "pl-8", "pl-14", "pl-20", "pl-26"];

/** Hides a row's trailing badge when its hover/focus action button takes that space. */
export const UNDER_ACTIONS = "group-hover/menu-item:hidden group-focus-within/menu-item:hidden max-md:hidden";

export type Held = { kind: "session"; session: string } | { kind: "group"; group: string };
export type Spot = { kind: "row"; session: string; root: string; list: string | null; end: string } | { kind: "head"; group: string; folded: boolean } | { kind: "block"; group: string; end: string } | { kind: "end" };
export type Line = { id: string; edge: "top" | "bottom"; depth: number };
export type Aim = { into: string | null; before: OrderItem | null; line?: Line; onto?: string };
export type Moves = { up?: () => void; down?: () => void };
export type Sorting = { held?: Held; aim?: Aim; moves: (item: OrderItem, list: string | null) => Moves; opens: (e: React.MouseEvent) => boolean };
export type Place = { list: string | null; root: string; end: string };

export const SortingContext = createContext<Sorting | null>(null);

export const SORTABLE = "cursor-grab touch-manipulation select-none [-webkit-touch-callout:none]";

export function DropLine({ line }: { line: Line }) {
	return <span aria-hidden data-slot="drop-line" className={cn("pointer-events-none absolute right-1 z-10 h-0.5 rounded-full bg-primary", line.edge === "top" ? "-top-px" : "-bottom-px", line.depth ? "left-8" : "left-2")} />;
}

/** What a conversation's right click offers. */
function conversationItems(c: Conv, movable: boolean, moves: Moves = {}) {
	const main = c.session === "main";
	return [
		{ id: "open", label: "Open" },
		...(typeof bridge.newWindow === "function" ? [{ id: "open-in-new-window", label: "Open in New Window" }] : []),
		...(c.tasks ? [{ id: "branch", label: "Branch" }] : []),
		...(c.tasks && c.folder ? [{ id: "branch-worktree", label: "Branch into a Worktree" }] : []),
		...(c.worktree ? [{ id: "worktree", label: "Worktree…" }] : []),
		...(main ? [] : [{ id: "pin", label: c.pinned ? "Unpin" : "Pin" }, { id: "rename", label: "Rename…" }]),
		...(movable ? [{ id: "move", label: "Move to Group…" }] : []),
		...(moves.up ? [{ id: "up", label: "Move Up" }] : []),
		...(moves.down ? [{ id: "down", label: "Move Down" }] : []),
		{ id: "sep", label: "", separator: true },
		main ? { id: "reset", label: "Start over…" } : { id: "remove", label: "Remove…" },
	];
}

/** Does what was picked from a conversation's menu. */
async function conversationPicked(agent: string, c: Conv, picked: string | undefined | null, moves: Moves = {}): Promise<void> {
	const s = store;
	if (picked === "up") moves.up?.();
	if (picked === "down") moves.down?.();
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
	| { skeleton?: false; agent: string; c: Conv; depth?: number; inset?: number; showAgent?: boolean; place?: Place }
	| { skeleton: true; agent?: string; c?: Conv; depth?: number; inset?: number; showAgent?: boolean; place?: Place };

/** A conversation's row in the side bar; with `skeleton`, a row of its shape while the conversations load. `inset` is the steps in of a group's rows. */
export function ConversationRow(props: ConversationRowProps) {
	if (props.skeleton) return <SidebarMenuItem role="none"><RowSkeleton width={(props.depth ?? 0) % 2 ? "60%" : "75%"} className={INDENT[Math.min((props.depth ?? 0) + (props.inset ?? 0), INDENT.length - 1)]} /></SidebarMenuItem>;
	return <Row {...props} />;
}

function Row({ agent, c, depth = 0, inset = 0, showAgent = false, place }: { agent: string; c: Conv; depth?: number; inset?: number; showAgent?: boolean; place?: Place }) {
	const s = store;
	// A conversation is moved with its branches: a branch shown under its original is not moved by itself. The agent's
	// own conversation stays at the top of the list, in no group.
	const movable = depth === 0 && c.session !== "main" && !c.session.endsWith("~u");
	const tab = s.tabs.find((t) => t.kind === "chat" && t.agent === agent && t.session === c.session);
	const main = c.session === "main";
	const { setOpenMobile } = useSidebar();
	const sorting = useContext(SortingContext);
	const sortable = Boolean(sorting && place && movable);
	const drag = useDraggable({ id: `drag:${c.session}`, data: { kind: "session", session: c.session } satisfies Held, disabled: !sortable });
	const drop = useDroppable({ id: `row:${c.session}`, data: place ? ({ kind: "row", session: c.session, ...place } satisfies Spot) : undefined, disabled: !sorting || !place || place.root.endsWith("~u") });
	const line = sorting?.aim?.line?.id === `row:${c.session}` ? sorting.aim.line : undefined;
	const held = sorting?.held;
	const menu = async () => {
		const moves = sortable && sorting && place ? sorting.moves({ session: c.session }, place.list) : {};
		return conversationPicked(agent, c, await contextMenu(conversationItems(c, movable, moves)), moves);
	};
	const kept = main ? "the agent's main conversation, always kept" : c.pinned ? "pinned" : c.group ? `kept in the group ${c.group}` : c.open ? "open in a tab" : c.expires ? `removed ${until(c.expires)}` : "kept";
	const standing = s.standing(agent, [c.session]);
	const on = Boolean(tab && tab === s.active);
	return (
		// The row is the stock menu button drawn as the list's option, so the list keeps its one tab stop and its arrows.
		<SidebarMenuItem
			ref={(el) => (drag.setNodeRef(el), drop.setNodeRef(el))}
			role="none"
			data-agent={agent}
			data-session={c.session}
			data-branch-of={c.branch?.from}
			data-worktree={c.worktree?.branch}
			className={cn("[-webkit-app-region:no-drag]", sortable && SORTABLE, held?.kind === "session" && place?.root === held.session && "opacity-50")}
			onContextMenu={(e) => (e.preventDefault(), (sorting?.opens(e) ?? true) && void menu())}
			{...(sortable ? drag.listeners : {})}
		>
			{line ? <DropLine line={line} /> : null}
			<SidebarMenuButton isActive={on} data-agent={agent} data-session={c.session} data-pinned={c.pinned || undefined} onClick={() => setOpenMobile(false)} className={cn(INDENT[Math.min(depth + inset, INDENT.length - 1)], c.tasks && "pr-16 group-has-data-[sidebar=menu-action]/menu-item:pr-16")} render={<ListboxItem value={showAgent ? `${agent}:${c.session}` : c.session} label={s.titleOf(agent, c.session)} title={`${agent} · ${c.session} · ${kept}${c.branch ? ` · a branch of ${c.branch.from}` : ""}${c.worktree ? ` · in the worktree ${c.worktree.branch} of ${c.worktree.repo}` : c.folder ? ` · works in ${c.folder}` : ""}`} />}>
				{showAgent ? <AgentAvatar agent={s.agent(agent) ?? { id: agent }} size="sm" className="data-[size=sm]:size-5" /> : <span className="grid size-4 flex-none place-items-center">{standing ? <StatusMark standing={standing} /> : main || c.pinned ? <StarIcon className="text-faint" /> : depth || c.worktree ? <GitBranchIcon className="text-faint" /> : c.folder ? <FolderIcon className="text-faint" /> : <MessageSquareIcon className="text-faint" />}</span>}
				<span className="min-w-0 flex-1"><Title agent={agent} session={c.session} /></span>
			</SidebarMenuButton>
			{/* The badge is drawn over the button, so the button keeps the room for the time (stock pr-8 fits an action alone; the same selector as stock, so it takes the place of its pr-8). */}
			{showAgent && standing ? <SidebarMenuBadge className={cn(!main && UNDER_ACTIONS)}><StatusMark standing={standing} /></SidebarMenuBadge> : c.tasks ? <SidebarMenuBadge className={cn(!main && UNDER_ACTIONS)}>{ago(c.last).replace(" ago", "")}</SidebarMenuBadge> : null}
			{main ? null : (
				// A stop of its own after the row (Tab from the list), shown with the pointer or the keyboard on the row; its keys are not the list's.
				<AlertDialog>
					<HoverTooltip>
						<TooltipTrigger render={<AlertDialogTrigger render={<SidebarMenuAction showOnHover onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} />} data-action="remove" aria-label="Remove this conversation permanently"><Trash2Icon /></AlertDialogTrigger>} />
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

/** A cross-agent list of conversation rows with arrow-key navigation. */
export function EntryRows({ label, entries, inset = 0 }: { label: string; entries: Entry[]; inset?: number }) {
	const s = store;
	const front = s.active?.kind === "chat" ? `${s.active.agent}:${s.active.session}` : null;
	const open = onPick((key) => {
		const at = key.indexOf(":");
		void s.openTab(key.slice(0, at), key.slice(at + 1));
	});
	return (
		<Listbox aria-label={label} className="outline-none" {...LISTBOX} value={front} onValueChange={open} render={<SidebarMenu />}>
			{entries.map((e) => <ConversationRow key={entryKey(e)} agent={e.agent} c={e.c} inset={inset} showAgent />)}
		</Listbox>
	);
}

export function LensSection({ name, label, count, children }: { name: string; label: string; count?: number; children: ReactNode }) {
	return (
		<SidebarGroup className="gap-1" data-slot="lens-section" data-section={name}>
			<SidebarGroupLabel>
				<span className="min-w-0 flex-1 truncate">{label}</span>
				{count === undefined ? null : <span className="tabular-nums">{count}</span>}
			</SidebarGroupLabel>
			{children}
		</SidebarGroup>
	);
}

export function LensEmpty({ title, children }: { title: string; children: ReactNode }) {
	return (
		<Empty data-slot="lens-empty">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{children}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

export async function pinMenu(key: string): Promise<void> {
	const picked = await contextMenu([{ id: "pin", label: store.lensPins.has(key) ? "Unpin" : "Pin" }]);
	if (picked === "pin") store.toggleLensPin(key);
}

export function pinnedFirst<T>(rows: T[], key: (row: T) => string): T[] {
	return [...rows].sort((x, y) => Number(store.lensPins.has(key(y))) - Number(store.lensPins.has(key(x))));
}
