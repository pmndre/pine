// Design mode in the desktop store (no window): opening/closing workspaces via /design or agent
// tool calls, multi-frame workspace CRUD, folder import validation, syncing element selection and
// annotation pins, and attaching pins to submitted prompts.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { designExporting } from "../../../src/design-export.ts";
import { mockMsg, textOf } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

function lastUserPrompt(p: Page, needle: string): string | undefined {
	for (const r of [...p.h.mock.state.requests].reverse()) {
		const said = r.body.messages.filter((m: any) => m.role === "user").map((m: any) => textOf(m.content)).find((t: string) => t.includes(needle));
		if (said !== undefined) return said;
	}
	return undefined;
}

test("design pane opens a workspace via /design, syncs pins into submitted prompt, and clears pins", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	const tab = p.tab();
	await p.until(() => tab.loaded, "tab loaded");

	const wsDir = path.join(p.h.pine.agents.designsDir("main")!, "spring-flyer");
	fs.mkdirSync(wsDir, { recursive: true });
	fs.writeFileSync(path.join(wsDir, "flyer.html"), `<!doctype html><html><body><h1 class="title">Hello</h1></body></html>`);

	// Open Design in the code panel via /design spring-flyer
	const { runSlash } = await p.load<typeof import("../../src/commands.ts")>("commands.ts");
	await runSlash("design spring-flyer", tab);
	await p.until(() => p.store.shown("code") && p.store.codeView === "design" && tab.design.open && tab.design.workspace === "spring-flyer", "design opened in code panel on spring-flyer");

	// Select an element and add an annotation pin.
	await p.store.updateDesign(tab, {
		activeFile: "flyer.html",
		selection: {
			file: "flyer.html",
			nodeId: "n2",
			tag: "h1",
			classes: ["title"],
			selector: "body > h1.title",
			lines: { start: 1, end: 1 },
			text: "Hello",
		},
	});
	await p.store.addDesignPin(tab, {
		file: "flyer.html",
		nodeId: "n2",
		tag: "h1",
		selector: "body > h1.title",
		lines: { start: 1, end: 1 },
		text: "Hello",
		note: "Use Playfair Display and make it larger",
		x: 100,
		y: 40,
	});
	assert.equal(tab.design.pins.length, 1);

	// Submitting a message prepends formatted design annotations and clears pins.
	await p.store.submit(tab, mockMsg([{ text: "DESIGN-DONE" }], "Please update the flyer "));
	await p.until(() => p.answers().includes("DESIGN-DONE") && !tab.busy, "agent answered design feedback");

	const prompt = lastUserPrompt(p, "Please update the flyer");
	assert.ok(prompt, "prompt reached model");
	assert.match(prompt, /\[Design annotations\]/);
	assert.match(prompt, /Use Playfair Display and make it larger/);
	assert.equal(tab.design.pins.length, 0, "pins cleared after submit");

	// /design off closes the code panel and persists open: false.
	await runSlash("design off", tab);
	await p.until(() => !p.store.shown("code") && !tab.design.open, "design closed");
});

test("agent calling design tool automatically opens the multi-frame Design workspace over SSE", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	const tab = p.tab();
	await p.until(() => tab.loaded, "tab loaded");

	const wsDir = path.join(p.h.pine.agents.designsDir("main")!, "campaign");
	fs.mkdirSync(wsDir, { recursive: true });
	fs.writeFileSync(path.join(wsDir, "poster.html"), `<!doctype html><html><body><h1>Poster</h1></body></html>`);
	fs.writeFileSync(path.join(wsDir, "landscape.html"), `<!doctype html><html><body><h1>Landscape</h1></body></html>`);

	assert.equal(p.store.shown("code") && p.store.codeView === "design", false);

	await p.store.submit(
		tab,
		mockMsg(
			[
				{ tools: [{ name: "design", args: { action: "open", workspace: "campaign", files: ["poster.html", "landscape.html"], preset: "square" } }] },
				{ text: "OPENED-BY-AGENT" },
			],
			"design a campaign ",
		),
	);
	await p.until(() => p.answers().includes("OPENED-BY-AGENT") && !tab.busy, "agent turn finished");
	await p.until(
		() =>
			p.store.shown("code") &&
			p.store.codeView === "design" &&
			tab.design.workspace === "campaign" &&
			tab.design.files.includes("poster.html") &&
			tab.design.files.includes("landscape.html"),
		"design tab auto-opened in code panel with both frames from agent tool call",
	);
});

test("workspace and frame CRUD, folder import validation, and clearing stale selection on workspace switch", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	const tab = p.tab();
	await p.until(() => tab.loaded, "tab loaded");

	const { api } = await p.load<typeof import("../../src/api.ts")>("api.ts");
	const { runSlash } = await p.load<typeof import("../../src/commands.ts")>("commands.ts");

	// Create a blank workspace with an A4 flyer frame.
	const created = await api.createDesignWorkspace(tab.agent, { name: "Launch Kit", preset: "flyer-a4" });
	assert.equal(created.workspace.slug, "launch-kit");
	assert.equal(created.workspace.frames.length, 1);
	const firstFile = created.workspace.frames[0].file;

	await p.store.openDesign(tab, created.workspace.slug, firstFile);
	const bundle = await api.designBundle(tab.agent, created.workspace.slug, firstFile);
	assert.match(bundle.html, /794x1123/);

	// Rename, duplicate, and delete a frame via workspace frame endpoints.
	const renamed = await api.renameDesignFrame(tab.agent, created.workspace.slug, firstFile, "hero.html");
	assert.equal(renamed.file, "hero.html");

	const dup = await api.duplicateDesignFrame(tab.agent, created.workspace.slug, "hero.html");
	assert.equal(dup.workspace.frames.length, 2);

	const afterDel = await api.deleteDesignFrame(tab.agent, created.workspace.slug, dup.frame.file);
	assert.equal(afterDel.workspace.frames.length, 1);

	// `/code files` and `/code design` switch views inside the same code panel.
	await runSlash("code files", tab);
	assert.equal(p.store.codeView, "files");
	await runSlash("code design", tab);
	assert.equal(p.store.codeView, "design");

	// Folder import without index.html rejects with clear error.
	const badDir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-page-bad-dir-"));
	t.after(() => fs.rmSync(badDir, { recursive: true, force: true }));
	fs.writeFileSync(path.join(badDir, "notes.html"), "<h1>Not index</h1>");
	await assert.rejects(() => api.importDesignFolder(tab.agent, badDir), /index\.html/i);

	// Switching to a second workspace clears stale element selection from the first workspace.
	const second = await api.createDesignWorkspace(tab.agent, { name: "Second Board", preset: "slide" });
	await p.store.updateDesign(tab, {
		selection: { file: "hero.html", nodeId: "dyn1", tag: "h1", classes: [], selector: "#title" },
	});
	assert.equal(tab.design.selection?.nodeId, "dyn1");
	await p.store.openDesign(tab, second.workspace.slug);
	assert.equal(tab.design.workspace, second.workspace.slug);
	assert.equal(tab.design.selection, undefined, "stale selection cleared when switching workspaces");
});

test("switching between a session without a design and back restores the last active workspace", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	const tabA = p.tab();
	await p.until(() => tabA.loaded, "tabA loaded");

	const { api } = await p.load<typeof import("../../src/api.ts")>("api.ts");
	const created = await api.createDesignWorkspace(tabA.agent, { name: "Session Restore", preset: "flyer-a4" });
	const firstFile = created.workspace.frames[0].file;

	await p.store.openDesign(tabA, created.workspace.slug, firstFile);
	assert.equal(tabA.design.workspace, created.workspace.slug);

	// Open a second tab without any design workspace and switch to it.
	await p.store.openTab(tabA.agent, "no-design-tab", true, true, undefined, true);
	const tabB = p.tab();
	assert.notEqual(tabB.session, tabA.session);
	assert.equal(tabB.design.workspace, undefined, "tab without a design starts with an empty canvas");

	// Switch back to tabA: its last active workspace is still loaded.
	p.store.activate(tabA);
	await p.until(() => p.tab().session === tabA.session && p.tab().design.workspace === created.workspace.slug, "tabA restored active workspace");

	// Closing and reopening tabA from the daemon (/open) also restores its last active workspace.
	const savedSession = tabA.session;
	p.store.closeTab(tabA);
	await p.store.openTab(tabB.agent, savedSession, true, true);
	await p.until(() => p.tab().session === savedSession && p.tab().loaded && p.tab().design.workspace === created.workspace.slug, "reopened session loaded last active design workspace from /open");
});

test("api.designExportFile exports PDF and PNG through the control API", async (t) => {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-page-export-")));
	const standIn = path.join(dir, "standin.mjs");
	fs.writeFileSync(
		standIn,
		`import fs from "node:fs";
let raw = "";
for await (const c of process.stdin) raw += c;
const job = JSON.parse(raw.split("\\n")[0]);
const data = job.format === "pdf" ? Buffer.from("%PDF-1.4\\n%page\\n") : Buffer.from([0x89, 0x50, 0x4e, 0x47]);
fs.writeFileSync(job.output, data);
process.stdout.write(JSON.stringify({ ok: true, bytes: data.length }) + "\\n");
`,
	);
	designExporting.program = [process.execPath, standIn];
	t.after(() => {
		designExporting.program = undefined;
		fs.rmSync(dir, { recursive: true, force: true });
	});

	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "tab loaded");

	const { api } = await p.load<typeof import("../../src/api.ts")>("api.ts");
	const created = await api.createDesignWorkspace(tab.agent, { name: "Flyer Out", preset: "flyer-a4" });
	const file = created.workspace.frames[0].file;

	const pdf = await api.designExportFile(tab.agent, { workspace: created.workspace.slug, file, format: "pdf", width: 794, height: 1123 });
	assert.equal(pdf.mime, "application/pdf");
	assert.equal(Buffer.from(pdf.base64, "base64").toString("utf8"), "%PDF-1.4\n%page\n");

	const png = await api.designExportFile(tab.agent, { workspace: created.workspace.slug, file, format: "png", width: 794, height: 1123, scale: 2 });
	assert.equal(png.mime, "image/png");
	assert.deepEqual([...Buffer.from(png.base64, "base64")], [0x89, 0x50, 0x4e, 0x47]);
});
