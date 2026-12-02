// The app and a prefs.json it cannot read (electron/main.ts on electron/prefs-file.ts, whose own
// tests are test/prefs.test.ts): set aside and noted, never written over, and what the app saves
// when it quits is a whole file.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { launchApp } from "../support/app.ts";

/** What a write that was cut off halfway leaves: the machines are in it, and it is no JSON. */
const HALF = '{\n  "keepRunning": false,\n  "hosts": [\n    "you@elsewhere",\n    "build-box"\n  ],\n  "notify": tr';

test("the app: a prefs.json it cannot read is set aside and noted, never written over, and what it saves on quitting is whole", async (t) => {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "pine-prefs-"));
	t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
	const data = path.join(home, "desktop-data");
	fs.mkdirSync(data, { recursive: true });
	fs.writeFileSync(path.join(data, "prefs.json"), HALF);
	const app = await launchApp({ ...process.env, PINE_HOME: home, PINE_DESKTOP_DATA: data, PINE_SKIP_DOWNLOADS: "1", PINE_DESKTOP_DEV_URL: "", PINE_DESKTOP_RELEASES: "" });
	try {
		const page = await app.firstWindow();
		await page.waitForFunction(() => Boolean((window as any).pine?.state));
		assert.deepEqual((await page.evaluate(() => (window as any).pine.state())).prefs.hosts, []);
		assert.equal(fs.readFileSync(path.join(data, "prefs.json.unreadable"), "utf8"), HALF);
		assert.match(fs.readFileSync(path.join(data, "prefs.log"), "utf8"), /prefs\.json\.unreadable/, "the log names the file it was set aside as");
	} finally {
		await app.close();
	}
	JSON.parse(fs.readFileSync(path.join(data, "prefs.json"), "utf8"));
	assert.equal(fs.readFileSync(path.join(data, "prefs.json.unreadable"), "utf8"), HALF);
	assert.deepEqual(fs.readdirSync(data).filter((f) => f.endsWith(".tmp")), []);
});
