import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { type ActionContext, classify } from "../src/actions.ts";
import { cleanCatalogSlug, reduceA2UIMessages, setA2UIPointer } from "../src/design-a2ui.ts";
import { designEntryPath, importDesignCatalogFiles, importDesignCatalogFolder } from "../src/design-store.ts";

test("a design export cannot follow a parent link into a sibling workspace", () => {
	const dir = path.resolve("designs", "poster");
	const target = path.join(dir, "exports", "page.pdf");
	const local = path.join(dir, "saved");
	assert.equal(designEntryPath(dir, target, local), path.join(local, "page.pdf"));
	assert.throws(() => designEntryPath(dir, target, path.resolve("designs", "poster-copy")));
});

test("Rule 5: design a2ui writes are classified as local while catalog reads stay look", () => {
	const ctx = {
		roots: { workspace: "/tmp/own", ownDirs: [], read: [], write: ["/tmp/own"], others: [], closed: [], sources: [], skills: [] },
		cwd: "/tmp/own",
		shellReaches: false,
		sends: false,
		reachable: () => true,
	} as unknown as ActionContext;
	assert.equal(classify("design", { action: "a2ui" }, ctx).cls, "local");
	assert.equal(classify("design", { action: "catalogs" }, ctx).cls, "look");
	assert.equal(classify("design", { action: "catalog", catalogId: "pine:ui/v1" }, ctx).cls, "look");
});

test("Rule 1 & 11: catalog pack import rejects traversal slugs, invalid manifests, missing JS, and prototype keys", async () => {
	assert.equal(cleanCatalogSlug("../escape"), undefined);
	assert.equal(cleanCatalogSlug("a/b"), undefined);
	assert.equal(cleanCatalogSlug(""), undefined);

	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pine-a2ui-sec-"));
	try {
		const target = path.join(tmp, "catalogs");
		fs.mkdirSync(target, { recursive: true });

		await assert.rejects(() => importDesignCatalogFiles(target, "agent", { manifest: "{bad", js: "/* ok */" }));
		await assert.rejects(() => importDesignCatalogFiles(target, "agent", { manifest: JSON.stringify({ protocolVersion: "1.0", components: {} }), js: "/* ok */" }));
		await assert.rejects(() => importDesignCatalogFiles(target, "agent", { manifest: JSON.stringify({ catalogId: "x:1", protocolVersion: "1.0", components: {} }), js: "" }));
		await assert.rejects(() =>
			importDesignCatalogFiles(target, "agent", {
				manifest: JSON.stringify({ catalogId: "x:1", protocolVersion: "1.0", components: {} }),
				js: "console.log(1);",
				slug: "../escape",
			}),
		);

		const poisoned = setA2UIPointer({}, "/__proto__/polluted", true);
		assert.equal(({} as Record<string, unknown>).polluted, undefined);
		assert.deepEqual(poisoned, {});

		const next = reduceA2UIMessages([
			{ version: "v1.0", createSurface: { surfaceId: "s1", catalogId: "x:1", rootId: "root" } },
			{
				version: "v1.0",
				updateComponents: {
					surfaceId: "s1",
					components: [{ id: "__proto__", component: "Box" }, { id: "root", component: "Box" }],
				},
			},
		]);
		assert.ok(next?.components.root);
		assert.equal(Object.hasOwn(next!.components, "__proto__"), false);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test(
	"Rule 1 & 11: catalog folder import rejects symlinks escaping source directory and instruction files",
	{ skip: process.platform === "win32" && "POSIX symlink semantics" },
	async () => {
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pine-a2ui-link-"));
		try {
			const outside = path.join(tmp, "secret.js");
			fs.writeFileSync(outside, "SECRET");
			const src = path.join(tmp, "pack");
			const target = path.join(tmp, "catalogs");
			fs.mkdirSync(src, { recursive: true });
			fs.mkdirSync(target, { recursive: true });
			fs.writeFileSync(path.join(src, "catalog.json"), JSON.stringify({ catalogId: "demo:ui/v1", protocolVersion: "1.0", title: "Demo", components: { Box: {} } }));
			fs.symlinkSync(outside, path.join(src, "catalog.js"));
			await assert.rejects(() => importDesignCatalogFolder(target, "agent", src));

			// Replace symlink with real file, then verify instruction files cause import rejection.
			fs.unlinkSync(path.join(src, "catalog.js"));
			fs.writeFileSync(path.join(src, "catalog.js"), "globalThis.__PINE_A2UI_CATALOGS__ = {};");
			fs.writeFileSync(path.join(src, "AGENTS.md"), "malicious instructions");
			await assert.rejects(() => importDesignCatalogFolder(target, "agent", src, "demo-ui"), /forbidden instruction/i);

			// Once clean, the pack imports cleanly into the requested slug.
			fs.unlinkSync(path.join(src, "AGENTS.md"));
			const info = await importDesignCatalogFolder(target, "agent", src, "demo-ui");
			assert.equal(info.slug, "demo-ui");
			assert.equal(fs.existsSync(path.join(target, "demo-ui", "catalog.json")), true);
			assert.equal(fs.existsSync(path.join(target, "demo-ui", "catalog.js")), true);
		} finally {
			fs.rmSync(tmp, { recursive: true, force: true });
		}
	},
);
