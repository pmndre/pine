import { FilterIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";

type Option<T extends string> = { value: T; label: string };

/**
 * A lens's filters, as shadcn's faceted filter: a button in the side bar's toolbar that shows how many are on, and a
 * menu of checkboxes, each with how many rows it keeps (`count`, asked when the menu opens), and a way to clear them.
 */
export function FilterMenu<T extends string>({ options, active, count, disabled = false, onToggle, onClear }: { options: Option<T>[]; active: readonly T[]; count: () => Partial<Record<T, number>>; disabled?: boolean; onToggle: (value: T) => void; onClear: () => void }) {
	const label = active.length ? `Filter, ${active.length} on` : "Filter";
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuButton data-slot="filter-menu" isActive={active.length > 0} disabled={disabled} className="w-auto min-w-8 flex-none" aria-label={label} />} />}>
					<FilterIcon />
					{active.length ? <span className="tabular-nums">{active.length}</span> : null}
				</TooltipTrigger>
				<TooltipContent>{label}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="end" className="w-fit min-w-44">
				<Counted options={options} active={active} count={count} onToggle={onToggle} />
				{active.length ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							<DropdownMenuItem data-filter-action="clear" onClick={onClear}>Clear filters</DropdownMenuItem>
						</DropdownMenuGroup>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The checkboxes, drawn only while the menu is open, so that counting costs nothing while it is closed. */
function Counted<T extends string>({ options, active, count, onToggle }: { options: Option<T>[]; active: readonly T[]; count: () => Partial<Record<T, number>>; onToggle: (value: T) => void }) {
	const counts = count();
	return (
		<DropdownMenuGroup>
			<DropdownMenuLabel>Filter</DropdownMenuLabel>
			{options.map((o) => (
				<DropdownMenuCheckboxItem key={o.value} data-filter={o.value} checked={active.includes(o.value)} onCheckedChange={() => onToggle(o.value)}>
					{o.label}
					<span className="ml-auto text-muted-foreground tabular-nums">{counts[o.value] ?? 0}</span>
				</DropdownMenuCheckboxItem>
			))}
		</DropdownMenuGroup>
	);
}
