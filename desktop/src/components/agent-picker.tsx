import { type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { useResizeObserver } from "usehooks-ts";
import { ChevronsUpDownIcon, PlusIcon, SquareCheckIcon, SquareIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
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
 * Which agents the side bar shows (`scope`, none for all of them), or a single agent picked elsewhere
 * (such as the Empty draft avatar): shadcn's Popover with Command. Feature flags toggle the search box
 * (`searchable`), agent activity dots (`showActivity`), multi-select + "All agents" (`multiple`), and
 * the "New agent…" footer (`showNewAgent`) — all default to `true` for the side bar.
 */
export function AgentPicker({
	agents,
	scope,
	standing,
	onPick,
	onToggle,
	onMenu,
	onNewAgent,
	onContextMenu,
	onClosed,
	returnFocus = true,
	open,
	onOpenChange,
	searchable = true,
	showActivity = true,
	multiple = true,
	showNewAgent = true,
	trigger,
	tooltip,
	side,
	align = "start",
	children,
}: {
	agents: PickerAgent[];
	scope: string[];
	standing?: (id: string) => Standing | undefined;
	onPick: (scope: string[]) => void;
	onToggle?: (id: string) => void;
	onMenu?: (id: string) => void;
	onNewAgent?: () => void;
	onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void;
	onClosed?: () => void;
	returnFocus?: boolean;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	searchable?: boolean;
	showActivity?: boolean;
	multiple?: boolean;
	showNewAgent?: boolean;
	trigger?: ReactElement;
	tooltip?: ReactNode;
	side?: "top" | "bottom" | "left" | "right";
	align?: "start" | "center" | "end";
	children?: (close: () => void) => ReactNode;
}) {
	const [own, setOwn] = useState(false);
	const shown = open ?? own;
	const show = (to: boolean) => (onOpenChange ? onOpenChange(to) : setOwn(to));
	const close = () => show(false);
	// When searchable, keyboard goes to the search field; otherwise to the popup list directly.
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
	const defaultTip =
		picked.length === 1
			? [picked[0].id, picked[0].description || picked[0].model].filter(Boolean).join(" · ")
			: picked.length > 1
				? `${plural(picked.length, "agent")}: ${picked.map((a) => a.id).join(", ")}`
				: `All agents (${plural(agents.length, "agent")})`;
	const tip = tooltip ?? defaultTip;
	// Simple single-select list without search/actions: stock DropdownMenu + RadioGroup so margins and row density
	// match Folder and Mode menus (single p-1 inset instead of Command + CommandGroup double p-1).
	if (!searchable && !multiple && !showNewAgent && !children) {
		return (
			<DropdownMenu modal open={shown} onOpenChange={show} onOpenChangeComplete={(opened) => !opened && onClosed?.()}>
				<HoverTooltip disabled={shown}>
					{trigger ? (
						<TooltipTrigger render={<DropdownMenuTrigger render={trigger} />} />
					) : (
						<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuButton data-slot="agent-picker" data-scope={scope.join(" ")} className="min-w-0 flex-1" aria-label={`Agents shown: ${picked.length ? picked.map((a) => a.id).join(", ") : "all agents"}. Pick others`} onContextMenu={onContextMenu} />} />}>
							<Shown picked={picked} />
							<ChevronsUpDownIcon className="text-muted-foreground" />
						</TooltipTrigger>
					)}
					<TooltipContent side={trigger ? undefined : "bottom"}>{tip}</TooltipContent>
				</HoverTooltip>
				<DropdownMenuContent side={side} align={align} className="w-fit max-h-72 min-w-48" data-agent-menu="">
					<DropdownMenuGroup>
						<DropdownMenuLabel>Agents</DropdownMenuLabel>
						<DropdownMenuRadioGroup value={scope[0] ?? ""} onValueChange={(id) => id && onPick([id])}>
							{agents.map((a) => {
								const st = showActivity ? standing?.(a.id) : undefined;
								return (
									<DropdownMenuRadioItem key={a.id} value={a.id} data-slot="agent-option" data-agent={a.id}>
										<AgentAvatar agent={a} size="xs" />
										<span className="min-w-0 flex-1 truncate">{a.id}</span>
										{st ? <StatusMark standing={st} className="shrink-0" /> : null}
									</DropdownMenuRadioItem>
								);
							})}
						</DropdownMenuRadioGroup>
					</DropdownMenuGroup>
				</DropdownMenuContent>
			</DropdownMenu>
		);
	}
	return (
		// Modal so Base UI's portal backdrop covers the window's drag regions and iframes, letting any click outside close it.
		<Popover modal open={shown} onOpenChange={show} onOpenChangeComplete={(opened) => !opened && onClosed?.()}>
			<HoverTooltip disabled={shown}>
				{trigger ? (
					<TooltipTrigger render={<PopoverTrigger render={trigger} />} />
				) : (
					<TooltipTrigger render={<PopoverTrigger render={<SidebarMenuButton data-slot="agent-picker" data-scope={scope.join(" ")} className="min-w-0 flex-1" aria-label={`Agents shown: ${picked.length ? picked.map((a) => a.id).join(", ") : "all agents"}. Pick others`} onContextMenu={onContextMenu} />} />}>
						<Shown picked={picked} />
						<ChevronsUpDownIcon className="text-muted-foreground" />
					</TooltipTrigger>
				)}
				<TooltipContent side={trigger ? undefined : "bottom"}>{tip}</TooltipContent>
			</HoverTooltip>
			<PopoverContent
				ref={popup}
				side={side}
				align={align}
				className={trigger ? "w-56 p-0" : "w-(--anchor-width) min-w-56 p-0"}
				initialFocus={searchable ? find : popup}
				finalFocus={returnFocus}
				data-agent-menu=""
			>
				<Command defaultValue={!searchable ? scope[0] : undefined} onKeyDown={toggleSelected}>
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
											<Avatar size="sm"><AvatarFallback><BotsIcon /></AvatarFallback></Avatar>
											<span className="min-w-0 flex-1 truncate">All agents</span>
										</CommandItem>
									) : null}
									{agents.map((a) => (
										<AgentRow
											key={a.id}
											agent={a}
											standing={showActivity ? standing?.(a.id) : undefined}
											picked={scope.includes(a.id)}
											multiple={multiple}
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
function AgentRow({ agent, standing, picked, multiple, onPick, onToggle, onMenu }: { agent: PickerAgent; standing?: Standing; picked: boolean; multiple: boolean; onPick: () => void; onToggle?: () => void; onMenu?: () => void }) {
	const [over, setOver] = useState(false);
	const label = picked ? `Stop showing ${agent.id}` : `Show ${agent.id} too`;
	const toggle = (e: MouseEvent) => (e.stopPropagation(), onToggle?.());
	return (
		<CommandItem
			value={agent.id}
			data-slot="agent-option"
			data-agent={agent.id}
			data-standing={standing}
			data-checked={picked}
			onSelect={onPick}
			// cmdk takes the row's click for itself: with the key held, it is caught on the way down.
			onClickCapture={onToggle ? (e) => held(e) && toggle(e) : undefined}
			onContextMenu={onMenu && ((e) => (e.preventDefault(), onMenu()))}
			className={multiple && onToggle ? "hover:*:[svg]:last:hidden data-selected:*:[svg]:last:hidden pointer-coarse:*:[svg]:last:hidden" : undefined}
		>
			<AgentAvatar agent={agent} size="sm" />
			<span className="min-w-0 flex-1 truncate">{agent.id}</span>
			{standing ? <StatusMark standing={standing} /> : null}
			{multiple && onToggle ? (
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
			) : null}
		</CommandItem>
	);
}
