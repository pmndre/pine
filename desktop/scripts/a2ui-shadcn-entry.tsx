// Standalone A2UI v1.0 Catalog Pack runtime entry for `shadcn:ui/v1` (official `base-nova`).
// Bundled by `pack-shadcn-catalog.mjs` into an IIFE executed strictly inside Pine Design's
// opaque-origin sandboxed iframe (`design.html`).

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
	Calendar as CalendarIcon,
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
import {
	Area,
	AreaChart,
	Bar,
	BarChart,
	CartesianGrid,
	Line,
	LineChart,
	XAxis,
	YAxis,
} from "recharts";

import { OFFICIAL_COMPONENTS } from "@shadcn-staged/registry-components";

import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@shadcn-staged/ui/accordion";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@shadcn-staged/ui/alert";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@shadcn-staged/ui/alert-dialog";
import { AspectRatio } from "@shadcn-staged/ui/aspect-ratio";
import {
	Avatar,
	AvatarBadge,
	AvatarFallback,
	AvatarGroup,
	AvatarGroupCount,
	AvatarImage,
} from "@shadcn-staged/ui/avatar";
import { Badge } from "@shadcn-staged/ui/badge";
import {
	Breadcrumb,
	BreadcrumbEllipsis,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "@shadcn-staged/ui/breadcrumb";
import { Button } from "@shadcn-staged/ui/button";
import {
	ButtonGroup,
	ButtonGroupSeparator,
	ButtonGroupText,
} from "@shadcn-staged/ui/button-group";
import { Calendar } from "@shadcn-staged/ui/calendar";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@shadcn-staged/ui/card";
import {
	Carousel,
	CarouselContent,
	CarouselItem,
	CarouselNext,
	CarouselPrevious,
} from "@shadcn-staged/ui/carousel";
import {
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
	ChartTooltipContent,
	type ChartConfig,
} from "@shadcn-staged/ui/chart";
import { Checkbox } from "@shadcn-staged/ui/checkbox";
import {
	CodeBlock,
	CodeBlockActions,
	CodeBlockContent,
	CodeBlockCopyButton,
	CodeBlockFooter,
	CodeBlockHeader,
	CodeBlockLine,
	CodeBlockTitle,
} from "@shadcn-staged/ui/code-block";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@shadcn-staged/ui/collapsible";
import {
	Command,
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
	CommandShortcut,
} from "@shadcn-staged/ui/command";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuLabel,
	ContextMenuSeparator,
	ContextMenuShortcut,
	ContextMenuTrigger,
} from "@shadcn-staged/ui/context-menu";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@shadcn-staged/ui/dialog";
import { DirectionProvider } from "@shadcn-staged/ui/direction";
import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerFooter,
	DrawerHeader,
	DrawerSwipeHandle,
	DrawerTitle,
	DrawerTrigger,
} from "@shadcn-staged/ui/drawer";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from "@shadcn-staged/ui/dropdown-menu";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@shadcn-staged/ui/empty";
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
} from "@shadcn-staged/ui/field";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@shadcn-staged/ui/hover-card";
import { Input } from "@shadcn-staged/ui/input";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
	InputGroupText,
	InputGroupTextarea,
} from "@shadcn-staged/ui/input-group";
import {
	InputOTP,
	InputOTPGroup,
	InputOTPSeparator,
	InputOTPSlot,
} from "@shadcn-staged/ui/input-otp";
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
} from "@shadcn-staged/ui/item";
import { Kbd, KbdGroup } from "@shadcn-staged/ui/kbd";
import { Label } from "@shadcn-staged/ui/label";
import {
	Menubar,
	MenubarCheckboxItem,
	MenubarContent,
	MenubarGroup,
	MenubarItem,
	MenubarLabel,
	MenubarMenu,
	MenubarRadioGroup,
	MenubarRadioItem,
	MenubarSeparator,
	MenubarShortcut,
	MenubarTrigger,
} from "@shadcn-staged/ui/menubar";
import {
	NativeSelect,
	NativeSelectOptGroup,
	NativeSelectOption,
} from "@shadcn-staged/ui/native-select";
import {
	NavigationMenu,
	NavigationMenuContent,
	NavigationMenuItem,
	NavigationMenuLink,
	NavigationMenuList,
	NavigationMenuTrigger,
} from "@shadcn-staged/ui/navigation-menu";
import {
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "@shadcn-staged/ui/pagination";
import {
	Popover,
	PopoverContent,
	PopoverDescription,
	PopoverHeader,
	PopoverTitle,
	PopoverTrigger,
} from "@shadcn-staged/ui/popover";
import { Progress, ProgressLabel, ProgressValue } from "@shadcn-staged/ui/progress";
import { RadioGroup, RadioGroupItem } from "@shadcn-staged/ui/radio-group";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "@shadcn-staged/ui/resizable";
import { ScrollArea, ScrollBar } from "@shadcn-staged/ui/scroll-area";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
} from "@shadcn-staged/ui/select";
import { Separator } from "@shadcn-staged/ui/separator";
import {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "@shadcn-staged/ui/sheet";
import { Skeleton } from "@shadcn-staged/ui/skeleton";
import { Slider } from "@shadcn-staged/ui/slider";
import { Toaster as SonnerToaster } from "@shadcn-staged/ui/sonner";
import { Spinner } from "@shadcn-staged/ui/spinner";
import { Switch } from "@shadcn-staged/ui/switch";
import {
	Table,
	TableBody,
	TableCaption,
	TableCell,
	TableFooter,
	TableHead,
	TableHeader,
	TableRow,
} from "@shadcn-staged/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@shadcn-staged/ui/tabs";
import { Textarea } from "@shadcn-staged/ui/textarea";
import { Toggle } from "@shadcn-staged/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@shadcn-staged/ui/toggle-group";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@shadcn-staged/ui/tooltip";

export const CATALOG_ID = "shadcn:ui/v1";
export const CATALOG_TITLE = "shadcn/ui (base-nova)";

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
	componentId: string;
	sourceComponentId: string;
	catalogId: string;
	timestamp: string;
	context?: Record<string, unknown>;
}

export interface A2UIExternalMountRequest {
	surfaceId: string;
	catalogId: string;
	nodeId: string;
	rootId: string;
	components: Record<string, A2UIComponentNode>;
	dataModel: Record<string, unknown>;
	onAction?: (action: A2UIActionEvent) => void;
}

export type A2UIExternalHandle =
	| {
			update?: (next: {
				rootId: string;
				nodeId?: string;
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
const INTERNAL_NODE_KEYS = new Set([
	"id",
	"component",
	"@catalogId",
	"children",
	"child",
	"action",
	"text",
	"label",
]);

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
		if (UNSAFE_KEYS.has(key)) continue;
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

function parseIsoDate(raw: unknown): Date | undefined {
	if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
	const str = asString(raw)?.trim();
	if (!str) return undefined;
	// Treat YYYY-MM-DD as local midnight so timezone offsets do not shift the selected calendar day.
	const normalized = /^\d{4}-\d{2}-\d{2}$/.test(str) ? `${str}T00:00:00` : str;
	const d = new Date(normalized);
	return Number.isNaN(d.getTime()) ? undefined : d;
}

function toIsoDate(d: Date | undefined): string | null {
	if (!d || Number.isNaN(d.getTime())) return null;
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

function parseRatio(raw: unknown, fallback = 16 / 9): number {
	const num = asNumber(raw);
	if (num !== undefined && num > 0) return num;
	const str = asString(raw)?.trim();
	if (str && str.includes("/")) {
		const [a, b] = str.split("/").map((part) => Number(part.trim()));
		if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) return a / b;
	}
	return fallback;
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
			componentId: node.id,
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
	["calendar", CalendarIcon],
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

const CHART_PALETTE = [
	"var(--chart-1)",
	"var(--chart-2)",
	"var(--chart-3)",
	"var(--chart-4)",
	"var(--chart-5)",
];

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
			nodeId: node.id,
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
				nodeId: node.id,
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

// ---- Accordion (Base UI uses string[] values + multiple boolean) -----------------------------------

interface NormalizedAccordionItem {
	value: string;
	trigger: string;
	content?: string;
	contentId?: string;
	disabled?: boolean;
}

function normalizeAccordionItems(raw: unknown): NormalizedAccordionItem[] {
	if (!Array.isArray(raw)) return [];
	const out: NormalizedAccordionItem[] = [];
	for (let i = 0; i < raw.length; i++) {
		const entry = raw[i];
		if (!isPlainRecord(entry)) continue;
		const value = asString(entry.value ?? entry.id) ?? `item-${i + 1}`;
		const trigger = asString(entry.trigger ?? entry.title ?? entry.label) ?? value;
		out.push({
			value,
			trigger,
			content: asString(entry.content ?? entry.description ?? entry.text),
			contentId: asString(entry.contentId ?? entry.child),
			disabled: asBoolean(entry.disabled),
		});
	}
	return out;
}

function A2UIAccordion({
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
	const items = React.useMemo(() => normalizeAccordionItems(props.items), [props.items]);
	const externalValue = React.useMemo(
		() => (props.value !== undefined ? (asStringArray(props.value) ?? []) : undefined),
		[props.value],
	);
	const initialValue = React.useMemo(() => {
		if (externalValue !== undefined) return externalValue;
		if (props.defaultValue !== undefined) return asStringArray(props.defaultValue) ?? [];
		return items.length > 0 ? [items[0].value] : [];
	}, [externalValue, props.defaultValue, items]);

	const [val, setVal] = React.useState<string[]>(initialValue);
	React.useEffect(() => {
		if (externalValue !== undefined) setVal(externalValue);
	}, [externalValue]);

	const multiple = asBoolean(props.multiple) ?? props.type === "multiple";
	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);
	const hasChildren = getChildIds(node).length > 0;

	return (
		<Accordion
			{...a2uiAttrs}
			value={val}
			multiple={multiple}
			disabled={asBoolean(props.disabled)}
			className={asString(props.className)}
			onValueChange={(next) => {
				const arr = Array.isArray(next) ? next.map(String) : [];
				setVal(arr);
				dispatch({
					value: multiple ? arr : (arr[0] ?? null),
					values: arr,
					...(valuePath ? { path: valuePath } : {}),
				});
			}}
		>
			{hasChildren
				? renderedChildren
				: items.map((item) => (
						<AccordionItem key={item.value} value={item.value} disabled={item.disabled}>
							<AccordionTrigger>{item.trigger}</AccordionTrigger>
							<AccordionContent>
								{item.contentId
									? renderNode(item.contentId, ctx, new Set(visited), scopePrefix)
									: item.content}
							</AccordionContent>
						</AccordionItem>
					))}
		</Accordion>
	);
}

// ---- RadioGroup (supports explicit children AND options[] shorthand) -------------------------------

interface NormalizedRadioOption {
	value: string;
	label: string;
	description?: string;
	disabled?: boolean;
}

function normalizeRadioOptions(raw: unknown): NormalizedRadioOption[] {
	if (!Array.isArray(raw)) return [];
	const out: NormalizedRadioOption[] = [];
	for (const entry of raw) {
		if (typeof entry === "string") {
			out.push({ value: entry, label: entry });
		} else if (isPlainRecord(entry)) {
			const value = asString(entry.value);
			if (value === undefined) continue;
			out.push({
				value,
				label: asString(entry.label ?? entry.title ?? entry.text) ?? value,
				description: asString(entry.description),
				disabled: asBoolean(entry.disabled),
			});
		}
	}
	return out;
}

function A2UIRadioGroup({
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
	const options = React.useMemo(() => normalizeRadioOptions(props.options), [props.options]);
	const externalValue = asString(props.value);
	const [val, setVal] = React.useState<string>(
		externalValue ?? asString(props.defaultValue) ?? options[0]?.value ?? "",
	);
	React.useEffect(() => {
		if (externalValue !== undefined) setVal(externalValue);
	}, [externalValue]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);
	const hasChildren = getChildIds(node).length > 0;
	const groupDisabled = asBoolean(props.disabled);

	return (
		<RadioGroup
			{...a2uiAttrs}
			value={val}
			disabled={groupDisabled}
			className={asString(props.className)}
			onValueChange={(next) => {
				const nextStr = String(next ?? "");
				setVal(nextStr);
				dispatch({ value: nextStr, ...(valuePath ? { path: valuePath } : {}) });
			}}
		>
			{hasChildren
				? renderedChildren
				: options.map((opt) => (
						<label
							key={opt.value}
							className={cn(
								"flex cursor-pointer items-start gap-2.5 text-sm text-foreground",
								(groupDisabled || opt.disabled) && "cursor-not-allowed opacity-50",
							)}
						>
							<RadioGroupItem value={opt.value} disabled={opt.disabled} className="mt-0.5" />
							<span className="flex flex-col gap-0.5">
								<span className="leading-snug font-medium">{opt.label}</span>
								{opt.description ? (
									<span className="text-xs text-muted-foreground">{opt.description}</span>
								) : null}
							</span>
						</label>
					))}
		</RadioGroup>
	);
}

// ---- NativeSelect (supports children AND options[] shorthand) --------------------------------------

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

function A2UINativeSelect({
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
	const externalValue = asString(props.value);
	const [val, setVal] = React.useState(
		externalValue ?? asString(props.defaultValue) ?? (asString(props.placeholder) ? "" : (options[0]?.value ?? "")),
	);
	React.useEffect(() => {
		if (externalValue !== undefined) setVal(externalValue);
	}, [externalValue]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);
	const hasChildren = getChildIds(node).length > 0;
	const placeholder = asString(props.placeholder);
	const size = props.size === "sm" ? "sm" : "default";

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
		<div {...a2uiAttrs} className="inline-flex w-fit max-w-full">
			<NativeSelect
				size={size}
				value={val}
				disabled={asBoolean(props.disabled)}
				aria-invalid={asBoolean(props.invalid) || undefined}
				className={asString(props.className)}
				onChange={(e) => {
					const next = e.target.value;
					setVal(next);
					dispatch({ value: next, ...(valuePath ? { path: valuePath } : {}) });
				}}
			>
				{hasChildren ? (
					renderedChildren
				) : (
					<>
						{placeholder ? (
							<NativeSelectOption value="" disabled>
								{placeholder}
							</NativeSelectOption>
						) : null}
						{[...grouped.entries()].map(([groupName, groupOpts]) =>
							groupName ? (
								<NativeSelectOptGroup key={groupName} label={groupName}>
									{groupOpts.map((opt) => (
										<NativeSelectOption key={opt.value} value={opt.value} disabled={opt.disabled}>
											{opt.label}
										</NativeSelectOption>
									))}
								</NativeSelectOptGroup>
							) : (
								<React.Fragment key="__ungrouped">
									{groupOpts.map((opt) => (
										<NativeSelectOption key={opt.value} value={opt.value} disabled={opt.disabled}>
											{opt.label}
										</NativeSelectOption>
									))}
								</React.Fragment>
							),
						)}
					</>
				)}
			</NativeSelect>
		</div>
	);
}

// ---- Calendar (real react-day-picker with ISO string conversion) -----------------------------------

function A2UICalendar({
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
	const mode =
		props.mode === "range" || props.mode === "multiple" ? props.mode : ("single" as const);
	const rawSelected = props.selected ?? props.value;
	const rawDefault = props.defaultSelected ?? props.defaultValue;

	const parseRange = (v: unknown): { from?: Date; to?: Date } | undefined => {
		if (!isPlainRecord(v)) return undefined;
		const from = parseIsoDate(v.from);
		const to = parseIsoDate(v.to);
		return from || to ? { from, to } : undefined;
	};

	const parseMultiple = (v: unknown): Date[] | undefined => {
		if (!Array.isArray(v)) return undefined;
		return v.map(parseIsoDate).filter((d): d is Date => d !== undefined);
	};

	const [singleDate, setSingleDate] = React.useState<Date | undefined>(() =>
		parseIsoDate(rawSelected ?? rawDefault),
	);
	const [multiDates, setMultiDates] = React.useState<Date[] | undefined>(() =>
		parseMultiple(rawSelected ?? rawDefault),
	);
	const [rangeDates, setRangeDates] = React.useState<{ from?: Date; to?: Date } | undefined>(() =>
		parseRange(rawSelected ?? rawDefault),
	);

	React.useEffect(() => {
		if (rawSelected === undefined) return;
		if (mode === "single") setSingleDate(parseIsoDate(rawSelected));
		else if (mode === "multiple") setMultiDates(parseMultiple(rawSelected));
		else if (mode === "range") setRangeDates(parseRange(rawSelected));
	}, [mode, rawSelected]);

	const defaultMonth = React.useMemo(
		() => parseIsoDate(props.defaultMonth) ?? singleDate ?? rangeDates?.from ?? multiDates?.[0],
		[props.defaultMonth, singleDate, rangeDates?.from, multiDates],
	);

	const dispatch = buildActionDispatcher(ctx, node, "select", scopePrefix);
	const valuePath = extractBindingPath(node.selected ?? node.value);
	const showOutsideDays = asBoolean(props.showOutsideDays) ?? true;
	const numberOfMonths = asNumber(props.numberOfMonths);
	const captionLayout =
		props.captionLayout === "dropdown" ||
		props.captionLayout === "dropdown-months" ||
		props.captionLayout === "dropdown-years"
			? props.captionLayout
			: "label";

	const commonProps = {
		showOutsideDays,
		defaultMonth,
		numberOfMonths,
		captionLayout,
		className: cn("rounded-lg border border-border", asString(props.className)),
	};

	if (mode === "range") {
		return (
			<div {...a2uiAttrs} className="inline-block w-fit">
				<Calendar
					{...commonProps}
					mode="range"
					selected={rangeDates as { from: Date; to?: Date } | undefined}
					onSelect={(next) => {
						setRangeDates(next);
						dispatch({
							selected: next ? { from: toIsoDate(next.from), to: toIsoDate(next.to) } : null,
							...(valuePath ? { path: valuePath } : {}),
						});
					}}
				/>
			</div>
		);
	}

	if (mode === "multiple") {
		return (
			<div {...a2uiAttrs} className="inline-block w-fit">
				<Calendar
					{...commonProps}
					mode="multiple"
					selected={multiDates}
					onSelect={(next) => {
						setMultiDates(next);
						dispatch({
							selected: (next ?? []).map(toIsoDate).filter(Boolean),
							...(valuePath ? { path: valuePath } : {}),
						});
					}}
				/>
			</div>
		);
	}

	return (
		<div {...a2uiAttrs} className="inline-block w-fit">
			<Calendar
				{...commonProps}
				mode="single"
				selected={singleDate}
				onSelect={(next) => {
					setSingleDate(next);
					dispatch({
						selected: toIsoDate(next),
						value: toIsoDate(next),
						...(valuePath ? { path: valuePath } : {}),
					});
				}}
			/>
		</div>
	);
}

// ---- Chart (declarative Recharts wrapper using official ChartContainer + ChartTooltip) -------------

interface NormalizedSeries {
	key: string;
	label: string;
	color: string;
}

function normalizeChartSeries(raw: unknown, data: Record<string, unknown>[], xKey: string): NormalizedSeries[] {
	const out: NormalizedSeries[] = [];
	if (Array.isArray(raw)) {
		raw.forEach((entry, idx) => {
			if (typeof entry === "string") {
				out.push({
					key: entry,
					label: entry,
					color: CHART_PALETTE[idx % CHART_PALETTE.length],
				});
			} else if (isPlainRecord(entry)) {
				const key = asString(entry.key ?? entry.dataKey);
				if (!key) return;
				out.push({
					key,
					label: asString(entry.label ?? entry.name) ?? key,
					color: asString(entry.color) ?? CHART_PALETTE[idx % CHART_PALETTE.length],
				});
			}
		});
	}
	if (out.length === 0 && data.length > 0) {
		const sample = data[0];
		let idx = 0;
		for (const [k, v] of Object.entries(sample)) {
			if (k === xKey) continue;
			if (typeof v === "number") {
				out.push({
					key: k,
					label: k,
					color: CHART_PALETTE[idx % CHART_PALETTE.length],
				});
				idx++;
			}
		}
	}
	return out;
}

function A2UIChart({
	props,
	a2uiAttrs,
	renderedChildren,
	hasChildren,
}: {
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	renderedChildren: React.ReactNode;
	hasChildren: boolean;
}) {
	const rawData = Array.isArray(props.data)
		? props.data.filter((row): row is Record<string, unknown> => isPlainRecord(row))
		: [];
	const xKey =
		asString(props.xKey ?? props.categoryKey) ??
		(rawData[0] ? Object.keys(rawData[0]).find((k) => typeof rawData[0][k] === "string") : undefined) ??
		"label";
	const series = React.useMemo(
		() => normalizeChartSeries(props.series, rawData, xKey),
		[props.series, rawData, xKey],
	);

	const chartConfig = React.useMemo<ChartConfig>(() => {
		const cfg: ChartConfig = {};
		if (isPlainRecord(props.config)) {
			for (const [k, v] of Object.entries(props.config)) {
				if (isPlainRecord(v)) {
					cfg[k] = {
						label: asString(v.label) ?? k,
						color: asString(v.color),
					};
				}
			}
		}
		for (const s of series) {
			cfg[s.key] = {
				label: cfg[s.key]?.label ?? s.label,
				color: s.color,
			};
		}
		return cfg;
	}, [props.config, series]);

	const chartType =
		props.chartType === "line" || props.chartType === "area" ? props.chartType : "bar";
	const showGrid = asBoolean(props.showGrid) ?? true;
	const showTooltip = asBoolean(props.showTooltip) ?? true;
	const showLegend = asBoolean(props.showLegend) ?? series.length > 1;
	const showYAxis = asBoolean(props.showYAxis) ?? false;
	const stacked = asBoolean(props.stacked) ?? false;
	const curved = asBoolean(props.curved) ?? true;
	const radius = asNumber(props.radius) ?? 4;
	const height = asNumber(props.height);
	const className = asString(props.className);
	const style: React.CSSProperties | undefined = height ? { height, minHeight: height } : undefined;

	if (hasChildren && rawData.length === 0) {
		return (
			<ChartContainer
				{...a2uiAttrs}
				config={chartConfig}
				style={style}
				className={cn("min-h-[200px] w-full", className)}
			>
				{renderedChildren as React.ReactElement}
			</ChartContainer>
		);
	}

	const curveType = curved ? "monotone" : "linear";

	const chartEl =
		chartType === "line" ? (
			<LineChart data={rawData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
				{showGrid ? <CartesianGrid vertical={false} strokeDasharray="3 3" /> : null}
				<XAxis dataKey={xKey} tickLine={false} axisLine={false} tickMargin={8} />
				{showYAxis ? <YAxis tickLine={false} axisLine={false} width={36} /> : null}
				{showTooltip ? <ChartTooltip content={<ChartTooltipContent />} /> : null}
				{showLegend ? <ChartLegend content={<ChartLegendContent />} /> : null}
				{series.map((s) => (
					<Line
						key={s.key}
						type={curveType}
						dataKey={s.key}
						stroke={`var(--color-${s.key})`}
						strokeWidth={2}
						dot={{ r: 3 }}
						isAnimationActive={false}
					/>
				))}
			</LineChart>
		) : chartType === "area" ? (
			<AreaChart data={rawData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
				{showGrid ? <CartesianGrid vertical={false} strokeDasharray="3 3" /> : null}
				<XAxis dataKey={xKey} tickLine={false} axisLine={false} tickMargin={8} />
				{showYAxis ? <YAxis tickLine={false} axisLine={false} width={36} /> : null}
				{showTooltip ? <ChartTooltip content={<ChartTooltipContent />} /> : null}
				{showLegend ? <ChartLegend content={<ChartLegendContent />} /> : null}
				{series.map((s) => (
					<Area
						key={s.key}
						type={curveType}
						dataKey={s.key}
						stackId={stacked ? "stack" : undefined}
						stroke={`var(--color-${s.key})`}
						fill={`var(--color-${s.key})`}
						fillOpacity={0.22}
						strokeWidth={2}
						isAnimationActive={false}
					/>
				))}
			</AreaChart>
		) : (
			<BarChart data={rawData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
				{showGrid ? <CartesianGrid vertical={false} strokeDasharray="3 3" /> : null}
				<XAxis dataKey={xKey} tickLine={false} axisLine={false} tickMargin={8} />
				{showYAxis ? <YAxis tickLine={false} axisLine={false} width={36} /> : null}
				{showTooltip ? <ChartTooltip content={<ChartTooltipContent />} /> : null}
				{showLegend ? <ChartLegend content={<ChartLegendContent />} /> : null}
				{series.map((s) => (
					<Bar
						key={s.key}
						dataKey={s.key}
						stackId={stacked ? "stack" : undefined}
						fill={`var(--color-${s.key})`}
						radius={radius}
						isAnimationActive={false}
					/>
				))}
			</BarChart>
		);

	return (
		<ChartContainer
			{...a2uiAttrs}
			config={chartConfig}
			style={style}
			className={cn("min-h-[200px] w-full", className)}
		>
			{chartEl}
		</ChartContainer>
	);
}

// ---- Pagination (composable + page/totalPages shorthand) -------------------------------------------

function A2UIPagination({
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
	const hasChildren = getChildIds(node).length > 0;
	const externalPage = asNumber(props.page ?? props.value);
	const totalPages = Math.max(1, Math.floor(asNumber(props.totalPages ?? props.count) ?? 5));
	const [page, setPage] = React.useState(externalPage ?? 1);
	React.useEffect(() => {
		if (externalPage !== undefined) setPage(externalPage);
	}, [externalPage]);

	const dispatch = buildActionDispatcher(ctx, node, "pageChange", scopePrefix);
	const valuePath = extractBindingPath(node.page ?? node.value);

	if (hasChildren) {
		return (
			<Pagination {...a2uiAttrs} className={asString(props.className)}>
				{renderedChildren}
			</Pagination>
		);
	}

	const go = (next: number) => {
		const clamped = Math.min(totalPages, Math.max(1, next));
		setPage(clamped);
		dispatch({ page: clamped, ...(valuePath ? { path: valuePath } : {}) });
	};

	const pages: Array<number | "ellipsis"> = [];
	if (totalPages <= 7) {
		for (let i = 1; i <= totalPages; i++) pages.push(i);
	} else {
		pages.push(1);
		if (page > 3) pages.push("ellipsis");
		for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) {
			pages.push(i);
		}
		if (page < totalPages - 2) pages.push("ellipsis");
		pages.push(totalPages);
	}

	return (
		<Pagination {...a2uiAttrs} className={asString(props.className)}>
			<PaginationContent>
				<PaginationItem>
					<PaginationPrevious
						href="#prev"
						onClick={(e) => {
							e.preventDefault();
							go(page - 1);
						}}
					/>
				</PaginationItem>
				{pages.map((entry, idx) =>
					entry === "ellipsis" ? (
						<PaginationItem key={`e-${idx}`}>
							<PaginationEllipsis />
						</PaginationItem>
					) : (
						<PaginationItem key={entry}>
							<PaginationLink
								href={`#page-${entry}`}
								isActive={entry === page}
								onClick={(e) => {
									e.preventDefault();
									go(entry);
								}}
							>
								{entry}
							</PaginationLink>
						</PaginationItem>
					),
				)}
				<PaginationItem>
					<PaginationNext
						href="#next"
						onClick={(e) => {
							e.preventDefault();
							go(page + 1);
						}}
					/>
				</PaginationItem>
			</PaginationContent>
		</Pagination>
	);
}

// ---- Select (composable + options[] shorthand) -----------------------------------------------------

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
	for (const cid of getChildIds(childNode)) {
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
	const [val, setVal] = React.useState<string | null>(externalValue ?? asString(props.defaultValue) ?? null);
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

// ---- Tabs ------------------------------------------------------------------------------------------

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
				const nextStr = String(next ?? "");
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
								<span>{tab.label}</span>
							</TabsTrigger>
						))}
					</TabsList>
					{tabs.map((tab) => (
						<TabsContent key={tab.value} value={tab.value}>
							{tab.contentId
								? renderNode(tab.contentId, ctx, new Set(visited), scopePrefix)
								: tab.content}
						</TabsContent>
					))}
				</>
			)}
		</Tabs>
	);
}

// ---- Toggle & ToggleGroup --------------------------------------------------------------------------

function A2UIToggle({
	node,
	props,
	a2uiAttrs,
	ctx,
	scopePrefix,
	textContent,
	renderedChildren,
}: {
	node: A2UIComponentNode;
	props: Record<string, unknown>;
	a2uiAttrs: Record<string, string>;
	ctx: SurfaceRenderContext;
	scopePrefix?: string;
	textContent: string | undefined;
	renderedChildren: React.ReactNode;
}) {
	const externalPressed = asBoolean(props.pressed);
	const [pressed, setPressed] = React.useState(externalPressed ?? asBoolean(props.defaultPressed) ?? false);
	React.useEffect(() => {
		if (externalPressed !== undefined) setPressed(externalPressed);
	}, [externalPressed]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.pressed);

	return (
		<Toggle
			{...a2uiAttrs}
			pressed={pressed}
			variant={props.variant === "outline" ? "outline" : "default"}
			size={props.size === "sm" || props.size === "lg" ? props.size : "default"}
			disabled={asBoolean(props.disabled)}
			aria-label={asString(props.ariaLabel)}
			className={asString(props.className)}
			onPressedChange={(next) => {
				setPressed(next);
				dispatch({ pressed: next, ...(valuePath ? { path: valuePath } : {}) });
			}}
		>
			{renderInlineIcon(props.icon)}
			{textContent}
			{renderedChildren}
		</Toggle>
	);
}

interface ToggleOption {
	value: string;
	label: string;
	icon?: string;
	disabled?: boolean;
}

function normalizeToggleOptions(raw: unknown): ToggleOption[] {
	if (!Array.isArray(raw)) return [];
	const out: ToggleOption[] = [];
	for (const item of raw) {
		if (typeof item === "string") {
			out.push({ value: item, label: item });
		} else if (isPlainRecord(item)) {
			const value = asString(item.value);
			if (value === undefined) continue;
			out.push({
				value,
				label: asString(item.label ?? item.text) ?? value,
				icon: asString(item.icon),
				disabled: asBoolean(item.disabled),
			});
		}
	}
	return out;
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
	const options = React.useMemo(() => normalizeToggleOptions(props.options), [props.options]);
	const multiple = asBoolean(props.multiple) ?? false;
	const externalValue = React.useMemo(
		() => (props.value !== undefined ? (asStringArray(props.value) ?? []) : undefined),
		[props.value],
	);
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
	const orientation = props.orientation === "vertical" ? "vertical" : "horizontal";
	const spacing = asNumber(props.spacing) ?? 0;
	const hasChildren = getChildIds(node).length > 0;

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
				const arr = Array.isArray(next) ? next.map(String) : [];
				setVal(arr);
				dispatch({
					value: multiple ? arr : (arr[0] ?? null),
					...(valuePath ? { path: valuePath } : {}),
				});
			}}
		>
			{hasChildren
				? renderedChildren
				: options.map((opt) => (
						<ToggleGroupItem key={opt.value} value={opt.value} disabled={opt.disabled}>
							{renderInlineIcon(opt.icon)}
							<span>{opt.label}</span>
						</ToggleGroupItem>
					))}
		</ToggleGroup>
	);
}

// ---- Collapsible & InputOTP & Overlay Stateful Wrappers --------------------------------------------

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
	const hasExplicitTrigger = getChildIds(node).some(
		(cid) => ctx.components[cid]?.component === "CollapsibleTrigger",
	);

	return (
		<Collapsible
			{...a2uiAttrs}
			open={open}
			disabled={asBoolean(props.disabled)}
			className={asString(props.className)}
			onOpenChange={(next) => {
				setOpen(next);
				dispatch({ open: next, ...(openPath ? { path: openPath } : {}) });
			}}
		>
			{!hasExplicitTrigger && title ? (
				<>
					<CollapsibleTrigger className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
						<span>{title}</span>
						<ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
					</CollapsibleTrigger>
					<CollapsibleContent className="pt-2">{renderedChildren}</CollapsibleContent>
				</>
			) : (
				renderedChildren
			)}
		</Collapsible>
	);
}

function A2UIInputOTP({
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
	const maxLength = Math.max(1, Math.min(12, Math.floor(asNumber(props.maxLength) ?? 6)));
	const externalValue = asString(props.value);
	const [val, setVal] = React.useState(externalValue ?? asString(props.defaultValue) ?? "");
	React.useEffect(() => {
		if (externalValue !== undefined) setVal(externalValue);
	}, [externalValue]);

	const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
	const valuePath = extractBindingPath(node.value);
	const hasChildren = getChildIds(node).length > 0;

	return (
		<div {...a2uiAttrs} className="inline-flex">
			<InputOTP
				maxLength={maxLength}
				value={val}
				disabled={asBoolean(props.disabled)}
				className={asString(props.className)}
				onChange={(next) => {
					setVal(next);
					dispatch({ value: next, ...(valuePath ? { path: valuePath } : {}) });
				}}
			>
				{hasChildren ? (
					renderedChildren
				) : (
					<InputOTPGroup>
						{Array.from({ length: maxLength }, (_, idx) => (
							<InputOTPSlot key={idx} index={idx} />
						))}
					</InputOTPGroup>
				)}
			</InputOTP>
		</div>
	);
}

function A2UIDrawer({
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

	const rawDir = asString(props.swipeDirection ?? props.direction) ?? "down";
	const swipeDirection: "down" | "up" | "left" | "right" =
		rawDir === "top" || rawDir === "up"
			? "up"
			: rawDir === "left"
				? "left"
				: rawDir === "right"
					? "right"
					: "down";
	const dispatch = buildActionDispatcher(ctx, node, "openChange", scopePrefix);
	const openPath = extractBindingPath(node.open);
	const hasTriggerChild = getChildIds(node).some(
		(cid) => ctx.components[cid]?.component === "DrawerTrigger",
	);
	const triggerLabel = asString(props.triggerLabel ?? props.trigger);
	const title = asString(props.title);
	const description = asString(props.description);

	return (
		<div {...a2uiAttrs} className={cn("inline-flex", asString(props.className))}>
			<Drawer
				open={open}
				modal={asBoolean(props.modal) ?? true}
				showSwipeHandle={asBoolean(props.showSwipeHandle) ?? true}
				swipeDirection={swipeDirection}
				onOpenChange={(next) => {
					setOpen(next);
					dispatch({ open: next, ...(openPath ? { path: openPath } : {}) });
				}}
			>
				{hasTriggerChild ? (
					renderedChildren
				) : (
					<>
						{triggerLabel ? (
							<DrawerTrigger render={<Button variant="outline" />}>{triggerLabel}</DrawerTrigger>
						) : null}
						<DrawerContent>
							{title || description ? (
								<DrawerHeader>
									{title ? <DrawerTitle>{title}</DrawerTitle> : null}
									{description ? <DrawerDescription>{description}</DrawerDescription> : null}
								</DrawerHeader>
							) : null}
							<div className="p-4">{renderedChildren}</div>
						</DrawerContent>
					</>
				)}
			</Drawer>
		</div>
	);
}

function A2UIDialog({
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

	const dispatch = buildActionDispatcher(ctx, node, "openChange", scopePrefix);
	const openPath = extractBindingPath(node.open);
	const hasTriggerChild = getChildIds(node).some(
		(cid) => ctx.components[cid]?.component === "DialogTrigger",
	);
	const triggerLabel = asString(props.triggerLabel ?? props.trigger);
	const title = asString(props.title);
	const description = asString(props.description);

	return (
		<div {...a2uiAttrs} className={cn("inline-flex", asString(props.className))}>
			<Dialog
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					dispatch({ open: next, ...(openPath ? { path: openPath } : {}) });
				}}
			>
				{hasTriggerChild ? (
					renderedChildren
				) : (
					<>
						{triggerLabel ? (
							<DialogTrigger render={<Button variant="outline" />}>{triggerLabel}</DialogTrigger>
						) : null}
						<DialogContent>
							{title || description ? (
								<DialogHeader>
									{title ? <DialogTitle>{title}</DialogTitle> : null}
									{description ? <DialogDescription>{description}</DialogDescription> : null}
								</DialogHeader>
							) : null}
							{renderedChildren}
						</DialogContent>
					</>
				)}
			</Dialog>
		</div>
	);
}

function A2UIAlertDialog({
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

	const dispatch = buildActionDispatcher(ctx, node, "openChange", scopePrefix);
	const openPath = extractBindingPath(node.open);
	const hasTriggerChild = getChildIds(node).some(
		(cid) => ctx.components[cid]?.component === "AlertDialogTrigger",
	);
	const triggerLabel = asString(props.triggerLabel ?? props.trigger);
	const title = asString(props.title);
	const description = asString(props.description);

	return (
		<div {...a2uiAttrs} className={cn("inline-flex", asString(props.className))}>
			<AlertDialog
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					dispatch({ open: next, ...(openPath ? { path: openPath } : {}) });
				}}
			>
				{hasTriggerChild ? (
					renderedChildren
				) : (
					<>
						{triggerLabel ? (
							<AlertDialogTrigger render={<Button variant="outline" />}>{triggerLabel}</AlertDialogTrigger>
						) : null}
						<AlertDialogContent>
							{title || description ? (
								<AlertDialogHeader>
									{title ? <AlertDialogTitle>{title}</AlertDialogTitle> : null}
									{description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
								</AlertDialogHeader>
							) : null}
							{renderedChildren}
						</AlertDialogContent>
					</>
				)}
			</AlertDialog>
		</div>
	);
}

function A2UISheet({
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

	const dispatch = buildActionDispatcher(ctx, node, "openChange", scopePrefix);
	const openPath = extractBindingPath(node.open);
	const hasTriggerChild = getChildIds(node).some(
		(cid) => ctx.components[cid]?.component === "SheetTrigger",
	);
	const triggerLabel = asString(props.triggerLabel ?? props.trigger);
	const title = asString(props.title);
	const description = asString(props.description);
	const side =
		props.side === "top" || props.side === "bottom" || props.side === "left"
			? props.side
			: "right";

	return (
		<div {...a2uiAttrs} className={cn("inline-flex", asString(props.className))}>
			<Sheet
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					dispatch({ open: next, ...(openPath ? { path: openPath } : {}) });
				}}
			>
				{hasTriggerChild ? (
					renderedChildren
				) : (
					<>
						{triggerLabel ? (
							<SheetTrigger render={<Button variant="outline" />}>{triggerLabel}</SheetTrigger>
						) : null}
						<SheetContent side={side}>
							{title || description ? (
								<SheetHeader>
									{title ? <SheetTitle>{title}</SheetTitle> : null}
									{description ? <SheetDescription>{description}</SheetDescription> : null}
								</SheetHeader>
							) : null}
							<div className="px-4">{renderedChildren}</div>
						</SheetContent>
					</>
				)}
			</Sheet>
		</div>
	);
}

function A2UIPopover({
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

	const dispatch = buildActionDispatcher(ctx, node, "openChange", scopePrefix);
	const openPath = extractBindingPath(node.open);
	const hasTriggerChild = getChildIds(node).some(
		(cid) => ctx.components[cid]?.component === "PopoverTrigger",
	);
	const triggerLabel = asString(props.triggerLabel ?? props.trigger);
	const title = asString(props.title);
	const description = asString(props.description);

	return (
		<div {...a2uiAttrs} className={cn("inline-flex", asString(props.className))}>
			<Popover
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					dispatch({ open: next, ...(openPath ? { path: openPath } : {}) });
				}}
			>
				{hasTriggerChild ? (
					renderedChildren
				) : (
					<>
						{triggerLabel ? (
							<PopoverTrigger render={<Button variant="outline" />}>{triggerLabel}</PopoverTrigger>
						) : null}
						<PopoverContent>
							{title || description ? (
								<PopoverHeader>
									{title ? <PopoverTitle>{title}</PopoverTitle> : null}
									{description ? <PopoverDescription>{description}</PopoverDescription> : null}
								</PopoverHeader>
							) : null}
							{renderedChildren}
						</PopoverContent>
					</>
				)}
			</Popover>
		</div>
	);
}

// ---- Recursive node rendering ----------------------------------------------------------------------

function getChildIds(node: A2UIComponentNode): string[] {
	if (Array.isArray(node.children)) {
		return node.children.filter((c): c is string => typeof c === "string");
	}
	if (isPlainRecord(node.children) && Array.isArray(node.children.explicitList)) {
		return node.children.explicitList.filter((c): c is string => typeof c === "string");
	}
	if (typeof node.child === "string" && node.child) {
		return [node.child];
	}
	return [];
}

function renderChildren(
	node: A2UIComponentNode,
	ctx: SurfaceRenderContext,
	visited: Set<string>,
	scopePrefix?: string,
): React.ReactNode {
	if (isPlainRecord(node.children) && typeof node.children.componentId === "string" && typeof node.children.path === "string") {
		const list = resolvePointer(ctx.dataModel, node.children.path, scopePrefix);
		if (!Array.isArray(list)) return null;
		const basePath = node.children.path.startsWith("/")
			? node.children.path
			: scopePrefix
				? `${scopePrefix.replace(/\/$/, "")}/${node.children.path}`
				: `/${node.children.path}`;
		return list.map((_, idx) => (
			<React.Fragment key={`${node.id}-tpl-${idx}`}>
				{renderNode(node.children && isPlainRecord(node.children) ? String(node.children.componentId) : "", ctx, new Set(visited), `${basePath}/${idx}`)}
			</React.Fragment>
		));
	}
	const ids = getChildIds(node);
	if (ids.length === 0) return null;
	return ids.map((childId, idx) => (
		<React.Fragment key={`${childId}-${idx}`}>
			{renderNode(childId, ctx, new Set(visited), scopePrefix)}
		</React.Fragment>
	));
}

function resolveNodeProps(
	node: A2UIComponentNode,
	dataModel: Record<string, unknown>,
	scopePrefix?: string,
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [key, val] of Object.entries(node)) {
		if (key === "id" || key === "component" || key === "@catalogId" || key === "children" || key === "child" || key === "action") {
			continue;
		}
		out[key] = resolveValue(val, dataModel, scopePrefix);
	}
	return out;
}

function hasButtonLikeChild(node: A2UIComponentNode, ctx: SurfaceRenderContext): boolean {
	return getChildIds(node).some((cid) => {
		const comp = ctx.components[cid]?.component;
		return comp === "Button" || comp === "Toggle" || comp === "InputGroupButton";
	});
}

function renderNode(
	id: string,
	ctx: SurfaceRenderContext,
	visited: Set<string>,
	scopePrefix?: string,
): React.ReactNode {
	if (!id || visited.has(id)) return null;
	const node = ctx.components[id];
	if (!node) return null;
	visited.add(id);

	const nodeCatalog = node["@catalogId"];
	if (nodeCatalog && nodeCatalog !== ctx.catalogId && nodeCatalog !== CATALOG_ID) {
		return <ExternalCatalogHost key={id} node={node} ctx={ctx} />;
	}

	const a2uiAttrs = {
		"data-a2ui-id": node.id,
		"data-a2ui-type": node.component,
		"data-a2ui-catalog": nodeCatalog || ctx.catalogId,
	};

	const props = resolveNodeProps(node, ctx.dataModel, scopePrefix);
	const className = asString(props.className);
	const textContent = asString(props.text ?? props.label);
	const children = renderChildren(node, ctx, visited, scopePrefix);
	const hasChildren = getChildIds(node).length > 0;

	switch (node.component) {
		// ---- Layout & Typography Primitives ----
		case "Stack": {
			const dir = props.direction === "horizontal" ? "flex-row" : "flex-col";
			const gap = GAP_CLASSES[asString(props.gap) ?? "md"] ?? GAP_CLASSES.md;
			const align = ALIGN_CLASSES[asString(props.align) ?? ""] ?? "";
			const justify = JUSTIFY_CLASSES[asString(props.justify) ?? ""] ?? "";
			const padding = PADDING_CLASSES[asString(props.padding) ?? "none"] ?? "";
			const wrap = asBoolean(props.wrap) ? "flex-wrap" : "";
			const fullWidth = asBoolean(props.fullWidth) ? "w-full" : "";
			return (
				<div
					{...a2uiAttrs}
					className={cn("flex min-w-0", dir, gap, align, justify, padding, wrap, fullWidth, className)}
				>
					{children}
				</div>
			);
		}
		case "Grid": {
			const colsKey = asString(props.columns) ?? "2";
			const cols = GRID_COLS_CLASSES[colsKey] ?? GRID_COLS_CLASSES["2"];
			const gap = GAP_CLASSES[asString(props.gap) ?? "md"] ?? GAP_CLASSES.md;
			const align = ALIGN_CLASSES[asString(props.align) ?? ""] ?? "";
			const padding = PADDING_CLASSES[asString(props.padding) ?? "none"] ?? "";
			return (
				<div {...a2uiAttrs} className={cn("grid min-w-0", cols, gap, align, padding, className)}>
					{children}
				</div>
			);
		}
		case "Box": {
			const padding = PADDING_CLASSES[asString(props.padding) ?? "none"] ?? "";
			const surface = SURFACE_CLASSES[asString(props.surface) ?? "transparent"] ?? "";
			const rounded = ROUNDED_CLASSES[asString(props.rounded) ?? "none"] ?? "";
			const maxWidth = MAX_WIDTH_CLASSES[asString(props.maxWidth) ?? ""] ?? "";
			const bordered = asBoolean(props.bordered) ? "border border-border" : "";
			const centered = asBoolean(props.centered) ? "mx-auto" : "";
			return (
				<div
					{...a2uiAttrs}
					className={cn("min-w-0", padding, surface, rounded, maxWidth, bordered, centered, className)}
				>
					{children}
				</div>
			);
		}
		case "Text": {
			const size = TEXT_SIZE_CLASSES[asString(props.size) ?? "sm"] ?? TEXT_SIZE_CLASSES.sm;
			const tone = TEXT_TONE_CLASSES[asString(props.tone) ?? "default"] ?? TEXT_TONE_CLASSES.default;
			const weight = TEXT_WEIGHT_CLASSES[asString(props.weight) ?? "normal"] ?? "";
			const align = TEXT_ALIGN_CLASSES[asString(props.align) ?? ""] ?? "";
			const truncate = asBoolean(props.truncate) ? "truncate" : "";
			const mono = asBoolean(props.mono) ? "font-mono" : "";
			const inline = asBoolean(props.inline);
			const Tag = inline ? "span" : "p";
			return (
				<Tag {...a2uiAttrs} className={cn(size, tone, weight, align, truncate, mono, className)}>
					{textContent}
					{children}
				</Tag>
			);
		}
		case "Heading": {
			const level = asNumber(props.level) ?? 2;
			const tone = TEXT_TONE_CLASSES[asString(props.tone) ?? "default"] ?? TEXT_TONE_CLASSES.default;
			const levelClasses =
				level === 1
					? "text-2xl font-semibold tracking-tight"
					: level === 3
						? "text-base font-semibold tracking-tight"
						: level === 4
							? "text-sm font-semibold"
							: "text-lg font-semibold tracking-tight";
			const Tag = level === 1 ? "h1" : level === 3 ? "h3" : level === 4 ? "h4" : "h2";
			return (
				<Tag {...a2uiAttrs} className={cn(levelClasses, tone, className)}>
					{textContent}
					{children}
				</Tag>
			);
		}
		case "Code": {
			const code = asString(props.code ?? props.text) ?? "";
			const isBlock = asBoolean(props.block) ?? code.includes("\n");
			if (isBlock) {
				return (
					<pre
						{...a2uiAttrs}
						className={cn(
							"overflow-x-auto rounded-lg border border-border bg-muted/60 p-3 font-mono text-xs leading-relaxed text-foreground",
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
					className={cn("rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground", className)}
				>
					{code}
				</code>
			);
		}
		case "Icon": {
			const Comp = lookupIcon(props.name ?? props.icon) ?? Circle;
			const size = ICON_SIZE_CLASSES[asString(props.size) ?? "md"] ?? ICON_SIZE_CLASSES.md;
			const tone = TEXT_TONE_CLASSES[asString(props.tone) ?? "default"] ?? TEXT_TONE_CLASSES.default;
			return <Comp {...a2uiAttrs} className={cn("shrink-0", size, tone, className)} aria-hidden="true" />;
		}

		// ---- Official Pine-missing shadcn/ui Components (First-Class Wrappers) ----
		case "Accordion":
			return (
				<A2UIAccordion
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					visited={visited}
					renderedChildren={children}
				/>
			);
		case "AccordionItem":
			return (
				<AccordionItem
					{...a2uiAttrs}
					value={asString(props.value) ?? id}
					disabled={asBoolean(props.disabled)}
					className={className}
				>
					{children}
				</AccordionItem>
			);
		case "AccordionTrigger":
			return (
				<AccordionTrigger {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</AccordionTrigger>
			);
		case "AccordionContent":
			return (
				<AccordionContent {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</AccordionContent>
			);

		case "RadioGroup":
			return (
				<A2UIRadioGroup
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "RadioGroupItem": {
			const value = asString(props.value) ?? id;
			const labelText = asString(props.label ?? props.text);
			const disabled = asBoolean(props.disabled);
			if (labelText) {
				return (
					<label
						{...a2uiAttrs}
						className={cn(
							"inline-flex cursor-pointer items-center gap-2 text-sm text-foreground",
							disabled && "cursor-not-allowed opacity-50",
							className,
						)}
					>
						<RadioGroupItem value={value} disabled={disabled} />
						<span>{labelText}</span>
					</label>
				);
			}
			return <RadioGroupItem {...a2uiAttrs} value={value} disabled={disabled} className={className} />;
		}

		case "Pagination":
			return (
				<A2UIPagination
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "PaginationContent":
			return (
				<PaginationContent {...a2uiAttrs} className={className}>
					{children}
				</PaginationContent>
			);
		case "PaginationItem":
			return (
				<PaginationItem {...a2uiAttrs} className={className}>
					{children}
				</PaginationItem>
			);
		case "PaginationLink": {
			const dispatch = buildActionDispatcher(ctx, node, "click", scopePrefix);
			return (
				<PaginationLink
					{...a2uiAttrs}
					href={asString(props.href) ?? "#"}
					isActive={asBoolean(props.isActive ?? props.active)}
					size={props.size === "default" ? "default" : "icon"}
					className={className}
					onClick={(e) => {
						e.preventDefault();
						dispatch({ page: props.page ?? textContent });
					}}
				>
					{textContent}
					{children}
				</PaginationLink>
			);
		}
		case "PaginationPrevious": {
			const dispatch = buildActionDispatcher(ctx, node, "previous", scopePrefix);
			return (
				<PaginationPrevious
					{...a2uiAttrs}
					href={asString(props.href) ?? "#"}
					text={asString(props.text ?? props.label) ?? "Previous"}
					className={className}
					onClick={(e) => {
						e.preventDefault();
						dispatch();
					}}
				/>
			);
		}
		case "PaginationNext": {
			const dispatch = buildActionDispatcher(ctx, node, "next", scopePrefix);
			return (
				<PaginationNext
					{...a2uiAttrs}
					href={asString(props.href) ?? "#"}
					text={asString(props.text ?? props.label) ?? "Next"}
					className={className}
					onClick={(e) => {
						e.preventDefault();
						dispatch();
					}}
				/>
			);
		}
		case "PaginationEllipsis":
			return <PaginationEllipsis {...a2uiAttrs} className={className} />;

		case "NativeSelect":
			return (
				<A2UINativeSelect
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "NativeSelectOption":
			return (
				<NativeSelectOption
					{...a2uiAttrs}
					value={asString(props.value) ?? textContent ?? ""}
					disabled={asBoolean(props.disabled)}
					className={className}
				>
					{textContent ?? asString(props.value)}
					{children}
				</NativeSelectOption>
			);
		case "NativeSelectOptGroup":
			return (
				<NativeSelectOptGroup
					{...a2uiAttrs}
					label={asString(props.label) ?? ""}
					disabled={asBoolean(props.disabled)}
					className={className}
				>
					{children}
				</NativeSelectOptGroup>
			);

		case "AspectRatio":
			return (
				<AspectRatio {...a2uiAttrs} ratio={parseRatio(props.ratio, 16 / 9)} className={className}>
					{children}
				</AspectRatio>
			);

		case "Calendar":
			return (
				<A2UICalendar
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
				/>
			);

		case "Carousel": {
			const orientation = props.orientation === "vertical" ? "vertical" : "horizontal";
			const loop = asBoolean(props.loop);
			const align = props.align === "start" || props.align === "end" ? props.align : "center";
			const showControls = asBoolean(props.showControls);
			const hasPrevNext = getChildIds(node).some((cid) => {
				const c = ctx.components[cid]?.component;
				return c === "CarouselPrevious" || c === "CarouselNext";
			});
			return (
				<Carousel
					{...a2uiAttrs}
					orientation={orientation}
					opts={{ ...(loop !== undefined ? { loop } : {}), align }}
					className={cn("w-full", className)}
				>
					{children}
					{showControls && !hasPrevNext ? (
						<>
							<CarouselPrevious />
							<CarouselNext />
						</>
					) : null}
				</Carousel>
			);
		}
		case "CarouselContent":
			return (
				<CarouselContent {...a2uiAttrs} className={className}>
					{children}
				</CarouselContent>
			);
		case "CarouselItem":
			return (
				<CarouselItem {...a2uiAttrs} className={className}>
					{children}
				</CarouselItem>
			);
		case "CarouselPrevious":
			return (
				<CarouselPrevious
					{...a2uiAttrs}
					variant={asString(props.variant) as React.ComponentProps<typeof Button>["variant"]}
					size={asString(props.size) as React.ComponentProps<typeof Button>["size"]}
					className={className}
				/>
			);
		case "CarouselNext":
			return (
				<CarouselNext
					{...a2uiAttrs}
					variant={asString(props.variant) as React.ComponentProps<typeof Button>["variant"]}
					size={asString(props.size) as React.ComponentProps<typeof Button>["size"]}
					className={className}
				/>
			);

		case "Chart":
		case "ChartContainer":
			return (
				<A2UIChart
					key={id}
					props={props}
					a2uiAttrs={a2uiAttrs}
					renderedChildren={children}
					hasChildren={hasChildren}
				/>
			);

		case "Drawer":
			return (
				<A2UIDrawer
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "DrawerTrigger": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<DrawerTrigger
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</DrawerTrigger>
			);
		}
		case "DrawerContent":
			return (
				<DrawerContent {...a2uiAttrs} className={className}>
					{children}
				</DrawerContent>
			);
		case "DrawerHeader":
			return (
				<DrawerHeader {...a2uiAttrs} className={className}>
					{children}
				</DrawerHeader>
			);
		case "DrawerTitle":
			return (
				<DrawerTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</DrawerTitle>
			);
		case "DrawerDescription":
			return (
				<DrawerDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</DrawerDescription>
			);
		case "DrawerFooter":
			return (
				<DrawerFooter {...a2uiAttrs} className={className}>
					{children}
				</DrawerFooter>
			);
		case "DrawerClose": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<DrawerClose
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</DrawerClose>
			);
		}
		case "DrawerSwipeHandle":
			return <DrawerSwipeHandle {...a2uiAttrs} className={className} />;

		case "NavigationMenu": {
			const rawItems = Array.isArray(props.items) ? props.items : [];
			return (
				<NavigationMenu
					{...a2uiAttrs}
					align={props.align === "center" || props.align === "end" ? props.align : "start"}
					className={className}
				>
					{hasChildren ? (
						children
					) : (
						<NavigationMenuList>
							{rawItems.map((entry, idx) => {
								if (!isPlainRecord(entry)) return null;
								const label = asString(entry.label ?? entry.title) ?? `Item ${idx + 1}`;
								const href = asString(entry.href);
								const active = asBoolean(entry.active);
								const dispatch = buildActionDispatcher(ctx, node, "navigate", scopePrefix);
								return (
									<NavigationMenuItem key={`${label}-${idx}`}>
										<NavigationMenuLink
											href={href ?? "#"}
											active={active}
											onClick={(e) => {
												e.preventDefault();
												dispatch({ label, href });
											}}
										>
											{label}
										</NavigationMenuLink>
									</NavigationMenuItem>
								);
							})}
						</NavigationMenuList>
					)}
				</NavigationMenu>
			);
		}
		case "NavigationMenuList":
			return (
				<NavigationMenuList {...a2uiAttrs} className={className}>
					{children}
				</NavigationMenuList>
			);
		case "NavigationMenuItem":
			return (
				<NavigationMenuItem {...a2uiAttrs} value={asString(props.value)} className={className}>
					{children}
				</NavigationMenuItem>
			);
		case "NavigationMenuTrigger":
			return (
				<NavigationMenuTrigger {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</NavigationMenuTrigger>
			);
		case "NavigationMenuContent":
			return (
				<NavigationMenuContent {...a2uiAttrs} className={className}>
					{children}
				</NavigationMenuContent>
			);
		case "NavigationMenuLink": {
			const dispatch = buildActionDispatcher(ctx, node, "navigate", scopePrefix);
			return (
				<NavigationMenuLink
					{...a2uiAttrs}
					href={asString(props.href) ?? "#"}
					active={asBoolean(props.active)}
					className={className}
					onClick={(e) => {
						e.preventDefault();
						dispatch({ href: asString(props.href), label: textContent });
					}}
				>
					{textContent}
					{children}
				</NavigationMenuLink>
			);
		}

		case "Menubar":
			return (
				<Menubar {...a2uiAttrs} className={className}>
					{children}
				</Menubar>
			);
		case "MenubarMenu":
			return <MenubarMenu>{children}</MenubarMenu>;
		case "MenubarGroup":
			return <MenubarGroup>{children}</MenubarGroup>;
		case "MenubarTrigger":
			return (
				<MenubarTrigger {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</MenubarTrigger>
			);
		case "MenubarContent":
			return (
				<MenubarContent {...a2uiAttrs} className={className}>
					{children}
				</MenubarContent>
			);
		case "MenubarItem": {
			const dispatch = buildActionDispatcher(ctx, node, "select", scopePrefix);
			return (
				<MenubarItem
					{...a2uiAttrs}
					inset={asBoolean(props.inset)}
					variant={props.variant === "destructive" ? "destructive" : "default"}
					disabled={asBoolean(props.disabled)}
					className={className}
					onClick={() => dispatch({ label: textContent })}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</MenubarItem>
			);
		}
		case "MenubarCheckboxItem": {
			const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
			return (
				<MenubarCheckboxItem
					{...a2uiAttrs}
					checked={asBoolean(props.checked)}
					inset={asBoolean(props.inset)}
					disabled={asBoolean(props.disabled)}
					className={className}
					onCheckedChange={(next) => dispatch({ checked: next, label: textContent })}
				>
					{textContent}
					{children}
				</MenubarCheckboxItem>
			);
		}
		case "MenubarRadioGroup": {
			const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
			return (
				<MenubarRadioGroup
					{...a2uiAttrs}
					value={asString(props.value)}
					onValueChange={(next) => dispatch({ value: String(next ?? "") })}
				>
					{children}
				</MenubarRadioGroup>
			);
		}
		case "MenubarRadioItem":
			return (
				<MenubarRadioItem
					{...a2uiAttrs}
					value={asString(props.value) ?? textContent ?? id}
					inset={asBoolean(props.inset)}
					disabled={asBoolean(props.disabled)}
					className={className}
				>
					{textContent}
					{children}
				</MenubarRadioItem>
			);
		case "MenubarLabel":
			return (
				<MenubarLabel {...a2uiAttrs} inset={asBoolean(props.inset)} className={className}>
					{textContent}
					{children}
				</MenubarLabel>
			);
		case "MenubarSeparator":
			return <MenubarSeparator {...a2uiAttrs} className={className} />;
		case "MenubarShortcut":
			return (
				<MenubarShortcut {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</MenubarShortcut>
			);

		case "Toaster": {
			const position = asString(props.position) as React.ComponentProps<typeof SonnerToaster>["position"];
			return (
				<div {...a2uiAttrs} className={className}>
					<SonnerToaster
						position={position ?? "bottom-right"}
						richColors={asBoolean(props.richColors)}
						expand={asBoolean(props.expand)}
						closeButton={asBoolean(props.closeButton)}
						visibleToasts={asNumber(props.visibleToasts)}
					/>
				</div>
			);
		}

		case "DirectionProvider": {
			const dir = props.dir === "rtl" || props.direction === "rtl" ? "rtl" : "ltr";
			return (
				<DirectionProvider direction={dir}>
					<div {...a2uiAttrs} dir={dir} className={className}>
						{children}
					</div>
				</DirectionProvider>
			);
		}

		// ---- Core shadcn/ui Components ----
		case "Card": {
			const size = props.size === "sm" ? "sm" : "default";
			const title = asString(props.title);
			const description = asString(props.description);
			return (
				<Card {...a2uiAttrs} size={size} className={className}>
					{title || description ? (
						<CardHeader>
							{title ? <CardTitle>{title}</CardTitle> : null}
							{description ? <CardDescription>{description}</CardDescription> : null}
						</CardHeader>
					) : null}
					{children}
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
					type="button"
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
			const showValue = asBoolean(props.showValue) ?? false;
			return (
				<Progress {...a2uiAttrs} value={value} max={max} className={className}>
					{label ? <ProgressLabel>{label}</ProgressLabel> : null}
					{showValue ? <ProgressValue /> : null}
					{children}
				</Progress>
			);
		}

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

		case "Tabs":
			return (
				<A2UITabs
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					visited={visited}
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
				<TabsTrigger {...a2uiAttrs} value={asString(props.value) ?? id} disabled={asBoolean(props.disabled)} className={className}>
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

		case "Toggle":
			return (
				<A2UIToggle
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					textContent={textContent}
					renderedChildren={children}
				/>
			);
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
					aria-label={asString(props.ariaLabel)}
					className={className}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</ToggleGroupItem>
			);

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
				<SelectTrigger {...a2uiAttrs} size={props.size === "sm" ? "sm" : "default"} className={className}>
					{children ?? <SelectValue placeholder={asString(props.placeholder) ?? "Select..."} />}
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
		case "SelectItem":
			return (
				<SelectItem {...a2uiAttrs} value={asString(props.value) ?? id} disabled={asBoolean(props.disabled)} className={className}>
					{textContent ?? asString(props.value)}
					{children}
				</SelectItem>
			);
		case "SelectSeparator":
			return <SelectSeparator {...a2uiAttrs} className={className} />;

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
			const icon = props.icon;
			const dispatch = node.action ? buildActionDispatcher(ctx, node, "click", scopePrefix) : undefined;
			return (
				<Item
					{...a2uiAttrs}
					variant={variant}
					size={size}
					className={cn(dispatch ? "cursor-pointer" : "", className)}
					onClick={dispatch ? () => dispatch() : undefined}
				>
					{icon ? <ItemMedia variant="icon">{renderInlineIcon(icon)}</ItemMedia> : null}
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
				<ItemMedia {...a2uiAttrs} variant={asString(props.variant) as React.ComponentProps<typeof ItemMedia>["variant"]} className={className}>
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

		case "FieldSet":
			return (
				<FieldSet {...a2uiAttrs} className={className}>
					{children}
				</FieldSet>
			);
		case "FieldLegend":
			return (
				<FieldLegend {...a2uiAttrs} variant={props.variant === "label" ? "label" : "legend"} className={className}>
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

		case "Table": {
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
			const style: React.CSSProperties = {};
			if (typeof props.maxHeight === "number" || typeof props.maxHeight === "string") style.maxHeight = props.maxHeight;
			if (typeof props.height === "number" || typeof props.height === "string") style.height = props.height;
			return (
				<ScrollArea {...a2uiAttrs} style={style} className={className}>
					{children}
					{props.orientation === "horizontal" ? <ScrollBar orientation="horizontal" /> : null}
				</ScrollArea>
			);
		}

		// ---- Extended Official shadcn/ui Components ----
		case "Breadcrumb":
			return (
				<Breadcrumb {...a2uiAttrs} className={className}>
					{children}
				</Breadcrumb>
			);
		case "BreadcrumbList":
			return (
				<BreadcrumbList {...a2uiAttrs} className={className}>
					{children}
				</BreadcrumbList>
			);
		case "BreadcrumbItem":
			return (
				<BreadcrumbItem {...a2uiAttrs} className={className}>
					{children}
				</BreadcrumbItem>
			);
		case "BreadcrumbLink": {
			const dispatch = buildActionDispatcher(ctx, node, "navigate", scopePrefix);
			return (
				<BreadcrumbLink
					{...a2uiAttrs}
					href={asString(props.href) ?? "#"}
					className={className}
					onClick={(e) => {
						e.preventDefault();
						dispatch({ href: asString(props.href), label: textContent });
					}}
				>
					{textContent}
					{children}
				</BreadcrumbLink>
			);
		}
		case "BreadcrumbPage":
			return (
				<BreadcrumbPage {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</BreadcrumbPage>
			);
		case "BreadcrumbSeparator":
			return (
				<BreadcrumbSeparator {...a2uiAttrs} className={className}>
					{children}
				</BreadcrumbSeparator>
			);
		case "BreadcrumbEllipsis":
			return <BreadcrumbEllipsis {...a2uiAttrs} className={className} />;

		case "ButtonGroup":
			return (
				<ButtonGroup
					{...a2uiAttrs}
					orientation={props.orientation === "vertical" ? "vertical" : "horizontal"}
					className={className}
				>
					{children}
				</ButtonGroup>
			);
		case "ButtonGroupText":
			return (
				<ButtonGroupText {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</ButtonGroupText>
			);
		case "ButtonGroupSeparator":
			return (
				<ButtonGroupSeparator
					{...a2uiAttrs}
					orientation={props.orientation === "horizontal" ? "horizontal" : "vertical"}
					className={className}
				/>
			);

		case "InputGroup":
			return (
				<InputGroup {...a2uiAttrs} className={className}>
					{children}
				</InputGroup>
			);
		case "InputGroupAddon":
			return (
				<InputGroupAddon
					{...a2uiAttrs}
					align={asString(props.align) as React.ComponentProps<typeof InputGroupAddon>["align"]}
					className={className}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</InputGroupAddon>
			);
		case "InputGroupButton": {
			const dispatch = buildActionDispatcher(ctx, node, "click", scopePrefix);
			return (
				<InputGroupButton
					{...a2uiAttrs}
					variant={asString(props.variant) as React.ComponentProps<typeof InputGroupButton>["variant"]}
					size={asString(props.size) as React.ComponentProps<typeof InputGroupButton>["size"]}
					disabled={asBoolean(props.disabled)}
					className={className}
					onClick={() => dispatch()}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</InputGroupButton>
			);
		}
		case "InputGroupText":
			return (
				<InputGroupText {...a2uiAttrs} className={className}>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</InputGroupText>
			);
		case "InputGroupInput":
			return (
				<InputGroupInput
					{...a2uiAttrs}
					type={asString(props.type) ?? "text"}
					defaultValue={asString(props.value ?? props.defaultValue)}
					placeholder={asString(props.placeholder)}
					disabled={asBoolean(props.disabled)}
					className={className}
				/>
			);
		case "InputGroupTextarea":
			return (
				<InputGroupTextarea
					{...a2uiAttrs}
					defaultValue={asString(props.value ?? props.defaultValue)}
					placeholder={asString(props.placeholder)}
					rows={asNumber(props.rows)}
					disabled={asBoolean(props.disabled)}
					className={className}
				/>
			);

		case "InputOTP":
			return (
				<A2UIInputOTP
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "InputOTPGroup":
			return (
				<InputOTPGroup {...a2uiAttrs} className={className}>
					{children}
				</InputOTPGroup>
			);
		case "InputOTPSlot":
			return <InputOTPSlot {...a2uiAttrs} index={asNumber(props.index) ?? 0} className={className} />;
		case "InputOTPSeparator":
			return <InputOTPSeparator {...a2uiAttrs} className={className} />;

		case "Kbd":
			return (
				<Kbd {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</Kbd>
			);
		case "KbdGroup":
			return (
				<KbdGroup {...a2uiAttrs} className={className}>
					{children}
				</KbdGroup>
			);

		case "Skeleton":
			return <Skeleton {...a2uiAttrs} className={cn("h-4 w-full", className)} />;
		case "Spinner":
			return <Spinner {...a2uiAttrs} className={className} />;

		case "Dialog":
			return (
				<A2UIDialog
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "DialogTrigger": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<DialogTrigger
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</DialogTrigger>
			);
		}
		case "DialogContent":
			return (
				<DialogContent {...a2uiAttrs} showCloseButton={asBoolean(props.showCloseButton) ?? true} className={className}>
					{children}
				</DialogContent>
			);
		case "DialogHeader":
			return (
				<DialogHeader {...a2uiAttrs} className={className}>
					{children}
				</DialogHeader>
			);
		case "DialogTitle":
			return (
				<DialogTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</DialogTitle>
			);
		case "DialogDescription":
			return (
				<DialogDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</DialogDescription>
			);
		case "DialogFooter":
			return (
				<DialogFooter {...a2uiAttrs} showCloseButton={asBoolean(props.showCloseButton)} className={className}>
					{children}
				</DialogFooter>
			);
		case "DialogClose": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<DialogClose
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</DialogClose>
			);
		}

		case "AlertDialog":
			return (
				<A2UIAlertDialog
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "AlertDialogTrigger": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<AlertDialogTrigger
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</AlertDialogTrigger>
			);
		}
		case "AlertDialogContent":
			return (
				<AlertDialogContent {...a2uiAttrs} size={props.size === "sm" ? "sm" : "default"} className={className}>
					{children}
				</AlertDialogContent>
			);
		case "AlertDialogHeader":
			return (
				<AlertDialogHeader {...a2uiAttrs} className={className}>
					{children}
				</AlertDialogHeader>
			);
		case "AlertDialogTitle":
			return (
				<AlertDialogTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</AlertDialogTitle>
			);
		case "AlertDialogDescription":
			return (
				<AlertDialogDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</AlertDialogDescription>
			);
		case "AlertDialogFooter":
			return (
				<AlertDialogFooter {...a2uiAttrs} className={className}>
					{children}
				</AlertDialogFooter>
			);
		case "AlertDialogAction": {
			const dispatch = buildActionDispatcher(ctx, node, "confirm", scopePrefix);
			return (
				<AlertDialogAction {...a2uiAttrs} className={className} onClick={() => dispatch()}>
					{textContent}
					{children}
				</AlertDialogAction>
			);
		}
		case "AlertDialogCancel": {
			const dispatch = buildActionDispatcher(ctx, node, "cancel", scopePrefix);
			return (
				<AlertDialogCancel {...a2uiAttrs} className={className} onClick={() => dispatch()}>
					{textContent}
					{children}
				</AlertDialogCancel>
			);
		}

		case "Sheet":
			return (
				<A2UISheet
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "SheetTrigger": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<SheetTrigger
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</SheetTrigger>
			);
		}
		case "SheetContent":
			return (
				<SheetContent
					{...a2uiAttrs}
					side={props.side === "top" || props.side === "bottom" || props.side === "left" ? props.side : "right"}
					showCloseButton={asBoolean(props.showCloseButton) ?? true}
					className={className}
				>
					{children}
				</SheetContent>
			);
		case "SheetHeader":
			return (
				<SheetHeader {...a2uiAttrs} className={className}>
					{children}
				</SheetHeader>
			);
		case "SheetTitle":
			return (
				<SheetTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</SheetTitle>
			);
		case "SheetDescription":
			return (
				<SheetDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</SheetDescription>
			);
		case "SheetFooter":
			return (
				<SheetFooter {...a2uiAttrs} className={className}>
					{children}
				</SheetFooter>
			);
		case "SheetClose": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<SheetClose
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</SheetClose>
			);
		}

		case "Popover":
			return (
				<A2UIPopover
					key={id}
					node={node}
					props={props}
					a2uiAttrs={a2uiAttrs}
					ctx={ctx}
					scopePrefix={scopePrefix}
					renderedChildren={children}
				/>
			);
		case "PopoverTrigger": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<PopoverTrigger
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</PopoverTrigger>
			);
		}
		case "PopoverContent":
			return (
				<PopoverContent
					{...a2uiAttrs}
					side={asString(props.side) as React.ComponentProps<typeof PopoverContent>["side"]}
					align={asString(props.align) as React.ComponentProps<typeof PopoverContent>["align"]}
					className={className}
				>
					{textContent}
					{children}
				</PopoverContent>
			);
		case "PopoverHeader":
			return (
				<PopoverHeader {...a2uiAttrs} className={className}>
					{children}
				</PopoverHeader>
			);
		case "PopoverTitle":
			return (
				<PopoverTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</PopoverTitle>
			);
		case "PopoverDescription":
			return (
				<PopoverDescription {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</PopoverDescription>
			);

		case "Tooltip": {
			const content = asString(props.content);
			const hasTrigger = getChildIds(node).some((cid) => ctx.components[cid]?.component === "TooltipTrigger");
			return (
				<div {...a2uiAttrs} className={cn("inline-flex", className)}>
					<Tooltip open={asBoolean(props.open)} defaultOpen={asBoolean(props.defaultOpen)}>
						{hasTrigger ? (
							children
						) : (
							<>
								<TooltipTrigger nativeButton={false} render={<span className="inline-flex" />}>
									{children}
								</TooltipTrigger>
								{content ? <TooltipContent>{content}</TooltipContent> : null}
							</>
						)}
					</Tooltip>
				</div>
			);
		}
		case "TooltipTrigger": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<TooltipTrigger
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</TooltipTrigger>
			);
		}
		case "TooltipContent":
			return (
				<TooltipContent
					{...a2uiAttrs}
					side={asString(props.side) as React.ComponentProps<typeof TooltipContent>["side"]}
					align={asString(props.align) as React.ComponentProps<typeof TooltipContent>["align"]}
					className={className}
				>
					{textContent}
					{children}
				</TooltipContent>
			);

		case "HoverCard":
			return (
				<div {...a2uiAttrs} className={cn("inline-flex", className)}>
					<HoverCard open={asBoolean(props.open)} defaultOpen={asBoolean(props.defaultOpen)}>
						{children}
					</HoverCard>
				</div>
			);
		case "HoverCardTrigger":
			return (
				<HoverCardTrigger {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</HoverCardTrigger>
			);
		case "HoverCardContent":
			return (
				<HoverCardContent
					{...a2uiAttrs}
					side={asString(props.side) as React.ComponentProps<typeof HoverCardContent>["side"]}
					align={asString(props.align) as React.ComponentProps<typeof HoverCardContent>["align"]}
					className={className}
				>
					{textContent}
					{children}
				</HoverCardContent>
			);

		case "DropdownMenu":
			return (
				<div {...a2uiAttrs} className={cn("inline-flex", className)}>
					<DropdownMenu open={asBoolean(props.open)} defaultOpen={asBoolean(props.defaultOpen)}>
						{children}
					</DropdownMenu>
				</div>
			);
		case "DropdownMenuTrigger": {
			const hasBtn = hasButtonLikeChild(node, ctx);
			return (
				<DropdownMenuTrigger
					{...a2uiAttrs}
					className={className}
					{...(hasBtn ? { nativeButton: false, render: <span className="inline-flex" /> } : {})}
				>
					{textContent}
					{children}
				</DropdownMenuTrigger>
			);
		}
		case "DropdownMenuContent":
			return (
				<DropdownMenuContent
					{...a2uiAttrs}
					side={asString(props.side) as React.ComponentProps<typeof DropdownMenuContent>["side"]}
					align={asString(props.align) as React.ComponentProps<typeof DropdownMenuContent>["align"]}
					className={className}
				>
					{children}
				</DropdownMenuContent>
			);
		case "DropdownMenuGroup":
			return <DropdownMenuGroup {...a2uiAttrs}>{children}</DropdownMenuGroup>;
		case "DropdownMenuLabel":
			return (
				<DropdownMenuLabel {...a2uiAttrs} inset={asBoolean(props.inset)} className={className}>
					{textContent}
					{children}
				</DropdownMenuLabel>
			);
		case "DropdownMenuItem": {
			const dispatch = buildActionDispatcher(ctx, node, "select", scopePrefix);
			return (
				<DropdownMenuItem
					{...a2uiAttrs}
					inset={asBoolean(props.inset)}
					variant={props.variant === "destructive" ? "destructive" : "default"}
					disabled={asBoolean(props.disabled)}
					className={className}
					onClick={() => dispatch({ label: textContent })}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</DropdownMenuItem>
			);
		}
		case "DropdownMenuCheckboxItem": {
			const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
			return (
				<DropdownMenuCheckboxItem
					{...a2uiAttrs}
					checked={asBoolean(props.checked)}
					inset={asBoolean(props.inset)}
					disabled={asBoolean(props.disabled)}
					className={className}
					onCheckedChange={(next) => dispatch({ checked: next, label: textContent })}
				>
					{textContent}
					{children}
				</DropdownMenuCheckboxItem>
			);
		}
		case "DropdownMenuRadioGroup": {
			const dispatch = buildActionDispatcher(ctx, node, "change", scopePrefix);
			return (
				<DropdownMenuRadioGroup
					{...a2uiAttrs}
					value={asString(props.value)}
					onValueChange={(next) => dispatch({ value: String(next ?? "") })}
				>
					{children}
				</DropdownMenuRadioGroup>
			);
		}
		case "DropdownMenuRadioItem":
			return (
				<DropdownMenuRadioItem
					{...a2uiAttrs}
					value={asString(props.value) ?? textContent ?? id}
					inset={asBoolean(props.inset)}
					disabled={asBoolean(props.disabled)}
					className={className}
				>
					{textContent}
					{children}
				</DropdownMenuRadioItem>
			);
		case "DropdownMenuSeparator":
			return <DropdownMenuSeparator {...a2uiAttrs} className={className} />;
		case "DropdownMenuShortcut":
			return (
				<DropdownMenuShortcut {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</DropdownMenuShortcut>
			);

		case "ContextMenu":
			return (
				<div {...a2uiAttrs} className={className}>
					<ContextMenu>{children}</ContextMenu>
				</div>
			);
		case "ContextMenuTrigger":
			return (
				<ContextMenuTrigger {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</ContextMenuTrigger>
			);
		case "ContextMenuContent":
			return (
				<ContextMenuContent {...a2uiAttrs} className={className}>
					{children}
				</ContextMenuContent>
			);
		case "ContextMenuItem": {
			const dispatch = buildActionDispatcher(ctx, node, "select", scopePrefix);
			return (
				<ContextMenuItem
					{...a2uiAttrs}
					inset={asBoolean(props.inset)}
					variant={props.variant === "destructive" ? "destructive" : "default"}
					disabled={asBoolean(props.disabled)}
					className={className}
					onClick={() => dispatch({ label: textContent })}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</ContextMenuItem>
			);
		}
		case "ContextMenuLabel":
			return (
				<ContextMenuLabel {...a2uiAttrs} inset={asBoolean(props.inset)} className={className}>
					{textContent}
					{children}
				</ContextMenuLabel>
			);
		case "ContextMenuSeparator":
			return <ContextMenuSeparator {...a2uiAttrs} className={className} />;
		case "ContextMenuShortcut":
			return (
				<ContextMenuShortcut {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</ContextMenuShortcut>
			);

		case "Command":
			return (
				<Command {...a2uiAttrs} className={cn("rounded-lg border border-border", className)}>
					{children}
				</Command>
			);
		case "CommandDialog":
			return (
				<CommandDialog
					{...a2uiAttrs}
					open={asBoolean(props.open)}
					defaultOpen={asBoolean(props.defaultOpen)}
					title={asString(props.title)}
					description={asString(props.description)}
					className={className}
				>
					{children}
				</CommandDialog>
			);
		case "CommandInput":
			return <CommandInput {...a2uiAttrs} placeholder={asString(props.placeholder) ?? "Type a command or search..."} className={className} />;
		case "CommandList":
			return (
				<CommandList {...a2uiAttrs} className={className}>
					{children}
				</CommandList>
			);
		case "CommandEmpty":
			return (
				<CommandEmpty {...a2uiAttrs} className={className}>
					{textContent ?? "No results found."}
					{children}
				</CommandEmpty>
			);
		case "CommandGroup":
			return (
				<CommandGroup {...a2uiAttrs} heading={asString(props.heading)} className={className}>
					{children}
				</CommandGroup>
			);
		case "CommandItem": {
			const dispatch = buildActionDispatcher(ctx, node, "select", scopePrefix);
			return (
				<CommandItem
					{...a2uiAttrs}
					value={asString(props.value)}
					disabled={asBoolean(props.disabled)}
					className={className}
					onSelect={(v) => dispatch({ value: v, label: textContent })}
				>
					{renderInlineIcon(props.icon)}
					{textContent}
					{children}
				</CommandItem>
			);
		}
		case "CommandSeparator":
			return <CommandSeparator {...a2uiAttrs} className={className} />;
		case "CommandShortcut":
			return (
				<CommandShortcut {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</CommandShortcut>
			);

		case "ResizablePanelGroup": {
			const orientation =
				props.orientation === "vertical" || props.direction === "vertical" ? "vertical" : "horizontal";
			return (
				<ResizablePanelGroup {...a2uiAttrs} orientation={orientation} className={className}>
					{children}
				</ResizablePanelGroup>
			);
		}
		case "ResizablePanel":
			return (
				<ResizablePanel
					{...a2uiAttrs}
					defaultSize={asNumber(props.defaultSize) ?? asString(props.defaultSize)}
					minSize={asNumber(props.minSize) ?? asString(props.minSize)}
					maxSize={asNumber(props.maxSize) ?? asString(props.maxSize)}
					className={className}
				>
					{children}
				</ResizablePanel>
			);
		case "ResizableHandle":
			return (
				<ResizableHandle {...a2uiAttrs} withHandle={asBoolean(props.withHandle)} className={className} />
			);

		case "CodeBlock": {
			const code = asString(props.code);
			const title = asString(props.title);
			const showCopy = asBoolean(props.showCopy) ?? Boolean(code);
			const lineNumbers = asBoolean(props.lineNumbers);
			return (
				<CodeBlock
					{...a2uiAttrs}
					variant={props.variant === "flat" ? "flat" : "default"}
					size={props.size === "sm" ? "sm" : "default"}
					className={className}
				>
					{hasChildren ? (
						children
					) : (
						<>
							{title || showCopy ? (
								<CodeBlockHeader>
									<CodeBlockTitle>{title ?? asString(props.language) ?? "Code"}</CodeBlockTitle>
									{showCopy && code ? (
										<CodeBlockActions>
											<CodeBlockCopyButton value={code} />
										</CodeBlockActions>
									) : null}
								</CodeBlockHeader>
							) : null}
							<CodeBlockContent lineNumbers={lineNumbers}>
								{(code ?? "").split("\n").map((line, idx) => (
									<CodeBlockLine key={idx}>{line}</CodeBlockLine>
								))}
							</CodeBlockContent>
						</>
					)}
				</CodeBlock>
			);
		}
		case "CodeBlockHeader":
			return (
				<CodeBlockHeader {...a2uiAttrs} className={className}>
					{children}
				</CodeBlockHeader>
			);
		case "CodeBlockTitle":
			return (
				<CodeBlockTitle {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</CodeBlockTitle>
			);
		case "CodeBlockActions":
			return (
				<CodeBlockActions {...a2uiAttrs} className={className}>
					{children}
				</CodeBlockActions>
			);
		case "CodeBlockCopyButton":
			return (
				<CodeBlockCopyButton
					{...a2uiAttrs}
					value={asString(props.value ?? props.code) ?? ""}
					className={className}
				/>
			);
		case "CodeBlockContent":
			return (
				<CodeBlockContent
					{...a2uiAttrs}
					wrap={asBoolean(props.wrap)}
					lineNumbers={asBoolean(props.lineNumbers)}
					startLine={asNumber(props.startLine)}
					className={className}
				>
					{textContent}
					{children}
				</CodeBlockContent>
			);
		case "CodeBlockLine":
			return (
				<CodeBlockLine
					{...a2uiAttrs}
					variant={asString(props.variant) as React.ComponentProps<typeof CodeBlockLine>["variant"]}
					className={className}
				>
					{textContent}
					{children}
				</CodeBlockLine>
			);
		case "CodeBlockFooter":
			return (
				<CodeBlockFooter {...a2uiAttrs} className={className}>
					{textContent}
					{children}
				</CodeBlockFooter>
			);

		// ---- Catch-all: every other official exported component from all 64 `base-nova` modules ----
		default: {
			const OfficialComp = OFFICIAL_COMPONENTS[node.component];
			if (OfficialComp) {
				const passProps: Record<string, unknown> = {};
				for (const [k, v] of Object.entries(props)) {
					if (INTERNAL_NODE_KEYS.has(k) || UNSAFE_KEYS.has(k)) continue;
					passProps[k] = v;
				}
				const dispatch = node.action ? buildActionDispatcher(ctx, node, "click", scopePrefix) : undefined;
				if (dispatch) passProps.onClick = () => dispatch();
				const content =
					textContent !== undefined && children
						? [textContent, children]
						: textContent !== undefined
							? textContent
							: children;
				return (
					<OfficialComp {...a2uiAttrs} {...passProps} className={className}>
						{content}
					</OfficialComp>
				);
			}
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
}

// ---- Surface root & adapter registration -----------------------------------------------------------

function SurfaceRoot({ state }: { state: SurfaceRenderContext & { rootId: string } }) {
	return (
		<TooltipProvider>
			{renderNode(state.rootId, state, new Set())}
		</TooltipProvider>
	);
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
