import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("a standalone launch opens this deployment without the pairing link", () => {
	const asset = (file: string) => readFileSync(new URL(`../install/${file}`, import.meta.url));
	const manifest = JSON.parse(asset("manifest.webmanifest").toString());
	const root = "https://example.org/pine/";
	const url = new URL("manifest.webmanifest", root + "?query=1#pair");
	for (const field of ["id", "start_url", "scope"]) assert.equal(new URL(manifest[field], url).href, root);
	assert.equal(manifest.display, "standalone");
	for (const size of [192, 512]) {
		const icon = manifest.icons.find((i: { sizes: string }) => i.sizes === `${size}x${size}`);
		assert.equal(icon.type, "image/png");
		const png = asset(icon.src);
		assert.equal(png.readUInt32BE(16), size);
		assert.equal(png.readUInt32BE(20), size);
	}
});
