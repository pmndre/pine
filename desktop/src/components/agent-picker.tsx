import { type KeyboardEvent, type MouseEvent, type ReactNode, useRef, useState } from "react";
import { ChevronsUpDownIcon, PlusIcon, SquareCheckIcon, SquareIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollContent } from "@/components/scroll-content";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { AgentAvatar } from "@/components/agent-avatar";
import { BotsIcon } from "@/components/bots-icon";
import { StatusMark } from "@/components/status-mark";
import type { Standing } from "@/standing";
import { macKeys, plural } from "@/text";

type Agent = { id: string; color?: string; main?: boolean; description?: string; model?: string };

/** The key held with a click or Return that adds or takes away an agent instead of picking it alone: ⌘ on a Mac, Ctrl elsewhere. */
const held = (e: { metaKey: boolean; ctrlKey: boolean }) => (macKeys() ? e.metaKey : e.ctrlKey);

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
export function AgentPicker({ agents, scope, standing, onPick, onToggle, onMenu, onNewAgent, onClosed, returnFocus = true, open, onOpenChange, children }: { agents: Agent[]; scope: string[]; standing: (id: string) => Standing | undefined; onPick: (scope: string[]) => void; onToggle: (id: string) => void; onMenu?: (id: string) => void; onNewAgent: () => void; onClosed?: () => void; returnFocus?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void; children?: (close: () => void) => ReactNode }) {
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
	return (
		<Popover open={shown} onOpenChange={show} onOpenChangeComplete={(opened) => !opened && onClosed?.()}>
			<PopoverTrigger render={<SidebarMenuButton size="lg" data-slot="agent-picker" data-scope={scope.join(" ")} aria-label={`Agents shown: ${picked.length ? picked.map((a) => a.id).join(", ") : "all agents"}. Pick others`} />}>
				<Shown agents={agents} picked={picked} />
				<ChevronsUpDownIcon className="text-muted-foreground" />
			</PopoverTrigger>
			<PopoverContent align="start" className="w-(--anchor-width) min-w-56 p-0" initialFocus={find} finalFocus={returnFocus} data-agent-menu="">
				<Command onKeyDown={toggleSelected}>
					<CommandInput ref={find} placeholder="Find an agent" aria-label="Find an agent" />
					{/* The list is unbounded: the agents scroll inside it, the actions stay under them. */}
					<CommandList className="max-h-none">
						<CommandEmpty>No agent found.</CommandEmpty>
						{/* The agents scroll on their own; the bar shows while the pointer is over it or the list moves, the edges fade. */}
						<ScrollArea data-slot="agent-list" className="min-w-0 *:data-[slot=scroll-area-viewport]:max-h-72 *:data-[slot=scroll-area-viewport]:scroll-fade *:data-[slot=scroll-area-scrollbar]:pointer-events-none *:data-[slot=scroll-area-scrollbar]:opacity-0 *:data-[slot=scroll-area-scrollbar]:transition-opacity *:data-[slot=scroll-area-scrollbar]:data-hovering:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-hovering:opacity-100 *:data-[slot=scroll-area-scrollbar]:data-scrolling:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-scrolling:opacity-100">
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

/** What the trigger says: all agents, the one picked, or the several picked. */
function Shown({ agents, picked }: { agents: Agent[]; picked: Agent[] }) {
	if (picked.length === 1) {
		const a = picked[0];
		const about = a.description || a.model;
		return (
			<>
				<AgentAvatar agent={a} />
				<span className="grid min-w-0 flex-1 leading-tight">
					<span data-slot="agent-name" className="truncate font-medium">{a.id}</span>
					{about ? <span className="truncate text-xs text-muted-foreground">{about}</span> : null}
				</span>
			</>
		);
	}
	const several = picked.length > 1;
	return (
		<>
			{several ? (
				<AvatarGroup>
					{picked.slice(0, 3).map((a) => <AgentAvatar key={a.id} agent={a} />)}
					{picked.length > 3 ? <AvatarGroupCount>{`+${picked.length - 3}`}</AvatarGroupCount> : null}
				</AvatarGroup>
			) : (
				<Avatar><AvatarFallback><BotsIcon /></AvatarFallback></Avatar>
			)}
			<span className="grid min-w-0 flex-1 leading-tight">
				<span data-slot="agent-name" className="truncate font-medium">{several ? plural(picked.length, "agent") : "All agents"}</span>
				<span className="truncate text-xs text-muted-foreground">{several ? picked.map((a) => a.id).join(", ") : plural(agents.length, "agent")}</span>
			</span>
		</>
	);
}

/**
 * An agent in the picker. Its trailing button, a check box (a plus is a new thing everywhere in the side bar, never
 * this), adds it to what the side bar shows or takes it away, without closing the picker: shown where the row is hovered or highlighted, and always on a touch screen, where it takes the place of
 * the stock check. It is no stop of the Tab key, and keeps the keyboard in the field, so that cmdk's keys work on.
 */
function AgentRow({ agent, standing, picked, onPick, onToggle, onMenu }: { agent: Agent; standing?: Standing; picked: boolean; onPick: () => void; onToggle: () => void; onMenu?: () => void }) {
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
