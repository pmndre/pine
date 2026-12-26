import {
	AlertCircleIcon,
	BlocksIcon,
	Code2Icon,
	FolderOpenIcon,
	Trash2Icon,
	UploadIcon,
	XIcon,
} from "lucide-react";
import { memo, useId, useMemo, useRef, useState } from "react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DesignScope } from "../../../src/design.ts";
import {
	type A2UICatalogInfo,
	type A2UIComponentNode,
	type A2UISurfaceState,
	cleanCatalogSlug,
	parseCatalogManifest,
	resolveA2UIValue,
} from "../../../src/design-a2ui.ts";
import { bridge } from "../bridge.ts";
import { InspectorSection, QuickNoteBar } from "./controls.tsx";

export interface CatalogPackFiles {
	manifest: string;
	js: string;
	css?: string;
	tokens?: string;
}

export interface CatalogActionResult {
	ok: boolean;
	error?: string;
}

export interface CatalogsPanelProps {
	catalogs: readonly A2UICatalogInfo[];
	activeCatalogIds: readonly string[];
	hasWorkspace?: boolean;
	loading?: boolean;
	error?: string;
	onToggleCatalog: (catalogId: string, active: boolean) => Promise<CatalogActionResult | void> | CatalogActionResult | void;
	onImportFolder?: (sourceDir: string, catalogScope: DesignScope) => Promise<CatalogActionResult | void> | CatalogActionResult | void;
	onImportFiles: (files: CatalogPackFiles, catalogScope: DesignScope, slug?: string) => Promise<CatalogActionResult | void> | CatalogActionResult | void;
	onRemoveCatalog: (catalog: A2UICatalogInfo) => Promise<CatalogActionResult | void> | CatalogActionResult | void;
}

export interface A2UIComponentInspectorProps {
	componentId: string;
	componentType?: string;
	node?: A2UIComponentNode;
	surface?: A2UISurfaceState;
	file?: string;
	converting?: boolean;
	onClearSelection?: () => void;
	onAddQuickNote: (note: string, sendNow: boolean) => void;
	onConvertToHtml?: () => void | Promise<void>;
}

function readFileAsText(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
		reader.onerror = () => reject(reader.error ?? new Error(`Could not read ${file.name}.`));
		reader.readAsText(file);
	});
}

function basenameOf(name: string): string {
	const idx = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
	return (idx >= 0 ? name.slice(idx + 1) : name).toLowerCase();
}

function folderSlugFromFiles(files: readonly File[]): string | undefined {
	for (const file of files) {
		const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
		if (!rel) continue;
		const first = rel.split("/")[0]?.trim();
		const cleaned = first ? cleanCatalogSlug(first.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")) : undefined;
		if (cleaned) return cleaned;
	}
	return undefined;
}

async function parseSelectedCatalogFiles(fileList: readonly File[]): Promise<{ files: CatalogPackFiles; slug?: string }> {
	let manifestFile: File | undefined;
	let fallbackJson: File | undefined;
	let jsFile: File | undefined;
	let cssFile: File | undefined;
	let tokensFile: File | undefined;

	for (const file of fileList) {
		const base = basenameOf(file.name);
		if (base === "catalog.json") {
			manifestFile = file;
		} else if (base === "tokens.json" || base.endsWith(".tokens.json")) {
			tokensFile = file;
		} else if (base === "catalog.js" || base === "catalog.mjs") {
			jsFile = file;
		} else if (base === "catalog.css") {
			cssFile = file;
		} else if (base.endsWith(".js") || base.endsWith(".mjs")) {
			jsFile ??= file;
		} else if (base.endsWith(".css")) {
			cssFile ??= file;
		} else if (base.endsWith(".json")) {
			fallbackJson ??= file;
		}
	}

	const pickedManifest = manifestFile ?? fallbackJson;
	if (!pickedManifest) {
		throw new Error("Missing catalog.json. Select catalog.json and catalog.js (plus optional catalog.css and tokens.json).");
	}
	if (!jsFile) {
		throw new Error("Missing catalog.js. Select both catalog.json and catalog.js to import a catalog pack.");
	}

	const [manifest, js, css, tokens] = await Promise.all([
		readFileAsText(pickedManifest),
		readFileAsText(jsFile),
		cssFile ? readFileAsText(cssFile) : Promise.resolve(undefined),
		tokensFile ? readFileAsText(tokensFile) : Promise.resolve(undefined),
	]);

	parseCatalogManifest(manifest);
	if (!js.trim()) throw new Error("catalog.js is empty.");

	return {
		files: {
			manifest,
			js,
			...(css !== undefined ? { css } : {}),
			...(tokens !== undefined ? { tokens } : {}),
		},
		slug: folderSlugFromFiles(fileList),
	};
}

function errorMessageOf(err: unknown, fallback: string): string {
	return err instanceof Error && err.message.trim() ? err.message : fallback;
}

const STRUCTURAL_KEYS = new Set(["id", "component", "@catalogId", "children"]);

function bindingPathOf(raw: unknown): string | undefined {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
	const rec = raw as Record<string, unknown>;
	return typeof rec.path === "string" && Object.keys(rec).length === 1 ? rec.path : undefined;
}

function formatPropValue(value: unknown): string {
	if (value === undefined) return "undefined";
	if (value === null) return "null";
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	try {
		return JSON.stringify(value);
	} catch {
		return String(value);
	}
}

export const CatalogsPanel = memo(function CatalogsPanel({
	catalogs,
	activeCatalogIds,
	hasWorkspace = true,
	loading = false,
	error,
	onToggleCatalog,
	onImportFolder,
	onImportFiles,
	onRemoveCatalog,
}: CatalogsPanelProps) {
	const fileInputRef = useRef<HTMLInputElement>(null);
	const scopeLabelId = useId();
	const [preferredScope, setPreferredScope] = useState<DesignScope>(hasWorkspace ? "session" : "agent");
	const [importingKind, setImportingKind] = useState<"folder" | "files" | null>(null);
	const [togglingId, setTogglingId] = useState<string | null>(null);
	const [removingKey, setRemovingKey] = useState<string | null>(null);
	const [localError, setLocalError] = useState<string | undefined>(undefined);

	const importScope: DesignScope = hasWorkspace ? preferredScope : "agent";
	const canPickFolder = Boolean(onImportFolder) && typeof bridge.pickFolder === "function";
	const activeSet = useMemo(() => new Set(activeCatalogIds), [activeCatalogIds]);
	const visibleError = localError ?? error;

	const grouped = useMemo(() => {
		const session: A2UICatalogInfo[] = [];
		const agent: A2UICatalogInfo[] = [];
		for (const cat of catalogs) {
			if (cat.scope === "session") session.push(cat);
			else agent.push(cat);
		}
		return { session, agent };
	}, [catalogs]);

	const handleImportFolder = async () => {
		if (!onImportFolder || typeof bridge.pickFolder !== "function") return;
		setLocalError(undefined);
		setImportingKind("folder");
		try {
			const dir = await bridge.pickFolder("Choose an A2UI catalog pack folder");
			if (!dir) return;
			const res = await onImportFolder(dir, importScope);
			if (res && !res.ok) setLocalError(res.error ?? "Could not import catalog folder.");
		} catch (err) {
			setLocalError(errorMessageOf(err, "Could not import catalog folder."));
		} finally {
			setImportingKind(null);
		}
	};

	const handleFilesSelected = async (picked: File[]) => {
		if (!picked.length) return;
		setLocalError(undefined);
		setImportingKind("files");
		try {
			const { files, slug } = await parseSelectedCatalogFiles(picked);
			const res = await onImportFiles(files, importScope, slug);
			if (res && !res.ok) setLocalError(res.error ?? "Could not import catalog files.");
		} catch (err) {
			setLocalError(errorMessageOf(err, "Could not import catalog files."));
		} finally {
			setImportingKind(null);
		}
	};

	const handleToggle = async (catalogId: string, next: boolean) => {
		setLocalError(undefined);
		setTogglingId(catalogId);
		try {
			const res = await onToggleCatalog(catalogId, next);
			if (res && !res.ok) setLocalError(res.error ?? "Could not update active catalogs.");
		} catch (err) {
			setLocalError(errorMessageOf(err, "Could not update active catalogs."));
		} finally {
			setTogglingId(null);
		}
	};

	const handleRemove = async (catalog: A2UICatalogInfo) => {
		const key = `${catalog.scope}:${catalog.slug}`;
		setLocalError(undefined);
		setRemovingKey(key);
		try {
			const res = await onRemoveCatalog(catalog);
			if (res && !res.ok) setLocalError(res.error ?? "Could not remove catalog.");
		} catch (err) {
			setLocalError(errorMessageOf(err, "Could not remove catalog."));
		} finally {
			setRemovingKey(null);
		}
	};

	const renderCatalogRow = (catalog: A2UICatalogInfo) => {
		const key = `${catalog.scope}:${catalog.slug}`;
		const checkboxId = `design-catalog-${catalog.scope}-${catalog.slug}`;
		const isActive = activeSet.has(catalog.catalogId);
		const isRemoving = removingKey === key;
		const isToggling = togglingId === catalog.catalogId;
		const componentCount = catalog.components.length;

		return (
			<Item
				key={key}
				variant="outline"
				size="xs"
				data-catalog-slug={catalog.slug}
				data-catalog-scope={catalog.scope}
				className="flex-nowrap items-start"
			>
				<ItemMedia className="pt-0.5">
					<Checkbox
						id={checkboxId}
						checked={isActive}
						disabled={!hasWorkspace || isToggling || isRemoving}
						aria-label={`Activate ${catalog.title} in this workspace`}
						onCheckedChange={(checked) => void handleToggle(catalog.catalogId, Boolean(checked))}
					/>
				</ItemMedia>
				<ItemContent className="min-w-0 gap-1">
					<ItemTitle className="w-full min-w-0">
						<Label htmlFor={checkboxId} className="min-w-0 cursor-pointer truncate font-medium">
							{catalog.title}
						</Label>
					</ItemTitle>
					<ItemDescription className="truncate">
						<code className="font-mono text-xs" title={catalog.catalogId}>{catalog.catalogId}</code>
					</ItemDescription>
					<div className="flex flex-wrap items-center gap-1 pt-0.5">
						<Badge variant="outline">
							{catalog.scope === "agent" ? "Agent" : "Workspace"}
						</Badge>
						<Badge variant="secondary" title={`${componentCount} components`}>
							<span className="font-mono">{componentCount}</span>
						</Badge>
						{catalog.hasCss ? <Badge variant="outline">CSS</Badge> : null}
						{catalog.hasTokens ? <Badge variant="outline">Tokens</Badge> : null}
					</div>
				</ItemContent>
				<ItemActions className="shrink-0">
					<HoverTooltip>
						<TooltipTrigger
							render={
								<Button
									variant="ghost"
									size="icon-xs"
									data-action="catalog-remove"
									disabled={isRemoving}
									aria-label={`Remove ${catalog.title}`}
									className="text-muted-foreground hover:text-destructive"
									onClick={() => void handleRemove(catalog)}
								/>
							}
						>
							{isRemoving ? <Spinner /> : <Trash2Icon />}
						</TooltipTrigger>
						<TooltipContent>Remove catalog</TooltipContent>
					</HoverTooltip>
				</ItemActions>
			</Item>
		);
	};

	const renderGroup = (title: string, items: readonly A2UICatalogInfo[]) => {
		if (!items.length) return null;
		return (
			<div className="flex flex-col gap-2">
				<span className="text-xs font-medium text-muted-foreground">{title}</span>
				<ItemGroup className="gap-2">{items.map(renderCatalogRow)}</ItemGroup>
			</div>
		);
	};

	const importButtons = (
		<div className="flex flex-wrap items-center gap-1.5">
			{canPickFolder ? (
				<Button
					size="xs"
					variant="outline"
					data-action="catalog-import-folder"
					disabled={importingKind !== null}
					onClick={() => void handleImportFolder()}
				>
					{importingKind === "folder" ? (
						<Spinner data-icon="inline-start" />
					) : (
						<FolderOpenIcon data-icon="inline-start" />
					)}
					Import folder…
				</Button>
			) : null}
			<Button
				size="xs"
				variant="outline"
				data-action="catalog-import-files"
				disabled={importingKind !== null}
				onClick={() => fileInputRef.current?.click()}
			>
				{importingKind === "files" ? (
					<Spinner data-icon="inline-start" />
				) : (
					<UploadIcon data-icon="inline-start" />
				)}
				Import files…
			</Button>
		</div>
	);

	return (
		<div data-slot="design-catalogs-panel" className="flex flex-col gap-3">
			<input
				ref={fileInputRef}
				type="file"
				multiple
				accept=".json,.js,.css"
				className="hidden"
				onChange={(e) => {
					const picked = Array.from(e.currentTarget.files ?? []);
					e.currentTarget.value = "";
					void handleFilesSelected(picked);
				}}
			/>

			<div
				data-slot="design-catalogs-header"
				className="flex flex-col gap-2.5 border-b border-line-soft pb-2.5"
			>
				<Field>
					<FieldLabel id={scopeLabelId} className="text-xs text-muted-foreground">
						Import destination
					</FieldLabel>
					<ToggleGroup
						variant="outline"
						size="sm"
						spacing={0}
						aria-labelledby={scopeLabelId}
						className="w-full"
						value={[importScope]}
						onValueChange={(values) => {
							const next = values[0];
							if (next === "session" || next === "agent") setPreferredScope(next);
						}}
					>
						<ToggleGroupItem
							value="session"
							disabled={!hasWorkspace}
							className="min-w-0 flex-1 truncate text-xs"
						>
							This workspace
						</ToggleGroupItem>
						<ToggleGroupItem
							value="agent"
							className="min-w-0 flex-1 truncate text-xs"
						>
							Agent (shared)
						</ToggleGroupItem>
					</ToggleGroup>
				</Field>
				{importButtons}
			</div>

			{visibleError ? (
				<Alert variant="destructive">
					<AlertCircleIcon />
					<AlertDescription className="text-xs wrap-anywhere">{visibleError}</AlertDescription>
					{localError ? (
						<AlertAction>
							<Button
								variant="ghost"
								size="icon-xs"
								aria-label="Dismiss catalog error"
								onClick={() => setLocalError(undefined)}
							>
								<XIcon />
							</Button>
						</AlertAction>
					) : null}
				</Alert>
			) : null}

			{loading && catalogs.length === 0 ? (
				<ItemGroup className="gap-2">
					<Item variant="outline" size="xs">
						<ItemContent>
							<Skeleton className="h-4 w-32" />
							<Skeleton className="h-3 w-48" />
						</ItemContent>
					</Item>
					<Item variant="outline" size="xs">
						<ItemContent>
							<Skeleton className="h-4 w-28" />
							<Skeleton className="h-3 w-44" />
						</ItemContent>
					</Item>
				</ItemGroup>
			) : catalogs.length === 0 ? (
				<Empty data-state="no-catalogs" className="border-0 p-4">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<BlocksIcon />
						</EmptyMedia>
						<EmptyTitle>No catalogs imported</EmptyTitle>
						<EmptyDescription>
							Import an A2UI Catalog Pack containing{" "}
							<code className="font-mono text-xs">catalog.json</code> and{" "}
							<code className="font-mono text-xs">catalog.js</code> (plus optional{" "}
							<code className="font-mono text-xs">catalog.css</code> and{" "}
							<code className="font-mono text-xs">tokens.json</code>).
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent className="flex-row flex-wrap justify-center gap-2">
						{importButtons}
					</EmptyContent>
				</Empty>
			) : (
				<div className="flex flex-col gap-3">
					{grouped.session.length > 0 && grouped.agent.length > 0 ? (
						<>
							{renderGroup("This workspace", grouped.session)}
							{renderGroup("Agent (shared)", grouped.agent)}
						</>
					) : (
						<ItemGroup className="gap-2">
							{grouped.session.map(renderCatalogRow)}
							{grouped.agent.map(renderCatalogRow)}
						</ItemGroup>
					)}
				</div>
			)}
		</div>
	);
});

export const A2UIComponentInspector = memo(function A2UIComponentInspector({
	componentId,
	componentType,
	node,
	surface,
	file,
	converting = false,
	onClearSelection,
	onAddQuickNote,
	onConvertToHtml,
}: A2UIComponentInspectorProps) {
	const typeName = node?.component ?? componentType ?? "Component";
	const overrideCatalogId = node?.["@catalogId"];
	const effectiveCatalogId = overrideCatalogId ?? surface?.catalogId;
	const hasCatalogOverride = Boolean(overrideCatalogId && surface?.catalogId && overrideCatalogId !== surface.catalogId);
	const dataModel = surface?.dataModel ?? {};

	const resolvedProps = useMemo(() => {
		if (!node) return [];
		const out: Array<{ key: string; value: string; bindingPath?: string }> = [];
		for (const [key, raw] of Object.entries(node)) {
			if (STRUCTURAL_KEYS.has(key)) continue;
			const bindingPath = bindingPathOf(raw);
			const resolved = resolveA2UIValue(raw, dataModel);
			out.push({
				key,
				value: formatPropValue(resolved),
				...(bindingPath ? { bindingPath } : {}),
			});
		}
		return out;
	}, [node, dataModel]);

	const childrenIds = node?.children ?? [];

	return (
		<div data-slot="a2ui-component-inspector" className="flex flex-col gap-3">
			<div className="flex flex-col gap-2 border-b border-line-soft pb-2.5">
				<div className="flex flex-col gap-1">
					<div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
						<div className="flex min-w-0 items-center gap-1.5">
							<Badge variant="secondary" className="shrink-0">
								<span className="font-mono">{typeName}</span>
							</Badge>
							<code
								className="min-w-0 truncate font-mono text-xs text-muted-foreground select-text"
								title={componentId}
							>
								#{componentId}
							</code>
						</div>
						{onClearSelection ? (
							<HoverTooltip>
								<TooltipTrigger
									render={
										<Button
											variant="ghost"
											size="icon-xs"
											aria-label="Clear selection"
											onClick={onClearSelection}
										/>
									}
								>
									<XIcon />
								</TooltipTrigger>
								<TooltipContent>Clear selection</TooltipContent>
							</HoverTooltip>
						) : null}
					</div>
					{effectiveCatalogId ? (
						<div className="flex min-w-0 items-center gap-1.5">
							<code
								className="min-w-0 truncate font-mono text-xs text-muted-foreground select-text"
								title={effectiveCatalogId}
							>
								@{effectiveCatalogId}
							</code>
							{hasCatalogOverride ? (
								<Badge variant="outline" className="shrink-0">override</Badge>
							) : null}
						</div>
					) : null}
					{file ? (
						<span className="truncate font-mono text-xs text-muted-foreground">{file}</span>
					) : null}
				</div>

				<QuickNoteBar
					placeholder={`Note about #${componentId}…`}
					onAdd={onAddQuickNote}
				/>
			</div>

			<InspectorSection title="Props" badge={resolvedProps.length} defaultOpen>
				{resolvedProps.length > 0 ? (
					<dl className="flex flex-col gap-1.5">
						{resolvedProps.map(({ key, value, bindingPath }) => (
							<div
								key={key}
								className="flex flex-col gap-0.5 rounded-md border border-line-soft px-2 py-1.5 text-xs"
							>
								<div className="flex items-center justify-between gap-2">
									<dt className="shrink-0 font-mono text-muted-foreground">{key}</dt>
									{bindingPath ? (
										<Badge variant="outline" className="max-w-36 truncate" title={`Bound to ${bindingPath}`}>
											<span className="truncate font-mono">{bindingPath}</span>
										</Badge>
									) : null}
								</div>
								<dd
									className="font-mono text-foreground wrap-anywhere select-text"
									title={value}
								>
									{value}
								</dd>
							</div>
						))}
					</dl>
				) : (
					<p className="text-xs text-muted-foreground">No properties on this component.</p>
				)}
			</InspectorSection>

			{childrenIds.length > 0 ? (
				<InspectorSection title="Children" badge={childrenIds.length} defaultOpen={false}>
					<div className="flex flex-wrap gap-1">
						{childrenIds.map((childId) => (
							<Badge key={childId} variant="secondary">
								<span className="font-mono">#{childId}</span>
							</Badge>
						))}
					</div>
				</InspectorSection>
			) : null}

			{onConvertToHtml ? (
				<>
					<Separator />
					<Button
						size="xs"
						variant="outline"
						data-action="a2ui-convert-to-html"
						disabled={converting}
						className="w-full"
						onClick={() => void onConvertToHtml()}
					>
						{converting ? (
							<Spinner data-icon="inline-start" />
						) : (
							<Code2Icon data-icon="inline-start" />
						)}
						Convert to HTML
					</Button>
				</>
			) : null}
		</div>
	);
});
