import { ListFilterIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";

type Option<T extends string> = { value: T; label: string };

type ViewMenuProps<G extends string, S extends string, F extends string, L extends string = string> = {
	/** The ways the list can be cut into sections, the default first. */
	groups: Option<G>[];
	group: G;
	onGroup: (value: G) => void;
	/** What the list can be ordered by, which it is, and which way (`up` is ascending). Left out where a list has one order. */
	sort?: { options: Option<S>[]; by: S; up: boolean; onBy: (value: S) => void; onUp: (up: boolean) => void };
	filters: Option<F>[];
	active: readonly F[];
	/** How many rows each filter keeps, asked when its submenu opens. */
	count: () => Partial<Record<F, number>>;
	onToggle: (value: F) => void;
	/** Sidebar presentation preference (e.g. flush vs tree rail), synced with Settings and independent of `atDefault` / `onReset`. */
	layout?: { options: Option<L>[]; value: L; onChange: (value: L) => void };
	/** Whether nothing was changed: the button is lit otherwise, and Reset to defaults has something to do. */
	atDefault: boolean;
	onReset: () => void;
	disabled?: boolean;
};

/**
 * How the side bar's list is shown, in one menu as the apps beside pine have it: Group by, Sort by, Show and (where
 * offered) Layout, each a line that says what it is at and opens its choices, then Reset to defaults. Its button in
 * the toolbar is lit while anything in the view is not at its default, and counts the filters that are on.
 */
export function ViewMenu<G extends string, S extends string, F extends string, L extends string = string>({ groups, group, onGroup, sort, filters, active, count, onToggle, layout, atDefault, onReset, disabled = false }: ViewMenuProps<G, S, F, L>) {
	const labelOf = <T extends string>(options: Option<T>[], value: T) => options.find((o) => o.value === value)?.label ?? value;
	const shown = active.length ? active.map((f) => labelOf(filters, f)).join(", ") : "All";
	const label = `Grouped by ${labelOf(groups, group).toLowerCase()}${active.length ? `, ${active.length === 1 ? "1 filter" : `${active.length} filters`} on` : ""}. Group, sort and filter`;
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuButton data-slot="view-menu" data-group-by={group} isActive={!atDefault} disabled={disabled} className="w-auto min-w-8 flex-none" aria-label={label} />} />}>
					<ListFilterIcon />
					{active.length ? <span className="tabular-nums">{active.length}</span> : null}
				</TooltipTrigger>
				<TooltipContent side="bottom">Group, sort and filter</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="end" className="w-fit min-w-56">
				<DropdownMenuGroup>
					<DropdownMenuSub>
						<Line data-view="group" label="Group by" value={labelOf(groups, group)} />
						<DropdownMenuSubContent className="w-fit min-w-40">
							<DropdownMenuRadioGroup value={group} onValueChange={(v) => onGroup(v as G)}>
								{groups.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} data-group-by={o.value}>{o.label}</DropdownMenuRadioItem>)}
							</DropdownMenuRadioGroup>
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					{sort ? (
						<DropdownMenuSub>
							<Line data-view="sort" label="Sort by" value={labelOf(sort.options, sort.by)} />
							<DropdownMenuSubContent className="w-fit min-w-40">
								<DropdownMenuRadioGroup value={sort.by} onValueChange={(v) => sort.onBy(v as S)}>
									{sort.options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} data-sort-by={o.value}>{o.label}</DropdownMenuRadioItem>)}
								</DropdownMenuRadioGroup>
								<DropdownMenuSeparator />
								<DropdownMenuRadioGroup value={sort.up ? "up" : "down"} onValueChange={(v) => sort.onUp(v === "up")}>
									<DropdownMenuRadioItem value="down" data-sort-way="down">Descending</DropdownMenuRadioItem>
									<DropdownMenuRadioItem value="up" data-sort-way="up">Ascending</DropdownMenuRadioItem>
								</DropdownMenuRadioGroup>
							</DropdownMenuSubContent>
						</DropdownMenuSub>
					) : null}
					<DropdownMenuSub>
						<Line data-view="show" label="Show" value={shown} />
						<DropdownMenuSubContent className="w-fit min-w-44">
							<Counted filters={filters} active={active} count={count} onToggle={onToggle} />
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					{layout ? (
						<DropdownMenuSub>
							<Line data-view="layout" label="Layout" value={labelOf(layout.options, layout.value)} />
							<DropdownMenuSubContent className="w-fit min-w-40">
								<DropdownMenuRadioGroup value={layout.value} onValueChange={(v) => layout.onChange(v as L)}>
									{layout.options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} data-sidebar-layout={o.value}>{o.label}</DropdownMenuRadioItem>)}
								</DropdownMenuRadioGroup>
							</DropdownMenuSubContent>
						</DropdownMenuSub>
					) : null}
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					<DropdownMenuItem data-view-action="reset" disabled={atDefault} onClick={onReset}>Reset to defaults</DropdownMenuItem>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** A line of the menu: what it sets, what that is at, and the way to its choices. */
function Line({ label, value, ...props }: { label: string; value: string; "data-view": string }) {
	return (
		<DropdownMenuSubTrigger {...props}>
			<span className="flex-1">{label}</span>
			<span className="max-w-32 truncate text-muted-foreground">{value}</span>
		</DropdownMenuSubTrigger>
	);
}

/** The filters, drawn only while their submenu is open, so that counting costs nothing while it is closed. */
function Counted<F extends string>({ filters, active, count, onToggle }: { filters: Option<F>[]; active: readonly F[]; count: () => Partial<Record<F, number>>; onToggle: (value: F) => void }) {
	const counts = count();
	return (
		<DropdownMenuGroup>
			{filters.map((o) => (
				<DropdownMenuCheckboxItem key={o.value} data-filter={o.value} checked={active.includes(o.value)} onCheckedChange={() => onToggle(o.value)}>
					{o.label}
					<span className="ml-auto text-muted-foreground tabular-nums">{counts[o.value] ?? 0}</span>
				</DropdownMenuCheckboxItem>
			))}
		</DropdownMenuGroup>
	);
}
