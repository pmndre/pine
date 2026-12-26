// A2UI v1.0 Design runtime primitives: pure shared types, JSONL parser/reducer, RFC 6901 JSON
// Pointer data bindings, catalog manifest parsing/formatting, and CSS layer scoping used by both
// the daemon and the Design renderer. No Node imports so the browser/iframe can import it directly.

// ---- Wire & Runtime Types ----------------------------------------------------------------------

export interface A2UIComponentNode {
	id: string;
	component: string;
	"@catalogId"?: string;
	children?: string[];
	[key: string]: unknown;
}

export interface A2UISurfaceState {
	surfaceId: string;
	catalogId: string;
	rootId: string;
	label?: string;
	width?: number;
	height?: number;
	components: Record<string, A2UIComponentNode>;
	dataModel: Record<string, unknown>;
	deleted?: boolean;
}

export interface A2UIActionEvent {
	surfaceId: string;
	componentId: string;
	name: string;
	context?: Record<string, unknown>;
}

export interface PineA2UIRenderExternalArgs {
	catalogId: string;
	nodeId: string;
	components: Record<string, A2UIComponentNode>;
	dataModel: Record<string, unknown>;
}

export interface PineA2UIRenderExternalHandle {
	update(next: {
		catalogId?: string;
		nodeId?: string;
		components: Record<string, A2UIComponentNode>;
		dataModel: Record<string, unknown>;
	}): void;
	unmount(): void;
}

export interface PineA2UIMountInitial {
	surfaceId: string;
	catalogId: string;
	rootId: string;
	components: Record<string, A2UIComponentNode>;
	dataModel: Record<string, unknown>;
	renderExternal?: (
		container: HTMLElement,
		args: PineA2UIRenderExternalArgs,
	) => PineA2UIRenderExternalHandle | void;
	onAction?: (action: A2UIActionEvent) => void;
}

export interface PineA2UIUpdatePayload {
	rootId: string;
	components: Record<string, A2UIComponentNode>;
	dataModel: Record<string, unknown>;
}

export interface PineA2UICatalogAdapter {
	catalogId: string;
	title?: string;
	mount(
		container: HTMLElement,
		initial: PineA2UIMountInitial,
	): {
		update(next: PineA2UIUpdatePayload): void;
		unmount(): void;
	};
}

export interface A2UICreateSurface {
	version?: "v1.0";
	createSurface: {
		surfaceId: string;
		catalogId: string;
		rootId?: string;
		label?: string;
		width?: number;
		height?: number;
	};
}

export interface A2UIUpdateComponents {
	version?: "v1.0";
	updateComponents: {
		surfaceId: string;
		rootId?: string;
		components: A2UIComponentNode[];
	};
}

export interface A2UIUpdateDataModel {
	version?: "v1.0";
	updateDataModel: {
		surfaceId: string;
		path?: string;
		value?: unknown;
	};
}

export interface A2UIDeleteSurface {
	version?: "v1.0";
	deleteSurface: {
		surfaceId: string;
	};
}

export type A2UIMessage =
	| A2UICreateSurface
	| A2UIUpdateComponents
	| A2UIUpdateDataModel
	| A2UIDeleteSurface;

// ---- Catalog & Frame Metadata Types ------------------------------------------------------------

export interface A2UICatalogComponentSchema {
	description?: string;
	category?: string;
	properties?: Record<string, Record<string, unknown>>;
	required?: string[];
	additionalProperties?: boolean;
	children?: boolean | string;
	examples?: unknown[];
	[key: string]: unknown;
}

export interface A2UICatalogManifest {
	$id?: string;
	catalogId: string;
	protocolVersion: "1.0";
	title?: string;
	description?: string;
	version?: string;
	components: Record<string, A2UICatalogComponentSchema>;
	functions?: Record<string, unknown>;
	[key: string]: unknown;
}

export interface A2UICatalogInfo {
	slug: string;
	catalogId: string;
	title: string;
	description?: string;
	scope: "session" | "agent";
	components: string[];
	hasCss: boolean;
	hasTokens: boolean;
	updatedAt: number;
}

export interface A2UIFrameMeta {
	width?: number;
	height?: number;
	label?: string;
	catalogId?: string;
	surfaceId?: string;
}

export interface A2UIParseError {
	line: number;
	message: string;
	raw?: string;
}

export interface A2UIParseResult {
	messages: A2UIMessage[];
	errors: A2UIParseError[];
}

export interface BlankA2UIFrameOptions {
	surfaceId?: string;
	catalogId?: string;
	rootId?: string;
	label?: string;
	title?: string;
	width?: number;
	height?: number;
}

// ---- Constants & Internal Guards ---------------------------------------------------------------

export const DESIGN_A2UI_RE = /\.a2ui\.jsonl$/i;
export const isDesignA2UIFile = (file: string): boolean => DESIGN_A2UI_RE.test(file);

const CATALOG_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ARRAY_INDEX_RE = /^(?:0|[1-9][0-9]*)$/;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_POINTER_DEPTH = 64;
const MAX_VALUE_DEPTH = 32;
const MAX_ARRAY_GROW = 1024;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v);

const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);

function sanitizeClone<T>(val: T, depth = 0): T {
	if (depth >= MAX_POINTER_DEPTH) return val;
	if (Array.isArray(val)) return val.map((item) => sanitizeClone(item, depth + 1)) as unknown as T;
	if (isPlainObject(val)) {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(val)) {
			if (!UNSAFE_KEYS.has(k)) out[k] = sanitizeClone(v, depth + 1);
		}
		return out as T;
	}
	return val;
}

// ---- Catalog Slug & Manifest Helpers -----------------------------------------------------------

/** Validates a catalog pack directory slug: lowercase ASCII alphanumeric, `-`, `_`, max 64 chars. */
export function cleanCatalogSlug(raw: string): string | undefined {
	if (typeof raw !== "string") return undefined;
	const s = raw.trim();
	if (!s || s.length > 64 || !CATALOG_SLUG_RE.test(s)) return undefined;
	return s;
}

/** Parses and validates an A2UI v1.0 `catalog.json` manifest string. */
export function parseCatalogManifest(raw: string): A2UICatalogManifest {
	if (typeof raw !== "string") throw new Error("Catalog manifest must be a JSON string");
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (err) {
		throw new Error(`Invalid catalog.json JSON: ${err instanceof Error ? err.message : String(err)}`);
	}
	if (!isPlainObject(parsed)) throw new Error("Catalog manifest must be a JSON object");

	const catalogId = typeof parsed.catalogId === "string" ? parsed.catalogId.trim() : "";
	if (!catalogId) throw new Error("Catalog manifest requires a non-empty string \"catalogId\"");

	if (parsed.protocolVersion !== "1.0") {
		throw new Error(`Unsupported catalog protocolVersion: expected "1.0", got ${JSON.stringify(parsed.protocolVersion)}`);
	}

	if (!isPlainObject(parsed.components)) {
		throw new Error("Catalog manifest requires an object \"components\"");
	}

	const components: Record<string, A2UICatalogComponentSchema> = {};
	for (const [name, schema] of Object.entries(parsed.components)) {
		if (UNSAFE_KEYS.has(name) || !name.trim()) continue;
		if (!isPlainObject(schema)) {
			throw new Error(`Catalog component "${name}" schema must be an object`);
		}
		components[name] = sanitizeClone(schema) as A2UICatalogComponentSchema;
	}

	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(parsed)) {
		if (UNSAFE_KEYS.has(k)) continue;
		if (k === "components") continue;
		out[k] = sanitizeClone(v);
	}

	out.catalogId = catalogId;
	out.protocolVersion = "1.0";
	out.components = components;
	if (typeof parsed.title === "string") out.title = parsed.title.trim();
	if (typeof parsed.description === "string") out.description = parsed.description.trim();
	if (typeof parsed.version === "string") out.version = parsed.version.trim();
	if (typeof parsed.$id === "string") out.$id = parsed.$id.trim();

	return out as A2UICatalogManifest;
}

function summarizeSchemaType(schema: Record<string, unknown>): string {
	if (Array.isArray(schema.enum) && schema.enum.length > 0) {
		return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
	}
	if (schema.const !== undefined) return JSON.stringify(schema.const);
	const variants = Array.isArray(schema.oneOf)
		? schema.oneOf
		: Array.isArray(schema.anyOf)
			? schema.anyOf
			: undefined;
	if (variants && variants.length > 0) {
		return variants
			.map((v) => (isPlainObject(v) ? summarizeSchemaType(v) : "unknown"))
			.join(" | ");
	}
	const type = schema.type;
	if (type === "array") {
		const itemType = isPlainObject(schema.items) ? summarizeSchemaType(schema.items) : "unknown";
		return `${itemType}[]`;
	}
	if (type === "object" && isPlainObject(schema.properties)) {
		const keys = Object.keys(schema.properties);
		if (keys.length === 1 && keys[0] === "path") return "{ path }";
		if (keys.length > 0 && keys.length <= 4) return `{ ${keys.join(", ")} }`;
		return "object";
	}
	if (typeof type === "string") return type;
	if (Array.isArray(type)) return type.filter((t) => typeof t === "string").join(" | ") || "unknown";
	return "unknown";
}

/** Formats a catalog manifest (or selected components) as compact Markdown for an agent. */
export function formatA2UICatalogForAgent(
	manifest: A2UICatalogManifest,
	filterComponents?: string[],
): string {
	const lines: string[] = [];
	const title = manifest.title || manifest.catalogId;
	const ver = manifest.version ? ` v${manifest.version}` : "";
	lines.push(`# Catalog: ${title} (\`${manifest.catalogId}\`${ver})`);
	if (manifest.description) lines.push(manifest.description);

	const allNames = Object.keys(manifest.components);
	let selectedNames: string[];
	const missing: string[] = [];

	if (filterComponents && filterComponents.length > 0) {
		const lowerMap = new Map<string, string>();
		for (const name of allNames) lowerMap.set(name.toLowerCase(), name);
		const seen = new Set<string>();
		selectedNames = [];
		for (const raw of filterComponents) {
			const trimmed = raw.trim();
			if (!trimmed) continue;
			const resolved = hasOwn(manifest.components, trimmed)
				? trimmed
				: lowerMap.get(trimmed.toLowerCase());
			if (resolved) {
				if (!seen.has(resolved)) {
					seen.add(resolved);
					selectedNames.push(resolved);
				}
			} else {
				missing.push(trimmed);
			}
		}
	} else {
		selectedNames = allNames;
	}

	if (selectedNames.length === 0) {
		lines.push("", "_No matching components._");
	} else {
		lines.push("");
		for (const name of selectedNames) {
			const schema = manifest.components[name];
			if (!schema) continue;
			const cat = typeof schema.category === "string" && schema.category ? ` [${schema.category}]` : "";
			const desc = typeof schema.description === "string" && schema.description ? ` — ${schema.description}` : "";
			lines.push(`## ${name}${cat}${desc}`);

			const required = new Set(Array.isArray(schema.required) ? schema.required : []);
			const props = isPlainObject(schema.properties) ? schema.properties : undefined;
			if (props) {
				const propEntries = Object.entries(props).filter(([k]) => !UNSAFE_KEYS.has(k));
				if (propEntries.length > 0) {
					for (const [propName, propSchema] of propEntries) {
						if (!isPlainObject(propSchema)) continue;
						const reqMark = required.has(propName) ? " (required)" : "";
						const typeStr = summarizeSchemaType(propSchema);
						const defStr = propSchema.default !== undefined ? ` = ${JSON.stringify(propSchema.default)}` : "";
						const propDesc =
							typeof propSchema.description === "string" && propSchema.description
								? ` — ${propSchema.description}`
								: "";
						lines.push(`- \`${propName}\`: ${typeStr}${defStr}${reqMark}${propDesc}`);
					}
				}
			}
			if (schema.children && (!props || !hasOwn(props, "children"))) {
				const childNote = typeof schema.children === "string" ? schema.children : "string[] (child component IDs)";
				lines.push(`- \`children\`: ${childNote}`);
			}
			lines.push("");
		}
	}

	if (missing.length > 0) {
		lines.push(`Unknown components: ${missing.join(", ")}`);
	}

	if (isPlainObject(manifest.functions)) {
		const fnNames = Object.keys(manifest.functions).filter((k) => !UNSAFE_KEYS.has(k));
		if (fnNames.length > 0) {
			lines.push(`Functions: ${fnNames.map((n) => `\`${n}\``).join(", ")}`);
		}
	}

	return lines.join("\n").trimEnd();
}

// ---- RFC 6901 JSON Pointer Helpers -------------------------------------------------------------

function parsePointerSegments(pointer: string): string[] | undefined {
	if (typeof pointer !== "string") return undefined;
	if (pointer === "") return [];
	if (!pointer.startsWith("/")) return undefined;
	const segments = pointer
		.slice(1)
		.split("/")
		.map((seg) => seg.replace(/~1/g, "/").replace(/~0/g, "~"));
	if (segments.length > MAX_POINTER_DEPTH) return undefined;
	for (const seg of segments) {
		if (UNSAFE_KEYS.has(seg)) return undefined;
	}
	return segments;
}

/** Resolves an RFC 6901 JSON Pointer against `dataModel`. Rejects unsafe prototype keys. */
export function resolveA2UIPointer(dataModel: Record<string, unknown>, pointer: string): unknown {
	if (!isPlainObject(dataModel) || typeof pointer !== "string") return undefined;
	if (pointer === "") return dataModel;
	if (pointer === "/") return hasOwn(dataModel, "") ? dataModel[""] : dataModel;

	const segments = parsePointerSegments(pointer);
	if (!segments) return undefined;

	let cur: unknown = dataModel;
	for (const seg of segments) {
		if (UNSAFE_KEYS.has(seg)) return undefined;
		if (Array.isArray(cur)) {
			if (!ARRAY_INDEX_RE.test(seg)) return undefined;
			const idx = Number(seg);
			if (idx < 0 || idx >= cur.length) return undefined;
			cur = cur[idx];
		} else if (isPlainObject(cur)) {
			if (!hasOwn(cur, seg)) return undefined;
			cur = cur[seg];
		} else {
			return undefined;
		}
	}
	return cur;
}

function setAtPath(node: unknown, segments: string[], index: number, value: unknown): unknown {
	if (index === segments.length) return sanitizeClone(value);
	const seg = segments[index];
	if (UNSAFE_KEYS.has(seg)) return node;

	if (Array.isArray(node)) {
		if (seg === "-") {
			if (index === segments.length - 1) {
				return value === undefined ? node : [...node, sanitizeClone(value)];
			}
			return [...node, setAtPath(undefined, segments, index + 1, value)];
		}
		if (!ARRAY_INDEX_RE.test(seg)) return node;
		const idx = Number(seg);
		if (idx < 0 || idx > node.length + MAX_ARRAY_GROW) return node;

		const next = node.slice();
		if (index === segments.length - 1 && value === undefined) {
			if (idx < next.length) next.splice(idx, 1);
			return next;
		}
		const child = idx < node.length ? node[idx] : undefined;
		next[idx] = setAtPath(child, segments, index + 1, value);
		return next;
	}

	const base = isPlainObject(node) ? node : {};
	const next: Record<string, unknown> = { ...base };
	if (index === segments.length - 1 && value === undefined) {
		delete next[seg];
		return next;
	}
	const child = hasOwn(base, seg) ? base[seg] : undefined;
	next[seg] = setAtPath(child, segments, index + 1, value);
	return next;
}

/**
 * Immutably writes `value` at an RFC 6901 JSON Pointer inside `dataModel`.
 * Rejects invalid pointers and `__proto__`/`constructor`/`prototype` segments (returns `dataModel` unchanged).
 */
export function setA2UIPointer(
	dataModel: Record<string, unknown>,
	pointer: string,
	value: unknown,
): Record<string, unknown> {
	const base = isPlainObject(dataModel) ? dataModel : {};
	if (typeof pointer !== "string") return base;

	if (pointer === "" || pointer === "/") {
		if (value === undefined) return {};
		if (isPlainObject(value)) return sanitizeClone(value);
		return base;
	}

	const segments = parsePointerSegments(pointer);
	if (!segments || segments.length === 0) return base;

	const result = setAtPath(base, segments, 0, value);
	return isPlainObject(result) ? result : base;
}

// ---- Data Binding Resolution -------------------------------------------------------------------

function resolveValueInner(
	value: unknown,
	dataModel: Record<string, unknown>,
	depth: number,
	maxDepth: number,
): unknown {
	if (depth >= maxDepth) return value;

	if (Array.isArray(value)) {
		return value.map((item) => resolveValueInner(item, dataModel, depth + 1, maxDepth));
	}

	if (isPlainObject(value)) {
		const keys = Object.keys(value);
		if (keys.length === 1 && keys[0] === "path" && typeof value.path === "string") {
			const resolved = resolveA2UIPointer(dataModel, value.path);
			if (resolved === undefined) return undefined;
			return resolveValueInner(resolved, dataModel, depth + 1, maxDepth);
		}
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value)) {
			if (UNSAFE_KEYS.has(k)) continue;
			out[k] = resolveValueInner(v, dataModel, depth + 1, maxDepth);
		}
		return out;
	}

	return value;
}

/** Recursively resolves `{ path: "/..." }` RFC 6901 bindings against `dataModel` with a depth guard. */
export function resolveA2UIValue(
	value: unknown,
	dataModel: Record<string, unknown>,
	maxDepth = MAX_VALUE_DEPTH,
): unknown {
	return resolveValueInner(value, dataModel, 0, maxDepth);
}

// ---- JSONL Parser & Serializer -----------------------------------------------------------------

function validateComponentNode(raw: unknown): { ok: true; node: A2UIComponentNode } | { ok: false; error: string } {
	if (!isPlainObject(raw)) return { ok: false, error: "Component entry must be an object" };
	const id = typeof raw.id === "string" ? raw.id.trim() : "";
	if (!id) return { ok: false, error: "Component requires a non-empty string \"id\"" };
	if (UNSAFE_KEYS.has(id)) return { ok: false, error: `Forbidden component id: "${id}"` };

	const component = typeof raw.component === "string" ? raw.component.trim() : "";
	if (!component) return { ok: false, error: `Component "${id}" requires a non-empty string "component"` };

	if (raw["@catalogId"] !== undefined && (typeof raw["@catalogId"] !== "string" || !raw["@catalogId"].trim())) {
		return { ok: false, error: `Component "${id}" has invalid "@catalogId"` };
	}

	if (raw.children !== undefined) {
		if (!Array.isArray(raw.children) || !raw.children.every((c) => typeof c === "string")) {
			return { ok: false, error: `Component "${id}" "children" must be an array of strings` };
		}
	}

	const node = sanitizeClone(raw) as A2UIComponentNode;
	node.id = id;
	node.component = component;
	if (typeof node["@catalogId"] === "string") node["@catalogId"] = node["@catalogId"].trim();
	return { ok: true, node };
}

function validateA2UIMessage(raw: unknown): { ok: true; message: A2UIMessage } | { ok: false; error: string } {
	if (!isPlainObject(raw)) return { ok: false, error: "A2UI message must be a JSON object" };

	if (raw.version !== undefined && raw.version !== "v1.0") {
		return { ok: false, error: `Unsupported A2UI message version: ${JSON.stringify(raw.version)}` };
	}
	const version = raw.version === "v1.0" ? ("v1.0" as const) : undefined;

	const presentKinds = (["createSurface", "updateComponents", "updateDataModel", "deleteSurface"] as const).filter(
		(k) => hasOwn(raw, k) && raw[k] !== undefined,
	);
	if (presentKinds.length !== 1) {
		return {
			ok: false,
			error:
				presentKinds.length === 0
					? "Unknown A2UI message (expected createSurface, updateComponents, updateDataModel, or deleteSurface)"
					: `Ambiguous A2UI message with multiple operations: ${presentKinds.join(", ")}`,
		};
	}

	const kind = presentKinds[0];

	if (kind === "createSurface") {
		const payload = raw.createSurface;
		if (!isPlainObject(payload)) return { ok: false, error: "\"createSurface\" must be an object" };
		const surfaceId = typeof payload.surfaceId === "string" ? payload.surfaceId.trim() : "";
		const catalogId = typeof payload.catalogId === "string" ? payload.catalogId.trim() : "";
		if (!surfaceId) return { ok: false, error: "createSurface requires non-empty \"surfaceId\"" };
		if (!catalogId) return { ok: false, error: "createSurface requires non-empty \"catalogId\"" };

		let rootId: string | undefined;
		if (payload.rootId !== undefined) {
			if (typeof payload.rootId !== "string" || !payload.rootId.trim() || UNSAFE_KEYS.has(payload.rootId.trim())) {
				return { ok: false, error: "createSurface has invalid \"rootId\"" };
			}
			rootId = payload.rootId.trim();
		}
		const label = typeof payload.label === "string" ? payload.label : undefined;
		const width =
			typeof payload.width === "number" && Number.isFinite(payload.width) && payload.width > 0
				? payload.width
				: undefined;
		const height =
			typeof payload.height === "number" && Number.isFinite(payload.height) && payload.height > 0
				? payload.height
				: undefined;

		return {
			ok: true,
			message: {
				...(version ? { version } : {}),
				createSurface: {
					surfaceId,
					catalogId,
					...(rootId ? { rootId } : {}),
					...(label !== undefined ? { label } : {}),
					...(width !== undefined ? { width } : {}),
					...(height !== undefined ? { height } : {}),
				},
			},
		};
	}

	if (kind === "updateComponents") {
		const payload = raw.updateComponents;
		if (!isPlainObject(payload)) return { ok: false, error: "\"updateComponents\" must be an object" };
		const surfaceId = typeof payload.surfaceId === "string" ? payload.surfaceId.trim() : "";
		if (!surfaceId) return { ok: false, error: "updateComponents requires non-empty \"surfaceId\"" };
		if (!Array.isArray(payload.components)) {
			return { ok: false, error: "updateComponents requires an array \"components\"" };
		}

		let rootId: string | undefined;
		if (payload.rootId !== undefined) {
			if (typeof payload.rootId !== "string" || !payload.rootId.trim() || UNSAFE_KEYS.has(payload.rootId.trim())) {
				return { ok: false, error: "updateComponents has invalid \"rootId\"" };
			}
			rootId = payload.rootId.trim();
		}

		const components: A2UIComponentNode[] = [];
		for (const item of payload.components) {
			const res = validateComponentNode(item);
			if (!res.ok) return res;
			components.push(res.node);
		}

		return {
			ok: true,
			message: {
				...(version ? { version } : {}),
				updateComponents: {
					surfaceId,
					...(rootId ? { rootId } : {}),
					components,
				},
			},
		};
	}

	if (kind === "updateDataModel") {
		const payload = raw.updateDataModel;
		if (!isPlainObject(payload)) return { ok: false, error: "\"updateDataModel\" must be an object" };
		const surfaceId = typeof payload.surfaceId === "string" ? payload.surfaceId.trim() : "";
		if (!surfaceId) return { ok: false, error: "updateDataModel requires non-empty \"surfaceId\"" };

		let path: string | undefined;
		if (payload.path !== undefined) {
			if (typeof payload.path !== "string") {
				return { ok: false, error: "updateDataModel \"path\" must be a string" };
			}
			if (payload.path !== "" && payload.path !== "/" && !parsePointerSegments(payload.path)) {
				return { ok: false, error: `Invalid or forbidden updateDataModel path: ${JSON.stringify(payload.path)}` };
			}
			path = payload.path;
		}

		return {
			ok: true,
			message: {
				...(version ? { version } : {}),
				updateDataModel: {
					surfaceId,
					...(path !== undefined ? { path } : {}),
					value: sanitizeClone(payload.value),
				},
			},
		};
	}

	const payload = raw.deleteSurface;
	if (!isPlainObject(payload)) return { ok: false, error: "\"deleteSurface\" must be an object" };
	const surfaceId = typeof payload.surfaceId === "string" ? payload.surfaceId.trim() : "";
	if (!surfaceId) return { ok: false, error: "deleteSurface requires non-empty \"surfaceId\"" };

	return {
		ok: true,
		message: {
			...(version ? { version } : {}),
			deleteSurface: { surfaceId },
		},
	};
}

/**
 * Parses newline-delimited A2UI v1.0 JSONL messages.
 * Tolerates blank lines and an incomplete trailing JSON line during live streaming.
 */
export function parseA2UIJsonl(source: string): A2UIParseResult {
	const messages: A2UIMessage[] = [];
	const errors: A2UIParseError[] = [];
	if (typeof source !== "string" || !source) return { messages, errors };

	const hasTrailingNewline = source.endsWith("\n") || source.endsWith("\r");
	const lines = source.split(/\r?\n/);

	for (let i = 0; i < lines.length; i++) {
		const trimmed = lines[i].trim();
		if (!trimmed) continue;

		const isTrailingPartialCandidate = i === lines.length - 1 && !hasTrailingNewline && trimmed.startsWith("{");

		let parsed: unknown;
		try {
			parsed = JSON.parse(trimmed);
		} catch (err) {
			if (isTrailingPartialCandidate) continue;
			errors.push({
				line: i + 1,
				message: err instanceof Error ? err.message : String(err),
				raw: trimmed,
			});
			continue;
		}

		const validated = validateA2UIMessage(parsed);
		if (!validated.ok) {
			errors.push({ line: i + 1, message: validated.error, raw: trimmed });
			continue;
		}
		messages.push(validated.message);
	}

	return { messages, errors };
}

/** Serializes A2UI v1.0 messages into newline-delimited JSONL (with trailing newline). */
export function serializeA2UIMessages(messages: ReadonlyArray<A2UIMessage>): string {
	if (!messages.length) return "";
	return (
		messages
			.map((msg) => JSON.stringify(msg.version ? msg : { version: "v1.0", ...msg }))
			.join("\n") + "\n"
	);
}

// ---- Surface State Reducer ---------------------------------------------------------------------

/** Applies a single A2UI v1.0 message immutably to a surface state. */
export function applyA2UIMessage(state: A2UISurfaceState, msg: A2UIMessage): A2UISurfaceState {
	if ("createSurface" in msg) {
		const cs = msg.createSurface;
		return {
			surfaceId: cs.surfaceId,
			catalogId: cs.catalogId,
			rootId: cs.rootId && !UNSAFE_KEYS.has(cs.rootId) ? cs.rootId : "root",
			...(cs.label !== undefined ? { label: cs.label } : {}),
			...(cs.width !== undefined ? { width: cs.width } : {}),
			...(cs.height !== undefined ? { height: cs.height } : {}),
			components: {},
			dataModel: {},
		};
	}

	if ("deleteSurface" in msg) {
		const ds = msg.deleteSurface;
		if (state.surfaceId && ds.surfaceId && state.surfaceId !== ds.surfaceId) return state;
		return {
			...state,
			surfaceId: state.surfaceId || ds.surfaceId,
			components: {},
			dataModel: {},
			deleted: true,
		};
	}

	if (state.deleted) return state;

	if ("updateComponents" in msg) {
		const uc = msg.updateComponents;
		if (state.surfaceId && uc.surfaceId && state.surfaceId !== uc.surfaceId) return state;
		const nextComponents: Record<string, A2UIComponentNode> = { ...state.components };
		for (const node of uc.components) {
			if (!node || typeof node.id !== "string" || !node.id || UNSAFE_KEYS.has(node.id)) continue;
			if (typeof node.component !== "string" || !node.component) continue;
			nextComponents[node.id] = sanitizeClone(node);
		}
		const nextRootId = uc.rootId && !UNSAFE_KEYS.has(uc.rootId) ? uc.rootId : state.rootId || "root";
		return {
			...state,
			surfaceId: state.surfaceId || uc.surfaceId,
			rootId: nextRootId,
			components: nextComponents,
		};
	}

	if ("updateDataModel" in msg) {
		const ud = msg.updateDataModel;
		if (state.surfaceId && ud.surfaceId && state.surfaceId !== ud.surfaceId) return state;
		const pointer = ud.path ?? "/";
		const nextDataModel = setA2UIPointer(state.dataModel, pointer, ud.value);
		return {
			...state,
			surfaceId: state.surfaceId || ud.surfaceId,
			dataModel: nextDataModel,
		};
	}

	return state;
}

/** Reduces a sequence of A2UI v1.0 messages into a single `A2UISurfaceState`. */
export function reduceA2UIMessages(
	messages: ReadonlyArray<A2UIMessage>,
	initial?: A2UISurfaceState,
): A2UISurfaceState {
	let state: A2UISurfaceState = initial
		? {
				...initial,
				components: { ...initial.components },
				dataModel: { ...initial.dataModel },
			}
		: {
				surfaceId: "",
				catalogId: "",
				rootId: "root",
				components: {},
				dataModel: {},
			};
	for (const msg of messages) {
		state = applyA2UIMessage(state, msg);
	}
	return state;
}

// ---- Frame Metadata & Starter Template ---------------------------------------------------------

/** Extracts artboard metadata (`surfaceId`, `catalogId`, `label`, `width`, `height`) from `.a2ui.jsonl` source. */
export function extractA2UIMeta(source: string): A2UIFrameMeta {
	const { messages } = parseA2UIJsonl(source);
	const meta: A2UIFrameMeta = {};
	for (const msg of messages) {
		if ("createSurface" in msg) {
			const cs = msg.createSurface;
			meta.surfaceId = cs.surfaceId;
			meta.catalogId = cs.catalogId;
			if (cs.label !== undefined) meta.label = cs.label;
			if (cs.width !== undefined) meta.width = cs.width;
			if (cs.height !== undefined) meta.height = cs.height;
		} else if (!meta.surfaceId) {
			if ("updateComponents" in msg) meta.surfaceId = msg.updateComponents.surfaceId;
			else if ("updateDataModel" in msg) meta.surfaceId = msg.updateDataModel.surfaceId;
			else if ("deleteSurface" in msg) meta.surfaceId = msg.deleteSurface.surfaceId;
		}
	}
	return meta;
}

/** Produces a clean starter `.a2ui.jsonl` artboard frame. */
export function blankA2UIFrame(opts: BlankA2UIFrameOptions = {}): string {
	const surfaceId = opts.surfaceId?.trim() || "main";
	const catalogId = opts.catalogId?.trim() || "pine-ui";
	const rootId = opts.rootId?.trim() || "root";
	const label = opts.label ?? opts.title ?? "Untitled";
	const width =
		typeof opts.width === "number" && Number.isFinite(opts.width) && opts.width > 0 ? opts.width : 1440;
	const height =
		typeof opts.height === "number" && Number.isFinite(opts.height) && opts.height > 0 ? opts.height : 900;

	const messages: A2UIMessage[] = [
		{
			version: "v1.0",
			createSurface: { surfaceId, catalogId, rootId, label, width, height },
		},
		{
			version: "v1.0",
			updateComponents: {
				surfaceId,
				rootId,
				components: [
					{ id: rootId, component: "Stack", direction: "vertical", gap: 16, padding: 32, children: ["title"] },
					{ id: "title", component: "Text", variant: "heading", text: { path: "/title" } },
				],
			},
		},
		{
			version: "v1.0",
			updateDataModel: {
				surfaceId,
				path: "/",
				value: { title: label },
			},
		},
	];

	return serializeA2UIMessages(messages);
}

// ---- CSS Layer Scoping -------------------------------------------------------------------------

function skipCssWsAndComments(css: string, start: number): number {
	let i = start;
	while (i < css.length) {
		const ch = css[i];
		if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f") {
			i++;
			continue;
		}
		if (ch === "/" && css[i + 1] === "*") {
			const end = css.indexOf("*/", i + 2);
			i = end === -1 ? css.length : end + 2;
			continue;
		}
		break;
	}
	return i;
}

function balanceCatalogCss(css: string): string {
	const stripped = css
		.replace(/^\uFEFF/, "")
		.replace(/^\s*@charset\s+(?:"[^"]*"|'[^']*')\s*;/i, "")
		.replace(/<\/style/gi, "<\\/style");

	let out = "";
	let depth = 0;
	let inComment = false;
	let quote: "'" | '"' | "" = "";

	for (let i = 0; i < stripped.length; i++) {
		const ch = stripped[i];
		const next = stripped[i + 1];

		if (inComment) {
			out += ch;
			if (ch === "*" && next === "/") {
				out += "/";
				i++;
				inComment = false;
			}
			continue;
		}

		if (quote) {
			out += ch;
			if (ch === "\\" && i + 1 < stripped.length) {
				out += next;
				i++;
			} else if (ch === quote) {
				quote = "";
			}
			continue;
		}

		if (ch === "/" && next === "*") {
			out += "/*";
			i++;
			inComment = true;
			continue;
		}

		if (ch === "'" || ch === '"') {
			quote = ch;
			out += ch;
			continue;
		}

		if (ch === "{") {
			depth++;
			out += ch;
			continue;
		}

		if (ch === "}") {
			// Drop unmatched closing braces so catalog CSS cannot break out of its @layer block.
			if (depth > 0) {
				depth--;
				out += ch;
			}
			continue;
		}

		out += ch;
	}

	if (quote) out += quote;
	if (inComment) out += "*/";
	if (depth > 0) out += "}".repeat(depth);

	return out;
}

function isAlreadyWrappedInLayer(css: string, layerName: string): boolean {
	const start = skipCssWsAndComments(css, 0);
	const prefix = `@layer`;
	if (!css.slice(start, start + prefix.length).toLowerCase().startsWith(prefix)) return false;

	let i = skipCssWsAndComments(css, start + prefix.length);
	if (!css.startsWith(layerName, i)) return false;
	i += layerName.length;
	// Ensure exact layer name boundary before whitespace or `{`.
	if (i < css.length && !/[\s{]/.test(css[i])) return false;

	i = skipCssWsAndComments(css, i);
	if (css[i] !== "{") return false;

	let depth = 1;
	let inComment = false;
	let quote: "'" | '"' | "" = "";
	i++;

	while (i < css.length && depth > 0) {
		const ch = css[i];
		const next = css[i + 1];

		if (inComment) {
			if (ch === "*" && next === "/") {
				inComment = false;
				i += 2;
				continue;
			}
			i++;
			continue;
		}

		if (quote) {
			if (ch === "\\" && i + 1 < css.length) {
				i += 2;
				continue;
			}
			if (ch === quote) quote = "";
			i++;
			continue;
		}

		if (ch === "/" && next === "*") {
			inComment = true;
			i += 2;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			i++;
			continue;
		}
		if (ch === "{") depth++;
		else if (ch === "}") depth--;
		i++;
	}

	if (depth !== 0) return false;
	return skipCssWsAndComments(css, i) === css.length;
}

/** Wraps catalog CSS safely in `@layer a2ui-catalog-<slug>` (idempotent, breakout-safe). */
export function scopeCatalogCss(css: string, slug: string): string {
	const safeSlug = cleanCatalogSlug(slug);
	if (!safeSlug) throw new Error(`Invalid catalog slug: ${JSON.stringify(slug)}`);
	if (typeof css !== "string" || !css.trim()) return "";

	const balanced = balanceCatalogCss(css).trim();
	if (!balanced) return "";

	const layerName = `a2ui-catalog-${safeSlug}`;
	if (isAlreadyWrappedInLayer(balanced, layerName)) return balanced;
	return `@layer ${layerName} {\n${balanced}\n}`;
}
