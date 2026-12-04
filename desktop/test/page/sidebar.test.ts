// Core sidebar store contracts without a window: conversation create/rename/delete,
// cross-UI conversation sync, and agent rename/remove propagation (test/support/page.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

const say = (word: string, answer: string) => mockMsg([{ text: answer }], `${word} `);
const kept = async (p: Page, agent: string): Promise<string[]> => ((await p.call("GET", `/agents/${agent}/sessions`)) as Array<{ session: string }>).map((c) => c.session);

async function picker(p: Page) {
	await p.until(() => p.store.picker && !p.store.picker.loading, "a picker to open");
	return p.store.picker!;
}

test("conversation create, empty-close cleanup, rename, cross-UI sync, and remove", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());

	// Empty new conversation closed before anything is sent leaves nothing on the daemon.
	await p.store.newConversation("scout");
	const unused = p.tab();
	assert.equal(unused.agent, "scout");
	p.store.closeTab(unused);
	await p.until(async () => !(await kept(p, "scout")).includes(unused.session), "empty conversation dropped");

	// Active conversation rename persists on the daemon and across reload; main cannot be renamed.
	await p.store.newConversation("main");
	const tab = p.tab();
	const original = tab.session;
	await p.store.submit(tab, say("NAMED", "named later"));
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "reply before rename");
	const renaming = p.store.askRename(tab);
	(await picker(p)).done("okapi plans");
	await renaming;
	assert.notEqual(tab.session, original);
	await p.until(async () => (await kept(p, "main")).includes(tab.session) && !(await kept(p, "main")).includes(original), "daemon reflects renamed session");

	const mainTab = p.store.tabs.find((x) => x.key === "main:main")!;
	await p.store.askRename(mainTab);
	assert.equal(p.store.picker, undefined);
	assert.equal(mainTab.session, "main");

	// External rename, pin, and remove via control API propagate to open tabs.
	await p.call("POST", "/agents/main/rename", { session: tab.session, to: "kept" });
	await p.until(() => tab.session === "kept", "external rename synced");
	await p.call("POST", "/agents/main/pin", { session: "kept", pinned: true });
	await p.until(() => p.store.pins.has("main:kept"), "external pin synced");
	await p.call("POST", "/agents/main/remove", { session: "kept" });
	await p.until(() => !p.store.tabs.includes(tab), "external remove closes tab");

	// Removing a conversation from the store deletes it on the daemon and closes its tab.
	await p.store.newConversation("scout");
	const toRemove = p.tab();
	await p.store.submit(toRemove, say("REMOVE", "bye"));
	await p.until(() => p.answers(toRemove).length === 1 && !toRemove.busy, "reply before remove");
	await p.store.removeConversation("scout", toRemove.session);
	assert.ok(!p.store.tabs.includes(toRemove));
	assert.ok(!(await kept(p, "scout")).includes(toRemove.session));
});

test("agent refresh, rename, and remove propagate to tabs, scope, and disk; main cannot be removed", async (t) => {
	const p = await openPage({ agents: { main: {}, spare: {}, keeper: { files: { "notes.md": "kept\n" } } } });
	t.after(() => p.close());

	// External agent creation appears after refreshAgents().
	await p.call("POST", "/agents", { id: "external", description: "Added via API", instructions: "Help." });
	await p.store.refreshAgents();
	assert.ok(p.store.agent("external"));

	// Rename updates tab, scope, folder, and continues accepting prompts under the new name.
	await p.store.openTab("spare", "main");
	p.store.setScope(["spare"]);
	const tab = p.tab();
	assert.equal(await p.store.renameAgent("spare", "Invalid Name"), false);
	assert.equal(await p.store.renameAgent("spare", "spare-hands"), true);
	assert.equal(tab.agent, "spare-hands");
	assert.equal(p.store.soleAgent()?.id, "spare-hands");
	assert.ok(fs.existsSync(path.join(p.h.home, "agents", "spare-hands", "agent.json")));
	assert.ok(!fs.existsSync(path.join(p.h.home, "agents", "spare")));
	await p.store.submit(tab, say("RENAMED", "still here"));
	await p.until(() => p.answers(tab).includes("still here") && !tab.busy, "reply under new agent name");

	// Remove asks for confirmation: cancelling keeps agent, erasing removes folder/tabs, keeping preserves folder.
	const folder = path.join(p.h.home, "agents", "spare-hands");
	const cancel = p.store.removeAgent("spare-hands");
	(await picker(p)).done("no");
	assert.equal(await cancel, false);
	assert.ok(fs.existsSync(folder));

	const erase = p.store.removeAgent("spare-hands");
	(await picker(p)).done("erase");
	assert.equal(await erase, true);
	assert.equal(p.store.agent("spare-hands"), undefined);
	assert.ok(!p.store.tabs.some((x) => x.agent === "spare-hands"));
	assert.deepEqual(p.store.scope, []);
	assert.ok(!fs.existsSync(folder));

	const keep = p.store.removeAgent("keeper");
	(await picker(p)).done("keep");
	assert.equal(await keep, true);
	assert.equal(p.store.agent("keeper"), undefined);
	assert.ok(fs.existsSync(path.join(p.h.home, "removed")));

	// Main agent cannot be removed via store or control API.
	assert.equal(await p.store.removeAgent("main"), false);
	assert.equal(p.store.picker, undefined);
	await assert.rejects(p.call("POST", "/agents/main/erase", { agent: "main", keepFiles: false }));
	assert.ok(p.store.agent("main"));
});
