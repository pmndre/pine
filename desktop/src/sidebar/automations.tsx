import { ChevronDownIcon, ClockIcon, FolderIcon, type LucideIcon, MailIcon, PlusIcon, RadarIcon, RssIcon, SendIcon, WaypointsIcon, ZapIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarGroup, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { StatusMark } from "@/components/status-mark";
import { api, type Route, type Schedule, type SourceInfo } from "../api.ts";
import { type Automation, automationKey, automationSections, EVERY, KIND_LABEL, subscriber } from "../lenses.ts";
import { store, useModel } from "../model.ts";
import { ago, oneLine, shortAgo, until } from "../text.ts";
import { goTo, LISTS, openThing, routeSaid, whenShort } from "../things.ts";
import { useLoad } from "../use-load.ts";
import { AddMenu, ForAgent } from "./add-menu.tsx";
import { ConversationsSkeleton, EntryRows, INDENT, LensEmpty } from "./rows.tsx";
import { AgentLabel, LensSection } from "./section.tsx";

const SOURCE_ICON: Record<string, LucideIcon> = {
	telegram: SendIcon,
	slack: SendIcon,
	matrix: SendIcon,
	discord: SendIcon,
	zulip: SendIcon,
	mail: MailIcon,
	smtp: MailIcon,
	feed: RssIcon,
	folder: FolderIcon,
	ftp: FolderIcon,
};

/** Last loaded automations snapshot per host/LISTS version, so switching lenses back is instant. */
let cached: { key: string; sources: SourceInfo[]; schedules: Schedule[]; routes: Route[] } | undefined;

const currentAutomations = () => (cached?.key === `${store.service.host ?? ""}:${LISTS.v}` ? cached : undefined);

/** How many automations each filter keeps, from what the list last loaded (the filter menu opens over a loaded list). */
export const automationCounts = () => store.filterCounts("automations", currentAutomations());

/** Whether the Automations lens has nothing to filter or group in the toolbar. */
export function automationsEmpty() {
	const lists = currentAutomations();
	if (!lists) return { empty: true, unfilteredEmpty: true };
	const view = store.lensViews.automations;
	const order = store.scopedAgents().map((a) => a.id);
	const main = store.agents.find((a) => a.main)?.id ?? "main";
	const empty = store.automationSections(lists).sections.length === 0;
	const unfilteredEmpty = view.filters.length === 0 ? empty : automationSections("none", lists, { scope: store.scope, order, filters: [], main }).length === 0;
	return { empty, unfilteredEmpty };
}

function AutomationItems() {
	return (
		<>
			<ForAgent action="source" icon={RadarIcon} label="New source" asks every onPick={(agent) => openThing({ kind: "source", agent })} />
			<ForAgent action="schedule" icon={ClockIcon} label="New schedule" asks every onPick={(agent) => openThing({ kind: "schedule", agent })} />
			<ForAgent action="route" icon={WaypointsIcon} label="New route" asks onPick={(agent) => openThing({ kind: "route", agent })} />
		</>
	);
}

function NewAutomationButton() {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button size="sm" data-empty-action="new-automation" />}>
				<PlusIcon data-icon="inline-start" />
				New automation
				<ChevronDownIcon data-icon="inline-end" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="center" className="w-fit min-w-56">
				<DropdownMenuGroup>
					<AutomationItems />
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function AutomationsNew() {
	return (
		<AddMenu label="New automation">
			<AutomationItems />
		</AddMenu>
	);
}

function AutomationRow({ kind, name, icon: Icon, to, about, trail, failed, inset = 0, onOpen }: { kind: string; name: string; icon: LucideIcon; to?: string; about: string; trail?: string; failed?: boolean; inset?: number; onOpen: () => void }) {
	return (
		<SidebarMenuItem data-automation={kind} data-name={name} className="[-webkit-app-region:no-drag]">
			<SidebarMenuButton className={cn(INDENT[inset], (trail || failed) && "pr-16")} title={about} onClick={onOpen}>
				<Icon className="text-faint" />
				<span className="truncate">{name}</span>
				<span className="min-w-0 flex-1 truncate text-muted-foreground">{to ? `→ ${to}` : null}</span>
			</SidebarMenuButton>
			{failed ? <SidebarMenuBadge><StatusMark standing="failed" /></SidebarMenuBadge> : trail ? <SidebarMenuBadge>{trail}</SidebarMenuBadge> : null}
		</SidebarMenuItem>
	);
}

export function AutomationsBody() {
	const s = store;
	useModel(LISTS);
	const cacheKey = `${s.service.host ?? ""}:${LISTS.v}`;
	const loaded = useLoad(async () => {
		const [sources, schedules, routes] = await Promise.all([api.sources(), api.schedules(), api.routes()]);
		cached = { key: cacheKey, sources, schedules, routes };
		s.touch();
		return cached;
	}, [cacheKey]);
	const data = loaded.data ?? (cached?.key === cacheKey ? cached : undefined);
	if (!data && loaded.loading) return <SidebarGroup className="gap-1 pt-0"><ConversationsSkeleton /></SidebarGroup>;
	const lists = data ?? { sources: [], schedules: [], routes: [] };
	const { sections, woke } = s.automationSections(lists);
	const openSource = (x: SourceInfo) => {
		const find = `[data-find="source:${x.scope}:${x.name}"]`;
		goTo(x.scope === "global" || !s.agent(x.scope) ? { section: "events", find } : { section: "agents", agent: x.scope, find });
	};
	// Under a title (a kind, an agent) a row stands one step in, under the title's words; in the one list it does not.
	const row = (a: Automation, inset: number) => {
		if (a.kind === "source") {
			const x = a.source;
			return <AutomationRow key={automationKey(a)} inset={inset} kind="source" name={x.name} icon={SOURCE_ICON[x.type] ?? RadarIcon} to={x.subscribers.map((who) => (who === EVERY ? who : subscriber(who).agent)).filter((who, i, list) => list.indexOf(who) === i).join(", ")} about={`${x.name} (${x.type})${x.description ? `: ${x.description}` : ""}${x.error ? `. ${x.error}` : x.last ? `. Last reported ${ago(x.last.ts)}` : ". Nothing reported yet"}`} trail={x.last ? shortAgo(x.last.ts) : undefined} failed={Boolean(x.error)} onOpen={() => openSource(x)} />;
		}
		if (a.kind === "schedule") {
			const x = a.schedule;
			return <AutomationRow key={automationKey(a)} inset={inset} kind="schedule" name={x.name} icon={ClockIcon} to={x.scope === "global" ? EVERY : x.scope} about={`${x.name}: ${whenShort(x)}${x.task ? ` · ${oneLine(x.task)}` : ""}`} trail={x.next ? until(x.next) : undefined} onOpen={() => openThing({ kind: "schedule", schedule: x })} />;
		}
		const r = a.route;
		const said = routeSaid(r);
		return <AutomationRow key={automationKey(a)} inset={inset} kind="route" name={r.name} icon={WaypointsIcon} to={r.agent ?? r.run?.agent} about={`when ${said.when}: ${said.then}`} onOpen={() => openThing({ kind: "route", route: r })} />;
	};
	const nothing = !lists.sources.length && !lists.schedules.length && !lists.routes.length;
	const view = s.lensViews.automations;
	const sole = s.soleAgent();
	const filtered = view.filters.length > 0;
	const scoped = s.scope.length > 0;
	return (
		<div data-slot="lens-list" data-lens="automations" className="flex flex-col">
			{nothing ? (
				<LensEmpty icon={ZapIcon} title="Nothing runs by itself" actions={<NewAutomationButton />}>
					Ask an agent to watch something or to do something at a time: “watch ~/Scans”, “every morning at 7, read my mail”.
				</LensEmpty>
			) : sections.length ? null : (
				<LensEmpty
					icon={ZapIcon}
					title="No automations"
					actions={
						filtered ? (
							<>
								<Button variant="outline" size="sm" data-empty-action="clear-filters" onClick={() => s.clearLensFilters("automations")}>Clear filters</Button>
								{scoped ? <Button variant="outline" size="sm" data-empty-action="all-agents" onClick={() => s.setScope([])}>All agents</Button> : null}
							</>
						) : (
							<>
								<NewAutomationButton />
								{scoped ? <Button variant="outline" size="sm" data-empty-action="all-agents" onClick={() => s.setScope([])}>All agents</Button> : null}
							</>
						)
					}
				>
					{filtered ? "No source has an error right now." : sole ? `${sole.id} has no sources, schedules or routes yet.` : "None of the picked agents has sources, schedules or routes yet."}
				</LensEmpty>
			)}
			{sections.map((section) => (
				<LensSection key={section.key} name={section.key} label={section.kind ? KIND_LABEL[section.kind] : section.agent ? <AgentLabel id={section.agent} /> : undefined} standing={section.items.some((a) => a.kind === "source" && Boolean(a.source.error)) ? "failed" : undefined}>
					<SidebarMenu>{section.items.map((a) => row(a, section.kind || section.agent ? 1 : 0))}</SidebarMenu>
				</LensSection>
			))}
			{woke.length ? <LensSection name="woke" label="Recently woke" standing={s.entriesStanding(woke)}><EntryRows label="Conversations that sources, schedules and routes wake" entries={woke} inset={1} /></LensSection> : null}
		</div>
	);
}
