// Pure unit tests for desktop notification formatting, sanitization, platform adaptation, and lifecycle tracking.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	approvalSummaryText,
	buildNativeNotification,
	cleanText,
	formatApprovalNotification,
	formatDoneNotification,
	formatQuestionNotification,
	NotificationCenter,
	type NativeNotificationLike,
	type NativeNotificationSpec,
} from "../electron/notifications.ts";

class FakeNotification implements NativeNotificationLike {
	readonly spec: NativeNotificationSpec;
	shown = 0;
	closed = 0;
	private listeners = new Map<string, Array<(...args: unknown[]) => void>>();

	constructor(spec: NativeNotificationSpec) {
		this.spec = spec;
	}

	on(event: string, listener: (...args: any[]) => void): this {
		const list = this.listeners.get(event) ?? [];
		list.push(listener);
		this.listeners.set(event, list);
		return this;
	}

	show(): void {
		this.shown++;
	}

	close(): void {
		this.closed++;
	}

	emit(event: string, ...args: unknown[]): void {
		for (const fn of [...(this.listeners.get(event) ?? [])]) fn(...args);
	}
}

test("cleanText strips control and bidi spoofing characters and truncates", () => {
	assert.equal(cleanText("hello\u202E\u0007\n\tworld\u2066!", 50), "hello world!");
	assert.equal(cleanText("abcdefghij", 6), "abcde…");
});

test("approvalSummaryText extracts readable action lines without raw JSON noise", () => {
	assert.equal(approvalSummaryText('bash: npm test\n{"command":"npm test"}', "bash"), "bash: npm test");
	assert.equal(approvalSummaryText("read /Users/dev/app\nreason: inspect package.json", "request_access"), "read /Users/dev/app — inspect package.json");
	assert.equal(approvalSummaryText('mcp__web__search\n{"query":"electron notifications"}', "mcp__web__search"), "mcp__web__search: electron notifications");
});

test("formatApprovalNotification attaches actions only to plain approvals and never Always here when critical or tainted", () => {
	const plain = formatApprovalNotification({ id: "a1", agent: "dev", tool: "bash", summary: 'bash: npm test\n{"command":"npm test"}', remember: "bash" }, "Fix tests");
	assert.ok(plain.body.includes("npm test"));
	assert.equal(plain.options.approvalId, "a1");
	assert.equal(plain.options.actions?.length, 3);
	assert.deepEqual(
		plain.options.actions?.map((a) => ({ allow: a.allow, always: a.always === true })),
		[
			{ allow: true, always: false },
			{ allow: true, always: true },
			{ allow: false, always: false },
		],
	);

	const critical = formatApprovalNotification({ id: "a2", agent: "dev", tool: "bash", summary: "bash: rm -rf ./tmp", remember: "bash", critical: true });
	assert.ok(critical.options.warning);
	assert.equal(critical.options.actions?.length, 2);
	assert.ok(critical.options.actions?.every((a) => !a.always), "critical approval must not offer Always here");

	const tainted = formatApprovalNotification({ id: "a3", agent: "dev", tool: "send", summary: "send: telegram", remember: "send", tainted: true });
	assert.ok(tainted.options.warning);
	assert.equal(tainted.options.actions?.length, 2);
	assert.ok(tainted.options.actions?.every((a) => !a.always), "tainted approval must not offer Always here");

	const withInputs = formatApprovalNotification({ id: "a4", agent: "main", tool: "add_source", summary: "add telegram source", inputs: [{ name: "TOKEN", secret: true }] });
	assert.equal(withInputs.options.actions, undefined);

	const withChoices = formatApprovalNotification({ id: "a5", agent: "main", tool: "sign_in", summary: "Pick a login method", choices: ["Key", "Browser"] });
	assert.equal(withChoices.options.actions, undefined);

	const signIn = formatApprovalNotification({ id: "a6", agent: "main", tool: "sign_in", summary: "sign in to anthropic" });
	assert.equal(signIn.options.actions, undefined);
});

test("formatDoneNotification and formatQuestionNotification turn markdown into plain previews", () => {
	const done = formatDoneNotification("dev", "done", "## Done\nUpdated [main.ts](file:///main.ts) with **actionable** alerts.\n```ts\nconst x = 1;\n```", undefined, "Notifications");
	assert.ok(done.body.includes("Updated main.ts with actionable alerts."));
	assert.ok(!done.body.includes("**"));
	assert.ok(!done.body.includes("file:///"));
	assert.equal(done.options.subtitle, "Notifications");

	const failed = formatDoneNotification("dev", "failed", undefined, "Rate limit exceeded\nretry in 30s");
	assert.ok(failed.body.includes("Rate limit exceeded retry in 30s"));

	const q = formatQuestionNotification("dev", { header: "Database", question: "Use **SQLite** or Postgres?" }, "Backend");
	assert.ok(q.title.includes("Database"));
	assert.equal(q.body, "Use SQLite or Postgres?");
	assert.equal(q.options.subtitle, "Backend");
});

test("buildNativeNotification adapts subtitle and warnings across macOS, Windows, and Linux", () => {
	const req = formatApprovalNotification({ id: "a9", agent: "dev", tool: "send", summary: "send: telegram", tainted: true }, "Inbox");

	const mac = buildNativeNotification(req.title, req.body, req.options, "darwin");
	assert.ok(mac.spec.subtitle?.includes("Inbox"));
	assert.equal(mac.spec.id, "approval:a9");
	assert.equal(mac.spec.actions?.length, 2);

	const win = buildNativeNotification(req.title, req.body, req.options, "win32");
	assert.equal(win.spec.subtitle, undefined);
	assert.ok(win.spec.body.includes("After outside content"));
	assert.ok(win.spec.body.includes("send: telegram"));
	assert.equal(win.spec.id, "approval:a9");

	const linux = buildNativeNotification(req.title, req.body, req.options, "linux");
	assert.equal(linux.spec.subtitle, undefined);
	assert.ok(linux.spec.body.includes("After outside content"));
	assert.equal(linux.spec.urgency, "normal");
});

test("NotificationCenter suppresses while app is focused, routes approval actions without focusing, and auto-dismisses", () => {
	let focused = true;
	let enabled = true;
	let clock = 1_000;
	const pending = new Set<string>(["ap-1"]);
	const made: FakeNotification[] = [];
	const removed: string[] = [];

	const center = new NotificationCenter<FakeNotification>({
		platform: "darwin",
		isSupported: () => true,
		isEnabled: () => enabled,
		isAppFocused: () => focused,
		isApprovalPending: (_env, id) => pending.has(id),
		create: (spec) => {
			const n = new FakeNotification(spec);
			made.push(n);
			return n;
		},
		removeDelivered: (id) => removed.push(id),
		now: () => clock,
	});

	// While any Pine window is focused, nothing is shown.
	const ap = formatApprovalNotification({ id: "ap-1", agent: "dev", tool: "bash", summary: "bash: npm test", remember: "bash" });
	assert.equal(center.show({ envKey: "", windowId: "w1", title: ap.title, body: ap.body, tab: "dev:main", options: ap.options, onClick: () => {} }), false);
	assert.equal(made.length, 0);

	// User switches away from Pine: notification appears with actions.
	focused = false;
	const clicks: string[] = [];
	const actions: Array<{ id: string; allow: boolean; always?: boolean }> = [];
	assert.equal(
		center.show({
			envKey: "",
			windowId: "w1",
			title: ap.title,
			body: ap.body,
			tab: "dev:main",
			options: ap.options,
			onClick: () => clicks.push("ap-1"),
			onAction: (id, act) => actions.push({ id, allow: act.allow, always: act.always }),
		}),
		true,
	);
	assert.equal(made.length, 1);
	assert.equal(made[0].shown, 1);
	assert.equal(made[0].spec.actions?.length, 3);

	// Duplicate from another window on the same environment within 2s is suppressed.
	assert.equal(center.show({ envKey: "", windowId: "w2", title: ap.title, body: ap.body, tab: "dev:main", options: ap.options, onClick: () => {} }), false);
	assert.equal(made.length, 1);

	// Clicking "Always here" (actionIndex 1) decides without triggering onClick.
	made[0].emit("action", { actionIndex: 1 }, 1);
	assert.deepEqual(actions, [{ id: "ap-1", allow: true, always: true }]);
	assert.equal(clicks.length, 0);
	assert.equal(made[0].closed, 1);
	assert.equal(center.size, 0);

	// Stale approval id (not pending on daemon) never gets action buttons.
	const stale = formatApprovalNotification({ id: "ap-stale", agent: "dev", tool: "bash", summary: "bash: ls" });
	assert.equal(center.show({ envKey: "", windowId: "w1", title: stale.title, body: stale.body, tab: "dev:main", options: stale.options, onClick: () => clicks.push("stale") }), true);
	assert.equal(made[1].spec.actions, undefined);

	// Auto-dismiss when decided elsewhere.
	pending.add("ap-2");
	const ap2 = formatApprovalNotification({ id: "ap-2", agent: "dev", tool: "bash", summary: "bash: pwd" });
	assert.equal(center.show({ envKey: "", windowId: "w1", title: ap2.title, body: ap2.body, tab: "dev:main", options: ap2.options, onClick: () => {} }), true);
	center.dismissApproval("", "ap-2");
	assert.equal(made[2].closed, 1);
	assert.ok(removed.includes("approval:ap-2"));

	// Window focus dismisses remaining notifications for that window/tab.
	clock += 5_000;
	const done = formatDoneNotification("dev", "done", "All green.");
	assert.equal(center.show({ envKey: "", windowId: "w1", title: done.title, body: done.body, tab: "dev:main", options: done.options, onClick: () => {} }), true);
	assert.ok(center.size > 0);
	center.dismissWindow("w1", "", new Set(["dev:main"]));
	assert.equal(center.size, 0);

	// Disabled preference suppresses everything.
	enabled = false;
	clock += 5_000;
	assert.equal(center.show({ envKey: "", windowId: "w1", title: done.title, body: done.body, tab: "dev:main", options: done.options, onClick: () => {} }), false);
});
