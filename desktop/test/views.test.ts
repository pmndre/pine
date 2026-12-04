// Smoke test for pine's bundled canvas views (examples/home/views/{office,workshop,overview}.ts):
// each loads via `pine/view` and handles empty and active ViewState + draw() on a stub canvas without throwing.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { viewStateOf } from "../src/view-state.ts";
import { World } from "../src/view-world.ts";

registerHooks({
	resolve: (spec, ctx, next) => (spec === "pine/view" ? { url: pathToFileURL(path.resolve(import.meta.dirname, "../../src/view-kit.ts")).href, shortCircuit: true } : next(spec, ctx)),
});

const officeMod = await import("../../examples/home/views/office.ts");
const workshopMod = await import("../../examples/home/views/workshop.ts");
const overviewMod = await import("../../examples/home/views/overview.ts");

function stubCanvas(): any {
	const gradient = { addColorStop() {} };
	const ctx: any = new Proxy(
		{
			measureText: (t: string) => ({ width: t.length * 6 }),
			createLinearGradient: () => gradient,
			createRadialGradient: () => gradient,
			createPattern: () => ({}),
			getImageData: () => ({ data: new Uint8ClampedArray(4) }),
		},
		{ get: (target, prop) => (prop in target ? (target as any)[prop] : () => {}) },
	);
	return { width: 640, height: 480, getContext: () => ctx, style: {} };
}

function makeStates(now: number) {
	const empty = viewStateOf(new World(), { colorOf: () => "#4a7fd9", holdings: new Map(), dark: false });
	const world = new World();
	world.setPlaces([
		{ id: "main", main: true, mode: "safe", description: "" },
		{ id: "scout", main: false, mode: "auto", description: "" },
	]);
	world.setSources([{ name: "inbox", type: "mail", events: 1, subscribers: ["scout"] }]);
	world.setSchedules([{ name: "daily", scope: "main", when: "0 9 * * *", next: now + 60_000 }]);
	world.setBoards([{ id: 1, scope: "local", agent: "main", session: "main", name: "", counts: { open: 1, taken: 1, done: 1 }, runs: [2], tasks: [{ id: 1, state: "done", after: [] }, { id: 2, state: "taken", after: [], run: 2, holder: "main" }, { id: 3, state: "open", after: [2] }] }]);
	world.take([
		{ id: 1, ts: now - 1000, topic: "agent/main/started", source: "agent:main", trust: "owner", payload: { task: 1, agent: "main", session: "main", root: 1, depth: 0, kind: "prompt", prompt: "work" } },
		{ id: 2, ts: now - 800, topic: "agent/main/tool", source: "agent:main", trust: "owner", payload: { task: 1, agent: "main", session: "main", root: 1, depth: 0, phase: "start", tool: "delegate", subject: "scout" } },
		{ id: 3, ts: now - 500, topic: "agent/scout/started", source: "agent:scout", trust: "owner", payload: { task: 2, agent: "scout", session: "_t2", root: 1, parent: 1, depth: 1, kind: "delegate", prompt: "check" } },
		{ id: 4, ts: now - 200, topic: "approval/requested", source: "approvals", trust: "owner", payload: { id: "a1", agent: "scout", task: 2, root: 1, tool: "bash", summary: "echo hi" } },
	]);
	const holdings = new Map([["scout", { servers: ["web"], skills: ["notes"], sources: ["inbox"], schedules: [] }]]);
	const active = viewStateOf(world, { colorOf: () => "#4a7fd9", holdings, dark: true });
	return [empty, active];
}

test("bundled canvas views load via pine/view and draw empty and active state without throwing", () => {
	const now = Date.now();
	const view = { w: 640, h: 480 };
	const states = makeStates(now);
	assert.equal(officeMod.default.pineView, 1);
	assert.equal(typeof officeMod.default.start, "function");
	assert.equal(workshopMod.default.pineView, 1);
	assert.equal(typeof workshopMod.default.start, "function");
	assert.equal(overviewMod.default.pineView, 1);
	assert.equal(typeof overviewMod.default.start, "function");

	(globalThis as any).document = { createElement: () => stubCanvas() };
	try {
		for (const state of states) {
			const ctx = stubCanvas().getContext();
			const office = new officeMod.Office();
			const oNow = officeMod.nowOf(state);
			office.layout(oNow, view);
			office.sync(oNow, now);
			office.step(oNow, now + 50, view, { follow: true });
			office.draw(ctx, oNow, now + 50, { ox: 0, oy: 0, w: view.w, h: view.h, cx: view.w / 2 }, {});

			const shop = new workshopMod.Workshop();
			const wNow = workshopMod.nowOf(state);
			shop.layout(wNow, view);
			shop.sync(wNow, now);
			shop.step(wNow, now + 50, view, { follow: true });
			shop.draw(ctx, wNow, now + 50, { ox: 0, oy: 0, w: view.w, h: view.h, cx: view.w / 2 }, {});

			const layout = overviewMod.layoutOf(state, now);
			overviewMod.draw(ctx, state, layout, now, { recent: new overviewMod.Recent(), cam: { x: layout.w / 2, y: layout.h / 2, z: 1 }, view });
		}
	} finally {
		delete (globalThis as any).document;
	}
});
