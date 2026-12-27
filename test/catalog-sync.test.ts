import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { AGENT_PLUGIN_SCHEMA, ORIGIN_BASE_DIR, ORIGIN_FILE, PINE_EXTENSION_KEY, SAFE_GIT_ARGS, validateAgentBundle } from "../src/agent-bundle.ts";
import { addCatalog, installFromCatalog } from "../src/agent-catalog.ts";
import { advanceCatalogBase, inspectCatalogSync, readAgentOrigin, stageUpstreamBundle, unifiedDiff } from "../src/catalog-sync.ts";
import { loadConfig } from "../src/config.ts";
import { listSkills } from "../src/skills.ts";
import { harness, mockMsg } from "./support/harness.ts";

const owner = { trust: "owner" as const };
const call = (name: string, args: any) => ({ name, args });
const skillsIn = (h: any, req: any): string[] => [...h.system(req).matchAll(/<name>([^<]+)<\/name>/g)].map((m: any) => m[1]).sort();

function git(cwd: string, args: string[]): string {
	return execFileSync("git", [...SAFE_GIT_ARGS, ...args], {
		cwd,
		encoding: "utf8",
		env: {
			...process.env,
			GIT_AUTHOR_NAME: "Test",
			GIT_AUTHOR_EMAIL: "test@example.com",
			GIT_COMMITTER_NAME: "Test",
			GIT_COMMITTER_EMAIL: "test@example.com",
		},
	}).trim();
}

function writeFile(file: string, content: string): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content, "utf8");
}

function makeGitCatalogRepo(): { dir: string; commit1: string; cleanup: () => void } {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-catalog-sync-repo-"));
	git(dir, ["init", "-b", "main"]);

	writeFile(
		path.join(dir, "marketplace.json"),
		JSON.stringify(
			{
				name: "test-tap",
				description: "Test catalog for catalog-sync",
				plugins: [{ name: "scout", source: "./agents/scout", description: "Scout agent" }],
			},
			null,
			2,
		),
	);
	writeFile(
		path.join(dir, "agents/scout/plugin.json"),
		JSON.stringify(
			{
				$schema: AGENT_PLUGIN_SCHEMA,
				name: "scout",
				version: "1.0.0",
				description: "Scout agent",
				extensions: {
					[PINE_EXTENSION_KEY]: {
						schemaVersion: 1,
						template: `${PINE_EXTENSION_KEY}/agent-template.json`,
						workspaceFiles: ["AGENTS.md", "SOUL.md", "TOOLS.md"],
						includedFiles: ["runbook.md"],
					},
				},
			},
			null,
			2,
		),
	);
	writeFile(
		path.join(dir, `agents/scout/${PINE_EXTENSION_KEY}/agent-template.json`),
		JSON.stringify({ tools: ["read", "bash", "edit", "write"], thinking: "medium", mode: "auto", sources: [], routes: [], schedules: [], requiredEnv: ["SCOUT_TARGET"] }, null, 2),
	);
	writeFile(path.join(dir, `agents/scout/${PINE_EXTENSION_KEY}/AGENTS.md`), "# Scout\n\nWorkspace: ${PINE_WORKSPACE}\nStep 1: check target.\n");
	writeFile(path.join(dir, `agents/scout/${PINE_EXTENSION_KEY}/SOUL.md`), "# Tone\n\nConcise and direct.\n");
	writeFile(path.join(dir, `agents/scout/${PINE_EXTENSION_KEY}/TOOLS.md`), "# Tools\n\nUse default scripts.\n");
	writeFile(path.join(dir, `agents/scout/${PINE_EXTENSION_KEY}/files/runbook.md`), "# Runbook\n\n- Check status\n- Report result\n");
	writeFile(path.join(dir, "agents/scout/skills/scout-check/SKILL.md"), '---\nname: scout-check\ndescription: "Run a quick scout check."\n---\n\n# Scout Check v1\n');

	git(dir, ["add", "-A"]);
	git(dir, ["commit", "-m", "v1.0.0"]);
	const commit1 = git(dir, ["rev-parse", "HEAD"]);
	return { dir, commit1, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function makePineHome(): { home: string; cleanup: () => void } {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "pine-catalog-sync-home-"));
	fs.mkdirSync(path.join(home, "agents", "main", "workspace"), { recursive: true });
	writeFile(
		path.join(home, "pine.json"),
		JSON.stringify({ main: "main", defaults: { model: "anthropic/claude-sonnet-4-6" }, catalogs: [] }, null, 2),
	);
	writeFile(path.join(home, "agents", "main", "agent.json"), JSON.stringify({ tools: ["read", "bash", "edit", "write"] }, null, 2));
	writeFile(path.join(home, "agents", "main", "workspace", "AGENTS.md"), "# Main\n");
	return { home, cleanup: () => fs.rmSync(home, { recursive: true, force: true }) };
}

test("unifiedDiff produces clean hunks and empty string for identical text", () => {
	assert.equal(unifiedDiff("a/x", "b/x", "one\ntwo\n", "one\ntwo\n"), "");
	const diff = unifiedDiff("base/AGENTS.md", "local/AGENTS.md", "line 1\nline 2\nline 3\n", "line 1\nline 2 edited\nline 3\n");
	assert.match(diff, /--- base\/AGENTS\.md/);
	assert.match(diff, /\+\+\+ local\/AGENTS\.md/);
	assert.match(diff, /-line 2/);
	assert.match(diff, /\+line 2 edited/);
});

test("catalog-sync: 3-way status, diffs, advanceCatalogBase (pull), and stageUpstreamBundle (push + secret guard)", async () => {
	const repo = makeGitCatalogRepo();
	const env = makePineHome();
	try {
		const cfg = loadConfig(env.home);
		await addCatalog(cfg, { id: "tap", name: "Test Tap", source: repo.dir, refresh: true });
		const installed = await installFromCatalog(cfg, "tap", "scout", { mode: "agent", id: "scout" });
		assert.equal(installed.mode, "agent");

		const agent = cfg.agents.scout;
		// origin-base/ now also snapshots skills/.
		assert.ok(fs.existsSync(path.join(agent.dir, ORIGIN_BASE_DIR, "skills", "scout-check", "SKILL.md")));
		const origin1 = readAgentOrigin(agent);
		assert.equal(origin1?.commit, repo.commit1);

		// Local edits: AGENTS.md (local-only), SOUL.md (will be both-modified), MEMORY.md + .env (must stay excluded), notes.md (untracked candidate).
		writeFile(path.join(agent.workspace, "AGENTS.md"), `# Scout\n\nWorkspace: ${agent.workspace}\nStep 1: check target.\nStep 2: local improvement.\n`);
		writeFile(path.join(agent.workspace, "SOUL.md"), "# Tone\n\nConcise, direct, French replies.\n");
		writeFile(path.join(agent.workspace, "MEMORY.md"), "# Private memory\n\nNever publish this.\n");
		writeFile(path.join(agent.workspace, "notes.md"), "# Extra local runbook\n");
		writeFile(path.join(env.home, ".env"), "SECRET_TOKEN=super_secret_value_12345\n");

		// Upstream commit C2: modify SOUL.md (conflict), runbook.md (upstream-only), add new-guide.md (added-upstream), update skill.
		writeFile(path.join(repo.dir, `agents/scout/${PINE_EXTENSION_KEY}/SOUL.md`), "# Tone\n\nConcise, direct, zero emoji.\n");
		writeFile(path.join(repo.dir, `agents/scout/${PINE_EXTENSION_KEY}/files/runbook.md`), "# Runbook\n\n- Check status\n- Verify output\n- Report result\n");
		writeFile(path.join(repo.dir, `agents/scout/${PINE_EXTENSION_KEY}/files/new-guide.md`), "# New Upstream Guide\n");
		writeFile(path.join(repo.dir, "agents/scout/skills/scout-check/SKILL.md"), '---\nname: scout-check\ndescription: "Run a quick scout check."\n---\n\n# Scout Check v2\n');
		writeFile(
			path.join(repo.dir, "agents/scout/plugin.json"),
			JSON.stringify(
				{
					$schema: AGENT_PLUGIN_SCHEMA,
					name: "scout",
					version: "1.1.0",
					description: "Scout agent",
					extensions: {
						[PINE_EXTENSION_KEY]: {
							schemaVersion: 1,
							template: `${PINE_EXTENSION_KEY}/agent-template.json`,
							workspaceFiles: ["AGENTS.md", "SOUL.md", "TOOLS.md"],
							includedFiles: ["runbook.md", "new-guide.md"],
						},
					},
				},
				null,
				2,
			),
		);
		git(repo.dir, ["add", "-A"]);
		git(repo.dir, ["commit", "-m", "v1.1.0"]);
		const commit2 = git(repo.dir, ["rev-parse", "HEAD"]);

		const status = await inspectCatalogSync(cfg, "scout", { refresh: true, includeDiff: true, includeContents: true });
		assert.equal(status.origin.commit, repo.commit1);
		assert.equal(status.upstreamCommit, commit2);
		assert.equal(status.upstreamVersion, "1.1.0");
		assert.equal(status.upToDate, false);
		assert.equal(status.hasLocalChanges, true);
		assert.equal(status.hasUpstreamChanges, true);

		const byPath = new Map(status.files.map((f) => [f.path, f]));
		assert.equal(byPath.get("AGENTS.md")?.state, "local-only");
		assert.match(byPath.get("AGENTS.md")?.localDiff ?? "", /\+Step 2: local improvement\./);
		assert.equal(byPath.get("SOUL.md")?.state, "both-modified");
		assert.match(byPath.get("SOUL.md")?.localDiff ?? "", /\+Concise, direct, French replies\./);
		assert.match(byPath.get("SOUL.md")?.upstreamDiff ?? "", /\+Concise, direct, zero emoji\./);
		assert.equal(byPath.get("SOUL.md")?.baseContent, "# Tone\n\nConcise and direct.\n");
		assert.equal(byPath.get("files/runbook.md")?.state, "upstream-only");
		assert.equal(byPath.get("files/new-guide.md")?.state, "added-upstream");
		assert.equal(byPath.get("skills/scout-check/SKILL.md")?.state, "upstream-only");
		assert.equal(byPath.get("TOOLS.md")?.state, "unchanged");

		// MEMORY.md and .env must NEVER appear in tracked or untracked lists; notes.md should.
		assert.ok(!byPath.has("MEMORY.md"));
		assert.ok(!status.untrackedWorkspaceFiles.includes("MEMORY.md"));
		assert.ok(!status.untrackedWorkspaceFiles.includes(".env"));
		assert.deepEqual(status.untrackedWorkspaceFiles, ["notes.md"]);

		// Simulate owner-approved 3-way merge pull into workspace + advanceCatalogBase with syncSkills.
		writeFile(path.join(agent.workspace, "SOUL.md"), "# Tone\n\nConcise, direct, French replies, zero emoji.\n");
		writeFile(path.join(agent.workspace, "runbook.md"), "# Runbook\n\n- Check status\n- Verify output\n- Report result\n");
		writeFile(path.join(agent.workspace, "new-guide.md"), "# New Upstream Guide\n");

		const adv = await advanceCatalogBase(cfg, "scout", { refresh: false, syncSkills: true });
		assert.equal(adv.previousCommit, repo.commit1);
		assert.equal(adv.origin.commit, commit2);
		assert.equal(adv.origin.version, "1.1.0");
		assert.ok(adv.origin.updatedAt);
		assert.equal(adv.skillsUpdated, true);

		const installedSkillPath = path.join(agent.dir, "packages", "local", "scout", "skills", "scout-check", "SKILL.md");
		assert.match(fs.readFileSync(installedSkillPath, "utf8"), /Scout Check v2/);

		const afterPull = await inspectCatalogSync(cfg, "scout", { refresh: false });
		assert.equal(afterPull.upToDate, true);
		assert.equal(afterPull.hasUpstreamChanges, false);
		assert.equal(afterPull.hasLocalChanges, true);
		const afterMap = new Map(afterPull.files.map((f) => [f.path, f]));
		assert.equal(afterMap.get("AGENTS.md")?.state, "local-only");
		assert.equal(afterMap.get("SOUL.md")?.state, "local-only");
		assert.equal(afterMap.get("files/runbook.md")?.state, "unchanged");
		assert.equal(afterMap.get("files/new-guide.md")?.state, "unchanged");
		assert.equal(afterMap.get("skills/scout-check/SKILL.md")?.state, "unchanged");

		// Stage a clean, normalized, secret-free upstream bundle for a push PR.
		const stageDir = path.join(agent.workspace, "scout-pr-stage");
		const staged = await stageUpstreamBundle(cfg, "scout", stageDir, { files: ["AGENTS.md"] });
		assert.equal(staged.pluginName, "scout");
		assert.deepEqual(staged.overlayedLocal, ["AGENTS.md"]);
		const stagedAgents = fs.readFileSync(path.join(stageDir, PINE_EXTENSION_KEY, "AGENTS.md"), "utf8");
		assert.ok(stagedAgents.includes("${PINE_WORKSPACE}"), "workspace path must be normalized back to ${PINE_WORKSPACE}");
		assert.ok(!stagedAgents.includes(agent.workspace), "raw local workspace path must not leak");
		assert.ok(stagedAgents.includes("Step 2: local improvement."));
		assert.ok(!fs.existsSync(path.join(stageDir, PINE_EXTENSION_KEY, "MEMORY.md")), "MEMORY.md must never be staged");
		assert.doesNotThrow(() => validateAgentBundle(stageDir));

		// Secret guard: refuse staging if a local file contains an .env secret or hardcoded token, and clean up stage dir.
		writeFile(path.join(agent.workspace, "AGENTS.md"), "# Scout\n\nLeaked: super_secret_value_12345\n");
		const badStage = path.join(agent.workspace, "bad-stage");
		await assert.rejects(() => stageUpstreamBundle(cfg, "scout", badStage), /SECRET_TOKEN/);
		assert.ok(!fs.existsSync(badStage), "failed staging dir must be removed");

		// Forbidden path guard: refuse MEMORY.md or writing inside pine home outside workspace.
		writeFile(path.join(agent.workspace, "AGENTS.md"), "# Scout\n\nClean.\n");
		await assert.rejects(() => stageUpstreamBundle(cfg, "scout", path.join(agent.workspace, "mem-stage"), { files: ["MEMORY.md"] }), /unsupported|forbidden/i);
		await assert.rejects(() => stageUpstreamBundle(cfg, "scout", path.join(env.home, "escaped-stage")), /outside the agent workspace/i);
	} finally {
		repo.cleanup();
		env.cleanup();
	}
});

test("catalog-sync: bundled skill & tool auto-load only when origin.json exists, enforce isolation and plan/manual gates", async () => {
	const repo = makeGitCatalogRepo();
	try {
		const h = await harness({
			pine: { main: "main", defaults: { mode: "safe" } },
			agents: { main: {}, plain: {} },
		});
		try {
			// Before any catalog agent exists: neither main nor plain gets catalog-sync skill or tool.
			await h.pine.agents.run({ agent: "plain", prompt: "hi", ...owner });
			assert.ok(!skillsIn(h, h.mock.state.requests.at(-1)).includes("catalog-sync"));
			assert.ok(!h.toolsOffered(h.mock.state.requests.at(-1)).includes("catalog_sync"));
			await h.pine.agents.run({ agent: "main", prompt: "hi", ...owner });
			assert.ok(!skillsIn(h, h.mock.state.requests.at(-1)).includes("catalog-sync"));
			assert.ok(!h.toolsOffered(h.mock.state.requests.at(-1)).includes("catalog_sync"));

			// Install `scout` from local git catalog into the live harness.
			await addCatalog(h.pine.cfg, { id: "tap", name: "Test Tap", source: repo.dir, refresh: true });
			await h.pine.agents.installCatalogPlugin("tap", "scout", { mode: "agent", id: "scout" });

			// `scout` and `main` now both get the bundled `catalog-sync` skill and `catalog_sync` tool; `plain` still does not.
			assert.ok(listSkills(h.pine.cfg, h.pine.cfg.agents.scout, "main").some((s) => s.name === "catalog-sync" && s.bundled));
			assert.ok(listSkills(h.pine.cfg, h.pine.cfg.agents.main, "main").some((s) => s.name === "catalog-sync" && s.bundled));
			assert.ok(!listSkills(h.pine.cfg, h.pine.cfg.agents.plain, "main").some((s) => s.name === "catalog-sync"));

			await h.pine.agents.run({ agent: "scout", prompt: "hello", ...owner });
			assert.ok(skillsIn(h, h.mock.state.requests.at(-1)).includes("catalog-sync"));
			assert.ok(h.toolsOffered(h.mock.state.requests.at(-1)).includes("catalog_sync"));

			// Untrusted run NEVER receives catalog_sync tool.
			await h.pine.agents.run({ agent: "scout", session: "outside", prompt: "hello", trust: "untrusted" });
			assert.ok(!h.toolsOffered(h.mock.state.requests.at(-1)).includes("catalog_sync"));

			// Non-main agent can run status on itself, but is refused targeting another agent.
			await h.pine.agents.run({
				agent: "scout",
				prompt: mockMsg([
					{ tools: [call("pine_other", { action: "catalog_sync", op: "status" }), call("pine_other", { action: "catalog_sync", op: "status", agent: "main" })] },
					{ text: "checked" },
				]),
				...owner,
			});
			const [ownOk, otherDenied] = h.toolResults().slice(-2);
			assert.match(ownOk, /Agent: scout/);
			assert.match(ownOk, /up to date/);
			assert.match(otherDenied, /only the main agent/i);

			// Main agent CAN inspect `scout`.
			await h.pine.agents.run({
				agent: "main",
				prompt: mockMsg([{ tools: [call("pine_other", { action: "catalog_sync", op: "status", agent: "scout" })] }, { text: "ok" }]),
				...owner,
			});
			assert.match(h.toolResults().at(-1) ?? "", /Agent: scout/);

			// Plan mode: status (look) is allowed, advance_base (setup) is refused.
			h.pine.agents.setMode("scout", "plan", "planning");
			await h.pine.agents.run({
				agent: "scout",
				session: "planning",
				prompt: mockMsg([
					{ tools: [call("pine_other", { action: "catalog_sync", op: "status" }), call("pine_other", { action: "catalog_sync", op: "advance_base" })] },
					{ text: "planned" },
				]),
				...owner,
			});
			const [planStatus, planAdvance] = h.toolResults().slice(-2);
			assert.match(planStatus, /Agent: scout/);
			assert.match(planAdvance, /plan/i);

			// Manual mode: advance_base asks owner approval and aborts if denied.
			h.pine.agents.setMode("scout", "manual", "careful");
			const asked: any[] = [];
			h.pine.bus.subscribe("approval/requested", (e) => {
				asked.push(e.payload);
				h.pine.approvals.decide((e.payload as any).id, false, "denied-in-test");
			});
			await h.pine.agents.run({
				agent: "scout",
				session: "careful",
				prompt: mockMsg([{ tools: [call("catalog_sync", { op: "advance_base" })] }, { text: "stopped" }]),
				...owner,
			});
			assert.equal(asked.at(-1)?.tool, "catalog_sync");
			assert.match(h.toolResults().at(-1) ?? "", /denied-in-test|not advanced/i);
		} finally {
			await h.close();
		}
	} finally {
		repo.cleanup();
	}
});

test("catalog-sync: Control API endpoints (/status, /sync-base, /stage-upstream)", async () => {
	const repo = makeGitCatalogRepo();
	const h = await harness({
		pine: { http: { port: 0 }, main: "main" },
		agents: { main: {} },
	});
	try {
		const base = `http://127.0.0.1:${h.pine.http!.port}`;
		const headers = { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" };

		await addCatalog(h.pine.cfg, { id: "tap", name: "Test Tap", source: repo.dir, refresh: true });
		await h.pine.agents.installCatalogPlugin("tap", "scout", { mode: "agent", id: "scout" });

		// Make one local edit and one upstream edit.
		const ws = h.pine.cfg.agents.scout.workspace;
		writeFile(path.join(ws, "TOOLS.md"), "# Tools\n\nUse default scripts + local helper.\n");
		writeFile(path.join(repo.dir, `agents/scout/${PINE_EXTENSION_KEY}/SOUL.md`), "# Tone\n\nUpstream update.\n");
		git(repo.dir, ["add", "-A"]);
		git(repo.dir, ["commit", "-m", "v1.0.1"]);
		const commit2 = git(repo.dir, ["rev-parse", "HEAD"]);

		const stRes = await fetch(`${base}/catalogs/agents/scout/status?refresh=1&diff=1`, { headers });
		assert.equal(stRes.status, 200);
		const st = (await stRes.json()) as any;
		assert.equal(st.upstreamCommit, commit2);
		assert.equal(st.hasLocalChanges, true);
		assert.equal(st.hasUpstreamChanges, true);

		const stageOut = path.join(ws, "api-stage");
		const stageRes = await fetch(`${base}/catalogs/agents/scout/stage-upstream`, {
			method: "POST",
			headers,
			body: JSON.stringify({ outDir: stageOut, files: ["TOOLS.md"] }),
		});
		assert.equal(stageRes.status, 200);
		const staged = (await stageRes.json()) as any;
		assert.deepEqual(staged.overlayedLocal, ["TOOLS.md"]);
		assert.ok(fs.existsSync(path.join(stageOut, "plugin.json")));

		const advRes = await fetch(`${base}/catalogs/agents/scout/sync-base`, {
			method: "POST",
			headers,
			body: JSON.stringify({ refresh: false }),
		});
		assert.equal(advRes.status, 200);
		const adv = (await advRes.json()) as any;
		assert.equal(adv.origin.commit, commit2);
		assert.equal(JSON.parse(fs.readFileSync(path.join(h.pine.cfg.agents.scout.dir, ORIGIN_FILE), "utf8")).commit, commit2);
	} finally {
		await h.close();
		repo.cleanup();
	}
});
