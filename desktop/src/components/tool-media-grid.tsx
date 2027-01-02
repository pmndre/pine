import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { mediaSrcSet } from "../api.ts";
import { HiddenMediaSlide, ImageLightbox } from "../markdown.tsx";
import { type ToolMediaEntry, toolMediaGridCols, toolMediaSummary } from "../tool-media-groups.ts";

/** Maximum visible tile slots before capping with a clickable `+N` overflow tile. */
export const TOOL_MEDIA_GRID_CAP = 8;

const TILE_SIZES_2 = "(max-width: 480px) 46vw, 352px";
const TILE_SIZES_3 = "(max-width: 480px) 46vw, 234px";
const TILE_SIZES_4 = "(max-width: 480px) 46vw, 174px";

function tileSizesFor(count: number): string {
	if (count <= 2) return TILE_SIZES_2;
	if (count === 4 || count >= 7) return TILE_SIZES_4;
	return TILE_SIZES_3;
}

/**
 * Adaptive thumbnail grid for 2+ consecutive tool-returned images.
 * Caps large batches (e.g. extracted video frames) at 8 slots with a `+N` tile while still
 * registering the collapsed tail in the active `LightboxGalleryProvider` for arrow-key scrubbing.
 */
export function ToolMediaGrid({
	images,
	showFooter = true,
	className,
}: {
	images: readonly ToolMediaEntry[];
	showFooter?: boolean;
	className?: string;
}) {
	const [expanded, setExpanded] = useState(false);
	if (!images.length) return null;

	const capped = !expanded && images.length > TOOL_MEDIA_GRID_CAP;
	const visibleCount = capped ? TOOL_MEDIA_GRID_CAP - 1 : images.length;
	const visible = images.slice(0, visibleCount);
	const overflowTile = capped ? images[TOOL_MEDIA_GRID_CAP - 1] : undefined;
	const hiddenTail = capped ? images.slice(TOOL_MEDIA_GRID_CAP - 1) : [];
	const hiddenCount = images.length - visibleCount;
	const tileSizes = tileSizesFor(images.length);
	const overflowSrcSet = overflowTile ? mediaSrcSet(overflowTile.url) : undefined;

	return (
		<div data-slot="tool-media-grid" className={cn("@container flex min-w-0 flex-col gap-1.5", className)}>
			<div className={cn("grid gap-1.5", toolMediaGridCols(images.length))}>
				{visible.map((img, idx) => {
					const alt = img.label || img.name || `Image ${idx + 1}`;
					return (
						<div
							key={img.id ?? `${img.url}:${idx}`}
							data-slot="tool-media-tile"
							className="group/tile relative aspect-16/10 overflow-hidden rounded-md border bg-muted/40 transition-colors hover:border-foreground/30"
						>
							<ImageLightbox
								src={img.url}
								alt={alt}
								ariaLabel={`Enlarge ${alt}`}
								draggable={false}
								sizes={tileSizes}
								triggerClassName="block size-full cursor-zoom-in outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
								imageClassName="block size-full object-cover"
								errorClassName="flex size-full flex-col items-center justify-center gap-1 bg-muted/40 p-2 text-center text-xs text-muted-foreground"
							/>
							{img.label ? (
								<span className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex">
									<span
										title={img.label}
										className="max-w-full truncate rounded-sm border border-border/70 bg-background/85 px-1.5 py-0.5 font-mono text-[10px] leading-tight text-foreground backdrop-blur-xs"
									>
										{img.label}
									</span>
								</span>
							) : null}
						</div>
					);
				})}
				{overflowTile ? (
					<div
						data-slot="tool-media-overflow"
						className="relative aspect-16/10 overflow-hidden rounded-md border bg-muted/40 transition-colors hover:border-foreground/30"
					>
						<img
							src={overflowTile.url}
							srcSet={overflowSrcSet}
							sizes={overflowSrcSet ? tileSizes : undefined}
							loading="lazy"
							alt=""
							aria-hidden="true"
							draggable={false}
							className="block size-full scale-105 object-cover blur-[2px] opacity-45"
						/>
						<button
							type="button"
							aria-label={`Show ${hiddenCount} more images`}
							onClick={() => setExpanded(true)}
							className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-0.5 bg-background/65 text-foreground outline-none transition-colors hover:bg-background/50 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
						>
							<span className="text-base font-semibold tabular-nums leading-tight">+{hiddenCount}</span>
							<span className="text-xs text-muted-foreground">more</span>
						</button>
					</div>
				) : null}
			</div>
			{hiddenTail.map((img, idx) => (
				<HiddenMediaSlide
					key={`hidden:${img.id ?? `${img.url}:${idx}`}`}
					src={img.url}
					alt={img.label || img.name || `Image ${visibleCount + idx + 1}`}
				/>
			))}
			{showFooter ? (
				<div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
					<span className="min-w-0 truncate">{toolMediaSummary(images, capped ? visibleCount : undefined)}</span>
					{images.length > TOOL_MEDIA_GRID_CAP ? (
						<Button
							type="button"
							variant="link"
							size="xs"
							className="h-auto shrink-0 p-0 text-xs font-normal"
							onClick={() => setExpanded((v) => !v)}
						>
							{expanded ? "Show fewer" : `Show all ${images.length}`}
						</Button>
					) : null}
				</div>
			) : null}
		</div>
	);
}
