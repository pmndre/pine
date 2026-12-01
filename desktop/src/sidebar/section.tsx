import { ChevronRightIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { SidebarGroup, SidebarGroupContent, SidebarGroupLabel } from "@/components/ui/sidebar";
import { AgentAvatar } from "@/components/agent-avatar";
import { BotsIcon } from "@/components/bots-icon";
import { StatusMark } from "@/components/status-mark";
import type { Standing } from "@/standing";
import { EVERY, sectionStanding } from "../lenses.ts";
import { store } from "../model.ts";

type LensSectionProps = {
	/** Section key within the active lens (`store.sectionOpen`). */
	name: string;
	/** Header label; omit for a flat, uncollapsible section. */
	label?: ReactNode;
	/** What the section's rows call for; shown when folded, or when one waits. */
	standing?: Standing;
	/** Context menu handler on the section header. */
	onLabelMenu?: () => void;
	/** Optional `SidebarGroupAction` rendered beside the header. */
	action?: ReactNode;
	/** Section body rows. */
	children: ReactNode;
} & ComponentProps<"div">;

/**
 * A section of a lens, the same in every lens and mode: the stock side-bar group in a collapsible, its label the
 * trigger with a chevron that turns, open until it is folded (`store.sectionOpen`, by the lens and `name`). Folded,
 * its header shows what its rows call for (`standing`); open, only that one waits, since its rows show the rest.
 * `action` is the section's own button, a `SidebarGroupAction`, shown with the pointer or the keyboard on the section.
 * Without a label (one list, one agent's own) it is the group alone, which nothing folds.
 */
export function LensSection({ name, label, standing, onLabelMenu, action, children, className, ...props }: LensSectionProps) {
	const s = store;
	if (!label) return <SidebarGroup data-slot="lens-section" data-section={name} className={cn("gap-1 pt-0", className)} {...props}>{children}</SidebarGroup>;
	const open = s.sectionOpen(name);
	const mark = sectionStanding(standing, open);
	return (
		<Collapsible
			open={open}
			onOpenChange={() => s.toggleSection(name)}
			render={<SidebarGroup data-slot="lens-section" data-section={name} data-state={open ? "open" : "closed"} className={cn("group/section py-0 *:data-[slot=sidebar-group-action]:top-1.5 data-[state=open]:pb-3", className)} {...props} />}
		>
			<SidebarGroupLabel render={<CollapsibleTrigger />} className={cn("group/section-label gap-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [-webkit-app-region:no-drag]", action && "pr-8")} onContextMenu={onLabelMenu && ((e) => (e.preventDefault(), onLabelMenu()))}>
				{label}
				{mark ? <StatusMark standing={mark} className="ml-auto" /> : null}
				<ChevronRightIcon className={cn(!mark && "ml-auto", "transition-transform group-data-panel-open/section-label:rotate-90")} />
			</SidebarGroupLabel>
			{action}
			<CollapsibleContent>
				<SidebarGroupContent className="flex flex-col gap-1">{children}</SidebarGroupContent>
			</CollapsibleContent>
		</Collapsible>
	);
}

/** What a section of an agent's is labelled with: its avatar and its id; for what is for all agents, the bots and "All agents". */
export function AgentLabel({ id }: { id: string }) {
	if (id === EVERY) return <><BotsIcon />All agents</>;
	return (
		<>
			<AgentAvatar agent={store.agent(id) ?? { id }} size="sm" className="data-[size=sm]:size-4" />
			<span className="truncate">{id}</span>
		</>
	);
}

/** How a section's own button shows: with the pointer or the keyboard on the section, and always where there is no hover. */
export const SHOW_ON_SECTION = "md:opacity-0 group-hover/section:opacity-100 group-focus-within/section:opacity-100 aria-expanded:opacity-100";
