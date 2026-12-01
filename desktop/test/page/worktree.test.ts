// A conversation that works in a folder of the owner's and moves into a worktree of it, without a
// window: where its tab says it works, what is on the disk, and what is offered for the worktree as
// it stands (merge it, discard it). pine's git for a worktree runs in its sandbox, so the tests of
// one skip themselves where there is none (test/support/page.ts).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { sandboxAvailable } from "../../../src/security.ts";
import { mockMsg } from "../../../test/support/harness.ts";
import type { Tab } from "../../src/model.ts";
import { openPage, type Page } from "../support/page.ts";

const sandboxed = { skip: !sandboxAvailable() && "no sandbox on this system" };
/** Whether two paths of this computer are the same place, however each is written. */
const samePlace = (a: string | undefined, b: string) => a !== undefined && path.resolve(a) === path.resolve(b);

const gitIn = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });

/** A folder of the owner's with a git history and a change that is not committed, gone with the test. */
function repository(t: TestContext): string {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-page-folder-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.mkdirSync(path.join(dir, "src"));
	fs.writeFileSync(path.join(dir, "README.md"), "# Okapi\n\nA small project.\n");
	fs.writeFileSync(path.join(dir, "src", "index.ts"), "export const answer = 41;\n");
	gitIn(dir, "init", "-q", "-b", "main");
	gitIn(dir, "add", ".");
	gitIn(dir, "commit", "-qm", "first");
	fs.writeFileSync(path.join(dir, "src", "index.ts"), "export const answer = 42;\n");
	return dir;
}

/** The picker the store has open, once it offers `value`: what its dialog shows and answers through. */
async function picker(p: Page, value: string) {
	await p.until(() => p.store.picker && !p.store.picker.loading && p.store.picker.items.some((i) => i.value === value), `a picker that offers ${value}`);
	return p.store.picker!;
}

/** A conversation of the main agent's that works in the folder, in front: opened as the app opens a folder dropped on it. */
async function inFolder(p: Page, folder: string): Promise<Tab> {
	await p.store.command(`folder:${folder}`);
	const tab = p.tab();
	assert.ok(samePlace(tab.folder, folder), `the conversation in front works in the folder (${tab.folder})`);
	assert.equal(worktreeOf(tab), undefined);
	return tab;
}

/** The worktree a tab says its conversation works in, as it is now. */
const worktreeOf = (tab: Tab): Tab["worktree"] => tab.worktree;

/** The conversation moved into a worktree from its menu: the branch it works on now. */
async function intoWorktree(p: Page, tab: Tab): Promise<string> {
	const asked = p.store.command("worktree");
	const ask = await picker(p, "make");
	assert.deepEqual(ask.items.map((i) => i.value), ["make", "no"], "it asks first, with a way back");
	ask.done("make");
	await asked;
	const made = worktreeOf(tab);
	assert.ok(made, "the conversation's tab says it works in a worktree");
	return made.branch;
}

test("a folder opened for a conversation is its folder: the conversation is called by it, and opened again it is the same one", async (t) => {
	const folder = repository(t);
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = await inFolder(p, folder);
	assert.equal(tab.agent, "main");
	assert.ok(path.basename(folder).startsWith(tab.session), "it is named after the folder");
	const used = await p.api.folders("main");
	assert.deepEqual(used.map((u) => u.session), [tab.session]);
	assert.ok(samePlace(used[0].folder, folder));
	// The same folder opened once more: no second conversation.
	p.store.activate(p.store.tabs[0]);
	await p.store.command(`folder:${folder}`);
	assert.equal(p.store.active, tab);
	assert.equal(p.store.tabs.length, 2);
});

test("a conversation moves into a worktree of its folder, on a branch of pine's own, and the side bar's list says where it works", sandboxed, async (t) => {
	const folder = repository(t);
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = await inFolder(p, folder);
	// Backed out of, nothing is made.
	const backedOut = p.store.command("worktree");
	(await picker(p, "make")).done("no");
	await backedOut;
	assert.equal(worktreeOf(tab), undefined);
	assert.ok(!fs.existsSync(path.join(folder, ".pine", "worktrees")));

	const branch = await intoWorktree(p, tab);
	assert.match(branch, /^pine\/./, "the branch is pine's own (pine/<name>)");
	assert.equal(worktreeOf(tab)?.base, "main", "made from what the folder had checked out");
	const tree = path.join(folder, ".pine", "worktrees", branch.slice(5));
	assert.equal(fs.readFileSync(path.join(tree, "README.md"), "utf8"), "# Okapi\n\nA small project.\n", "a checkout of its own");
	// What was not committed stayed in the folder, and is not in the worktree.
	assert.equal(fs.readFileSync(path.join(tree, "src", "index.ts"), "utf8"), "export const answer = 41;\n");
	assert.equal(fs.readFileSync(path.join(folder, "src", "index.ts"), "utf8"), "export const answer = 42;\n");
	// The side bar says where it works, once something was said in it.
	await p.store.submit(tab, mockMsg([{ text: "working apart" }], "APART "));
	await p.until(() => p.answers(tab).includes("working apart") && !tab.busy, "the answer");
	await p.until(() => p.store.conversations.get("main")?.find((c) => c.session === tab.session)?.worktree?.branch === branch, "the side bar's list to say the worktree");
	// A page loaded anew shows it there too.
	const again = await p.reload();
	t.after(() => again.close());
	const back = again.store.tabs.find((x) => x.session === tab.session)!;
	await again.until(() => back.loaded, "the conversation to be read again");
	assert.equal(back.worktree?.branch, branch);
});

test("a worktree's work is merged into what the folder has checked out, and merged it is discarded without a warning", sandboxed, async (t) => {
	const folder = repository(t);
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = await inFolder(p, folder);
	const branch = await intoWorktree(p, tab);
	const tree = path.join(folder, ".pine", "worktrees", branch.slice(5));
	// Nothing to merge yet: merging is not offered, and discarding is.
	const early = p.store.command("worktree");
	const nothing = await picker(p, "discard");
	assert.ok(!nothing.items.some((i) => i.value === "merge" || i.value === "squash"));
	nothing.done(undefined);
	await early;
	assert.ok(worktreeOf(tab), "closed without a pick, it stays");

	// Its work, committed there as an agent would.
	fs.writeFileSync(path.join(tree, "WORKTREE.md"), "made apart\n");
	gitIn(tree, "add", "WORKTREE.md");
	gitIn(tree, "commit", "-qm", "apart");
	assert.equal((await p.api.worktree("main", tab.session)).worktree?.ahead, 1, "the worktree is one commit ahead");
	const told = p.toasts.length;
	const merged = p.store.command("worktree");
	const ask = await picker(p, "merge");
	// What is offered: to merge it, as it is or as one commit, and to discard it, which would lose the commit.
	assert.ok(ask.items.some((i) => i.value === "squash"));
	assert.equal(ask.items.find((i) => i.value === "discard")?.tone, "bad", "discarding what is not merged is marked");
	assert.ok(ask.items.some((i) => i.value === "keep"));
	ask.done("merge");
	await merged;
	assert.equal(fs.readFileSync(path.join(folder, "WORKTREE.md"), "utf8"), "made apart\n", "the worktree's commit reached the folder");
	assert.equal(fs.readFileSync(path.join(folder, "src", "index.ts"), "utf8"), "export const answer = 42;\n", "what was not committed in the folder stayed");
	assert.equal(p.toasts.length, told + 1);
	assert.equal(p.toasts.at(-1)?.type, "success");
	assert.equal(worktreeOf(tab)?.branch, branch, "merged, it is still the conversation's worktree");

	// Discarded once merged: nothing is lost by it, so it is not marked and not asked twice.
	const discarded = p.store.command("worktree");
	const last = await picker(p, "discard");
	assert.equal(last.items.find((i) => i.value === "discard")?.tone, undefined);
	assert.ok(!last.items.some((i) => i.value === "merge"), "there is nothing left to merge");
	last.done("discard");
	await discarded;
	assert.equal(worktreeOf(tab), undefined);
	assert.ok(samePlace(tab.folder, folder), "the conversation works in the folder again");
	assert.ok(!fs.existsSync(tree), "the discarded worktree is gone from the disk");
	assert.equal((await p.api.worktree("main", tab.session)).worktree, null);
});

test("a worktree with work that is not merged is discarded only after a second yes", sandboxed, async (t) => {
	const folder = repository(t);
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = await inFolder(p, folder);
	const branch = await intoWorktree(p, tab);
	const tree = path.join(folder, ".pine", "worktrees", branch.slice(5));
	fs.writeFileSync(path.join(tree, "WORKTREE.md"), "made apart\n");
	gitIn(tree, "add", "WORKTREE.md");
	gitIn(tree, "commit", "-qm", "apart");
	// The second question backed out of: it stays.
	const kept = p.store.command("worktree");
	(await picker(p, "discard")).done("discard");
	const sure = await picker(p, "yes");
	assert.deepEqual(sure.items.map((i) => [i.value, i.tone]), [["yes", "bad"], ["no", undefined]]);
	sure.done("no");
	await kept;
	assert.equal(worktreeOf(tab)?.branch, branch);
	assert.ok(fs.existsSync(path.join(tree, "WORKTREE.md")));

	const gone = p.store.command("worktree");
	(await picker(p, "discard")).done("discard");
	(await picker(p, "yes")).done("yes");
	await gone;
	assert.equal(worktreeOf(tab), undefined);
	assert.ok(samePlace(tab.folder, folder));
	assert.ok(!fs.existsSync(tree));
	assert.ok(!fs.existsSync(path.join(folder, "WORKTREE.md")), "what was not merged did not reach the folder");
});

test("a worktree made for a conversation by another hand shows here too, and so does its end", sandboxed, async (t) => {
	const folder = repository(t);
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = await inFolder(p, folder);
	// A terminal UI on the same daemon: the call goes past the page's store, which is told only that the conversation changed.
	await p.call("POST", "/agents/main/worktree", { session: tab.session, name: "elsewhere" });
	await p.until(() => worktreeOf(tab)?.branch === "pine/elsewhere", "the worktree made elsewhere to show");
	await p.call("POST", "/agents/main/worktree/remove", { session: tab.session });
	await p.until(() => worktreeOf(tab) === undefined, "the end of the worktree to show");
	assert.ok(samePlace(tab.folder, folder));
});

test("a conversation with no folder has no worktree to make, which is said", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	const told = p.toasts.length;
	await p.store.makeWorktree(tab);
	assert.equal(worktreeOf(tab), undefined);
	assert.equal(p.toasts.length, told + 1);
	assert.equal(p.toasts.at(-1)?.type, "error");
});
