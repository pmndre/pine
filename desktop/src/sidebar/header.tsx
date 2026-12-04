import { FolderPlusIcon, PaletteIcon, PencilLineIcon, SettingsIcon, StarIcon, StarOffIcon, Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ActivityRow } from "@/components/activity-row";
import { AgentAvatar } from "@/components/agent-avatar";
import { AgentAvatarPicker, AgentNameInput } from "@/components/agent-identity";
import { AgentPicker } from "@/components/agent-picker";
import { HoverTooltip } from "@/components/hover-tooltip";
import { contextMenu } from "@/components/page-menu";
import { ViewMenu } from "@/components/view-menu";
import type { AgentInfo } from "../api.ts";
import { FILTER_LABEL, FILTERS, groupByOptions, SORT_BY, SORT_LABEL } from "../lenses.ts";
import { store } from "../model.ts";
import { type AgentEdit, agentItems, agentMenu, agentPicked } from "./agent-menu.ts";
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
			{s.selected.size ? <SelectionBar /> : <LensToolbar />}
		</>
	);
}

/**
 * The agent picker. While it shows one agent alone it is that agent's line: its right click is the agent's menu
 * (`agentItems`), and the picker's list has the agent's own actions under the agents. A right click on any agent in
 * the list is that agent's menu too. An agent that has no line of its own in the list below (`agentLineShown`) is
 * renamed here, in place of the picker, and its color opens here.
 */
function AgentScope({ picking, setPicking }: { picking: boolean; setPicking: (open: boolean) => void }) {
	const s = store;
	const { setOpenMobile } = useSidebar();
	const item = useRef<HTMLLIElement>(null);
	const sole = s.soleAgent();
	const edit = s.editingAgent && !s.agentLineShown(s.editingAgent.id) ? s.editingAgent : undefined;
	const edited = edit ? s.agent(edit.id) : undefined;
	const renaming = edited && edit?.what === "rename";
	// What was picked from the open picker waits until the picker is gone, so that the focus it gives back does not take the field's.
	const [next, setNext] = useState<{ id: string; what: AgentEdit }>();
	const open = useRef(picking);
	open.current = picking;
	useEffect(() => {
		if (renaming || Date.now() > focusPickerUntil) return;
		if (document.activeElement && document.activeElement !== document.body) return;
		item.current?.querySelector<HTMLElement>("[data-slot=agent-picker]")?.focus();
	});
	const closed = () => {
		if (next) s.editAgent(next.id, next.what);
		setNext(undefined);
	};
	const later = (id: string, what: AgentEdit) => {
		// The picker may be gone already (a menu drawn by the page closes it): then there is nothing to wait for.
		if (!open.current) return s.editAgent(id, what);
		setNext({ id, what });
		setPicking(false);
	};
	const rowMenu = async (id: string) => {
		const a = s.agent(id);
		if (!a) return;
		const picked = await contextMenu(agentItems(a));
		if (!picked) return;
		if (picked === "rename" || picked === "color") return later(id, picked);
		setPicking(false);
		await agentPicked(a, picked);
	};
	const pick = (scope: string[]) => {
		setOpenMobile(false);
		s.setScope(scope);
	};
	return (
		<SidebarMenu>
			<SidebarMenuItem ref={item} className="[-webkit-app-region:no-drag]" onContextMenu={sole && !renaming ? (e) => (e.preventDefault(), void agentMenu(sole)) : undefined}>
				{edited && edit?.what === "color" ? <AgentAvatarPicker agent={edited} open onOpenChange={(now) => now || s.doneEditingAgent()} onChange={(c) => void s.colorAgent(edited.id, c)} onInitials={(i) => void s.initialsAgent(edited.id, i)} nativeButton={false} trigger={<span aria-hidden tabIndex={-1} className="pointer-events-none absolute top-2 left-2 size-8" />} /> : null}
				{edited && renaming ? (
					<div className="flex h-12 items-center gap-2 p-2">
						<AgentAvatar agent={edited} />
						<AgentNameInput id={edited.id} className="h-8" onDone={(to) => ((focusPickerUntil = Date.now() + 3000), s.doneEditingAgent(), to && void s.renameAgent(edited.id, to))} />
					</div>
				) : (
					<AgentPicker agents={s.agents} scope={s.scope} standing={(id) => s.standing(id)} onPick={pick} onToggle={(id) => s.toggleScope(id)} onMenu={(id) => void rowMenu(id)} onNewAgent={() => ((s.newAgent = true), s.touch())} onClosed={closed} returnFocus={!next} open={picking} onOpenChange={setPicking}>
						{sole ? (close) => <AgentActions a={sole} close={close} onEdit={(what) => later(sole.id, what)} /> : undefined}
					</AgentPicker>
				)}
			</SidebarMenuItem>
		</SidebarMenu>
	);
}

/** The one agent shown, in the picker's list: what its menu has that the toolbar does not. */
function AgentActions({ a, close, onEdit }: { a: AgentInfo; close: () => void; onEdit: (what: AgentEdit) => void }) {
	const s = store;
	return (
		<CommandGroup forceMount heading={a.id}>
			<CommandItem forceMount value="new group" data-agent-action="group" onSelect={() => (close(), void s.newGroup(a.id))}><FolderPlusIcon />New group…</CommandItem>
			<CommandItem forceMount value="rename" data-agent-action="rename" onSelect={() => onEdit("rename")}><PencilLineIcon />Rename…</CommandItem>
			<CommandItem forceMount value="color" data-agent-action="color" onSelect={() => onEdit("color")}><PaletteIcon />Avatar…</CommandItem>
			<CommandItem forceMount value="agent settings" data-agent-action="settings" onSelect={() => (close(), s.openSettings("agents", a.id))}><SettingsIcon />Agent settings…</CommandItem>
			{a.main ? null : <CommandItem forceMount value="remove" data-agent-action="remove" className="text-destructive data-selected:text-destructive" onSelect={() => (close(), void s.removeAgent(a.id))}><Trash2Icon />Remove {a.id}…</CommandItem>}
		</CommandGroup>
	);
}

/**
 * While conversations are selected (a click with ⌘ or Shift, or Select in a row's menu), the toolbar's place says how
 * many and has what is done to all of them: pin, remove, and the way out (also Escape). Moving them is a drag, or
 * Move to Group in the menu of any selected row.
 */
function SelectionBar() {
	const s = store;
	const entries = s.selectedEntries();
	const unpin = entries.length > 0 && entries.every((e) => e.c.pinned);
	useEffect(() => {
		const key = (e: KeyboardEvent) => {
			// Escape belongs to whatever is open over the page first: a menu, a dialog, a field being typed in.
			if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=menu][data-open],[role=dialog][data-open],[role=alertdialog][data-open]")) return;
			if ((e.target as Element | null)?.closest?.("input,textarea,[contenteditable=true]")) return;
			s.clearSelection();
		};
		document.addEventListener("keydown", key);
		return () => document.removeEventListener("keydown", key);
	}, [s]);
	return (
		<SidebarMenu>
			<SidebarMenuItem data-slot="selection-bar" className="flex items-center gap-1 [-webkit-app-region:no-drag]">
				<span data-slot="selection-count" className="min-w-0 flex-1 truncate px-2 font-medium">{`${entries.length} selected`}</span>
				<HoverTooltip>
					<TooltipTrigger render={<SidebarMenuButton data-selection-action="pin" className="w-8 flex-none" aria-label={unpin ? "Unpin the selected conversations" : "Pin the selected conversations"} onClick={() => void s.pinSelected()} />}>{unpin ? <StarOffIcon /> : <StarIcon />}</TooltipTrigger>
					<TooltipContent>{unpin ? "Unpin them" : "Pin them"}</TooltipContent>
				</HoverTooltip>
				<HoverTooltip>
					<TooltipTrigger render={<SidebarMenuButton data-selection-action="remove" className="w-8 flex-none" aria-label="Remove the selected conversations permanently" onClick={() => void s.removeSelected()} />}><Trash2Icon /></TooltipTrigger>
					<TooltipContent>Remove them permanently…</TooltipContent>
				</HoverTooltip>
				<HoverTooltip>
					<TooltipTrigger render={<SidebarMenuButton data-selection-action="clear" className="w-8 flex-none" aria-label="Clear the selection" onClick={() => s.clearSelection()} />}><XIcon /></TooltipTrigger>
					<TooltipContent>Clear the selection<Kbd>esc</Kbd></TooltipContent>
				</HoverTooltip>
			</SidebarMenuItem>
		</SidebarMenu>
	);
}

/** What the lens starts, with its name, on the left; how its list is grouped, ordered and filtered, in one menu, on the right. */
function LensToolbar() {
	const s = store;
	const lens = s.lens;
	const view = s.lensView(lens);
	const { New, counts, state } = LENS_VIEW[lens];
	const { empty, unfilteredEmpty } = state();
	const atDefault = s.viewAtDefault(lens);
	const sort = s.sort();
	return (
		<SidebarMenu>
			<SidebarMenuItem data-slot="lens-toolbar" className="flex items-center gap-1 [-webkit-app-region:no-drag]">
				<New />
				<ViewMenu
					groups={groupByOptions(lens, s.scope)}
					group={s.groupBy(lens)}
					onGroup={(g) => s.setGroupBy(g)}
					// One order for the conversations, in every grouping; the automations have their own.
					sort={lens === "all" ? { options: SORT_BY.filter((by) => by !== "custom" || s.groupBy(lens) === "agent").map((by) => ({ value: by, label: SORT_LABEL[by] })), by: sort.by, up: sort.up, ways: sort.by !== "custom", onBy: (by) => s.setSort({ by }), onUp: (up) => s.setSort({ up }) } : undefined}
					filters={FILTERS[lens].map((f) => ({ value: f, label: FILTER_LABEL[f] }))}
					active={view.filters}
					count={counts}
					onToggle={(f) => s.toggleLensFilter(f)}
					atDefault={atDefault}
					onReset={() => s.resetView()}
					disabled={empty && unfilteredEmpty && atDefault}
				/>
			</SidebarMenuItem>
		</SidebarMenu>
	);
}
