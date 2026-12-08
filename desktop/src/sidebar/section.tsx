import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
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
import { WideSlot } from "./rows.tsx";

type LensSectionProps = {
	/** Section key within the active lens (`store.sectionOpen`). */
	name: string;
	/** Header label; omit for a flat, uncollapsible section. */
	label?: ReactNode;
	/** What the section's rows call for; shown when folded, or when one waits. */
	standing?: Standing;
	/** True when rendered inside another grouping section: drops the outer `SidebarGroup` padding so edges stay aligned. */
	nested?: boolean;
	/** Section body rows. */
	children: ReactNode;
} & ComponentProps<"div">;

/**
 * A section under a title (a day, Pinned, a kind of automation), the same in every lens and grouping: the stock
 * side-bar group in a collapsible, its label the trigger. Its chevron sits inline after the label so section titles
 * and rows share one flush-left edge (`store.sectionOpen`, by the lens and `name`). Folded, its header shows what its
 * rows call for (`standing`); open, only that one waits, since its rows show the rest. Without a label (one list, one
 * agent's own) it is the group alone, which nothing folds.
 */
export function LensSection({ name, label, standing, nested = false, children, className, ...props }: LensSectionProps) {
	const s = store;
	if (!label) {
		if (nested) return <div data-slot="lens-section" data-section={name} className={cn("flex flex-col gap-1", className)} {...props}>{children}</div>;
		return <SidebarGroup data-slot="lens-section" data-section={name} className={cn("gap-1 pt-0", className)} {...props}>{children}</SidebarGroup>;
	}
	const searching = s.isSearching();
	const open = searching || s.sectionOpen(name);
	const mark = sectionStanding(standing, open);
	const container = nested
		? <div data-slot="lens-section" data-section={name} data-state={open ? "open" : "closed"} className={cn("flex flex-col py-0 data-[state=open]:pb-1", className)} {...props} />
		: <SidebarGroup data-slot="lens-section" data-section={name} data-state={open ? "open" : "closed"} className={cn("py-0 data-[state=open]:pb-3", className)} {...props} />;
	return (
		<Collapsible open={open} onOpenChange={() => !searching && s.toggleSection(name)} render={container}>
			<SidebarGroupLabel render={<CollapsibleTrigger />} className="gap-1.5 text-left hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
				{label}
				{open ? <ChevronDownIcon className="text-faint" /> : <ChevronRightIcon className="text-faint" />}
				{mark ? <StatusMark standing={mark} className="ml-auto" /> : null}
			</SidebarGroupLabel>
			<CollapsibleContent>
				<SidebarGroupContent className={nested ? "flex flex-col gap-0.5 pl-2" : "flex flex-col gap-1"}>
					{nested ? <WideSlot value={false}>{children}</WideSlot> : children}
				</SidebarGroupContent>
			</CollapsibleContent>
		</Collapsible>
	);
}

/** What a section of an agent's is labelled with: its avatar and its id; for what is for all agents, the bots and "All agents". */
export function AgentLabel({ id }: { id: string }) {
	if (id === EVERY) return <><BotsIcon />All agents</>;
	return (
		<>
			<AgentAvatar agent={store.agent(id) ?? { id }} size="xs" />
			<span className="truncate">{id}</span>
		</>
	);
}
