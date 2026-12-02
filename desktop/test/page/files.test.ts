// The Files tab: pine's home, read-only, as the page asks for it (`GET /home/tree`, `/home/file`) without a window.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openPage } from "../support/page.ts";

test("Files opens one tab on pine's home, whose folders and files the page reads", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	// Files at the foot of the side bar, the palette's command.
	await p.store.command("files");
	const tab = p.tab();
	assert.equal(tab.kind, "files");
	p.store.openFiles();
	assert.equal(p.store.active, tab);
	assert.equal(p.store.tabs.filter((x) => x.kind === "files").length, 1);
	// It is nobody's conversation: the side bar does not move for it, and nothing new is started with "its agent".
	assert.equal(p.store.agentInFront(), undefined);
	// What the tree and the file view ask for.
	const top = (await p.call("GET", "/home/tree?path=")) as { entries: Array<{ name: string; secret?: true }> };
	assert.ok(top.entries.some((e) => e.name === "pine.json"));
	assert.ok(typeof ((await p.call("GET", "/home/file?path=pine.json")) as { text?: string }).text === "string");
});
