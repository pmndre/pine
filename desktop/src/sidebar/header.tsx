import { PaletteIcon, PencilLineIcon, SettingsIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { SidebarMenu, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { ActivityRow } from "@/components/activity-row";
import { AgentAvatar } from "@/components/agent-avatar";
import { AgentColorPicker, AgentNameInput } from "@/components/agent-identity";
import { AgentPicker } from "@/components/agent-picker";
import { FilterMenu } from "@/components/filter-menu";
import { GroupByMenu } from "@/components/group-by-menu";
import type { AgentInfo } from "../api.ts";
import { defaultGroupBy, FILTER_LABEL, FILTERS, groupByOptions } from "../lenses.ts";
import { store } from "../model.ts";
import { LENS_VIEW } from "./index.tsx";

/** Until when the picker takes the keyboard back after an agent's name was edited (a rename draws it anew). */
let focusPickerUntil = 0;

/** What every lens has at its top: which agents it shows, the agents that call for something, and its toolbar. */
export function LensHeader() {
	const s = store;
	const [picking, setPicking] = useState(false);
	return (
		<>
			<AgentScope picking={picking} setPicking={setPicking} />
			<ActivityRow calling={s.activity()} onOpen={(id) => void s.openCalling(id)} onMore={() => setPicking(true)} />
			<LensToolbar />
		</>
	);
}

/**
 * The agent picker, and in Conversations with one agent shown, that agent's actions under its list: Rename (in place
 * of the picker), Color, its settings, Remove.
 */
function AgentScope({ picking, setPicking }: { picking: boolean; setPicking: (open: boolean) => void }) {
	const s = store;
	const { setOpenMobile } = useSidebar();
	const item = useRef<HTMLLIElement>(null);
	const sole = s.lens === "all" ? s.soleAgent() : undefined;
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
	return (
		<SidebarMenu>
			<SidebarMenuItem ref={item} className="[-webkit-app-region:no-drag]">
				{sole ? <AgentColorPicker agent={sole} open={coloring} onOpenChange={setColoring} onChange={(c) => void s.colorAgent(sole.id, c)} nativeButton={false} trigger={<span aria-hidden tabIndex={-1} className="pointer-events-none absolute top-2 left-2 size-8" />} /> : null}
				{sole && renaming ? (
					<div className="flex h-12 items-center gap-2 p-2">
						<AgentAvatar agent={sole} />
						<AgentNameInput id={sole.id} className="h-8" onDone={(to) => ((focusPickerUntil = Date.now() + 3000), setRenaming(false), to && void s.renameAgent(sole.id, to))} />
					</div>
				) : (
					<AgentPicker agents={s.agents} scope={s.scope} standing={(id) => s.standing(id)} onPick={pick} onToggle={(id) => s.toggleScope(id)} onNewAgent={() => ((s.newAgent = true), s.touch())} onClosed={closed} returnFocus={!next} open={picking} onOpenChange={setPicking}>
						{sole ? (close) => <AgentActions a={sole} close={close} onAction={setNext} /> : undefined}
					</AgentPicker>
				)}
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

/** The lens's "+" on the left; its filters and its group-by on the right (disabled when there is nothing to filter or group). */
function LensToolbar() {
	const s = store;
	const lens = s.lens;
	const view = s.lensViews[lens];
	const { Add, counts, state } = LENS_VIEW[lens];
	const { empty, unfilteredEmpty } = state();
	const group = s.groupBy(lens);
	return (
		<SidebarMenu>
			<SidebarMenuItem data-slot="lens-toolbar" className="flex items-center justify-between gap-1 [-webkit-app-region:no-drag]">
				<Add />
				<div className="flex items-center gap-1">
					<FilterMenu options={FILTERS[lens].map((f) => ({ value: f, label: FILTER_LABEL[f] }))} active={view.filters} count={counts} disabled={unfilteredEmpty && view.filters.length === 0} onToggle={(f) => s.toggleLensFilter(f)} onClear={() => s.clearLensFilters()} />
					<GroupByMenu options={groupByOptions(lens, s.scope)} value={group} changed={group !== defaultGroupBy(lens, s.scope)} disabled={empty && group === defaultGroupBy(lens, s.scope)} onChange={(g) => s.setGroupBy(g)} />
				</div>
			</SidebarMenuItem>
		</SidebarMenu>
	);
}
