import { type DragEvent as ReactDragEvent, type RefObject, useEffect, useState, useSyncExternalStore } from "react";
import { type OrderItem, sameItem } from "../../../src/conversation-order.ts";
import { type AgentBody, bodyRows, conversationKey, shownOrder } from "../lenses.ts";
import { store } from "../model.ts";
import { plural } from "../text.ts";

/** A conversation held in a drag: whose it is, the group it is in, whether it is pinned. */
export interface Held {
	agent: string;
	session: string;
	group?: string;
	pinned: boolean;
}

/** The conversations being dragged in the side bar: one, or the selection. One window, one drag: nothing of it rides on the event, which other pages could read. */
let dragging: Held[] | undefined;

let draggingGroup: { agent: string; name: string } | undefined;

export const dragActive = () => Boolean(dragging);

/**
 * A drag of conversations starts: what is held is noted, and several are drawn as a count beside the pointer (with
 * `of`, the group they are dragged as: "Taxes · 3 conversations"). With nothing to hold, no drag starts, but for a
 * group, which can still move between others.
 */
export function startDrag(e: ReactDragEvent, held: Held[], title: string, of?: { agent: string; name: string }): void {
	if (!held.length && !of) return e.preventDefault();
	dragging = held;
	draggingGroup = of;
	const said = of ? (held.length ? `${of.name} · ${plural(held.length, "conversation")}` : of.name) : held.length > 1 ? plural(held.length, "conversation") : title;
	e.dataTransfer.effectAllowed = "move";
	e.dataTransfer.setData("text/plain", said);
	if (held.length < 2 && !of) return;
	const ghost = document.createElement("div");
	ghost.textContent = said;
	ghost.className = "pointer-events-none fixed -top-24 left-0 rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground";
	document.body.append(ghost);
	e.dataTransfer.setDragImage(ghost, 12, 12);
	setTimeout(() => ghost.remove());
}

export function endDrag(): void {
	dragging = undefined;
	draggingGroup = undefined;
	aimAt(undefined);
}

export interface DropLine {
	key: string;
	edge: "top" | "bottom";
	depth: number;
}

interface Aim {
	agent: string;
	what: OrderItem[];
	into: string | null;
	before: OrderItem | null;
	pins?: { keys: string[]; before: string | null };
	line?: DropLine;
}

let aim: Aim | "still" | undefined;
const watchers = new Set<() => void>();

function aimAt(next: Aim | "still" | undefined): void {
	if (JSON.stringify(next) === JSON.stringify(aim)) return;
	aim = next;
	for (const w of watchers) w();
}

const watch = (w: () => void) => (watchers.add(w), () => void watchers.delete(w));

export const lineKey = {
	row: (agent: string, session: string) => `row:${agent}:${session}`,
	group: (agent: string, name: string) => `group:${agent}:${name}`,
	box: (agent: string, name: string) => `box:${agent}:${name}`,
	pin: (agent: string, session: string) => `pin:${agent}:${session}`,
};

export function useDropLine(key: string): DropLine | undefined {
	return useSyncExternalStore(watch, () => (typeof aim === "object" && aim.line?.key === key ? aim.line : undefined));
}

export type Spot = { kind: "main" } | { kind: "row"; session: string; list: string | null; root: boolean } | { kind: "group"; name: string; folded: boolean } | { kind: "pinned"; session: string };

function between(body: AgentBody, spot: Exclude<Spot, { kind: "pinned" }>, at: number, whole: boolean): { into: string | null; before: OrderItem | null } | undefined {
	const shown = shownOrder(body);
	const after = (list: string | null, item: OrderItem) => {
		const items = list === null ? shown.layout : (shown.within[list] ?? []).map((session) => ({ session }));
		const i = items.findIndex((x) => sameItem(x, item));
		return i < 0 ? undefined : (items[i + 1] ?? null);
	};
	if (spot.kind === "main") return at >= 0.5 ? { into: null, before: shown.layout[0] ?? null } : undefined;
	if (spot.kind === "row") {
		if (spot.root && at < 0.5) return { into: spot.list, before: { session: spot.session } };
		const before = after(spot.list, { session: spot.session });
		return before === undefined ? undefined : { into: spot.list, before };
	}
	if (whole || at < 0.25) {
		if (at < (whole ? 0.5 : 0.25)) return { into: null, before: { group: spot.name } };
		const before = after(null, { group: spot.name });
		return before === undefined ? undefined : { into: null, before };
	}
	if (at <= 0.75) return undefined;
	if (!spot.folded) return { into: spot.name, before: shown.within[spot.name]?.[0] ? { session: shown.within[spot.name][0] } : null };
	const before = after(null, { group: spot.name });
	return before === undefined ? undefined : { into: null, before };
}

function lineOf(agent: string, body: AgentBody, what: OrderItem[], into: string | null, next: { layout: OrderItem[]; within: Record<string, string[]> }): DropLine | undefined {
	const depth = into === null ? 0 : 1;
	const items = into === null ? next.layout : (next.within[into] ?? []).map((session) => ({ session }));
	const at = items.findIndex((x) => sameItem(x, what[0]));
	if (at < 0) return undefined;
	const moved = (x: OrderItem) => what.some((w) => sameItem(w, x));
	const following = items.slice(at + 1).find((x) => !moved(x));
	if (following) return { key: "session" in following ? lineKey.row(agent, following.session) : lineKey.group(agent, following.group), edge: "top", depth };
	const previous = items.slice(0, at).findLast((x) => !moved(x));
	if (!previous) return into === null ? undefined : { key: lineKey.group(agent, into), edge: "bottom", depth: 1 };
	if ("group" in previous) {
		const g = body.items.find((i) => i.kind === "group" && i.name === previous.group);
		const open = g?.rows.length && !store.folded.has(`${agent}:group:${previous.group}`);
		return { key: open ? lineKey.box(agent, previous.group) : lineKey.group(agent, previous.group), edge: "bottom", depth: 0 };
	}
	const rows = (into === null ? body.items.find((i) => i.kind === "thread" && i.rows[0].c.session === previous.session)?.rows : body.items.find((i) => i.kind === "group" && i.name === into)?.rows) ?? [];
	const from = rows.findIndex((r) => r.c.session === previous.session);
	const last = rows.slice(from + 1).findIndex((r) => r.depth === 0);
	const end = from < 0 ? previous.session : rows[last < 0 ? rows.length - 1 : from + last].c.session;
	return { key: lineKey.row(agent, end), edge: "bottom", depth };
}

function aimOver(agent: string, spot: Spot, at: number): Aim | "still" | undefined {
	const held = dragging;
	if (spot.kind === "pinned") {
		if (!held?.length || draggingGroup || held.some((h) => !h.pinned)) return undefined;
		const found = store.pinPlace(held.map((h) => conversationKey(h.agent, h.session)), conversationKey(agent, spot.session), at >= 0.5);
		if (found === undefined || found === "still") return found;
		return { agent, what: [], into: null, before: null, pins: found, line: { key: lineKey.pin(agent, spot.session), edge: at >= 0.5 ? "bottom" : "top", depth: 1 } };
	}
	if (!held || held.some((h) => h.agent !== agent) || (draggingGroup && draggingGroup.agent !== agent)) return undefined;
	if (!held.length && !draggingGroup) return undefined;
	const body = store.agentBody(agent);
	const place = between(body, spot, at, Boolean(draggingGroup));
	if (!place || (draggingGroup && place.into !== null)) return undefined;
	const shownAt = new Map(bodyRows(body).map((r, i) => [r.c.session, i]));
	const what: OrderItem[] = draggingGroup ? [{ group: draggingGroup.name }] : [...held].sort((x, y) => (shownAt.get(x.session) ?? 0) - (shownAt.get(y.session) ?? 0)).map((h) => ({ session: h.session }));
	const shown = shownOrder(body);
	const list = place.into === null ? shown.layout : (shown.within[place.into] ?? []).map((session) => ({ session }));
	let before = place.before;
	while (before && what.some((w) => sameItem(w, before))) before = list[list.findIndex((x) => sameItem(x, before)) + 1] ?? null;
	const next = store.orderAfter(agent, what, place.into, before);
	if (!next) return "still";
	return { agent, what, into: place.into, before, line: lineOf(agent, body, what, place.into, next) };
}

function blockOf(agent: string, spot: Spot, el: Element): [Spot, Element[]] {
	if (spot.kind !== "group" && spot.kind !== "row") return [spot, [el]];
	const box = el.closest("[data-slot=conversation-group]");
	if (box && (spot.kind === "group" || spot.list !== null)) return [spot.kind === "group" ? spot : { kind: "group", name: spot.list!, folded: false }, [box]];
	if (spot.kind === "group") return [spot, [el]];
	const thread = store.agentBody(agent).items.find((i) => i.kind === "thread" && i.rows[0].c.session === spot.session);
	const rows = (thread?.rows ?? []).flatMap((r) => el.parentElement?.querySelector(`:scope > [data-session="${CSS.escape(r.c.session)}"]`) ?? []);
	return [{ ...spot, root: true }, rows.length ? rows : [el]];
}

export function useReorder(agent: string, spot: Spot | undefined) {
	if (!spot) return {};
	return {
		"data-reorder": "",
		onDragOver: (e: ReactDragEvent) => {
			const [aimed, els] = draggingGroup?.agent === agent ? blockOf(agent, spot, e.currentTarget) : [spot, [e.currentTarget]];
			const top = els[0].getBoundingClientRect().top;
			const height = els.at(-1)!.getBoundingClientRect().bottom - top;
			const found = aimOver(agent, aimed, height ? (e.clientY - top) / height : 0);
			aimAt(found);
			if (!found) return;
			e.stopPropagation();
			if (found === "still") return;
			e.preventDefault();
			e.dataTransfer.dropEffect = "move";
		},
		onDragLeave: (e: ReactDragEvent) => {
			const to = e.relatedTarget instanceof Element ? e.relatedTarget : null;
			if (!e.currentTarget.contains(to) && !to?.closest("[data-reorder]")) aimAt(undefined);
		},
		onDrop: (e: ReactDragEvent) => {
			const found = aim;
			if (typeof found !== "object" || found.agent !== agent) return;
			e.preventDefault();
			e.stopPropagation();
			endDrag();
			void (found.pins ? store.movePins(found.pins.keys, found.pins.before) : store.reorder(found.agent, found.what, found.into, found.before));
			store.clearSelection();
		},
	};
}

/**
 * How a place that takes a drop shows it while what is held is over it: the row's own highlight and the stock focus
 * ring, inside it so that its neighbours do not cover it. Where nothing can be dropped the pointer says so itself.
 */
export const DROP_TARGET = "rounded-md data-[drop]:bg-sidebar-accent data-[drop]:ring-2 data-[drop]:ring-sidebar-ring data-[drop]:ring-inset";

/** A place a drag can be dropped on: `fits` says whether what is held can go there, `drop` puts it there. */
function useTarget(fits: (held: Held[]) => boolean, drop: (held: Held[]) => void) {
	const [over, setOver] = useState(false);
	const aiming = useSyncExternalStore(watch, () => Boolean(aim));
	const ok = () => Boolean(dragging && fits(dragging));
	return {
		"data-drop": over && !aiming ? "" : undefined,
		onDragOver: (e: ReactDragEvent) => {
			if (!ok()) return;
			e.preventDefault();
			e.stopPropagation();
			e.dataTransfer.dropEffect = "move";
			aimAt(undefined);
			setOver(true);
		},
		onDragLeave: (e: ReactDragEvent) => {
			if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
		},
		onDrop: (e: ReactDragEvent) => {
			setOver(false);
			if (!ok()) return;
			e.preventDefault();
			e.stopPropagation();
			const held = dragging!;
			endDrag();
			drop(held);
			// Dropped, the selection has done what it was made for.
			store.clearSelection();
		},
	};
}

/**
 * A place of an agent's that conversations are dropped on: one of its groups, or with null its conversations in no
 * group (its line, its own conversation, the rest). What is dropped is a conversation, the selection, or a whole group
 * of another agent's picked up by its line: its conversations go where they are dropped, and the group stays, empty.
 *
 * The agent's own conversations change their group there. Another agent's are handed to this agent (after the owner's
 * yes: `Store.moveToAgent`), into that group where it is one.
 */
export function useDrop(agent: string, group: string | null) {
	const here = (h: Held) => h.agent === agent;
	return useTarget(
		(held) => draggingGroup?.agent !== agent && held.some((h) => !here(h) || (h.group ?? null) !== group),
		(held) => {
			const own = held.filter((h) => here(h) && (h.group ?? null) !== group).map((h) => h.session);
			const others = held.filter((h) => !here(h));
			if (own.length) void store.moveManyToGroup(agent, own, group);
			if (others.length) void store.moveToAgent(others, agent, group ?? undefined);
		},
	);
}

/** Pinned takes what is held, whoever's it is, when some of it is not pinned yet: dropped there, it is pinned. */
export function usePinDrop() {
	return useTarget(
		(held) => held.some((h) => !h.pinned),
		(held) => void store.pinMany(held.filter((h) => !h.pinned), true),
	);
}

/** How near an edge of the list the pointer has to be for the list to move, in pixels. */
const EDGE = 56;

/**
 * While conversations are dragged, the list moves with them: with the pointer near its top or its bottom edge (or
 * past it, over what is above or below the list in the side bar) it scrolls that way, the faster the nearer. It
 * stops where the pointer leaves the side bar, and when the drag ends.
 */
export function useDragScroll(list: RefObject<HTMLElement | null>): void {
	useEffect(() => {
		// The list may not be drawn yet when this starts (its conversations are still loading): it is looked up as the drag moves.
		const viewOf = () => list.current?.closest<HTMLElement>("[data-slot=scroll-area-viewport]") ?? undefined;
		const aroundOf = (view: HTMLElement) => view.closest<HTMLElement>("[data-slot=sidebar]") ?? view;
		let y: number | undefined;
		let frame = 0;
		const step = () => {
			frame = 0;
			const view = viewOf();
			if (!dragActive() || y === undefined || !view) return;
			const at = view.getBoundingClientRect();
			const up = at.top + EDGE - y;
			const down = y - (at.bottom - EDGE);
			const by = up > 0 ? -Math.ceil(Math.min(up, EDGE) / 4) : down > 0 ? Math.ceil(Math.min(down, EDGE) / 4) : 0;
			if (!by) return;
			view.scrollTop += by;
			frame = requestAnimationFrame(step);
		};
		const stop = () => {
			y = undefined;
			if (frame) cancelAnimationFrame(frame);
			frame = 0;
		};
		const over = (e: DragEvent) => {
			const view = viewOf();
			// Only while the pointer is over the side bar: past it, the list holds still.
			if (!dragActive() || !view || !aroundOf(view).contains(e.target as Node | null)) return stop();
			y = e.clientY;
			if (!frame) frame = requestAnimationFrame(step);
		};
		document.addEventListener("dragover", over);
		document.addEventListener("dragend", stop);
		document.addEventListener("drop", stop);
		return () => {
			stop();
			document.removeEventListener("dragover", over);
			document.removeEventListener("dragend", stop);
			document.removeEventListener("drop", stop);
		};
	}, [list]);
}
