import { FolderPlusIcon, MessageSquareIcon, MessageSquarePlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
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

/** Conversations: by time, by agent (each agent's own list, with its groups), or in one list. */
export function AllBody() {
	const s = store;
	if (s.agents.length > 0 && s.conversations.size === 0) return <SidebarGroup className="gap-1 pt-0"><ConversationsSkeleton /></SidebarGroup>;
	const sections = s.conversationSections();
	// One agent's own list needs no header: the picker names the agent.
	const sole = s.soleAgent();
	const view = s.lensViews.all;
	const filtered = view.filters.length > 0;
	const scoped = s.scope.length > 0;
	const openable = sole ?? s.agents.find((a) => a.main) ?? s.agents[0];
	return (
		<div data-slot="lens-list" data-lens="all" className="flex flex-col">
			{sections.length ? null : (
				<LensEmpty
					icon={MessageSquareIcon}
					title="No conversations"
					actions={
						filtered ? (
							<>
								<Button variant="outline" size="sm" data-empty-action="clear-filters" onClick={() => s.clearLensFilters("all")}>Clear filters</Button>
								{scoped ? <Button variant="outline" size="sm" data-empty-action="all-agents" onClick={() => s.setScope([])}>All agents</Button> : null}
							</>
						) : (
							<>
								<Button size="sm" data-empty-action="new-conversation" onClick={() => void s.newConversation(sole?.id)}><MessageSquarePlusIcon data-icon="inline-start" />New conversation</Button>
								{openable ? <Button variant="outline" size="sm" data-empty-action="open-agent" onClick={() => void s.openTab(openable.id, "main")}>Open {openable.id}</Button> : null}
								{scoped && !sole ? <Button variant="outline" size="sm" data-empty-action="all-agents" onClick={() => s.setScope([])}>All agents</Button> : null}
							</>
						)
					}
				>
					{filtered ? "None matches the filters." : sole ? `What you say to ${sole.id} shows here, the newest first.` : "What you say to an agent shows here, the newest first."}
				</LensEmpty>
			)}
			{sections.map((section) => {
				if ("agent" in section) {
					const a = s.agent(section.agent);
					if (!a) return null;
					const sessions = filtered ? [...section.body.head, ...section.body.groups.flatMap((g) => g.rows), ...section.body.rest].map((r) => r.c.session) : undefined;
					return <LensSection key={section.key} name={section.key} label={sole ? undefined : <AgentLabel id={a.id} />} standing={s.standing(a.id, sessions)}><AgentConversations a={a} /></LensSection>;
				}
				return (
					<LensSection key={section.key} name={section.key} label={section.label} standing={s.entriesStanding(section.entries)}>
						<EntryRows label={section.label ? `Conversations, ${section.label.toLowerCase()}` : "Conversations"} entries={section.entries} />
					</LensSection>
				);
			})}
		</div>
	);
}
