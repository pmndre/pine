// Data sanitization and IPC validation invariants for window state (electron/window-layout.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	cleanBounds,
	cleanNewWindowOptions,
	cleanTabDrag,
	cleanTabDragEnd,
	cleanTabs,
	cleanWindowLayout,
	cleanWindows,
	MAX_WINDOWS,
} from "../electron/window-layout.ts";

test("cleanBounds validates dimensions, rounds finite numbers, and drops invalid coordinates", () => {
	assert.equal(cleanBounds(null), undefined);
	assert.equal(cleanBounds("nope"), undefined);
	assert.equal(cleanBounds({ width: 300, height: 400 }), undefined);
	assert.equal(cleanBounds({ width: 400, height: 200 }), undefined);
	assert.equal(cleanBounds({ width: Number.NaN, height: 500 }), undefined);
	assert.deepEqual(cleanBounds({ width: 1280.4, height: 820.6 }), { width: 1280, height: 821 });
	assert.deepEqual(cleanBounds({ x: -120.4, y: 40.6, width: 800, height: 600 }), { x: -120, y: 41, width: 800, height: 600 });
	assert.deepEqual(cleanBounds({ x: "bad", y: Number.POSITIVE_INFINITY, width: 500, height: 400 }), { width: 500, height: 400 });
});

test("cleanTabs drops invalid entries, deduplicates by agent:session, and caps at 50", () => {
	assert.deepEqual(cleanTabs(null), []);
	assert.deepEqual(
		cleanTabs([
			null,
			{ agent: "", session: "main" },
			{ agent: "main", session: "" },
			{ agent: "main", session: "main" },
			{ agent: "main", session: "main" },
			{ agent: "scout", session: "s1" },
		]),
		[
			{ agent: "main", session: "main" },
			{ agent: "scout", session: "s1" },
		],
	);
	const many = Array.from({ length: 60 }, (_, i) => ({ agent: "a", session: `s${i}` }));
	assert.equal(cleanTabs(many).length, 50);
});

test("cleanWindowLayout sanitizes defaults, clamps active index, filters bad fields, and validates dock trees", () => {
	assert.equal(cleanWindowLayout(null), undefined);
	assert.equal(cleanWindowLayout({ tabs: [{ agent: "a", session: "b" }], active: -3 })?.active, 0);
	assert.equal(cleanWindowLayout({ tabs: [{ agent: "a", session: "b" }], active: 99 })?.active, 0);
	assert.equal(cleanWindowLayout({ tabs: [{ agent: "a", session: "b" }], active: 1.5 })?.active, 0);

	const cleaned = cleanWindowLayout({
		host: "box",
		tabs: [{ agent: "main", session: "main" }, { agent: "scout", session: "main" }],
		active: 99,
		order: ["view", "invalid", "code", "view"],
		widths: { sidebar: 260, code: 10 },
		folded: ["g1", "", "g1", "x".repeat(401), "g2"],
		dock: {
			kind: "split",
			dir: "row",
			sizes: [3, 1, "x"],
			children: [
				{ kind: "group", items: [{ agent: "main", session: "main" }, { agent: "", session: "x" }, "terminal", { agent: "scout", session: "s1" }], front: 2 },
				{ kind: "group", items: ["code"] },
				{ kind: "nonsense" },
			],
		},
	});
	assert.equal(cleaned?.active, 1);
	assert.deepEqual(cleaned?.order, ["view", "code"]);
	assert.deepEqual(cleaned?.widths, { sidebar: 260 });
	assert.deepEqual(cleaned?.folded, ["g1", "g2"]);
	assert.deepEqual(cleaned?.dock, {
		kind: "split",
		dir: "row",
		sizes: [0.75, 0.25],
		children: [
			{ kind: "group", items: [{ agent: "main", session: "main" }, { agent: "scout", session: "s1" }] },
			{ kind: "group", items: ["code"] },
		],
	});
	assert.equal(cleanWindowLayout({ tabs: [], dock: { kind: "split", dir: "row", sizes: [], children: [] } })?.dock, undefined);
	assert.equal(cleanWindowLayout({ tabs: [], dock: "row" })?.dock, undefined);
});

test("cleanWindows falls back unknown hosts to local and enforces the window cap", () => {
	assert.deepEqual(cleanWindows("not-an-array", []), []);
	const cleaned = cleanWindows(
		[
			null,
			{ host: "known-box", bounds: { x: 10, y: 20, width: 1000, height: 700 }, layout: { host: "known-box", tabs: [{ agent: "main", session: "main" }], active: 0 } },
			{ host: "removed-box", bounds: { x: 50, y: 60, width: 900, height: 600 }, layout: { host: "removed-box", tabs: [{ agent: "remote", session: "s1" }], active: 0, noTab: true } },
		],
		["known-box"],
	);
	assert.equal(cleaned.length, 2);
	assert.equal(cleaned[0].host, "known-box");
	assert.deepEqual(cleaned[0].layout?.tabs, [{ agent: "main", session: "main" }]);
	assert.equal(cleaned[1].host, undefined);
	assert.equal(cleaned[1].layout?.host, undefined);
	assert.deepEqual(cleaned[1].layout?.tabs, []);
	assert.equal(cleaned[1].layout?.noTab, false);

	const many = Array.from({ length: MAX_WINDOWS + 5 }, (_, i) => ({ bounds: { x: i * 10, y: i * 10, width: 800, height: 600 } }));
	assert.equal(cleanWindows(many, []).length, MAX_WINDOWS);
});

test("cleanNewWindowOptions, cleanTabDrag, and cleanTabDragEnd sanitize IPC payloads", () => {
	assert.equal(cleanNewWindowOptions(undefined), undefined);
	assert.equal(cleanNewWindowOptions({}), undefined);
	assert.equal(cleanNewWindowOptions({ host: "" }), undefined);
	assert.equal(cleanNewWindowOptions({ tab: { agent: "", session: "s1" } }), undefined);
	assert.deepEqual(cleanNewWindowOptions({ host: "box", tab: { agent: "main", session: "s1" }, moveFrom: true }), {
		host: "box",
		tab: { agent: "main", session: "s1" },
		moveFrom: true,
	});

	const attachments = Array.from({ length: 60 }, (_, i) => ({ name: `f${i}.txt`, size: i + 1, data: "abc" }));
	const quotes = [
		{ id: 1, tab: "main:main", text: "ok", source: { task: 4, part: "answer" as const } },
		{ id: 2, tab: "main:main", text: "bad", source: { task: 0, part: "answer" as const } },
		...Array.from({ length: 25 }, (_, i) => ({ id: i + 10, tab: "main:main", text: `q${i}`, source: { task: i + 1, part: "prompt" as const } })),
	];
	const res = cleanNewWindowOptions({ draft: { draft: "hello", attachments: [{ name: "bad", size: -1, data: "x" }, ...attachments], quotes } });
	assert.equal(res?.draft?.attachments.length, 50);
	assert.equal(res?.draft?.quotes?.length, 20);
	assert.ok(!res?.draft?.quotes?.some((q) => q.text === "bad"));
	assert.equal(cleanNewWindowOptions({ draft: { draft: 42, attachments: [] } }), undefined);

	assert.equal(cleanTabDrag(null), undefined);
	assert.equal(cleanTabDrag({ tab: { agent: "", session: "s" } }), undefined);
	assert.deepEqual(cleanTabDrag({ tab: { agent: "scout", session: "s1", extra: 1 }, draft: { draft: 5 } }), { tab: { agent: "scout", session: "s1" } });
	assert.deepEqual(cleanTabDragEnd({ outside: "yes", alone: 1 }), { outside: false, alone: false });
	assert.deepEqual(cleanTabDragEnd({ outside: true, alone: true, x: 10.6, y: -4 }), { outside: true, alone: true, x: 11, y: -4 });
	assert.deepEqual(cleanTabDragEnd({ outside: true, x: Infinity, y: 1 }), { outside: true, alone: false });
});
