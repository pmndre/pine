// A file that is open follows what an agent writes: the store counts up when a tool call or a task of any agent
// ended (`diskTick`), and what shows a file reads it again. And the Files tab saves what is the owner's to change.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { sandboxAvailable } from "../../../src/security.ts";
import { openPage } from "../support/page.ts";

test("an agent's tool call says that files may have changed, also in a conversation that has no tab", async (t) => {
	const p = await openPage({ agents: { main: { files: { "notes.md": "old\n" } } } });
	t.after(() => p.close());
	const file = path.relative(fs.realpathSync(p.h.home), fs.realpathSync(path.join(p.h.workspace("main"), "notes.md"))).split(path.sep).join("/");
	const was = p.store.diskTick;
	// Somebody else's conversation: the page has no tab for it, and still hears that it wrote a file.
	await p.call("POST", "/agents/main/prompt", { session: "aside", prompt: mockMsg([{ tools: [{ name: "write", args: { path: "notes.md", content: "new\n" } }] }, { text: "written" }]) });
	await p.until(() => p.store.diskTick > was, "the store to say that files may have changed");
	assert.ok(!p.store.tabs.some((x) => x.kind === "chat" && x.session === "aside"));
	// What the Files tab then reads is the file as the agent left it.
	assert.equal((await p.api.homeFile(file)).text, "new\n");
});

test("the Files tab saves a file that is the owner's to change, and pine refuses its own configuration", { skip: !sandboxAvailable() && "no sandbox on this system" }, async (t) => {
	const p = await openPage({ agents: { main: { files: { "notes.md": "old\n" } } } });
	t.after(() => p.close());
	const { api } = p;
	const file = path.relative(fs.realpathSync(p.h.home), fs.realpathSync(path.join(p.h.workspace("main"), "notes.md"))).split(path.sep).join("/");
	assert.equal((await api.homeFile(file)).locked, undefined);
	await api.homeWrite(file, "mine\n");
	assert.equal((await api.homeFile(file)).text, "mine\n");
	assert.equal((await api.homeFile("pine.json")).locked, "settings");
	await assert.rejects(() => api.homeWrite("pine.json", "{}"), /Settings/);
	assert.notEqual(fs.readFileSync(path.join(p.h.home, "pine.json"), "utf8"), "{}");
});
