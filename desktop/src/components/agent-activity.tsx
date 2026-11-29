import { ChevronDownIcon } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { AgentAvatar } from "@/components/agent-avatar";
import { StatusMark } from "@/components/status-mark";
import { type Standing, STANDING_WORD } from "@/standing";

type Calling = { agent: { id: string; color?: string; main?: boolean }; standing: Standing };

/**
 * The other agents that call for something, one line each under the switcher (avatar, name, what it calls for, its
 * mark), the weightiest first, so that a glance tells who needs the owner, who works, whose run failed and who has an
 * answer waiting. A click goes there (`onOpen`). Past `max` lines, one more says how many are left and opens the
 * switcher (`onMore`). Nothing is drawn when no other agent calls for anything. A section of the side bar as shadcn
 * draws a collapsible one: its label folds it. It stands right under the switcher, in the side bar's header, whose
 * inset it shares (`p-0` on the group).
 */
export function AgentActivity({ calling, onOpen, onMore, max = 3 }: { calling: Calling[]; onOpen: (id: string) => void; onMore: () => void; max?: number }) {
	if (!calling.length) return null;
	const shown = calling.length > max + 1 ? calling.slice(0, max) : calling;
	const left = calling.length - shown.length;
	return (
		<Collapsible defaultOpen>
			<SidebarGroup className="p-0" data-agent-activity="">
				<SidebarGroupLabel className="group/label [-webkit-app-region:no-drag]" render={<CollapsibleTrigger />}>
					Other agents
					<ChevronDownIcon className="ml-auto transition-transform group-data-panel-open/label:rotate-180" />
				</SidebarGroupLabel>
				<CollapsibleContent>
					<SidebarGroupContent>
						<SidebarMenu>
							{shown.map(({ agent, standing }) => (
								<SidebarMenuItem key={agent.id} data-activity={agent.id} data-standing={standing} className="[-webkit-app-region:no-drag]">
									<SidebarMenuButton size="sm" onClick={() => onOpen(agent.id)} aria-label={`${agent.id}, ${STANDING_WORD[standing]}`}>
										<AgentAvatar agent={agent} size="sm" className="data-[size=sm]:size-5" />
										<span className="truncate">{agent.id}</span>
										<span className="min-w-0 flex-1 truncate text-muted-foreground">{STANDING_WORD[standing]}</span>
									</SidebarMenuButton>
									<SidebarMenuBadge>
										<StatusMark standing={standing} />
									</SidebarMenuBadge>
								</SidebarMenuItem>
							))}
							{left ? (
								<SidebarMenuItem data-activity-more={left} className="[-webkit-app-region:no-drag]">
									<SidebarMenuButton size="sm" onClick={onMore}>
										<span className="truncate text-muted-foreground">{left} more</span>
									</SidebarMenuButton>
								</SidebarMenuItem>
							) : null}
						</SidebarMenu>
					</SidebarGroupContent>
				</CollapsibleContent>
			</SidebarGroup>
		</Collapsible>
	);
}
