import { ChevronDownIcon, ClipboardListIcon, type LucideIcon, MessageSquareIcon, ZapIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { isLens, type Lens, LENS_ABOUT, LENS_LABEL, LENSES } from "../lenses.ts";

const LENS_ICON: Record<Lens, LucideIcon> = {
	all: MessageSquareIcon,
	work: ClipboardListIcon,
	automations: ZapIcon,
};

export function LensBar({ lens, onChange, className }: { lens: Lens; onChange: (lens: Lens) => void; className?: string }) {
	const [open, setOpen] = useState(false);
	const picked = (value: string) => {
		if (isLens(value)) onChange(value);
	};
	const ActiveIcon = LENS_ICON[lens];
	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<HoverTooltip disabled={open}>
				<TooltipTrigger
					render={
						<DropdownMenuTrigger
							render={
								<Button
									variant="outline"
									data-slot="lens-bar"
									data-lens={lens}
									aria-label={`Sidebar view: ${LENS_LABEL[lens]}. Switch view`}
									className={cn("h-8 shrink-0 justify-center gap-1 pl-2 pr-1.5", className)}
								/>
							}
						/>
					}
				>
					<ActiveIcon />
					<ChevronDownIcon className="size-3 text-muted-foreground" />
				</TooltipTrigger>
				<TooltipContent side="bottom">{`${LENS_LABEL[lens]}: ${LENS_ABOUT[lens]}`}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="start" side="bottom" className="min-w-60">
				<DropdownMenuRadioGroup value={lens} onValueChange={picked}>
					{LENSES.map((l) => {
						const Icon = LENS_ICON[l];
						return (
							<DropdownMenuRadioItem key={l} value={l} data-lens={l} className="items-start py-1.5">
								<Icon className="mt-0.5 text-muted-foreground" />
								<div className="flex min-w-0 flex-1 flex-col">
									<span className="font-medium leading-snug">{LENS_LABEL[l]}</span>
									<span className="text-xs leading-snug text-muted-foreground">{LENS_ABOUT[l]}</span>
								</div>
							</DropdownMenuRadioItem>
						);
					})}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
