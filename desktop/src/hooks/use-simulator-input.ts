// Input on a simulator screen (a <canvas> showing the device's frames), shared by the single device
// view (Simulator.tsx) and every tile of the apksim grid (SimulatorGrid.tsx), so both drive a device
// the same way: live pointer phases, the wheel (live on apksim, a swipe elsewhere), special keys, and typed text.
import { useEffect, useRef } from "react";

/** Keys sent as key presses; any other single character is typed as text. */
const SPECIAL_KEYS = new Set(["Enter", "Backspace", "Delete", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/** How long typed characters are gathered into one `text` action (typing fast sends words, not letters). */
const TYPE_BATCH_MS = 90;

/** How long wheel deltas are gathered into one swipe. */
const WHEEL_BATCH_MS = 45;

export interface ScreenPoint {
	/** 0..1 across the screen. */
	x: number;
	/** 0..1 down the screen. */
	y: number;
}

export interface SimulatorInputOptions {
	/** False while no device is shown: every handler does nothing. */
	enabled: boolean;
	/** A live pointer phase (no state comes back from these; errors are dropped). */
	pointer: (phase: "down" | "move" | "up", at: ScreenPoint) => Promise<unknown>;
	/** A discrete action whose answer updates the tab (swipe, key, text). */
	act: (op: Record<string, unknown>) => Promise<unknown>;
	/**
	 * A live wheel scroll (apksim): how far the content moves, as a share of the screen (down/right
	 * positive). Without it the wheel is played as a short swipe per burst (emulators, iOS).
	 */
	scroll?: (at: ScreenPoint, dy: number, dx: number) => Promise<unknown>;
	/** Called on a press, before it is sent (e.g. to fetch frames at full speed right away). */
	onPress?: () => void;
}

function pointOf(e: { clientX: number; clientY: number; currentTarget: Element }): ScreenPoint {
	const r = e.currentTarget.getBoundingClientRect();
	return {
		x: r.width > 0 ? Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) : 0.5,
		y: r.height > 0 ? Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) : 0.5,
	};
}

/**
 * Handlers for a simulator screen canvas, plus `dragging` and `lastAct` for its frame loop (which
 * fetches faster while the owner is using the screen).
 *
 * Pointer: one request in flight, the newest move replaces an unsent one, and the last move goes
 * out before the release, so a quick flick is not read as a tap and the release is never dropped.
 * Wheel: natural scrolling. Live where the device takes wheel events (`scroll`): one request in
 * flight and what comes meanwhile is added up, so the content follows the trackpad with no lag;
 * elsewhere one short swipe per burst. Keys stay on the screen
 * (propagation stops), so shortcuts of what holds the canvas do not fire while typing into the app.
 */
export function useSimulatorInput(opts: SimulatorInputOptions) {
	const o = useRef(opts);
	o.current = opts;
	const dragging = useRef(false);
	const lastAct = useRef(0);
	const queue = useRef<{ inflight: boolean; move?: ScreenPoint; up?: ScreenPoint }>({ inflight: false });
	const typed = useRef<{ buf: string; timer?: number }>({ buf: "" });
	const wheel = useRef<{ dx: number; dy: number; at: ScreenPoint; w: number; h: number; timer?: number }>({ dx: 0, dy: 0, at: { x: 0.5, y: 0.5 }, w: 0, h: 0 });
	const live = useRef<{ inflight: boolean; dx: number; dy: number; at: ScreenPoint }>({ inflight: false, dx: 0, dy: 0, at: { x: 0.5, y: 0.5 } });

	// Keys and typed text go out one after another, so "abc" then Enter arrives in that order.
	const keyLine = useRef<Promise<unknown>>(Promise.resolve());
	const sendKeys = (op: Record<string, unknown>) => {
		lastAct.current = performance.now();
		keyLine.current = keyLine.current.then(() => o.current.act(op)).catch(() => undefined);
	};
	/** Send what was typed and is still gathered (before a special key, or when the screen goes). */
	const flushTyped = () => {
		const t = typed.current;
		window.clearTimeout(t.timer);
		const text = t.buf;
		t.buf = "";
		if (text) sendKeys({ do: "text", text });
	};

	useEffect(
		() => () => {
			// Switching views unmounts the screen: what was typed in the last moment still goes out.
			flushTyped();
			window.clearTimeout(wheel.current.timer);
		},
		[],
	);

	const send = async (phase: "down" | "move" | "up", at: ScreenPoint) => {
		try {
			await o.current.pointer(phase, at);
		} catch {
			// A lost move or release is harmless: the next one (or the next press) carries on.
		} finally {
			lastAct.current = performance.now();
		}
	};

	const drain = async () => {
		const q = queue.current;
		if (q.inflight) return;
		q.inflight = true;
		try {
			while (q.move || q.up) {
				if (q.move) {
					const at = q.move;
					q.move = undefined;
					await send("move", at);
				} else if (q.up) {
					const at = q.up;
					q.up = undefined;
					await send("up", at);
				}
			}
		} finally {
			q.inflight = false;
		}
	};

	const act = (op: Record<string, unknown>) => {
		lastAct.current = performance.now();
		void o.current.act(op);
	};

	const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
		if (e.button !== 0 || !o.current.enabled) return;
		// What was typed goes to the field it was typed in, before the press moves focus elsewhere.
		flushTyped();
		e.currentTarget.focus();
		e.currentTarget.setPointerCapture(e.pointerId);
		dragging.current = true;
		lastAct.current = performance.now();
		o.current.onPress?.();
		const q = queue.current;
		q.move = q.up = undefined;
		q.inflight = true;
		void send("down", pointOf(e)).finally(() => {
			q.inflight = false;
			void drain();
		});
	};

	const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
		if (!dragging.current || !o.current.enabled) return;
		lastAct.current = performance.now();
		queue.current.move = pointOf(e);
		void drain();
	};

	const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
		if (!dragging.current) return;
		dragging.current = false;
		lastAct.current = performance.now();
		queue.current.up = pointOf(e);
		void drain();
	};

	const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
		// Pinch / ⌘-scroll belongs to what holds the canvas (the grid zooms with it).
		if (!o.current.enabled || e.ctrlKey || e.metaKey) return;
		const r = e.currentTarget.getBoundingClientRect();
		const scroll = o.current.scroll;
		if (scroll) {
			// Lines and pages (a mouse set so) in pixels, then as a share of the screen as it is shown.
			const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
			const l = live.current;
			l.at = pointOf(e);
			l.dy -= (e.deltaY * unit) / (r.height || 760);
			l.dx -= (e.deltaX * unit) / (r.width || 360);
			lastAct.current = performance.now();
			o.current.onPress?.();
			if (l.inflight) return;
			l.inflight = true;
			void (async () => {
				try {
					while (Math.abs(l.dy) > 0.0005 || Math.abs(l.dx) > 0.0005) {
						const { dy, dx, at } = l;
						l.dy = l.dx = 0;
						await scroll(at, dy, dx).catch(() => undefined);
						lastAct.current = performance.now();
					}
				} finally {
					l.inflight = false;
				}
			})();
			return;
		}
		const w = wheel.current;
		w.at = pointOf(e);
		w.w = r.width;
		w.h = r.height;
		w.dx += e.deltaX;
		w.dy += e.deltaY;
		window.clearTimeout(w.timer);
		w.timer = window.setTimeout(() => {
			// Natural scroll: scrolling down drags the content up (the finger moves upward).
			const dx = Math.max(-0.6, Math.min(0.6, -w.dx / (w.w || 360)));
			const dy = Math.max(-0.6, Math.min(0.6, -w.dy / (w.h || 760)));
			w.dx = w.dy = 0;
			if (Math.hypot(dx, dy) < 0.015) return;
			const { x, y } = w.at;
			act({ do: "swipe", x1: x, y1: y, x2: Math.min(Math.max(x + dx, 0.04), 0.96), y2: Math.min(Math.max(y + dy, 0.04), 0.96), durationMs: 180 });
		}, WHEEL_BATCH_MS);
	};

	const onKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
		if (!o.current.enabled || e.metaKey || e.ctrlKey || e.altKey) return;
		if (SPECIAL_KEYS.has(e.key)) {
			e.preventDefault();
			e.stopPropagation();
			flushTyped();
			sendKeys({ do: "key", key: e.key });
		} else if (e.key.length === 1) {
			e.preventDefault();
			e.stopPropagation();
			const t = typed.current;
			t.buf += e.key;
			window.clearTimeout(t.timer);
			t.timer = window.setTimeout(flushTyped, TYPE_BATCH_MS);
		}
	};

	return {
		dragging,
		lastAct,
		handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onWheel, onKeyDown },
	};
}
