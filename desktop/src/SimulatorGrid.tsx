// Side-by-side live previews of every running apksim instance (Simulator tab, Code pane), on a
// canvas that zooms and pans as a whole (camera math in lib/simulator-grid.ts on lib/pan-zoom.ts).
// Each tile polls its own frame (`/simulator/frame?device=apksim:<name>`) and sends pointer, wheel,
// and key input tagged with its device id, so the owner can drive any instance without switching
// the conversation's active device. Only shown when two or more instances run.
import {
	ArrowLeftIcon,
	CopyIcon,
	EllipsisIcon,
	Maximize2Icon,
	PowerIcon,
	RefreshCwIcon,
	RotateCwIcon,
	ScalingIcon,
	StarIcon,
	TvMinimalIcon,
	ZoomInIcon,
	ZoomOutIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { attachPanZoomGestures, type Camera, panCamera, resolveWheelGesture, stepZoomInBounds } from "@/lib/pan-zoom";
import { clampGrid, FIT, fitGrid, focusGrid, frameEdge, GRID_ZOOM, GRID_ZOOM_STEPS, restMs, sameCamera, screenRadius, TILE_MIN_W, tileGap, zoomGridAt } from "@/lib/simulator-grid";
import { cn } from "@/lib/utils";
import { api, media, type SimulatorDevice } from "./api.ts";
import { useSimulatorInput } from "./hooks/use-simulator-input.ts";
import { SimulatorRemote } from "./SimulatorRemote.tsx";
import { SimulatorResize } from "./SimulatorResize.tsx";

const GAP_CLASS = { 8: "gap-2", 12: "gap-3", 16: "gap-4" } as const;

/** Margin around the fitted grid. Only the layout keeps it: zoomed in, devices reach the pane's edges. */
const GRID_PAD = 16;

type Op = Record<string, unknown>;

function Tile({
	agent,
	session,
	id,
	device,
	active,
	visible,
	send,
	onExpand,
	height,
	onAspect,
	tiles,
	zoom,
	focused,
	steering,
	restarting,
	engaged,
	onEngage,
	maxSide,
	root,
	onZoomTo,
}: {
	agent: string;
	session: string;
	id: string;
	device?: SimulatorDevice;
	active: boolean;
	visible: boolean;
	send: (op: Op, markBusy?: boolean) => Promise<void>;
	onExpand: () => void;
	/** Screen height in layout pixels, chosen by the grid so every tile fits at zoom 1. */
	height: number;
	onAspect: (id: string, aspect: number) => void;
	/** How many tiles the grid shows, for pacing the ones not in use. */
	tiles: number;
	/** The canvas zoom: frames are asked for at the size they are shown, and the title keeps its size. */
	zoom: number;
	/** The device the canvas was zoomed to: it gets every frame while zoomed in. */
	focused: boolean;
	/** An agent is driving this device right now: it glows, as the browser does. */
	steering: boolean;
	/** The device is restarting in place (a new build): its last frame stays, blurred, until it is back. */
	restarting: boolean;
	/** Clicked last: the wheel over it scrolls its app. Over any other tile the wheel pans the grid. */
	engaged: boolean;
	onEngage: () => void;
	/** Largest display side a resize may ask for (the server's cap). */
	maxSide?: number;
	/** The grid's viewport, to tell whether this tile is on screen at all. */
	root: React.RefObject<HTMLDivElement | null>;
	onZoomTo: (el: HTMLElement) => void;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const tileRef = useRef<HTMLDivElement>(null);
	const [inView, setInView] = useState(true);
	const [drawn, setDrawn] = useState(false);
	const drawnRef = useRef(false);
	const [size, setSize] = useState<{ w: number; h: number }>();
	const wake = useRef<(force?: boolean) => void>(() => {});
	// Read by the frame loop: a restarting device keeps its last frame (blurred) instead of its black launch frames.
	const frozen = useRef(restarting);
	frozen.current = restarting;
	// Everything on this screen goes to this instance, without making it the active device.
	const { dragging, lastAct, handlers } = useSimulatorInput({
		enabled: true,
		pointer: (phase, at) => api.simulatorInput(agent, session, { do: `pointer_${phase}`, ...at, device: id }),
		act: (op) => send({ ...op, device: id }),
		scroll: (at, dy, dx) => api.simulatorInput(agent, session, { do: "scroll", ...at, dy, dx, device: id }),
		onPress: () => wake.current(),
	});
	const name = id.slice("apksim:".length);
	const onAspectRef = useRef(onAspect);
	onAspectRef.current = onAspect;
	const aspect = size ? size.w / size.h : 9 / 19.5;
	// The hardware comes from the device's profile (its type and screen shape), not its name.
	const kind = device?.round ? "wear" : device?.deviceType === "tv" ? "tv" : device?.runtime?.split(" · ")[1];
	const radius = screenRadius(height, aspect, kind, device);
	// Read by the frame loop each round, so a zoom, resize, or new tile count applies to the next request.
	const pace = useRef({ edge: 480, tiles, focused });
	pace.current = { edge: frameEdge(Math.max(height, height * aspect) * zoom, window.devicePixelRatio || 1), tiles, focused: focused && zoom >= 2 };

	// Zoomed in, most tiles are off screen: those fetch nothing until they come back into view.
	useEffect(() => {
		const el = tileRef.current;
		if (!el) return;
		const io = new IntersectionObserver((entries) => setInView(entries.some((e) => e.isIntersecting)), { root: root.current, threshold: 0 });
		io.observe(el);
		return () => io.disconnect();
	}, [root]);
	const live = visible && inView;

	// Zoomed to a new size: a sharp frame now, not after the next change on screen. Not on the first
	// render, where the frame loop's own first request already asks at this size.
	const edgeNow = pace.current.edge;
	const lastEdge = useRef(edgeNow);
	useEffect(() => {
		if (lastEdge.current === edgeNow) return;
		lastEdge.current = edgeNow;
		const t = window.setTimeout(() => wake.current(true), 120);
		return () => window.clearTimeout(t);
	}, [edgeNow]);

	// Back from a restart: its new screen now, not after the tile's resting pause.
	useEffect(() => {
		if (!restarting) wake.current(true);
	}, [restarting]);

	// A device of an app's group is shown by what it is ("tablet · dark"), its app's primary by a star.
	const title = device?.label ?? name;
	const primary = device?.role === "primary";
	const follower = device?.role === "follower";

	// Own frame loop; paused while hidden or off screen.
	useEffect(() => {
		if (!live) return;
		let n = 0;
		let timer: number | undefined;
		let stopped = false;
		let hotNow = false;
		let loading = false;
		let askedEdge = 0;
		// In use: touched in the last 2 s, focused, or the device the canvas is zoomed to.
		const hot = () => dragging.current || performance.now() - lastAct.current < 2000 || document.activeElement === canvasRef.current || pace.current.focused;
		const picture = new Image();
		const next = (ms: number) => {
			if (!stopped) timer = window.setTimeout(load, ms);
		};
		const load = () => {
			if (stopped) return;
			if (document.hidden) return next(1000);
			// Only a tile in use long-polls (the server answers with the next changed frame). The rest ask
			// for the latest frame and get it at once: two dozen requests held open would queue clicks
			// and moves behind them (a browser opens only a few connections to one server). A new size
			// asks at once too: a long poll would wait for the screen to change first.
			const resized = pace.current.edge !== askedEdge;
			askedEdge = pace.current.edge;
			hotNow = hot() && !resized;
			loading = true;
			picture.src = media.simulator(agent, session, ++n, { device: id, wait: hotNow, edge: askedEdge });
		};
		picture.onload = () => {
			loading = false;
			if (stopped) return;
			const c = canvasRef.current;
			if (c && picture.naturalWidth > 0 && !(frozen.current && drawnRef.current)) {
				if (c.width !== picture.naturalWidth || c.height !== picture.naturalHeight) {
					c.width = picture.naturalWidth;
					c.height = picture.naturalHeight;
				}
				c.getContext("2d")?.drawImage(picture, 0, 0);
				drawnRef.current = true;
				setDrawn(true);
				const w = picture.naturalWidth;
				const h = picture.naturalHeight;
				setSize((p) => (p && p.w === w && p.h === h ? p : { w, h }));
				onAspectRef.current(id, w / h);
			}
			next(hotNow ? 0 : restMs(pace.current.tiles));
		};
		picture.onerror = () => {
			loading = false;
			next(hotNow ? 300 : 800);
		};
		// Touching a resting tile asks for a frame now instead of after its pause. force: also replace
		// a request in flight (a new src cancels the old one), as after a zoom.
		wake.current = (force = false) => {
			if (stopped || (loading && !force)) return;
			window.clearTimeout(timer);
			load();
		};
		load();
		return () => {
			stopped = true;
			window.clearTimeout(timer);
			picture.onload = picture.onerror = null;
			picture.removeAttribute("src");
		};
	}, [agent, session, id, live]);

	const act = (op: Op, busy = false) => {
		lastAct.current = performance.now();
		return send({ ...op, device: id }, busy);
	};

	// Resizing the display itself (apksim resizes live, as a window would): SimulatorResize.tsx.
	const screen = device?.screen;
	const natural = device?.natural;
	const resized = Boolean(screen && natural && (screen.width !== natural.width || screen.height !== natural.height));
	const [resizing, setResizing] = useState(false);
	const resetSize = () => void act({ do: "apksim_resize", reset: true });

	return (
		<div ref={tileRef} data-slot="simulator-grid-tile" className={cn("relative flex flex-none flex-col items-center gap-1.5", resizing && "z-10")} style={{ width: `${Math.max(TILE_MIN_W, Math.round(height * aspect))}px` }}>
			<div className="relative h-6 w-full min-w-0">
				{/* Counter-scaled: the title keeps its size at any zoom, like a label on a design canvas.
				    Double-click it to zoom the canvas onto this device (again: back to all). */}
				<div
					className="absolute bottom-0 left-0 flex h-6 min-w-0 cursor-zoom-in items-center gap-1 overflow-hidden px-0.5 select-none"
					style={{ width: `${100 * zoom}%`, transform: `scale(${1 / zoom})`, transformOrigin: "left bottom" }}
					onDoubleClick={() => tileRef.current && onZoomTo(tileRef.current)}
				>
					{active ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-selection-mark" /> : null}
					{primary ? (
						<HoverTooltip>
							<TooltipTrigger render={<StarIcon aria-label="Primary: keeps the app's data" className="size-3 shrink-0 fill-current text-muted-foreground" />} />
							<TooltipContent>Primary: keeps the app's data; the others are copies of it</TooltipContent>
						</HoverTooltip>
					) : null}
					<span className={cn("min-w-0 flex-1 truncate text-xs", active ? "font-medium text-foreground" : "text-muted-foreground")}>{title}</span>
					{device?.stale ? (
						<HoverTooltip>
							<TooltipTrigger
								render={
									<Button variant="ghost" size="icon-xs" aria-label={`Refresh ${title} from the primary`} className="shrink-0" onClick={() => void send({ do: "apksim_refresh", id }, true)}>
										<span aria-hidden className="size-1.5 rounded-full bg-warn" />
									</Button>
								}
							/>
							<TooltipContent>The primary changed since this copy was made: refresh it</TooltipContent>
						</HoverTooltip>
					) : null}
					{/* A TV app is driven by D-pad focus: its remote opens beside the tile. */}
					{device?.deviceType === "tv" ? (
						<Popover>
							<HoverTooltip>
								<TooltipTrigger
									render={
										<PopoverTrigger
											render={
												<Button variant="ghost" size="icon-xs" aria-label={`${name} remote`} className="shrink-0" onDoubleClick={(e) => e.stopPropagation()}>
													<TvMinimalIcon />
												</Button>
											}
										/>
									}
								/>
								<TooltipContent>Remote</TooltipContent>
							</HoverTooltip>
							{/* One frame: the popover is the remote's body here (its rounding, no padding), and the remote
							    leaves out its own border, fill and shadow. */}
							<PopoverContent side="right" align="start" className="w-auto gap-0 rounded-[2rem] p-0">
								<SimulatorRemote className="border-0 bg-transparent shadow-none" onKey={(key) => void act({ do: "button", button: key })} />
							</PopoverContent>
						</Popover>
					) : null}
					{/* Every action behind one menu: nothing that stops an app sits under a stray click. */}
					<DropdownMenu>
						<DropdownMenuTrigger
							render={
								<Button variant="ghost" size="icon-xs" aria-label={`${name} actions`} className="shrink-0" onDoubleClick={(e) => e.stopPropagation()}>
									<EllipsisIcon />
								</Button>
							}
						/>
						<DropdownMenuContent align="end" className="min-w-44">
							<DropdownMenuGroup>
								<DropdownMenuItem onClick={() => tileRef.current && onZoomTo(tileRef.current)}>
									<ZoomInIcon />
									Zoom to this device
								</DropdownMenuItem>
								<DropdownMenuItem onClick={() => void act({ do: "button", button: "back" })}>
									<ArrowLeftIcon />
									Back
								</DropdownMenuItem>
								<DropdownMenuItem onClick={() => void act({ do: "button", button: "rotate_right" })}>
									<RotateCwIcon />
									Rotate
								</DropdownMenuItem>
								<DropdownMenuItem disabled={!resized} onClick={resetSize}>
									<ScalingIcon />
									Reset size
									{natural ? (
										<DropdownMenuShortcut>
											{natural.width}×{natural.height}
										</DropdownMenuShortcut>
									) : null}
								</DropdownMenuItem>
								<DropdownMenuItem onClick={onExpand}>
									<Maximize2Icon />
									Show alone
								</DropdownMenuItem>
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							<DropdownMenuGroup>
								{/* apksim reads system bars at launch only: this restarts the instance (its data stays). */}
								<DropdownMenuCheckboxItem checked={device?.systemBars === true} onCheckedChange={(on) => void act({ do: "apksim_bars", on: Boolean(on) }, true)}>
									System bars
								</DropdownMenuCheckboxItem>
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							{/* The app's data: the primary keeps it; a follower is a copy that can take its place. */}
							<DropdownMenuGroup>
								{follower ? (
									<>
										<DropdownMenuItem onClick={() => void send({ do: "apksim_refresh", id }, true)}>
											<RefreshCwIcon />
											Refresh from primary
										</DropdownMenuItem>
										<DropdownMenuItem onClick={() => void send({ do: "apksim_make_primary", id }, true)}>
											<StarIcon />
											Make primary
										</DropdownMenuItem>
									</>
								) : null}
								<DropdownMenuItem onClick={() => void send({ do: "apksim_fork", id }, true)}>
									<CopyIcon />
									Copy device
								</DropdownMenuItem>
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							<DropdownMenuGroup>
								<DropdownMenuItem variant="destructive" onClick={() => void act({ do: "shutdown" }, true)}>
									<PowerIcon />
									{follower ? `Remove ${title}` : `Stop ${title}`}
								</DropdownMenuItem>
							</DropdownMenuGroup>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			</div>
			<div className="relative flex items-center justify-center" style={{ height: `${height}px` }}>
				{!drawn ? <Skeleton className="h-full" style={{ aspectRatio: `${aspect}`, borderRadius: `${radius}px` }} /> : null}
				{/* The screen, its glow, and its resize handle share one box the size of the screen. */}
				<div className={cn("group/screen relative h-full max-w-full", !drawn && "sr-only")} style={{ aspectRatio: size ? `${size.w} / ${size.h}` : `${aspect}` }}>
					<canvas
						ref={canvasRef}
						tabIndex={0}
						aria-label={`${name} screen`}
						data-device={id}
						className={cn(
							"block size-full cursor-pointer touch-none border-solid bg-black shadow-md outline-none select-none focus-visible:ring-2 focus-visible:ring-ring",
							active ? "border-selection-mark" : "border-line-soft",
							engaged && "ring-2 ring-ring/50",
							restarting && "pointer-events-none",
						)}
						style={{
							// Corners follow the device, not the tile size, so they look the same at any zoom; the
							// border stays one screen pixel however far the canvas is zoomed.
							borderRadius: `${radius}px`,
							borderWidth: `${1 / zoom}px`,
						}}
						{...handlers}
						onPointerDown={(e) => {
							onEngage();
							handlers.onPointerDown(e);
						}}
						onWheel={(e) => {
							if (engaged) handlers.onWheel(e);
						}}
					/>
					<div data-slot="simulator-steer" data-on={steering} aria-hidden style={{ borderRadius: `${radius}px`, ["--steer-k" as string]: 1 / zoom }} />
					{restarting ? (
						<>
							{/* The blur is a backdrop clipped to the screen's corners: it never spills past the screen. */}
							<div data-slot="simulator-restarting" aria-hidden className="pointer-events-none absolute inset-0 bg-black/20 backdrop-blur-sm" style={{ borderRadius: `${radius}px` }} />
							{/* The label keeps its size at any zoom. */}
							<div className="pointer-events-none absolute inset-0 flex items-center justify-center">
								{/* A screen narrower than the words on screen gets the spinner alone. */}
								<div
									role="status"
									aria-label="Restarting"
									className={cn("flex items-center gap-1.5 rounded-full bg-background/85 py-1 text-xs whitespace-nowrap text-foreground shadow-sm", height * aspect * zoom < 120 ? "px-1" : "px-2.5")}
									style={{ transform: `scale(${1 / zoom})` }}
								>
									<Spinner className="size-3" aria-hidden />
									{height * aspect * zoom < 120 ? null : "Restarting…"}
								</div>
							</div>
						</>
					) : null}
					{screen ? (
						<SimulatorResize
							screen={screen}
							height={height}
							zoom={zoom}
							radius={radius}
							maxSide={maxSide}
							round={device?.round === true}
							onResize={(to) => act({ do: "apksim_resize", width: to.width, height: to.height })}
							onReset={resetSize}
							onActive={setResizing}
						/>
					) : null}
				</div>
			</div>
		</div>
	);
}

export function SimulatorGrid({
	agent,
	session,
	ids: given,
	devices,
	activeId,
	steering,
	restarting,
	maxSide,
	visible,
	send,
	onExpand,
}: {
	agent: string;
	session: string;
	ids: string[];
	devices: SimulatorDevice[];
	activeId?: string;
	/** Devices an agent drove in the last few seconds (they glow). */
	steering: string[];
	/** Devices restarting in place (their tiles blur the last frame). */
	restarting: string[];
	/** Largest display side a resize may ask for (the server's cap). */
	maxSide?: number;
	visible: boolean;
	send: (op: Op, markBusy?: boolean) => Promise<void>;
	onExpand: (id: string) => void;
}) {
	// A device restarting in place is briefly missing from the device list: what it was stays known, so
	// its tile keeps its place, label and shape.
	const known = useRef(new Map<string, SimulatorDevice>());
	for (const d of devices) known.current.set(d.id, d);
	for (const id of known.current.keys()) if (!given.includes(id)) known.current.delete(id);
	const shown = given.map((id) => known.current.get(id)).filter((d): d is SimulatorDevice => d !== undefined);
	// An app's devices together: its primary first, then its followers in the order they were made.
	const ids = byDeviceSet(given, shown);
	const boxRef = useRef<HTMLDivElement>(null);
	const [box, setBox] = useState({ w: 0, h: 0 });
	const [aspects, setAspects] = useState<Record<string, number>>({});
	const [camera, setCamera] = useState<Camera>(FIT);
	const [animate, setAnimate] = useState(false);
	const [panning, setPanning] = useState(false);
	const [focusId, setFocusId] = useState<string>();
	// The device clicked last: the wheel scrolls its app. Until one is clicked (or after a click off the
	// screens) the wheel pans the grid, as on a design canvas.
	const [engaged, setEngaged] = useState<string>();
	const engagedRef = useRef(engaged);
	engagedRef.current = engaged;
	const cameraRef = useRef(camera);
	cameraRef.current = camera;
	const pane = () => ({ width: boxRef.current?.clientWidth ?? 0, height: boxRef.current?.clientHeight ?? 0 });
	const apply = (next: Camera, smooth = false) => {
		setAnimate(smooth);
		setCamera(clampGrid(next, pane()));
	};

	useEffect(() => {
		const el = boxRef.current;
		if (!el) return;
		const measure = () => {
			setBox((p) => (p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }));
			// A pane that shrank while zoomed would leave the view off the grid: keep it inside.
			setCamera((c) => clampGrid(c, { width: el.clientWidth, height: el.clientHeight }));
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	// Pinch, ⌘/Ctrl-scroll, Safari trackpad gestures, and two-finger touch zoom; scrolling off the
	// screens pans. A plain scroll on a screen is left to the tile (it scrolls that app).
	useEffect(() => {
		const el = boxRef.current;
		if (!el) return;
		return attachPanZoomGestures(el, {
			shouldHandleWheel: (e) => e.ctrlKey || e.metaKey || (e.target as Element | null)?.closest("canvas")?.getAttribute("data-device") !== engagedRef.current || !engagedRef.current,
			onWheel: (w) => {
				const g = resolveWheelGesture(w);
				if (g.kind === "zoom") apply(zoomGridAt(cameraRef.current, g.factor, g.focal, pane()));
				else apply(panCamera(cameraRef.current, g.dx, g.dy));
			},
			onZoom: (factor, at) => apply(zoomGridAt(cameraRef.current, factor, at, pane())),
			onPan: (dx, dy) => apply(panCamera(cameraRef.current, dx, dy)),
		});
	}, []);

	// A new set of instances is a new layout: start from the whole grid again.
	useEffect(() => {
		setCamera(FIT);
		setFocusId(undefined);
	}, [ids.length]);

	const onAspect = (id: string, a: number) => setAspects((p) => (Math.abs((p[id] ?? 0) - a) < 0.001 ? p : { ...p, [id]: a }));
	const gap = tileGap(ids.length);
	const { height, per } = fitGrid(
		ids.map((id) => aspects[id] ?? 9 / 19.5),
		Math.max(0, box.w - 2 * GRID_PAD),
		Math.max(0, box.h - 2 * GRID_PAD),
		gap,
	);
	const rows: string[][] = [];
	for (let i = 0; i < ids.length; i += per) rows.push(ids.slice(i, i + per));

	const zoomTo = (id: string, tile: HTMLElement) => {
		const el = boxRef.current;
		if (!el) return;
		const r = el.getBoundingClientRect();
		const t = tile.getBoundingClientRect();
		const c = cameraRef.current;
		// The tile in layout coordinates (undo the current transform).
		const rect = { x: (t.left - r.left - c.x) / c.zoom, y: (t.top - r.top - c.y) / c.zoom, width: t.width / c.zoom, height: t.height / c.zoom };
		const target = focusGrid(rect, pane());
		const back = sameCamera(target, c);
		setFocusId(back ? undefined : id);
		apply(back ? FIT : target, true);
	};
	const stepZoom = (direction: "in" | "out") => {
		const p = pane();
		const next = stepZoomInBounds(cameraRef.current.zoom, GRID_ZOOM_STEPS, GRID_ZOOM, direction);
		apply(zoomGridAt(cameraRef.current, next / cameraRef.current.zoom, { x: p.width / 2, y: p.height / 2 }, p), true);
	};
	const showAll = () => {
		setFocusId(undefined);
		apply(FIT, true);
	};

	// Dragging the space between devices pans (screens and buttons keep their own pointer handling).
	const pan = useRef<{ id: number; x: number; y: number; from: Camera } | undefined>(undefined);
	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
		if (!(e.target as Element).closest("canvas, button, [role=menu]")) setEngaged(undefined);
		if (e.button !== 0 || cameraRef.current.zoom <= 1 || (e.target as Element).closest("canvas, button")) return;
		e.currentTarget.setPointerCapture(e.pointerId);
		pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: cameraRef.current };
		setPanning(true);
	};
	const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
		const p = pan.current;
		if (!p || p.id !== e.pointerId) return;
		apply(panCamera(p.from, e.clientX - p.x, e.clientY - p.y));
	};
	const endPan = (e: React.PointerEvent<HTMLDivElement>) => {
		if (pan.current?.id !== e.pointerId) return;
		pan.current = undefined;
		setPanning(false);
	};
	// -, + and 0 as in the image viewer; keys typed on a screen never get here (the tile keeps them).
	const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.key === "-" || e.key === "_") stepZoom("out");
		else if (e.key === "+" || e.key === "=") stepZoom("in");
		else if (e.key === "0") showAll();
		else return;
		e.preventDefault();
	};

	const fitted = camera.zoom === 1 && camera.x === 0 && camera.y === 0;
	return (
		<div
			ref={boxRef}
			data-slot="simulator-grid"
			role="group"
			aria-label="apksim instances"
			tabIndex={-1}
			className={cn("absolute inset-0 overflow-hidden outline-none", camera.zoom > 1 && (panning ? "cursor-grabbing" : "cursor-grab"))}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={endPan}
			onPointerCancel={endPan}
			onKeyDown={onKeyDown}
		>
			<div
				data-slot="simulator-grid-canvas"
				className={cn("absolute inset-0 flex origin-top-left flex-col items-center justify-center-safe", GAP_CLASS[gap], animate && "transition-transform duration-200 ease-out motion-reduce:transition-none")}
				style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}
			>
				{height > 0
					? rows.map((row) => (
							<div key={row.join(" ")} className={cn("flex flex-none items-start justify-center", GAP_CLASS[gap])}>
								{row.map((id) => (
									<Tile
										key={id}
										agent={agent}
										session={session}
										id={id}
										device={known.current.get(id)}
										active={id === activeId}
										visible={visible}
										send={send}
										onExpand={() => onExpand(id)}
										height={height}
										onAspect={onAspect}
										tiles={ids.length}
										zoom={camera.zoom}
										focused={id === focusId}
										steering={steering.includes(id)}
										restarting={restarting.includes(id)}
										engaged={id === engaged}
										onEngage={() => setEngaged(id)}
										maxSide={maxSide}
										root={boxRef}
										onZoomTo={(el) => zoomTo(id, el)}
									/>
								))}
							</div>
						))
					: null}
			</div>
			{/* Its own backdrop: a white app screen can sit right behind it. */}
			<ButtonGroup className="absolute right-4 bottom-4 rounded-md border border-border/75 bg-popover/90 p-0.5 text-popover-foreground shadow-xs backdrop-blur-xs">
				<HoverTooltip>
					<TooltipTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Zoom out" disabled={camera.zoom <= GRID_ZOOM.min} onClick={() => stepZoom("out")} />}>
						<ZoomOutIcon />
					</TooltipTrigger>
					<TooltipContent side="top">
						Zoom out<Kbd>-</Kbd>
					</TooltipContent>
				</HoverTooltip>
				<HoverTooltip>
					<TooltipTrigger
						render={<Button variant="ghost" size="xs" aria-label={`Zoom ${Math.round(camera.zoom * 100)}%, show all`} disabled={fitted} className="min-w-11 px-1.5" onClick={showAll} />}
					>
						<span className="font-mono tabular-nums">{Math.round(camera.zoom * 100)}%</span>
					</TooltipTrigger>
					<TooltipContent side="top">
						Show all<Kbd>0</Kbd>
					</TooltipContent>
				</HoverTooltip>
				<HoverTooltip>
					<TooltipTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Zoom in" disabled={camera.zoom >= GRID_ZOOM.max} onClick={() => stepZoom("in")} />}>
						<ZoomInIcon />
					</TooltipTrigger>
					<TooltipContent side="top">
						Zoom in<Kbd>+</Kbd>
					</TooltipContent>
				</HoverTooltip>
			</ButtonGroup>
		</div>
	);
}

/** Device ids grouped by their app's device set, the primary first; ids outside a set keep their place after. */
function byDeviceSet(ids: string[], devices: SimulatorDevice[]): string[] {
	const of = new Map(devices.map((d) => [d.id, d]));
	const sets: string[] = [];
	for (const id of ids) {
		const set = of.get(id)?.set;
		if (set && !sets.includes(set)) sets.push(set);
	}
	const rank = (id: string) => {
		const d = of.get(id);
		const s = d?.set ? sets.indexOf(d.set) : sets.length;
		return [s, d?.role === "primary" ? 0 : 1] as const;
	};
	return ids
		.map((id, i) => ({ id, i, r: rank(id) }))
		.sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.i - b.i)
		.map((x) => x.id);
}
