import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { classify } from "../src/actions.ts";
import { agentDesignsDir } from "../src/config.ts";
import {
	blankDesignHtml,
	extractArtboardMeta,
	extractTokens,
	formatDesignNote,
	formatDesignPinsForPrompt,
	formatDesignStatus,
	instrumentHtml,
	parseHtmlSource,
	patchHtml,
	sanitizeDesignState,
} from "../src/design.ts";
import { designExporting, exportFileName, renderDesignExport } from "../src/design-export.ts";
import { rootsFor } from "../src/security.ts";
import { bundleDesignFile, exportStandaloneHtml, listDesignFiles } from "../src/workspace-view.ts";
import { harness, mockMsg, notesOf } from "./support/harness.ts";

const SAMPLE_HTML = `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8" />
	<meta name="pine-artboard" content="794x1123" data-label="A4 Flyer" />
	<title>Meetup Flyer</title>
	<style>
		:root {
			--brand: #2563eb;
			--bg: #ffffff;
			--radius: 16px;
		}
		.hero { color: var(--brand); }
	</style>
</head>
<body>
	<main class="poster" id="flyer">
		<h1 class="hero" style="font-size: 48px; color: #111">Spring Meetup</h1>
		<p class="lead">Join us for demos and snacks.</p>
		<a class="cta" href="https://example.com" onclick="alert(1)">RSVP Now</a>
		<a class="bad" href="javascript:alert(2)">Bad Link</a>
		<script>window.evil = true;</script>
	</main>
</body>
</html>
`;

test("design core: parseHtmlSource, extractTokens, extractArtboardMeta, and instrumentHtml sanitization", () => {
	const parsed = parseHtmlSource(SAMPLE_HTML);
	assert.ok(parsed.nodes.length >= 6);
	const h1 = parsed.nodes.find((n) => n.tag === "h1");
	assert.ok(h1, "h1 found");
	assert.equal(h1.attrs.find((a) => a.name === "class")?.value, "hero");
	assert.equal(h1.textPreview, "Spring Meetup");
	assert.equal(h1.lineStart, 18);
	assert.equal(h1.lineEnd, 18);

	const meta = extractArtboardMeta(SAMPLE_HTML);
	assert.deepEqual(meta, { width: 794, height: 1123, label: "A4 Flyer" });

	const tokens = extractTokens(SAMPLE_HTML);
	assert.deepEqual(
		tokens.map((t) => [t.name, t.value]),
		[
			["--brand", "#2563eb"],
			["--bg", "#ffffff"],
			["--radius", "16px"],
		],
	);

	const instrumented = instrumentHtml(SAMPLE_HTML);
	assert.ok(instrumented.html.includes(`data-pine-id="${h1.nodeId}"`), "assigns data-pine-id to elements");
	assert.doesNotMatch(instrumented.html, /<script/i, "strips <script> tags");
	assert.doesNotMatch(instrumented.html, /window\.evil/, "strips script contents");
	assert.doesNotMatch(instrumented.html, /\bonclick=/i, "strips on* event handlers");
	assert.doesNotMatch(instrumented.html, /javascript:/i, "strips javascript: URLs");
});

test("design core: patchHtml surgically edits text, styles, attrs, tokens, duplicate, move, and delete", () => {
	const parsed = parseHtmlSource(SAMPLE_HTML);
	const h1 = parsed.nodes.find((n) => n.tag === "h1")!;
	const p = parsed.nodes.find((n) => n.tag === "p")!;
	const cta = parsed.nodes.find((n) => n.tag === "a" && n.attrs.some((a) => a.name === "class" && a.value === "cta"))!;

	// setText
	const r1 = patchHtml(SAMPLE_HTML, { op: "setText", nodeId: h1.nodeId, text: "Autumn <Launch> & Party" });
	assert.ok(r1.changed);
	assert.ok(r1.html.includes(">Autumn &lt;Launch&gt; &amp; Party</h1>"));

	// setStyle merges existing declarations and removes empty ones
	const r2 = patchHtml(SAMPLE_HTML, { op: "setStyle", nodeId: h1.nodeId, styles: { color: "#e11d48", "letter-spacing": "-0.02em", "font-size": "" } });
	assert.ok(r2.changed);
	assert.match(r2.html, /<h1 class="hero" style="color: #e11d48; letter-spacing: -0\.02em">/);

	// setAttr updates and removes attributes, refuses on* handlers
	const r3 = patchHtml(SAMPLE_HTML, { op: "setAttr", nodeId: cta.nodeId, name: "href", value: "https://pine.example/rsvp" });
	assert.ok(r3.changed);
	assert.ok(r3.html.includes(`href="https://pine.example/rsvp"`));
	const r3bad = patchHtml(SAMPLE_HTML, { op: "setAttr", nodeId: cta.nodeId, name: "onerror", value: "alert(1)" });
	assert.equal(r3bad.changed, false, "refuses on* attribute injection");

	// setToken updates :root CSS custom property cleanly
	const r4 = patchHtml(SAMPLE_HTML, { op: "setToken", name: "--brand", value: "#10b981" });
	assert.ok(r4.changed);
	assert.ok(r4.html.includes("--brand: #10b981;"));
	assert.ok(r4.html.includes("--bg: #ffffff;"), "leaves neighboring tokens intact");

	// duplicate inserts a copy right after the element
	const r5 = patchHtml(SAMPLE_HTML, { op: "duplicate", nodeId: p.nodeId });
	assert.ok(r5.changed);
	assert.equal(r5.html.match(/Join us for demos and snacks\./g)?.length, 2);

	// move swaps adjacent siblings
	const r6 = patchHtml(SAMPLE_HTML, { op: "move", nodeId: p.nodeId, direction: "up" });
	assert.ok(r6.changed);
	assert.ok(r6.html.indexOf('<p class="lead">') < r6.html.indexOf('<h1 class="hero"'));

	// delete removes the element
	const r7 = patchHtml(SAMPLE_HTML, { op: "delete", nodeId: p.nodeId });
	assert.ok(r7.changed);
	assert.equal(r7.html.includes("Join us for demos and snacks."), false);
});

test("design core: note, status, prompt formatters and blank template", () => {
	const blank = blankDesignHtml("Event Poster", "flyer-a4");
	assert.match(blank, /name="pine-artboard" content="794x1123"/);
	assert.match(blank, /Event Poster/);

	const state = {
		open: true,
		files: ["flyer.html"],
		activeFile: "flyer.html",
		preset: "flyer-a4" as const,
		selection: {
			file: "flyer.html",
			nodeId: "n5",
			tag: "h1",
			classes: ["hero"],
			selector: "main#flyer > h1.hero",
			lines: { start: 18, end: 18 },
			text: "Spring Meetup",
			styles: { "font-size": "48px", color: "rgb(17, 17, 17)" },
			rect: { x: 40, y: 60, width: 420, height: 64 },
		},
		pins: [
			{
				id: "p1",
				file: "flyer.html",
				nodeId: "n5",
				tag: "h1",
				selector: "main#flyer > h1.hero",
				lines: { start: 18, end: 18 },
				text: "Spring Meetup",
				note: "Make this bolder and warm terracotta",
				x: 120,
				y: 80,
				at: Date.now(),
			},
		],
		updatedAt: Date.now(),
	};

	const note = formatDesignNote(state);
	assert.ok(note);
	assert.match(note, /flyer\.html/);
	assert.match(note, /main#flyer > h1\.hero/);
	assert.match(note, /lines 18/);
	assert.match(note, /1 pinned annotation/);

	const status = formatDesignStatus(state);
	assert.match(status, /Design pane: open/);
	assert.match(status, /Make this bolder and warm terracotta/);

	const prompt = formatDesignPinsForPrompt(state.pins);
	assert.match(prompt, /\[Design annotations\]/);
	assert.match(prompt, /1\. flyer\.html:18/);
	assert.match(prompt, /Make this bolder and warm terracotta/);
});

test("workspace-view: listDesignFiles, bundleDesignFile (with traversal/symlink blocks), and exportStandaloneHtml", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pine-design-ws-"));
	const outside = fs.mkdtempSync(path.join(os.tmpdir(), "pine-design-out-"));
	try {
		fs.writeFileSync(path.join(outside, "secret.png"), Buffer.from("SECRET"));
		fs.mkdirSync(path.join(tmp, "assets"), { recursive: true });
		fs.mkdirSync(path.join(tmp, "node_modules/pkg"), { recursive: true });
		fs.writeFileSync(path.join(tmp, "node_modules/pkg/ignored.html"), "<h1>skip</h1>");
		fs.writeFileSync(path.join(tmp, "assets/logo.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>`);
		fs.writeFileSync(path.join(tmp, "assets/theme.css"), `.hero { background-image: url("./logo.svg"); }`);
		fs.symlinkSync(path.join(outside, "secret.png"), path.join(tmp, "assets/escape.png"));
		fs.writeFileSync(
			path.join(tmp, "flyer.html"),
			`<!doctype html><html><head><link rel="stylesheet" href="assets/theme.css"></head><body><img src="assets/logo.svg"><img src="../secret.png"><img src="assets/escape.png"></body></html>`,
		);

		const list = listDesignFiles(tmp);
		assert.deepEqual(list, ["flyer.html"]);

		const bundle = bundleDesignFile(tmp, "flyer.html");
		assert.ok(bundle);
		assert.equal(bundle.file, "flyer.html");
		assert.ok(bundle.assets["assets/theme.css"], "bundles local stylesheet");
		assert.ok(bundle.assets["assets/logo.svg"], "bundles nested CSS and img asset");
		assert.equal(bundle.assets["../secret.png"], undefined, "blocks parent traversal");
		assert.equal(bundle.assets["assets/escape.png"], undefined, "blocks symlink escaping root");

		const exported = exportStandaloneHtml(tmp, "flyer.html");
		assert.ok(exported);
		assert.equal(exported.name, "flyer.html");
		assert.ok(exported.html.includes("<style>"), "inlines local stylesheet");
		assert.ok(exported.html.includes("data:image/svg+xml;base64,"), "inlines local svg as data URI");
		assert.equal(exported.html.includes("SECRET"), false, "never leaks escaped files");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
		fs.rmSync(outside, { recursive: true, force: true });
	}
});

test("daemon end-to-end: design workspaces, design tool, HTTP endpoints, contextNote selection awareness, and untrusted exclusion", async (t) => {
	const h = await harness({
		pine: { main: "main", http: { port: 0 } },
		agents: { main: {} },
	});
	t.after(() => h.close());

	const base = `http://127.0.0.1:${h.pine.http!.port}`;
	const get = async (url: string) => {
		const res = await fetch(base + url, { headers: { authorization: `Bearer ${h.pine.token}` } });
		return { status: res.status, body: (await res.json()) as any };
	};
	const post = async (url: string, body: unknown) => {
		const res = await fetch(base + url, {
			method: "POST",
			headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		return { status: res.status, body: (await res.json()) as any };
	};

	const wsDir = path.join(h.pine.agents.designsDir("main")!, "meetup");
	fs.mkdirSync(wsDir, { recursive: true });
	fs.writeFileSync(path.join(wsDir, "poster.html"), SAMPLE_HTML);

	const session = "design-e2e";

	// Listen for pine/design bus event when agent opens design mode.
	const events: unknown[] = [];
	const unsub = h.pine.bus.subscribe("pine/design", (ev) => void events.push(ev.payload));
	t.after(unsub);

	// 1. Agent calls design tool with action: "list" and "open".
	const r1 = await h.pine.agents.run({
		agent: "main",
		session,
		trust: "owner",
		prompt: mockMsg([
			{ tools: [{ name: "design", args: { action: "list" } }, { name: "design", args: { action: "open", workspace: "meetup", file: "poster.html", preset: "flyer-a4" } }] },
			{ text: "OPENED-DESIGN" },
		]),
	});
	assert.equal(r1.text, "OPENED-DESIGN");
	assert.ok(events.some((p: any) => p.agent === "main" && p.session === session && p.source === "agent" && p.state?.open === true && p.state?.workspace === "meetup" && p.state?.activeFile === "poster.html"));

	// 2. HTTP GET /agents/:id/design and /design/* endpoints return live state, workspaces, bundle, export.
	const getRes = await get(`/agents/main/design?session=${session}`);
	assert.equal(getRes.status, 200);
	assert.equal(getRes.body.open, true);
	assert.equal(getRes.body.workspace, "meetup");
	assert.equal(getRes.body.activeFile, "poster.html");
	assert.equal(getRes.body.preset, "flyer-a4");

	const listRes = await get("/agents/main/design/workspaces");
	assert.equal(listRes.status, 200);
	assert.equal(listRes.body.workspaces.length, 1);
	assert.equal(listRes.body.workspaces[0].slug, "meetup");
	assert.equal(listRes.body.workspaces[0].frames[0].file, "poster.html");

	const bundleRes = await get("/agents/main/design/bundle?workspace=meetup&file=poster.html");
	assert.equal(bundleRes.status, 200);
	assert.equal(bundleRes.body.file, "poster.html");
	assert.ok(bundleRes.body.html.includes("Spring Meetup"));

	const exportRes = await get("/agents/main/design/export?workspace=meetup&file=poster.html");
	assert.equal(exportRes.status, 200);
	assert.equal(exportRes.body.name, "poster.html");

	// 3. UI posts an element selection and pin via POST /agents/:id/design.
	const postRes = await post("/agents/main/design", {
		session,
		selection: {
			file: "poster.html",
			nodeId: "n4",
			tag: "h1",
			classes: ["hero"],
			selector: "main#flyer > h1.hero",
			lines: { start: 18, end: 18 },
			text: "Spring Meetup",
			styles: { "font-size": "48px", color: "rgb(17, 17, 17)" },
		},
		pins: [
			{
				id: "pin-1",
				file: "poster.html",
				nodeId: "n4",
				tag: "h1",
				selector: "main#flyer > h1.hero",
				lines: { start: 18, end: 18 },
				note: "Center this headline",
				x: 100,
				y: 50,
				at: Date.now(),
			},
		],
	});
	assert.equal(postRes.status, 200);
	assert.equal(postRes.body.selection?.selector, "main#flyer > h1.hero");
	assert.equal(postRes.body.pins.length, 1);

	// 4. Next agent turn receives the workspace path & selection in <pine-note> AND can read full details via design({ action: "status" }).
	const reqBefore = h.mock.state.requests.length;
	const r2 = await h.pine.agents.run({
		agent: "main",
		session,
		trust: "owner",
		prompt: mockMsg([
			{ tools: [{ name: "design", args: { action: "status" } }, { name: "design", args: { action: "clear_pins" } }] },
			{ text: "SAW-SELECTION" },
		]),
	});
	assert.equal(r2.text, "SAW-SELECTION");
	const turnReq = h.mock.state.requests[reqBefore];
	const notes = notesOf(turnReq).join("\n");
	assert.match(notes, /Design pane is open/, "agent prompt includes design pane note");
	assert.match(notes, /meetup/, "agent prompt includes workspace slug");
	assert.match(notes, /main#flyer > h1\.hero/, "agent prompt includes currently selected element");
	assert.match(notes, /1 pinned annotation/, "agent prompt includes pin count");

	// Pins were cleared by design({ action: "clear_pins" }).
	const afterClear = await get(`/agents/main/design?session=${session}`);
	assert.equal(afterClear.body.pins.length, 0);

	// 5. Untrusted runs never receive the design tool.
	const untrustedBefore = h.mock.state.requests.length;
	await h.pine.agents.run({ agent: "main", session: "ext-1", trust: "untrusted", prompt: mockMsg([{ text: "UNTRUSTED-OK" }]) });
	const untrustedReq = h.mock.state.requests[untrustedBefore];
	assert.equal(h.toolsOffered(untrustedReq).includes("design"), false, "untrusted session must not have design tool");
});

test("design JS bundling, stripScripts: false instrumentation, and dyn* nodeId sanitization", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pine-design-js-"));
	try {
		fs.mkdirSync(path.join(tmp, "js"), { recursive: true });
		fs.writeFileSync(path.join(tmp, "js/app.js"), "console.log('ok');");
		fs.writeFileSync(path.join(tmp, "js/mod.mjs"), "export const x = 1;");
		const rawHtml = `<!doctype html><html><body><noscript>Need JS</noscript><div id="root"></div><button onclick="go()">Go</button><script src="js/app.js"></script><script type="module" src="js/mod.mjs"></script></body></html>`;
		fs.writeFileSync(path.join(tmp, "app.html"), rawHtml);

		const bundle = bundleDesignFile(tmp, "app.html");
		assert.ok(bundle);
		assert.equal(bundle.assets["js/app.js"]?.mime, "text/javascript; charset=utf-8");
		assert.equal(bundle.assets["js/mod.mjs"]?.mime, "text/javascript; charset=utf-8");

		const inst = instrumentHtml(rawHtml, {
			baseFile: "app.html",
			assetMap: { "js/app.js": "pine-asset://js/app.js", "js/mod.mjs": "pine-asset://js/mod.mjs" },
			stripScripts: false,
		});
		assert.match(inst.html, /<script src="pine-asset:\/\/js\/app\.js">/);
		assert.match(inst.html, /<script type="module" src="pine-asset:\/\/js\/mod\.mjs">/);
		assert.match(inst.html, /onclick="go\(\)"/);
		assert.doesNotMatch(inst.html, /<script[^>]*data-pine-id=/);
		assert.doesNotMatch(inst.html, /<noscript[^>]*data-pine-id=/);
		assert.match(inst.html, /<div id="root" data-pine-id="n\d+">/);

		const state = sanitizeDesignState({
			open: true,
			activeFile: "app.html",
			selection: { file: "app.html", nodeId: "dyn12", tag: "h1", classes: [], selector: "#js-title" },
			pins: [{ id: "p1", file: "app.html", nodeId: "dyn12", tag: "h1", selector: "#js-title", note: "Larger font", x: 10, y: 20, at: 1 }],
		});
		assert.equal(state.selection?.nodeId, "dyn12", "preserves dyn* nodeId on JS-rendered selection");
		assert.equal(state.pins[0]?.nodeId, "dyn12", "preserves dyn* nodeId on JS-rendered pin");

		// Explicit activeFile: null must keep activeFile undefined even if files list still has entries.
		const closed = sanitizeDesignState({ activeFile: null }, { ...state, files: ["app.html"] });
		assert.equal(closed.activeFile, undefined, "activeFile: null is respected");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("per-agent designs/: file/folder import rules, multi-frame canvas, cross-agent isolation, storage clear, and auto cleanup", async (t) => {
	const h = await harness({
		pine: { main: "main", http: { port: 0 }, cleanup: { designDays: 7 } },
		agents: { main: {}, coder: {} },
	});
	t.after(() => h.close());

	const base = `http://127.0.0.1:${h.pine.http!.port}`;
	const get = async (url: string) => {
		const res = await fetch(base + url, { headers: { authorization: `Bearer ${h.pine.token}` } });
		return { status: res.status, body: (await res.json()) as any };
	};
	const post = async (url: string, body: unknown) => {
		const res = await fetch(base + url, {
			method: "POST",
			headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		return { status: res.status, body: (await res.json()) as any };
	};

	const mainAgent = h.pine.cfg.agents.main;
	const coderAgent = h.pine.cfg.agents.coder;

	// Sandbox roots: each agent owns its own designs/ and blocks other agents' designs/ (Rule 15).
	const mainRoots = rootsFor(h.pine.cfg, mainAgent);
	const coderRoots = rootsFor(h.pine.cfg, coderAgent);
	assert.ok(mainRoots.ownedWrite.includes(agentDesignsDir(mainAgent)), "main can write own designs/");
	assert.ok(coderRoots.others.includes(agentDesignsDir(mainAgent)), "coder is blocked from main's designs/");

	// Untracked index.html in regular workspace/ does NOT appear in agents/<id>/designs/.
	fs.writeFileSync(path.join(h.workspace("main"), "index.html"), "<html><body>workspace index</body></html>");
	assert.deepEqual((await get("/agents/main/design/workspaces")).body.workspaces, []);
	assert.deepEqual((await get("/agents/coder/design/workspaces")).body.workspaces, []);

	// Single-file import: HTML (>2 MB) + binary PNG image copied into agents/main/designs/<workspace>/.
	const largeHtml = `<!doctype html><html><head><meta name="pine-artboard" content="794x1123" data-label="Portrait"></head><body><h1>Big</h1><!-- ${"a".repeat(2_500_000)} --></body></html>`;
	const htmlImp = await post("/agents/main/design/import-file", { name: "large-flyer.html", data: largeHtml, encoding: "utf8" });
	assert.equal(htmlImp.status, 200, "accepts large HTML import");
	const slug = htmlImp.body.workspace.slug;
	assert.equal(htmlImp.body.frame.kind, "html");
	assert.equal(htmlImp.body.frame.width, 794);
	assert.equal(htmlImp.body.frame.height, 1123);

	// 1x1 valid PNG (base64)
	const png1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
	const imgImp = await post("/agents/main/design/import-file", { workspace: slug, name: "mood.png", data: png1x1, encoding: "base64" });
	assert.equal(imgImp.status, 200);
	assert.equal(imgImp.body.frame.kind, "image");
	assert.equal(imgImp.body.workspace.frames.length, 2, "HTML and image sit side-by-side in the same workspace");
	assert.ok(imgImp.body.workspace.frames[1].x > 0, "second frame auto-placed beside first");

	// Serve image asset via /agents/:id/design/asset.
	const assetRes = await fetch(`${base}/agents/main/design/asset?workspace=${encodeURIComponent(slug)}&file=mood.png`, {
		headers: { authorization: `Bearer ${h.pine.token}` },
	});
	assert.equal(assetRes.status, 200);
	assert.equal(assetRes.headers.get("content-type"), "image/png");

	// Bundling >2 MB HTML works without truncation.
	const bundleRes = await get(`/agents/main/design/bundle?workspace=${encodeURIComponent(slug)}&file=large-flyer.html`);
	assert.equal(bundleRes.status, 200);
	assert.equal(bundleRes.body.truncated, undefined);
	assert.equal(bundleRes.body.html.length, largeHtml.length);

	// Coder's workspaces stay isolated.
	assert.deepEqual((await get("/agents/coder/design/workspaces")).body.workspaces, []);

	// Folder import WITHOUT index.html at root MUST fail with a sensible error and copy NOTHING.
	const badFolder = fs.mkdtempSync(path.join(os.tmpdir(), "pine-design-noindex-"));
	t.after(() => fs.rmSync(badFolder, { recursive: true, force: true }));
	fs.writeFileSync(path.join(badFolder, "other.html"), "<h1>No index here</h1>");
	const badRes = await post("/agents/main/design/import-folder", { sourceDir: badFolder });
	assert.equal(badRes.status, 400);
	assert.match(badRes.body.error, /index\.html/i);
	assert.equal((await get("/agents/main/design/workspaces")).body.workspaces.length, 1, "failed folder import copied nothing");

	// Folder import WITH index.html copies the folder and indexes index.html.
	const goodFolder = fs.mkdtempSync(path.join(os.tmpdir(), "pine-design-withindex-"));
	t.after(() => fs.rmSync(goodFolder, { recursive: true, force: true }));
	fs.mkdirSync(path.join(goodFolder, "assets"));
	fs.writeFileSync(path.join(goodFolder, "index.html"), `<!doctype html><html><body><img src="assets/logo.svg"><h1>Indexed</h1></body></html>`);
	fs.writeFileSync(path.join(goodFolder, "assets/logo.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"></svg>`);
	const goodRes = await post("/agents/main/design/import-folder", { sourceDir: goodFolder, name: "Brand Site" });
	assert.equal(goodRes.status, 200);
	assert.equal(goodRes.body.workspace.slug, "brand-site");
	assert.deepEqual(
		goodRes.body.workspace.frames.map((f: any) => f.file),
		["index.html"],
	);
	assert.equal(fs.existsSync(path.join(agentDesignsDir(mainAgent), "brand-site/assets/logo.svg")), true);

	// Storage reports main's designs bytes.
	const st = await h.pine.agents.storage();
	const mainStorage = st.agents.find((a) => a.id === "main")!;
	assert.ok(mainStorage.designs > 2_000_000, "storage() accounts for designs/");

	// Auto cleanup: mark brand-site as 20 days old and large-flyer as 20 days old, open large-flyer in a conversation.
	const oldTime = new Date(Date.now() - 20 * 86_400_000);
	const backdateTree = (dir: string) => {
		for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, e.name);
			if (e.isDirectory()) backdateTree(full);
			fs.utimesSync(full, oldTime, oldTime);
		}
		fs.utimesSync(dir, oldTime, oldTime);
	};
	backdateTree(path.join(agentDesignsDir(mainAgent), slug));
	backdateTree(path.join(agentDesignsDir(mainAgent), "brand-site"));
	h.pine.agents.setDesign("main", "active-sess", { open: true, workspace: slug }, "owner");

	const tidy = await h.pine.agents.tidyNow("main");
	assert.equal(tidy.designs, 1, "pruned stale unreferenced brand-site workspace");
	assert.equal(fs.existsSync(path.join(agentDesignsDir(mainAgent), "brand-site")), false);
	assert.equal(fs.existsSync(path.join(agentDesignsDir(mainAgent), slug)), true, "active open workspace is never pruned");

	// clearStorage("main", "designs") clears all remaining designs and resets open design state.
	const freed = await h.pine.agents.clearStorage("main", "designs");
	assert.ok(freed > 2_000_000);
	assert.deepEqual((await get("/agents/main/design/workspaces")).body.workspaces, []);
	assert.equal(h.pine.agents.designOf("main", "active-sess").workspace, undefined);
});

test("design export: PDF + PNG rendering via helper, HTTP endpoint, secret-free env, and design tool", async (t) => {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-design-export-test-")));
	t.after(() => {
		designExporting.program = undefined;
		designExporting.timeoutMs = undefined;
		fs.rmSync(dir, { recursive: true, force: true });
	});

	// Tiny stand-in for mcp/design-export.ts: verifies stdin JSON, writes valid PDF/PNG bytes, logs env keys.
	const standInPath = path.join(dir, "export-standin.mjs");
	const logPath = path.join(dir, "jobs.jsonl");
	fs.writeFileSync(
		standInPath,
		`import fs from "node:fs";
let raw = "";
process.stdin.setEncoding("utf8");
for await (const c of process.stdin) raw += c;
const job = JSON.parse(raw.split("\\n")[0]);
const html = fs.readFileSync(job.input, "utf8");
fs.appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ job, htmlLen: html.length, hasInlineBg: html.includes("data:image/svg+xml;base64,"), envKeys: Object.keys(process.env) }) + "\\n");
if (html.includes("FORCE_ERROR")) {
	process.stdout.write(JSON.stringify({ ok: false, error: "simulated browser failure" }) + "\\n");
	process.exit(0);
}
if (html.includes("FORCE_HANG")) {
	setTimeout(() => {}, 60_000);
} else {
	const bytes = job.format === "pdf"
		? Buffer.from("%PDF-1.4\\n%mock-" + job.width + "x" + job.height + "\\n%%EOF\\n")
		: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, job.scale & 0xff]);
	fs.writeFileSync(job.output, bytes);
	process.stdout.write(JSON.stringify({ ok: true, bytes: bytes.length }) + "\\n");
}
`,
	);
	designExporting.program = [process.execPath, standInPath];
	designExporting.timeoutMs = 5000;

	// Helper filename normalization
	assert.equal(exportFileName("flyer.html", "pdf"), "flyer.pdf");
	assert.equal(exportFileName("sub/poster.HTM", "png"), "poster.png");
	assert.equal(exportFileName("../weird.html", "pdf"), "weird.pdf");

	// classify(): design export is a local write (refused in plan mode), whereas list/status remain look.
	const dummyCtx = {
		cwd: dir,
		roots: { workspace: dir, sandboxHome: dir, ownedWrite: [dir], others: [] },
		shellReaches: false,
		reachable: () => false,
		tainted: false,
	} as any;
	assert.equal(classify("design", { action: "export", format: "pdf" }, dummyCtx).cls, "local");
	assert.equal(classify("design", { action: "status" }, dummyCtx).cls, "look");

	// Secret isolation: daemon env secrets must never reach the helper process.
	process.env.PINE_TEST_EXPORT_SECRET = "never-leak-me";
	t.after(() => delete process.env.PINE_TEST_EXPORT_SECRET);

	// Direct renderDesignExport error & timeout handling.
	await assert.rejects(
		renderDesignExport({ html: "<html>FORCE_ERROR</html>", fileName: "bad.html", format: "pdf", width: 794, height: 1123 }),
		/simulated browser failure/,
	);
	designExporting.timeoutMs = 250;
	await assert.rejects(
		renderDesignExport({ html: "<html>FORCE_HANG</html>", fileName: "hang.html", format: "png", width: 800, height: 600 }),
		/did not finish within/,
	);
	designExporting.timeoutMs = 5000;

	// End-to-end HTTP POST /agents/:id/design/export + design tool action: "export".
	const h = await harness({ pine: { main: "main", http: { port: 0 } }, agents: { main: {} } });
	t.after(() => h.close());
	const base = `http://127.0.0.1:${h.pine.http!.port}`;

	const wsDir = path.join(agentDesignsDir(h.pine.cfg.agents.main), "print-flyer");
	fs.mkdirSync(wsDir, { recursive: true });
	fs.writeFileSync(path.join(wsDir, "bg.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>`);
	fs.writeFileSync(
		path.join(wsDir, "flyer.html"),
		`<!doctype html><html><head><meta name="pine-artboard" content="794x1123" data-label="A4 Flyer"></head><body style="background: url('./bg.svg')"><h1>Print Ready</h1></body></html>`,
	);

	// Inline style url() is embedded in standalone export.
	const standalone = exportStandaloneHtml(wsDir, "flyer.html");
	assert.ok(standalone?.html.includes("data:image/svg+xml;base64,"), "inlines style url() assets");

	// POST /agents/main/design/export (PDF)
	const pdfRes = await fetch(`${base}/agents/main/design/export`, {
		method: "POST",
		headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" },
		body: JSON.stringify({ workspace: "print-flyer", file: "flyer.html", format: "pdf" }),
	});
	assert.equal(pdfRes.status, 200);
	assert.equal(pdfRes.headers.get("content-type"), "application/pdf");
	assert.match(pdfRes.headers.get("content-disposition") ?? "", /filename="flyer\.pdf"/);
	const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
	assert.match(pdfBytes.toString("utf8"), /^%PDF-1\.4\n%mock-794x1123/);

	// POST /agents/main/design/export (PNG at 3x)
	const pngRes = await fetch(`${base}/agents/main/design/export`, {
		method: "POST",
		headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" },
		body: JSON.stringify({ workspace: "print-flyer", file: "flyer.html", format: "png", width: 1080, height: 1080, scale: 3 }),
	});
	assert.equal(pngRes.status, 200);
	assert.equal(pngRes.headers.get("content-type"), "image/png");
	assert.match(pngRes.headers.get("content-disposition") ?? "", /filename="flyer\.png"/);
	const pngBytes = Buffer.from(await pngRes.arrayBuffer());
	assert.equal(pngBytes[0], 0x89);
	assert.equal(pngBytes[1], 0x50);
	assert.equal(pngBytes[8], 3);

	// Rejects invalid format and missing files cleanly.
	const badFmt = await fetch(`${base}/agents/main/design/export`, {
		method: "POST",
		headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" },
		body: JSON.stringify({ workspace: "print-flyer", file: "flyer.html", format: "exe" }),
	});
	assert.equal(badFmt.status, 400);

	const missing = await fetch(`${base}/agents/main/design/export`, {
		method: "POST",
		headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" },
		body: JSON.stringify({ workspace: "print-flyer", file: "nope.html", format: "pdf" }),
	});
	assert.equal(missing.status, 404);

	// Agent design tool: action "export" writes into <workspace>/exports/<name>.pdf without polluting frames.
	const res = await h.pine.agents.run({
		agent: "main",
		session: "export-test",
		trust: "owner",
		prompt: mockMsg([
			{ tools: [{ name: "design", args: { action: "export", workspace: "print-flyer", file: "flyer.html", format: "pdf" } }] },
			{ text: "EXPORTED-BY-TOOL" },
		]),
	});
	assert.equal(res.text, "EXPORTED-BY-TOOL");
	const exportedPath = path.join(wsDir, "exports", "flyer.pdf");
	assert.equal(fs.existsSync(exportedPath), true, "saved PDF inside workspace exports/");
	assert.match(fs.readFileSync(exportedPath, "utf8"), /^%PDF-1\.4/);

	// Verify helper never saw daemon secret env and received inlined SVG asset.
	const logged = fs.readFileSync(logPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
	assert.ok(logged.length >= 3);
	for (const entry of logged) {
		assert.equal(entry.envKeys.includes("PINE_TEST_EXPORT_SECRET"), false, "daemon secrets never leak into export helper");
	}
	assert.equal(logged[logged.length - 1].hasInlineBg, true);
});
