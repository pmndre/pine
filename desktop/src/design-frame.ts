// The sandboxed artboard frame (design.html). Loaded inside `<iframe sandbox="allow-scripts">`
// with an opaque origin and strict DESIGN_CSP (`script-src 'self' blob: 'unsafe-eval'`,
// `connect-src 'none'`). All communication with Design.tsx flows over a private MessageChannel
// port transferred on boot before any design script runs, so design JavaScript can never spoof
// host messages or trigger file writes.
import { type DesignTokenMode, rewriteCssUrls } from "../../src/design.ts";
import type {
	A2UIActionEvent,
	A2UIMessage,
	A2UISurfaceState,
	PineA2UICatalogAdapter,
	PineA2UIRenderExternalArgs,
	PineA2UIRenderExternalHandle,
	PineA2UIUpdatePayload,
} from "../../src/design-a2ui.ts";

type ToolMode = "select" | "annotate" | "preview";

type PatchDomMsg =
	| { type: "patch-dom"; op: "setStyle"; nodeId: string; styles: Record<string, string | null> }
	| { type: "patch-dom"; op: "setText"; nodeId: string; text: string }
	| { type: "patch-dom"; op: "setAttr"; nodeId: string; name: string; value: string | null }
	| { type: "patch-dom"; op: "setToken"; name: string; value: string; mode?: string }
	| { type: "patch-dom"; op: "setTokens"; tokens: Array<{ name: string; value: string }>; mode?: string };

interface A2UICatalogPayload {
	catalogId: string;
	slug: string;
	js: string;
	css?: string;
}

type InMsg =
	| {
			type: "render";
			file: string;
			html: string;
			/** Omit when assets are unchanged from the previous render to reuse existing blob URLs with zero transfer. */
			assets?: Record<string, { mime: string; data: string }>;
			selectedId?: string;
			mode: ToolMode;
			pinNodeIds?: string[];
	  }
	| {
			type: "render-a2ui";
			file: string;
			state?: A2UISurfaceState;
			catalogs: A2UICatalogPayload[];
			themeCss?: string;
			selectedId?: string;
			mode: ToolMode;
			pinNodeIds?: string[];
			missingCatalogs?: string[];
	  }
	| {
			type: "a2ui-delta";
			file: string;
			state: A2UISurfaceState;
			messages?: A2UIMessage[];
	  }
	| {
			type: "snapshot-html";
			file: string;
			reqId: string;
	  }
	| PatchDomMsg
	| {
			type: "set-mode";
			mode?: DesignTokenMode;
			allModes?: DesignTokenMode[];
			overrides?: Array<{ name: string; value: string }>;
	  }
	| { type: "select"; nodeId?: string; scroll?: boolean }
	| { type: "select-selector"; selector: string; scroll?: boolean }
	| { type: "mode"; mode: ToolMode }
	| { type: "hover"; x: number; y: number }
	| { type: "hover-clear" }
	| { type: "pick"; x: number; y: number; annotate?: boolean }
	| { type: "dblclick"; x: number; y: number }
	| { type: "live-text"; nodeId: string; text: string }
	| { type: "live-style"; nodeId: string; styles: Record<string, string | null> }
	| { type: "resize-preview"; nodeId: string; width?: string; height?: string; left?: string; top?: string }
	| { type: "resize-commit"; nodeId: string; width?: string; height?: string; left?: string; top?: string }
	| { type: "measure"; selectedId?: string; pinNodeIds?: string[] };

interface BoxRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface ElementInfo {
	nodeId: string;
	dynamic?: boolean;
	componentId?: string;
	componentType?: string;
	tag: string;
	id?: string;
	classes: string[];
	selector: string;
	label: string;
	text?: string;
	html?: string;
	attrs: Record<string, string>;
	styles: Record<string, string>;
	rect: BoxRect;
}

// Private MessageChannel port transferred from Design.tsx before any design script executes.
// Capture MessagePort.prototype.postMessage before any artboard script can override it.
const nativePortPostMessage = MessagePort.prototype.postMessage;
let sendToHost: ((msg: Record<string, unknown>) => void) | null = null;
const tell = (msg: Record<string, unknown>) => {
	if (sendToHost) sendToHost(msg);
};

let currentFile = "";
let mode: ToolMode = "select";
let selectedId: string | undefined;
let lastHoverId: string | undefined;
let editingEl: HTMLElement | undefined;
let editingOrigText = "";
let pinNodeIds: string[] = [];
let renderSeq = 0;
let hasRenderedOnce = false;
let lastHadScripts = false;

// ---- A2UI runtime state (catalog scripts live once per iframe lifetime) ------------------------

interface A2UIMountHandle {
	update(next: PineA2UIUpdatePayload): void;
	unmount(): void;
}

let a2uiActive = false;
let a2uiFile = "";
let a2uiCatalogId = "";
let a2uiSurfaceId = "";
let a2uiState: A2UISurfaceState | undefined;
let a2uiMounted: A2UIMountHandle | undefined;
let a2uiMountRoot: HTMLElement | undefined;
let a2uiThemeCss: string | undefined;
let a2uiMissingCatalogs: string[] = [];

const loadedCatalogKeys = new Set<string>();
const pendingCatalogLoads = new Map<string, Promise<boolean>>();

function catalogRegistry(): Record<string, PineA2UICatalogAdapter> {
	const g = globalThis as unknown as { __PINE_A2UI_CATALOGS__?: Record<string, PineA2UICatalogAdapter> };
	if (!g.__PINE_A2UI_CATALOGS__) g.__PINE_A2UI_CATALOGS__ = {};
	return g.__PINE_A2UI_CATALOGS__;
}

function simpleHash(input: string): string {
	let h1 = 0x811c9dc5;
	let h2 = 0x01000193;
	for (let i = 0; i < input.length; i++) {
		const c = input.charCodeAt(i);
		h1 = Math.imul(h1 ^ c, 0x01000193);
		h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
	}
	return `${input.length.toString(36)}-${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

function nearestA2UIElement(el: Element | null): HTMLElement | SVGElement | undefined {
	let cur: Element | null = el;
	while (cur) {
		if ((cur instanceof HTMLElement || cur instanceof SVGElement) && nativeHasAttribute.call(cur, "data-a2ui-id")) {
			return cur;
		}
		cur = cur.parentElement;
	}
	return undefined;
}

function a2uiInfoOf(el: Element): { componentId?: string; componentType?: string; el?: HTMLElement | SVGElement } {
	const match = nearestA2UIElement(el);
	if (!match) return {};
	const componentId = nativeGetAttribute.call(match, "data-a2ui-id")?.trim() || undefined;
	const componentType = nativeGetAttribute.call(match, "data-a2ui-type")?.trim() || undefined;
	return {
		...(componentId ? { componentId } : {}),
		...(componentType ? { componentType } : {}),
		el: match,
	};
}

const THEME_ATTRS = ["data-theme", "data-mode", "data-color-scheme"] as const;
let baseHtmlClass = "";
const baseThemeAttrs = new Map<string, string>();
let currentMode: DesignTokenMode | undefined;
let knownModes: DesignTokenMode[] = [];
let currentOverrides: Array<{ name: string; value: string }> = [];
const modeAppliedVarNames = new Set<string>();

// Capture native DOM getters before any artboard script can tamper with prototypes.
const nativeGetAttribute = Element.prototype.getAttribute;
const nativeHasAttribute = Element.prototype.hasAttribute;
const nativeInnerTextGet = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "innerText")?.get;
const nativeTextContentGet = Object.getOwnPropertyDescriptor(Node.prototype, "textContent")?.get;
const nativeElementFromPoint = Document.prototype.elementFromPoint;

// Hover needs an id, not a reference back to every element a script has ever drawn.
let dynSeq = 0;
const dynByEl = new WeakMap<Element, string>();
const inspected = new Map<string, WeakRef<HTMLElement | SVGElement>>();

function idOf(el: Element): { id: string; dynamic: boolean } {
	const staticId = el.getAttribute("data-pine-id");
	if (staticId) return { id: staticId, dynamic: false };
	if (a2uiActive) {
		const a2ui = a2uiInfoOf(el);
		if (a2ui.componentId) return { id: a2ui.componentId, dynamic: true };
	}
	let dyn = dynByEl.get(el);
	if (!dyn) {
		dyn = `dyn${++dynSeq}`;
		dynByEl.set(el, dyn);
	}
	return { id: dyn, dynamic: true };
}

// Persistent asset blob cache keyed by relative path so edits that don't touch images/fonts/CSS
// keep the exact same blob URLs (zero image flicker, zero redundant base64 decoding).
const blobCache = new Map<string, { mime: string; data: string; url: string; rawData?: string; depsSig?: string }>();
let currentAssetMap: Record<string, string> = {};
const INLINE_HANDLER_RE = /\bon[a-z]+\s*=/i;

// ---- Element inspection helpers ----------------------------------------------------------------

function findEl(nodeId: string | undefined): HTMLElement | SVGElement | undefined {
	if (!nodeId) return undefined;
	const cached = inspected.get(nodeId)?.deref();
	const dynamic = nodeId.startsWith("dyn");
	if (a2uiActive) {
		const stripped = nodeId.startsWith("a2ui:") ? nodeId.slice(5) : nodeId;
		if (cached?.isConnected && (dynamic || cached.getAttribute("data-a2ui-id") === stripped)) return cached;
		inspected.delete(nodeId);
		if (dynamic) return undefined;
		const found =
			document.querySelector(`[data-a2ui-id="${CSS.escape(nodeId)}"]`) ??
			(stripped !== nodeId ? document.querySelector(`[data-a2ui-id="${CSS.escape(stripped)}"]`) : null);
		if (!(found instanceof HTMLElement || found instanceof SVGElement)) return undefined;
		inspected.set(nodeId, new WeakRef(found));
		return found;
	}
	if (cached?.isConnected && (dynamic || cached.getAttribute("data-pine-id") === nodeId)) return cached;
	inspected.delete(nodeId);
	if (dynamic) return undefined;
	const found = document.querySelector(`[data-pine-id="${CSS.escape(nodeId)}"]`);
	if (!(found instanceof HTMLElement || found instanceof SVGElement)) return undefined;
	inspected.set(nodeId, new WeakRef(found));
	return found;
}

function designTarget(raw: EventTarget | null): HTMLElement | SVGElement | undefined {
	if (a2uiActive) {
		let cur = raw instanceof Node ? raw : null;
		let fallback: HTMLElement | SVGElement | undefined;
		while (cur) {
			if (cur instanceof HTMLElement || cur instanceof SVGElement) {
				const tag = cur.tagName.toLowerCase();
				if (tag === "html" || tag === "body" || cur.id === "pine-a2ui-root") break;
				if (!fallback) fallback = cur;
				if (nativeHasAttribute.call(cur, "data-a2ui-id")) return cur;
			}
			cur = cur.parentNode;
		}
		return fallback;
	}
	let cur = raw instanceof Node ? raw : null;
	let fallback: HTMLElement | SVGElement | undefined;
	while (cur) {
		if (cur instanceof HTMLElement || cur instanceof SVGElement) {
			const tag = cur.tagName.toLowerCase();
			if (tag === "html" || tag === "body") break;
			if (!fallback) fallback = cur;
			if (nativeHasAttribute.call(cur, "data-pine-id")) {
				// Prefer the actual clicked JS-rendered descendant over an opaque `#root`/`#app` wrapper.
				if (fallback !== cur && (cur.id === "root" || cur.id === "app" || cur.children.length > 0)) {
					return fallback;
				}
				return cur;
			}
		}
		cur = cur.parentNode;
	}
	return fallback;
}

function elementAt(x: number, y: number): HTMLElement | SVGElement | undefined {
	const raw = nativeElementFromPoint.call(document, x, y);
	return designTarget(raw);
}

/** Viewport-relative rect matching the iframe's rendered box on the parent canvas. */
function rectOf(el: Element): BoxRect {
	const r = el.getBoundingClientRect();
	return { x: r.left, y: r.top, width: r.width, height: r.height };
}

function labelOf(el: Element, rect: BoxRect): string {
	if (a2uiActive) {
		const a2ui = a2uiInfoOf(el);
		if (a2ui.componentId) {
			const head = a2ui.componentType ? `${a2ui.componentType}#${a2ui.componentId}` : `#${a2ui.componentId}`;
			return `${head} · ${Math.round(rect.width)}×${Math.round(rect.height)}`;
		}
	}
	const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean)[0] : "";
	return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : cls ? `.${cls}` : ""} · ${Math.round(rect.width)}×${Math.round(rect.height)}`;
}

function selectorFor(el: Element): string {
	if (a2uiActive) {
		const cid = nativeGetAttribute.call(el, "data-a2ui-id")?.trim();
		if (cid) return `[data-a2ui-id="${cid.replace(/["\\]/g, "\\$&")}"]`;
	}
	const parts: string[] = [];
	let cur: Element | null = el;
	while (cur && parts.length < 4) {
		const tag = cur.tagName.toLowerCase();
		if (cur.id && /^[A-Za-z_][\w-]*$/.test(cur.id)) {
			parts.unshift(`#${cur.id}`);
			break;
		}
		const cls = typeof cur.className === "string"
			? cur.className.trim().split(/\s+/).filter((c) => /^[A-Za-z_][\w-]*$/.test(c)).slice(0, 2)
			: [];
		let part = cls.length ? `${tag}.${cls.join(".")}` : tag;
		if (!cls.length && cur.parentElement) {
			let sameCount = 0;
			let sameIdx = 0;
			for (const c of cur.parentElement.children) {
				if (c.tagName === cur.tagName) {
					sameCount++;
					if (c === cur) sameIdx = sameCount;
				}
			}
			if (sameCount > 1) part += `:nth-of-type(${sameIdx})`;
		}
		parts.unshift(part);
		if (tag === "body" || tag === "html") break;
		cur = cur.parentElement;
	}
	return parts.join(" > ");
}

function rgbToHex(color: string): string {
	const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(color);
	if (!m) return color;
	const hex = (n: string) => Number(n).toString(16).padStart(2, "0");
	return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`;
}

const INSPECTED_ATTRS = ["id", "class", "style", "href", "target", "src", "alt", "title", "placeholder", "type", "role"] as const;

function describeElement(el: HTMLElement | SVGElement): ElementInfo {
	const { id: nodeId, dynamic } = idOf(el);
	inspected.set(nodeId, new WeakRef(el));
	const tag = el.tagName.toLowerCase();
	const id = el.id ? el.id.slice(0, 120) : undefined;
	const classes = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 30) : [];
	const rect = rectOf(el);
	const cs = getComputedStyle(el);
	const styles: Record<string, string> = {
		color: rgbToHex(cs.color),
		fontFamily: cs.fontFamily,
		fontSize: cs.fontSize,
		fontWeight: cs.fontWeight,
		fontStyle: cs.fontStyle,
		lineHeight: cs.lineHeight,
		letterSpacing: cs.letterSpacing,
		textAlign: cs.textAlign,
		textTransform: cs.textTransform,
		textDecoration: cs.textDecorationLine || "none",
		whiteSpace: cs.whiteSpace,
		backgroundColor: cs.backgroundColor === "rgba(0, 0, 0, 0)" ? "transparent" : rgbToHex(cs.backgroundColor),
		...(cs.backgroundImage && cs.backgroundImage !== "none" ? { backgroundImage: cs.backgroundImage } : {}),
		opacity: cs.opacity,
		mixBlendMode: cs.mixBlendMode,
		border: cs.borderWidth !== "0px" ? `${cs.borderWidth} ${cs.borderStyle} ${rgbToHex(cs.borderColor)}` : "none",
		borderWidth: cs.borderTopWidth,
		borderStyle: cs.borderTopStyle,
		borderColor: rgbToHex(cs.borderTopColor),
		borderRadius: cs.borderRadius,
		borderTopLeftRadius: cs.borderTopLeftRadius,
		borderTopRightRadius: cs.borderTopRightRadius,
		borderBottomRightRadius: cs.borderBottomRightRadius,
		borderBottomLeftRadius: cs.borderBottomLeftRadius,
		display: cs.display,
		flexDirection: cs.flexDirection,
		flexWrap: cs.flexWrap,
		justifyContent: cs.justifyContent,
		alignItems: cs.alignItems,
		...(cs.gridTemplateColumns && cs.gridTemplateColumns !== "none" ? { gridTemplateColumns: cs.gridTemplateColumns } : {}),
		...(cs.gridTemplateRows && cs.gridTemplateRows !== "none" ? { gridTemplateRows: cs.gridTemplateRows } : {}),
		gap: cs.gap,
		width: `${Math.round(rect.width)}px`,
		height: `${Math.round(rect.height)}px`,
		minWidth: cs.minWidth,
		maxWidth: cs.maxWidth,
		minHeight: cs.minHeight,
		maxHeight: cs.maxHeight,
		overflow: cs.overflow,
		aspectRatio: cs.aspectRatio,
		objectFit: cs.objectFit,
		padding: cs.padding,
		paddingTop: cs.paddingTop,
		paddingRight: cs.paddingRight,
		paddingBottom: cs.paddingBottom,
		paddingLeft: cs.paddingLeft,
		margin: cs.margin,
		marginTop: cs.marginTop,
		marginRight: cs.marginRight,
		marginBottom: cs.marginBottom,
		marginLeft: cs.marginLeft,
		...(cs.boxShadow && cs.boxShadow !== "none" ? { boxShadow: cs.boxShadow } : {}),
		...(cs.textShadow && cs.textShadow !== "none" ? { textShadow: cs.textShadow } : {}),
		...(cs.filter && cs.filter !== "none" ? { filter: cs.filter } : {}),
		...(cs.backdropFilter && cs.backdropFilter !== "none" ? { backdropFilter: cs.backdropFilter } : {}),
		...(cs.transform && cs.transform !== "none" ? { transform: cs.transform } : {}),
		position: cs.position,
		top: cs.top,
		right: cs.right,
		bottom: cs.bottom,
		left: cs.left,
		zIndex: cs.zIndex,
	};
	const attrs: Record<string, string> = {};
	for (const k of INSPECTED_ATTRS) {
		const v = el.getAttribute(k);
		if (v !== null) attrs[k] = v.slice(0, 300);
	}
	// Strip ephemeral data-pine-id attributes without deep-cloning large DOM subtrees.
	const html = el.outerHTML.slice(0, 4000).replace(/\sdata-pine-id="[^"]*"/g, "").slice(0, 1400);
	const text = (el instanceof HTMLElement ? el.innerText : el.textContent ?? "").trim().slice(0, 500);
	const a2ui = a2uiActive ? a2uiInfoOf(el) : {};
	return {
		nodeId,
		...(dynamic ? { dynamic: true } : {}),
		...(a2ui.componentId ? { componentId: a2ui.componentId } : {}),
		...(a2ui.componentType ? { componentType: a2ui.componentType } : {}),
		tag,
		...(id ? { id } : {}),
		classes,
		selector: selectorFor(el),
		label: labelOf(el, rect),
		...(text ? { text } : {}),
		...(html ? { html } : {}),
		attrs,
		styles,
		rect: {
			x: Math.round(rect.x),
			y: Math.round(rect.y),
			width: Math.round(rect.width),
			height: Math.round(rect.height),
		},
	};
}

function measurePinRects(ids: string[]): Record<string, BoxRect> {
	const out: Record<string, BoxRect> = {};
	for (const id of ids) {
		const el = findEl(id);
		if (el) out[id] = rectOf(el);
	}
	return out;
}

function selectedBoxPayload(selEl: HTMLElement | SVGElement | undefined): Record<string, unknown> | null {
	if (!selEl || !selectedId) return null;
	const selRect = rectOf(selEl);
	const a2ui = a2uiActive ? a2uiInfoOf(selEl) : {};
	return {
		nodeId: selectedId,
		rect: selRect,
		label: labelOf(selEl, selRect),
		dynamic: a2uiActive || selectedId.startsWith("dyn"),
		...(a2ui.componentId ? { componentId: a2ui.componentId } : {}),
		...(a2ui.componentType ? { componentType: a2ui.componentType } : {}),
	};
}

function emitRects() {
	const selEl = findEl(selectedId);
	tell({
		type: "rects",
		selected: selectedBoxPayload(selEl),
		pinRects: measurePinRects(pinNodeIds),
	});
}

// ---- Inline text editing -----------------------------------------------------------------------

let editingNodeId = "";

function readInlineText(el: HTMLElement): string {
	const raw = nativeInnerTextGet ? nativeInnerTextGet.call(el) : nativeTextContentGet ? nativeTextContentGet.call(el) : el.innerText;
	return String(raw ?? "").replace(/\r/g, "");
}

function finishInlineEdit(commit: boolean) {
	if (!editingEl) return;
	const el = editingEl;
	const nodeId = editingNodeId;
	const nextText = readInlineText(el);
	el.contentEditable = "false";
	editingEl = undefined;
	editingNodeId = "";
	if (commit && nodeId && nextText !== editingOrigText) {
		tell({ type: "text-edit", nodeId, text: nextText });
	} else if (!commit) {
		el.textContent = editingOrigText;
	}
	tell({ type: "editing", active: false });
	emitRects();
}

function startInlineEdit(el: HTMLElement) {
	const nodeId = nativeGetAttribute.call(el, "data-pine-id") ?? "";
	if (!nodeId || el.children.length > 0) return;
	finishInlineEdit(true);
	editingEl = el;
	editingNodeId = nodeId;
	editingOrigText = readInlineText(el);
	el.contentEditable = "true";
	tell({ type: "editing", active: true, nodeId });
	el.focus();
	const sel = window.getSelection();
	if (sel) {
		const range = document.createRange();
		range.selectNodeContents(el);
		sel.removeAllRanges();
		sel.addRange(range);
	}
}

// ---- Document event listeners (active during inline text edit or preview mode) -----------------

document.addEventListener(
	"keydown",
	(e) => {
		if (editingEl) {
			if (!e.isTrusted) return;
			if (e.key === "Escape") {
				e.preventDefault();
				finishInlineEdit(false);
			} else if (e.key === "Enter" && !e.shiftKey) {
				e.preventDefault();
				finishInlineEdit(true);
			}
			return;
		}
		if (e.code === "Space" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
			const tag = (e.target instanceof Element ? e.target.tagName : "").toLowerCase();
			if (tag !== "input" && tag !== "textarea" && !(e.target instanceof HTMLElement && e.target.isContentEditable)) {
				e.preventDefault();
				tell({ type: "space", held: true });
			}
		}
	},
	true,
);

document.addEventListener(
	"keyup",
	(e) => {
		if (e.code === "Space") tell({ type: "space", held: false });
	},
	true,
);

window.addEventListener("blur", (e) => {
	tell({ type: "space", held: false });
	if (editingEl && e.isTrusted) finishInlineEdit(true);
});

document.addEventListener(
	"focusout",
	(e) => {
		if (editingEl && e.isTrusted && e.target === editingEl) finishInlineEdit(true);
	},
	true,
);

let scrollRaf = 0;
window.addEventListener(
	"scroll",
	() => {
		if (scrollRaf || (!selectedId && !pinNodeIds.length)) return;
		scrollRaf = requestAnimationFrame(() => {
			scrollRaf = 0;
			emitRects();
		});
	},
	{ passive: true },
);

function canScrollInner(dx: number, dy: number): boolean {
	const root = document.scrollingElement ?? document.documentElement;
	if (!root) return false;
	const canY =
		(dy > 0 && root.scrollTop + root.clientHeight < root.scrollHeight - 1) ||
		(dy < 0 && root.scrollTop > 1);
	const canX =
		(dx > 0 && root.scrollLeft + root.clientWidth < root.scrollWidth - 1) ||
		(dx < 0 && root.scrollLeft > 1);
	return canY || canX;
}

window.addEventListener(
	"wheel",
	(e) => {
		const zoomGesture = e.ctrlKey || e.metaKey;
		if (!zoomGesture && mode === "preview" && canScrollInner(e.deltaX, e.deltaY)) return;
		e.preventDefault();
		tell({
			type: "wheel",
			deltaX: e.deltaX,
			deltaY: e.deltaY,
			deltaMode: e.deltaMode,
			ctrlKey: e.ctrlKey,
			metaKey: e.metaKey,
			shiftKey: e.shiftKey,
			clientX: e.clientX,
			clientY: e.clientY,
		});
	},
	{ passive: false, capture: true },
);

let lastGestureScale = 1;
window.addEventListener(
	"gesturestart",
	(e) => {
		e.preventDefault();
		const ge = e as Event & { scale?: number };
		lastGestureScale = typeof ge.scale === "number" && ge.scale > 0 ? ge.scale : 1;
	},
	{ passive: false, capture: true } as AddEventListenerOptions,
);
window.addEventListener(
	"gesturechange",
	(e) => {
		e.preventDefault();
		const ge = e as Event & { scale?: number; clientX?: number; clientY?: number };
		const scale = typeof ge.scale === "number" && ge.scale > 0 ? ge.scale : 1;
		const factor = scale / (lastGestureScale || 1);
		lastGestureScale = scale;
		if (Number.isFinite(factor) && factor > 0 && Math.abs(factor - 1) > 1e-4) {
			tell({
				type: "pinch",
				factor,
				clientX: typeof ge.clientX === "number" ? ge.clientX : window.innerWidth / 2,
				clientY: typeof ge.clientY === "number" ? ge.clientY : window.innerHeight / 2,
			});
		}
	},
	{ passive: false, capture: true } as AddEventListenerOptions,
);
window.addEventListener(
	"gestureend",
	(e) => {
		e.preventDefault();
		lastGestureScale = 1;
	},
	{ passive: false, capture: true } as AddEventListenerOptions,
);

// ---- Asset blob caching & in-place DOM reconciliation ------------------------------------------

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
	const bin = atob(b64);
	const out = new Uint8Array(new ArrayBuffer(bin.length));
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

function buildAssetUrls(assets: Record<string, { mime: string; data: string }>): Record<string, string> {
	for (const [rel, cached] of blobCache) {
		if (!(rel in assets)) {
			URL.revokeObjectURL(cached.url);
			blobCache.delete(rel);
		}
	}
	const map: Record<string, string> = {};
	const nonCssParts: string[] = [];
	for (const [rel, info] of Object.entries(assets)) {
		if (rel.toLowerCase().endsWith(".css")) continue;
		const prev = blobCache.get(rel);
		if (prev && prev.data === info.data && prev.mime === info.mime) {
			map[rel] = prev.url;
			nonCssParts.push(`${rel}=${prev.url}`);
			continue;
		}
		if (prev) URL.revokeObjectURL(prev.url);
		const url = URL.createObjectURL(new Blob([base64ToBytes(info.data)], { type: info.mime }));
		blobCache.set(rel, { mime: info.mime, data: info.data, url });
		map[rel] = url;
		nonCssParts.push(`${rel}=${url}`);
	}
	const depsSig = nonCssParts.join("|");
	for (const [rel, info] of Object.entries(assets)) {
		if (!rel.toLowerCase().endsWith(".css")) continue;
		const prev = blobCache.get(rel);
		if (prev && prev.rawData === info.data && prev.depsSig === depsSig) {
			map[rel] = prev.url;
			continue;
		}
		const rawCss = new TextDecoder().decode(base64ToBytes(info.data));
		const rewritten = rewriteCssUrls(rawCss, rel, map);
		if (prev && prev.data === rewritten && prev.mime === "text/css; charset=utf-8") {
			prev.rawData = info.data;
			prev.depsSig = depsSig;
			map[rel] = prev.url;
			continue;
		}
		if (prev) URL.revokeObjectURL(prev.url);
		const url = URL.createObjectURL(new Blob([rewritten], { type: "text/css; charset=utf-8" }));
		blobCache.set(rel, { mime: "text/css; charset=utf-8", data: rewritten, url, rawData: info.data, depsSig });
		map[rel] = url;
	}
	return map;
}

function isExecutableScriptType(typeAttr: string | null): "classic" | "module" | "data" {
	const t = (typeAttr ?? "").trim().toLowerCase();
	if (!t || t === "text/javascript" || t === "application/javascript" || t === "application/ecmascript" || t === "text/ecmascript") {
		return "classic";
	}
	if (t === "module") return "module";
	return "data";
}

function waitForLoad(el: HTMLLinkElement | HTMLScriptElement, timeout: number): Promise<void> {
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			el.removeEventListener("load", done);
			el.removeEventListener("error", done);
			resolve();
		};
		const timer = window.setTimeout(done, timeout);
		el.addEventListener("load", done);
		el.addEventListener("error", done);
	});
}

function runBlobScript(src: string, isModule: boolean): Promise<void> {
	const el = document.createElement("script");
	el.setAttribute("data-pine-design-script", "1");
	if (isModule) el.type = "module";
	el.src = src;
	const loaded = waitForLoad(el, 4000);
	document.body.appendChild(el);
	return loaded;
}

function bindInlineEventHandlers(root: ParentNode): boolean {
	let bound = false;
	const check = (el: Element) => {
		for (const attr of [...el.attributes]) {
			const name = attr.name.toLowerCase();
			if (!name.startsWith("on") || name.length <= 2) continue;
			const code = attr.value;
			el.removeAttribute(attr.name);
			try {
				const fn = new Function("event", code) as (ev: Event) => unknown;
				bound = true;
				el.addEventListener(name.slice(2), (ev) => {
					try {
						fn.call(el, ev);
					} catch {
						// ignore design handler runtime error
					}
				});
			} catch {
				// ignore invalid handler syntax
			}
		}
	};
	if (root instanceof Element) check(root);
	for (const el of root.querySelectorAll("*")) check(el);
	return bound;
}

/** Syncs attributes from `src` onto `dst` without touching unchanged attributes (prevents <img> reload flashes). */
function syncAttrs(dst: Element, src: Element, skipPrefix?: string, skipName?: string) {
	for (let i = dst.attributes.length - 1; i >= 0; i--) {
		const name = dst.attributes[i].name;
		if (name === skipName) continue;
		if (!src.hasAttribute(name)) dst.removeAttribute(name);
	}
	for (let i = 0; i < src.attributes.length; i++) {
		const a = src.attributes[i];
		if (skipPrefix && a.name.toLowerCase().startsWith(skipPrefix)) continue;
		if (dst.getAttribute(a.name) !== a.value) dst.setAttribute(a.name, a.value);
	}
}

/** Reconciles `<head>` styles/links in place so editing a `<style>` never reloads unchanged `<link>` stylesheets. */
async function reconcileHead(nextHeadNodes: Element[], seq: number): Promise<boolean> {
	const existing = [...document.head.querySelectorAll("[data-pine-design-head]")];
	const reused = new Set<Element>();
	const linkWaits: Promise<void>[] = [];
	const desiredOrder: Element[] = [];

	for (const src of nextHeadNodes) {
		const tag = src.tagName;
		let match: Element | undefined;
		// 1. Prefer exact match (identical <link>, <style>, or data <script>) so nothing reloads.
		if (tag === "LINK") {
			const href = src.getAttribute("href");
			const rel = src.getAttribute("rel");
			match = existing.find((e) => !reused.has(e) && e.tagName === "LINK" && e.getAttribute("href") === href && e.getAttribute("rel") === rel);
		} else if (tag === "STYLE") {
			const text = src.textContent ?? "";
			match = existing.find((e) => !reused.has(e) && e.tagName === "STYLE" && (e.textContent ?? "") === text);
			if (!match) {
				// Update an unused existing <style> in place instead of tearing it down and flashing FOUC.
				match = existing.find((e) => !reused.has(e) && e.tagName === "STYLE");
				if (match) match.textContent = text;
			}
		} else {
			match = existing.find((e) => !reused.has(e) && e.tagName === tag && e.textContent === src.textContent && e.getAttribute("type") === src.getAttribute("type"));
		}

		if (match) {
			syncAttrs(match, src, undefined, "data-pine-design-head");
			reused.add(match);
			desiredOrder.push(match);
		} else {
			const adopted = document.importNode(src, true) as Element;
			adopted.setAttribute("data-pine-design-head", "1");
			if (adopted instanceof HTMLLinkElement && adopted.rel.toLowerCase().includes("stylesheet") && adopted.href.startsWith("blob:")) {
				linkWaits.push(waitForLoad(adopted, 450));
			}
			document.head.appendChild(adopted);
			desiredOrder.push(adopted);
		}
	}

	if (linkWaits.length) await Promise.all(linkWaits);
	if (seq !== renderSeq) return false;
	for (const old of existing) {
		if (!reused.has(old)) old.remove();
	}
	// Preserve cascade order only when order actually drifted.
	let prev: Element | null = null;
	for (const node of desiredOrder) {
		if (prev && prev.nextElementSibling !== node) {
			prev.after(node);
		}
		prev = node;
	}
	return true;
}

/** Morphs `dst`'s children in place against `src`'s children, preserving existing elements (`<img>`, animations, etc.). */
function morphChildren(dst: Element, src: Element) {
	const oldNodes = [...dst.childNodes];
	const oldByPineId = new Map<string, Element>();
	for (const n of oldNodes) {
		if (n instanceof Element) {
			const pid = n.getAttribute("data-pine-id");
			if (pid) oldByPineId.set(pid, n);
		}
	}
	const srcChildren = [...src.childNodes];
	let cursor: ChildNode | null = dst.firstChild;

	for (let i = 0; i < srcChildren.length; i++) {
		const s = srcChildren[i];
		if (s instanceof Element) {
			const pid = s.getAttribute("data-pine-id");
			let match: Element | undefined;
			if (pid) {
				const byId = oldByPineId.get(pid);
				if (byId && byId.tagName === s.tagName && byId.namespaceURI === s.namespaceURI) {
					match = byId;
					oldByPineId.delete(pid);
				}
			}
			if (!match && cursor instanceof Element && cursor.tagName === s.tagName && cursor.namespaceURI === s.namespaceURI && cursor.tagName !== "SCRIPT" && cursor.tagName !== "IFRAME") {
				const curPid = cursor.getAttribute("data-pine-id");
				if (!curPid || !pid || curPid === pid) match = cursor;
			}
			if (match) {
				if (match !== cursor) dst.insertBefore(match, cursor);
				else cursor = cursor.nextSibling;
				syncAttrs(match, s);
				if (match.tagName === "TEXTAREA" || match.tagName === "STYLE") {
					if (match.textContent !== s.textContent) match.textContent = s.textContent;
				} else {
					morphChildren(match, s);
				}
				continue;
			}
			const imported = document.importNode(s, true);
			dst.insertBefore(imported, cursor);
			continue;
		}
		if (cursor && cursor.nodeType === s.nodeType) {
			if (cursor.nodeValue !== s.nodeValue) cursor.nodeValue = s.nodeValue;
			cursor = cursor.nextSibling;
		} else {
			const imported = document.importNode(s, true);
			dst.insertBefore(imported, cursor);
		}
	}

	while (cursor) {
		const next = cursor.nextSibling;
		cursor.remove();
		cursor = next;
	}
}

function teardownA2UI() {
	if (a2uiMounted) {
		try {
			a2uiMounted.unmount();
		} catch {
			// ignore adapter unmount errors
		}
		a2uiMounted = undefined;
	}
	a2uiActive = false;
	a2uiFile = "";
	a2uiCatalogId = "";
	a2uiSurfaceId = "";
	a2uiState = undefined;
	a2uiMountRoot = undefined;
	a2uiThemeCss = undefined;
	a2uiMissingCatalogs = [];
	document.getElementById("pine-a2ui-base")?.remove();
	document.getElementById("pine-design-theme")?.remove();
	for (const el of document.head.querySelectorAll("style[data-pine-a2ui-catalog]")) el.remove();
}

function ensureCatalogLoaded(cat: A2UICatalogPayload): Promise<boolean> {
	const key = `${cat.catalogId}:${simpleHash(cat.js)}`;
	if (loadedCatalogKeys.has(key) && catalogRegistry()[cat.catalogId]) return Promise.resolve(false);
	const inflight = pendingCatalogLoads.get(key);
	if (inflight) return inflight;

	const task = new Promise<boolean>((resolve) => {
		const blobUrl = URL.createObjectURL(new Blob([cat.js], { type: "text/javascript; charset=utf-8" }));
		const script = document.createElement("script");
		script.setAttribute("data-pine-a2ui-catalog-script", cat.slug);
		script.src = blobUrl;

		let settled = false;
		const finish = (ok: boolean) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			script.removeEventListener("load", onLoad);
			script.removeEventListener("error", onError);
			URL.revokeObjectURL(blobUrl);
			script.remove();
			const registered = ok || Boolean(catalogRegistry()[cat.catalogId]);
			if (registered) {
				loadedCatalogKeys.add(key);
			}
			resolve(registered);
		};
		const onLoad = () => finish(true);
		const onError = () => finish(false);
		const timer = window.setTimeout(() => finish(false), 10_000);
		script.addEventListener("load", onLoad);
		script.addEventListener("error", onError);
		document.head.appendChild(script);
	}).finally(() => {
		pendingCatalogLoads.delete(key);
	});

	pendingCatalogLoads.set(key, task);
	return task;
}

function syncA2UIStyles(catalogs: A2UICatalogPayload[], themeCss?: string) {
	let baseStyle = document.getElementById("pine-a2ui-base") as HTMLStyleElement | null;
	if (!baseStyle) {
		baseStyle = document.createElement("style");
		baseStyle.id = "pine-a2ui-base";
		baseStyle.textContent = "html, body { margin: 0; padding: 0; min-height: 100%; }";
		document.head.appendChild(baseStyle);
	}

	const existing = new Map<string, HTMLStyleElement>();
	for (const el of document.head.querySelectorAll("style[data-pine-a2ui-catalog]")) {
		const slug = el.getAttribute("data-pine-a2ui-catalog");
		if (slug && el instanceof HTMLStyleElement) existing.set(slug, el);
	}

	const desiredCatalogNodes: HTMLStyleElement[] = [];
	const keepSlugs = new Set<string>();
	for (const cat of catalogs) {
		if (!cat.css) continue;
		keepSlugs.add(cat.slug);
		let styleEl = existing.get(cat.slug);
		if (!styleEl) {
			styleEl = document.createElement("style");
			styleEl.setAttribute("data-pine-a2ui-catalog", cat.slug);
			styleEl.textContent = cat.css;
			document.head.appendChild(styleEl);
		} else if (styleEl.textContent !== cat.css) {
			styleEl.textContent = cat.css;
		}
		desiredCatalogNodes.push(styleEl);
	}
	for (const [slug, el] of existing) {
		if (!keepSlugs.has(slug)) el.remove();
	}

	let themeStyle = document.getElementById("pine-design-theme") as HTMLStyleElement | null;
	if (!themeStyle) {
		themeStyle = document.createElement("style");
		themeStyle.id = "pine-design-theme";
		document.head.appendChild(themeStyle);
	}
	const nextTheme = themeCss ?? "";
	if (themeStyle.textContent !== nextTheme) themeStyle.textContent = nextTheme;
	a2uiThemeCss = themeCss;

	// Enforce exact cascade order: base reset -> catalog layers -> workspace theme.css (always wins).
	let prev: Element = baseStyle;
	for (const node of desiredCatalogNodes) {
		if (prev.nextElementSibling !== node) prev.after(node);
		prev = node;
	}
	if (prev.nextElementSibling !== themeStyle) prev.after(themeStyle);
}

function renderA2UIDiagnostic(container: HTMLElement, heading: string, detail: string, extra?: string) {
	const box = document.createElement("div");
	box.setAttribute("data-pine-a2ui-diagnostic", "1");
	box.style.cssText = [
		"margin:16px",
		"padding:14px 16px",
		"border-radius:10px",
		"border:1px dashed var(--border, #3f3f46)",
		"background:var(--card, var(--muted, #18181b))",
		"color:var(--foreground, #f4f4f5)",
		"font-family:ui-sans-serif,system-ui,-apple-system,sans-serif",
		"font-size:13px",
		"line-height:1.5",
	].join(";");

	const title = document.createElement("div");
	title.style.cssText = "font-weight:600;margin-bottom:4px;";
	title.textContent = heading;
	box.appendChild(title);

	const body = document.createElement("div");
	body.style.cssText = "color:var(--muted-foreground, #a1a1aa);";
	body.textContent = detail;
	box.appendChild(body);

	if (extra) {
		const meta = document.createElement("div");
		meta.style.cssText = "margin-top:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--muted-foreground, #a1a1aa);";
		meta.textContent = extra;
		box.appendChild(meta);
	}

	container.replaceChildren(box);
}

function createA2UIMountRoot(): HTMLElement {
	const root = document.createElement("div");
	root.id = "pine-a2ui-root";
	root.className = "min-h-full w-full bg-background text-foreground";
	document.body.replaceChildren(root);
	a2uiMountRoot = root;
	return root;
}

function makeRenderExternal(surfaceId: string, onAction: (action: A2UIActionEvent) => void) {
	const renderExternal = (
		container: HTMLElement,
		args: PineA2UIRenderExternalArgs & { surfaceId?: string; rootId?: string; onAction?: (action: A2UIActionEvent) => void },
	): PineA2UIRenderExternalHandle | void => {
		const extCatalogId = args.catalogId;
		const extRootId = args.rootId ?? args.nodeId;
		const adapter = catalogRegistry()[extCatalogId];
		if (!adapter) {
			renderA2UIDiagnostic(
				container,
				`Missing A2UI catalog: ${extCatalogId}`,
				`Component "${extRootId}" requires catalog "${extCatalogId}", which is not loaded in this workspace.`,
			);
			return undefined;
		}
		try {
			const subHandle = adapter.mount(container, {
				surfaceId: args.surfaceId ?? surfaceId,
				catalogId: extCatalogId,
				rootId: extRootId,
				components: args.components,
				dataModel: args.dataModel,
				renderExternal,
				onAction: args.onAction ?? onAction,
			});
			let curRootId = extRootId;
			return {
				update(next) {
					const nextWithRoot = next as typeof next & { rootId?: string };
					curRootId = nextWithRoot.rootId ?? next.nodeId ?? curRootId;
					subHandle.update({
						rootId: curRootId,
						components: next.components,
						dataModel: next.dataModel,
					});
				},
				unmount() {
					try {
						subHandle.unmount();
					} catch {
						// ignore external adapter unmount errors
					}
				},
			};
		} catch (err) {
			renderA2UIDiagnostic(
				container,
				`Catalog error: ${extCatalogId}`,
				err instanceof Error ? err.message : String(err),
			);
			return undefined;
		}
	};
	return renderExternal;
}

function mountOrUpdateA2UIState(state: A2UISurfaceState | undefined) {
	if (!a2uiMountRoot || !a2uiMountRoot.isConnected) {
		createA2UIMountRoot();
	}
	const root = a2uiMountRoot!;

	if (!state || state.deleted) {
		if (a2uiMounted) {
			try {
				a2uiMounted.unmount();
			} catch {
				// ignore adapter unmount errors
			}
			a2uiMounted = undefined;
		}
		a2uiCatalogId = "";
		a2uiSurfaceId = "";
		a2uiState = state;
		renderA2UIDiagnostic(
			root,
			state?.deleted ? "Surface deleted" : "Empty A2UI frame",
			state?.deleted
				? `Surface "${state.surfaceId}" was deleted.`
				: "No A2UI surface messages have been written to this frame yet.",
		);
		return;
	}

	const adapter = catalogRegistry()[state.catalogId];
	if (!adapter) {
		if (a2uiMounted) {
			try {
				a2uiMounted.unmount();
			} catch {
				// ignore adapter unmount errors
			}
			a2uiMounted = undefined;
		}
		a2uiCatalogId = "";
		a2uiSurfaceId = "";
		a2uiState = state;
		const missingList = a2uiMissingCatalogs.length ? `Missing: ${a2uiMissingCatalogs.join(", ")}` : `catalogId: ${state.catalogId}`;
		renderA2UIDiagnostic(
			root,
			`A2UI catalog not loaded: ${state.catalogId}`,
			"Import and enable this catalog in the Design Catalogs tab to render this frame.",
			missingList,
		);
		return;
	}

	if (a2uiMounted && a2uiCatalogId === state.catalogId && a2uiSurfaceId === state.surfaceId) {
		a2uiState = state;
		try {
			a2uiMounted.update({
				rootId: state.rootId,
				components: state.components,
				dataModel: state.dataModel,
			});
		} catch (err) {
			renderA2UIDiagnostic(
				root,
				`Catalog update failed: ${state.catalogId}`,
				err instanceof Error ? err.message : String(err),
			);
		}
		return;
	}

	if (a2uiMounted) {
		try {
			a2uiMounted.unmount();
		} catch {
			// ignore adapter unmount errors
		}
		a2uiMounted = undefined;
	}

	// Fresh mount container prevents React createRoot reuse warnings when switching surfaces/catalogs.
	const freshRoot = createA2UIMountRoot();
	const onAction = (action: A2UIActionEvent) => {
		tell({ type: "a2ui-action", file: currentFile, action });
	};
	const renderExternal = makeRenderExternal(state.surfaceId, onAction);

	try {
		a2uiMounted = adapter.mount(freshRoot, {
			surfaceId: state.surfaceId,
			catalogId: state.catalogId,
			rootId: state.rootId,
			components: state.components,
			dataModel: state.dataModel,
			renderExternal,
			onAction,
		});
		a2uiCatalogId = state.catalogId;
		a2uiSurfaceId = state.surfaceId;
		a2uiState = state;
	} catch (err) {
		a2uiMounted = undefined;
		a2uiCatalogId = "";
		a2uiSurfaceId = "";
		a2uiState = state;
		renderA2UIDiagnostic(
			freshRoot,
			`Catalog mount failed: ${state.catalogId}`,
			err instanceof Error ? err.message : String(err),
		);
	}
}

async function renderA2UI(msg: Extract<InMsg, { type: "render-a2ui" }>) {
	const seq = ++renderSeq;
	finishInlineEdit(false);
	const sameFile = hasRenderedOnce && a2uiActive && currentFile === msg.file;
	if (hasRenderedOnce && !sameFile) {
		currentMode = undefined;
		knownModes = [];
		currentOverrides = [];
	}
	currentFile = msg.file;
	mode = msg.mode;
	selectedId = msg.selectedId;
	pinNodeIds = msg.pinNodeIds ?? [];
	lastHoverId = undefined;
	inspected.clear();
	a2uiMissingCatalogs = msg.missingCatalogs ?? [];

	if (!a2uiActive) {
		for (const old of document.head.querySelectorAll("[data-pine-design-head]")) old.remove();
		for (const old of document.querySelectorAll("[data-pine-design-script]")) old.remove();
		document.body.removeAttribute("style");
		document.body.removeAttribute("class");
		baseHtmlClass = "";
		baseThemeAttrs.clear();
		modeAppliedVarNames.clear();
		if (currentMode) applyModeToDocument(currentMode, knownModes, currentOverrides);
	} else if (!sameFile) {
		baseHtmlClass = "";
		baseThemeAttrs.clear();
		applyModeToDocument(currentMode, knownModes, currentOverrides);
	}

	syncA2UIStyles(msg.catalogs, msg.themeCss);

	let loadedFreshCatalog = false;
	for (const cat of msg.catalogs) {
		if (seq !== renderSeq) return;
		if (await ensureCatalogLoaded(cat)) loadedFreshCatalog = true;
	}
	if (seq !== renderSeq) return;

	if ((!sameFile || loadedFreshCatalog) && a2uiMounted) {
		try {
			a2uiMounted.unmount();
		} catch {
			// ignore adapter unmount errors
		}
		a2uiMounted = undefined;
		a2uiCatalogId = "";
		a2uiSurfaceId = "";
	}

	a2uiActive = true;
	a2uiFile = msg.file;
	hasRenderedOnce = true;
	lastHadScripts = false;

	mountOrUpdateA2UIState(msg.state);

	await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
	if (seq !== renderSeq) return;

	const selEl = findEl(selectedId);
	if (selEl) tell({ type: "selected", selection: describeElement(selEl), silent: true });
	tell({
		type: "rendered",
		file: currentFile,
		hasScripts: true,
		externalScripts: [],
		scrollWidth: document.documentElement.scrollWidth,
		scrollHeight: document.documentElement.scrollHeight,
		selected: selectedBoxPayload(selEl),
		pinRects: measurePinRects(pinNodeIds),
	});
	if (document.fonts?.ready) {
		void document.fonts.ready.then(() => {
			if (seq === renderSeq && currentFile === msg.file) emitRects();
		});
	}
}

function applyA2UIDelta(msg: Extract<InMsg, { type: "a2ui-delta" }>) {
	if (!a2uiActive || msg.file !== currentFile) return;
	const seq = renderSeq;
	inspected.clear();
	mountOrUpdateA2UIState(msg.state);

	requestAnimationFrame(() => {
		requestAnimationFrame(() => {
			if (seq !== renderSeq || !a2uiActive || currentFile !== msg.file) return;
			const selEl = findEl(selectedId);
			if (selEl) {
				tell({ type: "selected", selection: describeElement(selEl), silent: true });
			}
			tell({
				type: "rendered",
				file: currentFile,
				hasScripts: true,
				externalScripts: [],
				scrollWidth: document.documentElement.scrollWidth,
				scrollHeight: document.documentElement.scrollHeight,
				selected: selectedBoxPayload(selEl),
				pinRects: measurePinRects(pinNodeIds),
			});
		});
	});
}

function escapeAttr(raw: string): string {
	return raw.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeText(raw: string): string {
	return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeStyleCss(raw: string): string {
	return raw.replace(/<\/style/gi, "<\\/style");
}

function buildSnapshotHtml(msg: Extract<InMsg, { type: "snapshot-html" }>) {
	const file = msg.file || currentFile;
	const htmlAttrs: string[] = ['lang="en"'];
	const htmlClass = document.documentElement.getAttribute("class")?.trim();
	if (htmlClass) htmlAttrs.push(`class="${escapeAttr(htmlClass)}"`);
	for (const attr of THEME_ATTRS) {
		const val = document.documentElement.getAttribute(attr);
		if (val !== null) htmlAttrs.push(`${attr}="${escapeAttr(val)}"`);
	}

	const width = a2uiState?.width ?? Math.round(window.innerWidth || 1280);
	const height = a2uiState?.height ?? Math.round(window.innerHeight || 900);
	const label =
		a2uiState?.label ||
		a2uiState?.surfaceId ||
		file.replace(/(?:\.a2ui\.jsonl|\.html?)$/i, "") ||
		"Design";

	const styleBlocks: string[] = [
		"\t<style>html, body { margin: 0; padding: 0; min-height: 100%; }</style>",
	];
	for (const el of document.head.querySelectorAll("style[data-pine-a2ui-catalog]")) {
		const slug = el.getAttribute("data-pine-a2ui-catalog") ?? "";
		const css = el.textContent ?? "";
		if (!css.trim()) continue;
		const slugAttr = slug ? ` data-pine-a2ui-catalog="${escapeAttr(slug)}"` : "";
		styleBlocks.push(`\t<style${slugAttr}>\n${escapeStyleCss(css)}\n\t</style>`);
	}

	const liveThemeEl = document.getElementById("pine-design-theme");
	const liveThemeCss = liveThemeEl ? liveThemeEl.textContent ?? undefined : a2uiThemeCss;
	if (liveThemeCss && liveThemeCss.trim()) {
		styleBlocks.push(`\t<style id="pine-design-theme">\n${escapeStyleCss(liveThemeCss)}\n\t</style>`);
	}

	const sourceRoot = a2uiMountRoot && a2uiMountRoot.isConnected ? a2uiMountRoot : document.body;
	const clone = sourceRoot.cloneNode(true) as HTMLElement;
	for (const strip of clone.querySelectorAll(
		"script, [data-pine-overlay], [data-pine-design-overlay], [data-pine-design-script], [data-pine-a2ui-diagnostic]",
	)) {
		strip.remove();
	}

	const rootClass = sourceRoot === a2uiMountRoot ? sourceRoot.className : "";
	const bodyContent =
		sourceRoot === a2uiMountRoot
			? `<div id="pine-a2ui-root"${rootClass ? ` class="${escapeAttr(rootClass)}"` : ""}>${clone.innerHTML}</div>`
			: clone.innerHTML;

	const html = [
		"<!doctype html>",
		`<html ${htmlAttrs.join(" ")}>`,
		"<head>",
		'\t<meta charset="utf-8" />',
		'\t<meta name="viewport" content="width=device-width, initial-scale=1" />',
		`\t<meta name="pine-artboard" content="${width}x${height}" data-label="${escapeAttr(label)}" />`,
		`\t<title>${escapeText(label)}</title>`,
		...styleBlocks,
		'\t<link rel="stylesheet" href="./theme.css" />',
		"</head>",
		"<body>",
		bodyContent,
		"</body>",
		"</html>",
		"",
	].join("\n");

	tell({
		type: "snapshot-html-result",
		reqId: msg.reqId,
		file,
		html,
		...(liveThemeCss !== undefined ? { themeCss: liveThemeCss } : {}),
	});
}

async function renderDocument(msg: Extract<InMsg, { type: "render" }>) {
	const seq = ++renderSeq;
	finishInlineEdit(false);
	if (a2uiActive) teardownA2UI();
	const sameFile = hasRenderedOnce && currentFile === msg.file;
	if (hasRenderedOnce && !sameFile) {
		currentMode = undefined;
		knownModes = [];
		currentOverrides = [];
	}
	currentFile = msg.file;
	mode = msg.mode;
	selectedId = msg.selectedId;
	pinNodeIds = msg.pinNodeIds ?? [];
	lastHoverId = undefined;
	inspected.clear();
	const scrollX = window.scrollX;
	const scrollY = window.scrollY;

	for (const old of document.querySelectorAll("[data-pine-design-script]")) old.remove();

	let html = msg.html;
	const map = msg.assets !== undefined ? (currentAssetMap = buildAssetUrls(msg.assets)) : currentAssetMap;
	for (const [rel, blobUrl] of Object.entries(map)) {
		if (html.includes(rel)) html = html.split(`pine-asset://${rel}`).join(blobUrl);
	}

	const parsed = new DOMParser().parseFromString(html, "text/html");
	for (const ns of parsed.querySelectorAll("noscript")) ns.remove();

	interface PendingScript {
		kind: "classic" | "module";
		src?: string;
		code?: string;
	}
	const pendingScripts: PendingScript[] = [];
	const externalScripts: string[] = [];
	for (const s of [...parsed.querySelectorAll("script")]) {
		const kind = isExecutableScriptType(s.getAttribute("type"));
		if (kind === "data") continue;
		const srcAttr = s.getAttribute("src")?.trim();
		s.remove();
		if (srcAttr) {
			if (srcAttr.startsWith("blob:")) pendingScripts.push({ kind, src: srcAttr });
			else if (/^https?:\/\//i.test(srcAttr) || srcAttr.startsWith("//")) externalScripts.push(srcAttr);
		} else {
			const code = s.textContent ?? "";
			if (code.trim()) pendingScripts.push({ kind, code });
		}
	}

	baseHtmlClass = parsed.documentElement.getAttribute("class") ?? "";
	baseThemeAttrs.clear();
	for (const attr of THEME_ATTRS) {
		const val = parsed.documentElement.getAttribute(attr);
		if (val !== null) baseThemeAttrs.set(attr, val);
	}
	syncAttrs(document.documentElement, parsed.documentElement, "on", "lang");
	modeAppliedVarNames.clear();
	if (currentMode) applyModeToDocument(currentMode, knownModes, currentOverrides);

	const headNodes = [...parsed.head.children].filter((c) => {
		const tag = c.tagName.toLowerCase();
		return tag === "style" || tag === "link" || tag === "script";
	});
	if (!(await reconcileHead(headNodes, seq))) return;

	syncAttrs(document.body, parsed.body);
	const canMorph = sameFile && !pendingScripts.length && !lastHadScripts;
	if (canMorph) {
		morphChildren(document.body, parsed.body);
	} else {
		document.body.replaceChildren(...[...parsed.body.childNodes].map((n) => document.importNode(n, true)));
	}
	let inlineHandlersBound = INLINE_HANDLER_RE.test(html) ? bindInlineEventHandlers(document.body) : false;
	if (scrollX || scrollY) window.scrollTo(scrollX, scrollY);

	hasRenderedOnce = true;
	lastHadScripts = pendingScripts.length > 0 || inlineHandlersBound;

	if (pendingScripts.length) {
		for (const ps of pendingScripts) {
			if (seq !== renderSeq) return;
			if (ps.src) {
				await runBlobScript(ps.src, ps.kind === "module");
			} else if (ps.code) {
				const url = URL.createObjectURL(new Blob([ps.code], { type: "text/javascript; charset=utf-8" }));
				try {
					await runBlobScript(url, ps.kind === "module");
				} finally {
					URL.revokeObjectURL(url);
				}
			}
		}
		if (seq !== renderSeq) return;
		try {
			document.dispatchEvent(new Event("DOMContentLoaded", { bubbles: true }));
			window.dispatchEvent(new Event("load"));
		} catch {
			// ignore design lifecycle errors
		}
		await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
		if (seq !== renderSeq) return;
		// Re-bind any `on*` inline handlers inserted dynamically via innerHTML so they work cleanly under CSP.
		inlineHandlersBound = bindInlineEventHandlers(document.body) || inlineHandlersBound;
	}

	const selEl = findEl(selectedId);
	if (selEl) tell({ type: "selected", selection: describeElement(selEl), silent: true });
	const selRect = selEl ? rectOf(selEl) : null;
	tell({
		type: "rendered",
		file: currentFile,
		hasScripts: pendingScripts.length > 0 || inlineHandlersBound,
		externalScripts,
		scrollWidth: document.documentElement.scrollWidth,
		scrollHeight: document.documentElement.scrollHeight,
		selected: selEl && selRect ? { nodeId: selectedId, rect: selRect, label: labelOf(selEl, selRect), dynamic: selectedId?.startsWith("dyn") || false } : null,
		pinRects: measurePinRects(pinNodeIds),
	});
	if (document.fonts?.ready) {
		void document.fonts.ready.then(() => {
			if (seq === renderSeq && currentFile === msg.file) emitRects();
		});
	}
	if (pendingScripts.length) {
		const initialHeight = document.documentElement.scrollHeight;
		window.setTimeout(() => {
			if (seq !== renderSeq || currentFile !== msg.file) return;
			const nextHeight = document.documentElement.scrollHeight;
			if (Math.abs(nextHeight - initialHeight) > 16) {
				const curEl = findEl(selectedId);
				const curRect = curEl ? rectOf(curEl) : null;
				tell({
					type: "rendered",
					file: currentFile,
					hasScripts: true,
					externalScripts,
					scrollWidth: document.documentElement.scrollWidth,
					scrollHeight: nextHeight,
					selected: curEl && curRect ? { nodeId: selectedId, rect: curRect, label: labelOf(curEl, curRect), dynamic: selectedId?.startsWith("dyn") || false } : null,
					pinRects: measurePinRects(pinNodeIds),
				});
			}
		}, 250);
	}
}

function applyModeToDocument(
	nextMode?: DesignTokenMode,
	allModes?: DesignTokenMode[],
	overrides?: Array<{ name: string; value: string }>,
) {
	currentMode = nextMode;
	if (allModes !== undefined) knownModes = [...allModes];
	if (overrides !== undefined) currentOverrides = overrides.map((o) => ({ name: o.name, value: o.value }));

	const htmlEl = document.documentElement;

	// Restore base className and theme attributes, and clear previously applied inline vars.
	if (baseHtmlClass) htmlEl.setAttribute("class", baseHtmlClass);
	else htmlEl.removeAttribute("class");
	for (const attr of THEME_ATTRS) {
		const baseVal = baseThemeAttrs.get(attr);
		if (baseVal !== undefined) htmlEl.setAttribute(attr, baseVal);
		else htmlEl.removeAttribute(attr);
	}
	for (const name of modeAppliedVarNames) {
		htmlEl.style.removeProperty(name);
	}
	modeAppliedVarNames.clear();

	// Strip any class/attr belonging to known modes so switching back to "default" clears e.g. initial
	// `<html class="dark">` or `<html data-theme="dark">`.
	for (const km of knownModes) {
		if (km.apply.kind === "class") {
			htmlEl.classList.remove(km.apply.name);
		} else if (km.apply.kind === "attr") {
			if (htmlEl.getAttribute(km.apply.name) === km.apply.value) {
				htmlEl.removeAttribute(km.apply.name);
			}
		}
	}
	if (htmlEl.hasAttribute("class") && !htmlEl.getAttribute("class")?.trim()) {
		htmlEl.removeAttribute("class");
	}

	if (!nextMode || nextMode.apply.kind === "default") return;
	if (nextMode.apply.kind === "class") {
		htmlEl.classList.add(nextMode.apply.name);
	} else if (nextMode.apply.kind === "attr") {
		htmlEl.setAttribute(nextMode.apply.name, nextMode.apply.value);
	} else if (nextMode.apply.kind === "media") {
		for (const ov of currentOverrides) {
			if (!ov.name.startsWith("--")) continue;
			htmlEl.style.setProperty(ov.name, ov.value);
			modeAppliedVarNames.add(ov.name);
		}
	}
}

function applyTokenToDom(name: string, value: string, targetMode?: string) {
	const activeModeId = currentMode?.id ?? "default";
	if (!targetMode || targetMode === "default") {
		const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const re = new RegExp(`(${escaped}\\s*:\\s*)([^;{}]+)(;)`);
		for (const styleEl of document.head.querySelectorAll("style[data-pine-design-head], style#pine-design-theme")) {
			const raw = styleEl.textContent ?? "";
			if (re.test(raw)) {
				styleEl.textContent = raw.replace(re, `$1${value}$3`);
				if (styleEl.id === "pine-design-theme") a2uiThemeCss = styleEl.textContent ?? undefined;
				break;
			}
		}
	}
	if (!targetMode || targetMode === activeModeId) {
		document.documentElement.style.setProperty(name, value);
		modeAppliedVarNames.add(name);
		if (currentMode?.apply.kind === "media") {
			const idx = currentOverrides.findIndex((o) => o.name === name);
			if (idx >= 0) currentOverrides[idx] = { name, value };
			else currentOverrides.push({ name, value });
		}
	}
}

/** Applies a surgical direct edit in place (works on both static and scripted pages with zero flicker). */
function applyPatchDom(m: PatchDomMsg) {
	if (m.op === "setToken") {
		applyTokenToDom(m.name, m.value, m.mode);
		const selEl = findEl(selectedId);
		if (selEl) tell({ type: "selected", selection: describeElement(selEl), silent: true });
		emitRects();
		return;
	}
	if (m.op === "setTokens") {
		for (const tok of m.tokens) applyTokenToDom(tok.name, tok.value, m.mode);
		const selEl = findEl(selectedId);
		if (selEl) tell({ type: "selected", selection: describeElement(selEl), silent: true });
		emitRects();
		return;
	}
	const el = findEl(m.nodeId);
	if (!el) return;
	if (m.op === "setStyle") {
		for (const [k, v] of Object.entries(m.styles)) {
			if (v === null || v === "") el.style.removeProperty(k);
			else el.style.setProperty(k, v);
		}
	} else if (m.op === "setText") {
		el.textContent = m.text;
	} else if (m.op === "setAttr") {
		if (m.value === null || m.value === "") el.removeAttribute(m.name);
		else el.setAttribute(m.name, m.value);
	}
	if (m.nodeId === selectedId) {
		tell({ type: "selected", selection: describeElement(el), silent: true });
	}
	emitRects();
}

function handleMessage(m: InMsg) {
	if (!m || typeof m !== "object") return;
	if (m.type === "render") {
		void renderDocument(m);
		return;
	}
	if (m.type === "render-a2ui") {
		void renderA2UI(m);
		return;
	}
	if (m.type === "a2ui-delta") {
		applyA2UIDelta(m);
		return;
	}
	if (m.type === "snapshot-html") {
		buildSnapshotHtml(m);
		return;
	}
	if (m.type === "patch-dom") {
		applyPatchDom(m);
		return;
	}
	if (m.type === "set-mode") {
		applyModeToDocument(m.mode, m.allModes, m.overrides ?? []);
		const selEl = findEl(selectedId);
		if (selEl) tell({ type: "selected", selection: describeElement(selEl), silent: true });
		emitRects();
		return;
	}
	if (m.type === "select") {
		selectedId = m.nodeId;
		const el = findEl(selectedId);
		const info = el ? describeElement(el) : null;
		if (info) selectedId = info.nodeId;
		if (el && m.scroll) el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
		tell({ type: "selected", selection: info, silent: true, pulse: Boolean(m.scroll) });
		return;
	}
	if (m.type === "select-selector") {
		const raw = typeof m.selector === "string" ? m.selector.trim() : "";
		const css = raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1).trim() : raw;
		let el: HTMLElement | SVGElement | undefined;
		if (css) {
			try {
				const found = document.querySelector(css);
				if (found instanceof HTMLElement || found instanceof SVGElement) el = found;
			} catch {
				// Invalid CSS selector; ignore cleanly.
			}
		}
		if (el) {
			const info = describeElement(el);
			selectedId = info.nodeId;
			if (m.scroll) el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
			tell({ type: "selected", selection: info, silent: true, pulse: Boolean(m.scroll) });
		} else {
			tell({ type: "selected", selection: null, silent: true, pulse: Boolean(m.scroll) });
		}
		return;
	}
	if (m.type === "mode") {
		mode = m.mode;
		if (mode !== "select") finishInlineEdit(true);
		return;
	}
	if (m.type === "hover") {
		if (mode === "preview" || editingEl) return;
		const el = elementAt(m.x, m.y);
		const info = el ? idOf(el) : undefined;
		const id = info?.id;
		if (id === lastHoverId) return;
		lastHoverId = id;
		if (!el || !id || id === selectedId) {
			tell({ type: "hovered", target: null });
			return;
		}
		const rect = rectOf(el);
		const a2ui = a2uiActive ? a2uiInfoOf(el) : {};
		tell({
			type: "hovered",
			target:
				rect.width > 0 || rect.height > 0
					? {
							nodeId: id,
							rect,
							label: labelOf(el, rect),
							dynamic: info?.dynamic,
							...(a2ui.componentId ? { componentId: a2ui.componentId } : {}),
							...(a2ui.componentType ? { componentType: a2ui.componentType } : {}),
						}
					: null,
		});
		return;
	}
	if (m.type === "hover-clear") {
		if (lastHoverId !== undefined) {
			lastHoverId = undefined;
			tell({ type: "hovered", target: null });
		}
		return;
	}
	if (m.type === "pick") {
		if (editingEl) finishInlineEdit(true);
		const el = elementAt(m.x, m.y);
		if (!el) {
			selectedId = undefined;
			tell({ type: "selected", selection: null });
			return;
		}
		const info = describeElement(el);
		selectedId = info.nodeId;
		lastHoverId = undefined;
		if (m.annotate) {
			tell({ type: "pin-at", x: Math.round(m.x), y: Math.round(m.y), selection: info });
		} else {
			tell({ type: "selected", selection: info });
		}
		return;
	}
	if (m.type === "dblclick") {
		if (mode !== "select") return;
		const el = elementAt(m.x, m.y);
		if (!(el instanceof HTMLElement)) return;
		const info = describeElement(el);
		selectedId = info.nodeId;
		tell({ type: "selected", selection: info, silent: true });
		if (!info.dynamic) startInlineEdit(el);
		return;
	}
	if (m.type === "live-text") {
		const el = findEl(m.nodeId);
		if (!el) return;
		el.textContent = m.text;
		const rect = rectOf(el);
		tell({ type: "selected-rect", nodeId: m.nodeId, rect, label: labelOf(el, rect), dynamic: m.nodeId.startsWith("dyn") });
		return;
	}
	if (m.type === "live-style") {
		const el = findEl(m.nodeId);
		if (!el) return;
		for (const [k, v] of Object.entries(m.styles)) {
			if (v === null || v === "") el.style.removeProperty(k);
			else el.style.setProperty(k, v);
		}
		const rect = rectOf(el);
		tell({ type: "selected-rect", nodeId: m.nodeId, rect, label: labelOf(el, rect), dynamic: m.nodeId.startsWith("dyn") });
		return;
	}
	if (m.type === "resize-preview") {
		const el = findEl(m.nodeId);
		if (!el) return;
		if (m.width !== undefined) el.style.width = m.width;
		if (m.height !== undefined) el.style.height = m.height;
		if (m.left !== undefined) el.style.left = m.left;
		if (m.top !== undefined) el.style.top = m.top;
		const rect = rectOf(el);
		tell({ type: "selected-rect", nodeId: m.nodeId, rect, label: labelOf(el, rect), dynamic: m.nodeId.startsWith("dyn") });
		return;
	}
	if (m.type === "resize-commit") {
		const el = findEl(m.nodeId);
		if (!el) return;
		const rect = rectOf(el);
		tell({
			type: "resize",
			nodeId: m.nodeId,
			...(m.width !== undefined ? { width: `${Math.round(rect.width)}px` } : {}),
			...(m.height !== undefined ? { height: `${Math.round(rect.height)}px` } : {}),
			...(m.left !== undefined ? { left: m.left } : {}),
			...(m.top !== undefined ? { top: m.top } : {}),
		});
		return;
	}
	if (m.type === "measure") {
		if (m.selectedId !== undefined) selectedId = m.selectedId;
		if (m.pinNodeIds) pinNodeIds = m.pinNodeIds;
		emitRects();
	}
}

// One-time bootstrap handshake: receive the private MessageChannel port before any design script runs.
const onBootstrap = (e: MessageEvent) => {
	if (e.source !== window.parent) return;
	const m = e.data;
	if (!m || typeof m !== "object") return;
	if (m.type === "init-port" && e.ports[0]) {
		window.removeEventListener("message", onBootstrap);
		const port = e.ports[0];
		sendToHost = nativePortPostMessage.bind(port);
		port.onmessage = (pe: MessageEvent<InMsg>) => handleMessage(pe.data);
		port.start();
		tell({ type: "port-ready" });
	}
};
window.addEventListener("message", onBootstrap);

window.parent.postMessage({ type: "booted" }, "*");
