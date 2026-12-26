// Standalone A2UI v1.0 Catalog Pack runtime entry for `pine:ui/v1`.
// Bundled by `pack-a2ui-catalog.mjs` into an IIFE executed strictly inside Pine Design's
// opaque-origin sandboxed iframe (`design.html`). Must never touch `window.pine`, require
// `TooltipProvider`, or import voice/speech modules (`voice-speech.ts`, `n2words`).

import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { cn } from "cn";
import {
	Activity,
	AlertCircle,
	AlertTriangle,
	ArrowLeft,
	ArrowRight,
	ArrowUpRight,
	Bell,
	BookOpen,
	Bot,
	Calendar,
	Check,
	CheckCircle2,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	ChevronUp,
	Circle,
	Clock,
	Code2,
	Copy,
	CreditCard,
	Database,
	Download,
	ExternalLink,
	Eye,
	File,
	FileText,
	Filter,
	Folder,
	GitBranch,
	Globe,
	Heart,
	Home,
	Inbox,
	Info,
	Key,
	Layers,
	Link,
	Loader2,
	Lock,
	Mail,
	MessageSquare,
	MoreHorizontal,
	Palette,
	Play,
	Plus,
	RefreshCw,
	Search,
	Send,
	Server,
	Settings,
	Shield,
	Sliders,
	Sparkles,
	Star,
	Terminal,
	Trash2,
	Upload,
	User,
	Users,
	Wand2,
	X,
	Zap,
	type LucideIcon,
} from "lucide-react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "../src/components/ui/alert";
import {
	Avatar,
	AvatarBadge,
	AvatarFallback,
	AvatarGroup,
	AvatarGroupCount,
	AvatarImage,
} from "../src/components/ui/avatar";
import { Badge } from "../src/components/ui/badge";
import { Button } from "../src/components/ui/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "../src/components/ui/card";
import { Checkbox } from "../src/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../src/components/ui/collapsible";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "../src/components/ui/empty";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSeparator,
	FieldSet,
	FieldTitle,
} from "../src/components/ui/field";
import { Input } from "../src/components/ui/input";
import {
	Item,
	ItemActions,
	ItemContent,
	ItemDescription,
	ItemFooter,
	ItemGroup,
	ItemHeader,
	ItemMedia,
	ItemSeparator,
	ItemTitle,
} from "../src/components/ui/item";
import { Label } from "../src/components/ui/label";
import { Progress, ProgressLabel, ProgressValue } from "../src/components/ui/progress";
import { ScrollArea } from "../src/components/ui/scroll-area";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
} from "../src/components/ui/select";
import { Separator } from "../src/components/ui/separator";
import { Slider } from "../src/components/ui/slider";
import { Switch } from "../src/components/ui/switch";
import {
	Table,
	TableBody,
	TableCaption,
	TableCell,
	TableFooter,
	TableHead,
	TableHeader,
	TableRow,
} from "../src/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../src/components/ui/tabs";
import { Textarea } from "../src/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "../src/components/ui/toggle-group";

export const CATALOG_ID = "pine:ui/v1";
export const CATALOG_TITLE = "Pine UI (shadcn)";

export interface A2UIComponentNode {
	id: string;
	component: string;
	"@catalogId"?: string;
	children?: string[] | { componentId?: string; path?: string; explicitList?: string[] };
	child?: string;
	[key: string]: unknown;
}

export interface A2UIActionEvent {
	name: string;
	surfaceId: string;
	sourceComponentId: string;
	catalogId: string;
	timestamp: string;
	context?: Record<string, unknown>;
}

export interface A2UIExternalMountRequest {
	surfaceId: string;
	catalogId: string;
	rootId: string;
	components: Record<string, A2UIComponentNode>;
	dataModel: Record<string, unknown>;
	onAction?: (action: A2UIActionEvent) => void;
}

export type A2UIExternalHandle =
	| {
			update?: (next: {
				rootId: string;
				components: Record<string, A2UIComponentNode>;
				dataModel: Record<string, unknown>;
			}) => void;
			unmount?: () => void;
	  }
	| (() => void)
	| void;

export type RenderExternalFn = (
	container: HTMLElement,
	request: A2UIExternalMountRequest,
) => A2UIExternalHandle;

export interface PineA2UIMountInitial {
	surfaceId: string;
	catalogId?: string;
	rootId: string;
	components: Record<string, A2UIComponentNode>;
	dataModel: Record<string, unknown>;
	renderExternal?: RenderExternalFn;
	onAction?: (action: A2UIActionEvent) => void;
}

export interface PineA2UIMountUpdate {
	rootId: string;
	components: Record<string, A2UIComponentNode>;
	dataModel: Record<string, unknown>;
	catalogId?: string;
	renderExternal?: RenderExternalFn;
	onAction?: (action: A2UIActionEvent) => void;
}

export interface PineA2UICatalogAdapter {
	catalogId: string;
	title?: string;
	mount(
		container: HTMLElement,
		initial: PineA2UIMountInitial,
	): {
		update(next: PineA2UIMountUpdate): void;
		unmount(): void;
	};
}

declare global {
	// eslint-disable-next-line no-var
	var __PINE_A2UI_CATALOGS__: Record<string, PineA2UICatalogAdapter> | undefined;
}

// ---- RFC 6901 JSON Pointer & A2UI data binding resolution ------------------------------------------

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Resolves an RFC 6901 JSON Pointer against `dataModel` (or a scoped relative base). */
function resolvePointer(root: unknown, pointer: string, scopePrefix?: string): unknown {
	const full =
		pointer.startsWith("/") || pointer === ""
			? pointer
			: scopePrefix
				? `${scopePrefix.replace(/\/$/, "")}/${pointer}`
				: `/${pointer}`;
	if (full === "" || full === "/") return root;
	const parts = full
		.slice(1)
		.split("/")
		.map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
	let current: unknown = root;
	for (const seg of parts) {
		if (current === null || current === undefined) return undefined;
		if (UNSAFE_KEYS.has(seg)) return undefined;
		if (Array.isArray(current)) {
			const idx = Number(seg);
			if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return undefined;
			current = current[idx];
		} else if (typeof current === "object") {
			if (!Object.prototype.hasOwnProperty.call(current, seg)) return undefined;
			current = (current as Record<string, unknown>)[seg];
		} else {
			return undefined;
		}
	}
	return current;
}

function extractBindingPath(raw: unknown): string | undefined {
	if (isPlainRecord(raw) && typeof raw.path === "string") return raw.path;
	return undefined;
}

function resolveValue(raw: unknown, dataModel: Record<string, unknown>, scopePrefix?: string): unknown {
	if (raw === null || raw === undefined) return raw;
	if (Array.isArray(raw)) {
		return raw.map((item) => resolveValue(item, dataModel, scopePrefix));
	}
	if (!isPlainRecord(raw)) return raw;

	if (typeof raw.path === "string") {
		const resolved = resolvePointer(dataModel, raw.path, scopePrefix);
		if (resolved !== undefined) return resolved;
		if ("literalString" in raw) return raw.literalString;
		if ("literalNumber" in raw) return raw.literalNumber;
		if ("literalBoolean" in raw) return raw.literalBoolean;
		if ("literalArray" in raw) return raw.literalArray;
		if ("default" in raw) return raw.default;
		return undefined;
	}
	if ("literalString" in raw && Object.keys(raw).length === 1) return raw.literalString;
	if ("literalNumber" in raw && Object.keys(raw).length === 1) return raw.literalNumber;
	if ("literalBoolean" in raw && Object.keys(raw).length === 1) return raw.literalBoolean;
	if ("literalArray" in raw && Object.keys(raw).length === 1) return raw.literalArray;

	const out: Record<string, unknown> = {};
	for (const [key, val] of Object.entries(raw)) {
		out[key] = resolveValue(val, dataModel, scopePrefix);
	}
	return out;
}

function asString(value: unknown): string | undefined {
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	return undefined;
}

function asNumber(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string" && value.trim() !== "") {
		const n = Number(value);
		if (Number.isFinite(n)) return n;
	}
	return undefined;
}

function asBoolean(value: unknown): boolean | undefined {
	if (typeof value === "boolean") return value;
	if (value === "true") return true;
	if (value === "false") return false;
	return undefined;
}

function asStringArray(value: unknown): string[] | undefined {
	if (Array.isArray(value)) {
		return value.map((item) => asString(item)).filter((item): item is string => item !== undefined);
	}
	const single = asString(value);
	return single !== undefined ? [single] : undefined;
}

function buildActionDispatcher(
	ctx: SurfaceRenderContext,
	node: A2UIComponentNode,
	fallbackName: string,
	scopePrefix?: string,
): (extra?: Record<string, unknown>) => void {
	return (extra?: Record<string, unknown>) => {
		if (!ctx.onAction) return;
		const rawAction = node.action;
		let name = fallbackName;
		let resolvedContext: Record<string, unknown> | undefined;

		if (typeof rawAction === "string" && rawAction.trim()) {
			name = rawAction.trim();
		} else if (isPlainRecord(rawAction)) {
			const maybeName = asString(resolveValue(rawAction.name ?? rawAction.event, ctx.dataModel, scopePrefix));
			if (maybeName) name = maybeName;
			if (isPlainRecord(rawAction.context)) {
				const resolved = resolveValue(rawAction.context, ctx.dataModel, scopePrefix);
				if (isPlainRecord(resolved)) resolvedContext = resolved;
			} else if (Array.isArray(rawAction.context)) {
				const ctxMap: Record<string, unknown> = {};
				for (const entry of rawAction.context) {
					if (isPlainRecord(entry) && typeof entry.key === "string") {
						ctxMap[entry.key] = resolveValue(entry.value, ctx.dataModel, scopePrefix);
					}
				}
				resolvedContext = ctxMap;
			}
		}

		const mergedContext =
			resolvedContext || extra ? { ...(resolvedContext ?? {}), ...(extra ?? {}) } : undefined;

		ctx.onAction({
			name,
			surfaceId: ctx.surfaceId,
			sourceComponentId: node.id,
			catalogId: node["@catalogId"] || ctx.catalogId,
			timestamp: new Date().toISOString(),
			...(mergedContext ? { context: mergedContext } : {}),
		});
	};
}

// ---- Curated Lucide icon registry ------------------------------------------------------------------

const ICON_ENTRIES: ReadonlyArray<readonly [string, LucideIcon]> = [
	["activity", Activity],
	["alertcircle", AlertCircle],
	["alerttriangle", AlertTriangle],
	["arrowleft", ArrowLeft],
	["arrowright", ArrowRight],
	["arrowupright", ArrowUpRight],
	["bell", Bell],
	["bookopen", BookOpen],
	["bot", Bot],
	["calendar", Calendar],
	["check", Check],
	["checkcircle", CheckCircle2],
	["checkcircle2", CheckCircle2],
	["chevrondown", ChevronDown],
	["chevronleft", ChevronLeft],
	["chevronright", ChevronRight],
	["chevronup", ChevronUp],
	["circle", Circle],
	["clock", Clock],
	["code", Code2],
	["code2", Code2],
	["copy", Copy],
	["creditcard", CreditCard],
	["database", Database],
	["download", Download],
	["externallink", ExternalLink],
	["eye", Eye],
	["file", File],
	["filetext", FileText],
	["filter", Filter],
	["folder", Folder],
	["gitbranch", GitBranch],
	["globe", Globe],
	["heart", Heart],
	["home", Home],
	["inbox", Inbox],
	["info", Info],
	["key", Key],
	["layers", Layers],
	["link", Link],
	["loader", Loader2],
	["loader2", Loader2],
	["lock", Lock],
	["mail", Mail],
	["messagesquare", MessageSquare],
	["morehorizontal", MoreHorizontal],
	["palette", Palette],
	["play", Play],
	["plus", Plus],
	["refresh", RefreshCw],
	["refreshcw", RefreshCw],
	["search", Search],
	["send", Send],
	["server", Server],
	["settings", Settings],
	["shield", Shield],
	["sliders", Sliders],
	["sparkles", Sparkles],
	["star", Star],
	["terminal", Terminal],
	["trash", Trash2],
	["trash2", Trash2],
	["upload", Upload],
	["user", User],
	["users", Users],
	["wand", Wand2],
	["wand2", Wand2],
	["x", X],
	["zap", Zap],
];

const ICON_MAP = new Map<string, LucideIcon>(ICON_ENTRIES);

function lookupIcon(name: unknown): LucideIcon | undefined {
	const str = asString(name);
	if (!str) return undefined;
	const normalized = str.trim().toLowerCase().replace(/[-_\s]+/g, "");
	return ICON_MAP.get(normalized);
}

function renderInlineIcon(name: unknown, className?: string): React.ReactNode {
	const Comp = lookupIcon(name);
	if (!Comp) return null;
	return <Comp className={cn("size-4 shrink-0", className)} aria-hidden="true" />;
}

// ---- Layout & styling utility maps (scanned by Tailwind v4 during pack) ----------------------------

const GAP_CLASSES: Record<string, string> = {
	none: "gap-0",
	xs: "gap-1",
	sm: "gap-2",
	md: "gap-4",
	lg: "gap-6",
	xl: "gap-8",
};

const PADDING_CLASSES: Record<string, string> = {
	none: "p-0",
	xs: "p-2",
	sm: "p-3",
	md: "p-4",
	lg: "p-6",
	xl: "p-8",
};

const ALIGN_CLASSES: Record<string, string> = {
	start: "items-start",
	center: "items-center",
	end: "items-end",
	stretch: "items-stretch",
	baseline: "items-baseline",
};

const JUSTIFY_CLASSES: Record<string, string> = {
	start: "justify-start",
	center: "justify-center",
	end: "justify-end",
	between: "justify-between",
	around: "justify-around",
	evenly: "justify-evenly",
};

const GRID_COLS_CLASSES: Record<string, string> = {
	"1": "grid-cols-1",
	"2": "grid-cols-2",
	"3": "grid-cols-3",
	"4": "grid-cols-4",
	"5": "grid-cols-5",
	"6": "grid-cols-6",
	auto: "grid-cols-[repeat(auto-fit,minmax(14rem,1fr))]",
};

const SURFACE_CLASSES: Record<string, string> = {
	transparent: "bg-transparent",
	background: "bg-background text-foreground",
	card: "bg-card text-card-foreground",
	muted: "bg-muted text-foreground",
	secondary: "bg-secondary text-secondary-foreground",
};

const ROUNDED_CLASSES: Record<string, string> = {
	none: "rounded-none",
	sm: "rounded-sm",
	md: "rounded-md",
	lg: "rounded-lg",
	xl: "rounded-xl",
	full: "rounded-full",
};

const MAX_WIDTH_CLASSES: Record<string, string> = {
	sm: "max-w-sm",
	md: "max-w-md",
	lg: "max-w-lg",
	xl: "max-w-xl",
	"2xl": "max-w-2xl",
	full: "max-w-full",
};

const TEXT_SIZE_CLASSES: Record<string, string> = {
	xs: "text-xs",
	sm: "text-sm",
	base: "text-base",
	read: "text-read",
	lg: "text-lg",
};

const TEXT_TONE_CLASSES: Record<string, string> = {
	default: "text-foreground",
	muted: "text-muted-foreground",
	faint: "text-faint",
	primary: "text-primary",
	destructive: "text-destructive",
	warn: "text-warn",
	info: "text-info",
	add: "text-add",
};

const TEXT_WEIGHT_CLASSES: Record<string, string> = {
	normal: "font-normal",
	medium: "font-medium",
	semibold: "font-semibold",
	bold: "font-bold",
};

const TEXT_ALIGN_CLASSES: Record<string, string> = {
	left: "text-left",
	center: "text-center",
	right: "text-right",
};

const ICON_SIZE_CLASSES: Record<string, string> = {
	xs: "size-3",
	sm: "size-3.5",
	md: "size-4",
	lg: "size-5",
};

// ---- Render context & foreign catalog host ---------------------------------------------------------

interface SurfaceRenderContext {
	surfaceId: string;
	catalogId: string;
	components: Record<string, A2UIComponentNode>;
	dataModel: Record<string, unknown>;
	renderExternal?: RenderExternalFn;
	onAction?: (action: A2UIActionEvent) => void;
}

function ExternalCatalogHost({
	node,
	ctx,
}: {
	node: A2UIComponentNode;
	ctx: SurfaceRenderContext;
}) {
	const foreignCatalogId = node["@catalogId"] || ctx.catalogId;
	const hostRef = React.useRef<HTMLDivElement | null>(null);
	const handleRef = React.useRef<A2UIExternalHandle>(undefined);
	const [missing, setMissing] = React.useState(false);

	React.useEffect(() => {
		const el = hostRef.current;
		if (!el) return;
		setMissing(false);

		const req: A2UIExternalMountRequest = {
			surfaceId: ctx.surfaceId,
			catalogId: foreignCatalogId,
			rootId: node.id,
			components: ctx.components,
			dataModel: ctx.dataModel,
			onAction: ctx.onAction,
		};

		let handle: A2UIExternalHandle = undefined;
		if (ctx.renderExternal) {
			handle = ctx.renderExternal(el, req);
		} else {
			const adapter = globalThis.__PINE_A2UI_CATALOGS__?.[foreignCatalogId];
			if (adapter) {
				handle = adapter.mount(el, req);
			} else {
				setMissing(true);
			}
		}
		handleRef.current = handle;

		return () => {
			const current = handleRef.current;
			handleRef.current = undefined;
			if (typeof current === "function") {
				current();
			} else if (current && typeof current.unmount === "function") {
				current.unmount();
			}
		};
	}, [foreignCatalogId, node.id, ctx.renderExternal, ctx.surfaceId]);

	React.useEffect(() => {
		const current = handleRef.current;
		if (current && typeof current === "object" && typeof current.update === "function") {
			current.update({
				rootId: node.id,
				components: ctx.components,
				dataModel: ctx.dataModel,
			});
		}
	}, [node.id, ctx.components, ctx.dataModel]);

	return (
		<div
			ref={hostRef}
			data-a2ui-id={node.id}
			data-a2ui-type={node.component}
			data-a2ui-catalog={foreignCatalogId}
			data-a2ui-external="true"
		>
			{missing ? (
				<div className="rounded-lg border border-dashed border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
					Missing catalog <code className="font-mono">{foreignCatalogId}</code> for{" "}
					<code className="font-mono">{node.component}</code>
				</div>
			) : null}
		</div>
	);
}

// ---- Interactive stateful wrappers -----------------------------------------------------------------

function A2UIInput({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
}) {
	const externalValue = asString(props.value);
	const [val, setVal] = React.useState(externalValue ?? asString(props.defaultValue) ?? "");
	React.useEffect(() => {
		if (externalValue !== undefined) setVal(externalValue);
	}, [externalValue]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);

	return (
		<Input
			{...a2uiAttrs}
			type={asString(props.type) ?? "text"}
			value={val}
			placeholder={asString(props.placeholder)}
			disabled={asBoolean(props.disabled)}
			readOnly={asBoolean(props.readOnly)}
			aria-invalid={asBoolean(props.invalid) || undefined}
			className={asString(props.className)}
			onChange={(e) => {
				const next = e.target.value;
				setVal(next);
				dispatch({ value: next, ...(valuePath ? { path: valuePath } : {}) });
			}}
			onKeyDown={(e) => {
				if (e.key === "Enter") {
					const submitDispatch = buildActionDispatcher(ctx, node, "submit", scopePrefix);
					submitDispatch({ value: val, ...(valuePath ? { path: valuePath } : {}) });
				}
			}}
		/>
	);
}

function A2UITextarea({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
}) {
	const externalValue = asString(props.value);
	const [val, setVal] = React.useState(externalValue ?? asString(props.defaultValue) ?? "");
	React.useEffect(() => {
		if (externalValue !== undefined) setVal(externalValue);
	}, [externalValue]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);

	return (
		<Textarea
			{...a2uiAttrs}
			value={val}
			rows={asNumber(props.rows)}
			placeholder={asString(props.placeholder)}
			disabled={asBoolean(props.disabled)}
			readOnly={asBoolean(props.readOnly)}
			aria-invalid={asBoolean(props.invalid) || undefined}
			className={asString(props.className)}
			onChange={(e) => {
				const next = e.target.value;
				setVal(next);
				dispatch({ value: next, ...(valuePath ? { path: valuePath } : {}) });
			}}
		/>
	);
}

function A2UISwitch({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
}) {
	const externalChecked = asBoolean(props.checked);
	const [checked, setChecked] = React.useState(externalChecked ?? asBoolean(props.defaultChecked) ?? false);
	React.useEffect(() => {
		if (externalChecked !== undefined) setChecked(externalChecked);
	}, [externalChecked]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const checkedPath = extractBindingPath(node.checked);
	const labelText = asString(props.label);
	const size = props.size === "sm" ? "sm" : "default";

	const control = (
		<Switch
			{...(labelText ? {} : a2uiAttrs)}
			checked={checked}
			size={size}
			disabled={asBoolean(props.disabled)}
			className={labelText ? undefined : asString(props.className)}
			onCheckedChange={(next) => {
				setChecked(next);
				dispatch({ checked: next, ...(checkedPath ? { path: checkedPath } : {}) });
			}}
		/>
	);

	if (!labelText) return control;
	return (
		<label
			{...a2uiAttrs}
			className={cn("inline-flex cursor-pointer items-center gap-2 text-sm text-foreground", asString(props.className))}
		>
			{control}
			<span>{labelText}</span>
		</label>
	);
}

function A2UICheckbox({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
}) {
	const externalChecked = asBoolean(props.checked);
	const [checked, setChecked] = React.useState(externalChecked ?? asBoolean(props.defaultChecked) ?? false);
	React.useEffect(() => {
		if (externalChecked !== undefined) setChecked(externalChecked);
	}, [externalChecked]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const checkedPath = extractBindingPath(node.checked);
	const labelText = asString(props.label);

	const control = (
		<Checkbox
			{...(labelText ? {} : a2uiAttrs)}
			checked={checked}
			disabled={asBoolean(props.disabled)}
			aria-invalid={asBoolean(props.invalid) || undefined}
			className={labelText ? undefined : asString(props.className)}
			onCheckedChange={(next) => {
				const boolVal = Boolean(next);
				setChecked(boolVal);
				dispatch({ checked: boolVal, ...(checkedPath ? { path: checkedPath } : {}) });
			}}
		/>
	);

	if (!labelText) return control;
	return (
		<label
			{...a2uiAttrs}
			className={cn("inline-flex cursor-pointer items-center gap-2 text-sm text-foreground", asString(props.className))}
		>
			{control}
			<span>{labelText}</span>
		</label>
	);
}

function normalizeSliderValue(raw: unknown, fallback: number): number[] {
	if (Array.isArray(raw)) {
		const nums = raw.map((v) => asNumber(v)).filter((v): v is number => v !== undefined);
		if (nums.length > 0) return nums;
	}
	const single = asNumber(raw);
	return [single !== undefined ? single : fallback];
}

function A2UISlider({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
}) {
	const min = asNumber(props.min) ?? 0;
	const max = asNumber(props.max) ?? 100;
	const step = asNumber(props.step) ?? 1;
	const hasExternal = props.value !== undefined;
	const externalVal = React.useMemo(
		() => (hasExternal ? normalizeSliderValue(props.value, min) : undefined),
		[hasExternal, props.value, min],
	);
	const [val, setVal] = React.useState<number[]>(
		() => externalVal ?? normalizeSliderValue(props.defaultValue, min),
	);

	React.useEffect(() => {
		if (externalVal !== undefined) setVal(externalVal);
	}, [externalVal]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);

	return (
		<Slider
			{...a2uiAttrs}
			value={val}
			min={min}
			max={max}
			step={step}
			disabled={asBoolean(props.disabled)}
			className={asString(props.className)}
			onValueChange={(next) => {
				const arr = Array.isArray(next) ? [...next] : [Number(next)];
				setVal(arr);
				dispatch({
					value: arr.length === 1 ? arr[0] : arr,
					...(valuePath ? { path: valuePath } : {}),
				});
			}}
		/>
	);
}

interface NormalizedSelectOption {
	value: string;
	label: string;
	disabled?: boolean;
	group?: string;
}

function normalizeSelectOptions(raw: unknown): NormalizedSelectOption[] {
	if (!Array.isArray(raw)) return [];
	const out: NormalizedSelectOption[] = [];
	for (const item of raw) {
		if (typeof item === "string") {
			out.push({ value: item, label: item });
		} else if (isPlainRecord(item)) {
			const value = asString(item.value);
			if (value === undefined) continue;
			const label = asString(item.label ?? item.text) ?? value;
			out.push({
				value,
				label,
				disabled: asBoolean(item.disabled),
				group: asString(item.group),
			});
		}
	}
	return out;
}

function collectSelectItemLabels(
	nodeId: string,
	ctx: SurfaceRenderContext,
	scopePrefix: string | undefined,
	out: Record<string, string>,
	seen: Set<string>,
): void {
	if (seen.has(nodeId)) return;
	seen.add(nodeId);
	const childNode = ctx.components[nodeId];
	if (!childNode) return;
	if (childNode.component === "SelectItem") {
		const value = asString(resolveValue(childNode.value, ctx.dataModel, scopePrefix));
		const label = asString(resolveValue(childNode.label ?? childNode.text, ctx.dataModel, scopePrefix));
		if (value !== undefined) {
			out[value] = label ?? value;
		}
	}
	const childIds = getChildIds(childNode);
	for (const cid of childIds) {
		collectSelectItemLabels(cid, ctx, scopePrefix, out, seen);
	}
}

function A2UISelect({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
	renderedChildren,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
	renderedChildren: React.ReactNode;
}) {
	const options = React.useMemo(() => normalizeSelectOptions(props.options), [props.options]);
	const itemsMap = React.useMemo(() => {
		const map: Record<string, string> = {};
		for (const opt of options) map[opt.value] = opt.label;
		collectSelectItemLabels(node.id, ctx, scopePrefix, map, new Set());
		return map;
	}, [options, node.id, ctx, scopePrefix]);

	const externalValue = asString(props.value);
	const initialVal = externalValue ?? asString(props.defaultValue) ?? null;
	const [val, setVal] = React.useState<string | null>(initialVal);

	React.useEffect(() => {
		if (externalValue !== undefined) setVal(externalValue);
	}, [externalValue]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);
	const placeholder = asString(props.placeholder) ?? "Select...";
	const size = props.size === "sm" ? "sm" : "default";
	const hasChildren = getChildIds(node).length > 0;

	const grouped = React.useMemo(() => {
		const groups = new Map<string, NormalizedSelectOption[]>();
		for (const opt of options) {
			const g = opt.group ?? "";
			const list = groups.get(g) ?? [];
			list.push(opt);
			groups.set(g, list);
		}
		return groups;
	}, [options]);

	return (
		<div {...a2uiAttrs} className={cn("inline-flex w-fit max-w-full", asString(props.className))}>
			<Select
				items={itemsMap}
				value={val}
				disabled={asBoolean(props.disabled)}
				onValueChange={(next) => {
					const nextStr = next === null || next === undefined ? null : String(next);
					setVal(nextStr);
					dispatch({
						value: nextStr,
						label: nextStr !== null ? (itemsMap[nextStr] ?? nextStr) : null,
						...(valuePath ? { path: valuePath } : {}),
					});
				}}
			>
				{hasChildren ? (
					renderedChildren
				) : (
					<>
						<SelectTrigger size={size} className={asString(props.triggerClassName)}>
							<SelectValue placeholder={placeholder} />
						</SelectTrigger>
						<SelectContent>
							{[...grouped.entries()].map(([groupName, groupOpts], gIdx) =>
								groupName ? (
									<SelectGroup key={groupName}>
										{gIdx > 0 ? <SelectSeparator /> : null}
										<SelectLabel>{groupName}</SelectLabel>
										{groupOpts.map((opt) => (
											<SelectItem key={opt.value} value={opt.value} disabled={opt.disabled}>
												{opt.label}
											</SelectItem>
										))}
									</SelectGroup>
								) : (
									<React.Fragment key="__ungrouped">
										{groupOpts.map((opt) => (
											<SelectItem key={opt.value} value={opt.value} disabled={opt.disabled}>
												{opt.label}
											</SelectItem>
										))}
									</React.Fragment>
								),
							)}
						</SelectContent>
					</>
				)}
			</Select>
		</div>
	);
}

interface ShorthandTabItem {
	value: string;
	label: string;
	icon?: string;
	disabled?: boolean;
	contentId?: string;
	content?: string;
}

function normalizeTabs(raw: unknown): ShorthandTabItem[] {
	if (!Array.isArray(raw)) return [];
	const out: ShorthandTabItem[] = [];
	for (const entry of raw) {
		if (!isPlainRecord(entry)) continue;
		const value = asString(entry.value ?? entry.id);
		if (!value) continue;
		out.push({
			value,
			label: asString(entry.label ?? entry.title) ?? value,
			icon: asString(entry.icon),
			disabled: asBoolean(entry.disabled),
			contentId: asString(entry.contentId ?? entry.child),
			content: asString(entry.content ?? entry.text),
		});
	}
	return out;
}

function A2UITabs({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
	visited,
	renderedChildren,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
	visited: Set<string>;
	renderedChildren: React.ReactNode;
}) {
	const tabs = React.useMemo(() => normalizeTabs(props.tabs), [props.tabs]);
	const externalValue = asString(props.value);
	const defaultVal = externalValue ?? asString(props.defaultValue) ?? tabs[0]?.value ?? "";
	const [val, setVal] = React.useState(defaultVal);

	React.useEffect(() => {
		if (externalValue !== undefined) setVal(externalValue);
	}, [externalValue]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);
	const orientation = props.orientation === "vertical" ? "vertical" : "horizontal";
	const variant = props.variant === "line" ? "line" : "default";
	const hasChildren = getChildIds(node).length > 0;

	return (
		<Tabs
			{...a2uiAttrs}
			value={val}
			orientation={orientation}
			className={asString(props.className)}
			onValueChange={(next) => {
				const nextStr = String(next);
				setVal(nextStr);
				dispatch({ value: nextStr, ...(valuePath ? { path: valuePath } : {}) });
			}}
		>
			{hasChildren ? (
				renderedChildren
			) : (
				<>
					<TabsList variant={variant}>
						{tabs.map((tab) => (
							<TabsTrigger key={tab.value} value={tab.value} disabled={tab.disabled}>
								{renderInlineIcon(tab.icon)}
								{tab.label}
							</TabsTrigger>
						))}
					</TabsList>
					{tabs.map((tab) => (
						<TabsContent key={tab.value} value={tab.value}>
							{tab.contentId ? renderNode(tab.contentId, ctx, visited, scopePrefix) : tab.content}
						</TabsContent>
					))}
				</>
			)}
		</Tabs>
	);
}

function A2UIToggleGroup({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
	renderedChildren,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
	renderedChildren: React.ReactNode;
}) {
	const externalValue = props.value !== undefined ? asStringArray(props.value) : undefined;
	const [val, setVal] = React.useState<string[]>(
		() => externalValue ?? asStringArray(props.defaultValue) ?? [],
	);
	React.useEffect(() => {
		if (externalValue !== undefined) setVal(externalValue);
	}, [externalValue]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);
	const variant = props.variant === "outline" ? "outline" : "default";
	const size = props.size === "sm" || props.size === "lg" ? props.size : "default";
	const spacing = asNumber(props.spacing) ?? 2;
	const orientation = props.orientation === "vertical" ? "vertical" : "horizontal";
	const multiple = asBoolean(props.multiple) ?? false;
	const hasChildren = getChildIds(node).length > 0;
	const options = Array.isArray(props.options) ? props.options : [];

	return (
		<ToggleGroup
			{...a2uiAttrs}
			value={val}
			multiple={multiple}
			variant={variant}
			size={size}
			spacing={spacing}
			orientation={orientation}
			disabled={asBoolean(props.disabled)}
			className={asString(props.className)}
			onValueChange={(next) => {
				const nextArr = next.map((v) => String(v));
				setVal(nextArr);
				dispatch({
					value: multiple ? nextArr : (nextArr[0] ?? null),
					values: nextArr,
					...(valuePath ? { path: valuePath } : {}),
				});
			}}
		>
			{hasChildren
				? renderedChildren
				: options.map((entry, idx) => {
						if (typeof entry === "string") {
							return (
								<ToggleGroupItem key={entry} value={entry}>
									{entry}
								</ToggleGroupItem>
							);
						}
						if (!isPlainRecord(entry)) return null;
						const itemValue = asString(entry.value) ?? String(idx);
						const itemLabel = asString(entry.label ?? entry.text);
						return (
							<ToggleGroupItem
								key={itemValue}
								value={itemValue}
								disabled={asBoolean(entry.disabled)}
								aria-label={asString(entry.ariaLabel) ?? itemLabel ?? itemValue}
							>
								{renderInlineIcon(entry.icon)}
								{itemLabel}
							</ToggleGroupItem>
						);
					})}
		</ToggleGroup>
	);
}

function A2UICollapsible({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
	renderedChildren,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
	renderedChildren: React.ReactNode;
}) {
	const externalOpen = asBoolean(props.open);
	const [open, setOpen] = React.useState(externalOpen ?? asBoolean(props.defaultOpen) ?? false);
	React.useEffect(() => {
		if (externalOpen !== undefined) setOpen(externalOpen);
	}, [externalOpen]);

	const dispatch = buildActionDispatcher(ctx, node, "toggle", scopePrefix);
	const openPath = extractBindingPath(node.open);
	const title = asString(props.title);
	const childNodes = getChildIds(node).map((cid) => ctx.components[cid]).filter(Boolean);
	const usesComposableParts = childNodes.some(
		(c) => c.component === "CollapsibleTrigger" || c.component === "CollapsibleContent",
	);

	return (
		<Collapsible
			{...a2uiAttrs}
			open={open}
			disabled={asBoolean(props.disabled)}
			className={cn("w-full", asString(props.className))}
			onOpenChange={(next) => {
				setOpen(next);
				dispatch({ open: next, ...(openPath ? { path: openPath } : {}) });
			}}
		>
			{usesComposableParts ? (
				renderedChildren
			) : (
				<>
					<CollapsibleTrigger className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted">
						<span>{title ?? "Details"}</span>
						<ChevronDown
							className={cn(
								"size-4 shrink-0 text-muted-foreground transition-transform",
								open && "rotate-180",
							)}
						/>
					</CollapsibleTrigger>
					<CollapsibleContent className="pt-2">{renderedChildren}</CollapsibleContent>
				</>
			)}
		</Collapsible>
	);
}

// ---- Tree traversal & component renderer -----------------------------------------------------------

function getChildIds(node: A2UIComponentNode): string[] {
	if (Array.isArray(node.children)) {
		return node.children.filter((id): id is string => typeof id === "string");
	}
	if (isPlainRecord(node.children) && Array.isArray(node.children.explicitList)) {
		return node.children.explicitList.filter((id): id is string => typeof id === "string");
	}
	if (typeof node.child === "string") return [node.child];
	return [];
}

function renderChildren(
	node: A2UIComponentNode,
	ctx: SurfaceRenderContext,
	visited: Set<string>,
	scopePrefix?: string,
): React.ReactNode {
	// Template children: `{ componentId, path }` expands once per item in a dataModel array/object
	if (
		isPlainRecord(node.children) &&
		typeof node.children.componentId === "string" &&
		typeof node.children.path === "string"
	) {
		const templateId = node.children.componentId;
		const basePath = node.children.path.replace(/\/$/, "");
		const collection = resolvePointer(ctx.dataModel, basePath, scopePrefix);
		if (Array.isArray(collection)) {
			return collection.map((_, idx) => (
				<React.Fragment key={`${templateId}:${idx}`}>
					{renderNode(templateId, ctx, visited, `${basePath}/${idx}`)}
				</React.Fragment>
			));
		}
		if (isPlainRecord(collection)) {
			return Object.keys(collection).map((key) => (
				<React.Fragment key={`${templateId}:${key}`}>
					{renderNode(templateId, ctx, visited, `${basePath}/${key}`)}
				</React.Fragment>
			));
		}
		return null;
	}

	const ids = getChildIds(node);
	if (ids.length === 0) return null;
	return ids.map((cid) => (
		<React.Fragment key={cid}>{renderNode(cid, ctx, visited, scopePrefix)}</React.Fragment>
	));
}

function renderNode(
	id: string,
	ctx: SurfaceRenderContext,
	visited: Set<string>,
	scopePrefix?: string,
): React.ReactNode {
	if (visited.has(id)) return null;
	const node = ctx.components[id];
	if (!node) return null;

	const nodeCatalogId = node["@catalogId"];
	if (nodeCatalogId && nodeCatalogId !== ctx.catalogId) {
		return <ExternalCatalogHost key={id} node={node} ctx={ctx} />;
	}

	const nextVisited = new Set(visited);
	nextVisited.add(id);

	const effectiveCatalog = nodeCatalogId || ctx.catalogId;
	const a2uiAttrs = {
		"data-a2ui-id": id,
		"data-a2ui-type": node.component,
		"data-a2ui-catalog": effectiveCatalog,
	};

	const props: Record<string, unknown> = {};
	for (const [key, val] of Object.entries(node)) {
		if (key === "id" || key === "component" || key === "@catalogId" || key === "children" || key === "child" || key === "action") {
			continue;
		}
		props[key] = resolveValue(val, ctx.dataModel, scopePrefix);
	}

	const children = renderChildren(node, ctx, nextVisited, scopePrefix);
	const className = asString(props.className);
	const textContent = asString(props.text ?? props.label ?? props.content);

	switch (node.component) {
		// ---- Layout & Typography Primitives ----
		case "Stack": {
			const dir = props.direction === "horizontal" ? "flex-row" : "flex-col";
			const gap = GAP_CLASSES[asString(props.gap) ?? "md"] ?? "gap-4";
			const align = ALIGN_CLASSES[asString(props.align) ?? ""] ?? "";
			const justify = JUSTIFY_CLASSES[asString(props.justify) ?? ""] ?? "";
			const pad = PADDING_CLASSES[asString(props.padding) ?? ""] ?? "";
			const wrap = asBoolean(props.wrap) ? "flex-wrap" : "";
			const full = asBoolean(props.fullWidth) ? "w-full" : "";
			return (
				<div {...a2uiAttrs} className={cn("flex", dir, gap, align, justify, pad, wrap, full, className)}>
					{children}
				</div>
			);
		}
		case "Grid": {
			const colsKey = asString(props.columns) ?? "2";
			const cols = GRID_COLS_CLASSES[colsKey] ?? "grid-cols-2";
			const gap = GAP_CLASSES[asString(props.gap) ?? "md"] ?? "gap-4";
			const align = ALIGN_CLASSES[asString(props.align) ?? ""] ?? "";
			const pad = PADDING_CLASSES[asString(props.padding) ?? ""] ?? "";
			return (
				<div {...a2uiAttrs} className={cn("grid", cols, gap, align, pad, className)}>
					{children}
				</div>
			);
		}
		case "Box": {
			const pad = PADDING_CLASSES[asString(props.padding) ?? "none"] ?? "";
			const surface = SURFACE_CLASSES[asString(props.surface) ?? "transparent"] ?? "";
			const rounded = ROUNDED_CLASSES[asString(props.rounded) ?? "none"] ?? "";
			const maxW = MAX_WIDTH_CLASSES[asString(props.maxWidth) ?? ""] ?? "";
			const bordered = asBoolean(props.bordered) ? "border border-border" : "";
			const centered = asBoolean(props.centered) ? "mx-auto w-full" : "";
			return (
				<div {...a2uiAttrs} className={cn(pad, surface, rounded, maxW, bordered, centered, className)}>
					{children}
				</div>
			);
		}
		case "Text": {
			const size = TEXT_SIZE_CLASSES[asString(props.size) ?? "sm"] ?? "text-sm";
			const tone = TEXT_TONE_CLASSES[asString(props.tone) ?? "default"] ?? "text-foreground";
			const weight = TEXT_WEIGHT_CLASSES[asString(props.weight) ?? ""] ?? "";
			const align = TEXT_ALIGN_CLASSES[asString(props.align) ?? ""] ?? "";
			const truncate = asBoolean(props.truncate) ? "truncate" : "";
			const mono = asBoolean(props.mono) ? "font-mono" : "";
			const txt = asString(props.text ?? props.value ?? props.content);
			const cls = cn("leading-relaxed", size, tone, weight, align, truncate, mono, className);
			if (asBoolean(props.inline)) {
				return (
					<span {...a2uiAttrs} className={cls}>
						{txt}
						{children}
					</span>
				);
			}
			return (
				<p {...a2uiAttrs} className={cls}>
					{txt}
					{children}
				</p>
			);
		}
		case "Heading": {
			const level = asNumber(props.level) ?? 2;
			const tone = TEXT_TONE_CLASSES[asString(props.tone) ?? "default"] ?? "text-foreground";
			const txt = asString(props.text ?? props.title ?? props.label);
			if (level === 1) {
				return (
					<h1 {...a2uiAttrs} className={cn("font-heading text-2xl font-semibold tracking-tight", tone, className)}>
						{txt}
						{children}
					</h1>
				);
			}
			if (level === 3) {
				return (
					<h3 {...a2uiAttrs} className={cn("font-heading text-base font-medium tracking-tight", tone, className)}>
						{txt}
						{children}
					</h3>
				);
			}
			if (level === 4) {
				return (
					<h4 {...a2uiAttrs} className={cn("font-heading text-sm font-medium", tone, className)}>
						{txt}
						{children}
					</h4>
				);
			}
			return (
				<h2 {...a2uiAttrs} className={cn("font-heading text-lg font-semibold tracking-tight", tone, className)}>
					{txt}
					{children}
				</h2>
			);
		}
		case "Code": {
			const code = asString(props.code ?? props.text ?? props.value) ?? "";
			if (asBoolean(props.block)) {
				return (
					<pre
						{...a2uiAttrs}
						className={cn(
							"overflow-x-auto rounded-lg border border-border bg-muted p-3 font-mono text-xs leading-relaxed text-foreground",
							className,
						)}
					>
						<code>{code}</code>
					</pre>
				);
			}
			return (
				<code
					{...a2uiAttrs}
					className={cn("rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground", className)}
				>
					{code}
				</code>
			);
		}
		case "Icon": {
			const Comp = lookupIcon(props.name) ?? Circle;
			const size = ICON_SIZE_CLASSES[asString(props.size) ?? "md"] ?? "size-4";
			const tone = TEXT_TONE_CLASSES[asString(props.tone) ?? "default"] ?? "text-foreground";
			return <Comp {...a2uiAttrs} className={cn("shrink-0", size, tone, className)} aria-hidden="true" />;
		}

		// ---- Card ----
		case "Card": {
			const size = props.size === "sm" ? "sm" : "default";
			const title = asString(props.title);
			const description = asString(props.description);
			const childTypes = getChildIds(node).map((cid) => ctx.components[cid]?.component);
			const hasStructuredCardChildren = childTypes.some(
				(t) => t === "CardHeader" || t === "CardContent" || t === "CardFooter",
			);
			return (
				<Card {...a2uiAttrs} size={size} className={className}>
					{(title || description) && !hasStructuredCardChildren ? (
						<CardHeader>
							{title ? <CardTitle>{title}</CardTitle> : null}
							{description ? <CardDescription>{description}</CardDescription> : null}
						</CardHeader>
					) : null}
					{children && !hasStructuredCardChildren && (title || description) ? (
						<CardContent>{children}</CardContent>
					) : (
						children
					)}
				</Card>
			);
		}
		case "CardHeader":
			return (
				<CardHeader {...a2uiAttrs} className={className}>
					{children}
				</CardHeader>
			);
		case "CardTitle":
			return (
				<CardTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</CardTitle>
			);
		case "CardDescription":
			return (
				<CardDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</CardDescription>
			);
		case "CardAction":
			return (
				<CardAction {...a2uiAttrs} className={className}>
					{children}
				</CardAction>
			);
		case "CardContent":
			return (
				<CardContent {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</CardContent>
			);
		case "CardFooter":
			return (
				<CardFooter {...a2uiAttrs} className={className}>
					{children}
				</CardFooter>
			);

		// ---- Badge & Button ----
		case "Badge": {
			const variant = asString(props.variant) as React.ComponentProps<typeof Badge>["variant"];
			return (
				<Badge {...a2uiAttrs} variant={variant} className={className}>
					{renderInlineIcon(props.icon, "size-3")}
					{textContent}
					{children}
				</Badge>
			);
		}
		case "Button": {
			const variant = asString(props.variant) as React.ComponentProps<typeof Button>["variant"];
			const size = asString(props.size) as React.ComponentProps<typeof Button>["size"];
			const dispatch = buildActionDispatcher(ctx, node, "click", scopePrefix);
			return (
				<Button
					{...a2uiAttrs}
					variant={variant}
					size={size}
					disabled={asBoolean(props.disabled)}
					className={className}
					onClick={() => dispatch()}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
					{renderInlineIcon(props.iconEnd)}
				</Button>
			);
		}

		// ---- Inputs & Form Controls ----
		case "Input":
			return <A2UIInput key={id} node={node} props={props} a2uiAttrs={a2uiAttrs} ctx={ctx} scopePrefix={scopePrefix} />;
		case "Textarea":
			return <A2UITextarea key={id} node={node} props={props} a2uiAttrs={a2uiAttrs} ctx={ctx} scopePrefix={scopePrefix} />;
		case "Label":
			return (
				<Label {...a2uiAttrs} htmlFor={asString(props.htmlFor)} className={className}>
					{textContent}
					{children}
				</Label>
			);
		case "Separator":
			return (
				<Separator
					{...a2uiAttrs}
					orientation={props.orientation === "vertical" ? "vertical" : "horizontal"}
					className={className}
				/>
			);
		case "Switch":
			return <A2UISwitch key={id} node={node} props={props} a2uiAttrs={a2uiAttrs} ctx={ctx} scopePrefix={scopePrefix} />;
		case "Slider":
			return <A2UISlider key={id} node={node} props={props} a2uiAttrs={a2uiAttrs} ctx={ctx} scopePrefix={scopePrefix} />;
		case "Checkbox":
			return <A2UICheckbox key={id} node={node} props={props} a2uiAttrs={a2uiAttrs} ctx={ctx} scopePrefix={scopePrefix} />;
		case "Progress": {
			const value = props.value === null ? null : (asNumber(props.value) ?? 0);
			const max = asNumber(props.max) ?? 100;
			const label = asString(props.label);
			const showValue = asBoolean(props.showValue) ?? Boolean(label);
			return (
				<Progress {...a2uiAttrs} value={value} max={max} className={className}>
					{label ? <ProgressLabel>{label}</ProgressLabel> : null}
					{showValue ? <ProgressValue /> : null}
					{children}
				</Progress>
			);
		}

		// ---- Alert ----
		case "Alert": {
			const variant = props.variant === "destructive" ? "destructive" : "default";
			const title = asString(props.title);
			const description = asString(props.description);
			return (
				<Alert {...a2uiAttrs} variant={variant} className={className}>
					{renderInlineIcon(props.icon)}
					{title ? <AlertTitle>{title}</AlertTitle> : null}
					{description ? <AlertDescription>{description}</AlertDescription> : null}
					{children}
				</Alert>
			);
		}
		case "AlertTitle":
			return (
				<AlertTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</AlertTitle>
			);
		case "AlertDescription":
			return (
				<AlertDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</AlertDescription>
			);
		case "AlertAction":
			return (
				<AlertAction {...a2uiAttrs} className={className}>
					{children}
				</AlertAction>
			);

		// ---- Tabs ----
		case "Tabs":
			return (
				<A2UITabs
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					visited={nextVisited}
					renderedChildren={children}
				/>
			);
		case "TabsList":
			return (
				<TabsList {...a2uiAttrs} variant={props.variant === "line" ? "line" : "default"} className={className}>
					{children}
				</TabsList>
			);
		case "TabsTrigger":
			return (
				<TabsTrigger
					{...a2uiAttrs}
					value={asString(props.value) ?? id}
					disabled={asBoolean(props.disabled)}
					className={className}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</TabsTrigger>
			);
		case "TabsContent":
			return (
				<TabsContent {...a2uiAttrs} value={asString(props.value) ?? id} className={className}>
					{textContent}
					{children}
				</TabsContent>
			);

		// ---- ToggleGroup ----
		case "ToggleGroup":
			return (
				<A2UIToggleGroup
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "ToggleGroupItem":
			return (
				<ToggleGroupItem
					{...a2uiAttrs}
					value={asString(props.value) ?? id}
					disabled={asBoolean(props.disabled)}
					aria-label={asString(props.ariaLabel) ?? textContent}
					className={className}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</ToggleGroupItem>
			);

		// ---- Select ----
		case "Select":
			return (
				<A2UISelect
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "SelectTrigger":
			return (
				<SelectTrigger
					{...a2uiAttrs}
					size={props.size === "sm" ? "sm" : "default"}
					className={className}
				>
					{children ?? <SelectValue placeholder={asString(props.placeholder)} />}
				</SelectTrigger>
			);
		case "SelectValue":
			return <SelectValue {...a2uiAttrs} placeholder={asString(props.placeholder)} className={className} />;
		case "SelectContent":
			return (
				<SelectContent {...a2uiAttrs} className={className}>
					{children}
				</SelectContent>
			);
		case "SelectGroup":
			return (
				<SelectGroup {...a2uiAttrs} className={className}>
					{children}
				</SelectGroup>
			);
		case "SelectLabel":
			return (
				<SelectLabel {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</SelectLabel>
			);
		case "SelectItem": {
			const itemVal = asString(props.value) ?? id;
			return (
				<SelectItem {...a2uiAttrs} value={itemVal} disabled={asBoolean(props.disabled)} className={className}>
					{textContent ?? itemVal}
					{children}
				</SelectItem>
			);
		}
		case "SelectSeparator":
			return <SelectSeparator {...a2uiAttrs} className={className} />;

		// ---- Item ----
		case "ItemGroup":
			return (
				<ItemGroup {...a2uiAttrs} className={className}>
					{children}
				</ItemGroup>
			);
		case "ItemSeparator":
			return <ItemSeparator {...a2uiAttrs} className={className} />;
		case "Item": {
			const variant = asString(props.variant) as React.ComponentProps<typeof Item>["variant"];
			const size = asString(props.size) as React.ComponentProps<typeof Item>["size"];
			const title = asString(props.title);
			const description = asString(props.description);
			const hasAction = node.action !== undefined;
			const dispatch = buildActionDispatcher(ctx, node, "select", scopePrefix);
			return (
				<Item
					{...a2uiAttrs}
					variant={variant}
					size={size}
					className={cn(hasAction && "cursor-pointer hover:bg-muted/60", className)}
					onClick={hasAction ? () => dispatch() : undefined}
				>
					{props.icon ? <ItemMedia variant="icon">{renderInlineIcon(props.icon)}</ItemMedia> : null}
					{title || description ? (
						<ItemContent>
							{title ? <ItemTitle>{title}</ItemTitle> : null}
							{description ? <ItemDescription>{description}</ItemDescription> : null}
						</ItemContent>
					) : null}
					{children}
				</Item>
			);
		}
		case "ItemMedia":
			return (
				<ItemMedia
					{...a2uiAttrs}
					variant={asString(props.variant) as React.ComponentProps<typeof ItemMedia>["variant"]}
					className={className}
				>
					{renderInlineIcon(props.icon)}
					{children}
				</ItemMedia>
			);
		case "ItemContent":
			return (
				<ItemContent {...a2uiAttrs} className={className}>
					{children}
				</ItemContent>
			);
		case "ItemTitle":
			return (
				<ItemTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</ItemTitle>
			);
		case "ItemDescription":
			return (
				<ItemDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</ItemDescription>
			);
		case "ItemActions":
			return (
				<ItemActions {...a2uiAttrs} className={className}>
					{children}
				</ItemActions>
			);
		case "ItemHeader":
			return (
				<ItemHeader {...a2uiAttrs} className={className}>
					{children}
				</ItemHeader>
			);
		case "ItemFooter":
			return (
				<ItemFooter {...a2uiAttrs} className={className}>
					{children}
				</ItemFooter>
			);

		// ---- Field ----
		case "FieldSet":
			return (
				<FieldSet {...a2uiAttrs} className={className}>
					{children}
				</FieldSet>
			);
		case "FieldLegend":
			return (
				<FieldLegend
					{...a2uiAttrs}
					variant={props.variant === "label" ? "label" : "legend"}
					className={className}
				>
					{textContent}
					{children}
				</FieldLegend>
			);
		case "FieldGroup":
			return (
				<FieldGroup {...a2uiAttrs} className={className}>
					{children}
				</FieldGroup>
			);
		case "Field": {
			const orientation = asString(props.orientation) as React.ComponentProps<typeof Field>["orientation"];
			const label = asString(props.label);
			const description = asString(props.description);
			const error = asString(props.error);
			return (
				<Field
					{...a2uiAttrs}
					orientation={orientation}
					data-invalid={asBoolean(props.invalid) || Boolean(error) ? "true" : undefined}
					data-disabled={asBoolean(props.disabled) ? "true" : undefined}
					className={className}
				>
					{label ? <FieldLabel>{label}</FieldLabel> : null}
					{children}
					{description ? <FieldDescription>{description}</FieldDescription> : null}
					{error ? <FieldError>{error}</FieldError> : null}
				</Field>
			);
		}
		case "FieldContent":
			return (
				<FieldContent {...a2uiAttrs} className={className}>
					{children}
				</FieldContent>
			);
		case "FieldLabel":
			return (
				<FieldLabel {...a2uiAttrs} htmlFor={asString(props.htmlFor)} className={className}>
					{textContent}
					{children}
				</FieldLabel>
			);
		case "FieldTitle":
			return (
				<FieldTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</FieldTitle>
			);
		case "FieldDescription":
			return (
				<FieldDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</FieldDescription>
			);
		case "FieldError": {
			const errors = Array.isArray(props.errors)
				? props.errors.map((e) => (typeof e === "string" ? { message: e } : isPlainRecord(e) ? { message: asString(e.message) } : undefined))
				: undefined;
			return (
				<FieldError {...a2uiAttrs} errors={errors} className={className}>
					{textContent}
					{children}
				</FieldError>
			);
		}
		case "FieldSeparator":
			return (
				<FieldSeparator {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</FieldSeparator>
			);

		// ---- Avatar ----
		case "Avatar": {
			const size = props.size === "sm" || props.size === "lg" ? props.size : "default";
			const src = asString(props.src);
			const alt = asString(props.alt) ?? "";
			const fallback = asString(props.fallback);
			return (
				<Avatar {...a2uiAttrs} size={size} className={className}>
					{src ? <AvatarImage src={src} alt={alt} /> : null}
					{fallback ? <AvatarFallback>{fallback}</AvatarFallback> : null}
					{asBoolean(props.badge) ? <AvatarBadge /> : null}
					{children}
				</Avatar>
			);
		}
		case "AvatarImage":
			return <AvatarImage {...a2uiAttrs} src={asString(props.src)} alt={asString(props.alt) ?? ""} className={className} />;
		case "AvatarFallback":
			return (
				<AvatarFallback {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</AvatarFallback>
			);
		case "AvatarBadge":
			return (
				<AvatarBadge {...a2uiAttrs} className={className}>
					{children}
				</AvatarBadge>
			);
		case "AvatarGroup":
			return (
				<AvatarGroup {...a2uiAttrs} className={className}>
					{children}
				</AvatarGroup>
			);
		case "AvatarGroupCount":
			return (
				<AvatarGroupCount {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</AvatarGroupCount>
			);

		// ---- Table ----
		case "Table": {
			const hasChildren = getChildIds(node).length > 0;
			if (hasChildren) {
				return (
					<Table {...a2uiAttrs} className={className}>
						{children}
					</Table>
				);
			}
			const rawCols = Array.isArray(props.columns) ? props.columns : [];
			const cols = rawCols.map((c, idx) =>
				typeof c === "string"
					? { key: c, label: c, align: "left" as const }
					: isPlainRecord(c)
						? {
								key: asString(c.key) ?? String(idx),
								label: asString(c.label ?? c.title ?? c.key) ?? String(idx),
								align: (c.align === "right" || c.align === "center" ? c.align : "left") as "left" | "center" | "right",
							}
						: { key: String(idx), label: String(idx), align: "left" as const },
			);
			const rows = Array.isArray(props.rows) ? props.rows : [];
			const caption = asString(props.caption);
			return (
				<Table {...a2uiAttrs} className={className}>
					{caption ? <TableCaption>{caption}</TableCaption> : null}
					{cols.length > 0 ? (
						<TableHeader>
							<TableRow>
								{cols.map((col) => (
									<TableHead key={col.key} className={TEXT_ALIGN_CLASSES[col.align]}>
										{col.label}
									</TableHead>
								))}
							</TableRow>
						</TableHeader>
					) : null}
					<TableBody>
						{rows.map((row, rIdx) => (
							<TableRow key={rIdx}>
								{Array.isArray(row)
									? row.map((cell, cIdx) => (
											<TableCell key={cIdx} className={TEXT_ALIGN_CLASSES[cols[cIdx]?.align ?? "left"]}>
												{asString(cell) ?? ""}
											</TableCell>
										))
									: isPlainRecord(row)
										? cols.map((col) => (
												<TableCell key={col.key} className={TEXT_ALIGN_CLASSES[col.align]}>
													{asString(row[col.key]) ?? ""}
												</TableCell>
											))
										: null}
							</TableRow>
						))}
					</TableBody>
				</Table>
			);
		}
		case "TableHeader":
			return (
				<TableHeader {...a2uiAttrs} className={className}>
					{children}
				</TableHeader>
			);
		case "TableBody":
			return (
				<TableBody {...a2uiAttrs} className={className}>
					{children}
				</TableBody>
			);
		case "TableFooter":
			return (
				<TableFooter {...a2uiAttrs} className={className}>
					{children}
				</TableFooter>
			);
		case "TableRow":
			return (
				<TableRow {...a2uiAttrs} data-state={asBoolean(props.selected) ? "selected" : undefined} className={className}>
					{children}
				</TableRow>
			);
		case "TableHead":
			return (
				<TableHead {...a2uiAttrs} className={cn(TEXT_ALIGN_CLASSES[asString(props.align) ?? ""], className)}>
					{textContent}
					{children}
				</TableHead>
			);
		case "TableCell":
			return (
				<TableCell {...a2uiAttrs} className={cn(TEXT_ALIGN_CLASSES[asString(props.align) ?? ""], className)}>
					{textContent}
					{children}
				</TableCell>
			);
		case "TableCaption":
			return (
				<TableCaption {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</TableCaption>
			);

		// ---- Empty ----
		case "Empty": {
			const title = asString(props.title);
			const description = asString(props.description);
			const icon = props.icon;
			return (
				<Empty {...a2uiAttrs} className={className}>
					{title || description || icon ? (
						<EmptyHeader>
							{icon ? <EmptyMedia variant="icon">{renderInlineIcon(icon)}</EmptyMedia> : null}
							{title ? <EmptyTitle>{title}</EmptyTitle> : null}
							{description ? <EmptyDescription>{description}</EmptyDescription> : null}
						</EmptyHeader>
					) : null}
					{children}
				</Empty>
			);
		}
		case "EmptyHeader":
			return (
				<EmptyHeader {...a2uiAttrs} className={className}>
					{children}
				</EmptyHeader>
			);
		case "EmptyMedia":
			return (
				<EmptyMedia {...a2uiAttrs} variant={props.variant === "icon" ? "icon" : "default"} className={className}>
					{renderInlineIcon(props.icon)}
					{children}
				</EmptyMedia>
			);
		case "EmptyTitle":
			return (
				<EmptyTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</EmptyTitle>
			);
		case "EmptyDescription":
			return (
				<EmptyDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</EmptyDescription>
			);
		case "EmptyContent":
			return (
				<EmptyContent {...a2uiAttrs} className={className}>
					{children}
				</EmptyContent>
			);

		// ---- Collapsible & ScrollArea ----
		case "Collapsible":
			return (
				<A2UICollapsible
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "CollapsibleTrigger":
			return (
				<CollapsibleTrigger {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</CollapsibleTrigger>
			);
		case "CollapsibleContent":
			return (
				<CollapsibleContent {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</CollapsibleContent>
			);
		case "ScrollArea": {
			const maxHeight = props.maxHeight;
			const height = props.height;
			const style: React.CSSProperties = {};
			if (typeof maxHeight === "number" || typeof maxHeight === "string") style.maxHeight = maxHeight;
			if (typeof height === "number" || typeof height === "string") style.height = height;
			return (
				<ScrollArea {...a2uiAttrs} style={style} className={className}>
					{children}
				</ScrollArea>
			);
		}

		default:
			return (
				<div
					{...a2uiAttrs}
					className="rounded-lg border border-dashed border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
				>
					Unknown component <code className="font-mono">{node.component}</code>
				</div>
			);
	}
}

// ---- Surface root & adapter registration -----------------------------------------------------------

function SurfaceRoot({ state }: { state: SurfaceRenderContext & { rootId: string } }) {
	return <>{renderNode(state.rootId, state, new Set())}</>;
}

const adapter: PineA2UICatalogAdapter = {
	catalogId: CATALOG_ID,
	title: CATALOG_TITLE,
	mount(container, initial) {
		let state: SurfaceRenderContext & { rootId: string } = {
			surfaceId: initial.surfaceId,
			catalogId: initial.catalogId || CATALOG_ID,
			rootId: initial.rootId,
			components: initial.components,
			dataModel: initial.dataModel,
			renderExternal: initial.renderExternal,
			onAction: initial.onAction,
		};

		const root: Root = createRoot(container);
		root.render(<SurfaceRoot state={state} />);

		return {
			update(next) {
				state = {
					...state,
					rootId: next.rootId,
					components: next.components,
					dataModel: next.dataModel,
					...(next.catalogId !== undefined ? { catalogId: next.catalogId } : {}),
					...(next.renderExternal !== undefined ? { renderExternal: next.renderExternal } : {}),
					...(next.onAction !== undefined ? { onAction: next.onAction } : {}),
				};
				root.render(<SurfaceRoot state={state} />);
			},
			unmount() {
				root.unmount();
			},
		};
	},
};

const registry = (globalThis.__PINE_A2UI_CATALOGS__ ??= {});
registry[CATALOG_ID] = adapter;
