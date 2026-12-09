import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadConfig } from "../src/config.ts";
import {
	clearGhTokenCache,
	computeStacks,
	fetchRepoPrs,
	GITHUB,
	githubTokenWorks,
	parseGitHubSlug,
	repoGitHubSlug,
	resolveGitHubToken,
} from "../src/github.ts";
import { rootsFor, sandboxAvailable, shellEnv } from "../src/security.ts";
import { assertPrivate, harness, until } from "./support/harness.ts";

const boxed = { skip: !sandboxAvailable() && "sandbox is unavailable on this system" };
const GOOD_TOKEN = "ghp_owner_test_token_9876543210";

function makeRepo(t: { after(fn: () => void): void }, remoteUrl?: string): { dir: string; git: (...args: string[]) => string } {
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.homedir(), ".pine-test-github-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	const git = (...args: string[]) =>
		execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], {
			stdio: "pipe",
			env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
		}).toString();
	fs.writeFileSync(path.join(dir, "a.txt"), "hello\n");
	git("init", "-q", "-b", "main");
	git("add", ".");
	git("commit", "-q", "-m", "initial");
	if (remoteUrl) git("remote", "add", "origin", remoteUrl);
	return { dir, git };
}

async function mockGitHub(handler: (req: http.IncomingMessage, body: any, res: http.ServerResponse) => void) {
	const seen: Array<{ method: string; path: string; headers: http.IncomingHttpHeaders; body: any }> = [];
	const server = http.createServer(async (req, res) => {
		let raw = "";
		for await (const chunk of req) raw += chunk;
		const parsed = raw ? JSON.parse(raw) : undefined;
		seen.push({ method: req.method ?? "GET", path: req.url ?? "/", headers: req.headers, body: parsed });
		handler(req, parsed, res);
	});
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	const url = `http://127.0.0.1:${(server.address() as any).port}`;
	return { url, seen, close: () => new Promise<void>((r) => server.close(() => r())) };
}

test("parseGitHubSlug accepts strict github.com HTTPS/SSH remotes and rejects credentials, other hosts, and traversal", () => {
	assert.equal(parseGitHubSlug("https://github.com/pmndre/pine"), "pmndre/pine");
	assert.equal(parseGitHubSlug("https://github.com/pmndre/pine.git"), "pmndre/pine");
	assert.equal(parseGitHubSlug("https://github.com/pmndre/pine/"), "pmndre/pine");
	assert.equal(parseGitHubSlug("https://GitHub.com/Org_1/Repo-2.js.git"), "Org_1/Repo-2.js");
	assert.equal(parseGitHubSlug("git@github.com:pmndre/pine.git"), "pmndre/pine");
	assert.equal(parseGitHubSlug("git@github.com:pmndre/pine"), "pmndre/pine");
	assert.equal(parseGitHubSlug("ssh://git@github.com/pmndre/pine.git"), "pmndre/pine");
	assert.equal(parseGitHubSlug("ssh://git@github.com/pmndre/pine"), "pmndre/pine");

	// Credentials
	assert.equal(parseGitHubSlug("https://user:pass@github.com/pmndre/pine.git"), undefined);
	assert.equal(parseGitHubSlug("https://ghp_secret@github.com/pmndre/pine.git"), undefined);
	assert.equal(parseGitHubSlug("ssh://user:pass@github.com/pmndre/pine.git"), undefined);

	// Wrong schemes / other hosts
	assert.equal(parseGitHubSlug("http://github.com/pmndre/pine.git"), undefined);
	assert.equal(parseGitHubSlug("git://github.com/pmndre/pine.git"), undefined);
	assert.equal(parseGitHubSlug("https://gitlab.com/pmndre/pine.git"), undefined);
	assert.equal(parseGitHubSlug("git@gitlab.com:pmndre/pine.git"), undefined);
	assert.equal(parseGitHubSlug("https://github.com.evil.com/pmndre/pine.git"), undefined);
	assert.equal(parseGitHubSlug("https://evil-github.com/pmndre/pine.git"), undefined);

	// Traversal / extra path / query / fragment / encoded separators
	assert.equal(parseGitHubSlug("https://github.com/pmndre/../pine"), undefined);
	assert.equal(parseGitHubSlug("https://github.com/../pine"), undefined);
	assert.equal(parseGitHubSlug("https://github.com/./pine"), undefined);
	assert.equal(parseGitHubSlug("https://github.com/pmndre/.."), undefined);
	assert.equal(parseGitHubSlug("https://github.com/pmndre/."), undefined);
	assert.equal(parseGitHubSlug("https://github.com/pmndre/pine/issues"), undefined);
	assert.equal(parseGitHubSlug("https://github.com/pmndre/pine?tab=1"), undefined);
	assert.equal(parseGitHubSlug("https://github.com/pmndre/pine#readme"), undefined);
	assert.equal(parseGitHubSlug("https://github.com/pmndre/pine%2fother"), undefined);
	assert.equal(parseGitHubSlug("https://github.com/pmndre/.git"), undefined);
	assert.equal(parseGitHubSlug(""), undefined);
});

test("computeStacks computes chains, branching stacks, repo isolation, and guards against cycles", () => {
	// Single branch or independent sibling branches on main are not stacks.
	assert.equal(computeStacks([{ key: "a", repo: "/r", branch: "feat-a", parent: "main" }]).size, 0);
	assert.equal(
		computeStacks([
			{ key: "root", repo: "/r", branch: "main" },
			{ key: "a", repo: "/r", branch: "feat-a", parent: "main" },
			{ key: "b", repo: "/r", branch: "feat-b", parent: "main" },
		]).size,
		0,
	);

	// Linear chain of 3
	const linear = computeStacks([
		{ key: "root", repo: "/r", branch: "main" },
		{ key: "w1", repo: "/r", branch: "feat-1", parent: "main" },
		{ key: "w2", repo: "/r", branch: "feat-2", parent: "feat-1" },
		{ key: "w3", repo: "/r", branch: "feat-3", parent: "feat-2" },
	]);
	assert.equal(linear.has("root"), false);
	assert.deepEqual(linear.get("w1"), { index: 1, size: 3, root: "main", parent: "main" });
	assert.deepEqual(linear.get("w2"), { index: 2, size: 3, root: "main", parent: "feat-1" });
	assert.deepEqual(linear.get("w3"), { index: 3, size: 3, root: "main", parent: "feat-2" });

	// Branching tree: feat-1 -> feat-2a -> feat-3a AND feat-1 -> feat-2b
	const branching = computeStacks([
		{ key: "w1", repo: "/r", branch: "feat-1", parent: "main" },
		{ key: "w2a", repo: "/r", branch: "feat-2a", parent: "feat-1" },
		{ key: "w3a", repo: "/r", branch: "feat-3a", parent: "feat-2a" },
		{ key: "w2b", repo: "/r", branch: "feat-2b", parent: "feat-1" },
	]);
	assert.deepEqual(branching.get("w1"), { index: 1, size: 3, root: "main", parent: "main" });
	assert.deepEqual(branching.get("w2a"), { index: 2, size: 3, root: "main", parent: "feat-1" });
	assert.deepEqual(branching.get("w3a"), { index: 3, size: 3, root: "main", parent: "feat-2a" });
	assert.deepEqual(branching.get("w2b"), { index: 2, size: 2, root: "main", parent: "feat-1" });

	// Cross-repo isolation: identical branch names in separate repos do not form a stack.
	const separate = computeStacks([
		{ key: "r1", repo: "/repo-1", branch: "feat-1", parent: "main" },
		{ key: "r2", repo: "/repo-2", branch: "feat-2", parent: "feat-1" },
	]);
	assert.equal(separate.size, 0);

	// Cycle guard: self-loop, 2-cycle with tail, and 3-cycle are ignored while valid chains still resolve.
	const cyclic = computeStacks([
		{ key: "self", repo: "/r", branch: "s", parent: "s" },
		{ key: "c1", repo: "/r", branch: "a", parent: "b" },
		{ key: "c2", repo: "/r", branch: "b", parent: "a" },
		{ key: "tail", repo: "/r", branch: "c", parent: "a" },
		{ key: "t1", repo: "/r", branch: "x", parent: "y" },
		{ key: "t2", repo: "/r", branch: "y", parent: "z" },
		{ key: "t3", repo: "/r", branch: "z", parent: "x" },
		{ key: "ok1", repo: "/r", branch: "good-1", parent: "main" },
		{ key: "ok2", repo: "/r", branch: "good-2", parent: "good-1" },
	]);
	assert.deepEqual([...cyclic.keys()].sort(), ["ok1", "ok2"]);
	assert.deepEqual(cyclic.get("ok1"), { index: 1, size: 2, root: "main", parent: "main" });
	assert.deepEqual(cyclic.get("ok2"), { index: 2, size: 2, root: "main", parent: "good-1" });
});

test("fetchRepoPrs and githubTokenWorks reject redirects and filter non-github.com PR URLs", async (t) => {
	let redirectTargetHit = false;
	const server = await mockGitHub((req, body, res) => {
		if (req.url === "/redirected") {
			redirectTargetHit = true;
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify({ login: "evil" }));
			return;
		}
		if (req.headers["x-test-redirect"] === "1" || req.url === "/user") {
			res.writeHead(302, { location: `${server.url}/redirected` });
			res.end();
			return;
		}
		if (req.url === "/graphql") {
			// Verify tracked branches are capped at 30.
			assert.equal(Object.keys(body.variables).filter((k) => k.startsWith("b")).length, 30);
			res.writeHead(200, { "content-type": "application/json" });
			res.end(
				JSON.stringify({
					data: {
						repository: {
							open: {
								nodes: [
									{
										number: 10,
										title: "Open PR",
										url: "https://github.com/pmndre/pine/pull/10",
										state: "OPEN",
										isDraft: false,
										headRefName: "feat-open",
										baseRefName: "main",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
									},
									{
										number: 11,
										title: "Draft PR",
										url: "https://github.com/pmndre/pine/pull/11",
										state: "OPEN",
										isDraft: true,
										headRefName: "feat-draft",
										baseRefName: "feat-open",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: "EXPECTED" } } }] },
									},
									{
										number: 99,
										title: "Phishing URL",
										url: "https://evil.example/pmndre/pine/pull/99",
										state: "OPEN",
										isDraft: false,
										headRefName: "feat-evil",
										baseRefName: "main",
									},
									{
										number: 98,
										title: "Plain HTTP URL",
										url: "http://github.com/pmndre/pine/pull/98",
										state: "OPEN",
										isDraft: false,
										headRefName: "feat-http",
										baseRefName: "main",
									},
									{
										number: 97,
										title: "Javascript URL",
										url: "javascript:alert(1)",
										state: "OPEN",
										isDraft: false,
										headRefName: "feat-js",
										baseRefName: "main",
									},
								],
							},
							b0: {
								nodes: [
									{
										number: 12,
										title: "Merged PR",
										url: "https://github.com/pmndre/pine/pull/12",
										state: "MERGED",
										isDraft: false,
										headRefName: "feat-merged",
										baseRefName: "main",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
									},
								],
							},
							b1: {
								nodes: [
									{
										number: 13,
										title: "Closed PR",
										url: "https://github.com/pmndre/pine/pull/13",
										state: "CLOSED",
										isDraft: false,
										headRefName: "feat-closed",
										baseRefName: "main",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: "ERROR" } } }] },
									},
								],
							},
						},
					},
				}),
			);
			return;
		}
		res.writeHead(404);
		res.end();
	});
	t.after(() => server.close());
	const was = { ...GITHUB };
	GITHUB.url = server.url;
	t.after(() => Object.assign(GITHUB, was));

	// Redirect on /user is rejected and never followed.
	await assert.rejects(githubTokenWorks(GOOD_TOKEN), /could not be reached/);
	assert.equal(redirectTargetHit, false, "token must never be sent across a redirect");

	// Non-github.com URLs are dropped; valid PR states and CI rollups are normalized.
	const branches = ["feat-merged", "feat-closed", ...Array.from({ length: 35 }, (_, i) => `extra-${i}`)];
	const result = await fetchRepoPrs("pmndre/pine", branches, GOOD_TOKEN);
	assert.equal(server.seen.at(-1)!.headers.authorization, `Bearer ${GOOD_TOKEN}`);
	assert.deepEqual(result.prs.get("feat-open"), {
		number: 10,
		state: "open",
		url: "https://github.com/pmndre/pine/pull/10",
		title: "Open PR",
		base: "main",
		ci: "pass",
	});
	assert.deepEqual(result.prs.get("feat-draft"), {
		number: 11,
		state: "draft",
		url: "https://github.com/pmndre/pine/pull/11",
		title: "Draft PR",
		base: "feat-open",
		ci: "pending",
	});
	assert.deepEqual(result.prs.get("feat-merged"), {
		number: 12,
		state: "merged",
		url: "https://github.com/pmndre/pine/pull/12",
		title: "Merged PR",
		base: "main",
		ci: "fail",
	});
	assert.deepEqual(result.prs.get("feat-closed"), {
		number: 13,
		state: "closed",
		url: "https://github.com/pmndre/pine/pull/13",
		title: "Closed PR",
		base: "main",
		ci: "fail",
	});
	assert.equal(result.prs.has("feat-evil"), false);
	assert.equal(result.prs.has("feat-http"), false);
	assert.equal(result.prs.has("feat-js"), false);

	// Redirect on /graphql is also rejected and never followed.
	const redirectServer = await mockGitHub((req, _body, res) => {
		if (req.url === "/elsewhere") {
			redirectTargetHit = true;
			res.writeHead(200);
			res.end("{}");
			return;
		}
		res.writeHead(302, { location: `${redirectServer.url}/elsewhere` });
		res.end();
	});
	t.after(() => redirectServer.close());
	GITHUB.url = redirectServer.url;
	await assert.rejects(fetchRepoPrs("pmndre/pine", ["main"], GOOD_TOKEN));
	assert.equal(redirectTargetHit, false, "GraphQL token must never be sent across a redirect");
});

test("fetchRepoPrs parses Retry-After, x-ratelimit-remaining=0 + x-ratelimit-reset, and GraphQL RATE_LIMITED", async (t) => {
	let mode: "retry-after" | "reset-header" | "gql-limited" = "retry-after";
	const resetSec = Math.floor(Date.now() / 1000) + 120;
	const server = await mockGitHub((_req, _body, res) => {
		if (mode === "retry-after") {
			res.writeHead(429, { "retry-after": "45", "content-type": "application/json" });
			res.end(JSON.stringify({ message: "secondary rate limit" }));
			return;
		}
		if (mode === "reset-header") {
			res.writeHead(403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(resetSec), "content-type": "application/json" });
			res.end(JSON.stringify({ message: "API rate limit exceeded" }));
			return;
		}
		res.writeHead(200, { "content-type": "application/json" });
		res.end(JSON.stringify({ data: null, errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] }));
	});
	t.after(() => server.close());
	const was = { ...GITHUB };
	GITHUB.url = server.url;
	t.after(() => Object.assign(GITHUB, was));

	const before = Date.now();
	const r1 = await fetchRepoPrs("pmndre/pine", ["main"], GOOD_TOKEN);
	assert.equal(r1.prs.size, 0);
	assert.ok(r1.rateLimitedUntil && r1.rateLimitedUntil >= before + 44_000 && r1.rateLimitedUntil <= before + 50_000);

	mode = "reset-header";
	const r2 = await fetchRepoPrs("pmndre/pine", ["main"], GOOD_TOKEN);
	assert.equal(r2.prs.size, 0);
	assert.equal(r2.rateLimitedUntil, resetSec * 1000);

	mode = "gql-limited";
	const r3 = await fetchRepoPrs("pmndre/pine", ["main"], GOOD_TOKEN);
	assert.equal(r3.prs.size, 0);
	assert.ok(r3.rateLimitedUntil && r3.rateLimitedUntil > Date.now() + 50_000);
});

test("GitHub token stays in .env, is redacted, never enters process.env or shellEnv, and toggles via owner API", async (t) => {
	const server = await mockGitHub((req, _body, res) => {
		if (req.url === "/user") {
			if (req.headers.authorization !== `Bearer ${GOOD_TOKEN}`) {
				res.writeHead(401, { "content-type": "application/json" });
				res.end(JSON.stringify({ message: "Bad credentials" }));
				return;
			}
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify({ login: "owner" }));
			return;
		}
		res.writeHead(200, { "content-type": "application/json" });
		res.end(JSON.stringify({ data: { repository: { open: { nodes: [] } } } }));
	});
	t.after(() => server.close());
	const was = { ...GITHUB };
	GITHUB.url = server.url;
	GITHUB.readGhToken = async () => undefined;
	clearGhTokenCache();
	t.after(() => {
		Object.assign(GITHUB, was);
		clearGhTokenCache();
	});

	const h = await harness({ pine: { main: "main", http: { port: 0 } }, agents: { main: {} } });
	t.after(() => h.close());
	const api = async (url: string, body?: unknown) => {
		const res = await fetch(`http://127.0.0.1:${h.pine.http!.port}${url}`, {
			method: body !== undefined ? "POST" : "GET",
			headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" },
			body: body !== undefined ? JSON.stringify(body) : undefined,
		});
		return { status: res.status, body: (await res.json()) as any };
	};

	assert.equal((await api("/git/github")).body.configured, false);
	assert.equal((await api("/git/status")).body.remote.configured, false);
	assert.equal((await api("/git/github/key", { key: "   " })).status, 400);
	assert.equal((await api("/git/github/key", { key: "ghp_wrong_token_0000" })).status, 409);
	assert.equal(h.pine.cfg.githubToken, undefined);

	const envFile = path.join(h.home, ".env");
	assert.equal(fs.existsSync(envFile), false);

	// Valid sign-in stores GITHUB_TOKEN in .env only, adds to cfg.secrets, and redacts.
	const ok = await api("/git/github/key", { key: GOOD_TOKEN });
	assert.equal(ok.status, 200);
	assert.equal(ok.body.configured, true);
	assert.equal(ok.body.console, GITHUB.console);
	assertPrivate(envFile, 0o600);
	assert.match(fs.readFileSync(envFile, "utf8"), new RegExp(`^GITHUB_TOKEN=${GOOD_TOKEN}$`, "m"));
	assert.equal(h.pine.cfg.githubToken, GOOD_TOKEN);
	assert.ok(h.pine.cfg.secrets.includes(GOOD_TOKEN));
	assert.notEqual(process.env.GITHUB_TOKEN, GOOD_TOKEN);

	// Reloading config picks up githubToken and adds it to secrets without touching process.env.
	const reloaded = loadConfig(h.home);
	assert.equal(reloaded.githubToken, GOOD_TOKEN);
	assert.ok(reloaded.secrets.includes(GOOD_TOKEN));
	assert.notEqual(process.env.GITHUB_TOKEN, GOOD_TOKEN);

	// Neither narrow nor wide shellEnv ever exposes GITHUB_TOKEN.
	const agent = h.pine.cfg.agents.main;
	const roots = rootsFor(h.pine.cfg, agent);
	for (const env of [shellEnv(agent, roots, {}, false), shellEnv(agent, roots, {}, true)]) {
		assert.equal(env.GITHUB_TOKEN, undefined);
		assert.ok(!Object.values(env).some((v) => v?.includes(GOOD_TOKEN)));
	}

	// Redactor scrubs the token from events/logs.
	const seenEvents: any[] = [];
	h.pine.bus.subscribe("test/redact", (ev) => {
		seenEvents.push(ev.payload);
	});
	h.pine.bus.publish("test/redact", { text: `leak ${GOOD_TOKEN} here` }, { persist: false, source: "test" });
	await until(() => seenEvents.length > 0, 2000, "redacted event");
	assert.equal(seenEvents[0].text, "leak [redacted] here");

	// Sign-out removes GITHUB_TOKEN from .env and memory.
	const removed = await api("/git/github/key/remove", {});
	assert.equal(removed.status, 200);
	assert.equal(removed.body.configured, false);
	assert.equal(h.pine.cfg.githubToken, undefined);
	assert.ok(!fs.readFileSync(envFile, "utf8").includes("GITHUB_TOKEN"));
});

test("GET /git/status attaches cached PRs, computes offline/online stacks, emits pine/git-remote, and backs off on rate limits", boxed, async (t) => {
	const { dir } = makeRepo(t, "git@github.com:pmndre/pine.git");
	assert.equal(await repoGitHubSlug(dir), "pmndre/pine");

	let graphqlCalls = 0;
	let prCi: "PENDING" | "SUCCESS" = "PENDING";
	let rateLimitNext = false;
	const server = await mockGitHub((req, _body, res) => {
		if (req.url === "/user") {
			res.writeHead(req.headers.authorization === `Bearer ${GOOD_TOKEN}` ? 200 : 401, { "content-type": "application/json" });
			res.end(JSON.stringify({ login: "owner" }));
			return;
		}
		if (req.url === "/graphql") {
			graphqlCalls++;
			if (rateLimitNext) {
				res.writeHead(429, { "retry-after": "60", "content-type": "application/json" });
				res.end(JSON.stringify({ message: "rate limited" }));
				return;
			}
			res.writeHead(200, { "content-type": "application/json" });
			res.end(
				JSON.stringify({
					data: {
						repository: {
							open: {
								nodes: [
									{
										number: 101,
										title: "Base PR",
										url: "https://github.com/pmndre/pine/pull/101",
										state: "OPEN",
										isDraft: false,
										headRefName: "pine/wt1",
										baseRefName: "main",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: prCi } } }] },
									},
									{
										number: 102,
										title: "Stacked PR",
										url: "https://github.com/pmndre/pine/pull/102",
										state: "OPEN",
										isDraft: true,
										headRefName: "pine/wt2",
										baseRefName: "pine/wt1",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
									},
								],
							},
						},
					},
				}),
			);
			return;
		}
		res.writeHead(404);
		res.end();
	});
	t.after(() => server.close());
	const was = { ...GITHUB };
	GITHUB.url = server.url;
	GITHUB.readGhToken = async () => undefined;
	clearGhTokenCache();
	t.after(() => {
		Object.assign(GITHUB, was);
		clearGhTokenCache();
	});

	const h = await harness({ pine: { main: "main", http: { port: 0 } }, agents: { main: {} } });
	t.after(() => h.close());
	const api = async (url: string, body?: unknown) => {
		const res = await fetch(`http://127.0.0.1:${h.pine.http!.port}${url}`, {
			method: body !== undefined ? "POST" : "GET",
			headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" },
			body: body !== undefined ? JSON.stringify(body) : undefined,
		});
		return { status: res.status, body: (await res.json()) as any };
	};

	// Create two stacked worktrees: main -> pine/wt1 -> pine/wt2.
	await h.pine.agents.setFolder("main", "wt1", dir);
	const wt1 = await h.pine.agents.makeWorktree("main", "wt1");
	await h.pine.agents.setFolder("main", "wt2", dir);
	await h.pine.agents.makeWorktree("main", "wt2", { base: wt1.branch });

	// Offline (no token): stacks are computed from local worktree bases and no GitHub calls are made.
	const offline = await api("/git/status?fresh=1");
	assert.equal(offline.status, 200);
	assert.deepEqual(offline.body.remote, { configured: false });
	assert.equal(offline.body.worktrees["main:wt1"].pr, undefined);
	assert.deepEqual(offline.body.worktrees["main:wt1"].stack, { index: 1, size: 2, root: "main", parent: "main" });
	assert.deepEqual(offline.body.worktrees["main:wt2"].stack, { index: 2, size: 2, root: "main", parent: "pine/wt1" });
	assert.equal(graphqlCalls, 0);

	// pine/git-remote is reserved for the daemon itself (Rule 10): POST /events must reject it.
	const spoofed = await api("/events", { topic: "pine/git-remote", payload: { slug: "pmndre/pine" } });
	assert.equal(spoofed.status, 400);

	// Subscribe to pine/git-remote events and sign in: background refresh fetches PRs and publishes pine/git-remote.
	const remoteEvents: Array<{ slug?: string }> = [];
	h.pine.bus.subscribe("pine/git-remote", (ev) => {
		remoteEvents.push(ev.payload as { slug?: string });
	});

	const signedIn = await api("/git/github/key", { key: GOOD_TOKEN });
	assert.equal(signedIn.status, 200);
	await until(() => remoteEvents.some((e) => e.slug === "pmndre/pine"), 5000, "pine/git-remote event after sign-in");
	assert.equal(graphqlCalls, 1);

	const online = await api("/git/status");
	assert.equal(online.status, 200);
	assert.deepEqual(online.body.remote, { configured: true });
	assert.deepEqual(online.body.worktrees["main:wt1"].pr, {
		number: 101,
		state: "open",
		url: "https://github.com/pmndre/pine/pull/101",
		title: "Base PR",
		base: "main",
		ci: "pending",
	});
	assert.deepEqual(online.body.worktrees["main:wt2"].pr, {
		number: 102,
		state: "draft",
		url: "https://github.com/pmndre/pine/pull/102",
		title: "Stacked PR",
		base: "pine/wt1",
		ci: "pass",
	});
	assert.deepEqual(online.body.worktrees["main:wt1"].stack, { index: 1, size: 2, root: "main", parent: "main" });
	assert.deepEqual(online.body.worktrees["main:wt2"].stack, { index: 2, size: 2, root: "main", parent: "pine/wt1" });

	// Fresh floor (10s): an immediate fresh=1 does not re-hit GraphQL.
	await api("/git/status?fresh=1");
	assert.equal(graphqlCalls, 1);

	// Rate-limit backoff: clear cache, trigger a 429 response, and verify subsequent calls do not hit GraphQL while limited.
	rateLimitNext = true;
	h.pine.agents.clearPrCache();
	await api("/git/status?fresh=1");
	await until(() => graphqlCalls === 2, 5000, "rate-limited GraphQL attempt");
	// Wait briefly until prPending settles, then verify another fresh=1 respects rateLimitedUntil and skips GraphQL.
	await until(() => (h.pine.agents as any).prPending.size === 0, 5000, "prPending to settle");
	await api("/git/status?fresh=1");
	assert.equal(graphqlCalls, 2, "must not re-fetch while rateLimitedUntil is active");

	// Sign-out clears cached PRs and restores offline mode.
	rateLimitNext = false;
	prCi = "SUCCESS";
	await api("/git/github/key/remove", {});
	const afterOut = await api("/git/status?fresh=1");
	assert.deepEqual(afterOut.body.remote, { configured: false });
	assert.equal(afterOut.body.worktrees["main:wt1"].pr, undefined);
	assert.deepEqual(afterOut.body.worktrees["main:wt1"].stack, { index: 1, size: 2, root: "main", parent: "main" });
});

test("gh auth token fallback detects PRs without .env, redacts token, prefers .env, and backs off on 401", boxed, async (t) => {
	const GH_TOKEN = "gho_cli_fallback_token_1234567890";
	const { dir } = makeRepo(t, "git@github.com:pmndre/pine.git");

	let graphqlCalls = 0;
	let lastAuth = "";
	let rejectGhToken = false;
	const server = await mockGitHub((req, _body, res) => {
		lastAuth = String(req.headers.authorization ?? "");
		if (req.url === "/user") {
			res.writeHead(lastAuth === `Bearer ${GOOD_TOKEN}` ? 200 : 401, { "content-type": "application/json" });
			res.end(JSON.stringify({ login: "owner" }));
			return;
		}
		if (req.url === "/graphql") {
			graphqlCalls++;
			if (rejectGhToken && lastAuth === `Bearer ${GH_TOKEN}`) {
				res.writeHead(401, { "content-type": "application/json" });
				res.end(JSON.stringify({ message: "Bad credentials" }));
				return;
			}
			res.writeHead(200, { "content-type": "application/json" });
			res.end(
				JSON.stringify({
					data: {
						repository: {
							open: { nodes: [] },
							b0: {
								nodes: [
									{
										number: 208,
										title: "Merged via gh fallback",
										url: "https://github.com/pmndre/pine/pull/208",
										state: "MERGED",
										isDraft: false,
										headRefName: "pine/wt1",
										baseRefName: "main",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
									},
								],
							},
						},
					},
				}),
			);
			return;
		}
		res.writeHead(404);
		res.end();
	});
	t.after(() => server.close());

	let ghReads = 0;
	const was = { ...GITHUB };
	GITHUB.url = server.url;
	GITHUB.readGhToken = async () => {
		ghReads++;
		return GH_TOKEN;
	};
	clearGhTokenCache();
	t.after(() => {
		Object.assign(GITHUB, was);
		clearGhTokenCache();
	});

	const h = await harness({ pine: { main: "main", http: { port: 0 } }, agents: { main: {} } });
	t.after(() => h.close());
	const api = async (url: string, body?: unknown) => {
		const res = await fetch(`http://127.0.0.1:${h.pine.http!.port}${url}`, {
			method: body !== undefined ? "POST" : "GET",
			headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" },
			body: body !== undefined ? JSON.stringify(body) : undefined,
		});
		return { status: res.status, body: (await res.json()) as any };
	};

	await h.pine.agents.setFolder("main", "wt1", dir);
	await h.pine.agents.makeWorktree("main", "wt1");

	// Without .env GITHUB_TOKEN, gh fallback reports configured + source: "gh" and is cached in memory.
	const ghState = await api("/git/github");
	assert.equal(ghState.status, 200);
	assert.equal(ghState.body.configured, true);
	assert.equal(ghState.body.source, "gh");
	assert.equal(ghReads, 1);

	// Token is never persisted to .env, never in process.env or shellEnv, and is redacted from events.
	const envFile = path.join(h.home, ".env");
	assert.equal(fs.existsSync(envFile), false);
	assert.notEqual(process.env.GITHUB_TOKEN, GH_TOKEN);
	assert.ok(h.pine.cfg.secrets.includes(GH_TOKEN));
	const agent = h.pine.cfg.agents.main;
	const roots = rootsFor(h.pine.cfg, agent);
	for (const env of [shellEnv(agent, roots, {}, false), shellEnv(agent, roots, {}, true)]) {
		assert.equal(env.GITHUB_TOKEN, undefined);
		assert.ok(!Object.values(env).some((v) => v?.includes(GH_TOKEN)));
	}

	const remoteEvents: Array<{ slug?: string }> = [];
	h.pine.bus.subscribe("pine/git-remote", (ev) => {
		remoteEvents.push(ev.payload as { slug?: string });
	});

	// GET /git/status triggers background PR polling using the gh token and attaches the merged PR.
	const first = await api("/git/status?fresh=1");
	assert.equal(first.status, 200);
	assert.deepEqual(first.body.remote, { configured: true });
	await until(() => remoteEvents.some((e) => e.slug === "pmndre/pine"), 5000, "pine/git-remote event via gh fallback");
	assert.equal(graphqlCalls, 1);
	assert.equal(lastAuth, `Bearer ${GH_TOKEN}`);
	assert.equal(ghReads, 1, "gh auth token should be cached in memory");

	const second = await api("/git/status");
	assert.deepEqual(second.body.worktrees["main:wt1"].pr, {
		number: 208,
		state: "merged",
		url: "https://github.com/pmndre/pine/pull/208",
		title: "Merged via gh fallback",
		base: "main",
		ci: "pass",
	});

	// Explicit .env token takes precedence over gh fallback and triggers a fresh poll with GOOD_TOKEN.
	const signedIn = await api("/git/github/key", { key: GOOD_TOKEN });
	assert.equal(signedIn.status, 200);
	assert.equal(signedIn.body.configured, true);
	assert.equal(signedIn.body.source, "env");
	assert.deepEqual(await resolveGitHubToken(h.pine.cfg), { token: GOOD_TOKEN, source: "env" });
	await until(() => graphqlCalls >= 2 && (h.pine.agents as any).prPending.size === 0, 5000, "env token refresh");
	assert.equal(lastAuth, `Bearer ${GOOD_TOKEN}`);

	// Removing .env token falls back to gh again; 401 from GitHub clears gh cache and backs off.
	const callsBefore401 = graphqlCalls;
	await api("/git/github/key/remove", {});
	rejectGhToken = true;
	await api("/git/status?fresh=1");
	await until(() => graphqlCalls > callsBefore401 && (h.pine.agents as any).prPending.size === 0, 5000, "401 backoff to settle");
	const callsAfter401 = graphqlCalls;
	await api("/git/status?fresh=1");
	assert.equal(graphqlCalls, callsAfter401, "must back off after 401 on gh fallback token");
});

test("folder checkouts ignore historical merged PRs and integration branches stay stack roots", boxed, async (t) => {
	const { dir, git } = makeRepo(t, "git@github.com:pmndre/pine.git");
	git("checkout", "-q", "-b", "next");

	const seenBranches: string[][] = [];
	const server = await mockGitHub((req, body, res) => {
		if (req.url === "/graphql") {
			seenBranches.push(Object.entries<string>(body.variables).filter(([k]) => k.startsWith("b")).map(([, v]) => v));
			res.writeHead(200, { "content-type": "application/json" });
			res.end(
				JSON.stringify({
					data: {
						repository: {
							open: {
								nodes: [
									// Even an open release PR next -> main must not turn next into a stacked child of main.
									{
										number: 99,
										title: "Release next to main",
										url: "https://github.com/pmndre/pine/pull/99",
										state: "OPEN",
										isDraft: false,
										headRefName: "next",
										baseRefName: "main",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
									},
								],
							},
							b0: {
								nodes: [
									{
										number: 208,
										title: "Feature on next",
										url: "https://github.com/pmndre/pine/pull/208",
										state: "MERGED",
										isDraft: false,
										headRefName: "pine/wt1",
										baseRefName: "next",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
									},
								],
							},
						},
					},
				}),
			);
			return;
		}
		res.writeHead(404);
		res.end();
	});
	t.after(() => server.close());
	const was = { ...GITHUB };
	GITHUB.url = server.url;
	GITHUB.readGhToken = async () => GOOD_TOKEN;
	clearGhTokenCache();
	t.after(() => {
		Object.assign(GITHUB, was);
		clearGhTokenCache();
	});

	const h = await harness({ pine: { main: "main", http: { port: 0 } }, agents: { main: {} } });
	t.after(() => h.close());
	const api = async (url: string) => {
		const res = await fetch(`http://127.0.0.1:${h.pine.http!.port}${url}`, {
			headers: { authorization: `Bearer ${h.pine.token}` },
		});
		return { status: res.status, body: (await res.json()) as any };
	};

	await h.pine.agents.setFolder("main", "wt1", dir);
	await h.pine.agents.makeWorktree("main", "wt1");
	await h.pine.agents.setFolder("main", "wt2", dir);
	await h.pine.agents.makeWorktree("main", "wt2");

	const remoteEvents: string[] = [];
	h.pine.bus.subscribe("pine/git-remote", (ev) => {
		remoteEvents.push(String((ev.payload as any)?.slug ?? ""));
	});

	await api("/git/status?fresh=1");
	await until(() => remoteEvents.includes("pmndre/pine"), 5000, "remote event");
	// Folder branch `next` is not queried as a historical alias (only worktree branches are).
	assert.equal(seenBranches[0]?.includes("next"), false);

	const res = await api("/git/status");
	// Integration branch `next` stays a stack root so worktrees branched from `next` never get bogus 2/2 stacks.
	assert.equal(res.body.folders[dir]?.stack, undefined);
	assert.equal(res.body.worktrees["main:wt1"]?.pr?.number, 208);
	assert.equal(res.body.worktrees["main:wt1"]?.stack, undefined);
	assert.equal(res.body.worktrees["main:wt2"]?.stack, undefined);
});

test("a worktree whose pull request is merged reads as merged, even with the base never fetched", boxed, async (t) => {
	const { dir } = makeRepo(t, "git@github.com:pmndre/pine.git");
	const server = await mockGitHub((req, _body, res) => {
		if (req.url === "/graphql") {
			res.writeHead(200, { "content-type": "application/json" });
			res.end(
				JSON.stringify({
					data: {
						repository: {
							open: { nodes: [] },
							// GitHub squashed it into main over there; nothing of it is in this checkout.
							b0: {
								nodes: [
									{
										number: 255,
										title: "Landed on GitHub",
										url: "https://github.com/pmndre/pine/pull/255",
										state: "MERGED",
										isDraft: false,
										headRefName: "pine/landed",
										baseRefName: "main",
										commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
									},
								],
							},
						},
					},
				}),
			);
			return;
		}
		res.writeHead(404);
		res.end();
	});
	t.after(() => server.close());
	const was = { ...GITHUB };
	GITHUB.url = server.url;
	GITHUB.readGhToken = async () => GOOD_TOKEN;
	clearGhTokenCache();
	t.after(() => {
		Object.assign(GITHUB, was);
		clearGhTokenCache();
	});

	const h = await harness({ pine: { main: "main", http: { port: 0 } }, agents: { main: {} } });
	t.after(() => h.close());
	const api = async (url: string) => {
		const res = await fetch(`http://127.0.0.1:${h.pine.http!.port}${url}`, { headers: { authorization: `Bearer ${h.pine.token}` } });
		assert.equal(res.status, 200);
		return (await res.json()) as any;
	};

	await h.pine.agents.setFolder("main", "landed", dir);
	const wt = await h.pine.agents.makeWorktree("main", "landed");
	fs.writeFileSync(path.join(wt.path, "shipped.txt"), "one\ntwo\nthree\n");
	execFileSync("git", ["-C", wt.path, "add", "shipped.txt"], { stdio: "pipe" });
	execFileSync("git", ["-C", wt.path, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-qam", "shipped"], { stdio: "pipe" });

	// Before GitHub is asked, the branch is one commit ahead with its lines counted.
	const before = (await api("/git/status?fresh=1")).worktrees["main:landed"];
	assert.equal(before.ahead, 1);
	assert.equal(before.added, 3);
	assert.equal(before.merged, undefined);

	await until(async () => Boolean((await api("/git/status")).worktrees["main:landed"]?.pr), 5000, "the merged pull request");
	const after = (await api("/git/status")).worktrees["main:landed"];
	assert.equal(after.pr.state, "merged");
	assert.equal(after.merged, true, "a merged pull request says the work landed");
	assert.equal(after.ahead, 0);
	assert.equal(after.added, undefined, "and its landed lines are no longer counted as changes");
	assert.equal(after.removed, undefined);
	assert.equal(after.stack, undefined, "a landed branch is no part of a stack");
});
