// Live iOS Simulator & Android Emulator/device view inside the Code pane (CodePanel.tsx).
// Completely non-intrusive: probes nothing until this tab is opened or an agent starts a device,
// pauses frame capture when hidden, and forwards live pointer down/move/up, wheel scroll, keys,
// and hardware buttons through the daemon's authenticated control API.
import {
	ArrowLeftIcon,
	ChevronDownIcon,
	FrameIcon,
	HomeIcon,
	LayoutGridIcon,
	LockIcon,
	PlusIcon,
	PowerIcon,
	RefreshCwIcon,
	RotateCwIcon,
	SmartphoneIcon,
	SquareIcon,
	ExternalLinkIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Pulse } from "@/components/pulse";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { api, media, type SimulatorChrome, type SimulatorDevice, type SimulatorState } from "./api.ts";
import { bridge } from "./bridge.ts";
import { store, type Tab, useModel } from "./model.ts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { cornerRadius, deviceFrame } from "@/lib/device-frame";
import { frameEdge } from "@/lib/simulator-grid";
import { useSimulatorInput } from "./hooks/use-simulator-input.ts";
import { SimulatorGrid } from "./SimulatorGrid.tsx";
import { SimulatorRemote } from "./SimulatorRemote.tsx";
import { SimulatorResize } from "./SimulatorResize.tsx";
import { errText } from "./text.ts";

function deviceSublabel(d: SimulatorDevice): string {
	return [d.runtime, d.kind === "device" ? (d.wifi ? "Wi-Fi" : "USB") : undefined, d.state === "booted" ? "Booted" : undefined].filter(Boolean).join(" · ");
}

function fitRect(availW: number, availH: number, aspect: number): { w: number; h: number } {
	if (availW <= 0 || availH <= 0 || aspect <= 0) return { w: 0, h: 0 };
	const w = Math.min(availW, availH * aspect);
	return { w, h: w / aspect };
}

/** Where Google says how to install the Android CLI, which carries apksim (as in mcp/simulator-apksim.ts). */
const ANDROID_CLI_URL = "https://developer.android.com/tools/agents/android-cli";

/** Variations the "+" menu can add devices with: fixed overlay values (agents can ask for permutations). */
const VARIATIONS = [
	{ id: "dark", label: "Dark theme", overlay: { night: true } },
	{ id: "large", label: "Large text (1.3×)", overlay: { fontScale: 1.3 } },
	{ id: "landscape", label: "Landscape", overlay: { orientation: "landscape" } },
	{ id: "rtl", label: "Right-to-left (Arabic)", overlay: { locale: "ar-EG" } },
] as const;
type VariationId = (typeof VARIATIONS)[number]["id"];

export function SimulatorView({ tab, active = true }: { tab: Tab; active?: boolean }) {
	useModel(tab);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const [state, setState] = useState<SimulatorState>();
	const [error, setError] = useState<string>();
	const [acting, setActing] = useState(false);
	const [enabling, setEnabling] = useState(false);
	const [drawn, setDrawn] = useState(false);
	const [probed, setProbed] = useState(false);
	const [showFrame, setShowFrame] = useState(true);
	const [chromeFailedId, setChromeFailedId] = useState<string>();
	const [frameSize, setFrameSize] = useState<{ w: number; h: number }>();
	const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
	const [gridMode, setGridMode] = useState(true);
	const [stoppingAll, setStoppingAll] = useState(false);
	// Variations the "+" menu adds devices with (an overlay of fixed values); kept while the tab is open.
	const [variations, setVariations] = useState<VariationId[]>([]);

	const { agent } = tab;
	const session = tab.viewSession;
	const { dragging: draggingRef, lastAct, handlers: screenInput } = useSimulatorInput({
		enabled: state?.open === true,
		pointer: (phase, at) => api.simulatorInput(agent, session, { do: `pointer_${phase}`, ...at }),
		act: (op) => sendOp(op),
		// apksim takes wheel events: live scrolling instead of a swipe per burst.
		scroll: state?.device?.id.startsWith("apksim:") ? (at, dy, dx) => api.simulatorInput(agent, session, { do: "scroll", ...at, dy, dx }) : undefined,
	});
	const drawnRef = useRef(false);
	drawnRef.current = drawn;
	// The canvas the last frame was drawn on. A canvas keeps its pixels after it is unmounted, so a new
	// one (another frame mode) copies from it; the loop's Image is already fetching the next frame.
	const lastPictureRef = useRef<HTMLCanvasElement | null>(null);
	const lastErrorRef = useRef<string | undefined>(undefined);
	const lookNow = useRef<() => void>(undefined);

	const applyState = (next: SimulatorState | undefined) => {
		if (!next) return;
		setState(next);
		setError(undefined);
		if (next.open && !tab.simulatorActive) {
			tab.simulatorActive = true;
			tab.touch();
		}
		if (next.error && next.error !== lastErrorRef.current) {
			lastErrorRef.current = next.error;
			store.flash(next.error, "warn", 6000);
		} else if (!next.error) {
			lastErrorRef.current = undefined;
		}
	};

	const sendOp = async (op: Record<string, unknown>, markBusy = false) => {
		lastAct.current = performance.now();
		if (markBusy) setActing(true);
		try {
			applyState(await api.simulatorInput(agent, session, op));
		} catch (e) {
			setError(errText(e));
		} finally {
			if (markBusy) setActing(false);
		}
	};

	/** Adds a group or one device to the active app, as copies of its primary, with the ticked variations. */
	const addDevices = (what: { group?: string; profile?: string }) => {
		const overlay = Object.assign({}, ...VARIATIONS.filter((v) => variations.includes(v.id)).map((v) => v.overlay));
		void sendOp({ do: "apksim_add", ...what, ...(Object.keys(overlay).length ? { overlay } : {}), ...(state?.device?.id.startsWith("apksim:") ? { id: state.device.id } : {}) }, true);
	};

	const refreshDevices = async () => {
		setActing(true);
		setProbed(true);
		try {
			applyState(await api.simulatorDevices(agent, session));
		} catch (e) {
			setError(errText(e));
		} finally {
			setActing(false);
		}
	};

	const enableServer = async () => {
		setEnabling(true);
		try {
			await api.addMcp("simulator", {
				pine: "simulator",
				description: "Boot, view, and drive iOS simulators, Android emulators, USB/Wi-Fi devices, and Android apps in apksim (Macs with Apple silicon).",
			});
			await refreshDevices();
		} catch (e) {
			setError(errText(e));
		} finally {
			setEnabling(false);
		}
	};

	// Poll lightweight state while the tab is visible; trigger one lazy device discovery when idle and empty.
	useEffect(() => {
		if (!active) return;
		let over = false;
		let inflight = false;
		let again = false;
		let didAutoProbe = false;
		let timer: number | undefined;
		setState(undefined);
		setError(undefined);
		setDrawn(false);
		setProbed(false);

		const schedule = (ms: number) => {
			window.clearTimeout(timer);
			if (!over) timer = window.setTimeout(look, ms);
		};

		const look = () => {
			if (over) return;
			if (inflight) return void (again = true);
			window.clearTimeout(timer);
			timer = undefined;
			inflight = true;
			again = false;
			void api
				.simulator(agent, session)
				.then(async (s) => {
					if (over) return;
					if (!s.open && !s.devices.length && !s.missing && s.available !== false && !didAutoProbe) {
						didAutoProbe = true;
						setProbed(true);
						try {
							const probedState = await api.simulatorDevices(agent, session);
							if (!over) applyState(probedState);
							return;
						} catch {
							// Fall through to base state.
						}
					}
					applyState(s);
				})
				.catch((e) => {
					if (!over) setError(errText(e));
				})
				.finally(() => {
					inflight = false;
					if (over) return;
					if (again) look();
					else schedule(document.hidden ? 3000 : 1200);
				});
		};

		lookNow.current = look;
		look();
		return () => {
			over = true;
			lookNow.current = undefined;
			window.clearTimeout(timer);
		};
	}, [agent, session, active]);

	// Wake immediately after agent simulator tool calls.
	useEffect(() => {
		if (tab.codeTick) {
			lastAct.current = performance.now();
			lookNow.current?.();
		}
	}, [tab.codeTick]);

	// Track available stage size so both native Apple chrome and fallback hardware bezels fit pixel-accurately.
	const open = state?.open === true;
	// Several apksim instances running: preview them side by side (the single view's loop pauses meanwhile).
	const grid = state?.grid ?? [];
	const showGrid = open && gridMode && grid.length > 1;
	const apksimActive = state?.device?.id.startsWith("apksim:") === true;
	// Devices an agent drove in the last few seconds glow, as the browser and app control do.
	const steering = state?.steering ?? [];
	const steeringActive = Boolean(state?.device && steering.includes(state.device.id));

	useEffect(() => {
		const el = stageRef.current;
		if (!el || !open) return;
		const measure = () => {
			const w = el.clientWidth;
			const h = el.clientHeight;
			setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, [open, showGrid]);

	// Adaptive live frame loop: ~30 fps while dragging or right after interaction, ~3 fps at rest, paused when hidden or inactive.
	useEffect(() => {
		if (!open || !active || showGrid) {
			if (!open) {
				setDrawn(false);
				setFrameSize(undefined);
			}
			return;
		}
		setFrameSize(undefined);
		lastPictureRef.current = null;
		let n = 0;
		let timer: number | undefined;
		let stopped = false;
		const picture = new Image();
		const next = (after: number) => {
			if (!stopped) timer = window.setTimeout(load, after);
		};
		const load = () => {
			if (stopped) return;
			if (document.hidden) return next(1000);
			const stage = stageRef.current;
			const longest = stage ? Math.max(stage.clientWidth, stage.clientHeight) : 0;
			picture.src = media.simulator(
				agent,
				session,
				++n,
				apksimActive ? { wait: true, edge: longest ? frameEdge(longest, window.devicePixelRatio || 1) : undefined } : undefined,
			);
		};
		picture.onload = () => {
			if (stopped) return;
			const c = canvasRef.current;
			if (c && picture.naturalWidth > 0 && picture.naturalHeight > 0) {
				if (c.width !== picture.naturalWidth || c.height !== picture.naturalHeight) {
					c.width = picture.naturalWidth;
					c.height = picture.naturalHeight;
				}
				c.getContext("2d")?.drawImage(picture, 0, 0);
				lastPictureRef.current = c;
				setDrawn(true);
				const nw = picture.naturalWidth;
				const nh = picture.naturalHeight;
				setFrameSize((prev) => (prev && prev.w === nw && prev.h === nh ? prev : { w: nw, h: nh }));
			}
			const activeRecently = draggingRef.current || performance.now() - lastAct.current < 2500;
			// apksim frames come by long poll (the server holds the answer until the screen changes).
			next(apksimActive ? 0 : activeRecently ? 33 : 350);
		};
		picture.onerror = () => next(drawnRef.current ? 600 : 250);
		load();
		return () => {
			stopped = true;
			window.clearTimeout(timer);
			picture.onload = picture.onerror = null;
			picture.removeAttribute("src");
		};
	}, [open, active, agent, session, state?.device?.id, showGrid, apksimActive]);

	const devices = state?.devices ?? [];
	const iosDevices = devices.filter((d) => d.platform === "ios");
	const androidDevices = devices.filter((d) => d.platform === "android");
	const activeDevice = state?.device;
	const unavailable = state?.available === false;
	const notConfigured = unavailable && state?.unavailableReason === "not-configured";
	const busyLabel = state?.busy ?? (acting ? "Working…" : undefined);

	// Decide between Option 2 (native Apple .devicechrome) and Option 1 (CSS/SVG metallic bezel fallback).
	const chrome: SimulatorChrome | undefined = state?.chrome;
	const effectiveFrame = frameSize ?? (state?.width && state?.height ? { w: state.width, h: state.height } : undefined);
	const frameLandscape = effectiveFrame ? effectiveFrame.w > effectiveFrame.h : false;
	const chromeLandscape = chrome ? chrome.screen.width * chrome.width > chrome.screen.height * chrome.height : false;
	const useNativeChrome =
		showFrame &&
		Boolean(chrome) &&
		chrome!.id !== chromeFailedId &&
		(!effectiveFrame || frameLandscape === chromeLandscape);

	// The active device's list entry carries an apksim display's size now and its profile's own size.
	const activeEntry = state?.devices.find((d) => d.id === activeDevice?.id) ?? activeDevice;
	// Form-factor metrics for the CSS/SVG hardware bezel fallback (Android phones/tablets, non-macOS, or unchromed iOS).
	// An apksim device is judged by its profile's shape, not its current one: a phone resized wide stays a phone.
	const shape = apksimActive && activeEntry?.natural ? { w: activeEntry.natural.width, h: activeEntry.natural.height } : effectiveFrame;
	const isTablet = /ipad|tablet/i.test(activeDevice?.name ?? "") || (shape ? Math.min(shape.w, shape.h) / Math.max(shape.w, shape.h) > 0.62 : false);
	const screenAspect = effectiveFrame ? effectiveFrame.w / effectiveFrame.h : isTablet ? 3 / 4 : 9 / 19.5;
	// What the drawn frame has (shape, bezel, keys, cutout), from the device: lib/device-frame.ts.
	// The hardware comes from the device's profile (type, round screen), not its name: a square watch or a 720p TV.
	const profile = apksimActive ? (activeEntry?.round ? "wear" : activeEntry?.deviceType === "tv" ? "tv" : activeDevice?.runtime?.split(" · ")[1]) : undefined;
	const frame = deviceFrame({ platform: activeDevice?.platform, apksim: apksimActive, profile, tablet: isTablet, landscape: frameLandscape });
	// A TV app is driven by D-pad focus: the tab shows a remote beside it (an apksim TV profile or an Android TV emulator).
	const isTv = activeDevice?.platform === "android" && (profile === "tv" || /\b(android )?tv\b|television/i.test(`${activeDevice.name} ${activeDevice.model ?? ""}`));
	const showRemote = open && !showGrid && isTv;

	// Compute pixel-exact frame dimensions inside the stage so canvas, bezel, and hardware buttons never clip or distort.
	const nativeFit = useNativeChrome && chrome ? fitRect(stageSize.w, stageSize.h, chrome.width / chrome.height) : { w: 0, h: 0 };
	const fallbackSidePad = 8; // Room for protruding physical side buttons.
	const fallbackAvailW = Math.max(0, stageSize.w - fallbackSidePad * 2);
	const fallbackAvailH = Math.max(0, stageSize.h);
	const fallbackBezel = Math.max(frame.bezel.min, Math.min(frame.bezel.max, Math.round(Math.min(fallbackAvailW, fallbackAvailH) * frame.bezel.frac)));
	const fallbackScreen =
		!useNativeChrome && showFrame
			? fitRect(Math.max(0, fallbackAvailW - fallbackBezel * 2), Math.max(0, fallbackAvailH - fallbackBezel * 2), screenAspect)
			: { w: 0, h: 0 };
	const fallbackFit =
		fallbackScreen.w > 0 && fallbackScreen.h > 0
			? { w: fallbackScreen.w + fallbackBezel * 2, h: fallbackScreen.h + fallbackBezel * 2 }
			: { w: 0, h: 0 };
	const fallbackShort = Math.min(fallbackScreen.w, fallbackScreen.h);
	const fallbackRail = Math.max(2, Math.round(fallbackBezel * 0.24));
	const fallbackInnerRadius = cornerRadius(frame, { w: fallbackScreen.w, h: fallbackScreen.h }, apksimActive ? activeEntry : undefined);
	const fallbackOuterRadius = fallbackInnerRadius + fallbackBezel;
	const fallbackScreenW = fallbackScreen.w;
	const fallbackScreenH = fallbackScreen.h;

	// Each frame mode (native / fallback / raw) mounts its own canvas, which starts empty and 300x150:
	// repaint the last frame into it before the browser paints, so switching never shows black or a
	// wrong size (a useEffect would run one painted frame too late).
	const frameMode = !showFrame ? "raw" : useNativeChrome && nativeFit.w > 0 ? "native" : fallbackFit.w > 0 ? "fallback" : "raw";
	// Without a frame the screen is fitted from the device's aspect, not from the canvas's own pixel size.
	const rawFit = frameMode === "raw" ? fitRect(stageSize.w, stageSize.h, screenAspect) : { w: 0, h: 0 };
	const rawRadius = cornerRadius(frame, rawFit, apksimActive ? activeEntry : undefined);
	useLayoutEffect(() => {
		const last = lastPictureRef.current;
		const c = canvasRef.current;
		if (!last || !c || last === c || last.width <= 0 || last.height <= 0) return;
		c.width = last.width;
		c.height = last.height;
		c.getContext("2d")?.drawImage(last, 0, 0);
		lastPictureRef.current = c;
	}, [frameMode]);

	const canvasEl = (
		<canvas
			ref={canvasRef}
			tabIndex={0}
			aria-label={activeDevice ? `${activeDevice.name} screen` : "Simulator screen"}
			className={cn(
				"cursor-pointer touch-none bg-black select-none outline-none",
				showFrame
					? useNativeChrome
						? "absolute block"
						: "block h-full w-full"
					: "max-h-full max-w-full rounded-xl border border-line-soft object-contain",
				!drawn && "sr-only",
			)}
			style={
				showFrame && useNativeChrome && chrome
					? {
							left: `${chrome.screen.x * 100}%`,
							top: `${chrome.screen.y * 100}%`,
							width: `${chrome.screen.width * 100}%`,
							height: `${chrome.screen.height * 100}%`,
							borderRadius:
								chrome.screen.radiusX > 0 ? `${chrome.screen.radiusX * 100}% / ${chrome.screen.radiusY * 100}%` : undefined,
						}
					: showFrame && !useNativeChrome
						? { borderRadius: `${fallbackInnerRadius}px` }
						: rawFit.w > 0
							? { width: `${rawFit.w}px`, height: `${rawFit.h}px`, borderRadius: `${rawRadius}px` }
							: undefined
			}
			{...screenInput}
		/>
	);

	// apksim resizes its display live: the same handles as the grid's tiles (SimulatorResize.tsx).
	const activeScreen = apksimActive ? (state?.devices.find((d) => d.id === activeDevice?.id)?.screen ?? activeDevice?.screen) : undefined;
	const resizeHandles = (height: number, radius: number) =>
		activeScreen && activeDevice && height > 0 ? (
			<SimulatorResize
				screen={activeScreen}
				height={height}
				radius={radius}
				maxSide={state?.apksimMaxSide}
				round={profile === "wear"}
				onResize={(to) => sendOp({ do: "apksim_resize", width: to.width, height: to.height })}
				onReset={() => void sendOp({ do: "apksim_resize", reset: true })}
			/>
		) : null;

	return (
		<div data-slot="simulator-panel" className="flex min-h-0 flex-1 flex-col bg-background">
			<div className="flex h-10 flex-none items-center gap-1.5 border-b border-line-soft px-2">
				<DropdownMenu>
					<DropdownMenuTrigger
						render={
							<Button variant="ghost" size="sm" className="max-w-56 justify-start gap-1.5 font-normal" disabled={unavailable}>
								<SmartphoneIcon className="size-3.5 shrink-0 text-muted-foreground" />
								<span className="truncate">{activeDevice ? (activeEntry?.label ?? activeDevice.name) : "Choose device"}</span>
								{activeDevice ? (
									<Badge variant="secondary" className="ms-0.5 uppercase">
										{activeDevice.platform}
									</Badge>
								) : null}
								<ChevronDownIcon className="ms-auto size-3.5 shrink-0 text-muted-foreground" />
							</Button>
						}
					/>
					<DropdownMenuContent align="start" className="max-h-80 min-w-60 overflow-y-auto">
						{iosDevices.length > 0 ? (
							<DropdownMenuGroup>
								<DropdownMenuLabel>iOS Simulators</DropdownMenuLabel>
								{iosDevices.map((d) => (
									<DropdownMenuItem
										key={d.id}
										onClick={() => void sendOp({ do: "boot", id: d.id, platform: "ios" }, true)}
									>
										<div className="flex min-w-0 flex-1 flex-col">
											<span className={cn("truncate", activeDevice?.id === d.id && "font-medium")}>{d.name}</span>
											{deviceSublabel(d) ? <span className="truncate text-xs text-muted-foreground">{deviceSublabel(d)}</span> : null}
										</div>
										{d.state === "booted" ? <Badge variant="secondary">On</Badge> : null}
									</DropdownMenuItem>
								))}
							</DropdownMenuGroup>
						) : null}
						{iosDevices.length > 0 && androidDevices.length > 0 ? <DropdownMenuSeparator /> : null}
						{androidDevices.length > 0 ? (
							<DropdownMenuGroup>
								<DropdownMenuLabel>Android</DropdownMenuLabel>
								{androidDevices.map((d) => (
									<DropdownMenuItem
										key={d.id}
										onClick={() => void sendOp({ do: "boot", id: d.id, platform: "android" }, true)}
									>
										<div className="flex min-w-0 flex-1 flex-col">
											<span className={cn("truncate", activeDevice?.id === d.id && "font-medium")}>{d.name}</span>
											{deviceSublabel(d) ? <span className="truncate text-xs text-muted-foreground">{deviceSublabel(d)}</span> : null}
										</div>
										{d.state === "booted" ? <Badge variant="secondary">On</Badge> : null}
									</DropdownMenuItem>
								))}
							</DropdownMenuGroup>
						) : null}
						{devices.length === 0 ? (
							<DropdownMenuGroup>
								<DropdownMenuItem disabled>No simulators or devices found</DropdownMenuItem>
							</DropdownMenuGroup>
						) : null}
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							<DropdownMenuItem onClick={() => void refreshDevices()}>
								<RefreshCwIcon />
								Refresh devices
							</DropdownMenuItem>
						</DropdownMenuGroup>
					</DropdownMenuContent>
				</DropdownMenu>

				<HoverTooltip>
					<TooltipTrigger
						render={
							<Button variant="ghost" size="icon-sm" aria-label="Refresh devices" disabled={acting || unavailable} onClick={() => void refreshDevices()}>
								<RefreshCwIcon />
							</Button>
						}
					/>
					<TooltipContent>Refresh devices</TooltipContent>
				</HoverTooltip>

				{grid.length > 0 ? (
					<DropdownMenu>
						<HoverTooltip>
							<TooltipTrigger
								render={
									<DropdownMenuTrigger
										render={
											<Button variant="ghost" size="icon-sm" aria-label="Add devices for this app" disabled={acting}>
												<PlusIcon />
											</Button>
										}
									/>
								}
							/>
							<TooltipContent>Add devices for this app</TooltipContent>
						</HoverTooltip>
						<DropdownMenuContent align="start" className="min-w-48">
							{/* Devices are added as copies of the app's primary (same data), with the variations ticked below. */}
							<DropdownMenuGroup>
								<DropdownMenuLabel>Add a group</DropdownMenuLabel>
								{(state?.apksimGroups ?? []).map((g) => (
									<DropdownMenuItem key={g.name} onClick={() => addDevices({ group: g.name })}>
										<span className="capitalize">{g.name}</span>
										<DropdownMenuShortcut className="tracking-normal">{g.devices.join(", ")}</DropdownMenuShortcut>
									</DropdownMenuItem>
								))}
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							<DropdownMenuGroup>
								<DropdownMenuLabel>Add one device</DropdownMenuLabel>
								{(state?.apksimProfiles ?? []).map((p) => (
									<DropdownMenuItem key={p} onClick={() => addDevices({ profile: p })}>
										{p}
									</DropdownMenuItem>
								))}
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							<DropdownMenuGroup>
								<DropdownMenuLabel>Added with</DropdownMenuLabel>
								{VARIATIONS.map((v) => (
									<DropdownMenuCheckboxItem
										key={v.id}
										closeOnClick={false}
										checked={variations.includes(v.id)}
										onCheckedChange={(on) => setVariations((list) => (on ? [...list, v.id] : list.filter((x) => x !== v.id)))}
									>
										{v.label}
									</DropdownMenuCheckboxItem>
								))}
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							{/* apksim reads system bars at launch only: each toggle restarts instances (their data stays). */}
							<DropdownMenuGroup>
								<DropdownMenuLabel>System bars</DropdownMenuLabel>
								<DropdownMenuCheckboxItem
									checked={state?.apksimSystemBars === true}
									onCheckedChange={(on) => void sendOp({ do: "apksim_bars", on: Boolean(on) }, true)}
								>
									On all instances
								</DropdownMenuCheckboxItem>
								{activeDevice?.id.startsWith("apksim:") ? (
									<DropdownMenuCheckboxItem
										checked={activeDevice.systemBars === true}
										onCheckedChange={(on) => void sendOp({ do: "apksim_bars", on: Boolean(on), id: activeDevice.id }, true)}
									>
										On {activeDevice.name}
									</DropdownMenuCheckboxItem>
								) : null}
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							<DropdownMenuGroup>
								<DropdownMenuItem variant="destructive" onClick={() => setStoppingAll(true)}>
									<PowerIcon />
									Stop all
								</DropdownMenuItem>
							</DropdownMenuGroup>
						</DropdownMenuContent>
					</DropdownMenu>
				) : null}

				{open && grid.length > 1 ? (
					<HoverTooltip>
						<TooltipTrigger
							render={
								<Button
									variant="ghost"
									size="sm"
									aria-pressed={showGrid}
									aria-label={showGrid ? "Show the active device alone" : `Show all ${grid.length} apksim instances`}
									className={cn("gap-1.5 font-normal", showGrid && "bg-accent/70 text-accent-foreground")}
									onClick={() => setGridMode((v) => !v)}
								>
									<LayoutGridIcon data-icon="inline-start" />
									{grid.length}
								</Button>
							}
						/>
						<TooltipContent>{showGrid ? "Show the active device alone" : `Show all ${grid.length} apksim instances`}</TooltipContent>
					</HoverTooltip>
				) : null}

				{open && !showGrid ? (
					<ButtonGroup className="ms-auto">
						<HoverTooltip>
							<TooltipTrigger
								render={
									<Button variant="ghost" size="icon-sm" aria-label="Back" onClick={() => void sendOp({ do: "button", button: "back" })}>
										<ArrowLeftIcon />
									</Button>
								}
							/>
							<TooltipContent>{activeDevice?.platform === "ios" ? "Swipe back" : "Back"}</TooltipContent>
						</HoverTooltip>
						{/* apksim runs one app: no launcher to go home to, no lock screen. */}
						{apksimActive ? null : (
							<HoverTooltip>
								<TooltipTrigger
									render={
										<Button variant="ghost" size="icon-sm" aria-label="Home" onClick={() => void sendOp({ do: "button", button: "home" })}>
											<HomeIcon />
										</Button>
									}
								/>
								<TooltipContent>Home</TooltipContent>
							</HoverTooltip>
						)}
						{activeDevice?.platform === "android" && !activeDevice.id.startsWith("apksim:") ? (
							<HoverTooltip>
								<TooltipTrigger
									render={
										<Button variant="ghost" size="icon-sm" aria-label="Recents" onClick={() => void sendOp({ do: "button", button: "recents" })}>
											<SquareIcon />
										</Button>
									}
								/>
								<TooltipContent>Recents</TooltipContent>
							</HoverTooltip>
						) : null}
						<HoverTooltip>
							<TooltipTrigger
								render={
									<Button variant="ghost" size="icon-sm" aria-label="Rotate" onClick={() => void sendOp({ do: "button", button: "rotate_right" })}>
										<RotateCwIcon />
									</Button>
								}
							/>
							<TooltipContent>Rotate</TooltipContent>
						</HoverTooltip>
						{apksimActive ? null : (
							<HoverTooltip>
								<TooltipTrigger
									render={
										<Button variant="ghost" size="icon-sm" aria-label="Lock" onClick={() => void sendOp({ do: "button", button: "lock" })}>
											<LockIcon />
										</Button>
									}
								/>
								<TooltipContent>Lock screen</TooltipContent>
							</HoverTooltip>
						)}
						<HoverTooltip>
							<TooltipTrigger
								render={
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={showFrame ? "Hide device frame" : "Show device frame"}
										aria-pressed={showFrame}
										className={cn(showFrame && "bg-accent/70 text-accent-foreground")}
										onClick={() => setShowFrame((v) => !v)}
									>
										<FrameIcon />
									</Button>
								}
							/>
							<TooltipContent>{showFrame ? "Hide device frame" : "Show device frame"}</TooltipContent>
						</HoverTooltip>
						{activeDevice?.kind !== "device" ? (
							<HoverTooltip>
								<TooltipTrigger
									render={
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label="Shut down simulator"
											onClick={() => void sendOp({ do: "shutdown" }, true)}
										>
											<PowerIcon />
										</Button>
									}
								/>
								<TooltipContent>Shut down</TooltipContent>
							</HoverTooltip>
						) : null}
					</ButtonGroup>
				) : null}
			</div>

			{busyLabel ? (
				<div className="flex flex-none items-center gap-2 border-b border-line-soft bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
					<Pulse />
					<span className="truncate">{busyLabel}</span>
				</div>
			) : null}

			<div className={cn("relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4", showRemote && "pr-36")}>
				{showRemote ? (
					<SimulatorRemote className="absolute top-1/2 right-4 z-10 -translate-y-1/2" onKey={(key) => void sendOp({ do: "button", button: key })} />
				) : null}
				{unavailable ? (
					<Empty>
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<SmartphoneIcon />
							</EmptyMedia>
							<EmptyTitle>{notConfigured ? "Simulator server isn't enabled" : "Simulator requires auto or bypass mode"}</EmptyTitle>
							<EmptyDescription>
								{error
									? error
									: notConfigured
										? "The bundled simulator MCP server isn't configured in pine.json yet. Enable it below to boot and drive iOS simulators, Android emulators, or Android apps in apksim (Macs with Apple silicon)."
										: "Local simulators and emulators run outside the agent sandbox. Switch this conversation to auto or bypass mode to use them."}
							</EmptyDescription>
						</EmptyHeader>
						{notConfigured ? (
							<EmptyContent>
								<Button variant="outline" size="sm" disabled={enabling} onClick={() => void enableServer()}>
									{enabling ? "Enabling…" : "Enable simulator"}
								</Button>
							</EmptyContent>
						) : null}
					</Empty>
				) : showGrid ? (
					<SimulatorGrid
						agent={agent}
						session={session}
						ids={grid}
						devices={devices}
						activeId={activeDevice?.id}
						steering={steering}
						restarting={state?.restarting ?? []}
						maxSide={state?.apksimMaxSide}
						visible={active}
						send={sendOp}
						onExpand={(id) => {
							setGridMode(false);
							if (id !== activeDevice?.id) void sendOp({ do: "select", id, platform: "android" }, true);
						}}
					/>
				) : open ? (
					<div ref={stageRef} className="relative flex h-full w-full items-center justify-center">
						{!drawn ? (
							<Skeleton className={cn("h-[min(100%,34rem)] rounded-[2.25rem]", isTablet ? "aspect-[3/4]" : "aspect-[9/19.5]")} />
						) : null}
						{showFrame && useNativeChrome && chrome && nativeFit.w > 0 ? (
							<div
								data-slot="simulator-chrome"
								className={cn("relative select-none", !drawn && "sr-only")}
								style={{
									width: `${nativeFit.w}px`,
									height: `${nativeFit.h}px`,
									filter: "drop-shadow(0 14px 28px rgba(0, 0, 0, 0.36))",
								}}
							>
								<img
									src={media.simulatorChrome(agent, session, chrome.id)}
									alt=""
									draggable={false}
									onError={() => setChromeFailedId(chrome.id)}
									className="pointer-events-none absolute inset-0 h-full w-full select-none"
								/>
								{canvasEl}
								{/* The steering glow sits exactly over the screen, as the canvas does. */}
								<div
									data-slot="simulator-steer"
									data-on={steeringActive}
									aria-hidden
									style={{
										left: `${chrome.screen.x * 100}%`,
										top: `${chrome.screen.y * 100}%`,
										width: `${chrome.screen.width * 100}%`,
										height: `${chrome.screen.height * 100}%`,
										right: "auto",
										bottom: "auto",
										borderRadius: chrome.screen.radiusX > 0 ? `${chrome.screen.radiusX * 100}% / ${chrome.screen.radiusY * 100}%` : undefined,
									}}
								/>
								{chrome.buttons.map((b) => (
									<HoverTooltip key={b.id}>
										<TooltipTrigger
											render={
												<button
													type="button"
													aria-label={b.label}
													onClick={() => void sendOp({ do: "button", button: b.action })}
													className="absolute cursor-pointer rounded-sm bg-transparent transition-colors outline-none hover:bg-white/20 active:bg-white/30"
													style={{
														left: `${b.x * 100}%`,
														top: `${b.y * 100}%`,
														width: `${b.width * 100}%`,
														height: `${b.height * 100}%`,
														minWidth: "10px",
														minHeight: "10px",
													}}
												/>
											}
										/>
										<TooltipContent>{b.label}</TooltipContent>
									</HoverTooltip>
								))}
							</div>
						) : showFrame && fallbackFit.w > 0 ? (
							<div
								data-slot="simulator-bezel"
								className={cn("relative select-none", !drawn && "sr-only")}
								style={{
									width: `${fallbackFit.w}px`,
									height: `${fallbackFit.h}px`,
								}}
							>
								{/* Side keys, as the device's frame spec lists them (none for apksim: it is an app in a window). */}
								{frame.keys.map((k) => (
									<HoverTooltip key={k.action}>
										<TooltipTrigger
											render={
												<button
													type="button"
													aria-label={k.label}
													onClick={() => void sendOp({ do: "button", button: k.action })}
													className={cn(
														"absolute w-[3.5px] cursor-pointer transition-transform outline-none",
														k.side === "right"
															? "-right-[3px] rounded-r-[2px] active:translate-x-[-0.5px]"
															: "-left-[3px] rounded-l-[2px] active:translate-x-[0.5px]",
													)}
													style={{
														top: `${k.top * 100}%`,
														height: `${k.length * 100}%`,
														background: "linear-gradient(180deg, #4b4b52 0%, #2b2b30 50%, #222226 100%)",
														boxShadow: "inset 0 0 0 0.5px rgba(255,255,255,0.18)",
													}}
												/>
											}
										/>
										<TooltipContent>{k.label}</TooltipContent>
									</HoverTooltip>
								))}

								{/* Metallic chassis rail + matte black glass bezel with concentric radii */}
								<div
									className="relative h-full w-full"
									style={{
										borderRadius: `${fallbackOuterRadius}px`,
										padding: `${fallbackRail}px`,
										background: "linear-gradient(145deg, #47474e 0%, #26262b 28%, #1c1c20 68%, #34343a 100%)",
										boxShadow:
											"inset 0 0 0 1px rgba(255,255,255,0.16), 0 18px 38px rgba(0,0,0,0.44), 0 2px 8px rgba(0,0,0,0.26)",
									}}
								>
									<div
										className="relative flex h-full w-full items-center justify-center bg-[#08080a]"
										style={{
											borderRadius: `${Math.max(0, fallbackOuterRadius - fallbackRail)}px`,
											padding: `${Math.max(0, fallbackBezel - fallbackRail)}px`,
											boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.9)",
										}}
									>
										{/* The screen and its resize handles (apksim) share one box; the handles sit outside the clip. */}
										<div className="group/screen relative" style={{ width: `${fallbackScreenW}px`, height: `${fallbackScreenH}px` }}>
											<div
												className="relative overflow-hidden bg-black"
												style={{
													width: `${fallbackScreenW}px`,
													height: `${fallbackScreenH}px`,
													borderRadius: `${fallbackInnerRadius}px`,
												}}
											>
												{canvasEl}
												<div data-slot="simulator-steer" data-on={steeringActive} aria-hidden />
												{frame.cutout ? (
													<div
														aria-hidden
														className="pointer-events-none absolute top-[2.1%] left-1/2 -translate-x-1/2 rounded-full bg-[#09090b] ring-1 ring-white/10"
														style={{
															width: `${Math.max(7, Math.round(fallbackShort * 0.032))}px`,
															height: `${Math.max(7, Math.round(fallbackShort * 0.032))}px`,
														}}
													/>
												) : null}
											</div>
											{resizeHandles(fallbackScreenH, fallbackInnerRadius)}
										</div>
										{frame.earpiece ? (
											<div
												aria-hidden
												className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full bg-white/12"
												style={{
													top: `${Math.max(2, Math.round((fallbackBezel - fallbackRail) * 0.32))}px`,
													width: `${Math.max(22, Math.round(fallbackShort * 0.14))}px`,
													height: "2px",
												}}
											/>
										) : null}
									</div>
								</div>
							</div>
						) : rawFit.w > 0 && resizeHandles(rawFit.h, 0) ? (
							<div className="group/screen relative" style={{ width: `${rawFit.w}px`, height: `${rawFit.h}px` }}>
								{canvasEl}
								{resizeHandles(rawFit.h, rawRadius)}
							</div>
						) : (
							canvasEl
						)}
					</div>
				) : (
					<Empty>
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<SmartphoneIcon />
							</EmptyMedia>
							<EmptyTitle>{probed || devices.length ? "No simulator running" : "Checking devices…"}</EmptyTitle>
							<EmptyDescription>
								{error
									? error
									: devices.length > 0
										? "Pick an iOS simulator, Android emulator, or connected phone below — or ask the agent to boot and test your app."
										: "No booted simulators or Android devices found yet."}
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent className="flex flex-col items-center gap-2">
							{devices.length > 0 ? (
								<div className="flex flex-wrap justify-center gap-2">
									{devices.slice(0, 4).map((d) => (
										<Button
											key={d.id}
											variant="outline"
											size="sm"
											disabled={acting}
											onClick={() => void sendOp({ do: "boot", id: d.id, platform: d.platform }, true)}
										>
											{d.name}
											<Badge variant="secondary" className="uppercase">
												{d.platform}
											</Badge>
										</Button>
									))}
								</div>
							) : (
								<div className="flex max-w-sm flex-col gap-1.5 text-center text-xs text-muted-foreground">
									{state?.missing?.ios ? <p>{state.missing.ios}</p> : null}
									{state?.missing?.android ? <p>{state.missing.android}</p> : null}
									{state?.missing?.apksim ? (
										<>
											<p>{state.missing.apksim.replace(/(?:\s+from)?:?\s*https:\/\/\S+?(?=\.?(?:\s|$))/, "")}</p>
											<div className="flex justify-center">
												<Button variant="outline" size="sm" onClick={() => void bridge.open(ANDROID_CLI_URL)}>
													<ExternalLinkIcon data-icon="inline-start" />
													Install the Android CLI
												</Button>
											</div>
										</>
									) : null}
									<div className="flex justify-center pt-1">
										<Button variant="outline" size="sm" disabled={acting} onClick={() => void refreshDevices()}>
											<RefreshCwIcon />
											Check again
										</Button>
									</div>
								</div>
							)}
						</EmptyContent>
					</Empty>
				)}
			</div>
			<ConfirmDialog
				open={stoppingAll}
				onOpenChange={setStoppingAll}
				title="Stop the apksim instances pine started?"
				description="Their apps quit; what they saved stays in each instance and comes back when you start it again. Instances you started yourself keep running."
				confirmLabel="Stop all"
				onConfirm={() => sendOp({ do: "apksim_stop_all" }, true)}
			/>
		</div>
	);
}
