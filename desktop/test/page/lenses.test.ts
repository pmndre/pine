// Sidebar lenses tested through the real store on a real pine daemon (test/support/page.ts).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { sandboxAvailable } from "../../../src/security.ts";
import { projectKey, projects, worktreeKey } from "../../src/lenses.ts";
import { openPage } from "../support/page.ts";

const SCOUT = { agent: { description: "Looks things up on the web" } };
// pine makes a worktree with git in its sandbox, so without one (Windows) none is made.
const worktrees = { skip: !sandboxAvailable() && "a worktree needs pine's sandbox, and this computer has none" };

test("switching lenses, pinning projects/worktrees, and revealing a project update store and window layout", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());

	assert.equal(p.store.lens, "agents");
	p.store.setLens("all");
	assert.equal(p.store.lens, "all");
	assert.equal(localStorage.getItem("pine.lens"), "all");

	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-lens-proj-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

	p.store.toggleLensPin(projectKey(dir));
	assert.ok(p.store.lensPins.has(projectKey(dir)));
	assert.deepEqual(JSON.parse(localStorage.getItem("pine.lensPins") ?? "[]"), [projectKey(dir)]);

	p.store.toggleFold(projectKey(dir));
	assert.ok(p.store.folded.has(projectKey(dir)));
	p.store.updateProjectsFilter({ agent: "scout", pinned: true });
	p.store.sidebar = false;

	p.store.showProject(dir);
	assert.equal(p.store.sidebar, true);
	assert.equal(p.store.lens, "projects");
	assert.equal(p.store.lensFilters.projects.agent, undefined);
	assert.equal(p.store.lensFilters.projects.pinned, false);
	assert.equal(p.store.folded.has(projectKey(dir)), false);
	assert.equal(p.store.consumeProjectReveal(), dir);
	assert.equal(p.store.consumeProjectReveal(), undefined);

	p.store.toggleLensPin(projectKey(dir));
	assert.equal(p.store.lensPins.has(projectKey(dir)), false);
	assert.deepEqual(JSON.parse(localStorage.getItem("pine.lensPins") ?? "[]"), []);
});

test("allEntries aggregates across agents and projects() groups folders and named worktrees", worktrees, async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());

	const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-lens-repo-")));
	t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
	fs.writeFileSync(path.join(repo, "README.md"), "# repo\n");
	const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@pine.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: repo, stdio: "ignore" });
	git("init", "-b", "main");
	git("add", ".");
	git("commit", "-m", "init");

	await p.store.openFolder(repo, "scout");
	const tab = p.tab();
	await p.store.submit(tab, "hello in repo");
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "answer in repo");

	await p.store.openFolder(repo, "main", "dark-mode");
	const wtTab = p.tab();
	await p.store.submit(wtTab, "hello in worktree");
	await p.until(() => p.answers(wtTab).length === 1 && !wtTab.busy, "answer in worktree");

	await p.store.refreshConversations();
	const entries = p.store.allEntries();
	assert.ok(entries.some((e) => e.agent === "scout" && e.c.session === tab.session));
	assert.ok(entries.some((e) => e.agent === "main" && e.c.session === wtTab.session));

	const grouped = projects(entries);
	const proj = grouped.find((g) => g.folder === repo);
	assert.ok(proj, `expected project for ${repo}`);
	assert.equal(proj.entries.length, 1);
	assert.equal(proj.worktrees.length, 1);
	assert.equal(proj.worktrees[0].branch, "pine/dark-mode");

	// Pinning the worktree persists its key cleanly.
	const wtKey = worktreeKey(proj.worktrees[0].path);
	p.store.toggleLensPin(wtKey);
	assert.ok(p.store.lensPins.has(wtKey));
});

test("renaming or removing an agent updates lens agent filters", async (t) => {
	const p = await openPage({ agents: { main: {}, scout: SCOUT } });
	t.after(() => p.close());

	p.store.updateAllFilter({ agent: "scout" });
	p.store.updateProjectsFilter({ agent: "scout" });
	assert.equal(await p.store.renameAgent("scout", "finder"), true);
	assert.equal(p.store.lensFilters.all.agent, "finder");
	assert.equal(p.store.lensFilters.projects.agent, "finder");

	p.store.setAutomationsKind("schedules");
	assert.equal(p.store.lensFilters.automations.kind, "schedules");
});
