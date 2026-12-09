// The app's page in an ordinary browser (`npm run dev:preview`): the preview's server on a
// throwaway pine and on a home of one's choice (`--home`), talked to over HTTP as a browser
// would. No window.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, test } from "node:test";

const root = path.resolve(import.meta.dirname, "..");

/** A preview that runs: its process, where the page is served and its origin, the daemon behind it and the home it runs on. */
interface Preview {
	child: ChildProcess;
	page: string;
	origin: string;
	daemon: string;
	home: string;
}

const previews: Preview[] = [];

/** `npm run dev:preview` with these arguments, on a port the system picks, once it has said where it answers. */
function startPreview(args: string[] = []): Promise<Preview> {
	const child = spawn(process.execPath, [path.join(root, "scripts", "preview.ts"), ...args], { cwd: root, env: { ...process.env, PORT: "0", PINE_PREVIEW_BARE: "1" }, stdio: ["ignore", "pipe", "pipe"] });
	let said = "";
	child.stderr!.on("data", (d: Buffer) => (said += d.toString("utf8")));
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`the preview did not come up. It said:\n${said}`)), 60_000);
		child.stdout!.on("data", (d: Buffer) => {
			said += d.toString("utf8");
			const p = /preview\s+(http:\/\/\S+)/.exec(said)?.[1];
			const pine = /pine\s+(http:\/\/\S+) on (?:a throwaway home in )?(\S+)/.exec(said);
			if (p && pine) {
				clearTimeout(timer);
				const preview = { child, page: p, origin: new URL(p).origin, daemon: pine[1], home: pine[2] };
				previews.push(preview);
				resolve(preview);
			}
		});
		child.on("close", (code) => (clearTimeout(timer), reject(new Error(`the preview ended (exit ${code}). It said:\n${said}`))));
	});
}

/** The preview on a throwaway pine that most tests here talk to. */
let child: ChildProcess;
let page: string;
let origin: string;
let daemon: string;
let home: string;

before(async () => {
	({ child, page, origin, daemon, home } = await startPreview());
});

after(() => {
	for (const p of previews) if (p.child.exitCode === null) p.child.kill("SIGKILL");
});

const call = (body: unknown, headers: Record<string, string> = { origin, "content-type": "application/json" }) => fetch(new URL("/__pine/call", page), { method: "POST", headers, body: JSON.stringify(body) });

test("a call from the page's own origin, as JSON, reaches the daemon and comes back with its answer", async () => {
	const res = await call({ method: "GET", url: "/agents" });
	assert.equal(res.status, 200);
	const answer = await res.json();
	assert.equal(answer.ok, true);
	assert.deepEqual(answer.data.map((a: { id: string }) => a.id).sort(), ["main", "scout"]);
});

test("a call from another origin, or that is not JSON, is refused and not forwarded", async () => {
	assert.equal((await call({ method: "GET", url: "/agents" }, { origin: "http://evil.example", "content-type": "application/json" })).status, 403);
	assert.equal((await call({ method: "GET", url: "/agents" }, { origin, "content-type": "text/plain" })).status, 403);
	assert.equal((await call({ method: "GET", url: "/agents" }, { "content-type": "application/json" })).status, 403);
	assert.equal((await fetch(new URL("/__pine/call", page), { headers: { origin } })).status, 403);
});

test("the event stream and media are refused to another origin", async () => {
	assert.equal((await fetch(new URL("/__pine/events", page), { headers: { origin: "http://evil.example" } })).status, 403);
	assert.equal((await fetch(new URL("/__pine/media/media/tool/x", page), { headers: { origin: "http://evil.example" } })).status, 403);
	const stream = await fetch(new URL("/__pine/events", page), { headers: { origin } });
	assert.equal(stream.status, 200);
	assert.match(stream.headers.get("content-type") ?? "", /^text\/event-stream/);
	await stream.body?.cancel();
});

/** A request under a name of the requester's choice: fetch cannot set `Host`, a rebound name can. */
function asHost(route: string, host: string, options: { method: string; body?: string }): Promise<number> {
	const { hostname, port } = new URL(page);
	const headers: Record<string, string> = { host, origin: `http://${host}` };
	if (options.body !== undefined) headers["content-type"] = "application/json";
	return new Promise((resolve, reject) => {
		const req = http.request({ hostname, port, path: route, method: options.method, headers }, (res) => {
			res.resume();
			resolve(res.statusCode ?? 0);
		});
		req.on("error", reject);
		req.end(options.body);
	});
}

test("a name that is not the loopback (a rebound one) is refused, even with an origin to match", async () => {
	const host = `evil.example:${new URL(page).port}`;
	assert.equal(await asHost("/__pine/call", host, { method: "POST", body: JSON.stringify({ method: "GET", url: "/agents" }) }), 403);
	assert.equal(await asHost("/__pine/events", host, { method: "GET" }), 403);
});

test("a call whose body is not an object is refused, and the preview goes on", async () => {
	for (const body of [null, 1, "x", []]) assert.equal((await call(body)).status, 400);
	assert.equal((await call({ method: "GET", url: "/agents" })).status, 200);
});

test("the page is served with the app's content security policy", async () => {
	const res = await fetch(page);
	assert.equal(res.status, 200);
	const csp = res.headers.get("content-security-policy") ?? "";
	assert.match(csp, /default-src 'none'/);
	assert.match(csp, /img-src 'self' data: blob:;/);
	assert.doesNotMatch(csp, /pine-media:/);
	assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
	await res.body?.cancel();
});

test("a media path the app does not serve is refused", async () => {
	const res = await fetch(new URL("/__pine/media/agents", page));
	assert.equal(res.status, 404);
	await res.body?.cancel();
});

test("stopping the preview removes the throwaway home and ends the daemon", { skip: process.platform === "win32" && "Windows ends a process without telling it, so a preview that is killed there cleans nothing up; it is stopped with Ctrl+C in its terminal" }, async () => {
	assert.ok(fs.existsSync(path.join(home, "pine.json")));
	const ended = new Promise((r) => child.once("close", r));
	child.kill("SIGTERM");
	await ended;
	assert.equal(fs.existsSync(home), false);
	await assert.rejects(fetch(`${daemon}/health`, { signal: AbortSignal.timeout(2000) }));
});
