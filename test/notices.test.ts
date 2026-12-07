// What pine tells or asks its owner at a start (src/notices.ts): one list the daemon keeps, which every UI
// reads, and in which an answer given once holds.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { PineConfig } from "../src/config.ts";
import { type NoticeFacts, Notices } from "../src/notices.ts";
import { Kv, openDb } from "../src/store.ts";
import { seedViews } from "../src/views.ts";
import { harness } from "./support/harness.ts";

const STORE = "https://store.example/detail/pine";

/** A list on a store of its own, going by facts the test changes. */
function notices(t: { after(fn: () => void): void }, start: Partial<NoticeFacts> = {}) {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-notices-")));
	const db = openDb(dir);
	t.after(() => (db.close(), fs.rmSync(dir, { recursive: true, force: true })));
	const facts: NoticeFacts = { version: "1.0.0", browser: true, chrome: { browsers: [] }, ...start };
	const list = new Notices({} as PineConfig, new Kv(db), async () => facts);
	return { list, facts, ids: async () => (await list.open()).map((n) => n.id) };
}

test("what this pine needs and does not have is asked until it is there, and after a not-now again with the next version", async (t) => {
	const n = notices(t, { browser: false });
	const [browser] = await n.list.open();
	assert.deepEqual([browser.id, browser.kind, browser.here, browser.action?.do, browser.terminal], ["browser", "needed", true, "fetch-browser", "pine browser-install"]);
	// Not now: quiet for this version of pine (and commits past its tag in a checkout), asked again by the next one.
	n.facts.version = "1.0.0+1.gabc1234";
	assert.deepEqual((await n.list.answer("browser", "later")).map((x) => x.id), []);
	assert.deepEqual(await n.ids(), []);
	n.facts.version = "1.0.0+2.gdef5678";
	assert.deepEqual(await n.ids(), []);
	n.facts.version = "1.1.0";
	assert.deepEqual(await n.ids(), ["browser"]);
	// Done (in any UI, or in a terminal): it is not open any more, and no answer was needed for that.
	n.facts.browser = true;
	assert.deepEqual(await n.ids(), []);
	// Where pine cannot tell whether it is there, nobody is told that it is missing.
	n.facts.browser = undefined;
	assert.deepEqual(await n.ids(), []);
});

test("an offer is made while it can be taken up, and a not-now holds for good", async (t) => {
	const n = notices(t, { chrome: { browsers: [{ name: "Brave", registered: false }], store: STORE } });
	const [offer] = await n.list.open();
	assert.deepEqual([offer.id, offer.kind, offer.here, offer.action?.do, offer.action?.url], ["own-browser", "offer", true, "own-browser", STORE]);
	assert.ok(offer.terminal?.includes(STORE), "a terminal is told where the extension is");
	// Without a store page, without a browser for it, or with the extension answering already, there is nothing to offer.
	n.facts.chrome = { browsers: [{ name: "Brave", registered: false }] };
	assert.deepEqual(await n.ids(), []);
	n.facts.chrome = { browsers: [], store: STORE };
	assert.deepEqual(await n.ids(), []);
	n.facts.chrome = { browsers: [{ name: "Brave", registered: true }], store: STORE, connected: { browser: "Brave", version: "1" } };
	assert.deepEqual(await n.ids(), []);
	// Not now is for good, across versions of pine.
	n.facts.chrome = { browsers: [{ name: "Brave", registered: false }], store: STORE };
	assert.deepEqual(await n.ids(), ["own-browser"]);
	await n.list.answer("own-browser", "later");
	n.facts.version = "2.0.0";
	assert.deepEqual(await n.ids(), []);
});

test("news is told until it was seen, what is needed comes first, and an answer names a notice there is", async (t) => {
	const n = notices(t, { browser: false, chrome: { browsers: [{ name: "Chrome", registered: false }], store: STORE } });
	// A start that changed nothing tells nothing.
	n.list.views({ added: [], kept: [] });
	assert.deepEqual(await n.ids(), ["browser", "own-browser"]);
	// Two starts before the owner looked: both are told, each thing once.
	n.list.views({ added: ["garden"], kept: [] });
	n.list.views({ added: ["garden"], kept: [{ view: "office", as: "office-mine" }] });
	assert.deepEqual(await n.ids(), ["browser", "own-browser", "views"]);
	const views = (await n.list.open())[2];
	assert.deepEqual([views.kind, views.here, views.action?.do], ["news", undefined, "views"]);
	// The names are the ones pine gave: the new view once, and the owner's version under the name it was kept as.
	assert.equal(views.text.split("garden").length, 2);
	assert.ok(views.text.includes("office-mine"));
	assert.deepEqual((await n.list.answer("views", "seen")).map((x) => x.id), ["browser", "own-browser"]);

	await assert.rejects(n.list.answer("nothing", "later"), /there is no notice "nothing"/);
	await assert.rejects(n.list.answer("browser", "yes"), /"later" or "seen"/);
});

test("a start says which of pine's views a home was given since, and which of the owner's it kept under another name", (t) => {
	const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-notices-home-")));
	t.after(() => fs.rmSync(home, { recursive: true, force: true }));
	const dir = path.join(home, "views");
	// A new home is given every view, and that is no news.
	assert.deepEqual(seedViews(home), { added: [], kept: [] });
	assert.deepEqual(seedViews(home), { added: [], kept: [] });
	// pine comes with a view this home was never given (here: the list of what it was given is one short).
	const given: string[] = JSON.parse(fs.readFileSync(path.join(dir, ".pine", "seeded.json"), "utf8"));
	const one = given.at(-1)!;
	fs.writeFileSync(path.join(dir, ".pine", "seeded.json"), JSON.stringify(given.slice(0, -1)));
	fs.rmSync(path.join(dir, one));
	assert.deepEqual(seedViews(home), { added: [one.replace(/\.ts$/, "")], kept: [] });
	// The owner changed one of pine's views: pine's comes back, and where theirs went is said.
	fs.writeFileSync(path.join(dir, given[0]), "// mine\n");
	const base = given[0].replace(/\.ts$/, "");
	assert.deepEqual(seedViews(home), { added: [], kept: [{ view: base, as: `${base}-mine` }] });
	// One the owner took out stays out, and is no news either.
	fs.rmSync(path.join(dir, one));
	assert.deepEqual(seedViews(home), { added: [], kept: [] });
});

test("the control API hands the list to a UI and takes the owner's answer, with the token", async (t) => {
	const h = await harness({ pine: { http: { port: 0 } }, agents: { main: {} }, notices: true });
	t.after(() => h.close());
	const token = fs.readFileSync(path.join(h.home, "data", "http-token"), "utf8").trim();
	const base = `http://127.0.0.1:${h.pine.http!.port}`;
	const call = async (method: string, at: string, body?: unknown, auth = `Bearer ${token}`) => {
		const res = await fetch(base + at, { method, headers: { authorization: auth, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
		return { status: res.status, data: (await res.json().catch(() => undefined)) as any };
	};
	const list = await call("GET", "/notices");
	assert.equal(list.status, 200);
	assert.ok(Array.isArray(list.data.notices));
	// (This pine looks for the owner's browsers in an account that has none: nothing is offered for them.)
	assert.ok(!list.data.notices.some((n: any) => n.id === "own-browser"));
	assert.equal((await call("GET", "/notices", undefined, "Bearer wrong")).status, 401);
	assert.equal((await call("POST", "/notices/browser", { answer: "later" }, "Bearer wrong")).status, 401);
	assert.equal((await call("POST", "/notices/nothing", { answer: "later" })).status, 400);
	assert.equal((await call("POST", "/notices/browser", { answer: "perhaps" })).status, 400);
	// Not now for the browser: whatever was open before, it is not asked again by this pine.
	const after = await call("POST", "/notices/browser", { answer: "later" });
	assert.equal(after.status, 200);
	assert.ok(!after.data.notices.some((n: any) => n.id === "browser"));
	assert.ok(!(await call("GET", "/notices")).data.notices.some((n: any) => n.id === "browser"));
});
