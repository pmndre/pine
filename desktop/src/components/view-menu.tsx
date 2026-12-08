import { CheckIcon, ListFilterIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { macKeys } from "@/text";

type Option<T extends string> = { value: T; label: string };

/** The key held with a click or Return that adds or removes a group-by level instead of replacing it: ⌘ on a Mac, Ctrl elsewhere. */
const held = (e: { metaKey: boolean; ctrlKey: boolean }) => (macKeys() ? e.metaKey : e.ctrlKey);

type ViewMenuProps<G extends string, S extends string, F extends string, L extends string = string, R extends string = string> = {
	/** The ways the list can be cut into sections, the default first. */
	groups: Option<G>[];
	/** Active group-by level(s), in nesting order. */
	group: G | readonly G[];
	onGroup: (value: G) => void;
	/** Adds or removes a group-by level on ⌘-click (Ctrl elsewhere) or ⌘-Return, keeping the menu open. */
	onToggleGroup?: (value: G) => void;
	/** What the list can be ordered by, which it is, and which way (`up` is ascending). Left out where a list has one order. */
	sort?: { options: Option<S>[]; by: S; up: boolean; onBy: (value: S) => void; onUp: (up: boolean) => void };
	filters: Option<F>[];
	active: readonly F[];
	/** How many rows each filter keeps, asked when its submenu opens. */
	count: () => Partial<Record<F, number>>;
	onToggle: (value: F) => void;
	/** Sidebar presentation preference (e.g. row density and flush vs tree rail), synced with Settings and independent of `atDefault` / `onReset`. */
	layout?: {
		options: Option<L>[];
		value: L;
		onChange: (value: L) => void;
		rows?: { options: Option<R>[]; value: R; onChange: (value: R) => void };
	};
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
export function ViewMenu<G extends string, S extends string, F extends string, L extends string = string, R extends string = string>({ groups, group, onGroup, onToggleGroup, sort, filters, active, count, onToggle, layout, atDefault, onReset, disabled = false }: ViewMenuProps<G, S, F, L, R>) {
	const labelOf = <T extends string>(options: Option<T>[], value: T) => options.find((o) => o.value === value)?.label ?? value;
	const activeGroups = (Array.isArray(group) ? group : [group]) as readonly G[];
	const groupValue = activeGroups.map((g) => labelOf(groups, g)).join(" › ");
	const combinable = Boolean(onToggleGroup) && groups.filter((o) => o.value !== "none").length > 1;
	const shown = active.length ? active.map((f) => labelOf(filters, f)).join(", ") : "All";
	const layoutRows = layout?.rows;
	const label = `Grouped by ${activeGroups.map((g) => labelOf(groups, g).toLowerCase()).join(" then ")}${active.length ? `, ${active.length === 1 ? "1 filter" : `${active.length} filters`} on` : ""}. Group, sort and filter`;
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuButton data-slot="view-menu" data-group-by={activeGroups.join(",")} isActive={!atDefault} disabled={disabled} className="w-auto min-w-8 flex-none" aria-label={label} />} />}>
					<ListFilterIcon />
					{active.length ? <span className="tabular-nums">{active.length}</span> : null}
				</TooltipTrigger>
				<TooltipContent side="bottom">Group, sort and filter</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="end" className="w-fit min-w-56">
				<DropdownMenuGroup>
					<DropdownMenuSub>
						<Line data-view="group" label="Group by" value={groupValue} />
						<DropdownMenuSubContent sideOffset={4} alignOffset={-6} className="w-fit min-w-44">
							<DropdownMenuGroup>
								{groups.map((o) => {
									const index = activeGroups.indexOf(o.value);
									const canCombine = combinable && o.value !== "none";
									return (
										<DropdownMenuItem
											key={o.value}
											data-group-by={o.value}
											data-checked={index >= 0 ? "" : undefined}
											data-group-order={index >= 0 && activeGroups.length > 1 ? index + 1 : undefined}
											onClick={(e) => {
												if (canCombine && held(e)) {
													e.preventBaseUIHandler();
													onToggleGroup?.(o.value);
													return;
												}
												onGroup(o.value);
											}}
											onKeyDown={(e) => {
												if (canCombine && e.key === "Enter" && held(e)) {
													e.preventDefault();
													e.stopPropagation();
													onToggleGroup?.(o.value);
												}
											}}
										>
											<span className="flex-1">{o.label}</span>
											{index >= 0 ? (
												<span className="pointer-events-none ml-auto flex size-4 shrink-0 items-center justify-center">
													{activeGroups.length > 1 ? <span data-slot="group-order" className="text-xs font-medium text-muted-foreground tabular-nums">{index + 1}</span> : <CheckIcon />}
												</span>
											) : null}
										</DropdownMenuItem>
									);
								})}
							</DropdownMenuGroup>
							{combinable ? (
								<>
									<DropdownMenuSeparator />
									<DropdownMenuGroup>
										<DropdownMenuLabel className="font-normal">{macKeys() ? "⌘-click to combine" : "Ctrl-click to combine"}</DropdownMenuLabel>
									</DropdownMenuGroup>
								</>
							) : null}
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					{sort ? (
						<DropdownMenuSub>
							<Line data-view="sort" label="Sort by" value={labelOf(sort.options, sort.by)} />
							<DropdownMenuSubContent sideOffset={4} alignOffset={-6} className="w-fit min-w-40">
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
						<DropdownMenuSubContent sideOffset={4} alignOffset={-6} className="w-fit min-w-44">
							<Counted filters={filters} active={active} count={count} onToggle={onToggle} />
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					{layout ? (
						<DropdownMenuSub>
							<Line data-view="layout" label="Layout" value={layoutRows ? `${labelOf(layoutRows.options, layoutRows.value)} · ${labelOf(layout.options, layout.value)}` : labelOf(layout.options, layout.value)} />
							<DropdownMenuSubContent sideOffset={4} alignOffset={-6} className="w-fit min-w-40">
								{layoutRows ? (
									<>
										<DropdownMenuGroup>
											<DropdownMenuLabel>Rows</DropdownMenuLabel>
											<DropdownMenuRadioGroup value={layoutRows.value} onValueChange={(v) => layoutRows.onChange(v as R)}>
												{layoutRows.options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} data-sidebar-rows={o.value}>{o.label}</DropdownMenuRadioItem>)}
											</DropdownMenuRadioGroup>
										</DropdownMenuGroup>
										<DropdownMenuSeparator />
										<DropdownMenuGroup>
											<DropdownMenuLabel>Rails</DropdownMenuLabel>
											<DropdownMenuRadioGroup value={layout.value} onValueChange={(v) => layout.onChange(v as L)}>
												{layout.options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} data-sidebar-layout={o.value}>{o.label}</DropdownMenuRadioItem>)}
											</DropdownMenuRadioGroup>
										</DropdownMenuGroup>
									</>
								) : (
									<DropdownMenuGroup>
										<DropdownMenuRadioGroup value={layout.value} onValueChange={(v) => layout.onChange(v as L)}>
											{layout.options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} data-sidebar-layout={o.value}>{o.label}</DropdownMenuRadioItem>)}
										</DropdownMenuRadioGroup>
									</DropdownMenuGroup>
								)}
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
