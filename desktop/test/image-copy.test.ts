// Pure-Node tests for image right-click copy helpers (desktop/src/image-copy.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { copyImagePng, dataImageOf, imageToPng, mediaPathOf } from "../src/image-copy.ts";

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_B64 = Buffer.from(PNG_BYTES).toString("base64");
const JPG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
const JPG_B64 = Buffer.from(JPG_BYTES).toString("base64");

test("mediaPathOf extracts daemon paths and rejects non-media or protocol-relative URLs", () => {
	assert.equal(mediaPathOf("pine-media://window-w1/media/tool/abc", "pine-media://window-w1"), "/media/tool/abc");
	assert.equal(mediaPathOf("pine-media://daemon/agents/dev/image?path=shot.png&session=s1", "pine-media://daemon"), "/agents/dev/image?path=shot.png&session=s1");
	assert.equal(mediaPathOf("/__pine/media/tasks/3/images/0", "/__pine/media"), "/tasks/3/images/0");
	assert.equal(mediaPathOf("pine-media://window-w1//evil.example/x", "pine-media://window-w1"), undefined);
	assert.equal(mediaPathOf("pine-media://other/media/tool/abc", "pine-media://window-w1"), undefined);
	assert.equal(mediaPathOf("data:image/png;base64,AAAA", "pine-media://window-w1"), undefined);
	assert.equal(mediaPathOf("blob:app://pine/1234", "pine-media://window-w1"), undefined);
	assert.equal(mediaPathOf("/media/tool/abc", ""), undefined);
});

test("dataImageOf decodes raster data URIs and rejects SVGs and non-images", () => {
	const png = dataImageOf(`data:image/png;base64,${PNG_B64.slice(0, 4)}\n${PNG_B64.slice(4)}`);
	assert.ok(png);
	assert.equal(png.mime, "image/png");
	assert.deepEqual(png.bytes, PNG_BYTES);

	const jpg = dataImageOf(`DATA:Image/JPEG;base64,${JPG_B64}`);
	assert.ok(jpg);
	assert.equal(jpg.mime, "image/jpeg");
	assert.deepEqual(jpg.bytes, JPG_BYTES);

	assert.equal(dataImageOf("data:image/svg+xml;base64,PHN2Zy8+"), undefined);
	assert.equal(dataImageOf("data:text/plain;base64,aGVsbG8="), undefined);
});

test("imageToPng fetches daemon media, preserves PNG bytes, and converts non-PNG raster images", async () => {
	const seen: string[] = [];
	const png = await imageToPng("pine-media://window-w1/media/tool/pic", {
		mediaBase: "pine-media://window-w1",
		fetchMedia: async (p) => (seen.push(p), { mime: "image/png; charset=binary", base64: PNG_B64 }),
	});
	assert.deepEqual(seen, ["/media/tool/pic"]);
	assert.equal(png.type, "image/png");
	assert.deepEqual(new Uint8Array(await png.arrayBuffer()), PNG_BYTES);

	let convertedFrom = "";
	const converted = await imageToPng("pine-media://window-w1/agents/dev/image?path=photo.jpg", {
		mediaBase: "pine-media://window-w1",
		fetchMedia: async () => ({ mime: "image/jpeg", base64: JPG_B64 }),
		toPng: async (blob) => {
			convertedFrom = blob.type;
			return new Blob([PNG_BYTES], { type: "image/png" });
		},
	});
	assert.equal(convertedFrom, "image/jpeg");
	assert.deepEqual(new Uint8Array(await converted.arrayBuffer()), PNG_BYTES);

	await assert.rejects(
		imageToPng("pine-media://window-w1/media/tool/svg", {
			mediaBase: "pine-media://window-w1",
			fetchMedia: async () => ({ mime: "image/svg+xml", base64: Buffer.from("<svg/>").toString("base64") }),
		}),
		/not a raster image/,
	);
});

test("imageToPng handles data URIs and loaded or unloaded blob images", async () => {
	let fetched = false;
	const fromData = await imageToPng(`data:image/png;base64,${PNG_B64}`, {
		mediaBase: "pine-media://window-w1",
		fetchMedia: async () => ((fetched = true), { mime: "image/png", base64: PNG_B64 }),
	});
	assert.equal(fetched, false);
	assert.deepEqual(new Uint8Array(await fromData.arrayBuffer()), PNG_BYTES);

	await assert.rejects(
		imageToPng("data:image/svg+xml;base64,PHN2Zy8+", {
			mediaBase: "pine-media://window-w1",
			fetchMedia: async () => ({ mime: "image/png", base64: PNG_B64 }),
		}),
		/not a raster image/,
	);

	const loadedEl = { complete: true, naturalWidth: 16, naturalHeight: 16 } as HTMLImageElement;
	let drew: HTMLImageElement | undefined;
	const fromBlob = await imageToPng("blob:app://pine/1", {
		mediaBase: "pine-media://window-w1",
		fetchMedia: async () => ({ mime: "image/png", base64: PNG_B64 }),
		element: loadedEl,
		drawElement: async (el) => ((drew = el), new Blob([PNG_BYTES], { type: "image/png" })),
	});
	assert.equal(drew, loadedEl);
	assert.deepEqual(new Uint8Array(await fromBlob.arrayBuffer()), PNG_BYTES);

	let loadedUrl = "";
	const unloadedEl = { complete: false, naturalWidth: 0, naturalHeight: 0 } as HTMLImageElement;
	await imageToPng("blob:app://pine/2", {
		mediaBase: "pine-media://window-w1",
		fetchMedia: async () => ({ mime: "image/png", base64: PNG_B64 }),
		element: unloadedEl,
		loadElement: async (url) => ((loadedUrl = url), loadedEl),
		drawElement: async () => new Blob([PNG_BYTES], { type: "image/png" }),
	});
	assert.equal(loadedUrl, "blob:app://pine/2");
});

test("copyImagePng uses the desktop bridge when present and falls back to browser clipboard", async () => {
	let bridged: Uint8Array | undefined;
	await copyImagePng(`data:image/png;base64,${PNG_B64}`, {
		mediaBase: "pine-media://window-w1",
		fetchMedia: async () => ({ mime: "image/png", base64: PNG_B64 }),
		copyViaBridge: async (bytes) => void (bridged = bytes),
	});
	assert.deepEqual(bridged, PNG_BYTES);

	let browserBlob: Blob | undefined;
	await copyImagePng(`data:image/png;base64,${PNG_B64}`, {
		mediaBase: "pine-media://window-w1",
		fetchMedia: async () => ({ mime: "image/png", base64: PNG_B64 }),
		writeClipboard: async (pending) => void (browserBlob = await pending),
	});
	assert.ok(browserBlob);
	assert.equal(browserBlob.type, "image/png");
	assert.deepEqual(new Uint8Array(await browserBlob.arrayBuffer()), PNG_BYTES);
});
