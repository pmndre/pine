// Unified model + reasoning effort picker for the composer: one stock Popover holding a searchable
// Command list of models above a segmented ToggleGroup of reasoning levels, so switching model and
// effort takes one gesture without leaving the composer.
import { type MouseEvent, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { useMediaQuery } from "usehooks-ts";
import { cn } from "cn";
import { ChevronDownIcon, CpuIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { InputGroupButton } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HoverTooltip } from "@/components/hover-tooltip";
import { ScrollContent } from "@/components/scroll-content";
import { useNamedLine } from "../lists.tsx";
import { REASONING_ABOUT } from "../model.ts";
import { EFFORT_SHORT, groupModels, resolveModelPick, resolveThinkingPick } from "../model-effort.ts";

export interface ModelEffortPickerProps {
	agent: string;
	model?: string;
	defaultModel?: string;
	modelOverride?: boolean;
	thinking: string;
	defaultThinking?: string;
	thinkingOverride?: boolean;
	/** Preloaded list (for Storybook or callers that already hold the models). */
	models?: string[];
	/** Fetched on open when `models` is not provided; refreshes in the background on subsequent opens. */
	loadModels?: () => Promise<string[] | undefined>;
	onPickModel: (model: string | null) => void;
	onPickThinking: (level: string | null) => void;
	onConnectModel?: () => void;
	/** Stops click events inside the portalled popover from reaching the composer's InputGroupAddon. */
	onClickContent?: (e: MouseEvent) => void;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}

export function ModelEffortPicker({
	agent,
	model,
	defaultModel,
	modelOverride,
	thinking,
	defaultThinking,
	thinkingOverride,
	models: providedModels,
	loadModels,
	onPickModel,
	onPickThinking,
	onConnectModel,
	onClickContent,
	open,
	onOpenChange,
}: ModelEffortPickerProps) {
	const [ownOpen, setOwnOpen] = useState(false);
	const shown = open ?? ownOpen;
	const setShown = (next: boolean) => (onOpenChange ? onOpenChange(next) : setOwnOpen(next));

	const [fetched, setFetched] = useState<string[] | undefined>(undefined);
	const [loading, setLoading] = useState(false);
	const seq = useRef(0);
	const loadRef = useRef(loadModels);
	loadRef.current = loadModels;
	const needsLoad = providedModels === undefined;

	useEffect(() => {
		if (!shown || !needsLoad || !loadRef.current) return;
		const id = ++seq.current;
		setLoading((prev) => (fetched === undefined ? true : prev));
		void loadRef.current().then((list) => {
			if (seq.current !== id) return;
			if (list) setFetched(list);
			setLoading(false);
		});
	}, [shown, needsLoad]);

	const models = providedModels ?? fetched ?? [];
	const waiting = providedModels === undefined && loading && fetched === undefined;

	const displayModel = model ?? "none";
	const shortModel = model?.split("/").pop() ?? "model";
	const hasOverride = Boolean(modelOverride || thinkingOverride);

	const tip = [
		`Model: ${displayModel}${modelOverride ? ` (for this conversation; ${agent}'s default is ${defaultModel ?? "none"})` : ""}`,
		`Reasoning: ${thinking}${thinkingOverride ? ` (for this conversation; ${agent}'s default is ${defaultThinking ?? "medium"})` : ""}`,
	].join(" · ");

	// On a touch screen, focus the popup rather than the search field so opening the picker does not
	// raise the on-screen keyboard over the list.
	const touch = useMediaQuery("(pointer: coarse)");
	const find = useRef<HTMLInputElement>(null);
	const popup = useRef<HTMLDivElement>(null);

	return (
		// Modal so Base UI's portal backdrop covers window drag regions and iframes, letting any click outside close it.
		<Popover modal open={shown} onOpenChange={setShown}>
			<HoverTooltip disabled={shown}>
				<TooltipTrigger
					render={
						<PopoverTrigger
							render={
								<InputGroupButton
									size="sm"
									className="min-w-0 shrink max-w-56 @max-md/bar:size-8 @max-md/bar:shrink-0 @max-md/bar:px-0! @max-sm/bar:size-7"
									data-control="model"
									data-value={displayModel}
									data-reasoning={thinking}
									aria-label={`Model: ${displayModel}, reasoning: ${thinking}`}
								/>
							}
						/>
					}
				>
					<CpuIcon data-icon="inline-start" />
					<span className="truncate @max-md/bar:hidden">{shortModel}</span>
					<span className="shrink-0 text-muted-foreground @max-md/bar:hidden" aria-hidden="true">·</span>
					<span className="shrink-0 text-muted-foreground @max-md/bar:hidden">{thinking}</span>
					<ChevronDownIcon data-icon="inline-end" className="@max-md/bar:hidden" />
				</TooltipTrigger>
				<TooltipContent>{tip}</TooltipContent>
			</HoverTooltip>
			<PopoverContent
				ref={popup}
				side="top"
				align="start"
				initialFocus={touch ? popup : find}
				className="w-96 max-w-[calc(100vw-2rem)] gap-0 p-0"
				onClick={onClickContent}
			>
				<ModelEffortBody
					agent={agent}
					model={model}
					defaultModel={defaultModel}
					modelOverride={modelOverride}
					thinking={thinking}
					defaultThinking={defaultThinking}
					thinkingOverride={thinkingOverride}
					hasOverride={hasOverride}
					models={models}
					loading={waiting}
					findRef={find}
					onPickModel={onPickModel}
					onPickThinking={onPickThinking}
					onConnectModel={onConnectModel ? () => (setShown(false), onConnectModel()) : undefined}
				/>
			</PopoverContent>
		</Popover>
	);
}

function ModelEffortBody({
	agent,
	model,
	defaultModel,
	modelOverride,
	thinking,
	defaultThinking,
	thinkingOverride,
	hasOverride,
	models,
	loading,
	findRef,
	onPickModel,
	onPickThinking,
	onConnectModel,
}: {
	agent: string;
	model?: string;
	defaultModel?: string;
	modelOverride?: boolean;
	thinking: string;
	defaultThinking?: string;
	thinkingOverride?: boolean;
	hasOverride: boolean;
	models: string[];
	loading: boolean;
	findRef: RefObject<HTMLInputElement | null>;
	onPickModel: (model: string | null) => void;
	onPickThinking: (level: string | null) => void;
	onConnectModel?: () => void;
}) {
	const [query, setQuery] = useState("");
	const groups = useMemo(() => groupModels(models, query), [models, query]);
	const line = useNamedLine(query, model, !loading);

	const pickModel = (value: string) => {
		const res = resolveModelPick(value, model, defaultModel, modelOverride);
		if (res.changed) onPickModel(res.next);
	};

	const reset = () => {
		if (modelOverride) onPickModel(null);
		if (thinkingOverride) onPickThinking(null);
	};

	return (
		<>
			<Command {...line} shouldFilter={false} loop>
				<CommandInput ref={findRef} placeholder="Search models…" aria-label="Search models" value={query} onValueChange={setQuery} />
				<CommandList className="max-h-none" aria-busy={loading || undefined}>
					<ScrollArea className="min-w-0 *:data-[slot=scroll-area-viewport]:max-h-56 *:data-[slot=scroll-area-viewport]:scroll-fade *:data-[slot=scroll-area-scrollbar]:pointer-events-none *:data-[slot=scroll-area-scrollbar]:opacity-0 *:data-[slot=scroll-area-scrollbar]:transition-opacity *:data-[slot=scroll-area-scrollbar]:data-hovering:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-hovering:opacity-100 *:data-[slot=scroll-area-scrollbar]:data-scrolling:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-scrolling:opacity-100">
						<ScrollContent>
							{loading ? (
								<CommandGroup heading="Models">
									{["w-1/2", "w-2/3", "w-2/5"].map((w) => (
										<div key={w} className="flex h-8 items-center px-2">
											<Skeleton className={cn("h-4", w)} />
										</div>
									))}
								</CommandGroup>
							) : groups.length ? (
								groups.map((g) => (
									<CommandGroup key={g.provider} heading={g.provider}>
										{g.items.map((item) => (
											<CommandItem key={item.value} value={item.value} data-checked={item.value === model} onSelect={() => pickModel(item.value)}>
												<span className="min-w-0 truncate">{item.label}</span>
												{item.value === defaultModel ? <span className="shrink-0 text-xs text-muted-foreground">{agent}&apos;s default</span> : null}
											</CommandItem>
										))}
									</CommandGroup>
								))
							) : models.length ? (
								<CommandEmpty>No matching models.</CommandEmpty>
							) : (
								<CommandEmpty className="flex flex-col items-center gap-1.5 py-5">
									<span className="text-muted-foreground">No models connected.</span>
									{onConnectModel ? (
										<Button type="button" variant="link" size="xs" onClick={onConnectModel}>
											Connect a model…
										</Button>
									) : null}
								</CommandEmpty>
							)}
						</ScrollContent>
					</ScrollArea>
				</CommandList>
			</Command>
			<Separator />
			{/* Same inset as Command above: p-2 aligns the ToggleGroup box with CommandInput (8px), and px-2 aligns the heading text with CommandGroup headings (16px). */}
			<div className="flex flex-col gap-1.5 p-2">
				<div className="flex items-baseline justify-between gap-2 px-2 py-0.5">
					<span className="text-xs font-medium text-muted-foreground">Reasoning</span>
					<span className="truncate text-xs text-muted-foreground">
						{thinking}
						{REASONING_ABOUT[thinking] ? ` — ${REASONING_ABOUT[thinking]}` : ""}
					</span>
				</div>
				<ToggleGroup
					aria-label="Reasoning for this conversation"
					variant="outline"
					size="sm"
					spacing={0}
					className="w-full"
					value={[thinking]}
					onValueChange={(v) => {
						const res = resolveThinkingPick(v[0], thinking, defaultThinking, thinkingOverride);
						if (res.changed) onPickThinking(res.next);
					}}
				>
					{Object.entries(REASONING_ABOUT).map(([level, about]) => (
						<ToggleGroupItem
							key={level}
							value={level}
							data-level={level}
							aria-label={`${level}: ${about}`}
							title={`${level} — ${about}`}
							className="min-w-0 flex-1"
						>
							{EFFORT_SHORT[level] ?? level}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</div>
			{hasOverride ? (
				<>
					<Separator />
					<div className="p-2">
						<Button type="button" variant="ghost" size="sm" className="w-full justify-start" data-action="reset-model-effort" onClick={reset}>
							<RotateCcwIcon data-icon="inline-start" />
							Reset to {agent}&apos;s default
						</Button>
					</div>
				</>
			) : null}
		</>
	);
}
