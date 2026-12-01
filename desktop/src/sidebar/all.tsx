import { PlusIcon } from "lucide-react";
import { SidebarGroup, SidebarMenuButton } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { FilterChips, type LensScope } from "@/components/lens-bar";
import { DAY_LABEL, timeline } from "../lenses.ts";
import { store } from "../model.ts";
import { ConversationsSkeleton, EntryRows, LensEmpty, LensSection } from "./rows.tsx";

type AllChip = "unread" | "working" | "pinned";

const ALL_CHIPS = [
	{ id: "unread", label: "Unread" },
	{ id: "working", label: "Working" },
	{ id: "pinned", label: "Pinned" },
] as const;

export function AllHeader() {
	const s = store;
	const f = s.lensFilters.all;
	const pressed: AllChip[] = [
		...(f.unread ? (["unread"] as const) : []),
		...(f.working ? (["working"] as const) : []),
		...(f.pinned ? (["pinned"] as const) : []),
	];
	const scope: LensScope = {
		every: "All agents",
		label: "Show one agent's conversations",
		value: f.agent,
		options: s.agents.map((a) => ({ value: a.id, label: a.id })),
		onChange: (agent) => s.updateAllFilter({ agent }),
	};
	return (
		<FilterChips
			scope={scope}
			chips={ALL_CHIPS}
			pressed={pressed}
			onChange={(values) => s.updateAllFilter({ unread: values.includes("unread"), working: values.includes("working"), pinned: values.includes("pinned") })}
		/>
	);
}

export function AllAdd() {
	const s = store;
	const agent = s.lensFilters.all.agent;
	const label = agent ? `New conversation with ${agent}` : "New conversation with an agent you pick";
	const converse = async () => {
		const picked = await s.whichAgent("New conversation with", agent);
		if (picked) await s.newConversation(picked);
	};
	return (
		<HoverTooltip>
			<TooltipTrigger render={<SidebarMenuButton data-actions="lens" data-lens-action="conversation" className="w-8 flex-none" aria-label={label} onClick={() => void converse()} />}>
				<PlusIcon />
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</HoverTooltip>
	);
}

export function AllBody() {
	const s = store;
	if (s.agents.length > 0 && s.conversations.size === 0) return <SidebarGroup className="gap-1"><ConversationsSkeleton /></SidebarGroup>;
	const entries = s.allEntries();
	const f = s.lensFilters.all;
	const byState = f.unread || f.working;
	const shown = entries.filter((e) => {
		if (f.agent && e.agent !== f.agent) return false;
		if (f.pinned && !e.c.pinned) return false;
		if (!byState) return true;
		const standing = s.standing(e.agent, [e.c.session]);
		return standing === "working" ? f.working : standing !== undefined && f.unread;
	});
	const { pinned, days } = timeline(shown, Date.now());
	return (
		<div data-slot="lens-list" data-lens="all" className="flex flex-col">
			{shown.length ? null : <LensEmpty title="No conversations">{entries.length ? "None matches the filters above." : "What you say to an agent shows here, the newest first."}</LensEmpty>}
			{pinned.length ? <LensSection name="pinned" label="Pinned"><EntryRows label="Pinned conversations" entries={pinned} /></LensSection> : null}
			{days.map(({ day, entries: rows }) => <LensSection key={day} name={day} label={DAY_LABEL[day]}><EntryRows label={`Conversations, ${DAY_LABEL[day].toLowerCase()}`} entries={rows} /></LensSection>)}
		</div>
	);
}
