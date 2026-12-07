import { ClipboardListIcon, type LucideIcon, MessageSquareIcon, SearchIcon, ZapIcon } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { isLens, type Lens, LENS_ABOUT, LENS_LABEL, LENSES } from "../lenses.ts";

const LENS_ICON: Record<Lens, LucideIcon> = {
	all: MessageSquareIcon,
	work: ClipboardListIcon,
	automations: ZapIcon,
	search: SearchIcon,
};

export function LensBar({ lens, onChange, className }: { lens: Lens; onChange: (lens: Lens) => void; className?: string }) {
	const picked = (value: string) => {
		if (isLens(value)) onChange(value);
	};
	return (
		<Tabs data-slot="lens-bar" data-lens={lens} value={lens} onValueChange={picked} className={className}>
			<TabsList aria-label="What the side bar lists">
				{LENSES.map((l) => {
					const Icon = LENS_ICON[l];
					return (
						<HoverTooltip key={l}>
							<TooltipTrigger render={<TabsTrigger value={l} data-lens={l} aria-label={LENS_LABEL[l]} className="w-7 px-0" onClick={() => l === lens && onChange(l)} />}>
								<Icon />
							</TooltipTrigger>
							<TooltipContent side="bottom">{`${LENS_LABEL[l]}: ${LENS_ABOUT[l]}`}</TooltipContent>
						</HoverTooltip>
					);
				})}
			</TabsList>
		</Tabs>
	);
}
