// The app's pine ends without the app asking (it crashed, it was killed) and the app starts it
// again: the page loads its tabs anew from that pine, and keeps what the owner had typed in them.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { patient, startApp } from "../support/app.ts";
import { daemonGone, ours } from "../support/daemon.ts";

test("a draft is still in its tab after the app's pine ended and was started again", { skip: process.platform === "win32" && "the daemon is found by its port with lsof" }, async (t) => {
	const a = await startApp();
	t.after(() => a.close());
	const COMPOSER = "[data-slot=composer] textarea";
	await a.page.fill(COMPOSER, "half a message, not sent");
	// The composer drawn now is marked: the one drawn after the page loaded its tabs again is another element.
	await a.page.$eval(COMPOSER, (el: Element) => el.setAttribute("data-before-restart", ""));

	const { port } = a.daemon();
	assert.ok(await ours(port, a.home), "the daemon on that port is the test home's");
	// Found by the port it listens on, which only the test home's daemon has: no other pine on this computer is touched.
	const pid = Number(execFileSync("lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" }).trim().split("\n")[0]);
	assert.ok(pid > 0, "the daemon's process was found");
	process.kill(pid, "SIGKILL");
	assert.ok(await daemonGone(port, a.home), "the daemon ended");

	// The app finds its pine gone and starts it again, and the page loads its tabs anew.
	await a.page.waitForSelector(`${COMPOSER}:not([data-before-restart])`, { timeout: patient(40_000) });
	const again = a.daemon().port;
	assert.notEqual(again, port, "a new daemon was started");
	assert.ok(await ours(again, a.home), "the new daemon is the test home's");
	assert.equal(await a.page.inputValue(COMPOSER), "half a message, not sent");
});
