import { BotIcon, ChevronDownIcon, FolderIcon, type LucideIcon, MessageSquareIcon, ZapIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { isLens, type Lens, LENS_ABOUT, LENS_LABEL, LENSES } from "../lenses.ts";

const LENS_ICON: Record<Lens, LucideIcon> = {
	agents: BotIcon,
	all: MessageSquareIcon,
	projects: FolderIcon,
	automations: ZapIcon,
};

const EVERY = "";

const ACTIVE = "bg-sidebar-accent text-sidebar-accent-foreground";

const PRESSED = "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground aria-pressed:bg-sidebar-accent aria-pressed:text-sidebar-accent-foreground";

export function LensBar({ lens, onChange }: { lens: Lens; onChange: (lens: Lens) => void }) {
	const picked = (value: string) => {
		if (isLens(value)) onChange(value);
	};
	return (
		<Tabs data-slot="lens-bar" data-lens={lens} value={lens} onValueChange={picked} className="min-w-0 flex-1 [-webkit-app-region:no-drag]">
			<TabsList aria-label="What the side bar lists" className="w-full">
				{LENSES.map((l) => {
					const Icon = LENS_ICON[l];
					return (
						<HoverTooltip key={l}>
							<TooltipTrigger render={<TabsTrigger value={l} data-lens={l} aria-label={LENS_LABEL[l]} className="min-w-0 px-0" />}>
								<Icon />
							</TooltipTrigger>
							<TooltipContent>{`${LENS_LABEL[l]}: ${LENS_ABOUT[l]}`}</TooltipContent>
						</HoverTooltip>
					);
				})}
			</TabsList>
		</Tabs>
	);
}

export interface LensScope {
	every: string;
	label: string;
	value?: string;
	options: Array<{ value: string; label: string }>;
	onChange: (value: string | undefined) => void;
}

export interface LensChip<T extends string = string> {
	id: T;
	label: string;
}

function ScopeDropdown({ scope, className }: { scope: LensScope; className?: string }) {
	const chosen = scope.options.find((o) => o.value === scope.value);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button variant="outline" size="sm" data-slot="lens-scope" data-value={scope.value} aria-label={scope.label} className={cn("min-w-0 justify-between", chosen && ACTIVE, className)} />}>
				<span className="truncate">{chosen?.label ?? scope.every}</span>
				<ChevronDownIcon data-icon="inline-end" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="w-fit min-w-40">
				<DropdownMenuGroup>
					<DropdownMenuRadioGroup value={scope.value ?? EVERY} onValueChange={(value: string) => scope.onChange(value === EVERY ? undefined : value)}>
						<DropdownMenuRadioItem value={EVERY} closeOnClick data-scope-option="">{scope.every}</DropdownMenuRadioItem>
						{scope.options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value} closeOnClick data-scope-option={o.value}>{o.label}</DropdownMenuRadioItem>)}
					</DropdownMenuRadioGroup>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Multi-select filter bar (optional scope dropdown + toggleable chips). Stacks cleanly into two full-width rows when narrow, snaps to one row when wide. */
export function FilterChips<T extends string>({ scope, chips, pressed, onChange }: { scope?: LensScope; chips: ReadonlyArray<LensChip<T>>; pressed: T[]; onChange: (pressed: T[]) => void }) {
	const stacks = Boolean(scope) && chips.length > 1;
	return (
		<div className="@container [-webkit-app-region:no-drag]">
			<div data-slot="lens-chips" className={cn("flex gap-1", stacks ? "flex-col @[21rem]:flex-row @[21rem]:items-center" : "items-center")}>
				{scope ? <ScopeDropdown scope={scope} className={stacks ? "w-full @[21rem]:w-auto @[21rem]:flex-1" : "flex-1"} /> : null}
				{chips.length ? (
					<ToggleGroup
						aria-label="Filters"
						variant="outline"
						size="sm"
						spacing={1}
						multiple
						value={pressed}
						onValueChange={(values: string[]) => onChange(values as T[])}
						className={cn(stacks ? "grid w-full @[21rem]:flex @[21rem]:w-auto @[21rem]:flex-none" : "flex flex-none")}
						style={stacks ? { gridTemplateColumns: `repeat(${chips.length}, minmax(0, 1fr))` } : undefined}
					>
						{chips.map((c) => <ToggleGroupItem key={c.id} value={c.id} data-chip={c.id} className={cn(PRESSED, stacks && "min-w-0 justify-center px-2")}>{c.label}</ToggleGroupItem>)}
					</ToggleGroup>
				) : null}
			</div>
		</div>
	);
}

/** Single-select segmented chip bar (always has one active value, stays one full-width row). */
export function ChoiceChips<T extends string>({ chips, value, onChange }: { chips: ReadonlyArray<LensChip<T>>; value: T; onChange: (value: T) => void }) {
	return (
		<div data-slot="lens-chips" className="flex [-webkit-app-region:no-drag]">
			<ToggleGroup aria-label="Filters" variant="outline" size="sm" spacing={1} multiple={false} value={[value]} onValueChange={(values: string[]) => (values[0] ? onChange(values[0] as T) : undefined)} className="flex w-full">
				{chips.map((c) => <ToggleGroupItem key={c.id} value={c.id} data-chip={c.id} className={cn(PRESSED, "min-w-0 flex-auto justify-center px-2")}>{c.label}</ToggleGroupItem>)}
			</ToggleGroup>
		</div>
	);
}
