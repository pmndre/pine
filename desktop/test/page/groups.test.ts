// Core conversation group CRUD contracts without a window (test/support/page.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { openPage, type Page } from "../support/page.ts";

type Kept = { session: string; group?: string };
const kept = async (p: Page): Promise<Kept[]> => (await p.call("GET", "/agents/scout/sessions")) as Kept[];
const groupOf = async (p: Page, session: string) => (await kept(p)).find((c) => c.session === session)?.group;
const names = (p: Page) => (p.store.groups.get("scout")?.groups ?? []).map((g) => g.name);
const shownIn = (p: Page, session: string) => p.store.conversations.get("scout")?.find((c) => c.session === session)?.group;

async function picker(p: Page) {
	await p.until(() => p.store.picker && !p.store.picker.loading, "picker to open");
	return p.store.picker!;
}

test("group CRUD: create, move with branches, main protection, external sync, rename, and remove", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());

	for (const session of ["main", "alpha", "beta", "gamma"]) {
		await p.call("POST", "/agents/scout/prompt", { prompt: `work on ${session}`, session });
	}
	await p.until(async () => {
		const tasks = (await p.call("GET", "/tasks?agent=scout&limit=50")) as Array<{ session: string; status: string }>;
		return ["main", "alpha", "beta", "gamma"].every((s) => tasks.some((x) => x.session === s && x.status === "done"));
	}, "seed conversations answered");
	await p.call("POST", "/agents/scout/branch", { session: "alpha", to: "alpha-branch" });
	await p.store.refreshConversations("scout");

	// Create group (and verify cancel creates nothing).
	const cancelled = p.store.newGroup("scout");
	(await picker(p)).done(undefined);
	await cancelled;
	assert.deepEqual(names(p), []);

	const created = p.store.newGroup("scout");
	(await picker(p)).done("Okapi");
	await created;
	assert.deepEqual(names(p), ["Okapi"]);

	// Moving a conversation moves its branch with it; moving out leaves the empty group.
	await p.store.moveToGroup("scout", "alpha", "Okapi");
	assert.deepEqual([await groupOf(p, "alpha"), await groupOf(p, "alpha-branch"), await groupOf(p, "beta")], ["Okapi", "Okapi", undefined]);
	assert.equal(shownIn(p, "alpha"), "Okapi");

	// Agent's main conversation cannot be moved into a group.
	await p.store.moveToGroup("scout", "main", "Okapi");
	assert.equal(await groupOf(p, "main"), undefined);

	// External group move syncs to store.
	await p.call("POST", "/agents/scout/group", { session: "gamma", group: "Okapi" });
	await p.until(() => shownIn(p, "gamma") === "Okapi", "external group move synced");

	// Rename updates group name and its members on daemon and store.
	const renaming = p.store.renameGroup("scout", "Okapi");
	(await picker(p)).done("Okapi 2026");
	await renaming;
	assert.deepEqual(names(p), ["Okapi 2026"]);
	assert.equal(await groupOf(p, "alpha"), "Okapi 2026");
	assert.equal(await groupOf(p, "gamma"), "Okapi 2026");

	// Remove asks for confirmation; cancelling keeps data, confirming deletes grouped conversations and closes their tabs.
	await p.store.openTab("scout", "gamma");
	const tab = p.tab();
	const cancel = p.store.removeGroup("scout", "Okapi 2026");
	(await picker(p)).done("no");
	await cancel;
	assert.deepEqual(names(p), ["Okapi 2026"]);

	const confirm = p.store.removeGroup("scout", "Okapi 2026");
	(await picker(p)).done("yes");
	await confirm;
	assert.deepEqual(names(p), []);
	assert.ok(!p.store.tabs.includes(tab));
	assert.deepEqual((await kept(p)).map((c) => c.session).sort(), ["beta", "main"]);
});

test("new conversation started inside a group is placed there once persisted", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());

	const created = p.store.newGroup("scout");
	(await picker(p)).done("Okapi");
	await created;

	await p.store.newConversationIn("scout", "Okapi");
	const tab = p.tab();
	assert.equal(p.store.placed.get(tab.key), "Okapi");
	await p.store.submit(tab, "started in the group");
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "reply");
	await p.until(() => shownIn(p, tab.session) === "Okapi", "daemon lists new conversation in group");
	assert.equal(await groupOf(p, tab.session), "Okapi");
	assert.equal(p.store.placed.has(tab.key), false);
});
