import { ListTreeIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";

/** How a lens cuts its list into sections: a button in the side bar's toolbar, marked while the mode is not the default (`changed`), and a menu of the modes. */
export function GroupByMenu<T extends string>({ options, value, changed, disabled = false, onChange }: { options: Array<{ value: T; label: string }>; value: T; changed: boolean; disabled?: boolean; onChange: (value: T) => void }) {
	const label = `Group by ${options.find((o) => o.value === value)?.label.toLowerCase() ?? value}`;
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuButton data-slot="group-by-menu" data-group-by={value} isActive={changed} disabled={disabled} className="w-8 flex-none" aria-label={label} />} />}>
					<ListTreeIcon />
				</TooltipTrigger>
				<TooltipContent>{label}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="end" className="w-fit min-w-40">
				<DropdownMenuGroup>
					<DropdownMenuLabel>Group by</DropdownMenuLabel>
					<DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
						{options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} data-group-by={o.value}>{o.label}</DropdownMenuRadioItem>)}
					</DropdownMenuRadioGroup>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
