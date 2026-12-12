import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

test("only a failed launch gets the offline screen, with no stored responses", async () => {
	const scope = "https://example.org/pine/";
	let handle!: (event: unknown) => void;
	let online: Response | undefined;
	const self = {
		registration: { scope },
		addEventListener(type: string, listener: typeof handle) {
			assert.equal(type, "fetch");
			handle = listener;
		},
	};
	const fetch = async () => {
		if (online) return online;
		throw new TypeError("Offline");
	};
	runInNewContext(readFileSync(new URL("../scripts/offline.js", import.meta.url), "utf8"), { self, Response, fetch });
	function open(overrides = {}) {
		let answer: Promise<Response> | undefined;
		const request = { method: "GET", mode: "navigate", destination: "document", url: scope, ...overrides };
		handle({ request, respondWith: (response: Promise<Response>) => (answer = response) });
		return answer;
	}
	for (const suffix of ["ssh", "meet/config", "page/", "?pair=private", "bridge.js"]) assert.equal(open({ url: scope + suffix }), undefined);
	assert.equal(open({ method: "POST" }), undefined);
	assert.equal(open({ destination: "iframe" }), undefined);
	assert.equal(open({ mode: "cors" }), undefined);
	const fallback = await open();
	assert.equal(fallback?.headers.get("Cache-Control"), "no-store");
	assert.match(await fallback!.text(), /Try again/);
	for (const status of [200, 401, 503]) {
		online = new Response("server", { status });
		assert.equal(await open(), online);
	}
});
