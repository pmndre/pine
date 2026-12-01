import { Listbox } from "@ui-sdk/react/listbox";
import { FolderClosedIcon, FolderIcon, MessageSquareIcon, FolderOpenIcon, FolderPlusIcon, PaletteIcon, PencilLineIcon, PlusIcon, SettingsIcon, Trash2Icon } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type CollisionDetection, DndContext, type DragEndEvent, type DragMoveEvent, DragOverlay, type DragStartEvent, MouseSensor, type MouseSensorOptions, TouchSensor, type UniqueIdentifier, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { cn } from "cn";
import { arrange, type Arrangement, landing, moveIn, type OrderItem, type OrderRoot, sameItem, sortedOrder } from "../../../src/conversation-order.ts";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarGroup, SidebarMenu, SidebarMenuAction, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentActivity } from "@/components/agent-activity";
import { AgentAvatar } from "@/components/agent-avatar";
import { AgentColorPicker, AgentNameInput } from "@/components/agent-identity";
import { AgentSwitcher, byStanding } from "@/components/agent-switcher";
import { HoverTooltip } from "@/components/hover-tooltip";
import { contextMenu } from "@/components/page-menu";
import { StatusMark } from "@/components/status-mark";
import type { AgentInfo, Conversation as Conv } from "../api.ts";
import { LISTBOX, onPick } from "../lists.tsx";
import { store } from "../model.ts";
import { type Aim, ConversationRow, ConversationsSkeleton, type Held, type Line, type Moves, type Place, RowSkeleton, SORTABLE, type Sorting, SortingContext, type Spot, DropLine, UNDER_ACTIONS } from "./rows.tsx";

/** The conversations in their order, with each branch right under the one it was made from, newest first. */
function threaded(rows: Conv[]): Array<{ c: Conv; depth: number }> {
	const names = new Set(rows.map((c) => c.session));
	const kids = new Map<string, Conv[]>();
	for (const c of rows) if (c.branch && names.has(c.branch.from) && c.branch.from !== c.session) kids.set(c.branch.from, [...(kids.get(c.branch.from) ?? []), c]);
	const out: Array<{ c: Conv; depth: number }> = [];
	const seen = new Set<string>();
	const put = (c: Conv, depth: number) => {
		if (seen.has(c.session)) return;
		seen.add(c.session);
		out.push({ c, depth });
		for (const k of [...(kids.get(c.session) ?? [])].sort((x, y) => y.last - x.last)) put(k, depth + 1);
	};
	for (const c of rows) if (!(c.branch && names.has(c.branch.from))) put(c, 0);
	for (const c of rows) put(c, 0);
	return out;
}

/** The conversations of the agent the side bar shows: its groups, then the others; with `skeleton`, their shape while they load. */
export function AgentConversations(props: { skeleton?: false; a: AgentInfo } | { skeleton: true; a?: AgentInfo }) {
	if (props.skeleton) return <ConversationsSkeleton />;
	return <Conversations a={props.a} />;
}

class LeftMouseSensor extends MouseSensor {
	static activators = [{ eventName: "onMouseDown" as const, handler: ({ nativeEvent: event }: React.MouseEvent, { onActivation }: MouseSensorOptions) => {
		if (event.button !== 0 || event.ctrlKey) return false;
		onActivation?.({ event });
		return true;
	} }];
}
const touched = (e: React.MouseEvent) => (e.nativeEvent as PointerEvent).pointerType === "touch" || Boolean((e.nativeEvent as { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities?.firesTouchEvents);

const accepts = (held: Held, spot: Spot) => (held.kind === "session" ? spot.kind !== "block" : spot.kind === "end" || (spot.kind === "block" && spot.group !== held.group) || (spot.kind === "row" && spot.list === null));

function swallowClick() {
	const stop = (e: Event) => (e.stopPropagation(), e.preventDefault());
	window.addEventListener("click", stop, { capture: true, once: true });
	setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
}

function EndZone() {
	const { setNodeRef } = useDroppable({ id: "end", data: { kind: "end" } satisfies Spot });
	return <div ref={setNodeRef} aria-hidden data-slot="drop-end" />;
}

/**
 * A group of an agent's conversations: its line folds it (Enter or Space where the keyboard is on it)
 * and is where conversations are dropped, and under it its conversations, one step in, each with its branches.
 * Folded, its line shows what its conversations call for; open, only that one waits, since its rows show the rest.
 */
function ConversationGroup({ agent, name, rows, entries }: { agent: string; name: string; rows: Conv[]; entries: Entry[] }) {
	const s = store;
	const folded = s.folded.has(`${agent}:group:${name}`);
	const sorting = useContext(SortingContext);
	const drag = useDraggable({ id: `drag-group:${name}`, data: { kind: "group", group: name } satisfies Held, disabled: !sorting });
	const head = useDroppable({ id: `head:${name}`, data: { kind: "head", group: name, folded } satisfies Spot, disabled: !sorting });
	const block = useDroppable({ id: `block:${name}`, data: { kind: "block", group: name, end: folded || !entries.length ? `head:${name}` : `row:${entries.at(-1)!.c.session}` } satisfies Spot, disabled: !sorting });
	const line = sorting?.aim?.line?.id === `head:${name}` ? sorting.aim.line : undefined;
	const all = s.standing(agent, rows.map((c) => c.session));
	const standing = folded || all === "waits" ? all : undefined;
	const count = rows.filter((c) => c.session !== "main" || c.tasks).length;
	const menu = async () => {
		const moves = sorting ? sorting.moves({ group: name }, null) : {};
		const picked = await contextMenu([
			{ id: "new", label: `New Conversation in ${name}` },
			{ id: "sep", label: "", separator: true },
			...(moves.up ? [{ id: "up", label: "Move Up" }] : []),
			...(moves.down ? [{ id: "down", label: "Move Down" }] : []),
			{ id: "rename", label: "Rename…" },
			{ id: "remove", label: "Remove Group…" },
		]);
		if (picked === "up") moves.up?.();
		if (picked === "down") moves.down?.();
		if (picked === "new") await s.newConversationIn(agent, name);
		if (picked === "rename") await s.renameGroup(agent, name);
		if (picked === "remove") await s.removeGroup(agent, name);
	};
	return (
		<div data-slot="conversation-group" data-state={folded ? "closed" : "open"} ref={block.setNodeRef} className={cn("rounded-md", sorting?.held?.kind === "group" && sorting.held.group === name && "opacity-50")}>
			<Collapsible open={!folded} onOpenChange={() => s.toggleGroupFold(agent, name)}>
				<SidebarMenu>
					<SidebarMenuItem
						ref={(el) => (drag.setNodeRef(el), head.setNodeRef(el))}
						data-drop={sorting?.aim?.onto === `head:${name}` ? "" : undefined}
						className={cn("rounded-md [-webkit-app-region:no-drag] data-[drop]:bg-accent", sorting && SORTABLE)}
						onContextMenu={(e) => (e.preventDefault(), (sorting?.opens(e) ?? true) && void menu())}
						{...(sorting ? drag.listeners : {})}
					>
						{line ? <DropLine line={line} /> : null}
						<CollapsibleTrigger render={<SidebarMenuButton title={`${name}: ${count === 1 ? "1 conversation" : `${count} conversations`}, kept even when unused`} />}>
							<span className="grid size-4 flex-none place-items-center">{standing ? <StatusMark standing={standing} /> : folded ? <FolderClosedIcon className="text-faint" /> : <FolderOpenIcon className="text-faint" />}</span>
							<span data-slot="group-label" className="min-w-0 flex-1 truncate">{name}</span>
						</CollapsibleTrigger>
						<SidebarMenuBadge className={UNDER_ACTIONS}>{count}</SidebarMenuBadge>
						<HoverTooltip><TooltipTrigger render={<SidebarMenuAction showOnHover onClick={() => void s.newConversationIn(agent, name)} onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} aria-label={`New conversation in ${name}`} />}><PlusIcon /></TooltipTrigger><TooltipContent>{`New conversation in ${name}`}</TooltipContent></HoverTooltip>
					</SidebarMenuItem>
				</SidebarMenu>
				<CollapsibleContent>
					<Listbox aria-label={`Conversations in ${name}`} className="outline-none" {...LISTBOX} value={s.active?.kind === "chat" && s.active.agent === agent ? s.active.session : null} onValueChange={onPick((session) => void s.openTab(agent, session))} render={<SidebarMenu />}>
						{entries.map(({ c, depth, place }) => <ConversationRow key={c.session} agent={agent} c={c} depth={depth} inset={1} place={place} />)}
					</Listbox>
				</CollapsibleContent>
			</Collapsible>
		</div>
	);
}

type Entry = { c: Conv; depth: number; place: Place };

function listOrder(a: AgentInfo) {
	const s = store;
	const list = s.conversations.get(a.id) ?? [];
	const grouping = s.groups.get(a.id) ?? { order: "recent" as const, groups: [] };
	const rows: Conv[] = list.some((c) => c.session === "main") ? [...list] : [{ session: "main", tasks: 0, last: 0, pinned: false, open: false }, ...list];
	// A conversation that is open in a tab and has not been said anything in yet is not in the daemon's list.
	for (const t of s.tabs) if (t.kind === "chat" && t.agent === a.id && !rows.some((c) => c.session === t.session)) rows.push({ session: t.session, tasks: 0, last: Date.now(), pinned: s.pins.has(t.key), open: true, group: s.placed.get(`${a.id}:${t.session}`) });
	const names = grouping.groups.map((g) => g.name);
	const rowsBy = new Map(rows.map((c) => [c.session, c]));
	const rootOf = (c: Conv) => {
		let at = c.session.endsWith("~u") && rowsBy.has(c.session.slice(0, -2)) ? c.session.slice(0, -2) : c.session;
		for (let i = 0; i < 50; i++) {
			const from = rowsBy.get(at)?.branch?.from;
			if (!from || from === at || !rowsBy.has(from)) break;
			at = from;
		}
		return at;
	};
	// The agent's own conversation and what was branched from it are in no group: they head the list, whatever group
	// they were given.
	const groupOf = (c?: Conv) => (c && rootOf(c) !== "main" && c.group && names.includes(c.group) ? c.group : undefined);
	const manual = grouping.order === "manual";
	const roots: OrderRoot[] = rows.filter((c) => c.session !== "main" && rootOf(c) === c.session).map((c) => ({ session: c.session, last: c.last, active: Math.max(...rows.filter((x) => rootOf(x) === c.session).map((x) => x.last)), pinned: c.pinned, ...(groupOf(c) ? { group: groupOf(c) } : {}) }));
	const shown: Arrangement = manual ? arrange({ layout: grouping.layout, within: Object.fromEntries(grouping.groups.map((g) => [g.name, g.sessions ?? []])) }, roots, names) : sortedOrder(roots, names, grouping.order === "name" ? "name" : "recent", (x) => s.titleOf(a.id, x));
	return { rows, rowsBy, rootOf, groupOf, manual, shown };
}

function Conversations({ a }: { a: AgentInfo }) {
	const s = store;
	const { rows, rowsBy, rootOf, groupOf, manual, shown } = listOrder(a);
	const entriesOf = (sessions: string[], list: string | null): Entry[] => {
		const out = threaded(sessions.flatMap((r) => [rowsBy.get(r)!, ...rows.filter((c) => c.session !== r && rootOf(c) === r)]).filter(Boolean));
		return out.map(({ c, depth }) => {
			const root = rootOf(c);
			return { c, depth, place: { list, root, end: out.findLast((x) => rootOf(x.c) === root)!.c.session } };
		});
	};
	const segments: Array<{ group: string } | { sessions: string[] }> = [];
	for (const item of shown.layout) {
		const last = segments.at(-1);
		if ("group" in item) segments.push({ group: item.group });
		else if (last && "sessions" in last) last.sessions.push(item.session);
		else segments.push({ sessions: [item.session] });
	}
	const own = entriesOf(["main"], null);
	const mainEnd = own.at(-1)?.c.session ?? "main";
	const [held, setHeld] = useState<Held>();
	useEffect(() => {
		if (!held) return;
		const grabbing = ["cursor-grabbing", "**:cursor-grabbing!"];
		document.documentElement.classList.add(...grabbing);
		return () => document.documentElement.classList.remove(...grabbing);
	}, [held]);
	const [aim, setAim] = useState<Aim>();
	const pointer = useRef({ x: 0, y: 0 });
	const gesture = useRef({ active: false, moved: false, menu: false });
	const sensors = useSensors(useSensor(LeftMouseSensor, { activationConstraint: { distance: 4 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }));
	const pinned = (x: string) => Boolean(rowsBy.get(x)?.pinned);
	const listOf = (list: string | null): OrderItem[] => (list === null ? shown.layout : (shown.within[list] ?? []).map((x) => ({ session: x })));
	const real = (x: OrderItem) => !("session" in x && x.session.endsWith("~u"));
	const others = (list: string | null, what: OrderItem) => listOf(list).filter((x) => real(x) && !sameItem(x, what));
	const after = (list: string | null, item: OrderItem, what: OrderItem) => {
		const items = others(list, what);
		const at = items.findIndex((x) => sameItem(x, item));
		return at < 0 ? null : (items[at + 1] ?? null);
	};
	const itemOf = (h: Held): OrderItem => (h.kind === "session" ? { session: h.session } : { group: h.group });
	const result = (what: OrderItem, into: string | null, before: OrderItem | null) => {
		try {
			const next = moveIn(shown, what, into, before, pinned);
			const joins = "session" in what && (groupOf(rowsBy.get(what.session)) ?? null) !== into;
			return joins || JSON.stringify(next) !== JSON.stringify(shown) ? next : undefined;
		} catch {
			return undefined;
		}
	};
	const move = (what: OrderItem, into: string | null, before: OrderItem | null) => {
		const next = result(what, into, before);
		if (!next) return;
		const family = "session" in what ? rows.filter((c) => c.session !== what.session && rootOf(c) === what.session).map((c) => c.session) : [];
		void s.moveItem(a.id, what, into, before, next, manual ? undefined : shown, family);
	};
	const moves = (item: OrderItem, list: string | null): Moves => {
		const items = listOf(list).filter(real);
		const at = items.findIndex((x) => sameItem(x, item));
		if (at < 0) return {};
		const up = at > 0 ? items[at - 1] : undefined;
		const down = at < items.length - 1 ? (items[at + 2] ?? null) : undefined;
		return { up: up && result(item, list, up) ? () => move(item, list, up) : undefined, down: down !== undefined && result(item, list, down) ? () => move(item, list, down) : undefined };
	};
	const endOf = (root: string) => entriesOf([root], null).at(-1)?.c.session ?? root;
	const groupFolded = (group: string) => s.folded.has(`${a.id}:group:${group}`);
	const lineFor = (into: string | null, before: OrderItem | null, what: OrderItem): Line | undefined => {
		if (into !== null) {
			if (groupFolded(into)) return undefined;
			if (before && "session" in before) return { id: `row:${before.session}`, edge: "top", depth: 1 };
			const last = others(into, what).at(-1);
			return last && "session" in last ? { id: `row:${endOf(last.session)}`, edge: "bottom", depth: 1 } : undefined;
		}
		if (before) return "group" in before ? { id: `head:${before.group}`, edge: "top", depth: 0 } : { id: `row:${before.session}`, edge: "top", depth: 0 };
		const last = others(null, what).at(-1);
		if (!last) return { id: `row:${mainEnd}`, edge: "bottom", depth: 0 };
		if ("session" in last) return { id: `row:${endOf(last.session)}`, edge: "bottom", depth: 0 };
		const inIt = groupFolded(last.group) ? undefined : others(last.group, what).at(-1);
		return { id: inIt && "session" in inIt ? `row:${endOf(inIt.session)}` : `head:${last.group}`, edge: "bottom", depth: 0 };
	};
	const same = (x: OrderItem | null, y: OrderItem | null) => x === y || sameItem(x, y);
	const aimAt = (h: Held, spot: Spot, rect: { top: number; height: number }): Aim | undefined => {
		const what = itemOf(h);
		const f = (pointer.current.y - rect.top) / Math.max(1, rect.height);
		const top = (): Aim => ({ into: null, before: others(null, what)[0] ?? null });
		let aimed: Aim | undefined;
		if (spot.kind === "end") aimed = { into: null, before: null };
		else if (spot.kind === "row") {
			const depth = spot.list === null ? 0 : 1;
			if (spot.root === "main") aimed = top();
			else if (h.kind === "session" && spot.root === h.session) aimed = undefined;
			else if (spot.session === spot.root && f < 0.5) aimed = { into: spot.list, before: { session: spot.root }, line: { id: `row:${spot.root}`, edge: "top", depth } };
			else aimed = { into: spot.list, before: after(spot.list, { session: spot.root }, what), line: { id: `row:${spot.end}`, edge: "bottom", depth } };
		} else if (spot.kind === "head") {
			if (f < 0.25) aimed = { into: null, before: { group: spot.group }, line: { id: `head:${spot.group}`, edge: "top", depth: 0 } };
			else if (spot.folded && f > 0.75) aimed = { into: null, before: after(null, { group: spot.group }, what), line: { id: `head:${spot.group}`, edge: "bottom", depth: 0 } };
			else aimed = { into: spot.group, before: others(spot.group, what)[0] ?? null, onto: `head:${spot.group}` };
		} else if (h.kind === "group" && spot.group === h.group) aimed = undefined;
		else if (f < 0.5) aimed = { into: null, before: { group: spot.group }, line: { id: `head:${spot.group}`, edge: "top", depth: 0 } };
		else aimed = { into: null, before: after(null, { group: spot.group }, what), line: { id: spot.end, edge: "bottom", depth: 0 } };
		if (!aimed) return undefined;
		const landed = landing(shown, what, aimed.into, aimed.before, pinned);
		if (!same(landed, aimed.before) || spot.kind === "end" || (spot.kind === "row" && spot.root === "main")) {
			const line = lineFor(aimed.into, landed, what);
			aimed = { into: aimed.into, before: landed, line, onto: line ? undefined : aimed.onto };
		}
		return result(what, aimed.into, aimed.before) ? aimed : undefined;
	};
	const collide: CollisionDetection = ({ active, droppableContainers, droppableRects, pointerCoordinates }) => {
		if (!pointerCoordinates) return [];
		pointer.current = pointerCoordinates;
		const h = active.data.current as Held | undefined;
		if (!h) return [];
		const { x, y } = pointerCoordinates;
		let best: { id: UniqueIdentifier; area: number; near: number } | undefined;
		for (const c of droppableContainers) {
			const spot = c.data.current as Spot | undefined;
			const r = droppableRects.get(c.id);
			if (!spot || !r || (!r.height && spot.kind !== "end") || !accepts(h, spot) || x < r.left || x > r.right) continue;
			const bottom = spot.kind === "end" ? r.top + 16 : r.bottom;
			const near = y < r.top ? r.top - y : y > bottom ? y - bottom : 0;
			if (near > 12) continue;
			const area = r.width * r.height;
			if (!best || near < best.near || (near === best.near && area < best.area)) best = { id: c.id, area, near };
		}
		return best ? [{ id: best.id }] : [];
	};
	const follow = (e: DragMoveEvent | DragEndEvent) => {
		const h = e.active.data.current as Held | undefined;
		const spot = e.over?.data.current as Spot | undefined;
		return h && spot && e.over ? aimAt(h, spot, e.over.rect) : undefined;
	};
	const nameOf = (h: Held | undefined) => (!h ? "" : h.kind === "session" ? s.titleOf(a.id, h.session) : `the group ${h.group}`);
	const opens = (e: React.MouseEvent) => {
		const g = gesture.current;
		if (touched(e) || (g.moved && g.active)) return false;
		if (g.active) (g.menu = true), setAim(undefined);
		return true;
	};
	const sorting: Sorting = { held, aim, moves, opens };
	const value = s.active?.kind === "chat" && s.active.agent === a.id ? s.active.session : null;
	const open = onPick((session) => void s.openTab(a.id, session));
	return (
		<DndContext
			sensors={sensors}
			collisionDetection={collide}
			onDragStart={(e: DragStartEvent) => ((gesture.current = { active: true, moved: false, menu: false }), setHeld(e.active.data.current as Held), setAim(undefined))}
			onDragMove={(e) => {
				if (Math.hypot(e.delta.x, e.delta.y) > 8) gesture.current.moved = true;
				if (gesture.current.menu) return;
				const next = follow(e);
				if (JSON.stringify(next) !== JSON.stringify(aim)) setAim(next);
			}}
			onDragEnd={(e) => {
				const h = e.active.data.current as Held | undefined;
				const end = gesture.current.menu ? undefined : follow(e);
				gesture.current = { ...gesture.current, active: false };
				setHeld(undefined);
				setAim(undefined);
				swallowClick();
				if (h && end) move(itemOf(h), end.into, end.before);
			}}
			onDragCancel={() => ((gesture.current = { ...gesture.current, active: false }), setHeld(undefined), setAim(undefined), swallowClick())}
			accessibility={{
				screenReaderInstructions: { draggable: "" },
				announcements: {
					onDragStart: ({ active }) => `Picked up ${nameOf(active.data.current as Held)}.`,
					onDragOver: () => undefined,
					onDragEnd: ({ active, over }) => (over ? `Moved ${nameOf(active.data.current as Held)}.` : `${nameOf(active.data.current as Held)} stays where it was.`),
					onDragCancel: ({ active }) => `${nameOf(active.data.current as Held)} stays where it was.`,
				},
			}}
		>
			<SortingContext.Provider value={sorting}>
				{own.length ? (
					<div data-slot="own-conversation" className="rounded-md">
						<Listbox aria-label={`${a.id}'s own conversation`} className="outline-none" {...LISTBOX} value={value} onValueChange={open} render={<SidebarMenu />}>
							{own.map(({ c, depth, place }) => <ConversationRow key={c.session} agent={a.id} c={c} depth={depth} place={place} />)}
						</Listbox>
					</div>
				) : null}
				{segments.map((seg, i) => {
					if ("group" in seg) return <ConversationGroup key={`group:${seg.group}`} agent={a.id} name={seg.group} rows={rows.filter((c) => groupOf(c) === seg.group)} entries={entriesOf(shown.within[seg.group] ?? [], seg.group)} />;
					const prev = i ? (segments[i - 1] as { group: string }).group : undefined;
					return (
						<div key={prev === undefined ? "loose" : `loose:${prev}`} data-slot="loose-conversations" className="rounded-md">
							<Listbox aria-label={prev === undefined ? `Conversations with ${a.id}` : `Conversations after ${prev} with ${a.id}`} className="outline-none" {...LISTBOX} value={value} onValueChange={open} render={<SidebarMenu />}>
								{entriesOf(seg.sessions, null).map(({ c, depth, place }) => <ConversationRow key={c.session} agent={a.id} c={c} depth={depth} place={place} />)}
							</Listbox>
						</div>
					);
				})}
				<EndZone />
				{createPortal(
					<DragOverlay dropAnimation={null}>
						{held ? (
							<div data-slot="drag-overlay" className="flex h-8 w-56 items-center gap-2 rounded-md border bg-sidebar px-2 text-sm text-sidebar-foreground opacity-90 shadow-md">
								{held.kind === "group" ? <FolderClosedIcon className="size-4 text-faint" /> : <MessageSquareIcon className="size-4 text-faint" />}
								<span className="min-w-0 flex-1 truncate">{held.kind === "group" ? held.group : s.titleOf(a.id, held.session)}</span>
							</div>
						) : null}
					</DragOverlay>,
					document.body,
				)}
			</SortingContext.Provider>
		</DndContext>
	);
}

/** Until when the switcher takes the keyboard back after its name was edited (a rename draws it anew, under the new name). */
let focusSwitcherUntil = 0;

function SidebarAgent({ a }: { a: AgentInfo }) {
	const s = store;
	const { isMobile, setOpenMobile } = useSidebar();
	const item = useRef<HTMLLIElement>(null);
	const [picking, setPicking] = useState(false);
	const [renaming, setRenaming] = useState(false);
	useEffect(() => {
		if (renaming || Date.now() > focusSwitcherUntil) return;
		if (document.activeElement && document.activeElement !== document.body) return;
		item.current?.querySelector<HTMLElement>("[data-slot=agent-switcher]")?.focus();
	});
	const [coloring, setColoring] = useState(false);
	const [next, setNext] = useState<"rename" | "color">();
	const closed = () => {
		if (next === "rename") setRenaming(true);
		if (next === "color") setColoring(true);
		setNext(undefined);
	};
	const calling = byStanding(s.agents.filter((o) => o.id !== a.id), (id) => s.standing(id)).flatMap((o) => {
		const standing = s.standing(o.id);
		return standing ? [{ agent: o, standing }] : [];
	});
	const go = (id: string) => {
		setOpenMobile(false);
		const at = s.calling(id);
		void (at ? s.showAgent(at.agent, at.session) : s.showAgent(id));
	};
	return (
		<>
			<SidebarMenu>
				<SidebarMenuItem ref={item} className="[-webkit-app-region:no-drag]">
					<AgentColorPicker agent={a} open={coloring} onOpenChange={setColoring} onChange={(c) => void s.colorAgent(a.id, c)} nativeButton={false} trigger={<span aria-hidden tabIndex={-1} className="pointer-events-none absolute top-2 left-2 size-8" />} />
					{renaming ? (
						<div className="flex h-12 items-center gap-2 p-2">
							<AgentAvatar agent={a} />
							<AgentNameInput id={a.id} className="h-8" onDone={(to) => ((focusSwitcherUntil = Date.now() + 3000), setRenaming(false), to && void s.renameAgent(a.id, to))} />
						</div>
					) : (
						<AgentSwitcher agents={s.agents} current={a} standing={(id) => s.standing(id)} onSelect={(id) => (id === a.id ? undefined : isMobile ? s.listAgent(id) : void s.showAgent(id))} onNewAgent={() => ((s.newAgent = true), s.touch())} onClosed={closed} returnFocus={!next} open={picking} onOpenChange={setPicking}>
							{(close) => (
								<CommandGroup forceMount>
									<CommandItem forceMount value="rename" data-agent-action="rename" onSelect={() => (setNext("rename"), close())}><PencilLineIcon />Rename…</CommandItem>
									<CommandItem forceMount value="color" data-agent-action="color" onSelect={() => (setNext("color"), close())}><PaletteIcon />Color…</CommandItem>
									<CommandItem forceMount value="agent settings" data-agent-action="settings" onSelect={() => (close(), s.openSettings("agents", a.id))}><SettingsIcon />Agent settings…</CommandItem>
									{a.main ? null : <CommandItem forceMount value="remove" data-agent-action="remove" className="text-destructive data-selected:text-destructive" onSelect={() => (close(), void s.removeAgent(a.id))}><Trash2Icon />Remove {a.id}…</CommandItem>}
								</CommandGroup>
							)}
						</AgentSwitcher>
					)}
				</SidebarMenuItem>
			</SidebarMenu>
			<AgentActivity calling={calling} onOpen={go} onMore={() => setPicking(true)} />
		</>
	);
}

export function AgentsHeader() {
	const scoped = store.scopedAgent;
	return scoped ? <SidebarAgent key={scoped.id} a={scoped} /> : <SidebarMenu><SidebarMenuItem><RowSkeleton width="50%" className="h-12" /></SidebarMenuItem></SidebarMenu>;
}

export function AgentsAdd() {
	const s = store;
	const a = s.scopedAgent;
	if (!a) return null;
	const order = s.groups.get(a.id)?.order ?? "recent";
	const label = `Conversations with ${a.id}: new, folder, group, sort`;
	const pickFolder = async () => {
		const dir = await s.chooseFolder(`Choose a folder for a conversation with ${a.id}`);
		if (dir) await s.openFolder(dir, a.id);
	};
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuButton data-actions="conversations" className="w-8 flex-none aria-expanded:bg-sidebar-accent" aria-label={label} aria-busy={s.choosingFolder || undefined} disabled={s.choosingFolder} />} />}>{s.choosingFolder ? <Spinner /> : <PlusIcon />}</TooltipTrigger>
				<TooltipContent>{label}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="start" className="w-fit min-w-56">
				<DropdownMenuGroup>
					<DropdownMenuItem data-agent-action="new" onClick={() => void s.newConversation(a.id)}><PlusIcon />New conversation with {a.id}</DropdownMenuItem>
					<DropdownMenuItem data-agent-action="folder" onClick={() => void pickFolder()}><FolderIcon />Open a folder with {a.id}…</DropdownMenuItem>
					<DropdownMenuItem data-agent-action="group" onClick={() => void s.newGroup(a.id)}><FolderPlusIcon />New Group…</DropdownMenuItem>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					<DropdownMenuLabel>Sort by</DropdownMenuLabel>
					<DropdownMenuRadioGroup value={order} onValueChange={(to: string) => void (to === "manual" ? s.sortConversations(a.id, "manual", listOrder(a).shown) : s.sortConversations(a.id, to === "name" ? "name" : "recent"))}>
						<DropdownMenuRadioItem value="recent" closeOnClick data-agent-action="recent">Last Used</DropdownMenuRadioItem>
						<DropdownMenuRadioItem value="name" closeOnClick data-agent-action="name">Name</DropdownMenuRadioItem>
						<DropdownMenuRadioItem value="manual" closeOnClick data-agent-action="manual">Custom Order</DropdownMenuRadioItem>
					</DropdownMenuRadioGroup>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function AgentsBody() {
	const s = store;
	const scoped = s.scopedAgent;
	if (!scoped) return null;
	return (
		<SidebarGroup className="gap-1" data-slot="sidebar-agent-conversations" data-agent={scoped.id}>
			{s.conversations.has(scoped.id) ? <AgentConversations a={scoped} /> : <ConversationsSkeleton />}
		</SidebarGroup>
	);
}
