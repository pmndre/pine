// What an answer holds is content from outside: an agent can repeat a web page. The page draws it
// with three things of its own in the place of its renderer's defaults (desktop/src/markdown.tsx:
// the cleaning rules, the link, the picture), under the policy the main process sets, and with
// neither a token nor Node. Only the real window proves that: this test fails without each of them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mockMsg } from "../../../baseline/tests/mock.mjs";
import { patient, startApp } from "../support/app.ts";

test("what an answer points at on the web is not fetched, what it writes as HTML cannot act, and the page holds neither Node nor the token", async (t) => {
	const a = await startApp();
	t.after(() => a.close());
	const { page } = a;
	// An address the page tried to load although its policy refuses it would be said here.
	await page.evaluate(() => {
		(window as any).refused = [];
		document.addEventListener("securitypolicyviolation", (e) => (window as any).refused.push(e.blockedURI));
	});
	const dot = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
	const text = [
		"MARK-7731",
		"Look: ![a cat](https://example.com/cat.png)",
		'<img src="https://example.com/dog.png">',
		`A dot: ![dot](data:image/png;base64,${dot})`,
		'<script>window.hacked = 1</script><a href="javascript:window.hacked=2">x</a> and [y](javascript:window.hacked=3)',
		'<div style="color: red" class="evil" id="evil" data-x="1" aria-label="evil" onclick="window.hacked=4">styled</div>',
		'<style>body { display: none }</style><form action="https://example.com"><input name="q"><button>go</button></form>',
		'<iframe src="https://example.com"></iframe><svg><circle r="5"></circle></svg><video src="https://example.com/v.mp4"></video><object data="x"></object>',
		"Read [the docs](https://example.com/docs).",
		"A claim[^1].",
		"[^1]: Its source.",
	].join("\n\n");
	await page.fill("[data-slot=composer] textarea", mockMsg([{ text }], "outside "));
	await page.keyboard.press("Enter");
	const md = page.locator("[data-slot=markdown]", { hasText: "MARK-7731" }).last();
	await md.locator("[data-remote]").first().waitFor({ timeout: patient(30_000) });

	// A picture on the web is a line to click that names its address, and nothing is asked of that address.
	assert.deepEqual(await md.locator("[data-remote]").evaluateAll((els: Element[]) => els.map((e) => e.getAttribute("data-remote"))), ["https://example.com/cat.png", "https://example.com/dog.png"]);
	assert.equal(await md.locator('img[src^="http"]').count(), 0);
	// A small picture in the text itself needs no address and is shown.
	assert.equal(await md.locator('img[src^="data:image/png"]').count(), 1);
	// What could act, restyle or load is gone. (The svg and the inputs pine draws itself, beside a link and in a task, are its own.)
	assert.equal(await page.evaluate(() => (window as any).hacked), undefined, "no script of the answer ran");
	assert.equal(await md.locator("script, style, form, input:not(li[data-task] input), button:not([data-remote]), iframe, svg:not([data-target] > svg, li[data-task] svg), video, object, a[href]").count(), 0);
	assert.equal(await md.locator('[class~="evil"], #evil, [data-x], [aria-label="evil"], [onclick], [style*="red"]').count(), 0);
	// A link is no address the page could follow by itself: it carries where it leads, to be opened in the owner's browser.
	assert.equal(await md.locator("[data-href]").getAttribute("data-href"), "https://example.com/docs");
	// A footnote gets no id of the page's own to point at.
	assert.doesNotMatch(await md.innerHTML(), /user-content/);
	assert.deepEqual(await page.evaluate(() => (window as any).refused), [], "and the page tried to load nothing its policy refuses");

	// The page itself: no Node, and the daemon's token nowhere in it. Every call goes through the bridge.
	const { token } = a.daemon();
	const inside = await page.evaluate(() => ({ node: typeof (globalThis as any).require + typeof (globalThis as any).process, html: document.documentElement.outerHTML, kept: JSON.stringify({ ...localStorage }) + JSON.stringify(Object.keys((window as any).pine)) }));
	assert.equal(inside.node, "undefinedundefined", "the page has no Node");
	assert.ok(!inside.html.includes(token) && !inside.kept.includes(token), "the page does not hold the token");
});
