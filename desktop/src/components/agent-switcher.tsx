import { type ReactNode, useRef, useState } from "react";
import { ChevronsUpDownIcon, PlusIcon } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { AgentAvatar } from "@/components/agent-avatar";
import { StatusMark } from "@/components/status-mark";
import { type Standing, STANDING_WEIGHT } from "@/standing";

type Agent = { id: string; color?: string; main?: boolean; description?: string; model?: string };

/** Agents in the order the switcher lists them: those that call for the most first, the others in the order given. */
export function byStanding<T extends { id: string }>(agents: T[], standing?: (id: string) => Standing | undefined): T[] {
	const weight = (a: T) => {
		const s = standing?.(a.id);
		return s ? STANDING_WEIGHT[s] : 0;
	};
	return agents.map((a, i) => ({ a, i, w: weight(a) })).sort((x, y) => y.w - x.w || x.i - y.i).map((x) => x.a);
}

/**
 * The agent the side bar shows, and the way to another, as shadcn's sidebar switches teams: the agent's avatar, its
 * name and what it is for. It opens shadcn's searchable picker (Popover with Command): a field to find an agent, every
 * agent with what it calls for (those that call for the most first) in a list that scrolls on its own, and below it,
 * always in reach, the current agent's actions (`children`, handed the way to close the picker: `CommandGroup`s whose
 * `CommandItem`s are `forceMount`, so that finding an agent keeps them) and New agent. Put it in a `SidebarMenuItem`. `open` and `onOpenChange` let another
 * part open it ("N more" under it). `onClosed` comes once it is gone, for an action that opens something of its own in
 * its place; such an action sets `returnFocus` to false, so that the focus given back does not take it from that thing.
 */
export function AgentSwitcher({ agents, current, standing, onSelect, onNewAgent, onClosed, returnFocus = true, open, onOpenChange, children }: { agents: Agent[]; current: Agent; standing?: (id: string) => Standing | undefined; onSelect: (id: string) => void; onNewAgent: () => void; onClosed?: () => void; returnFocus?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void; children?: (close: () => void) => ReactNode }) {
	const about = current.description || current.model;
	const [own, setOwn] = useState(false);
	const shown = open ?? own;
	const show = (to: boolean) => (onOpenChange ? onOpenChange(to) : setOwn(to));
	const close = () => show(false);
	// The keyboard goes to the field: a word finds an agent, the arrows go through the list.
	const find = useRef<HTMLInputElement>(null);
	return (
		<Popover open={shown} onOpenChange={show} onOpenChangeComplete={(opened) => !opened && onClosed?.()}>
			<PopoverTrigger render={<SidebarMenuButton size="lg" data-slot="agent-switcher" data-agent={current.id} aria-label={`${current.id}: switch to another agent`} />}>
				<AgentAvatar agent={current} />
				<span className="grid min-w-0 flex-1 leading-tight">
					<span data-slot="agent-name" className="truncate font-medium">{current.id}</span>
					{about ? <span className="truncate text-xs text-muted-foreground">{about}</span> : null}
				</span>
				<ChevronsUpDownIcon className="text-muted-foreground" />
			</PopoverTrigger>
			<PopoverContent align="start" className="w-(--anchor-width) min-w-56 p-0" initialFocus={find} finalFocus={returnFocus} data-agent-menu="">
				<Command>
					<CommandInput ref={find} placeholder="Find an agent" aria-label="Find an agent" />
					{/* The list is unbounded: the agents scroll inside it, the actions stay under them. */}
					<CommandList className="max-h-none">
						<CommandEmpty>No agent found.</CommandEmpty>
						<CommandGroup heading="Agents">
							{/* The agents scroll on their own; the bar shows while the pointer is over it or the list moves, the edges fade. */}
							<ScrollArea data-slot="agent-list" className="*:data-[slot=scroll-area-viewport]:max-h-72 *:data-[slot=scroll-area-viewport]:scroll-fade *:data-[slot=scroll-area-scrollbar]:opacity-0 *:data-[slot=scroll-area-scrollbar]:transition-opacity *:data-[slot=scroll-area-scrollbar]:data-hovering:opacity-100 *:data-[slot=scroll-area-scrollbar]:data-scrolling:opacity-100">
								{byStanding(agents, standing).map((a) => (
									<CommandItem key={a.id} value={a.id} onSelect={() => (close(), onSelect(a.id))} data-slot="agent-option" data-agent={a.id} data-standing={standing?.(a.id)} data-checked={a.id === current.id} aria-current={a.id === current.id || undefined}>
										<AgentAvatar agent={a} size="sm" />
										<span className="min-w-0 flex-1 truncate">{a.id}</span>
										<StatusMark standing={standing?.(a.id)} />
									</CommandItem>
								))}
							</ScrollArea>
						</CommandGroup>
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
