// Unified lazy draft flow, zero-friction defaults, blank-draft reuse, read-only Git branch probing,
// custom base-branch worktree creation, rollback on failure, post-send agent lock, and Goal/Swarm drafts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { sandboxAvailable } from "../../../src/security.ts";
import { mockMsg } from "../../../test/support/harness.ts";
import { projectKey } from "../../src/lenses.ts";
import { openPage } from "../support/page.ts";

const sandboxed = { skip: !sandboxAvailable() && "no sandbox on this system" };
const samePlace = (a: string | undefined, b: string) => a !== undefined && path.resolve(a) === path.resolve(b);

const gitIn = (dir: string, ...args: string[]) =>
	execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], {
		stdio: "pipe",
		env: { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull },
	})
		.toString()
		.trim();

/** A temp Git repository with two branches (`main` and `release`, checked out on `main`). */
function multiBranchRepo(t: TestContext): { dir: string; mainCommit: string; releaseCommit: string } {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-draft-repo-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	fs.writeFileSync(path.join(dir, "README.md"), "# Repo\n");
	gitIn(dir, "init", "-q", "-b", "main");
	gitIn(dir, "add", ".");
	gitIn(dir, "commit", "-qm", "initial on main");
	const mainCommit = gitIn(dir, "rev-parse", "HEAD");
	gitIn(dir, "checkout", "-qb", "release");
	fs.writeFileSync(path.join(dir, "RELEASE.md"), "v1.0\n");
	gitIn(dir, "add", ".");
	gitIn(dir, "commit", "-qm", "release commit");
	const releaseCommit = gitIn(dir, "rev-parse", "HEAD");
	gitIn(dir, "checkout", "-q", "main");
	return { dir, mainCommit, releaseCommit };
}

test("unified draft defaults follow soleAgent > agentInFront > main, and blank drafts are reused", async (t) => {
	const p = await openPage({ agents: { main: {}, dev: {}, ops: {} } });
	t.after(() => p.close());

	// Default with main in front -> picks main, workspace folder, not a repo.
	await p.store.newConversation();
	const d1 = p.tab();
	assert.equal(d1.agent, "main");
	assert.equal(d1.isDraft, true);
	assert.equal(d1.folder, undefined);
	assert.equal(d1.draftSetup?.folder, undefined);

	// Repeating newConversation on an untouched blank draft with identical context reuses it.
	const countBefore = p.store.tabs.length;
	await p.store.newConversation();
	assert.equal(p.store.tabs.length, countBefore, "no duplicate blank draft stacked");
	assert.equal(p.tab(), d1);

	// Typing text into the draft means a subsequent newConversation opens a separate tab.
	d1.draft = "keep my unsent text";
	await p.store.newConversation();
	const d2 = p.tab();
	assert.notEqual(d2, d1, "draft with typed text is preserved and a new blank draft opens");
	assert.equal(d1.draft, "keep my unsent text");

	// Scoped single agent takes precedence over active tab's agent.
	p.store.setScope(["dev"]);
	await p.store.newConversation();
	const d3 = p.tab();
	assert.equal(d3.agent, "dev");

	// Clearing scope falls back to active tab's agent (`dev`), and closing all tabs falls back to `main`.
	p.store.setScope([]);
	d3.draft = "non-blank";
	await p.store.newConversation();
	assert.equal(p.tab().agent, "dev");

	for (const tab of [...p.store.tabs]) p.store.closeTab(tab);
	assert.equal(p.store.tabs.length, 0);
	await p.store.newConversation();
	assert.equal(p.tab().agent, "main");
});

test("draft configuration is 100% lazy until first prompt and closing leaves zero daemon or Git orphans", sandboxed, async (t) => {
	const { dir } = multiBranchRepo(t);
	const plain = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-draft-plain-")));
	t.after(() => fs.rmSync(plain, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

	const p = await openPage({ agents: { main: {}, dev: {} } });
	t.after(() => p.close());

	await p.store.openDraft({ agent: "main", folder: dir });
	const tab = p.tab();
	assert.equal(tab.isDraft, true);
	assert.equal(tab.draftSetup?.repo, true);
	assert.equal(tab.draftSetup?.head, "main");
	assert.equal(tab.draftSetup?.worktree, true, "follows worktreeByDefault=true");
	assert.equal(tab.draftSetup?.base, "main");
	assert.ok(tab.draftSetup?.branches.includes("main"));
	assert.ok(tab.draftSetup?.branches.includes("release"));

	// Switching agent, base branch, loop, reasoning, and mode stays purely in memory; agent switch resets overrides.
	tab.draft = "unsent message";
	await p.store.setReasoning(tab, "high");
	await p.store.setMode(tab, "plan");
	assert.equal(tab.reasoning, "high");
	assert.equal(tab.mode, "plan");
	p.store.setDraftBase(tab, "release");
	p.store.setDraftLoop(tab, "goal");
	p.store.setDraftAgent(tab, "dev");
	assert.equal(tab.agent, "dev");
	assert.equal(tab.draft, "unsent message");
	assert.equal(tab.reasoning, undefined, "agent switch resets draft reasoning override");
	assert.equal(tab.mode, undefined, "agent switch resets draft mode override");
	assert.equal(tab.draftSetup?.base, "release");
	assert.equal(tab.draftSetup?.loop, "goal");
	assert.equal(tab.draftSetup?.worktree, true);
	await p.store.setReasoning(tab, "low");
	await p.store.setMode(tab, "plan");

	// Switching to a plain non-Git folder clears repo/worktree/base; returning to workspace clears folder.
	await p.store.setDraftFolder(tab, plain);
	assert.equal(tab.draftSetup?.repo, false);
	assert.equal(tab.draftSetup?.worktree, false);
	assert.equal(tab.draftSetup?.base, undefined);

	await p.store.setDraftFolder(tab, dir);
	assert.equal(tab.draftSetup?.repo, true);
	p.store.setDraftBase(tab, "release");

	// Nothing written to daemon or Git while still a draft (including reasoning & mode overrides).
	assert.deepEqual(await p.api.folders("main"), []);
	assert.deepEqual(await p.api.folders("dev"), []);
	assert.equal(((await p.call("GET", `/agents/dev/thinking?session=${encodeURIComponent(tab.session)}`)) as { override?: string }).override, undefined);
	assert.equal(((await p.call("GET", `/agents/dev/mode?session=${encodeURIComponent(tab.session)}`)) as { override?: string }).override, undefined);
	assert.equal(fs.existsSync(path.join(dir, ".pine", "worktrees")), false, "no worktree directory created lazily");
	assert.equal(gitIn(dir, "branch", "--list", "pine/*"), "", "no pine/* branch created lazily");

	// Closing the unsent draft leaves zero sessions, zero folders, and zero Git artifacts.
	const session = tab.session;
	p.store.closeTab(tab);
	const devSessions = (await p.call("GET", "/agents/dev/sessions")) as Array<{ session: string }>;
	assert.equal(devSessions.some((s) => s.session === session), false);
	assert.deepEqual(await p.api.folders("dev"), []);
	assert.equal(fs.existsSync(path.join(dir, ".pine", "worktrees")), false);
});

test("first prompt materializes worktree from custom base branch, locks agent, and rolls back cleanly on failure", sandboxed, async (t) => {
	const { dir, releaseCommit } = multiBranchRepo(t);
	const p = await openPage({ agents: { main: {}, dev: {} } });
	t.after(() => p.close());

	// 1. Failure rollback: non-existent base ref stops before prompt, keeps draft editable, leaves zero orphans.
	await p.store.openDraft({ agent: "dev", folder: dir, worktree: true, base: "does-not-exist" });
	const failing = p.tab();
	failing.draft = "retry me";
	await p.store.submit(failing, "retry me");
	assert.equal(failing.isDraft, true, "draft stays editable after worktree error");
	assert.equal(failing.draft, "retry me", "composer text preserved after failure");
	assert.equal(failing.worktree, undefined);
	assert.equal(p.answers(failing).length, 0, "prompt was not sent");
	assert.deepEqual(await p.api.folders("dev"), [], "partial folder attachment rolled back");
	assert.equal(gitIn(dir, "branch", "--list", "pine/*"), "", "no orphaned git branch");

	// 2. Fix base branch to `release` and submit -> worktree branches from `release` commit, agent locks.
	p.store.setDraftBase(failing, "release");
	await p.store.submit(failing, mockMsg([{ text: "working on release" }], "start from release "));
	await p.until(() => p.answers(failing).length === 1 && !failing.busy, "first reply in custom-base worktree");
	assert.equal(failing.isDraft, false, "draft cleared after first submit");
	const wt = p.tab().worktree;
	assert.ok(wt, "worktree materialized on tab");
	assert.equal(wt.base, "release", "worktree base records selected branch");
	assert.equal(gitIn(wt.path, "rev-parse", "HEAD"), releaseCommit, "worktree started at release commit");
	assert.equal(fs.existsSync(path.join(wt.path, "RELEASE.md")), true, "release file present in worktree");

	// Agent is locked after first prompt.
	p.store.setDraftAgent(failing, "main");
	assert.equal(failing.agent, "dev", "agent cannot change once conversation has started");

	// 3. Respects worktreeByDefault=false for local checkout drafts.
	p.store.prefs = await (globalThis as any).window.pine.prefs({ worktreeByDefault: false });
	await p.store.openDraft({ agent: "main", folder: dir });
	const localTab = p.tab();
	assert.equal(localTab.draftSetup?.repo, true);
	assert.equal(localTab.draftSetup?.worktree, false, "defaults to local when worktreeByDefault is false");
	await p.store.submit(localTab, mockMsg([{ text: "local reply" }], "stay local "));
	await p.until(() => p.answers(localTab).length === 1 && !localTab.busy, "local reply");
	assert.equal(localTab.worktree, undefined);
	assert.ok(samePlace(localTab.folder, dir));
});

test("unified Goal and Swarm drafts switch modes, dismiss cleanly, and materialize live in /work", async (t) => {
	const p = await openPage({ agents: { main: {}, ops: {} } });
	t.after(() => p.close());

	await p.store.openGoalDraft({ agent: "ops" });
	const tab = p.tab();
	assert.equal(tab.isDraft, true);
	assert.equal(tab.agent, "ops");
	assert.equal(tab.draftSetup?.loop, "goal");

	// Toggle Goal -> Swarm -> Goal -> dismiss -> back to Goal.
	p.store.setDraftLoop(tab, "swarm");
	assert.equal(tab.draftSetup?.loop, "swarm");
	p.store.setDraftLoop(tab, undefined);
	assert.equal(tab.draftSetup?.loop, undefined);
	p.store.setDraftLoop(tab, "goal");
	assert.equal(tab.draftSetup?.loop, "goal");

	// Before submit, /work has no goals yet.
	assert.equal((await p.api.work()).goals.length, 0);

	// Submitting starts the goal and reflects live in /work.
	await p.store.submit(tab, mockMsg([{ text: "goal started" }], "Ship unified draft "));
	await p.until(async () => (await p.api.work()).goals.length === 1, "goal materialized in /work");
	const work = await p.api.work();
	assert.equal(work.goals[0].agent, "ops");
	assert.equal(work.goals[0].session, tab.session);
	assert.equal(tab.isDraft, false);
});

test("unified Board task draft posts directly to the chosen agent's board, opens it, and closes the draft tab", async (t) => {
	const p = await openPage({ agents: { main: {}, ops: {} } });
	t.after(() => p.close());

	await p.store.openBoardTaskDraft();
	const tab = p.tab();
	assert.equal(tab.isDraft, true);
	assert.equal(tab.draftSetup?.loop, "board-task");
	assert.equal(p.store.titleOf(tab.agent, tab.session), "new board task");

	// Switch agent before submitting, and verify mode switching across all 3 Work modes.
	p.store.setDraftAgent(tab, "ops");
	assert.equal(tab.agent, "ops");
	p.store.setDraftLoop(tab, "goal");
	assert.equal(p.store.titleOf(tab.agent, tab.session), "new goal");
	p.store.setDraftLoop(tab, "swarm");
	assert.equal(p.store.titleOf(tab.agent, tab.session), "new swarm");
	p.store.setDraftLoop(tab, "board-task");

	// Nothing created in /work or conversations yet.
	assert.equal((await p.api.work()).boards.length, 0);

	// Submitting posts the first task on ops's main board, opens the Board panel, and closes the draft tab.
	const draftSession = tab.session;
	await p.store.submit(tab, "Audit release checklist");
	await p.until(async () => (await p.api.work()).boards.length === 1, "board materialized in /work");
	const work = await p.api.work();
	assert.equal(work.boards[0].agent, "ops");
	assert.equal(work.boards[0].counts.open, 1);
	assert.equal(p.store.codeView, "board");
	assert.equal(p.store.shown("code"), true);
	assert.equal(p.store.tabs.some((t) => t.kind === "chat" && t.session === draftSession), false);
	await p.store.refreshConversations("ops");
	assert.equal((p.store.conversations.get("ops") ?? []).some((c) => c.session === draftSession), false);
});

test("concurrent double-submit on a worktree draft does not re-materialize, restore composer text, or resurrect draftSetup", sandboxed, async (t) => {
	const { dir } = multiBranchRepo(t);
	const p = await openPage({ agents: { main: {}, dev: {} } });
	t.after(() => p.close());

	await p.store.openDraft({ agent: "dev", folder: dir, worktree: true, base: "main" });
	const tab = p.tab();
	const msg = mockMsg([{ text: "single reply" }], "send once ");
	tab.draft = msg;

	// Fire two submits back-to-back while setFolder + makeWorktree are in flight.
	const first = p.store.submit(tab, msg);
	assert.equal(tab.starting, true, "tab marks starting synchronously before materialization awaits");
	assert.equal(tab.draft, "", "composer clears immediately on submit");
	const second = p.store.submit(tab, msg);
	await Promise.all([first, second]);
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "first reply finishes");

	assert.equal(tab.starting, false, "starting clears once materialized");
	assert.equal(tab.isDraft, false, "draftSetup stays cleared after submit");
	assert.equal(tab.draft, "", "composer text is not put back");
	assert.ok(tab.worktree, "worktree materialized once");
	assert.equal(tab.items.filter((i) => i.t === "user").length, 1, "only one user message sent");
	assert.equal(
		tab.items.some((i) => i.t === "note" && i.tone === "bad"),
		false,
		"no 'Not sent' error note from a racing second materialization",
	);
});

test("opening a folder draft for a specific agent unfolds that agent's folder instead of the front agent's", async (t) => {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-draft-shared-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

	const p = await openPage({ agents: { main: {}, dev: {}, snatch: {} } });
	t.after(() => p.close());

	p.store.setScope(["main", "dev", "snatch"]);
	p.store.setGroupBy(["agent", "folder", "time"], "all");

	// Active conversation is snatch in the shared folder, and dev's folder section is collapsed.
	await p.store.openDraft({ agent: "snatch", folder: dir });
	assert.equal(p.tab().agent, "snatch");
	const devFolderKey = `agent:dev/${projectKey(dir)}`;
	const devTodayKey = `${devFolderKey}/today`;
	p.store.toggleSection(devFolderKey);
	p.store.toggleSection(devTodayKey);
	assert.equal(p.store.sectionOpen(devFolderKey), false);
	assert.equal(p.store.sectionOpen(devTodayKey), false);

	// Opening a draft for dev in the same folder opens under dev (never reusing snatch's draft) and reveals dev's folder.
	const devDraft = await p.store.openDraft({ agent: "dev", folder: dir });
	assert.equal(devDraft?.agent, "dev");
	assert.equal(p.tab().agent, "dev");
	assert.ok(samePlace(p.tab().folder, dir));
	assert.equal(p.store.sectionOpen(devFolderKey), true);
	assert.equal(p.store.sectionOpen(devTodayKey), true);
});
