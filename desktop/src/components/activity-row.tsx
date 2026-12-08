import { type RefObject, useRef } from "react";
import { useResizeObserver } from "usehooks-ts";
import { AvatarBadge } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentAvatar } from "@/components/agent-avatar";
import { HoverTooltip } from "@/components/hover-tooltip";
import { cn } from "@/lib/utils";
import { type Standing, STANDING_WORD } from "@/standing";

type Calling = { agent: { id: string; color?: string; main?: boolean }; standing: Standing };

/** The corner dot of each standing, in StatusMark's roles. */
const BADGE: Record<Standing, string> = { waits: "bg-destructive", failed: "bg-destructive", working: "bg-muted-foreground", queued: "bg-muted-foreground", unread: "bg-primary" };

/**
 * The agents that call for something, as a line of avatars in the sidebar's top bar, the weightiest first: each with a
 * dot for what it calls for, and a click that goes there (`onOpen`). As many as fit, then "+N", which opens the
 * picker (`onMore`). Nothing is drawn when no agent calls for anything. `noDrag` marks only the avatar buttons as
 * non-draggable so any unused space beside them stays part of the window's drag bar.
 */
export function ActivityRow({ calling, onOpen, onMore, className, noDrag }: { calling: Calling[]; onOpen: (id: string) => void; onMore: () => void; className?: string; noDrag?: boolean }) {
	return calling.length ? <Avatars calling={calling} onOpen={onOpen} onMore={onMore} className={className} noDrag={noDrag} /> : null;
}

/**
 * The line itself, mounted only while someone calls, so that the observer watches the element from its first draw
 * (one on a part that was not drawn yet never sees it come). Until the first measure every avatar is drawn and the
 * line clips them.
 */
function Avatars({ calling, onOpen, onMore, className, noDrag }: { calling: Calling[]; onOpen: (id: string) => void; onMore: () => void; className?: string; noDrag?: boolean }) {
	const line = useRef<HTMLDivElement>(null);
	// usehooks-ts types its ref without the null that useRef starts with.
	const { width } = useResizeObserver({ ref: line as RefObject<HTMLDivElement> });
	const shown = calling.slice(0, fitting(line.current, width, calling.length));
	const left = calling.length - shown.length;
	const itemClass = cn(noDrag && "[-webkit-app-region:no-drag]");
	return (
		<div ref={line} data-slot="activity-row" className={cn("flex min-w-0 items-center gap-0.5 overflow-hidden", className)}>
			{shown.map(({ agent, standing }) => {
				const label = `${agent.id} · ${STANDING_WORD[standing]}`;
				return (
					<HoverTooltip key={agent.id}>
						<TooltipTrigger render={<Button variant="ghost" size="icon-sm" className={itemClass} data-activity={agent.id} data-standing={standing} aria-label={label} onClick={() => onOpen(agent.id)} />}>
							<AgentAvatar agent={agent} size="sm">
								<AvatarBadge className={BADGE[standing]} />
							</AgentAvatar>
						</TooltipTrigger>
						<TooltipContent side="bottom">{label}</TooltipContent>
					</HoverTooltip>
				);
			})}
			{left ? (
				<HoverTooltip>
					<TooltipTrigger render={<Button variant="ghost" size="icon-sm" className={itemClass} data-activity-more={left} aria-label={`${left} more agents`} onClick={onMore} />}>
						<span className="text-muted-foreground tabular-nums">{`+${left}`}</span>
					</TooltipTrigger>
					<TooltipContent side="bottom">{`${left} more agents`}</TooltipContent>
				</HoverTooltip>
			) : null}
		</div>
	);
}

/** How many avatars fit in the line with room left for "+N"; all of them before it was measured. */
function fitting(line: HTMLElement | null, width: number | undefined, count: number): number {
	const first = line?.firstElementChild;
	if (!line || !width || !(first instanceof HTMLElement)) return count;
	const gap = Number.parseFloat(getComputedStyle(line).columnGap) || 0;
	const slot = first.offsetWidth + gap;
	if (count * slot - gap <= width) return count;
	return Math.max(0, Math.floor((width + gap) / slot) - 1);
}
