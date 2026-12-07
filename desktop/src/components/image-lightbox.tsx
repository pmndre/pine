import {
	ArrowUpRightIcon,
	CheckIcon,
	CopyIcon,
	HandIcon,
	PaperclipIcon,
	PencilIcon,
	SquareIcon,
	Trash2Icon,
	Undo2Icon,
	XIcon,
	ZoomInIcon,
	ZoomOutIcon,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Attachment, AttachmentContent, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
	ANNOTATION_COLORS,
	type Annotation,
	type AnnotationTool,
	annotatedFilename,
	arrowHeadPoints,
	clampPointToImage,
	drawAnnotationsToContext,
	isMeaningfulAnnotation,
	lightboxZoomBounds,
	normalizeRect,
	strokeWidthForImage,
	toggleRelZoom,
	ZOOM_STEPS,
} from "@/lib/lightbox";
import {
	attachPanZoomGestures,
	type Camera,
	clampCameraToBounds,
	fitCameraToRect,
	panCamera,
	type Point,
	resolveWheelGesture,
	type Size,
	stepZoom,
	viewportToWorld,
	zoomCameraAt,
} from "@/lib/pan-zoom";
import { cn } from "@/lib/utils";
import { shortcut } from "@/text";

export interface LightboxDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Optional stock `DialogTrigger` rendered inside the dialog root so clicking it opens the lightbox. */
	trigger?: ReactNode;
	src: string;
	alt?: string;
	title?: string;
	/** Draw a bordered background surface behind transparent diagrams (e.g. Mermaid SVGs). */
	surface?: boolean;
	onContextMenu?: React.MouseEventHandler<HTMLImageElement>;
	/** Optional resolver that fetches a clean untainted Blob for daemon media URLs before canvas export. */
	resolveSourceBlob?: () => Promise<Blob>;
	/** Optional copy handler (defaults to browser Clipboard API when omitted). */
	onCopy?: (blob: Blob) => Promise<void>;
	/** Optional handler to attach the (annotated) PNG image directly to the active conversation composer. */
	onAttach?: (file: File) => Promise<void>;
}

const STAGE_PAD = 12;

function loadImageElement(url: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error("could not load image"));
		img.src = url;
	});
}

function AnnotationSvg({ ann }: { ann: Annotation }) {
	if (ann.kind === "rect") {
		return <rect x={ann.x} y={ann.y} width={ann.width} height={ann.height} fill="none" stroke={ann.color} strokeWidth={ann.strokeWidth} strokeLinejoin="round" />;
	}
	if (ann.kind === "arrow") {
		const [left, right] = arrowHeadPoints(ann.x1, ann.y1, ann.x2, ann.y2, ann.strokeWidth);
		const d = `M ${ann.x1} ${ann.y1} L ${ann.x2} ${ann.y2} M ${left.x} ${left.y} L ${ann.x2} ${ann.y2} L ${right.x} ${right.y}`;
		return <path d={d} fill="none" stroke={ann.color} strokeWidth={ann.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />;
	}
	if (ann.points.length < 2) return null;
	const pts = ann.points.map((p) => `${p.x},${p.y}`).join(" ");
	return <polyline points={pts} fill="none" stroke={ann.color} strokeWidth={ann.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />;
}

/**
 * Controlled zoomable, pannable, annotatable lightbox dialog for images and diagrams.
 *
 * Uses a fixed viewport-sized frame centered via `inset-0 m-auto` and a single GPU-transformed
 * camera layer (`translate3d` + `scale` via `@/lib/pan-zoom`, shared with `Design.tsx`) so zooming
 * across any level never reflows or jumps.
 */
export function LightboxDialog({
	open,
	onOpenChange,
	trigger,
	src,
	alt = "",
	title,
	surface = false,
	onContextMenu,
	resolveSourceBlob,
	onCopy,
	onAttach,
}: LightboxDialogProps) {
	const [viewportEl, setViewportEl] = useState<HTMLDivElement | null>(null);
	const [natural, setNatural] = useState<Size | null>(null);
	const [ready, setReady] = useState(false);
	const [relZoomPct, setRelZoomPct] = useState(100);
	const [canZoomOut, setCanZoomOut] = useState(true);
	const [canZoomIn, setCanZoomIn] = useState(true);
	const [tool, setTool] = useState<AnnotationTool>("pan");
	const [color, setColor] = useState<string>(ANNOTATION_COLORS[0].value);
	const [annotations, setAnnotations] = useState<Annotation[]>([]);
	const [draft, setDraft] = useState<Annotation | null>(null);
	const [spaceHeld, setSpaceHeld] = useState(false);
	const [panning, setPanning] = useState(false);
	const [busy, setBusy] = useState<"copy" | "attach" | null>(null);
	const [copied, setCopied] = useState(false);

	const imgRef = useRef<HTMLImageElement>(null);
	const layerRef = useRef<HTMLDivElement>(null);
	const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
	const fitZoomRef = useRef(1);
	const naturalRef = useRef<Size | null>(null);
	const viewportRef = useRef<HTMLDivElement | null>(null);
	const rafRef = useRef(0);
	const toolRef = useRef(tool);
	const colorRef = useRef(color);
	const spaceHeldRef = useRef(spaceHeld);
	const activePointersRef = useRef<Set<number>>(new Set());
	const dragRef = useRef<
		| { kind: "pan"; pointerId: number; lastX: number; lastY: number }
		| { kind: "draw"; pointerId: number; start: Point; strokeWidth: number; tool: Exclude<AnnotationTool, "pan">; color: string }
		| null
	>(null);
	const draftRef = useRef<Annotation | null>(null);
	const lastTouchToggleRef = useRef(0);
	const copiedTimerRef = useRef<number | undefined>(undefined);

	viewportRef.current = viewportEl;
	naturalRef.current = natural;
	toolRef.current = tool;
	colorRef.current = color;
	spaceHeldRef.current = spaceHeld;
	draftRef.current = draft;

	const flushCamera = useCallback(() => {
		rafRef.current = 0;
		const layer = layerRef.current;
		const c = cameraRef.current;
		if (layer) {
			layer.style.transform = `translate3d(${c.x}px, ${c.y}px, 0) scale(${c.zoom})`;
		}
		const fit = fitZoomRef.current || 1;
		const bounds = lightboxZoomBounds(fit);
		const pct = Math.max(1, Math.round((c.zoom / fit) * 100));
		setRelZoomPct((prev) => (prev === pct ? prev : pct));
		setCanZoomOut(c.zoom > bounds.min + 1e-4);
		setCanZoomIn(c.zoom < bounds.max - 1e-4);
	}, []);

	const schedulePaint = useCallback(() => {
		if (!rafRef.current) rafRef.current = requestAnimationFrame(flushCamera);
	}, [flushCamera]);

	const commitCamera = useCallback(
		(next: Camera, immediate = false) => {
			const vp = viewportRef.current;
			const nat = naturalRef.current;
			const clamped = vp && nat ? clampCameraToBounds(next, { width: vp.clientWidth, height: vp.clientHeight }, nat, STAGE_PAD) : next;
			cameraRef.current = clamped;
			if (immediate) {
				if (rafRef.current) {
					cancelAnimationFrame(rafRef.current);
					rafRef.current = 0;
				}
				flushCamera();
			} else {
				schedulePaint();
			}
		},
		[flushCamera, schedulePaint],
	);

	const fitToViewport = useCallback(
		(nat?: Size | null, immediate = false) => {
			const vp = viewportRef.current;
			const size = nat ?? naturalRef.current;
			if (!vp || !size || vp.clientWidth < 16 || vp.clientHeight < 16) return;
			const fit = fitCameraToRect(
				{ width: vp.clientWidth, height: vp.clientHeight },
				{ x: 0, y: 0, width: size.width, height: size.height },
				{ padLeft: STAGE_PAD, padTop: STAGE_PAD, minZoom: 0.01, maxZoom: 1 },
			);
			fitZoomRef.current = fit.zoom;
			commitCamera(fit, immediate);
			setReady(true);
		},
		[commitCamera],
	);

	// Reset state whenever the dialog opens, closes, or switches image.
	useEffect(() => {
		if (rafRef.current) {
			cancelAnimationFrame(rafRef.current);
			rafRef.current = 0;
		}
		setNatural(null);
		setReady(false);
		setRelZoomPct(100);
		setTool("pan");
		setAnnotations([]);
		setDraft(null);
		setSpaceHeld(false);
		setPanning(false);
		setCopied(false);
		dragRef.current = null;
		activePointersRef.current.clear();
		return () => {
			if (rafRef.current) cancelAnimationFrame(rafRef.current);
			if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
		};
	}, [open, src]);

	// Measure cached images synchronously before paint so the initial view has zero flash.
	useLayoutEffect(() => {
		if (!open || !viewportEl) return;
		const img = imgRef.current;
		if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
			const size = { width: img.naturalWidth, height: img.naturalHeight };
			naturalRef.current = size;
			setNatural(size);
			fitToViewport(size, true);
		}
	}, [open, src, viewportEl, fitToViewport]);

	// Keep fitted images fitted (and zoomed images clamped) when the window or dialog resizes.
	useEffect(() => {
		if (!open || !viewportEl) return;
		const ro = new ResizeObserver(() => {
			const nat = naturalRef.current;
			if (!nat || viewportEl.clientWidth < 16 || viewportEl.clientHeight < 16) return;
			const prevFit = fitZoomRef.current || 1;
			const rel = cameraRef.current.zoom / prevFit;
			const nextFit = fitCameraToRect(
				{ width: viewportEl.clientWidth, height: viewportEl.clientHeight },
				{ x: 0, y: 0, width: nat.width, height: nat.height },
				{ padLeft: STAGE_PAD, padTop: STAGE_PAD, minZoom: 0.01, maxZoom: 1 },
			);
			fitZoomRef.current = nextFit.zoom;
			if (Math.abs(rel - 1) < 0.02) {
				commitCamera(nextFit, true);
			} else {
				const bounds = lightboxZoomBounds(nextFit.zoom);
				const z = Math.min(bounds.max, Math.max(bounds.min, nextFit.zoom * rel));
				commitCamera({ ...cameraRef.current, zoom: z }, true);
			}
		});
		ro.observe(viewportEl);
		return () => ro.disconnect();
	}, [open, viewportEl, commitCamera]);

	const zoomByFactorAt = useCallback(
		(factor: number, focal: Point) => {
			const bounds = lightboxZoomBounds(fitZoomRef.current);
			const next = zoomCameraAt(cameraRef.current, factor, { x: focal.x, y: focal.y, space: "viewport" }, bounds);
			commitCamera(next);
		},
		[commitCamera],
	);

	const panBy = useCallback(
		(dx: number, dy: number) => {
			commitCamera(panCamera(cameraRef.current, dx, dy));
		},
		[commitCamera],
	);

	const zoomToRelative = useCallback(
		(nextRel: number, focal?: Point) => {
			const vp = viewportRef.current;
			const fit = fitZoomRef.current || 1;
			const target = fit * nextRel;
			const c = cameraRef.current;
			const center = focal ?? (vp ? { x: vp.clientWidth / 2, y: vp.clientHeight / 2 } : { x: 0, y: 0 });
			if (Math.abs(nextRel - 1) < 0.001) {
				fitToViewport();
				return;
			}
			zoomByFactorAt(target / c.zoom, center);
		},
		[fitToViewport, zoomByFactorAt],
	);

	// Shared multi-platform pan/zoom gestures (wheel, Safari trackpad gesture*, mobile 2-finger pinch/pan, double-tap).
	useEffect(() => {
		if (!open || !viewportEl) return;
		return attachPanZoomGestures(viewportEl, {
			onWheel: (w) => {
				const act = resolveWheelGesture(w);
				if (act.kind === "zoom") zoomByFactorAt(act.factor, act.focal);
				else panBy(act.dx, act.dy);
			},
			onZoom: zoomByFactorAt,
			onPan: panBy,
			onDoubleTap: (focal) => {
				if (toolRef.current !== "pan") return;
				lastTouchToggleRef.current = Date.now();
				const rel = cameraRef.current.zoom / (fitZoomRef.current || 1);
				zoomToRelative(toggleRelZoom(rel), focal);
			},
		});
	}, [open, viewportEl, zoomByFactorAt, panBy, zoomToRelative]);

	// Keyboard shortcuts (+/-/0 zoom, Cmd/Ctrl+Z undo, Space temporary pan, V/R/A/D tools).
	useEffect(() => {
		if (!open) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.altKey) return;
			if (e.code === "Space" && !e.repeat && !e.metaKey && !e.ctrlKey) {
				e.preventDefault();
				setSpaceHeld(true);
				return;
			}
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
				e.preventDefault();
				setAnnotations((prev) => (prev.length ? prev.slice(0, -1) : prev));
				return;
			}
			if (e.metaKey || e.ctrlKey) return;
			if (e.key === "+" || e.key === "=") {
				e.preventDefault();
				const rel = cameraRef.current.zoom / (fitZoomRef.current || 1);
				zoomToRelative(stepZoom(rel, ZOOM_STEPS, "in"));
			} else if (e.key === "-" || e.key === "_") {
				e.preventDefault();
				const rel = cameraRef.current.zoom / (fitZoomRef.current || 1);
				zoomToRelative(stepZoom(rel, ZOOM_STEPS, "out"));
			} else if (e.key === "0") {
				e.preventDefault();
				fitToViewport();
			} else if (e.key.toLowerCase() === "v" || e.key.toLowerCase() === "h") {
				setTool("pan");
			} else if (e.key.toLowerCase() === "r") {
				setTool("rect");
			} else if (e.key.toLowerCase() === "a") {
				setTool("arrow");
			} else if (e.key.toLowerCase() === "d") {
				setTool("draw");
			}
		};
		const onKeyUp = (e: KeyboardEvent) => {
			if (e.code === "Space") setSpaceHeld(false);
		};
		const onBlur = () => setSpaceHeld(false);
		window.addEventListener("keydown", onKeyDown);
		window.addEventListener("keyup", onKeyUp);
		window.addEventListener("blur", onBlur);
		return () => {
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("keyup", onKeyUp);
			window.removeEventListener("blur", onBlur);
		};
	}, [open, zoomToRelative, fitToViewport]);

	const pointerToImage = (clientX: number, clientY: number): Point | null => {
		const vp = viewportRef.current;
		const nat = naturalRef.current;
		if (!vp || !nat) return null;
		const rect = vp.getBoundingClientRect();
		const world = viewportToWorld(cameraRef.current, { x: clientX - rect.left, y: clientY - rect.top });
		return clampPointToImage(world, nat);
	};

	const onStagePointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
		if (e.pointerType === "mouse" && e.button !== 0) return;
		activePointersRef.current.add(e.pointerId);
		// Second touch finger starting a pinch cancels any single-finger drag/draw cleanly.
		if (activePointersRef.current.size > 1) {
			dragRef.current = null;
			setDraft(null);
			setPanning(false);
			return;
		}
		const effectiveTool = spaceHeldRef.current ? "pan" : toolRef.current;
		if (effectiveTool === "pan") {
			e.currentTarget.setPointerCapture(e.pointerId);
			dragRef.current = { kind: "pan", pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
			setPanning(true);
			return;
		}
		const nat = naturalRef.current;
		const start = pointerToImage(e.clientX, e.clientY);
		if (!nat || !start) return;
		e.preventDefault();
		e.currentTarget.setPointerCapture(e.pointerId);
		const strokeWidth = strokeWidthForImage(nat, fitZoomRef.current);
		const col = colorRef.current;
		dragRef.current = { kind: "draw", pointerId: e.pointerId, start, strokeWidth, tool: effectiveTool, color: col };
		if (effectiveTool === "rect") {
			setDraft({ kind: "rect", color: col, strokeWidth, x: start.x, y: start.y, width: 0, height: 0 });
		} else if (effectiveTool === "arrow") {
			setDraft({ kind: "arrow", color: col, strokeWidth, x1: start.x, y1: start.y, x2: start.x, y2: start.y });
		} else {
			setDraft({ kind: "draw", color: col, strokeWidth, points: [start] });
		}
	};

	const onStagePointerMove: React.PointerEventHandler<HTMLDivElement> = (e) => {
		const drag = dragRef.current;
		if (!drag || drag.pointerId !== e.pointerId) return;
		if (drag.kind === "pan") {
			const dx = e.clientX - drag.lastX;
			const dy = e.clientY - drag.lastY;
			drag.lastX = e.clientX;
			drag.lastY = e.clientY;
			panBy(dx, dy);
			return;
		}
		const pt = pointerToImage(e.clientX, e.clientY);
		if (!pt) return;
		if (drag.tool === "rect") {
			const r = normalizeRect(drag.start, pt);
			setDraft({ kind: "rect", color: drag.color, strokeWidth: drag.strokeWidth, ...r });
		} else if (drag.tool === "arrow") {
			setDraft({ kind: "arrow", color: drag.color, strokeWidth: drag.strokeWidth, x1: drag.start.x, y1: drag.start.y, x2: pt.x, y2: pt.y });
		} else {
			setDraft((prev) => {
				if (!prev || prev.kind !== "draw") return prev;
				const last = prev.points[prev.points.length - 1];
				if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 1.5) return prev;
				return { ...prev, points: [...prev.points, pt] };
			});
		}
	};

	const endStagePointer: React.PointerEventHandler<HTMLDivElement> = (e) => {
		activePointersRef.current.delete(e.pointerId);
		const drag = dragRef.current;
		if (!drag || drag.pointerId !== e.pointerId) return;
		dragRef.current = null;
		if (drag.kind === "pan") {
			setPanning(false);
			return;
		}
		const finished = draftRef.current;
		setDraft(null);
		if (finished && isMeaningfulAnnotation(finished)) {
			setAnnotations((prev) => [...prev, finished]);
		}
	};

	const onStageDoubleClick: React.MouseEventHandler<HTMLDivElement> = (e) => {
		if (toolRef.current !== "pan" || spaceHeldRef.current) return;
		if (Date.now() - lastTouchToggleRef.current < 400) return;
		const vp = viewportRef.current;
		if (!vp) return;
		const rect = vp.getBoundingClientRect();
		const rel = cameraRef.current.zoom / (fitZoomRef.current || 1);
		zoomToRelative(toggleRelZoom(rel), { x: e.clientX - rect.left, y: e.clientY - rect.top });
	};

	const renderPngBlob = useCallback(async (): Promise<Blob> => {
		const liveImg = imgRef.current;
		let sourceImg: HTMLImageElement;
		let revokeUrl: string | undefined;
		if (resolveSourceBlob) {
			try {
				const blob = await resolveSourceBlob();
				revokeUrl = URL.createObjectURL(blob);
				sourceImg = await loadImageElement(revokeUrl);
			} catch {
				if (!liveImg || !liveImg.complete || !liveImg.naturalWidth) throw new Error("image not ready");
				sourceImg = liveImg;
			}
		} else {
			if (!liveImg || !liveImg.complete || !liveImg.naturalWidth) throw new Error("image not ready");
			sourceImg = liveImg;
		}
		try {
			const w = sourceImg.naturalWidth || sourceImg.width;
			const h = sourceImg.naturalHeight || sourceImg.height;
			const canvas = document.createElement("canvas");
			canvas.width = w;
			canvas.height = h;
			const ctx = canvas.getContext("2d");
			if (!ctx) throw new Error("no canvas context");
			ctx.drawImage(sourceImg, 0, 0, w, h);
			if (annotations.length) drawAnnotationsToContext(ctx, annotations);
			return await new Promise<Blob>((resolve, reject) => {
				canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("could not encode png"))), "image/png");
			});
		} finally {
			if (revokeUrl) URL.revokeObjectURL(revokeUrl);
		}
	}, [resolveSourceBlob, annotations]);

	const handleCopy = async () => {
		if (busy) return;
		setBusy("copy");
		try {
			const blob = await renderPngBlob();
			if (onCopy) {
				await onCopy(blob);
			} else if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
				await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
			}
			setCopied(true);
			if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
			copiedTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
		} catch {
			// Copy errors are surfaced by onCopy when present.
		} finally {
			setBusy(null);
		}
	};

	const handleAttach = async () => {
		if (!onAttach || busy) return;
		setBusy("attach");
		try {
			const blob = await renderPngBlob();
			const file = new File([blob], annotatedFilename(title || alt), { type: "image/png" });
			await onAttach(file);
			onOpenChange(false);
		} finally {
			setBusy(null);
		}
	};

	const heading = title ?? (alt || "Picture");
	const annotating = tool !== "pan" && !spaceHeld;
	const showPalette = tool !== "pan" || annotations.length > 0;
	const relZoom = cameraRef.current.zoom / (fitZoomRef.current || 1);
	const stageCursor = annotating ? "cursor-crosshair" : panning ? "cursor-grabbing" : "cursor-grab";

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			{trigger}
			<DialogContent
				showCloseButton={false}
				className="inset-0 m-auto flex h-[calc(100dvh-1.5rem)] w-[calc(100vw-1rem)] max-w-none translate-x-0 translate-y-0 flex-col sm:h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)] sm:max-w-none"
			>
				<DialogHeader className="flex-row items-center justify-between gap-2">
					<DialogTitle className="min-w-0 flex-1 truncate">{heading}</DialogTitle>
					<div className="flex shrink-0 items-center gap-1">
						<ButtonGroup>
							<HoverTooltip>
								<TooltipTrigger
									render={
										<Button
											variant="ghost"
											size="icon-xs"
											aria-label="Zoom out"
											disabled={!canZoomOut}
											onClick={() => zoomToRelative(stepZoom(relZoom, ZOOM_STEPS, "out"))}
										/>
									}
								>
									<ZoomOutIcon />
								</TooltipTrigger>
								<TooltipContent side="bottom">
									Zoom out<Kbd>-</Kbd>
								</TooltipContent>
							</HoverTooltip>
							<HoverTooltip>
								<TooltipTrigger
									render={
										<Button
											variant="ghost"
											size="xs"
											aria-label={`Zoom ${relZoomPct}%, reset to fit`}
											className="min-w-11 px-1.5"
											onClick={() => fitToViewport()}
										/>
									}
								>
									<span className="font-mono tabular-nums">{relZoomPct}%</span>
								</TooltipTrigger>
								<TooltipContent side="bottom">
									Fit to screen<Kbd>0</Kbd>
								</TooltipContent>
							</HoverTooltip>
							<HoverTooltip>
								<TooltipTrigger
									render={
										<Button
											variant="ghost"
											size="icon-xs"
											aria-label="Zoom in"
											disabled={!canZoomIn}
											onClick={() => zoomToRelative(stepZoom(relZoom, ZOOM_STEPS, "in"))}
										/>
									}
								>
									<ZoomInIcon />
								</TooltipTrigger>
								<TooltipContent side="bottom">
									Zoom in<Kbd>+</Kbd>
								</TooltipContent>
							</HoverTooltip>
						</ButtonGroup>
						<Separator orientation="vertical" className="mx-0.5 my-auto h-4" />
						<HoverTooltip>
							<TooltipTrigger
								render={<DialogClose render={<Button variant="ghost" size="icon-xs" aria-label="Close" />} />}
							>
								<XIcon />
							</TooltipTrigger>
							<TooltipContent side="bottom">
								Close<Kbd>esc</Kbd>
							</TooltipContent>
						</HoverTooltip>
					</div>
				</DialogHeader>

				<div
					ref={setViewportEl}
					data-slot="lightbox-stage"
					className={cn(
						"relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-md select-none touch-none",
						surface ? "border bg-background" : "bg-muted/30",
						stageCursor,
					)}
					onDoubleClick={onStageDoubleClick}
					onPointerDown={onStagePointerDown}
					onPointerMove={onStagePointerMove}
					onPointerUp={endStagePointer}
					onPointerCancel={endStagePointer}
				>
					{!ready ? <Skeleton className="absolute inset-4 rounded-md" /> : null}
					<div
						ref={layerRef}
						style={{ transformOrigin: "0 0", willChange: "transform" }}
						className={cn("absolute top-0 left-0", !ready && "opacity-0")}
					>
						<img
							ref={imgRef}
							src={src}
							alt={alt}
							draggable={false}
							onContextMenu={onContextMenu}
							onLoad={(e) => {
								const el = e.currentTarget;
								if (el.naturalWidth > 0 && el.naturalHeight > 0) {
									const size = { width: el.naturalWidth, height: el.naturalHeight };
									naturalRef.current = size;
									setNatural(size);
									fitToViewport(size, true);
								}
							}}
							className="block max-w-none rounded-md select-none"
						/>
						{natural && (annotations.length > 0 || draft) ? (
							<svg
								aria-hidden
								viewBox={`0 0 ${natural.width} ${natural.height}`}
								width={natural.width}
								height={natural.height}
								className="pointer-events-none absolute inset-0 size-full overflow-visible"
							>
								{annotations.map((ann, idx) => (
									<AnnotationSvg key={idx} ann={ann} />
								))}
								{draft ? <AnnotationSvg ann={draft} /> : null}
							</svg>
						) : null}
					</div>
				</div>

				<DialogFooter
					className={
						showPalette
							? "flex-col items-stretch gap-2.5 sm:flex-row sm:items-center sm:justify-between"
							: "flex-row items-center justify-between sm:justify-between"
					}
				>
					<div className="flex shrink-0 items-center justify-between gap-2 sm:justify-start">
						<ToggleGroup
							variant="outline"
							size="sm"
							spacing={0}
							value={[tool]}
							onValueChange={(next) => {
								const picked = next[0] as AnnotationTool | undefined;
								if (picked) setTool(picked);
							}}
							aria-label="Lightbox tool"
						>
							<HoverTooltip>
								<TooltipTrigger render={<ToggleGroupItem value="pan" aria-label="Pan and zoom" />}>
									<HandIcon />
								</TooltipTrigger>
								<TooltipContent>
									Pan & zoom<Kbd>V</Kbd>
								</TooltipContent>
							</HoverTooltip>
							<HoverTooltip>
								<TooltipTrigger render={<ToggleGroupItem value="rect" aria-label="Rectangle" />}>
									<SquareIcon />
								</TooltipTrigger>
								<TooltipContent>
									Draw rectangle<Kbd>R</Kbd>
								</TooltipContent>
							</HoverTooltip>
							<HoverTooltip>
								<TooltipTrigger render={<ToggleGroupItem value="arrow" aria-label="Arrow" />}>
									<ArrowUpRightIcon />
								</TooltipTrigger>
								<TooltipContent>
									Draw arrow<Kbd>A</Kbd>
								</TooltipContent>
							</HoverTooltip>
							<HoverTooltip>
								<TooltipTrigger render={<ToggleGroupItem value="draw" aria-label="Freehand draw" />}>
									<PencilIcon />
								</TooltipTrigger>
								<TooltipContent>
									Freehand draw<Kbd>D</Kbd>
								</TooltipContent>
							</HoverTooltip>
						</ToggleGroup>

						{showPalette ? (
							<>
								<Separator orientation="vertical" className="my-auto hidden h-5 sm:block" />
								<ToggleGroup
									size="sm"
									spacing={0.5}
									value={[color]}
									onValueChange={(next) => {
										const picked = next[0];
										if (picked) setColor(picked);
									}}
									aria-label="Annotation color"
								>
									{ANNOTATION_COLORS.map((c) => (
										<HoverTooltip key={c.id}>
											<TooltipTrigger render={<ToggleGroupItem value={c.value} aria-label={c.label} className="px-0" />}>
												<span
													className={cn(
														"size-3.5 rounded-full border border-foreground/20",
														color === c.value && "ring-1 ring-ring ring-offset-1 ring-offset-background",
													)}
													style={{ backgroundColor: c.value }}
												/>
											</TooltipTrigger>
											<TooltipContent>{c.label}</TooltipContent>
										</HoverTooltip>
									))}
								</ToggleGroup>
							</>
						) : null}
					</div>

					<div
						className={cn(
							"flex items-center gap-2 sm:flex-1 sm:justify-between",
							annotations.length > 0 ? "justify-between" : "justify-end",
						)}
					>
						{annotations.length > 0 ? (
							<div className="flex items-center gap-2">
								<Separator orientation="vertical" className="my-auto hidden h-5 sm:block" />
								<ButtonGroup>
									<HoverTooltip>
										<TooltipTrigger
											render={
												<Button
													variant="ghost"
													size="icon-xs"
													aria-label="Undo annotation"
													onClick={() => setAnnotations((prev) => prev.slice(0, -1))}
												/>
											}
										>
											<Undo2Icon />
										</TooltipTrigger>
										<TooltipContent>
											Undo<Kbd>{shortcut("⌘Z")}</Kbd>
										</TooltipContent>
									</HoverTooltip>
									<HoverTooltip>
										<TooltipTrigger
											render={
												<Button variant="ghost" size="icon-xs" aria-label="Clear annotations" onClick={() => setAnnotations([])} />
											}
										>
											<Trash2Icon />
										</TooltipTrigger>
										<TooltipContent>Clear annotations</TooltipContent>
									</HoverTooltip>
								</ButtonGroup>
							</div>
						) : (
							<span className="hidden sm:block" />
						)}

						<div className="flex items-center gap-1.5">
							<Button variant="ghost" size="xs" disabled={!ready || busy !== null} onClick={() => void handleCopy()}>
								{busy === "copy" ? (
									<Spinner data-icon="inline-start" />
								) : copied ? (
									<CheckIcon data-icon="inline-start" />
								) : (
									<CopyIcon data-icon="inline-start" />
								)}
								{copied ? "Copied" : "Copy"}
							</Button>
							{onAttach ? (
								<Button
									variant={annotations.length > 0 ? "default" : "secondary"}
									size="xs"
									disabled={!ready || busy !== null}
									onClick={() => void handleAttach()}
								>
									{busy === "attach" ? <Spinner data-icon="inline-start" /> : <PaperclipIcon data-icon="inline-start" />}
									{annotations.length > 0 ? "Attach annotated" : "Attach"}
								</Button>
							) : null}
						</div>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** Clickable image attachment card (stock `Attachment` + `AttachmentTrigger`) that opens in the lightbox dialog. */
export function ImageLightboxAttachment({
	src,
	alt = "",
	ariaLabel,
	size,
	orientation = "vertical",
	className,
	onContextMenu,
	resolveSourceBlob,
	onCopy,
	onAttach,
}: {
	src: string;
	alt?: string;
	ariaLabel?: string;
	size?: "default" | "sm" | "xs";
	orientation?: "horizontal" | "vertical";
	className?: string;
	onContextMenu?: React.MouseEventHandler<HTMLElement>;
	resolveSourceBlob?: () => Promise<Blob>;
	onCopy?: (blob: Blob) => Promise<void>;
	onAttach?: (file: File) => Promise<void>;
}) {
	const [open, setOpen] = useState(false);
	return (
		<LightboxDialog
			open={open}
			onOpenChange={setOpen}
			trigger={
				<Attachment size={size} orientation={orientation} className={className} onContextMenu={onContextMenu}>
					<AttachmentMedia variant="image">
						<img src={src} alt={alt} draggable={false} />
					</AttachmentMedia>
					{alt ? (
						<AttachmentContent>
							<AttachmentTitle>{alt}</AttachmentTitle>
						</AttachmentContent>
					) : null}
					<DialogTrigger render={<AttachmentTrigger aria-label={ariaLabel || (alt ? `Enlarge ${alt}` : "Enlarge picture")} />} />
				</Attachment>
			}
			src={src}
			alt={alt}
			onContextMenu={onContextMenu}
			resolveSourceBlob={resolveSourceBlob}
			onCopy={onCopy}
			onAttach={onAttach}
		/>
	);
}

/** Clickable image that opens enlarged in a zoomable, annotatable lightbox dialog. */
export function ImageLightboxTrigger({
	src,
	alt = "",
	ariaLabel,
	draggable,
	imageClassName,
	onContextMenu,
	resolveSourceBlob,
	onCopy,
	onAttach,
}: {
	src: string;
	alt?: string;
	ariaLabel?: string;
	draggable?: boolean;
	imageClassName?: string;
	onContextMenu?: React.MouseEventHandler<HTMLImageElement>;
	resolveSourceBlob?: () => Promise<Blob>;
	onCopy?: (blob: Blob) => Promise<void>;
	onAttach?: (file: File) => Promise<void>;
}) {
	const [open, setOpen] = useState(false);
	return (
		<LightboxDialog
			open={open}
			onOpenChange={setOpen}
			trigger={
				<DialogTrigger
					render={
						<button
							type="button"
							aria-label={ariaLabel || (alt ? `Enlarge ${alt}` : "Enlarge picture")}
							className="block max-w-full cursor-zoom-in rounded-md outline-none focus-visible:ring-1 focus-visible:ring-ring"
						/>
					}
				>
					<img className={imageClassName} src={src} alt={alt} draggable={draggable} onContextMenu={onContextMenu} />
				</DialogTrigger>
			}
			src={src}
			alt={alt}
			onContextMenu={onContextMenu}
			resolveSourceBlob={resolveSourceBlob}
			onCopy={onCopy}
			onAttach={onAttach}
		/>
	);
}
