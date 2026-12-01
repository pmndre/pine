import { BellIcon, PaletteIcon, PencilLineIcon, SettingsIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ActivityRow } from "@/components/activity-row";
import { AgentAvatar } from "@/components/agent-avatar";
import { AgentColorPicker, AgentNameInput } from "@/components/agent-identity";
import { AgentPicker } from "@/components/agent-picker";
import { FilterMenu } from "@/components/filter-menu";
import { GroupByMenu } from "@/components/group-by-menu";
import { HoverTooltip } from "@/components/hover-tooltip";
import type { Standing } from "@/standing";
import { plural } from "@/text";
import type { AgentInfo } from "../api.ts";
import { defaultGroupBy, FILTER_LABEL, FILTERS, groupByOptions } from "../lenses.ts";
import { store } from "../model.ts";
import { LENS_VIEW } from "./index.tsx";

/** Until when the picker takes the keyboard back after an agent's name was edited (a rename draws it anew). */
let focusPickerUntil = 0;

/** The badge tone on the activity bell when the activity row is hidden, matching ActivityRow's roles. */
const BELL_BADGE: Record<Standing, string> = {
	waits: "bg-destructive text-primary-foreground",
	failed: "bg-destructive text-primary-foreground",
	working: "bg-muted text-foreground",
	unread: "bg-primary text-primary-foreground",
};

/** What every lens has at its top: one row with the agent picker, the activity bell, Filter and Group by, and the activity row under it when open. */
export function LensHeader() {
	const s = store;
	const [picking, setPicking] = useState(false);
	const calling = s.activity();
	return (
		<>
			<AgentScope picking={picking} setPicking={setPicking} calling={calling} />
			{s.activityOpen ? <ActivityRow calling={calling} onOpen={(id) => void s.openCalling(id)} onMore={() => setPicking(true)} /> : null}
		</>
	);
}

/**
 * The agent picker, and beside it the activity bell, Filter and Group by; in Conversations with one agent shown, that
 * agent's actions under its list: Rename (in place of the picker), Color, its settings, Remove.
 */
function AgentScope({ picking, setPicking, calling }: { picking: boolean; setPicking: (open: boolean) => void; calling: Array<{ agent: AgentInfo; standing: Standing }> }) {
	const s = store;
	const { setOpenMobile } = useSidebar();
	const item = useRef<HTMLLIElement>(null);
	const lens = s.lens;
	const view = s.lensViews[lens];
	const { counts, state } = LENS_VIEW[lens];
	const { empty, unfilteredEmpty } = state();
	const group = s.groupBy(lens);
	const sole = lens === "all" ? s.soleAgent() : undefined;
	const [renaming, setRenaming] = useState(false);
	const [coloring, setColoring] = useState(false);
	const [next, setNext] = useState<"rename" | "color">();
	useEffect(() => {
		if (renaming || Date.now() > focusPickerUntil) return;
		if (document.activeElement && document.activeElement !== document.body) return;
		item.current?.querySelector<HTMLElement>("[data-slot=agent-picker]")?.focus();
	});
	const closed = () => {
		if (next === "rename") setRenaming(true);
		if (next === "color") setColoring(true);
		setNext(undefined);
	};
	const pick = (scope: string[]) => {
		setOpenMobile(false);
		s.setScope(scope);
	};
	const top = calling[0]?.standing;
	const bellLabel = !calling.length
		? s.activityOpen ? "Hide agent activity" : "Show agent activity"
		: s.activityOpen
			? `Hide agent activity (${plural(calling.length, "agent")})`
			: `Show agent activity (${plural(calling.length, "agent")})`;
	return (
		<SidebarMenu>
			<SidebarMenuItem ref={item} data-slot="lens-toolbar" className="flex items-center gap-0.5 [-webkit-app-region:no-drag]">
				{sole ? <AgentColorPicker agent={sole} open={coloring} onOpenChange={setColoring} onChange={(c) => void s.colorAgent(sole.id, c)} nativeButton={false} trigger={<span aria-hidden tabIndex={-1} className="pointer-events-none absolute top-1 left-1.5 size-6" />} /> : null}
				{sole && renaming ? (
					<div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 px-1.5">
						<AgentAvatar agent={sole} size="sm" className="data-[size=sm]:size-5" />
						<AgentNameInput id={sole.id} className="h-7" onDone={(to) => ((focusPickerUntil = Date.now() + 3000), setRenaming(false), to && void s.renameAgent(sole.id, to))} />
					</div>
				) : (
					<AgentPicker compact agents={s.agents} scope={s.scope} standing={(id) => s.standing(id)} onPick={pick} onToggle={(id) => s.toggleScope(id)} onNewAgent={() => ((s.newAgent = true), s.touch())} onClosed={closed} returnFocus={!next} open={picking} onOpenChange={setPicking}>
						{sole ? (close) => <AgentActions a={sole} close={close} onAction={setNext} /> : undefined}
					</AgentPicker>
				)}
				<HoverTooltip>
					<TooltipTrigger
						render={
							<SidebarMenuButton
								data-slot="activity-toggle"
								data-state={s.activityOpen ? "open" : "closed"}
								data-standing={top}
								isActive={s.activityOpen && calling.length > 0}
								className={cn("relative w-8 flex-none justify-center px-0 overflow-visible", !calling.length && "opacity-55")}
								aria-label={bellLabel}
								aria-pressed={s.activityOpen}
								onClick={() => s.toggleActivity()}
							/>
						}
					>
						<BellIcon />
						{!s.activityOpen && top ? (
							<span data-slot="activity-badge" className={cn("pointer-events-none absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs leading-none font-semibold tabular-nums ring-2 ring-sidebar", BELL_BADGE[top])}>
								{calling.length}
							</span>
						) : null}
					</TooltipTrigger>
					<TooltipContent>{bellLabel}</TooltipContent>
				</HoverTooltip>
				<FilterMenu options={FILTERS[lens].map((f) => ({ value: f, label: FILTER_LABEL[f] }))} active={view.filters} count={counts} disabled={unfilteredEmpty && view.filters.length === 0} onToggle={(f) => s.toggleLensFilter(f)} onClear={() => s.clearLensFilters()} />
				<GroupByMenu options={groupByOptions(lens, s.scope)} value={group} changed={group !== defaultGroupBy(lens, s.scope)} disabled={empty && group === defaultGroupBy(lens, s.scope)} onChange={(g) => s.setGroupBy(g)} />
			</SidebarMenuItem>
		</SidebarMenu>
	);
}

function AgentActions({ a, close, onAction }: { a: AgentInfo; close: () => void; onAction: (action: "rename" | "color") => void }) {
	const s = store;
	return (
		<CommandGroup forceMount>
			<CommandItem forceMount value="rename" data-agent-action="rename" onSelect={() => (onAction("rename"), close())}><PencilLineIcon />Rename…</CommandItem>
			<CommandItem forceMount value="color" data-agent-action="color" onSelect={() => (onAction("color"), close())}><PaletteIcon />Color…</CommandItem>
			<CommandItem forceMount value="agent settings" data-agent-action="settings" onSelect={() => (close(), s.openSettings("agents", a.id))}><SettingsIcon />Agent settings…</CommandItem>
			{a.main ? null : <CommandItem forceMount value="remove" data-agent-action="remove" className="text-destructive data-selected:text-destructive" onSelect={() => (close(), void s.removeAgent(a.id))}><Trash2Icon />Remove {a.id}…</CommandItem>}
		</CommandGroup>
	);
}
