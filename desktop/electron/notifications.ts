// Desktop notification formatting, sanitization, platform adaptation, and lifecycle tracking.
// Pure TypeScript with no Electron or DOM runtime dependency so main, preload, renderer, and tests can share it.

/** An action button shown on an OS notification (plain approvals only). */
export interface NotifyAction {
	/** Short button label shown in the OS notification. */
	label: string;
	/** Decision sent to the daemon when clicked. */
	allow: boolean;
	/** Remember the approval for this conversation ("Always here"). */
	always?: boolean;
}

/** Optional metadata passed alongside a notification title and body. */
export interface NotifyOptions {
	/** Secondary line: native subtitle on macOS, folded onto the first body line on Windows/Linux. */
	subtitle?: string;
	/** Stable identifier (e.g. "approval:<id>") for deduplication and dismissal once resolved. */
	id?: string;
	/** Conversation/group identifier for Notification Center / Action Center grouping. */
	groupId?: string;
	/** Safety warning kept visible on every platform (e.g. "Critical", "After outside content"). */
	warning?: string;
	/** Daemon approval id when the notification belongs to a pending approval request. */
	approvalId?: string;
	/** Action buttons for plain approvals. Ignored unless the approval is pending on the daemon. */
	actions?: NotifyAction[];
}

/** Minimal approval shape needed to format a notification. */
export interface ApprovalNotificationInput {
	id: string;
	agent: string;
	tool: string;
	summary: string;
	details?: { headline?: string; code?: string };
	why?: string;
	critical?: boolean;
	tainted?: boolean;
	remember?: string;
	holds?: string;
	inputs?: Array<{ name: string; label?: string; secret?: boolean }>;
	choices?: string[];
}

/** Formatted notification ready for `bridge.notify(title, body, tab, options)`. */
export interface FormattedNotification {
	title: string;
	body: string;
	options: NotifyOptions;
}

/** Subset of Electron's NotificationConstructorOptions that our pure builder produces. */
export interface NativeNotificationSpec {
	title: string;
	subtitle?: string;
	body: string;
	silent: boolean;
	id?: string;
	groupId?: string;
	urgency?: "normal" | "critical" | "low";
	actions?: Array<{ type: "button"; text: string }>;
}

/** Minimal interface matching Electron's `Notification` instance so `NotificationCenter` is testable without Electron. */
export interface NativeNotificationLike {
	on(event: "click", listener: () => void): unknown;
	on(event: "action", listener: (details: { actionIndex?: number } | unknown, actionIndex?: number) => void): unknown;
	on(event: "close", listener: () => void): unknown;
	on(event: "failed", listener: () => void): unknown;
	show(): void;
	close(): void;
}

// Control characters (C0/C1) and Unicode bidi/directionality marks that could spoof notification text.
const BIDI_OR_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C]/g;

/** Strips control and bidi characters, collapses whitespace to one line, and truncates cleanly. */
export function cleanText(raw: string, max: number): string {
	const cleaned = String(raw ?? "")
		.replace(BIDI_OR_CONTROL, "")
		.replace(/\s+/g, " ")
		.trim();
	if (max <= 0) return "";
	if (cleaned.length <= max) return cleaned;
	if (max === 1) return "…";
	return `${cleaned.slice(0, max - 1).trimEnd()}…`;
}

/** Turns markdown prose into a short, readable plain-text notification snippet. */
export function plainSnippet(markdown: string, max = 200): string {
	let text = String(markdown ?? "");
	if (!text.trim()) return "";
	// Fold <details> blocks down to their <summary> text (or drop if none).
	text = text.replace(/<details\b[^>]*>\s*(?:<summary\b[^>]*>([\s\S]*?)<\/summary>)?[\s\S]*?<\/details>/gi, (_m, summary) => (summary ? ` ${summary} ` : " "));
	// Check whether prose exists outside fenced code blocks.
	const fenceRe = /(^|\n)[ \t]*(?:```|~~~)[^\n]*\n([\s\S]*?)\n?[ \t]*(?:```|~~~)[ \t]*(?=\n|$)/g;
	const withoutFences = text.replace(fenceRe, " ").trim();
	if (withoutFences) {
		text = text.replace(fenceRe, " [code] ");
	} else {
		// Entire message is a code block: surface its contents instead of "[code]".
		text = text.replace(fenceRe, (_m, _lead, body) => ` ${String(body ?? "")} `);
	}
	// Markdown images -> alt text; markdown links -> link label.
	text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
	text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
	// Strip HTML tags left behind.
	text = text.replace(/<[^>]+>/g, " ");
	// Strip block prefixes per line (headings, blockquotes, list markers, rules).
	text = text
		.split(/\r?\n/)
		.map((line) =>
			line
				.replace(/^\s*[-*_]{3,}\s*$/, "")
				.replace(/^\s*#{1,6}\s+/, "")
				.replace(/^\s*>\s?/, "")
				.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""),
		)
		.join(" ");
	// Strip inline code and emphasis markers.
	text = text
		.replace(/`([^`]+)`/g, "$1")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/__([^_]+)__/g, "$1")
		.replace(/~~([^~]+)~~/g, "$1")
		.replace(/\*([^*\n]+)\*/g, "$1");
	return cleanText(text, max);
}

const SUMMARY_FIELDS = ["command", "path", "url", "query", "source", "name", "text", "prompt", "target", "file", "action"] as const;

/** Extracts a concise, human-readable summary from a daemon approval's `summary` field. */
export function approvalSummaryText(summary: string, tool?: string, max = 180): string {
	const lines = String(summary ?? "")
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	if (!lines.length) return "";
	const first = lines[0];
	const second = lines[1];
	if (second) {
		const note = /^(?:reason|note):\s*([\s\S]+)$/i.exec(second);
		if (note) return cleanText(`${first} — ${note[1]}`, max);
		// When line 1 is only the bare tool name (no subject), pull a readable hint from line 2.
		if (tool && first === tool) {
			if (second.startsWith("{")) {
				try {
					const parsed = JSON.parse(second) as Record<string, unknown>;
					if (parsed && typeof parsed === "object") {
						for (const key of SUMMARY_FIELDS) {
							const v = parsed[key];
							if (typeof v === "string" && v.trim()) return cleanText(`${first}: ${v}`, max);
						}
					}
				} catch {
					// Fall through to raw second line.
				}
			}
			return cleanText(`${first}: ${second}`, max);
		}
	}
	return cleanText(first, max);
}

/** Builds notification text and optional actions for an approval request or sign-in choice. */
export function formatApprovalNotification(req: ApprovalNotificationInput, contextTitle?: string): FormattedNotification {
	const agent = cleanText(req.agent, 40) || "Pine";
	const ctx = contextTitle ? cleanText(contextTitle, 48) : undefined;
	const structured = req.details?.headline ? (req.tool === "bash" && req.details.code ? cleanText(`bash: ${req.details.code}`, 180) : cleanText(req.details.headline, 180)) : "";
	const summary = structured || approvalSummaryText(req.summary, req.tool, 180);
	const id = `approval:${req.id}`;

	// Sign-in choice card: answered by picking an option in Pine.
	if (req.choices?.length) {
		return {
			title: `${agent} · Question`,
			body: summary || "Pick an option in Pine.",
			options: { id, approvalId: req.id, ...(ctx ? { subtitle: ctx } : {}) },
		};
	}

	// Approvals requiring typed values (secrets/tokens) or starting an interactive sign-in flow must open Pine.
	if (req.inputs?.length || req.tool === "sign_in") {
		return {
			title: `${agent} · Approval needed`,
			body: summary || "Open Pine to continue.",
			options: { id, approvalId: req.id, ...(ctx ? { subtitle: ctx } : {}) },
		};
	}

	const warning = req.critical && req.tainted ? "Critical · After outside content" : req.critical ? "Critical" : req.tainted ? "After outside content" : undefined;
	const subtitle = [warning, ctx].filter(Boolean).join(" · ") || undefined;
	const actions: NotifyAction[] = [{ label: req.holds ? "Allow" : "Allow once", allow: true }];
	// Never offer "Always here" directly on a toast for critical or tainted requests.
	if (req.remember && !req.critical && !req.tainted) actions.push({ label: "Always here", allow: true, always: true });
	actions.push({ label: "Deny", allow: false });

	return {
		title: req.critical ? `${agent} · Critical approval` : `${agent} · Approval needed`,
		body: summary || `${cleanText(req.tool, 40) || "Action"} needs your approval.`,
		options: {
			id,
			approvalId: req.id,
			...(subtitle ? { subtitle } : {}),
			...(warning ? { warning } : {}),
			actions,
		},
	};
}

/** Builds notification text for an agent's `question` tool call. */
export function formatQuestionNotification(agent: string, q: { header?: string; question?: string }, contextTitle?: string): FormattedNotification {
	const who = cleanText(agent, 40) || "Pine";
	const header = q.header ? cleanText(q.header, 24) : "";
	const ctx = contextTitle ? cleanText(contextTitle, 48) : undefined;
	return {
		title: header ? `${who} asks · ${header}` : `${who} asks`,
		body: plainSnippet(q.question ?? "", 200) || "Has a question for you.",
		options: ctx ? { subtitle: ctx } : {},
	};
}

/** Builds notification text when an agent finishes a turn or stops with an error. */
export function formatDoneNotification(agent: string, status: string, text?: string, error?: string, contextTitle?: string): FormattedNotification {
	const who = cleanText(agent, 40) || "Pine";
	const ctx = contextTitle ? cleanText(contextTitle, 48) : undefined;
	if (status === "done") {
		return {
			title: `${who} is done`,
			body: plainSnippet(text ?? "", 200) || "Finished working.",
			options: ctx ? { subtitle: ctx } : {},
		};
	}
	return {
		title: `${who} stopped with an error`,
		body: cleanText(error ?? "", 200) || "Stopped with an error.",
		options: ctx ? { subtitle: ctx } : {},
	};
}

/** Sanitizes and validates action buttons coming across IPC. */
export function sanitizeActions(raw: unknown): NotifyAction[] {
	if (!Array.isArray(raw)) return [];
	const out: NotifyAction[] = [];
	for (const item of raw) {
		if (!item || typeof item !== "object") continue;
		const rec = item as Record<string, unknown>;
		if (typeof rec.label !== "string" || typeof rec.allow !== "boolean") continue;
		const label = cleanText(rec.label, 32);
		if (!label) continue;
		out.push({ label, allow: rec.allow, ...(rec.always === true ? { always: true } : {}) });
		if (out.length >= 3) break;
	}
	return out;
}

/** Converts formatted notification fields into sanitized platform-appropriate Electron Notification options. */
export function buildNativeNotification(
	title: string,
	body: string,
	options: NotifyOptions | undefined,
	platform: string,
): { spec: NativeNotificationSpec; actions: NotifyAction[]; id?: string } {
	const cleanTitle = cleanText(title, 80) || "Pine";
	const cleanBody = cleanText(body, 220);
	const cleanSub = options?.subtitle ? cleanText(options.subtitle, 80) : "";
	const cleanWarn = options?.warning ? cleanText(options.warning, 60) : "";
	const id = typeof options?.id === "string" ? cleanText(options.id, 120) || undefined : undefined;
	const groupId = typeof options?.groupId === "string" ? cleanText(options.groupId, 120) || undefined : undefined;
	const actions = sanitizeActions(options?.actions);

	const spec: NativeNotificationSpec = {
		title: cleanTitle,
		body: cleanBody,
		silent: false,
	};

	if (platform === "darwin") {
		if (cleanSub) spec.subtitle = cleanSub;
		if (id) spec.id = id;
		if (groupId) spec.groupId = groupId;
	} else {
		// Windows and Linux ignore Electron's `subtitle`, so fold it cleanly onto the first line of `body`.
		const head = cleanSub || cleanWarn;
		if (head) spec.body = cleanBody ? `${head}\n${cleanBody}` : head;
		if (platform === "win32") {
			if (id) spec.id = id;
			if (groupId) spec.groupId = groupId;
		} else if (platform === "linux") {
			spec.urgency = "normal";
		}
	}

	if (actions.length) spec.actions = actions.map((a) => ({ type: "button", text: a.label }));
	return { spec, actions, id };
}

interface TrackedEntry<N extends NativeNotificationLike> {
	key: string;
	id?: string;
	envKey: string;
	windowId: string;
	tab?: string;
	approvalId?: string;
	actions: NotifyAction[];
	n: N;
	createdAt: number;
}

export interface NotificationShowRequest {
	envKey: string;
	windowId: string;
	title: string;
	body: string;
	tab?: string;
	options?: NotifyOptions;
	/** Called when the user clicks the notification body. */
	onClick: () => void;
	/** Called when the user clicks an action button on an approval notification. */
	onAction?: (approvalId: string, action: NotifyAction) => void;
}

export interface NotificationCenterDeps<N extends NativeNotificationLike> {
	platform: string;
	isSupported: () => boolean;
	isEnabled: () => boolean;
	/** True whenever the user is currently in the app (any window is visible and focused). */
	isAppFocused: () => boolean;
	/** Whether an approval id is currently pending on the given environment. */
	isApprovalPending: (envKey: string, approvalId: string) => boolean;
	create: (spec: NativeNotificationSpec) => N;
	/** Optional macOS `Notification.remove(id)` hook to clear delivered Notification Center banners. */
	removeDelivered?: (id: string) => void;
	now?: () => number;
}

const DEDUPE_MS = 2_000;
const MAX_LIVE = 50;

/**
 * Tracks live OS notifications in the main process:
 * - suppresses all OS notifications while the user is in the app (`isAppFocused()`),
 * - deduplicates bursts across multiple windows viewing the same environment,
 * - keeps live references so Electron does not garbage-collect instances before click/action events fire,
 * - routes approval action buttons directly to the daemon without stealing focus,
 * - auto-dismisses notifications when an approval is decided elsewhere or the user returns to the window.
 */
export class NotificationCenter<N extends NativeNotificationLike> {
	private live = new Map<string, TrackedEntry<N>>();
	private recent = new Map<string, number>();
	private seq = 0;
	private deps: NotificationCenterDeps<N>;

	constructor(deps: NotificationCenterDeps<N>) {
		this.deps = deps;
	}

	show(req: NotificationShowRequest): boolean {
		if (!this.deps.isEnabled() || !this.deps.isSupported()) return false;
		if (this.deps.isAppFocused()) return false;

		const rawOpts = req.options ?? {};
		const approvalId = typeof rawOpts.approvalId === "string" && rawOpts.approvalId.trim() ? rawOpts.approvalId.trim() : undefined;
		// Only attach action buttons when the approval id is actually pending on this environment.
		const safeOptions: NotifyOptions = {
			...rawOpts,
			...(approvalId ? { approvalId } : { approvalId: undefined }),
			actions: approvalId && this.deps.isApprovalPending(req.envKey, approvalId) ? rawOpts.actions : undefined,
		};

		const { spec, actions, id } = buildNativeNotification(req.title, req.body, safeOptions, this.deps.platform);
		const now = (this.deps.now ?? Date.now)();
		const dedupeKey = id ? `${req.envKey}|id:${id}` : `${req.envKey}|${req.tab ?? ""}|${spec.title}|${spec.body}`;
		const last = this.recent.get(dedupeKey);
		if (last !== undefined && now - last < DEDUPE_MS) return false;
		this.recent.set(dedupeKey, now);
		if (this.recent.size > 100) {
			for (const [k, ts] of this.recent) if (now - ts > 10_000) this.recent.delete(k);
		}

		const key = id ? `${req.envKey}|${id}` : `n:${++this.seq}`;
		const existing = this.live.get(key);
		if (existing) this.closeEntry(existing);

		const n = this.deps.create(spec);
		const entry: TrackedEntry<N> = {
			key,
			id,
			envKey: req.envKey,
			windowId: req.windowId,
			tab: req.tab,
			approvalId,
			actions,
			n,
			createdAt: now,
		};
		this.live.set(key, entry);
		this.trimLive();

		n.on("click", () => {
			if (this.live.get(key) === entry) this.live.delete(key);
			req.onClick();
		});
		n.on("action", (details, legacyIndex) => {
			if (this.live.get(key) === entry) this.live.delete(key);
			const idx = typeof (details as { actionIndex?: unknown })?.actionIndex === "number" ? (details as { actionIndex: number }).actionIndex : typeof legacyIndex === "number" ? legacyIndex : -1;
			const picked = actions[idx];
			if (picked && approvalId) req.onAction?.(approvalId, picked);
			try {
				n.close();
			} catch {
				// Already closed by the OS.
			}
		});
		n.on("close", () => {
			if (this.live.get(key) === entry) this.live.delete(key);
		});
		n.on("failed", () => {
			if (this.live.get(key) === entry) this.live.delete(key);
		});

		n.show();
		return true;
	}

	/** Dismisses any live notification for a resolved approval (decided elsewhere or timed out). */
	dismissApproval(envKey: string, approvalId: string): void {
		const expectedId = `approval:${approvalId}`;
		for (const entry of [...this.live.values()]) {
			if (entry.envKey === envKey && (entry.approvalId === approvalId || entry.id === expectedId)) {
				this.closeEntry(entry);
			}
		}
		// Also ask macOS Notification Center to drop it even if it aged out of our in-memory map.
		this.deps.removeDelivered?.(expectedId);
	}

	/** Dismisses live notifications associated with a window that just came to the front or closed. */
	dismissWindow(windowId: string, envKey?: string, tabKeys?: ReadonlySet<string>): void {
		for (const entry of [...this.live.values()]) {
			if (entry.windowId === windowId || (envKey !== undefined && entry.envKey === envKey && entry.tab && tabKeys?.has(entry.tab))) {
				this.closeEntry(entry);
			}
		}
	}

	/** Dismisses every tracked notification (app quit). */
	dismissAll(): void {
		for (const entry of [...this.live.values()]) this.closeEntry(entry);
	}

	/** Number of currently tracked live notifications (for tests). */
	get size(): number {
		return this.live.size;
	}

	private closeEntry(entry: TrackedEntry<N>): void {
		if (this.live.get(entry.key) === entry) this.live.delete(entry.key);
		try {
			entry.n.close();
		} catch {
			// Ignore OS errors when already dismissed.
		}
		if (entry.id) {
			try {
				this.deps.removeDelivered?.(entry.id);
			} catch {
				// Ignore.
			}
		}
	}

	private trimLive(): void {
		while (this.live.size > MAX_LIVE) {
			const oldest = this.live.keys().next().value;
			if (oldest === undefined) break;
			this.live.delete(oldest);
		}
	}
}
