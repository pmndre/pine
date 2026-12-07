import { type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { useResizeObserver } from "usehooks-ts";
import { ChevronsUpDownIcon, PlusIcon, SquareCheckIcon, SquareIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollContent } from "@/components/scroll-content";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentAvatar } from "@/components/agent-avatar";
import { BotsIcon } from "@/components/bots-icon";
import { HoverTooltip } from "@/components/hover-tooltip";
import { StatusMark } from "@/components/status-mark";
import type { Standing } from "@/standing";
import { macKeys, plural } from "@/text";

export type PickerAgent = { id: string; color?: string; main?: boolean; description?: string; model?: string };

const AGENT_LIST_CLASS =
	"min-w-0 *:data-[slot=scroll-area-viewport]:max-h-72 *:data-[slot=scroll-area-viewport]:scroll-fade *:data-[slot=scroll-area-scrollbar]:pointer-events-none *:data-[slot=scroll-area-scrollbar]:opacity-0 *:data-[slot=scroll-area-scrollbar]:transition-opacity *:data-[slot=scroll-area-scrollbar]:data-hovering:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-hovering:opacity-100 *:data-[slot=scroll-area-scrollbar]:data-scrolling:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-scrolling:opacity-100";

/** The key held with a click or Return that adds or takes away an agent instead of picking it alone: ⌘ on a Mac, Ctrl elsewhere. */
const held = (e: { metaKey: boolean; ctrlKey: boolean }) => (macKeys() ? e.metaKey : e.ctrlKey);

/**
 * Searchable single-agent picker reusing the exact same Command + ScrollArea popover as the sidebar's
 * `AgentPicker` (without "All agents" or multi-select toggles), for places like the composer footer bar.
 */
export function AgentSelectPopover({ agents, value, standing, onPick, onNewAgent, trigger, tooltip, side = "top", align = "start" }: { agents: PickerAgent[]; value: string; standing?: (id: string) => Standing | undefined; onPick: (id: string) => void; onNewAgent?: () => void; trigger: ReactElement; tooltip?: ReactNode; side?: "top" | "bottom" | "left" | "right"; align?: "start" | "center" | "end" }) {
	const [open, setOpen] = useState(false);
	const find = useRef<HTMLInputElement>(null);
	const close = () => setOpen(false);
	return (
		<Popover modal open={open} onOpenChange={setOpen}>
			{tooltip ? (
				<HoverTooltip disabled={open}>
					<TooltipTrigger render={<PopoverTrigger render={trigger} />} />
					<TooltipContent>{tooltip}</TooltipContent>
				</HoverTooltip>
			) : (
				<PopoverTrigger render={trigger} />
			)}
			<PopoverContent side={side} align={align} className="w-60 p-0" initialFocus={find} data-agent-menu="">
				<Command>
					<CommandInput ref={find} placeholder="Find an agent" aria-label="Find an agent" />
					<CommandList className="max-h-none">
						<CommandEmpty>No agent found.</CommandEmpty>
						<ScrollArea data-slot="agent-list" className={AGENT_LIST_CLASS}>
							<ScrollContent>
								<CommandGroup heading="Agents">
									{agents.map((a) => (
										<CommandItem key={a.id} value={a.id} data-slot="agent-option" data-agent={a.id} data-checked={a.id === value} onSelect={() => (close(), onPick(a.id))}>
											<AgentAvatar agent={a} size="sm" />
											<span className="min-w-0 flex-1 truncate">{a.id}</span>
											<StatusMark standing={standing?.(a.id)} />
										</CommandItem>
									))}
								</CommandGroup>
							</ScrollContent>
						</ScrollArea>
						{onNewAgent ? (
							<>
								<CommandSeparator alwaysRender />
								<CommandGroup forceMount>
									<CommandItem forceMount value="new agent" data-action="new-agent" onSelect={() => (close(), onNewAgent())}>
										<PlusIcon />
										New agent…
									</CommandItem>
								</CommandGroup>
							</>
						) : null}
					</CommandList>
				</Command>
			</PopoverContent>
		</Popover>
	);
}

/**
 * Which agents the side bar shows (`scope`, none for all of them), and the way to others, as shadcn's sidebar switches
 * teams: shadcn's searchable picker (Popover with Command): "All agents", then every agent in the order given, with
 * what it calls for (`standing`). A click on a row shows that agent alone; its trailing button, a
 * ⌘-click (Ctrl elsewhere) or ⌘Return adds it or takes it away and leaves the picker open; its right click is the
 * agent's own menu (`onMenu`). Under the list, `children`
 * (handed the way to close the picker: `CommandGroup`s whose `CommandItem`s are `forceMount`, so that finding an agent
 * keeps them) and New agent. Put it in a `SidebarMenuItem`. `open` and `onOpenChange` let another part open it ("+N"
 * of the activity row). `onClosed` comes once it is gone, for an action that opens something of its own in its place;
 * such an action sets `returnFocus` to false, so that the focus given back does not take it from that thing.
 */
export function AgentPicker({ agents, scope, standing, onPick, onToggle, onMenu, onNewAgent, onContextMenu, onClosed, returnFocus = true, open, onOpenChange, children }: { agents: PickerAgent[]; scope: string[]; standing: (id: string) => Standing | undefined; onPick: (scope: string[]) => void; onToggle: (id: string) => void; onMenu?: (id: string) => void; onNewAgent: () => void; onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void; onClosed?: () => void; returnFocus?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void; children?: (close: () => void) => ReactNode }) {
	const [own, setOwn] = useState(false);
	const shown = open ?? own;
	const show = (to: boolean) => (onOpenChange ? onOpenChange(to) : setOwn(to));
	const close = () => show(false);
	// The keyboard goes to the field: a word finds an agent, the arrows go through the list.
	const find = useRef<HTMLInputElement>(null);
	const picked = scope.flatMap((id) => agents.find((a) => a.id === id) ?? []);
	const toggleSelected = (e: KeyboardEvent<HTMLDivElement>) => {
		if (e.key !== "Enter" || !held(e)) return;
		const id = e.currentTarget.querySelector("[cmdk-item][aria-selected=true]")?.getAttribute("data-agent");
		if (!id) return;
		e.preventDefault();
		onToggle(id);
	};
	const tip =
		picked.length === 1
			? [picked[0].id, picked[0].description || picked[0].model].filter(Boolean).join(" · ")
			: picked.length > 1
				? `${plural(picked.length, "agent")}: ${picked.map((a) => a.id).join(", ")}`
				: `All agents (${plural(agents.length, "agent")})`;
	return (
		// Modal so Base UI's portal backdrop covers the window's drag regions and iframes, letting any click outside close it.
		<Popover modal open={shown} onOpenChange={show} onOpenChangeComplete={(opened) => !opened && onClosed?.()}>
			<HoverTooltip disabled={shown}>
				<TooltipTrigger render={<PopoverTrigger render={<SidebarMenuButton data-slot="agent-picker" data-scope={scope.join(" ")} className="min-w-0 flex-1" aria-label={`Agents shown: ${picked.length ? picked.map((a) => a.id).join(", ") : "all agents"}. Pick others`} onContextMenu={onContextMenu} />} />}>
					<Shown picked={picked} />
					<ChevronsUpDownIcon className="text-muted-foreground" />
				</TooltipTrigger>
				<TooltipContent side="bottom">{tip}</TooltipContent>
			</HoverTooltip>
			<PopoverContent align="start" className="w-(--anchor-width) min-w-56 p-0" initialFocus={find} finalFocus={returnFocus} data-agent-menu="">
				<Command onKeyDown={toggleSelected}>
					<CommandInput ref={find} placeholder="Find an agent" aria-label="Find an agent" />
					{/* The list is unbounded: the agents scroll inside it, the actions stay under them. */}
					<CommandList className="max-h-none">
						<CommandEmpty>No agent found.</CommandEmpty>
						{/* The agents scroll on their own; the bar shows while the pointer is over it or the list moves, the edges fade. */}
						<ScrollArea data-slot="agent-list" className={AGENT_LIST_CLASS}>
							<ScrollContent>
								<CommandGroup heading="Agents">
									<CommandItem value="all agents" data-slot="agent-option" data-checked={scope.length === 0} onSelect={() => (close(), onPick([]))}>
										<Avatar size="sm"><AvatarFallback><BotsIcon /></AvatarFallback></Avatar>
										<span className="min-w-0 flex-1 truncate">All agents</span>
									</CommandItem>
									{agents.map((a) => <AgentRow key={a.id} agent={a} standing={standing(a.id)} picked={scope.includes(a.id)} onPick={() => (close(), onPick([a.id]))} onToggle={() => onToggle(a.id)} onMenu={onMenu && (() => onMenu(a.id))} />)}
								</CommandGroup>
							</ScrollContent>
						</ScrollArea>
						{children ? (
							<>
								<CommandSeparator alwaysRender />
								{children(close)}
							</>
						) : null}
						<CommandSeparator alwaysRender />
						<CommandGroup forceMount>
							<CommandItem forceMount value="new agent" data-action="new-agent" onSelect={() => (close(), onNewAgent())}>
								<PlusIcon />
								New agent…
							</CommandItem>
						</CommandGroup>
					</CommandList>
				</Command>
			</PopoverContent>
		</Popover>
	);
}

/** What the trigger says: all agents, the one picked, or the several picked, on one line beside the lens's actions. */
function Shown({ picked }: { picked: PickerAgent[] }) {
	if (picked.length === 1) {
		const a = picked[0];
		return (
			<>
				<AgentAvatar agent={a} size="sm" />
				<span data-slot="agent-name" className="min-w-0 flex-1 truncate font-medium">{a.id}</span>
			</>
		);
	}
	if (picked.length > 1) return <PickedGroup picked={picked} />;
	return (
		<>
			<Avatar size="sm"><AvatarFallback><BotsIcon /></AvatarFallback></Avatar>
			<span data-slot="agent-name" className="min-w-0 flex-1 truncate font-medium">All agents</span>
		</>
	);
}

/**
 * Several picked agents as overlapping circles beside their count: every picked agent shows while there is room, and
 * only once space runs out do the excess agents fold into `+X`.
 */
function PickedGroup({ picked }: { picked: PickerAgent[] }) {
	const row = useRef<HTMLSpanElement>(null);
	const label = useRef<HTMLSpanElement>(null);
	const { width } = useResizeObserver({ ref: row as RefObject<HTMLSpanElement> });
	// Re-measure synchronously when the count label's digit count changes (e.g. "9 agents" -> "10 agents").
	const [, setLabelW] = useState(0);
	useLayoutEffect(() => {
		setLabelW(label.current ? Math.ceil(label.current.getBoundingClientRect().width) : 0);
	}, [picked.length]);
	const visible = fittingAvatars(row.current, label.current, width, picked.length);
	const rest = picked.length - visible;
	return (
		<span ref={row} className="flex min-w-0 flex-1 items-center gap-2">
			<AvatarGroup>
				{picked.slice(0, visible).map((a) => <AgentAvatar key={a.id} agent={a} size="sm" />)}
				{rest ? <AvatarGroupCount>{`+${rest}`}</AvatarGroupCount> : null}
			</AvatarGroup>
			<span data-slot="agent-name" className="min-w-0 flex-1 truncate font-medium">
				<span ref={label}>{plural(picked.length, "agent")}</span>
			</span>
		</span>
	);
}

/**
 * How many overlapping avatars fit beside the count label (`"N agents"`) in `row`. Always shows both when two agents
 * are picked (one avatar plus `+1` takes the same width as two avatars), and otherwise shows as many as fit before
 * folding the rest into `+X`.
 */
function fittingAvatars(row: HTMLElement | null, label: HTMLElement | null, width: number | undefined, count: number): number {
	if (count <= 2) return count;
	const group = row?.firstElementChild;
	const first = group?.firstElementChild;
	const second = first?.nextElementSibling;
	if (!row || !label || !width || !(first instanceof HTMLElement) || !(second instanceof HTMLElement)) {
		return Math.min(count, 2);
	}
	const firstRect = first.getBoundingClientRect();
	const avatarW = firstRect.width;
	const step = Math.abs(second.getBoundingClientRect().left - firstRect.left);
	if (!avatarW || step <= 0) return Math.min(count, 2);
	const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
	const labelW = Math.ceil(label.getBoundingClientRect().width);
	const avail = width - labelW - gap;
	if (avatarW + (count - 1) * step <= avail) return count;
	const slots = Math.floor((avail - avatarW) / step) + 1;
	return Math.max(1, Math.min(count - 2, slots - 1));
}

/**
 * An agent in the picker. Its trailing button, a check box (a plus is a new thing everywhere in the side bar, never
 * this), adds it to what the side bar shows or takes it away, without closing the picker: shown where the row is hovered or highlighted, and always on a touch screen, where it takes the place of
 * the stock check. It is no stop of the Tab key, and keeps the keyboard in the field, so that cmdk's keys work on.
 */
function AgentRow({ agent, standing, picked, onPick, onToggle, onMenu }: { agent: PickerAgent; standing?: Standing; picked: boolean; onPick: () => void; onToggle: () => void; onMenu?: () => void }) {
	const [over, setOver] = useState(false);
	const label = picked ? `Stop showing ${agent.id}` : `Show ${agent.id} too`;
	const toggle = (e: MouseEvent) => (e.stopPropagation(), onToggle());
	return (
		<CommandItem
			value={agent.id}
			data-slot="agent-option"
			data-agent={agent.id}
			data-standing={standing}
			data-checked={picked}
			onSelect={onPick}
			// cmdk takes the row's click for itself: with the key held, it is caught on the way down.
			onClickCapture={(e) => held(e) && toggle(e)}
			onContextMenu={onMenu && ((e) => (e.preventDefault(), onMenu()))}
			className="hover:*:[svg]:last:hidden data-selected:*:[svg]:last:hidden pointer-coarse:*:[svg]:last:hidden"
		>
			<AgentAvatar agent={agent} size="sm" />
			<span className="min-w-0 flex-1 truncate">{agent.id}</span>
			<StatusMark standing={standing} />
			<Button
				variant={over ? "outline" : "ghost"}
				size="icon-xs"
				tabIndex={-1}
				aria-label={label}
				data-scope-toggle={agent.id}
				className="hidden group-hover/command-item:inline-flex group-data-selected/command-item:inline-flex pointer-coarse:inline-flex"
				onPointerEnter={() => setOver(true)}
				onPointerLeave={() => setOver(false)}
				onPointerDown={(e) => e.preventDefault()}
				onClick={toggle}
			>
				{picked ? <SquareCheckIcon /> : <SquareIcon />}
			</Button>
		</CommandItem>
	);
}
