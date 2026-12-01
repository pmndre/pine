import { ClockIcon, FolderIcon, type LucideIcon, MailIcon, PlusIcon, RadarIcon, RssIcon, SendIcon, WaypointsIcon } from "lucide-react";
import { cn } from "cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarGroup, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { ChoiceChips } from "@/components/lens-bar";
import { StatusMark } from "@/components/status-mark";
import { api, type Route, type Schedule, type SourceInfo } from "../api.ts";
import { type AutomationKind, type Target, woken } from "../lenses.ts";
import { store, useModel } from "../model.ts";
import { ago, oneLine, until } from "../text.ts";
import { goTo, LISTS, openThing, routeSaid, subscriber, whenShort } from "../things.ts";
import { useLoad } from "../use-load.ts";
import { ConversationsSkeleton, EntryRows, LensEmpty, LensSection } from "./rows.tsx";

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

const KIND_CHIPS: ReadonlyArray<{ id: AutomationKind; label: string }> = [
	{ id: "all", label: "All" },
	{ id: "sources", label: "Sources" },
	{ id: "schedules", label: "Schedules" },
	{ id: "routes", label: "Routes" },
];

const WOKEN_SHOWN = 5;

/** Last loaded automations snapshot per host/LISTS version, so switching lenses back is instant. */
let cached: { key: string; sources: SourceInfo[]; schedules: Schedule[]; routes: Route[] } | undefined;

export function AutomationsHeader() {
	const s = store;
	return <ChoiceChips chips={KIND_CHIPS} value={s.lensFilters.automations.kind} onChange={(kind) => s.setAutomationsKind(kind)} />;
}

export function AutomationsAdd() {
	const label = "New source, schedule or route";
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuButton data-actions="lens" className="w-8 flex-none aria-expanded:bg-sidebar-accent" aria-label={label} />} />}>
					<PlusIcon />
				</TooltipTrigger>
				<TooltipContent>{label}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="start" className="w-fit min-w-56">
				<DropdownMenuGroup>
					<DropdownMenuItem data-lens-action="source" onClick={() => openThing({ kind: "source" })}><RadarIcon />New source…</DropdownMenuItem>
					<DropdownMenuItem data-lens-action="schedule" onClick={() => openThing({ kind: "schedule" })}><ClockIcon />New schedule…</DropdownMenuItem>
					<DropdownMenuItem data-lens-action="route" onClick={() => openThing({ kind: "route" })}><WaypointsIcon />New route…</DropdownMenuItem>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function AutomationRow({ kind, name, icon: Icon, to, about, trail, failed, onOpen }: { kind: string; name: string; icon: LucideIcon; to?: string; about: string; trail?: string; failed?: boolean; onOpen: () => void }) {
	return (
		<SidebarMenuItem data-automation={kind} data-name={name} className="[-webkit-app-region:no-drag]">
			<SidebarMenuButton className={cn((trail || failed) && "pr-16")} title={about} onClick={onOpen}>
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
		return cached;
	}, [cacheKey]);
	const data = loaded.data ?? (cached?.key === cacheKey ? cached : undefined);
	if (!data && loaded.loading) return <SidebarGroup className="gap-1"><ConversationsSkeleton /></SidebarGroup>;
	const heard = data?.sources ?? [];
	const timed = data?.schedules ?? [];
	const ruled = data?.routes ?? [];
	const kind = s.lensFilters.automations.kind;
	const shows = (k: Exclude<AutomationKind, "all">) => kind === "all" || kind === k;
	const targets: Target[] = [
		...heard.flatMap((x) => x.subscribers.filter((who) => who !== "all agents").map(subscriber)),
		...timed.flatMap((x) => (x.scope === "global" ? s.agents.map((a) => ({ agent: a.id, session: "main" })) : [{ agent: x.scope, session: x.session ?? "main" }])),
		...ruled.flatMap((r) => (r.agent ? [{ agent: r.agent, session: r.session ?? "main" }] : [])),
	];
	const woke = kind === "all" ? woken(targets, s.allEntries()).slice(0, WOKEN_SHOWN) : [];
	const openSource = (x: SourceInfo) => {
		const find = `[data-find="source:${x.scope}:${x.name}"]`;
		goTo(x.scope === "global" || !s.agent(x.scope) ? { section: "events", find } : { section: "agents", agent: x.scope, find });
	};
	const nothing = !heard.length && !timed.length && !ruled.length;
	return (
		<div data-slot="lens-list" data-lens="automations" className="flex flex-col">
			{nothing ? <LensEmpty title="Nothing runs by itself">Add one above, or ask an agent to watch something or to do something at a time: “watch ~/Scans”, “every morning at 7, read my mail”.</LensEmpty> : null}
			{shows("sources") && heard.length ? (
				<LensSection name="sources" label="Sources" count={heard.length}>
					<SidebarMenu>
						{heard.map((x) => <AutomationRow key={`${x.scope}:${x.name}`} kind="source" name={x.name} icon={SOURCE_ICON[x.type] ?? RadarIcon} to={x.subscribers.map((who) => (who === "all agents" ? who : subscriber(who).agent)).filter((who, i, list) => list.indexOf(who) === i).join(", ")} about={`${x.name} (${x.type})${x.description ? `: ${x.description}` : ""}${x.error ? `. ${x.error}` : x.last ? `. Last reported ${ago(x.last.ts)}` : ". Nothing reported yet"}`} trail={x.last ? ago(x.last.ts).replace(" ago", "") : undefined} failed={Boolean(x.error)} onOpen={() => openSource(x)} />)}
					</SidebarMenu>
				</LensSection>
			) : null}
			{shows("schedules") && timed.length ? (
				<LensSection name="schedules" label="Schedules" count={timed.length}>
					<SidebarMenu>
						{timed.map((x) => <AutomationRow key={`${x.scope}:${x.name}`} kind="schedule" name={x.name} icon={ClockIcon} to={x.scope === "global" ? "all agents" : x.scope} about={`${x.name}: ${whenShort(x)}${x.task ? ` · ${oneLine(x.task)}` : ""}`} trail={x.next ? until(x.next) : undefined} onOpen={() => openThing({ kind: "schedule", schedule: x })} />)}
					</SidebarMenu>
				</LensSection>
			) : null}
			{shows("routes") && ruled.length ? (
				<LensSection name="routes" label="Routes" count={ruled.length}>
					<SidebarMenu>
						{ruled.map((r) => {
							const said = routeSaid(r);
							return <AutomationRow key={r.name} kind="route" name={r.name} icon={WaypointsIcon} to={r.agent ?? r.run?.agent} about={`when ${said.when}: ${said.then}`} onOpen={() => openThing({ kind: "route", route: r })} />;
						})}
					</SidebarMenu>
				</LensSection>
			) : null}
			{woke.length ? <LensSection name="woke" label="Recently woke"><EntryRows label="Conversations that sources, schedules and routes wake" entries={woke} /></LensSection> : null}
		</div>
	);
}
