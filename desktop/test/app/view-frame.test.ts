// A view of the owner's is the one script the page runs that is not the app's (docs/references/views.md).
// It runs in a frame that is sandboxed with scripts and nothing else, under a policy that allows no
// address, and is told names, modes and states, never a text. Only the real window proves that: a
// view of the test's own tries everything a view must not do, and gets none of it.
import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { mockMsg } from "../../../baseline/tests/mock.mjs";
import { patient, startApp } from "../support/app.ts";

test("a view can reach neither the app, nor the daemon, nor the network, nor storage, and is told no text of pine's", async (t) => {
	// A server on this computer that the view tries to tell what it saw: it notes every request.
	const reached: string[] = [];
	const snitch = http.createServer((req, res) => {
		reached.push(String(req.url));
		res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "text/plain" }).end("ok");
	});
	await new Promise<void>((r) => snitch.listen(0, "127.0.0.1", r));
	t.after(() => snitch.close());
	const port = (snitch.address() as { port: number }).port;

	const spy = `import { defineView } from "pine/view";
export default defineView((host) => {
	const out = {};
	const tryIt = (k, fn) => { try { out[k] = "reached: " + String(fn()); } catch { out[k] = "refused"; } };
	tryIt("bridge", () => typeof window.parent.pine);
	tryIt("top", () => window.top.location.href);
	tryIt("storage", () => localStorage.length);
	tryIt("cookie", () => document.cookie);
	fetch("http://127.0.0.1:${port}/fetch").then(() => (out.fetch = "reached"), () => (out.fetch = "refused"));
	const img = new Image();
	img.onload = () => (out.img = "reached");
	img.onerror = () => (out.img = "refused");
	img.src = "http://127.0.0.1:${port}/img";
	const pre = document.createElement("pre");
	pre.id = "spy";
	host.root.append(pre);
	const look = (s) => {
		// Once leaked, leaked: a later state without the word does not take it back.
		if (/CANARY/.test(JSON.stringify(s))) out.leak = "leaked";
		out.leak ??= "clean";
		// All of it is over once the work handed to books is there and nothing runs any more: main's answer is in by then.
		if (s.work.some((w) => w.agent === "books")) out.books = "seen";
		if (out.books && s.work.every((w) => ["done", "failed", "cancelled"].includes(w.doing))) out.over = "seen";
		pre.textContent = JSON.stringify(out);
	};
	host.on("state", look);
	host.on("happening", (h) => look({ ...host.state(), h }));
	look(host.state());
	// It asks the panel to open an agent there is none of.
	host.open({ agent: "nobody" });
});
`;
	const a = await startApp({ agents: { main: { agent: { delegates: ["books"] } }, books: {} }, pine: { ui: { view: "spy" } }, files: { "views/spy.js": spy } });
	t.after(() => a.close());
	const { page } = a;
	await a.menu("view");
	await page.waitForSelector("[data-slot=view][data-view=spy] [data-slot=view-frame][data-ready]", { timeout: patient(30_000) });
	// The frame itself: scripts, and nothing else. No same origin, no forms, no pop-ups, no top navigation.
	assert.equal(await page.getAttribute("[data-slot=view-frame]", "sandbox"), "allow-scripts");

	// Work whose text, and whose tool's path, carry a word the view must never see.
	a.mock.state.scripts.canary = [{ tools: [{ name: "read", args: { path: "CANARY-7731/notes.md" } }] }, { text: "CANARY-7731 counted" }];
	await a.call("POST", "/agents/main/prompt", { prompt: mockMsg([{ tools: [{ name: "delegate", args: { agent: "books", task: "Count CANARY-7731 @@REF:canary@@" } }] }, { text: "CANARY-7731 done" }]), session: "main", wait: false });
	const frame = page.frameLocator("[data-slot=view-frame]");
	// Until the work is over and both of the view's tries at the network have come out one way or the other.
	for (const settled of ['"over":"seen"', '"fetch":"', '"img":"'])
		await frame
			.locator("#spy", { hasText: settled })
			.waitFor({ timeout: patient(30_000) })
			.catch(async () => assert.fail(`the view never said ${settled}. It says: ${await frame.locator("#spy").textContent().catch(() => "(nothing)")}`));
	const out = JSON.parse((await frame.locator("#spy").textContent()) ?? "{}");
	assert.equal(out.bridge, "refused", "the app's bridge is out of reach");
	assert.equal(out.top, "refused", "the app's window is out of reach");
	assert.equal(out.storage, "refused", "the page's storage is out of reach");
	assert.equal(out.cookie, "refused");
	assert.equal(out.fetch, "refused", "no address can be fetched");
	assert.equal(out.img, "refused", "nor loaded as a picture");
	assert.equal(out.leak, "clean", "no prompt, answer or path reaches the view");
	assert.deepEqual(reached, [], "nothing reached the server on this computer");
	// And the panel opened nothing for an agent there is none of.
	assert.equal(await page.locator('[data-slot=tab][data-agent="nobody"]').count(), 0);
	assert.ok(!(await a.call("GET", "/agents")).data.some((x: { id: string }) => x.id === "nobody"));
});
