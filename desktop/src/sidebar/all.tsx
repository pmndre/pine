import { FolderPlusIcon, MessageSquarePlusIcon } from "lucide-react";
import { SidebarGroup } from "@/components/ui/sidebar";
import { store } from "../model.ts";
import { AddMenu, ForAgent } from "./add-menu.tsx";
import { AgentConversations } from "./agents.tsx";
import { ConversationsSkeleton, EntryRows, LensEmpty } from "./rows.tsx";
import { AgentLabel, LensSection } from "./section.tsx";

export function AllAdd() {
	const s = store;
	return (
		<AddMenu label="New conversation or group">
			<ForAgent action="conversation" icon={MessageSquarePlusIcon} label="New conversation with" onPick={(agent) => void s.newConversation(agent)} />
			<ForAgent action="group" icon={FolderPlusIcon} label="New Group" asks bare onPick={(agent) => agent && void s.newGroup(agent)} />
		</AddMenu>
	);
}

/** Conversations: by agent (each agent's own list, with its groups), by time, or in one list. */
export function AllBody() {
	const s = store;
	if (s.agents.length > 0 && s.conversations.size === 0) return <SidebarGroup className="gap-1 pt-0"><ConversationsSkeleton /></SidebarGroup>;
	const sections = s.conversationSections();
	// One agent's own list needs no header: the picker names the agent.
	const sole = Boolean(s.soleAgent());
	return (
		<div data-slot="lens-list" data-lens="all" className="flex flex-col">
			{sections.length ? null : <LensEmpty title="No conversations">{s.lensViews.all.filters.length ? "None matches the filters." : "What you say to an agent shows here, the newest first."}</LensEmpty>}
			{sections.map((section) => {
				if ("agent" in section) {
					const a = s.agent(section.agent);
					return a ? <LensSection key={section.key} name={section.key} label={sole ? undefined : <AgentLabel id={a.id} />}><AgentConversations a={a} /></LensSection> : null;
				}
				return (
					<LensSection key={section.key} name={section.key} label={section.label}>
						<EntryRows label={section.label ? `Conversations, ${section.label.toLowerCase()}` : "Conversations"} entries={section.entries} />
					</LensSection>
				);
			})}
		</div>
	);
}
