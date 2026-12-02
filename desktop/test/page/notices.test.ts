// What pine tells or asks at a start (src/notices.ts), as the page takes it up: the notice in front, the
// owner's not-now and yes, and that pine keeps the answer so that it is not asked again.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { STORE } from "../../../src/chrome.ts";
import { openPage } from "../support/page.ts";

/** An account of the test's own in which a Chrome lies, for the pine of this test to find. */
function account(t: { after(fn: () => void): void }, home: string): string {
	const dir = path.join(home, "account");
	fs.mkdirSync(path.join(dir, ...(process.platform === "darwin" ? ["Library", "Application Support", "Google", "Chrome"] : [".config", "google-chrome"])), { recursive: true });
	const was = process.env.PINE_CHROME_ACCOUNT;
	process.env.PINE_CHROME_ACCOUNT = dir;
	t.after(() => void (process.env.PINE_CHROME_ACCOUNT = was));
	return dir;
}

const SKIP = process.platform === "win32" && "the browsers are told through the registry there";

test("pine's offer of its browser extension is put to the owner at the start; a yes connects pine to the browsers here and opens the store, and it is not asked again", { skip: SKIP }, async (t) => {
	let p = await openPage({ agents: { main: {} }, boot: false, notices: true });
	t.after(() => p.close());
	const dir = account(t, p.h.home);
	const registered = path.join(dir, ...(process.platform === "darwin" ? ["Library", "Application Support", "Google", "Chrome"] : [".config", "google-chrome"]), "NativeMessagingHosts", "dev.pmndre.pine.json");
	// (Whether the browser of the web tools is on the computer that runs this test is not this test's matter.)
	await p.call("POST", "/notices/browser", { answer: "later" });
	await p.store.boot();
	await p.until(() => p.store.notice?.id === "own-browser", "the offer");
	assert.deepEqual([p.store.notice!.kind, p.store.notice!.action?.do, p.store.notice!.action?.url], ["offer", "own-browser", STORE]);
	// Nothing was done before the owner said so.
	assert.ok(!fs.existsSync(registered));
	assert.deepEqual(p.outside.filter((o) => o.what === "open"), []);

	await p.store.noticeAct("own-browser");
	assert.equal(p.store.notice, undefined);
	assert.equal(JSON.parse(fs.readFileSync(registered, "utf8")).path, path.join(p.h.home, "chrome", "host"));
	assert.deepEqual(p.outside.filter((o) => o.what === "open").map((o) => o.args[0]), [STORE]);
	// The extension does not answer yet, and still it is not asked again: here after a new start of the page, or by another UI.
	p = await p.reload();
	await p.store.checkNotices();
	assert.equal(p.store.notice, undefined);
	assert.ok(!(await p.call("GET", "/notices")).notices.some((n: { id: string }) => n.id === "own-browser"));
});

test("a not-now is kept by pine, and a page that is not on pine's computer does not ask what only that computer can do", { skip: SKIP }, async (t) => {
	const p = await openPage({ agents: { main: {} }, boot: false, notices: true });
	t.after(() => p.close());
	account(t, p.h.home);
	await p.call("POST", "/notices/browser", { answer: "later" });
	await p.store.boot();
	await p.until(() => p.store.notice?.id === "own-browser", "the offer");
	// Seen from a page without this computer under it (a phone, the web client), the offer is not this page's to make.
	const front = () => p.store.notice?.id;
	p.store.local = false;
	assert.equal(front(), undefined);
	p.store.local = true;
	assert.equal(front(), "own-browser");

	await p.store.noticeLater("own-browser");
	assert.equal(front(), undefined);
	assert.deepEqual(p.outside.filter((o) => o.what === "open"), []);
	assert.ok(!(await p.call("GET", "/notices")).notices.some((n: { id: string }) => n.id === "own-browser"));
});
