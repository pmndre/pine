// Resize handles for an apksim screen, shared by the grid tiles (SimulatorGrid.tsx) and the single
// device view (Simulator.tsx). apksim resizes the display itself, live, as a resizable window would.
// The eight handles are the Design canvas's (RESIZE_HANDLES in design/types.ts, same look): corners
// and edge midpoints, so a device at the pane's edge grows from a side with room, and an edge
// changes one side only. A drag shows an outline in device pixels; letting go sends the size.
// The parent is the screen's box: `relative` and a `group/screen`.
import { useRef, useState } from "react";
import { RESIZE_HANDLES, type ResizeDir } from "@/design/types";
import { dragSize } from "@/lib/simulator-grid";
import { cn } from "@/lib/utils";

type Size = { width: number; height: number };

/** Which way a drag on each handle grows the display (the opposite side stays put). */
const GROW: Record<ResizeDir, { sx: -1 | 0 | 1; sy: -1 | 0 | 1 }> = {
	nw: { sx: -1, sy: -1 },
	n: { sx: 0, sy: -1 },
	ne: { sx: 1, sy: -1 },
	e: { sx: 1, sy: 0 },
	se: { sx: 1, sy: 1 },
	s: { sx: 0, sy: 1 },
	sw: { sx: -1, sy: 1 },
	w: { sx: -1, sy: 0 },
};

export function SimulatorResize({
	screen,
	height,
	zoom = 1,
	radius,
	maxSide,
	round = false,
	onResize,
	onReset,
	onActive,
}: {
	/** The display's size now, in device pixels. */
	screen: Size;
	/** How tall the screen is drawn, in layout pixels (before any canvas zoom). */
	height: number;
	/** The grid canvas's zoom: handles and labels keep their size on screen. */
	zoom?: number;
	radius: number;
	/** The server's cap on a side (4096: larger sides crash apksim's GPU renderer). */
	maxSide?: number;
	/** A round watch face: it only scales uniformly, or it turns into an oval. */
	round?: boolean;
	onResize: (size: Size) => Promise<unknown>;
	onReset: () => void;
	/** A drag started or ended (the grid lifts the tile above its neighbours meanwhile). */
	onActive?: (active: boolean) => void;
}) {
	const [outline, setOutline] = useState<Size>();
	const [dir, setDir] = useState<ResizeDir>("se");
	const grab = useRef<{ id: number; x: number; y: number; k: number; dir: ResizeDir } | undefined>(undefined);
	const k = screen.height / Math.max(1, height);

	// The size of the last move: a release can come before React drew it, so it is read from here.
	const latest = useRef<Size | undefined>(undefined);
	const show = (next: Size | undefined) => {
		latest.current = next;
		setOutline(next);
		onActive?.(Boolean(next));
	};
	const onDown = (d: ResizeDir) => (e: React.PointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		e.currentTarget.setPointerCapture(e.pointerId);
		grab.current = { id: e.pointerId, x: e.clientX, y: e.clientY, k, dir: d };
		setDir(d);
		show(screen);
	};
	const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = grab.current;
		if (!g || g.id !== e.pointerId) return;
		const { sx, sy } = GROW[g.dir];
		const dx = ((e.clientX - g.x) / zoom) * g.k * sx;
		const dy = ((e.clientY - g.y) / zoom) * g.k * sy;
		// Shift keeps the shape; a watch always does.
		latest.current = dragSize(screen, dx, dy, e.shiftKey || round, maxSide);
		setOutline(latest.current);
	};
	const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = grab.current;
		if (!g || g.id !== e.pointerId) return;
		grab.current = undefined;
		const to = latest.current;
		if (!to || (to.width === screen.width && to.height === screen.height)) return show(undefined);
		// The outline stays until the instance answers; then the next frame shows the new size.
		void onResize(to).finally(() => show(undefined));
	};
	// A drag that loses its pointer (the window lost focus, the handle remounted) changes nothing.
	const onLost = () => {
		if (!grab.current) return;
		grab.current = undefined;
		show(undefined);
	};

	const { sx, sy } = GROW[dir];
	return (
		<>
			{outline ? (
				<div
					aria-hidden
					data-slot="simulator-resize-outline"
					className={cn(
						"pointer-events-none absolute z-10 flex items-center justify-center border-dashed border-ring bg-ring/10",
						sx < 0 ? "right-0" : "left-0",
						sy < 0 ? "bottom-0" : "top-0",
					)}
					style={{ width: `${outline.width / k}px`, height: `${outline.height / k}px`, borderRadius: `${radius}px`, borderWidth: `${2 / zoom}px` }}
				>
					<span
						className="rounded-md bg-popover px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-popover-foreground tabular-nums shadow-md"
						style={{ transform: `scale(${1 / zoom})` }}
					>
						{outline.width} × {outline.height}
					</span>
				</div>
			) : null}
			{RESIZE_HANDLES.map((h) => {
				const g = GROW[h.dir];
				// Placed by its centre on the screen's edge, and kept the same size on screen at any zoom.
				const left = g.sx < 0 ? "0%" : g.sx > 0 ? "100%" : "50%";
				const top = g.sy < 0 ? "0%" : g.sy > 0 ? "100%" : "50%";
				return (
					<div
						key={h.dir}
						aria-hidden
						data-slot="simulator-resize-handle"
						data-handle={h.dir}
						className={cn(
							"absolute z-20 flex size-4 touch-none items-center justify-center group-hover/screen:opacity-100",
							h.cursor,
							outline && dir === h.dir ? "opacity-100" : "opacity-0",
						)}
						style={{ left, top, transform: `translate(-50%, -50%) scale(${1 / zoom})` }}
						onPointerDown={onDown(h.dir)}
						onPointerMove={onMove}
						onPointerUp={onUp}
						onPointerCancel={onLost}
						onLostPointerCapture={onLost}
						onDoubleClick={onReset}
					>
						{/* The Design canvas's handle. */}
						<span aria-hidden className="size-2 rounded-[2px] border-[1.5px] border-blue-600 bg-white shadow-xs" />
					</div>
				);
			})}
		</>
	);
}
