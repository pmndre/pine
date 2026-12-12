import {
	CheckIcon,
	ChevronDownIcon,
	DownloadIcon,
	EllipsisIcon,
	EyeIcon,
	FilePlus2Icon,
	FileTextIcon,
	FolderOpenIcon,
	ImageIcon,
	Maximize2Icon,
	MessageSquarePlusIcon,
	MousePointer2Icon,
	PanelRightIcon,
	PencilIcon,
	PlusIcon,
	Redo2Icon,
	RotateCwIcon,
	SearchIcon,
	Trash2Icon,
	Undo2Icon,
	UploadIcon,
	ZoomInIcon,
	ZoomOutIcon,
} from "lucide-react";
import { memo, type RefObject, useMemo, useState } from "react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { DesignFrameLayout, DesignPreset, DesignWorkspaceInfo } from "../../../src/design.ts";
import { shortcut } from "../text.ts";
import type { ToolMode } from "./types.ts";

export interface DesignToolbarProps {
	workspace?: DesignWorkspaceInfo;
	workspaces: DesignWorkspaceInfo[];
	activeFrame?: DesignFrameLayout;
	mode: ToolMode;
	inspectorOpen: boolean;
	canUndo: boolean;
	canRedo: boolean;
	saving: boolean;
	exporting?: string;
	pinCount: number;
	zoomReadoutRef: RefObject<HTMLButtonElement | null>;
	onPickerOpen: () => void;
	onOpenWorkspace: (slug: string, firstFile?: string) => void;
	onCloseWorkspace: () => void;
	onCreateWorkspace: (preset: DesignPreset) => void;
	onAddFrame: (preset: DesignPreset) => void;
	onTriggerFilePicker: (target: "current" | "new") => void;
	onOpenFolder: () => void;
	onRenameWorkspace: () => void;
	onRefreshWorkspace: () => void;
	onFitAll: () => void;
	onDeleteWorkspace: () => void;
	onModeChange: (mode: ToolMode) => void;
	onZoomStep: (delta: number) => void;
	onUndo: () => void;
	onRedo: () => void;
	onOpenNotes: () => void;
	onExportFile: (file: string, format: "pdf" | "png", scale?: number) => void;
	onExportHtml: (file: string) => void;
	onToggleInspector: () => void;
}

const FRAME_PRESETS: ReadonlyArray<{ preset: DesignPreset; addLabel: string; newLabel: string }> = [
	{ preset: "flyer-a4", addLabel: "Add A4 Flyer", newLabel: "New design (A4 Flyer)" },
	{ preset: "desktop", addLabel: "Add Webpage", newLabel: "New design (Webpage)" },
	{ preset: "slide", addLabel: "Add Slide (16:9)", newLabel: "New design (Slide 16:9)" },
	{ preset: "square", addLabel: "Add Social Post", newLabel: "New design (Social Post)" },
];

export const DesignToolbar = memo(function DesignToolbar({
	workspace,
	workspaces,
	activeFrame,
	mode,
	inspectorOpen,
	canUndo,
	canRedo,
	saving,
	exporting,
	pinCount,
	zoomReadoutRef,
	onPickerOpen,
	onOpenWorkspace,
	onCloseWorkspace,
	onCreateWorkspace,
	onAddFrame,
	onTriggerFilePicker,
	onOpenFolder,
	onRenameWorkspace,
	onRefreshWorkspace,
	onFitAll,
	onDeleteWorkspace,
	onModeChange,
	onZoomStep,
	onUndo,
	onRedo,
	onOpenNotes,
	onExportFile,
	onExportHtml,
	onToggleInspector,
}: DesignToolbarProps) {
	// Isolated locally so opening or typing in the workspace search never re-renders the canvas or inspector.
	const [pickerOpen, setPickerOpen] = useState(false);
	const [pickerQuery, setPickerQuery] = useState("");

	const filteredWorkspaces = useMemo(() => {
		const q = pickerQuery.trim().toLowerCase();
		if (!q) return workspaces;
		return workspaces.filter((w) => w.name.toLowerCase().includes(q) || w.slug.toLowerCase().includes(q));
	}, [workspaces, pickerQuery]);

	return (
		<div data-slot="design-toolbar" className="flex flex-none flex-wrap items-center gap-1.5 border-b border-line-soft bg-background px-2.5 py-1.5">
			{/* Searchable Workspace Switcher */}
			<Popover
				open={pickerOpen}
				onOpenChange={(open) => {
					setPickerOpen(open);
					if (open) {
						setPickerQuery("");
						onPickerOpen();
					}
				}}
			>
				<PopoverTrigger
					render={
						<Button
							variant="outline"
							size="xs"
							data-slot="design-workspace-picker"
							className="h-7 max-w-52 justify-between gap-1.5 px-2 font-medium"
						/>
					}
				>
					<span className="truncate">{workspace ? workspace.name : "Workspaces"}</span>
					{workspace ? (
						<Badge variant="secondary" className="px-1 py-0 font-mono text-[10px]">{workspace.frames.length}</Badge>
					) : null}
					<ChevronDownIcon className="size-3.5 shrink-0 opacity-60" />
				</PopoverTrigger>
				<PopoverContent align="start" className="w-72 gap-1.5 p-1.5">
					<div className="relative">
						<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
						<Input
							autoFocus
							data-slot="design-workspace-search"
							value={pickerQuery}
							onChange={(e) => setPickerQuery(e.target.value)}
							placeholder="Search workspaces…"
							className="h-8 pl-8 text-sm"
						/>
					</div>
					<ScrollArea className="max-h-60">
						<div className="flex flex-col">
							{filteredWorkspaces.length ? (
								filteredWorkspaces.map((w) => {
									const isCurrent = w.slug === workspace?.slug;
									return (
										<button
											key={w.slug}
											type="button"
											data-workspace-item={w.slug}
											onClick={() => {
												setPickerOpen(false);
												onOpenWorkspace(w.slug, w.frames[0]?.file);
											}}
											className={cn(
												"flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground",
												isCurrent && "bg-accent font-medium text-accent-foreground",
											)}
										>
											<span className="min-w-0 flex-1 truncate">{w.name}</span>
											<span className="shrink-0 font-mono text-xs text-muted-foreground">
												{w.frames.length === 1 ? "1 frame" : `${w.frames.length} frames`}
											</span>
											{isCurrent ? <CheckIcon className="size-4 shrink-0" /> : null}
										</button>
									);
								})
							) : (
								<p className="px-2.5 py-4 text-center text-sm text-muted-foreground">
									{workspaces.length ? "No matching workspaces." : "No saved workspaces yet."}
								</p>
							)}
						</div>
					</ScrollArea>
					<Separator className="-mx-1.5" />
					<div className="flex items-center gap-1">
						<Button
							size="xs"
							variant="ghost"
							className="flex-1 justify-start"
							onClick={() => {
								setPickerOpen(false);
								onCreateWorkspace("flyer-a4");
							}}
						>
							<PlusIcon data-icon="inline-start" />
							New design
						</Button>
						{workspace ? (
							<Button
								size="xs"
								variant="ghost"
								onClick={() => {
									setPickerOpen(false);
									onCloseWorkspace();
								}}
							>
								Close
							</Button>
						) : null}
					</div>
				</PopoverContent>
			</Popover>

			{/* + Add / Load Menu */}
			<DropdownMenu>
				<DropdownMenuTrigger
					render={<Button variant="ghost" size="icon-xs" data-action="design-add" aria-label="New design, load file, or open folder" />}
				>
					<PlusIcon />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-fit min-w-60 max-w-80">
					{workspace ? (
						<>
							<DropdownMenuGroup>
								<DropdownMenuLabel className="truncate">Add to {workspace.name}</DropdownMenuLabel>
								{FRAME_PRESETS.map((p) => (
									<DropdownMenuItem key={p.preset} className="whitespace-nowrap" onClick={() => onAddFrame(p.preset)}>
										<FilePlus2Icon />
										{p.addLabel}
									</DropdownMenuItem>
								))}
								<DropdownMenuItem className="whitespace-nowrap" onClick={() => onTriggerFilePicker("current")}>
									<UploadIcon />
									Load file (HTML or image)…
								</DropdownMenuItem>
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
						</>
					) : null}
					<DropdownMenuGroup>
						<DropdownMenuLabel>{workspace ? "New workspace" : "Create or load"}</DropdownMenuLabel>
						{FRAME_PRESETS.map((p) => (
							<DropdownMenuItem key={p.preset} className="whitespace-nowrap" onClick={() => onCreateWorkspace(p.preset)}>
								<FilePlus2Icon />
								{p.newLabel}
							</DropdownMenuItem>
						))}
						<DropdownMenuSeparator />
						<DropdownMenuItem className="whitespace-nowrap" onClick={() => onTriggerFilePicker("new")}>
							<UploadIcon />
							{workspace ? "Load file as new workspace…" : "Load file (HTML or image)…"}
						</DropdownMenuItem>
						<DropdownMenuItem className="whitespace-nowrap" onClick={onOpenFolder}>
							<FolderOpenIcon />
							Open folder…
						</DropdownMenuItem>
					</DropdownMenuGroup>
				</DropdownMenuContent>
			</DropdownMenu>

			{workspace ? (
				<>
					{/* Workspace actions menu */}
					<DropdownMenu>
						<DropdownMenuTrigger
							render={<Button variant="ghost" size="icon-xs" data-action="design-workspace-menu" aria-label="Workspace actions" />}
						>
							<EllipsisIcon />
						</DropdownMenuTrigger>
						<DropdownMenuContent align="start" className="w-fit min-w-52">
							<DropdownMenuGroup>
								<DropdownMenuItem className="whitespace-nowrap" onClick={onRenameWorkspace}>
									<PencilIcon />
									Rename workspace…
								</DropdownMenuItem>
								<DropdownMenuItem className="whitespace-nowrap" onClick={onRefreshWorkspace}>
									<RotateCwIcon />
									Refresh
								</DropdownMenuItem>
								<DropdownMenuItem className="whitespace-nowrap" onClick={onFitAll}>
									<Maximize2Icon />
									Fit all frames
								</DropdownMenuItem>
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							<DropdownMenuGroup>
								<DropdownMenuItem variant="destructive" className="whitespace-nowrap" onClick={onDeleteWorkspace}>
									<Trash2Icon />
									Delete workspace…
								</DropdownMenuItem>
							</DropdownMenuGroup>
						</DropdownMenuContent>
					</DropdownMenu>

					<Separator orientation="vertical" className="mx-0.5 h-4" />

					{/* Tool Mode */}
					<Tabs data-slot="design-mode" data-mode={mode} value={mode} onValueChange={(v) => onModeChange(v as ToolMode)}>
						<TabsList aria-label="Canvas mode" className="h-7">
							<HoverTooltip>
								<TooltipTrigger render={<TabsTrigger value="select" aria-label="Select & Edit" className="min-w-7 px-1.5 [&_svg:not([class*='size-'])]:size-3.5" />}>
									<MousePointer2Icon />
								</TooltipTrigger>
								<TooltipContent>Select & edit — click elements to style, double-click text</TooltipContent>
							</HoverTooltip>
							<HoverTooltip>
								<TooltipTrigger render={<TabsTrigger value="annotate" aria-label="Annotate" className="min-w-7 px-1.5 [&_svg:not([class*='size-'])]:size-3.5" />}>
									<MessageSquarePlusIcon />
								</TooltipTrigger>
								<TooltipContent>Annotate — click anywhere to pin feedback for the agent</TooltipContent>
							</HoverTooltip>
							<HoverTooltip>
								<TooltipTrigger render={<TabsTrigger value="preview" aria-label="Interactive Preview" className="min-w-7 px-1.5 [&_svg:not([class*='size-'])]:size-3.5" />}>
									<EyeIcon />
								</TooltipTrigger>
								<TooltipContent>Interactive preview — interact with the page (hides overlays & pins)</TooltipContent>
							</HoverTooltip>
						</TabsList>
					</Tabs>

					{/* Zoom Controls */}
					<ButtonGroup>
						<Button variant="ghost" size="icon-xs" aria-label="Zoom out" onClick={() => onZoomStep(-0.1)}>
							<ZoomOutIcon />
						</Button>
						<Button
							ref={zoomReadoutRef}
							variant="ghost"
							size="xs"
							className="min-w-11 px-1.5 font-mono text-xs"
							title="Fit all frames"
							onClick={onFitAll}
						>
							100%
						</Button>
						<Button variant="ghost" size="icon-xs" aria-label="Zoom in" onClick={() => onZoomStep(0.1)}>
							<ZoomInIcon />
						</Button>
					</ButtonGroup>

					{/* Undo / Redo for focused HTML frame */}
					<ButtonGroup>
						<HoverTooltip>
							<TooltipTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Undo" disabled={!canUndo} onClick={onUndo} />}><Undo2Icon /></TooltipTrigger>
							<TooltipContent>Undo edit<Kbd>{shortcut("⌘Z")}</Kbd></TooltipContent>
						</HoverTooltip>
						<HoverTooltip>
							<TooltipTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Redo" disabled={!canRedo} onClick={onRedo} />}><Redo2Icon /></TooltipTrigger>
							<TooltipContent>Redo edit<Kbd>{shortcut("⇧⌘Z")}</Kbd></TooltipContent>
						</HoverTooltip>
					</ButtonGroup>

					<span className="flex-1" />

					{saving ? <Badge variant="secondary" className="text-[11px]">Saving…</Badge> : null}
					{exporting ? <Badge variant="secondary" className="text-[11px]">Exporting {exporting}…</Badge> : null}

					{pinCount ? (
						<Button variant="secondary" size="xs" onClick={onOpenNotes}>
							<MessageSquarePlusIcon data-icon="inline-start" />
							{pinCount} {pinCount === 1 ? "pin" : "pins"}
						</Button>
					) : null}

					{activeFrame?.kind === "html" ? (
						<DropdownMenu>
							<DropdownMenuTrigger
								render={
									<Button
										variant="ghost"
										size="icon-xs"
										data-action="design-export"
										title={`Export ${activeFrame.label || activeFrame.file} (PDF, PNG, HTML)`}
										aria-label={`Export ${activeFrame.label || activeFrame.file}`}
										disabled={Boolean(exporting)}
									/>
								}
							>
								{exporting ? <Spinner /> : <DownloadIcon />}
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-fit min-w-52">
								<DropdownMenuGroup>
									<DropdownMenuLabel className="truncate">Export {activeFrame.label || activeFrame.file}</DropdownMenuLabel>
									<DropdownMenuItem className="whitespace-nowrap" disabled={Boolean(exporting)} onClick={() => onExportFile(activeFrame.file, "pdf")}>
										<FileTextIcon />
										Export PDF
									</DropdownMenuItem>
									<DropdownMenuItem className="whitespace-nowrap" disabled={Boolean(exporting)} onClick={() => onExportFile(activeFrame.file, "png", 2)}>
										<ImageIcon />
										Export PNG (2×)
									</DropdownMenuItem>
									<DropdownMenuItem className="whitespace-nowrap" disabled={Boolean(exporting)} onClick={() => onExportFile(activeFrame.file, "png", 1)}>
										<ImageIcon />
										Export PNG (1×)
									</DropdownMenuItem>
									<DropdownMenuItem className="whitespace-nowrap" onClick={() => onExportHtml(activeFrame.file)}>
										<DownloadIcon />
										Export standalone HTML
									</DropdownMenuItem>
								</DropdownMenuGroup>
							</DropdownMenuContent>
						</DropdownMenu>
					) : null}

					<HoverTooltip>
						<TooltipTrigger
							render={
								<Button
									variant={inspectorOpen ? "secondary" : "ghost"}
									size="icon-xs"
									aria-label="Toggle Inspector"
									onClick={onToggleInspector}
								/>
							}
						>
							<PanelRightIcon />
						</TooltipTrigger>
						<TooltipContent>{inspectorOpen ? "Hide Inspector" : "Show Inspector"}</TooltipContent>
					</HoverTooltip>
				</>
			) : null}
		</div>
	);
});
