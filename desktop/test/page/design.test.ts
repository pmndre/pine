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
	assert.doesNotMatch(prompt, /\[Design selection\]/);
	assert.equal(tab.design.pins.length, 0, "pins cleared after submit");
	assert.equal(tab.design.selection, undefined, "selection cleared after submit");
	const sent = tab.items.findLast((i) => i.t === "user")!;
	assert.ok(sent.text.startsWith("Please update the flyer"), "user item keeps clean typed text");
	assert.ok(!sent.text.includes("[Design annotations]"), "formatted block not duplicated into user item text");
	assert.equal(sent.design?.pins?.length, 1);
	assert.equal(sent.design?.pins?.[0]?.note, "Use Playfair Display and make it larger");
	assert.equal(sent.design?.selection, undefined, "redundant selection omitted when pin targets same element");

	// /design off closes the code panel and persists open: false.
	await runSlash("design off", tab);
	await p.until(() => !p.store.shown("code") && !tab.design.open, "design closed");
});

test("selecting a <div> attaches [Design selection] to idle and steered prompts, survives reload, and clears selection", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	const tab = p.tab();
	await p.until(() => tab.loaded, "tab loaded");

	const wsDir = path.join(p.h.pine.agents.designsDir("main")!, "card-layout");
	fs.mkdirSync(wsDir, { recursive: true });
	fs.writeFileSync(path.join(wsDir, "card.html"), `<!doctype html><html><body><div id="hero" class="card">Hero</div></body></html>`);

	await p.store.openDesign(tab, "card-layout", "card.html");
	const divSelection = {
		file: "card.html",
		nodeId: "n2",
		tag: "div",
		id: "hero",
		classes: ["card"],
		selector: "body > div#hero.card",
		lines: { start: 1, end: 1 },
		text: "Hero",
		source: "canvas" as const,
	};
	await p.store.updateDesign(tab, { activeFile: "card.html", selection: divSelection });
	assert.equal(tab.design.selection?.tag, "div");

	// Idle submit with a selected <div>.
	await p.store.submit(tab, mockMsg([{ text: "IDLE-DIV-DONE" }], "Center this container "));
	await p.until(() => p.answers().includes("IDLE-DIV-DONE") && !tab.busy, "idle div answer");

	const idlePrompt = lastUserPrompt(p, "Center this container");
	assert.ok(idlePrompt, "idle prompt reached model");
	assert.match(idlePrompt, /\[Design selection\]/);
	assert.match(idlePrompt, /body > div#hero\.card/);
	assert.equal(tab.design.selection, undefined, "selection cleared after idle submit");

	const idleItem = tab.items.findLast((i) => i.t === "user")!;
	assert.ok(idleItem.text.startsWith("Center this container"), idleItem.text);
	assert.ok(!idleItem.text.includes("[Design selection]"));
	assert.equal(idleItem.design?.workspace, "card-layout");
	assert.equal(idleItem.design?.selection?.tag, "div");
	assert.equal(idleItem.design?.selection?.id, "hero");
	assert.equal(idleItem.design?.selection?.selector, "body > div#hero.card");

	// Steered submit while the agent is busy also attaches [Design selection].
	let go = false;
	t.after(() => void (go = true));
	const reqsBefore = p.h.mock.state.requests.length;
	p.h.mock.state.scripts.held = [{ tools: [{ name: "ls", args: { path: "." } }], until: () => go }, { text: "HELD-STEER-DONE" }];
	await p.store.submit(tab, "work on card @@REF:held@@");
	await p.until(() => tab.busy && p.h.mock.state.requests.length > reqsBefore, "held work at model");

	await p.store.updateDesign(tab, { activeFile: "card.html", selection: divSelection });
	await p.store.submit(tab, "also round the corners");
	assert.equal(tab.design.selection, undefined, "selection cleared after steered submit");
	const steeredItem = tab.items.findLast((i) => i.t === "user")!;
	await p.until(() => steeredItem.steer !== undefined, "steered item linked");
	assert.equal(steeredItem.text, "also round the corners");
	assert.equal(steeredItem.design?.selection?.tag, "div");
	assert.equal(steeredItem.design?.selection?.selector, "body > div#hero.card");

	go = true;
	await p.until(() => !tab.busy && p.answers().length >= 2, "held work finished");

	const steeredPrompt = lastUserPrompt(p, "also round the corners");
	assert.ok(steeredPrompt, "steered prompt reached model");
	assert.match(steeredPrompt, /\[Design selection\]/);
	assert.match(steeredPrompt, /body > div#hero\.card/);

	// Both idle and steered structured design attachments survive a full page reload.
	p = await p.reload();
	await p.until(() => p.tab().loaded, "reloaded conversation");
	const users = p.tab().items.filter((i) => i.t === "user");
	const reloadedIdle = users.find((u) => u.text.startsWith("Center this container"));
	const reloadedSteer = users.find((u) => u.text === "also round the corners");
	assert.ok(reloadedIdle, "idle item present after reload");
	assert.ok(!reloadedIdle.text.includes("[Design selection]"));
	assert.equal(reloadedIdle.design?.workspace, "card-layout");
	assert.equal(reloadedIdle.design?.selection?.tag, "div");
	assert.equal(reloadedIdle.design?.selection?.selector, "body > div#hero.card");
	assert.ok(reloadedSteer, "steered item present after reload");
	assert.equal(reloadedSteer.design?.workspace, "card-layout");
	assert.equal(reloadedSteer.design?.selection?.tag, "div");
	assert.equal(reloadedSteer.design?.selection?.selector, "body > div#hero.card");
});

test("pinning an element and submitting with empty text sends [Design annotations], clears pins & selection, and survives reload", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	const tab = p.tab();
	await p.until(() => tab.loaded, "tab loaded");

	const wsDir = path.join(p.h.pine.agents.designsDir("main")!, "pin-only");
	fs.mkdirSync(wsDir, { recursive: true });
	fs.writeFileSync(path.join(wsDir, "flyer.html"), `<!doctype html><html><body><h1 class="title">Hello</h1></body></html>`);

	await p.store.openDesign(tab, "pin-only", "flyer.html");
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
			source: "canvas",
		},
	});
	await p.store.addDesignPin(tab, {
		file: "flyer.html",
		nodeId: "n2",
		tag: "h1",
		selector: "body > h1.title",
		lines: { start: 1, end: 1 },
		text: "Hello",
		note: "Use Playfair Display",
		x: 50,
		y: 20,
		source: "canvas",
	});

	// Pin & send submits with empty text.
	await p.store.submit(tab, "");
	await p.until(() => p.answers().length === 1 && !tab.busy, "agent answered pin-only submit");

	const prompt = lastUserPrompt(p, "Use Playfair Display");
	assert.ok(prompt, "pin-only prompt reached model");
	assert.match(prompt, /\[Design annotations\]/);
	assert.doesNotMatch(prompt, /\[Design selection\]/);
	assert.equal(tab.design.pins.length, 0, "pins cleared");
	assert.equal(tab.design.selection, undefined, "selection cleared");

	const sent = tab.items.findLast((i) => i.t === "user")!;
	assert.equal(sent.text, "");
	assert.equal(sent.design?.workspace, "pin-only");
	assert.equal(sent.design?.selection, undefined);
	assert.equal(sent.design?.pins?.length, 1);
	assert.equal(sent.design?.pins?.[0]?.note, "Use Playfair Display");

	p = await p.reload();
	await p.until(() => p.tab().loaded, "reloaded conversation");
	const reloaded = p.tab().items.findLast((i) => i.t === "user")!;
	assert.equal(reloaded.text, "");
	assert.equal(reloaded.design?.workspace, "pin-only");
	assert.equal(reloaded.design?.selection, undefined);
	assert.equal(reloaded.design?.pins?.length, 1);
	assert.equal(reloaded.design?.pins?.[0]?.note, "Use Playfair Display");
});

test("openSentDesign focuses canvas elements (switching workspaces when needed) and opens Browser for browser targets", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	const tab = p.tab();
	await p.until(() => tab.loaded, "tab loaded");

	const { api } = await p.load<typeof import("../../src/api.ts")>("api.ts");
	const wsA = await api.createDesignWorkspace(tab.agent, { name: "Board A", preset: "slide" });
	const wsB = await api.createDesignWorkspace(tab.agent, { name: "Board B", preset: "slide" });
	const fileA = wsA.workspace.frames[0].file;

	await p.store.openDesign(tab, wsB.workspace.slug);
	p.store.close("code");
	assert.equal(p.store.shown("code"), false);

	await p.store.openSentDesign(tab, { file: fileA, nodeId: "n5", tag: "div", selector: "main > div", source: "canvas" }, wsA.workspace.slug);
	assert.equal(p.store.shown("code"), true);
	assert.equal(p.store.codeView, "design");
	assert.equal(tab.design.workspace, wsA.workspace.slug);
	assert.equal(tab.design.activeFile, fileA);
	assert.equal(tab.designFocus?.file, fileA);
	assert.equal(tab.designFocus?.nodeId, "n5");

	await p.store.openSentDesign(tab, { file: "https://example.com", tag: "button", selector: "button.cta", source: "browser" });
	assert.equal(p.store.shown("code"), true);
	assert.equal(p.store.codeView, "browser");
});

test("withdrawing a waiting message with design attachments restores draft text and design selection/pins", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	const tab = p.tab();
	await p.until(() => tab.loaded, "tab loaded");

	const wsDir = path.join(p.h.pine.agents.designsDir("main")!, "withdraw-ws");
	fs.mkdirSync(wsDir, { recursive: true });
	fs.writeFileSync(path.join(wsDir, "page.html"), `<!doctype html><html><body><h1>Title</h1><div id="card">Body</div></body></html>`);
	await p.store.openDesign(tab, "withdraw-ws", "page.html");

	let go = false;
	t.after(() => void (go = true));
	p.h.mock.state.scripts.held = [{ until: () => go, text: "first-done" }];
	await p.store.submit(tab, "work @@REF:held@@");
	await p.until(() => tab.busy && p.h.mock.state.requests.length >= 1, "first task at model");

	// Attach both a selected <div> and a pin on a different element (<h1>).
	await p.store.updateDesign(tab, {
		activeFile: "page.html",
		selection: {
			file: "page.html",
			nodeId: "n3",
			tag: "div",
			id: "card",
			classes: [],
			selector: "body > div#card",
			lines: { start: 1, end: 1 },
			text: "Body",
			source: "canvas",
		},
	});
	await p.store.addDesignPin(tab, {
		file: "page.html",
		nodeId: "n2",
		tag: "h1",
		selector: "body > h1",
		lines: { start: 1, end: 1 },
		text: "Title",
		note: "Make headline bolder",
		x: 10,
		y: 10,
		source: "canvas",
	});

	await p.store.submit(tab, "adjust spacing", "queue");
	const queued = tab.items.findLast((i) => i.t === "user")!;
	await p.until(() => typeof queued.waits === "number", "queued message waiting");
	assert.equal(tab.design.selection, undefined, "selection cleared on submit");
	assert.equal(tab.design.pins.length, 0, "pins cleared on submit");

	await p.store.withdrawWaiting(tab, queued.waits as number, true);
	assert.ok(!tab.items.includes(queued), "withdrawn queued message removed from thread");
	assert.equal(tab.draft, "adjust spacing");
	const restored = p.tab().design;
	assert.equal(restored.open, true);
	assert.equal(restored.workspace, "withdraw-ws");
	assert.equal(restored.selection?.tag, "div");
	assert.equal(restored.selection?.selector, "body > div#card");
	assert.equal(restored.pins.length, 1);
	assert.equal(restored.pins[0].note, "Make headline bolder");

	go = true;
	await p.until(() => !tab.busy && p.answers().includes("first-done"), "first task finished");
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

test("undo restores draft and design pins/selection, and redo clears them cleanly", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());

	const tab = p.tab();
	await p.until(() => tab.loaded, "tab loaded");

	const wsDir = path.join(p.h.pine.agents.designsDir("main")!, "undo-redo-ws");
	fs.mkdirSync(wsDir, { recursive: true });
	fs.writeFileSync(path.join(wsDir, "card.html"), `<!doctype html><html><body><h1>Title</h1><div id="box">Body</div></body></html>`);
	await p.store.openDesign(tab, "undo-redo-ws", "card.html");

	await p.store.updateDesign(tab, {
		activeFile: "card.html",
		selection: {
			file: "card.html",
			nodeId: "n3",
			tag: "div",
			id: "box",
			classes: [],
			selector: "body > div#box",
			lines: { start: 1, end: 1 },
			text: "Body",
			source: "canvas",
		},
	});
	await p.store.addDesignPin(tab, {
		file: "card.html",
		nodeId: "n2",
		tag: "h1",
		selector: "body > h1",
		lines: { start: 1, end: 1 },
		text: "Title",
		note: "Make title warmer",
		x: 20,
		y: 12,
		source: "canvas",
	});

	p.h.mock.state.scripts.undoTurn = [{ text: "UNDO-REDO-DONE" }];
	await p.store.submit(tab, "Polish this card @@REF:undoTurn@@");
	await p.until(() => p.answers().includes("UNDO-REDO-DONE") && !tab.busy, "turn completed");
	assert.equal(tab.design.selection, undefined, "selection cleared on submit");
	assert.equal(tab.design.pins.length, 0, "pins cleared on submit");

	// Undo restores the typed draft text and the sent design selection & pin.
	await p.store.undo(tab, false);
	assert.equal(tab.draft, "Polish this card @@REF:undoTurn@@");
	const restored = p.tab().design;
	assert.equal(restored.workspace, "undo-redo-ws");
	assert.equal(restored.selection?.selector, "body > div#box");
	assert.equal(restored.pins.length, 1);
	assert.equal(restored.pins[0].note, "Make title warmer");

	// Redo brings the message back and clears the restored draft, selection, and pins.
	await p.store.undo(tab, true);
	await tab.designChain;
	const afterRedo = p.tab().design;
	assert.equal(tab.draft, "", "draft cleared on redo");
	assert.equal(afterRedo.selection, undefined, "restored selection cleared on redo");
	assert.equal(afterRedo.pins.length, 0, "restored pins cleared on redo");
	const redone = tab.items.findLast((i) => i.t === "user");
	assert.equal(redone?.text, "Polish this card @@REF:undoTurn@@");
	assert.equal(redone?.design?.selection?.selector, "body > div#box");
	assert.equal(redone?.design?.pins?.[0]?.note, "Make title warmer");
});
