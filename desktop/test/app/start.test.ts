// The app from end to end, once: it starts a pine of its own, its page reaches that pine through
// the bridge, a message typed into the window is answered, and quitting ends the pine it started.
// Everything else the page does is tested without a window (test/page/).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { patient, startApp } from "../support/app.ts";
import { daemonGone, ours } from "../support/daemon.ts";

test("the app starts a pine of its own, a message typed into its window is answered, and quitting stops that pine", async (t) => {
	const a = await startApp();
	t.after(() => a.close());
	assert.ok(fs.existsSync(path.join(a.home, "data", "http-token")), "the daemon is this home's");
	const { port } = a.daemon();
	assert.equal(await ours(port, a.home), true, "and it answers while the app runs");

	// What the owner types is sent, and the answer of the agent is drawn: the words are the test's own.
	await a.page.fill("[data-slot=composer] textarea", "hello-from-the-window");
	await a.page.keyboard.press("Enter");
	await a.page.waitForSelector('[data-slot=markdown]:has-text("ECHO[hello-from-the-window]")', { timeout: patient(30_000) });
	assert.deepEqual(a.errors, [], "the page reported no error");

	await a.quit();
	assert.equal(await daemonGone(port, a.home), true, "the pine the app started is gone with it");
});
