import { type DragEvent as ReactDragEvent, type RefObject, useEffect, useState, useSyncExternalStore } from "react";
import { store } from "../model.ts";
import { plural } from "../text.ts";

/** A conversation held in a drag: whose it is, the group it is in, whether it is pinned, and its custom zone if any. */
export interface Held {
	agent: string;
	session: string;
	group?: string;
	pinned: boolean;
	zone?: string;
}

/** The conversations being dragged in the side bar: one, or the selection. One window, one drag: nothing of it rides on the event, which other pages could read. */
let dragging: Held[] | undefined;

/** The custom zone currently being dragged by its header to reorder zones among themselves. Mutually exclusive with `dragging`. */
let draggingZone: string | undefined;

const dragListeners = new Set<() => void>();
const subscribeDrag = (listener: () => void) => {
	dragListeners.add(listener);
	return () => {
		dragListeners.delete(listener);
	};
};
const emitDrag = () => {
	for (const listener of dragListeners) listener();
};

export const dragActive = () => Boolean(dragging);
const anyDragActive = () => Boolean(dragging || draggingZone);

/** Reactive flag: true while an in-window drag holds at least one unpinned conversation that can be dropped onto Pinned. */
export function usePinDragActive(): boolean {
	return useSyncExternalStore(subscribeDrag, () => Boolean(dragging?.some((h) => !h.pinned)), () => false);
}

/** Reactive flag: true while an in-window drag holds at least one conversation not already in `zoneId`. */
export function useZoneDragActive(zoneId: string): boolean {
	return useSyncExternalStore(subscribeDrag, () => Boolean(dragging?.some((h) => h.zone !== zoneId)), () => false);
}

/** Reactive flag: true while any conversations are being dragged in the side bar (reveals the "+ New zone" drop well). */
export function useAnyZoneDragActive(): boolean {
	return useSyncExternalStore(subscribeDrag, () => Boolean(dragging?.length), () => false);
}

/** Conversations currently held in an in-window sidebar drag (read-only view). */
export const heldDrag = (): readonly Held[] | undefined => dragging;

/** Consume the held sidebar drag on drop outside the sidebar (e.g. onto the composer). */
export function takeDrag(): Held[] | undefined {
	const held = dragging;
	if (!held) return undefined;
	dragging = undefined;
	emitDrag();
	store.clearSelection();
	return held;
}

/**
 * A drag of conversations starts: what is held is noted, and several are drawn as a count beside the pointer (with
 * `of`, the group they are dragged as: "Taxes · 3 conversations"). With nothing to hold (a group that is empty), no
 * drag starts.
 */
export function startDrag(e: ReactDragEvent, held: Held[], title: string, of?: string): void {
	if (!held.length) return e.preventDefault();
	dragging = held;
	emitDrag();
	const said = of ? `${of} · ${plural(held.length, "conversation")}` : held.length > 1 ? plural(held.length, "conversation") : title;
	e.dataTransfer.effectAllowed = "copyMove";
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
	if (!dragging) return;
	dragging = undefined;
	emitDrag();
}

/** Start dragging a custom zone by its header to reorder it among other custom zones. */
export function startZoneDrag(e: ReactDragEvent, zoneId: string, name: string): void {
	dragging = undefined;
	draggingZone = zoneId;
	emitDrag();
	e.dataTransfer.effectAllowed = "move";
	e.dataTransfer.setData("text/plain", name);
	const ghost = document.createElement("div");
	ghost.textContent = name;
	ghost.className = "pointer-events-none fixed -top-24 left-0 rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground";
	document.body.append(ghost);
	e.dataTransfer.setDragImage(ghost, 12, 12);
	setTimeout(() => ghost.remove());
}

export function endZoneDrag(): void {
	if (!draggingZone) return;
	draggingZone = undefined;
	emitDrag();
}

/** Compute the target splice index when moving `fromIndex` before or after `targetIndex`. */
function zoneDestIndex(fromIndex: number, targetIndex: number, place: "before" | "after"): number {
	const raw = place === "after" ? targetIndex + 1 : targetIndex;
	return fromIndex < raw ? raw - 1 : raw;
}

/** Drop-reorder target for Pinned or a custom zone well while another zone's header is being dragged. */
export function useZoneReorder(zoneId: string) {
	const [place, setPlace] = useState<"before" | "after" | false>(false);
	const activeZone = useSyncExternalStore(subscribeDrag, () => draggingZone, () => undefined);
	const targetDest = (e: ReactDragEvent): { fromId: string; place: "before" | "after"; dest: number } | undefined => {
		if (!draggingZone || draggingZone === zoneId) return undefined;
		const order = store.zoneOrder();
		const fromIndex = order.indexOf(draggingZone);
		const targetIndex = order.indexOf(zoneId);
		if (fromIndex < 0 || targetIndex < 0) return undefined;
		const at = e.currentTarget.getBoundingClientRect();
		let side: "before" | "after" = e.clientY < at.top + at.height / 2 ? "before" : "after";
		let dest = zoneDestIndex(fromIndex, targetIndex, side);
		// Hovering an adjacent zone's near half would be a no-op; snap to the opposite edge so the whole zone is a drop target.
		if (dest === fromIndex) {
			side = side === "before" ? "after" : "before";
			dest = zoneDestIndex(fromIndex, targetIndex, side);
		}
		if (dest === fromIndex) return undefined;
		return { fromId: draggingZone, place: side, dest };
	};
	return {
		dragging: activeZone === zoneId,
		place: activeZone && activeZone !== zoneId ? place : false,
		onDragOver: (e: ReactDragEvent) => {
			if (!draggingZone) return;
			const next = targetDest(e);
			if (!next) return setPlace(false);
			e.preventDefault();
			e.stopPropagation();
			e.dataTransfer.dropEffect = "move";
			setPlace(next.place);
		},
		onDragLeave: (e: ReactDragEvent) => {
			if (!draggingZone) return;
			if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPlace(false);
		},
		onDrop: (e: ReactDragEvent) => {
			if (!draggingZone) return;
			const next = targetDest(e);
			setPlace(false);
			draggingZone = undefined;
			emitDrag();
			if (!next) return;
			e.preventDefault();
			e.stopPropagation();
			void store.moveZone(next.fromId, next.dest);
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
	const active = useSyncExternalStore(subscribeDrag, dragActive, () => false);
	const ok = () => Boolean(dragging && fits(dragging));
	return {
		"data-drop": over && active ? "" : undefined,
		onDragOver: (e: ReactDragEvent) => {
			if (!ok()) return;
			e.preventDefault();
			e.stopPropagation();
			e.dataTransfer.dropEffect = "move";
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
			dragging = undefined;
			emitDrag();
			drop(held);
			// Dropped, the selection has done what it was made for.
			store.clearSelection();
		},
	};
}

/**
 * A place of an agent's that conversations are dropped on: one of its groups, or with null its conversations in no
 * group (its line, its own conversation, the rest). What is dropped is a conversation, the selection, or a whole group
 * picked up by its line: its conversations go where they are dropped, and the group stays, empty.
 *
 * The agent's own conversations change their group there. Another agent's are handed to this agent (after the owner's
 * yes: `Store.moveToAgent`), into that group where it is one.
 */
export function useDrop(agent: string, group: string | null) {
	const here = (h: Held) => h.agent === agent;
	return useTarget(
		(held) => held.some((h) => !here(h) || (h.group ?? null) !== group),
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

/** A custom zone takes any held conversations not already in it (from any agent, including pinned ones). */
export function useZoneDrop(zoneId: string) {
	return useTarget(
		(held) => held.some((h) => h.zone !== zoneId),
		(held) => void store.moveManyToZone(held.filter((h) => h.zone !== zoneId).map(({ agent, session }) => ({ agent, session })), zoneId),
	);
}

/** The ephemeral "+ New zone" drop slot creates a new auto-named zone immediately with whatever was dropped onto it. */
export function useNewZoneDrop() {
	return useTarget(
		(held) => held.length > 0,
		(held) => void store.createZoneWith(held.map(({ agent, session }) => ({ agent, session }))),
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
			if (!anyDragActive() || y === undefined || !view) return;
			const at = view.getBoundingClientRect();
			const up = at.top + EDGE - y;
			const down = y - (at.bottom - EDGE);
			const by = up > 0 ? -Math.ceil(Math.min(up, EDGE) / 4) : down > 0 ? Math.ceil(Math.min(down, EDGE) / 4) : 0;
			if (!by || (by < 0 ? view.scrollTop <= 0 : view.scrollTop + view.clientHeight >= view.scrollHeight)) return;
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
			if (!anyDragActive() || !view || !aroundOf(view).contains(e.target as Node | null)) return stop();
			y = e.clientY;
			if (!frame) frame = requestAnimationFrame(step);
		};
		// A valid drop target stops propagation, so observe the pointer before it reaches a row.
		document.addEventListener("dragover", over, true);
		document.addEventListener("dragend", stop);
		document.addEventListener("drop", stop);
		return () => {
			stop();
			document.removeEventListener("dragover", over, true);
			document.removeEventListener("dragend", stop);
			document.removeEventListener("drop", stop);
		};
	}, [list]);
}
