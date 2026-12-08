// The sandboxed artboard frame (design.html). Loaded inside `<iframe sandbox="allow-scripts">`
// with an opaque origin and strict DESIGN_CSP (`script-src 'self' blob: 'unsafe-eval'`,
// `connect-src 'none'`). All communication with Design.tsx flows over a private MessageChannel
// port transferred on boot before any design script runs, so design JavaScript can never spoof
// host messages or trigger file writes.
import { rewriteCssUrls } from "../../src/design.ts";

type ToolMode = "select" | "annotate" | "preview";

type InMsg =
	| {
			type: "render";
			file: string;
			html: string;
			assets?: Record<string, { mime: string; data: string }>;
			selectedId?: string;
			mode: ToolMode;
			pinNodeIds?: string[];
	  }
	| { type: "select"; nodeId?: string; scroll?: boolean }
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

// Capture native DOM getters before any artboard script can tamper with prototypes.
const nativeGetAttribute = Element.prototype.getAttribute;
const nativeHasAttribute = Element.prototype.hasAttribute;
const nativeInnerTextGet = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "innerText")?.get;
const nativeTextContentGet = Object.getOwnPropertyDescriptor(Node.prototype, "textContent")?.get;
const nativeElementFromPoint = Document.prototype.elementFromPoint;

// Runtime IDs for dynamically JS-created DOM nodes (e.g. React/Vue/Chart elements without data-pine-id).
let dynSeq = 0;
const dynByEl = new WeakMap<Element, string>();
const dynById = new Map<string, Element>();

function idOf(el: Element): { id: string; dynamic: boolean } {
	const staticId = el.getAttribute("data-pine-id");
	if (staticId) return { id: staticId, dynamic: false };
	let dyn = dynByEl.get(el);
	if (!dyn) {
		dyn = `dyn${++dynSeq}`;
		dynByEl.set(el, dyn);
		dynById.set(dyn, el);
	}
	return { id: dyn, dynamic: true };
}

// Persistent asset blob cache keyed by relative path so edits that don't touch images/fonts
// keep the exact same blob URLs (eliminating image flicker and redundant base64 decoding).
const blobCache = new Map<string, { mime: string; data: string; url: string }>();
const scriptBlobUrls: string[] = [];

// ---- Element inspection helpers ----------------------------------------------------------------

const findEl = (nodeId: string | undefined): HTMLElement | SVGElement | undefined => {
	if (!nodeId) return undefined;
	if (nodeId.startsWith("dyn")) {
		const dyn = dynById.get(nodeId);
		if (dyn && dyn.isConnected && (dyn instanceof HTMLElement || dyn instanceof SVGElement)) return dyn;
		return undefined;
	}
	const found = document.querySelector(`[data-pine-id="${CSS.escape(nodeId)}"]`);
	return found instanceof HTMLElement || found instanceof SVGElement ? found : undefined;
};

function designTarget(raw: EventTarget | null): HTMLElement | SVGElement | undefined {
	let cur = raw instanceof Node ? raw : null;
	let fallback: HTMLElement | SVGElement | undefined;
	while (cur) {
		if (cur instanceof HTMLElement || cur instanceof SVGElement) {
			const tag = cur.tagName.toLowerCase();
			if (tag === "html" || tag === "body") break;
			if (!fallback) fallback = cur;
			if (nativeHasAttribute.call(cur, "data-pine-id")) {
				// If we hit a small static element directly or an ancestor of a JS-rendered subtree,
				// prefer the actual clicked JS element over an opaque `#root` wrapper so users can inspect
				// React/JS-rendered components accurately!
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
	const raw = nativeElementFromPoint.call(document, x - window.scrollX, y - window.scrollY);
	return designTarget(raw);
}

function rectOf(el: Element): BoxRect {
	const r = el.getBoundingClientRect();
	return {
		x: r.left + window.scrollX,
		y: r.top + window.scrollY,
		width: r.width,
		height: r.height,
	};
}

function labelOf(el: Element, rect: BoxRect): string {
	const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean)[0] : "";
	return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : cls ? `.${cls}` : ""} · ${Math.round(rect.width)}×${Math.round(rect.height)}`;
}

function selectorFor(el: Element): string {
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
			const same = [...cur.parentElement.children].filter((c) => c.tagName === cur!.tagName);
			if (same.length > 1) part += `:nth-of-type(${same.indexOf(cur) + 1})`;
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

function describeElement(el: HTMLElement | SVGElement): ElementInfo {
	const { id: nodeId, dynamic } = idOf(el);
	const tag = el.tagName.toLowerCase();
	const id = el.id ? el.id.slice(0, 120) : undefined;
	const classes = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 30) : [];
	const rect = rectOf(el);
	const cs = getComputedStyle(el);
	const styles: Record<string, string> = {
		// Typography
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
		// Fill & Background
		backgroundColor: cs.backgroundColor === "rgba(0, 0, 0, 0)" ? "transparent" : rgbToHex(cs.backgroundColor),
		...(cs.backgroundImage && cs.backgroundImage !== "none" ? { backgroundImage: cs.backgroundImage } : {}),
		opacity: cs.opacity,
		mixBlendMode: cs.mixBlendMode,
		// Border & Radius
		border: cs.borderWidth !== "0px" ? `${cs.borderWidth} ${cs.borderStyle} ${rgbToHex(cs.borderColor)}` : "none",
		borderWidth: cs.borderTopWidth,
		borderStyle: cs.borderTopStyle,
		borderColor: rgbToHex(cs.borderTopColor),
		borderRadius: cs.borderRadius,
		borderTopLeftRadius: cs.borderTopLeftRadius,
		borderTopRightRadius: cs.borderTopRightRadius,
		borderBottomRightRadius: cs.borderBottomRightRadius,
		borderBottomLeftRadius: cs.borderBottomLeftRadius,
		// Layout & Size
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
		// Spacing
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
		// Effects & Transform
		...(cs.boxShadow && cs.boxShadow !== "none" ? { boxShadow: cs.boxShadow } : {}),
		...(cs.textShadow && cs.textShadow !== "none" ? { textShadow: cs.textShadow } : {}),
		...(cs.filter && cs.filter !== "none" ? { filter: cs.filter } : {}),
		...(cs.backdropFilter && cs.backdropFilter !== "none" ? { backdropFilter: cs.backdropFilter } : {}),
		...(cs.transform && cs.transform !== "none" ? { transform: cs.transform } : {}),
		// Position
		position: cs.position,
		top: cs.top,
		right: cs.right,
		bottom: cs.bottom,
		left: cs.left,
		zIndex: cs.zIndex,
	};
	const attrs: Record<string, string> = {};
	for (const k of ["id", "class", "style", "href", "target", "src", "alt", "title", "placeholder", "type", "role"]) {
		const v = el.getAttribute(k);
		if (v !== null) attrs[k] = v.slice(0, 300);
	}
	const clone = el.cloneNode(true) as Element;
	clone.removeAttribute("data-pine-id");
	for (const d of clone.querySelectorAll("[data-pine-id]")) d.removeAttribute("data-pine-id");
	const html = clone.outerHTML.slice(0, 1400);
	const text = (el instanceof HTMLElement ? el.innerText : el.textContent ?? "").trim().slice(0, 500);
	return {
		nodeId,
		...(dynamic ? { dynamic: true } : {}),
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

function emitRects() {
	const selEl = findEl(selectedId);
	const selRect = selEl ? rectOf(selEl) : null;
	tell({
		type: "rects",
		selected: selEl && selRect ? { nodeId: selectedId, rect: selRect, label: labelOf(selEl, selRect), dynamic: selectedId?.startsWith("dyn") || false } : null,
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
	el.style.outline = "";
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
	el.style.outline = "2px solid #2563eb";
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
				return;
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

// Forward wheel/pinch/middle-drag in preview mode or while inline-editing text (in select/annotate
// modes, the parent canvas interaction shield receives all wheel/pointer events directly).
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

// ---- Rendering documents & safely executing local JavaScript inside the sandbox ----------------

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
	for (const [rel, info] of Object.entries(assets)) {
		if (rel.toLowerCase().endsWith(".css")) continue;
		const prev = blobCache.get(rel);
		if (prev && prev.data === info.data && prev.mime === info.mime) {
			map[rel] = prev.url;
			continue;
		}
		if (prev) URL.revokeObjectURL(prev.url);
		const url = URL.createObjectURL(new Blob([base64ToBytes(info.data)], { type: info.mime }));
		blobCache.set(rel, { mime: info.mime, data: info.data, url });
		map[rel] = url;
	}
	for (const [rel, info] of Object.entries(assets)) {
		if (!rel.toLowerCase().endsWith(".css")) continue;
		const rawCss = new TextDecoder().decode(base64ToBytes(info.data));
		const rewritten = rewriteCssUrls(rawCss, rel, map);
		const prev = blobCache.get(rel);
		if (prev && prev.data === rewritten && prev.mime === "text/css; charset=utf-8") {
			map[rel] = prev.url;
			continue;
		}
		if (prev) URL.revokeObjectURL(prev.url);
		const url = URL.createObjectURL(new Blob([rewritten], { type: "text/css; charset=utf-8" }));
		blobCache.set(rel, { mime: "text/css; charset=utf-8", data: rewritten, url });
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

function waitForLink(link: HTMLLinkElement): Promise<void> {
	return new Promise((resolve) => {
		const done = () => resolve();
		const timer = window.setTimeout(done, 450);
		link.addEventListener("load", () => (clearTimeout(timer), done()), { once: true });
		link.addEventListener("error", () => (clearTimeout(timer), done()), { once: true });
	});
}

function runBlobScript(src: string, isModule: boolean): Promise<void> {
	return new Promise((resolve) => {
		const el = document.createElement("script");
		el.setAttribute("data-pine-design-script", "1");
		if (isModule) el.type = "module";
		el.src = src;
		const done = () => resolve();
		const timer = window.setTimeout(done, 4000);
		el.addEventListener("load", () => (clearTimeout(timer), done()), { once: true });
		el.addEventListener("error", () => (clearTimeout(timer), done()), { once: true });
		document.body.appendChild(el);
	});
}

function bindInlineEventHandlers(root: ParentNode): boolean {
	let bound = false;
	const all = root.querySelectorAll("*");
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
	for (const el of all) check(el);
	return bound;
}

let lastHeadSignature = "";

async function renderDocument(msg: Extract<InMsg, { type: "render" }>) {
	const seq = ++renderSeq;
	finishInlineEdit(false);
	currentFile = msg.file;
	mode = msg.mode;
	selectedId = msg.selectedId;
	pinNodeIds = msg.pinNodeIds ?? [];
	lastHoverId = undefined;
	dynById.clear();
	const scrollX = window.scrollX;
	const scrollY = window.scrollY;

	// Revoke any previous ephemeral inline-script blob URLs.
	for (const u of scriptBlobUrls.splice(0)) URL.revokeObjectURL(u);
	for (const old of document.querySelectorAll("[data-pine-design-script]")) old.remove();

	let html = msg.html;
	const assets = msg.assets ?? {};
	const map = buildAssetUrls(assets);
	for (const [rel, blobUrl] of Object.entries(map)) {
		html = html.split(`pine-asset://${rel}`).join(blobUrl);
	}

	const parsed = new DOMParser().parseFromString(html, "text/html");

	// Scripting IS enabled in this frame — remove <noscript> fallback blocks so Claude/SPA exports
	// never display "This page requires JavaScript to display."
	for (const ns of parsed.querySelectorAll("noscript")) ns.remove();

	// Collect executable <script> tags in document order (head + body), keeping data scripts in place.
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
			if (srcAttr.startsWith("blob:")) {
				pendingScripts.push({ kind, src: srcAttr });
			} else if (/^https?:\/\//i.test(srcAttr) || srcAttr.startsWith("//")) {
				externalScripts.push(srcAttr);
			}
		} else {
			const code = s.textContent ?? "";
			if (code.trim()) pendingScripts.push({ kind, code });
		}
	}

	// Copy <html> attributes (e.g. class="dark", style, data-theme) so theme selectors work cleanly.
	for (const attr of [...document.documentElement.attributes]) {
		if (attr.name !== "lang") document.documentElement.removeAttribute(attr.name);
	}
	for (const attr of [...parsed.documentElement.attributes]) {
		if (!attr.name.toLowerCase().startsWith("on")) document.documentElement.setAttribute(attr.name, attr.value);
	}

	// Compute a signature for <head> styles/links/data-scripts so unchanged CSS is NEVER re-parsed or flashed.
	const headNodes = [...parsed.head.children].filter((c) => {
		const tag = c.tagName.toLowerCase();
		return tag === "style" || tag === "link" || tag === "script";
	});
	const nextHeadSig = headNodes.map((n) => n.outerHTML).join("\n");
	if (nextHeadSig !== lastHeadSignature) {
		const prevHead = [...document.head.querySelectorAll("[data-pine-design-head]")];
		const linkWaits: Promise<void>[] = [];
		for (const child of headNodes) {
			const adopted = document.importNode(child, true);
			adopted.setAttribute("data-pine-design-head", "1");
			if (adopted instanceof HTMLLinkElement && adopted.rel.toLowerCase().includes("stylesheet") && adopted.href.startsWith("blob:")) {
				linkWaits.push(waitForLink(adopted));
			}
			document.head.appendChild(adopted);
		}
		if (linkWaits.length) await Promise.all(linkWaits);
		if (seq !== renderSeq) return;
		for (const old of prevHead) old.remove();
		lastHeadSignature = nextHeadSig;
	}

	// Copy body attributes and body contents.
	for (const attr of [...document.body.attributes]) document.body.removeAttribute(attr.name);
	for (const attr of [...parsed.body.attributes]) document.body.setAttribute(attr.name, attr.value);
	document.body.replaceChildren(...[...parsed.body.childNodes].map((n) => document.importNode(n, true)));
	let inlineHandlersBound = bindInlineEventHandlers(document.body);
	window.scrollTo(scrollX, scrollY);

	// Execute design scripts sequentially via blob: URLs (allowed by DESIGN_CSP `script-src 'self' blob:`).
	if (pendingScripts.length) {
		for (const ps of pendingScripts) {
			if (seq !== renderSeq) return;
			if (ps.src) {
				await runBlobScript(ps.src, ps.kind === "module");
			} else if (ps.code) {
				const url = URL.createObjectURL(new Blob([ps.code], { type: "text/javascript; charset=utf-8" }));
				scriptBlobUrls.push(url);
				await runBlobScript(url, ps.kind === "module");
			}
		}
		if (seq !== renderSeq) return;
		try {
			document.dispatchEvent(new Event("DOMContentLoaded", { bubbles: true }));
			window.dispatchEvent(new Event("load"));
		} catch {
			// ignore design lifecycle errors
		}
		// Give React / JS scripts a frame to flush initial render before measuring.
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

function handleMessage(m: InMsg) {
	if (!m || typeof m !== "object") return;
	if (m.type === "render") {
		void renderDocument(m);
		return;
	}
	if (m.type === "select") {
		selectedId = m.nodeId;
		const el = findEl(selectedId);
		if (el && m.scroll) el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
		tell({ type: "selected", selection: el ? describeElement(el) : null, silent: true, pulse: Boolean(m.scroll) });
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
		tell({ type: "hovered", target: rect.width > 0 || rect.height > 0 ? { nodeId: id, rect, label: labelOf(el, rect), dynamic: info?.dynamic } : null });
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
