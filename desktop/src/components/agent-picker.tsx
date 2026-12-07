import { type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode, useRef, useState } from "react";
import { ChevronsUpDownIcon, PlusIcon } from "lucide-react";
import { AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SCROLL_LIST_CLASS, ScrollContent } from "@/components/scroll-content";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentAvatar } from "@/components/agent-avatar";
import { BotsIcon } from "@/components/bots-icon";
import { HoverTooltip } from "@/components/hover-tooltip";
import { StatusMark } from "@/components/status-mark";
import { cn } from "@/lib/utils";
import type { Standing } from "@/standing";
import { macKeys, plural } from "@/text";

export type PickerAgent = { id: string; color?: string; main?: boolean; description?: string; model?: string };

const AGENT_LIST_CLASS = cn(SCROLL_LIST_CLASS, "*:data-[slot=scroll-area-viewport]:max-h-72");

/** The key held with a click or Return that adds or takes away an agent instead of picking it alone: ⌘ on a Mac, Ctrl elsewhere. */
const held = (e: { metaKey: boolean; ctrlKey: boolean }) => (macKeys() ? e.metaKey : e.ctrlKey);

/**
 * Which agents the side bar shows (`scope`, none for all of them), in the sidebar's top bar, or a single agent picked
 * elsewhere (such as the Empty draft welcome card). One mutualized `Popover > Command` for every caller; feature flags
 * toggle search (`searchable`), activity dots (`showActivity`), multi-select + "All agents" (`multiple`), and the
 * "New agent…" footer (`showNewAgent`) — all default to `true` for the side bar. `noDrag` marks only the default
 * trigger button as non-draggable so the surrounding top bar stays draggable.
 */
export function AgentPicker({ agents, scope, standing, onPick, onToggle, onMenu, onNewAgent, onContextMenu, onClosed, returnFocus = true, open, onOpenChange, searchable = true, showActivity = true, multiple = true, showNewAgent = true, noDrag, disabled, className, trigger, tooltip, side, align = "start", children }: { agents: PickerAgent[]; scope: string[]; standing?: (id: string) => Standing | undefined; onPick: (scope: string[]) => void; onToggle?: (id: string) => void; onMenu?: (id: string) => void; onNewAgent?: () => void; onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void; onClosed?: () => void; returnFocus?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void; searchable?: boolean; showActivity?: boolean; multiple?: boolean; showNewAgent?: boolean; noDrag?: boolean; disabled?: boolean; className?: string; trigger?: ReactElement; tooltip?: ReactNode; side?: "top" | "bottom" | "left" | "right"; align?: "start" | "center" | "end"; children?: (close: () => void) => ReactNode }) {
	const [own, setOwn] = useState(false);
	const shown = open ?? own;
	const show = (to: boolean) => (onOpenChange ? onOpenChange(to) : setOwn(to));
	const close = () => show(false);
	const find = useRef<HTMLInputElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	const picked = scope.flatMap((id) => agents.find((a) => a.id === id) ?? []);
	const toggleSelected = (e: KeyboardEvent<HTMLDivElement>) => {
		if (!multiple || !onToggle || e.key !== "Enter" || !held(e)) return;
		const id = e.currentTarget.querySelector("[cmdk-item][aria-selected=true]")?.getAttribute("data-agent");
		if (!id) return;
		e.preventDefault();
		onToggle(id);
	};
	const tip =
		tooltip ??
		(picked.length === 1
			? [picked[0].id, picked[0].description || picked[0].model].filter(Boolean).join(" · ")
			: picked.length > 1
				? `${plural(picked.length, "agent")}: ${picked.map((a) => a.id).join(", ")}`
				: `All agents (${plural(agents.length, "agent")})`);
	const defaultTrigger = (
		<Button variant="ghost" size="xs" disabled={disabled} data-slot="agent-picker" data-scope={scope.join(" ")} className={cn("min-w-0 shrink justify-start px-1.5", noDrag && "[-webkit-app-region:no-drag]", className)} aria-label={`Agents shown: ${picked.length ? picked.map((a) => a.id).join(", ") : "all agents"}. Pick others`} onContextMenu={onContextMenu}>
			<Shown picked={picked} />
			<ChevronsUpDownIcon data-icon="inline-end" className="text-muted-foreground" />
		</Button>
	);
	return (
		// Modal so Base UI's portal backdrop covers the window's drag regions and iframes, letting any click outside close it.
		<Popover modal open={shown} onOpenChange={show} onOpenChangeComplete={(opened) => !opened && onClosed?.()}>
			<HoverTooltip disabled={shown}>
				<TooltipTrigger render={<PopoverTrigger render={trigger ?? defaultTrigger} />} />
				<TooltipContent side={trigger ? undefined : "bottom"}>{tip}</TooltipContent>
			</HoverTooltip>
			<PopoverContent
				ref={popup}
				side={side}
				align={align}
				className={trigger ? "w-52 p-0" : "w-(--anchor-width) min-w-56 p-0"}
				initialFocus={searchable ? find : popup}
				finalFocus={returnFocus}
				data-agent-menu=""
			>
				<Command className="p-0" loop defaultValue={!searchable ? scope[0] : undefined} onKeyDown={toggleSelected}>
					{searchable ? <CommandInput ref={find} placeholder="Find an agent" aria-label="Find an agent" /> : null}
					{/* The list is unbounded: the agents scroll inside it, the actions stay under them. */}
					<CommandList className="max-h-none">
						{searchable ? <CommandEmpty>No agent found.</CommandEmpty> : null}
						{/* The agents scroll on their own; the bar shows while the pointer is over it or the list moves, the edges fade. */}
						<ScrollArea data-slot="agent-list" className={AGENT_LIST_CLASS}>
							<ScrollContent>
								<CommandGroup heading="Agents">
									{multiple ? (
										<CommandItem value="all agents" data-slot="agent-option" data-checked={scope.length === 0} onSelect={() => (close(), onPick([]))}>
											<BotsIcon />
											<span className="min-w-0 flex-1 truncate">All agents</span>
										</CommandItem>
									) : null}
									{agents.map((a) => (
										<AgentRow
											key={a.id}
											agent={a}
											standing={showActivity ? standing?.(a.id) : undefined}
											picked={scope.includes(a.id)}
											onPick={() => (close(), onPick([a.id]))}
											onToggle={multiple && onToggle ? () => onToggle(a.id) : undefined}
											onMenu={onMenu && (() => onMenu(a.id))}
										/>
									))}
								</CommandGroup>
							</ScrollContent>
						</ScrollArea>
						{children ? (
							<>
								<CommandSeparator alwaysRender />
								{children(close)}
							</>
						) : null}
						{showNewAgent && onNewAgent ? (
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
						{multiple && onToggle && agents.length > 1 ? (
							<>
								<CommandSeparator alwaysRender />
								<div className="px-3 py-2 text-xs text-muted-foreground">{macKeys() ? "⌘-click to combine" : "Ctrl-click to combine"}</div>
							</>
						) : null}
					</CommandList>
				</Command>
			</PopoverContent>
		</Popover>
	);
}

/** What the trigger says: all agents, the one picked, or the several picked (at most two overlapping circles so the top bar keeps drag room). */
function Shown({ picked }: { picked: PickerAgent[] }) {
	if (picked.length === 1) {
		const a = picked[0];
		return (
			<>
				<span data-icon="inline-start" className="flex shrink-0 items-center">
					<AgentAvatar agent={a} size="xs" />
				</span>
				<span data-slot="agent-name" className="min-w-0 truncate font-medium">{a.id}</span>
			</>
		);
	}
	if (picked.length > 1) {
		const shown = picked.length === 2 ? picked : picked.slice(0, 1);
		const rest = picked.length - shown.length;
		return (
			<>
				<AvatarGroup data-icon="inline-start" className="shrink-0">
					{shown.map((a) => <AgentAvatar key={a.id} agent={a} size="sm" />)}
					{rest ? <AvatarGroupCount>{`+${rest}`}</AvatarGroupCount> : null}
				</AvatarGroup>
				<span data-slot="agent-name" className="min-w-0 truncate font-medium">{plural(picked.length, "agent")}</span>
			</>
		);
	}
	return <span data-slot="agent-name" className="min-w-0 truncate font-medium">All agents</span>;
}

/**
 * An agent in the picker: clicking selects it alone and closes the picker; ⌘-click (Ctrl elsewhere)
 * or ⌘Return toggles it in the multi-agent scope while keeping the picker open, matching ViewMenu.
 */
function AgentRow({ agent, standing, picked, onPick, onToggle, onMenu }: { agent: PickerAgent; standing?: Standing; picked: boolean; onPick: () => void; onToggle?: () => void; onMenu?: () => void }) {
	return (
		<CommandItem
			value={agent.id}
			data-slot="agent-option"
			data-agent={agent.id}
			data-standing={standing}
			data-checked={picked}
			onSelect={onPick}
			// cmdk takes the row's click for itself: with the key held, it is caught on the way down.
			onClickCapture={onToggle ? (e) => held(e) && (e.stopPropagation(), onToggle()) : undefined}
			onContextMenu={onMenu && ((e) => (e.preventDefault(), onMenu()))}
		>
			<AgentAvatar agent={agent} size="xs" />
			<span className="min-w-0 flex-1 truncate">{agent.id}</span>
			{standing ? <StatusMark standing={standing} /> : null}
		</CommandItem>
	);
}
