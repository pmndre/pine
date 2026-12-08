import { ClipboardListIcon, type LucideIcon, ZapIcon } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BotsIcon } from "@/components/bots-icon";
import { HoverTooltip } from "@/components/hover-tooltip";
import { isLens, type Lens, LENS_ABOUT, LENS_LABEL, LENSES } from "../lenses.ts";

const LENS_ICON: Record<Lens, LucideIcon> = {
	all: BotsIcon,
	work: ClipboardListIcon,
	automations: ZapIcon,
};

export function LensBar({ lens, onChange }: { lens: Lens; onChange: (lens: Lens) => void }) {
	const picked = (value: string) => {
		if (isLens(value)) onChange(value);
	};
	return (
		<Tabs data-slot="lens-bar" data-lens={lens} value={lens} onValueChange={picked} className="w-full">
			<TabsList aria-label="What the side bar lists" className="w-full p-0">
				{LENSES.map((l) => {
					const Icon = LENS_ICON[l];
					return (
						<HoverTooltip key={l}>
							<TooltipTrigger render={<TabsTrigger value={l} data-lens={l} aria-label={LENS_LABEL[l]} className="h-full min-w-7 rounded-lg px-0" />}>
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
