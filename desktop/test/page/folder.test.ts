// A folder of the owner's, opened for a conversation, without a window: whose conversation it becomes,
// what the page's calls answer about it (its changes, a file's text, a file found by a few letters),
// a file saved through the daemon, and a file pointed at with @ (test/support/page.ts).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { sandboxAvailable } from "../../../src/security.ts";
import { mockMsg, textOf } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

/** pine looks at a repository with a git of its own, which it runs only inside a sandbox. */
const noSandbox = !sandboxAvailable() && "no sandbox on this system";

/** A folder of the owner's with a git history and one change since: the commit says 41, the file 42. */
function project(t: TestContext): string {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-page-folder-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.mkdirSync(path.join(dir, "src"));
	fs.writeFileSync(path.join(dir, "README.md"), "# Okapi\n\nA small project.\n");
	fs.writeFileSync(path.join(dir, "src", "index.ts"), "export const answer = 41;\n");
	const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { stdio: "ignore" });
	git("init", "-q");
	git("add", ".");
	git("commit", "-q", "-m", "first");
	fs.writeFileSync(path.join(dir, "src", "index.ts"), "export const answer = 42;\n");
	return dir;
}

/** Two paths of this computer that are one place, however each was written. */
const samePlace = (a: string | undefined, b: string) => a !== undefined && path.resolve(a) === path.resolve(b);

/** The folder opened for a new conversation of main's, which is then in front. */
async function opened(p: Page, dir: string) {
	await p.store.openFolder(dir, "main");
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation in the folder to be read");
	return tab;
}

test("a folder handed to the app asks whose it is when there are several agents, and a new conversation of the one picked works in it", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: {} } });
	t.after(() => p.close());
	const dir = project(t);
	// As the system does it when a folder is dropped on the app's icon.
	const opening = p.store.command(`folder:${dir}`);
	await p.until(() => p.store.picker, "the question whose folder it is");
	assert.deepEqual(p.store.picker!.items.map((i) => i.value), ["main", "scout"]);
	assert.equal(p.store.picker!.current, "main", "the agent in front is offered first");
	p.store.picker!.done("scout");
	await opening;
	const tab = p.tab();
	assert.deepEqual([tab.kind, tab.agent], ["chat", "scout"]);
	assert.notEqual(tab.session, "main", "a conversation of its own");
	assert.ok(samePlace(tab.folder, dir), `the conversation works in ${tab.folder}`);
	assert.equal(p.store.picker, undefined);
	// The daemon has it as that conversation's folder, and main has none.
	const kept = await p.api.folders("scout");
	assert.deepEqual(kept.map((k) => k.session), [tab.session]);
	assert.ok(samePlace(kept[0].folder, dir));
	assert.deepEqual(await p.api.folders("main"), []);
});

test("a folder that a conversation already works in opens that conversation again, and no second one", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const dir = project(t);
	// With one agent nobody is asked whose it is.
	await p.store.command(`folder:${dir}`);
	const first = p.tab();
	assert.ok(samePlace(first.folder, dir));
	assert.match(first.session, /^s[0-9a-z]{6,10}$/, "the new conversation uses an auto-titled session key");
	assert.equal(p.store.titleOf("main", first.session), "new conversation");
	await p.store.openTab("main", "main");
	assert.equal(p.tab().session, "main");
	await p.store.command(`folder:${dir}`);
	assert.equal(p.tab(), first, "the conversation that has the folder is in front again");
	assert.equal((await p.api.folders("main")).length, 1);
});

test("opening a folder explicitly (open-folder or openFolder with fresh) starts a new auto-titled conversation even when the folder already has one", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const dir = project(t);
	await p.store.openFolder(dir, "main", false, true);
	const first = p.tab();
	assert.match(first.session, /^s[0-9a-z]{6,10}$/);
	// Sending the first prompt auto-titles the folder conversation immediately.
	await p.store.submit(first, "fix the login race condition");
	assert.equal(p.store.titleOf("main", first.session), "fix the login race condition");
	await p.until(() => p.answers(first).length === 1 && !first.busy, "first folder reply");
	await p.store.refreshConversations("main");
	assert.equal(p.store.titleOf("main", first.session), "fix the login race condition");
	// Opening the same folder again with fresh=true (as sidebar "Open a Folder with [agent]" does) starts a second conversation.
	await p.store.openFolder(dir, "main", false, true);
	const second = p.tab();
	assert.notEqual(second, first);
	assert.match(second.session, /^s[0-9a-z]{6,10}$/);
	assert.notEqual(second.session, first.session);
	assert.ok(samePlace(second.folder, dir));
	// File > Open Folder / Cmd+O ("open-folder") opens the unified lazy draft pre-filled with the folder
	// (nothing persisted on the daemon until the first prompt is sent).
	(globalThis as any).window.pine.pickFolder = async () => dir;
	await p.store.command("open-folder");
	const third = p.tab();
	assert.notEqual(third, second);
	assert.match(third.session, /^s[0-9a-z]{6,10}$/);
	assert.notEqual(third.session, second.session);
	assert.ok(samePlace(third.folder, dir));
	assert.ok(third.isDraft, "open-folder starts as a lazy draft");
	assert.equal((await p.api.folders("main")).length, 2, "nothing written to daemon before first prompt");
	p.store.setDraftWorktree(third, false);
	await p.store.submit(third, "inspect the third folder conversation");
	await p.until(() => p.answers(third).length === 1 && !third.busy, "third folder reply");
	assert.equal((await p.api.folders("main")).length, 3, "folder persisted once first prompt is sent");
});

test("the side panel of the conversation opens on its files, shows the part asked for, and is open again when the page is loaded anew", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const dir = project(t);
	const { session } = await opened(p, dir);
	assert.equal(p.store.isOpen("code"), false);
	await p.store.command("code");
	assert.deepEqual([p.store.isOpen("code"), p.store.shown("code"), p.store.codeView], [true, true, "files"]);
	assert.equal(p.store.codeTab, p.tab(), "it is the panel of the conversation in front");
	await p.store.command("code-changes");
	assert.deepEqual([p.store.shown("code"), p.store.codeView], [true, "changes"]);
	// Loaded again, it is as it was left: the conversation in the folder in front, and its panel open.
	await p.until(async () => (await p.api.tabs()).code === true, "pine to keep that the panel is open");
	p = await p.reload();
	assert.deepEqual([p.tab().session, p.store.isOpen("code")], [session, true]);
	await p.until(() => p.tab().loaded, "the conversation to be read again");
	assert.ok(samePlace(p.tab().folder, dir));
	// The same command puts it away.
	await p.store.command("code");
	assert.equal(p.store.isOpen("code"), false);
});

test("the page is told what changed in the folder since the last commit, and how", { skip: noSandbox }, async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const dir = project(t);
	const tab = await opened(p, dir);
	const changes = await p.api.changes(tab.agent, tab.session);
	assert.equal(changes.repo, true);
	assert.deepEqual(changes.files.map((f) => [f.path, f.status, f.added, f.removed]), [["src/index.ts", "M", 1, 1]]);
	const { diff } = await p.api.diff(tab.agent, tab.session, "src/index.ts");
	const lines = diff.split(/\r?\n/);
	assert.ok(lines.includes("+export const answer = 42;") && lines.includes("-export const answer = 41;"), diff);
});

test("a file of the folder is read through the page's calls, found by a few letters of its name, and nothing outside the folder is", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const dir = project(t);
	const tab = await opened(p, dir);
	const top = await p.api.tree(tab.agent, tab.session, "");
	assert.deepEqual(top.entries.filter((e) => !e.name.startsWith(".")).map((e) => [e.name, e.dir]).sort(), [["README.md", false], ["src", true]]);
	const file = await p.api.file(tab.agent, tab.session, "src/index.ts");
	assert.deepEqual([file.text, file.binary], ["export const answer = 42;\n", false]);
	// What the composer asks when "@indx" is typed: the letters need not be next to each other.
	assert.ok((await p.api.find(tab.agent, tab.session, "indx")).files.includes("src/index.ts"));
	await assert.rejects(p.api.file(tab.agent, tab.session, "../outside.txt"), "a path that leads out of the folder is refused");
});

test("a file edited in the page is saved through the daemon, and its change is the folder's", { skip: noSandbox }, async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const dir = project(t);
	const tab = await opened(p, dir);
	const saved = await p.api.writeFile(tab.agent, tab.session, "src/index.ts", "export const answer = 43;\n");
	assert.equal(saved.size, 26);
	assert.equal(fs.readFileSync(path.join(dir, "src", "index.ts"), "utf8"), "export const answer = 43;\n");
	assert.equal((await p.api.file(tab.agent, tab.session, "src/index.ts")).text, "export const answer = 43;\n");
	const { diff } = await p.api.diff(tab.agent, tab.session, "src/index.ts");
	assert.ok(diff.split(/\r?\n/).includes("+export const answer = 43;"), diff);
	// A save that leads out of the folder is refused, said where the owner is, and writes nothing.
	const outside = path.join(path.dirname(dir), `${path.basename(dir)}-outside.txt`);
	t.after(() => fs.rmSync(outside, { force: true }));
	assert.equal(await p.store.attempt(() => p.api.writeFile(tab.agent, tab.session, `../${path.basename(outside)}`, "no")), undefined);
	assert.equal(p.toasts.at(-1)?.type, "error");
	assert.equal(fs.existsSync(outside), false);
});

test("a file pointed at with @ is named to the agent once more, and only a file the folder's search found", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const dir = project(t);
	const tab = await opened(p, dir);
	// What the composer does as "@indx" is typed: it asks for the files that fit, and the tab keeps them.
	for (const f of (await p.api.find(tab.agent, tab.session, "indx")).files) tab.files.add(f);
	assert.ok(tab.files.has("src/index.ts"));
	await p.store.submit(tab, mockMsg([{ text: "looked" }], "look at @src/index.ts and @src/nowhere.ts "));
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	const told = textOf(p.h.mock.state.requests.at(-1).body.messages.findLast((m: any) => m.role === "user").content);
	const times = (name: string) => told.split(name).length - 1;
	assert.equal(times("src/index.ts"), 2, `the file is in the message as typed, and named once more: ${told}`);
	assert.equal(times("src/nowhere.ts"), 1, `a name that is no file of the folder is only what was typed: ${told}`);
});
