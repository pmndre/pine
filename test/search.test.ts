import assert from "node:assert/strict";
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import readline from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SEARCH } from "../src/search.ts";
import { harness, mockMsg } from "./support/harness.ts";

const WEB = fileURLToPath(new URL("../mcp/web.ts", import.meta.url));
const GOOD = "brave-key-of-the-owner-5521";
const KEENABLE = "keenable-key-of-the-owner-8830";

/** A stand-in for the three engines: Brave's and Keenable's APIs and DuckDuckGo's page, as each answers. */
async function engines() {
	const seen: Array<{ engine: string; path: string; headers: http.IncomingHttpHeaders; body: any }> = [];
	let busy = false;
	const server = http.createServer(async (req, res) => {
		let raw = "";
		for await (const chunk of req) raw += chunk;
		const url = new URL(req.url!, "http://x");
		const engine = url.pathname.split("/")[1];
		seen.push({ engine, path: `${url.pathname}${url.search}`, headers: req.headers, body: raw ? JSON.parse(raw) : undefined });
		const send = (status: number, body: unknown, type = "application/json") => (res.writeHead(status, { "content-type": type }), res.end(typeof body === "string" ? body : JSON.stringify(body)));
		if (engine === "brave") {
			if (req.headers["x-subscription-token"] !== GOOD) return send(401, { error: "unauthorized" });
			if (busy) return send(429, { error: "rate limited" });
			return send(200, { web: { results: [{ title: "Brave <strong>result</strong>", url: "https://news.example/a", description: "What Brave says.", extra_snippets: ["More of the page."], age: "2 days ago" }] } });
		}
		if (engine === "keenable") {
			if (url.pathname.endsWith("/v1/search") && req.headers["x-api-key"] !== KEENABLE) return send(401, { error: "unauthorized" });
			return send(200, { results: [{ title: "Keenable result", url: "https://docs.example/b", snippet: "The passage that answers.", published_at: "2026-11-02T10:00:00Z" }] });
		}
		if (engine === "duckduckgo") {
			if (url.searchParams.get("q") === "robot") return send(202, "<html><body>Please try again</body></html>", "text/html");
			return send(200, '<html><body><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fplain.example%2Fc">Plain result</a><a class="result__snippet" href="x">A sentence.</a></body></html>', "text/html");
		}
		send(404, {});
	});
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	const url = `http://127.0.0.1:${(server.address() as any).port}`;
	return { url, seen, busy: (on: boolean) => (busy = on), close: () => new Promise<void>((r) => server.close(() => r())) };
}

/** The bundled web server, started as pine starts it, with these options; `call` is one tool call. */
function webServer(options: Record<string, unknown>, standIn: string) {
	const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [WEB], { env: { ...process.env, PINE_MCP_OPTIONS: JSON.stringify({ allowPrivate: true, ...options }), PINE_SEARCH_STAND_IN: standIn } });
	const lines = readline.createInterface({ input: child.stdout });
	const waiting = new Map<number, (msg: any) => void>();
	lines.on("line", (line) => {
		const msg = JSON.parse(line);
		waiting.get(msg.id)?.(msg);
	});
	let id = 0;
	const rpc = (method: string, params: unknown) =>
		new Promise<any>((resolve) => {
			waiting.set(++id, resolve);
			child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
		});
	return {
		tools: async () => (await rpc("tools/list", {})).result.tools,
		call: async (args: Record<string, unknown>) => {
			const r = (await rpc("tools/call", { name: "search", arguments: args })).result;
			return { text: r.content[0].text as string, error: Boolean(r.isError) };
		},
		close: () => child.kill(),
	};
}

test("web search: three engines in one tool, chosen per search, and the answer names the engine and the others", async (t) => {
	const e = await engines();
	t.after(() => e.close());

	// Without a key: DuckDuckGo when none is named, Keenable's public tier when named, Brave not there.
	const plain = webServer({}, e.url);
	t.after(() => plain.close());
	const schema = (await plain.tools()).find((x: any) => x.name === "search").inputSchema.properties;
	assert.deepEqual(schema.engine.enum, ["brave", "keenable", "duckduckgo"]);
	assert.deepEqual(schema.freshness.enum, ["day", "week", "month", "year"]);
	let r = await plain.call({ query: "pine", freshness: "week" });
	assert.match(r.text, /^Searched with DuckDuckGo\b.*\bkeenable\b/);
	assert.match(r.text, /Plain result\n {3}https:\/\/plain\.example\/c/);
	assert.match(e.seen.at(-1)!.path, /^\/duckduckgo\/html\/\?q=pine&df=w$/);
	r = await plain.call({ query: "how does pine search", engine: "keenable", freshness: "day" });
	assert.match(r.text, /^Searched with Keenable/);
	assert.match(r.text, /Keenable result \(2026-11-02\)/);
	assert.equal(e.seen.at(-1)!.path, "/keenable/v1/search/public", "no key: the public tier");
	assert.equal(e.seen.at(-1)!.body.published_after, "1d");
	assert.equal(e.seen.at(-1)!.headers["x-api-key"], undefined);
	r = await plain.call({ query: "pine", engine: "brave" });
	assert.ok(r.error);
	assert.match(r.text, /Brave.*not set up/);
	assert.match((await plain.call({ query: "pine", engine: "bing" })).text, /there is no engine "bing"/);
	// DuckDuckGo turning a robot away is said so, with what to try instead.
	r = await plain.call({ query: "robot" });
	assert.ok(r.error);
	assert.match(r.text, /DuckDuckGo.*keenable/);

	// With the owner's keys: Brave when none is named, each key in its own API's header and nowhere else.
	const keyed = webServer({ braveApiKey: GOOD, keenableApiKey: KEENABLE }, e.url);
	t.after(() => keyed.close());
	const before = e.seen.length;
	r = await keyed.call({ query: "what happened today", freshness: "day" });
	assert.match(r.text, /^Searched with Brave\b.*keenable, duckduckgo/);
	assert.match(r.text, /2 days ago[\s\S]*More of the page/);
	const brave = e.seen.at(-1)!;
	assert.match(brave.path, /^\/brave\/res\/v1\/web\/search\?q=what\+happened\+today&count=8&extra_snippets=true&freshness=pd$/);
	assert.equal(brave.headers["x-subscription-token"], GOOD);
	await keyed.call({ query: "pine", engine: "keenable" });
	assert.equal(e.seen.at(-1)!.path, "/keenable/v1/search", "with a key: the keyed endpoint");
	assert.equal(e.seen.at(-1)!.headers["x-api-key"], KEENABLE);
	await keyed.call({ query: "pine", engine: "duckduckgo" });
	assert.ok(e.seen.slice(before).every((s) => (s.engine === "brave" ? true : s.headers["x-subscription-token"] === undefined) && (s.engine === "keenable" ? true : s.headers["x-api-key"] === undefined)), "a key goes to its own engine alone");
	// An engine that refuses says why and names the others.
	e.busy(true);
	r = await keyed.call({ query: "pine" });
	assert.ok(r.error);
	assert.match(r.text, /Brave.*keenable or duckduckgo/);
	e.busy(false);

	// The owner's choice of engine comes first; a choice that has no key falls back.
	const chosen = webServer({ braveApiKey: GOOD, engine: "keenable" }, e.url);
	t.after(() => chosen.close());
	assert.match((await chosen.call({ query: "pine" })).text, /^Searched with Keenable\b/);
	const missing = webServer({ engine: "brave" }, e.url);
	t.after(() => missing.close());
	assert.match((await missing.call({ query: "pine" })).text, /^Searched with DuckDuckGo/);
});

test("here is my Brave key: the main agent takes it with pine's dialog, every agent's web search uses it, no file is edited, and the key reaches no model", async (t) => {
	const e = await engines();
	t.after(() => e.close());
	const was = { ...SEARCH.brave };
	SEARCH.brave.url = `${e.url}/brave`;
	t.after(() => Object.assign(SEARCH.brave, was));
	const web = { pine: "web", description: "Search the web and read pages", options: { braveApiKey: "${BRAVE_API_KEY:-}", allowPrivate: true }, env: { PINE_SEARCH_STAND_IN: e.url } };
	const h = await harness({ pine: { http: { port: 0 }, mcp: { web } }, agents: { main: {}, gonzo: {} } });
	t.after(() => h.close());
	const pineJson = fs.readFileSync(path.join(h.home, "pine.json"), "utf8");
	const env = () => (fs.existsSync(path.join(h.home, ".env")) ? fs.readFileSync(path.join(h.home, ".env"), "utf8") : "");
	const asked: any[] = [];
	let answer: (req: any) => { allow: boolean; values?: Record<string, string> } = () => ({ allow: false });
	h.pine.bus.subscribe("approval/requested", (ev) => {
		asked.push(ev.payload);
		const a = answer(ev.payload);
		h.pine.approvals.decide((ev.payload as any).id, a.allow, "test", false, a.values);
	});
	const owner = { trust: "owner" as const };
	const call = (name: string, args: Record<string, unknown>) => mockMsg([{ tools: [{ name, args }] }]);
	const search = (agent: string) => h.pine.agents.run({ agent, prompt: call("mcp__web__search", { query: "pine news" }), ...owner });

	// Before: plain search, and the agent's list of servers says what a key would add and how it comes in.
	await search("gonzo");
	assert.match(h.toolResults().at(-1)!, /^Searched with DuckDuckGo/);
	await h.pine.agents.run({ agent: "main", prompt: call("mcp_servers", {}), ...owner });
	assert.match(h.toolResults().at(-1)!, /DuckDuckGo[\s\S]*Brave[\s\S]*sign_in/);

	// What the main agent's model is told: a key for search goes in with sign_in, never as a second server.
	const told = JSON.stringify(h.mock.state.requests.at(-1).body.tools);
	assert.match(told, /Not for web search with a key \(Brave, Keenable\): that is sign_in/);
	assert.match(told, /give web search a Brave or Keenable key \(brave, keenable\)/);

	// A wrong key: tried, refused, and nothing kept.
	answer = (req) => ({ allow: true, values: req.inputs ? { key: "not-the-key-9999" } : undefined });
	await h.pine.agents.run({ agent: "main", prompt: call("sign_in", { provider: "brave" }), ...owner });
	assert.match(h.toolResults().at(-1)!, /Brave did not accept that key\. Nothing was kept/);
	assert.ok(!env().includes("BRAVE_API_KEY"));

	// The owner's key, typed into a hidden field of pine's dialog.
	answer = (req) => ({ allow: true, values: req.inputs ? { key: GOOD } : undefined });
	await h.pine.agents.run({ agent: "main", prompt: call("sign_in", { provider: "brave" }), ...owner });
	assert.match(h.toolResults().at(-1)!, /^Brave is set up for web search, for all agents\./);
	assert.match(asked.at(-1).summary, /Brave key/);
	assert.deepEqual([asked.at(-1).inputs?.[0]?.name, asked.at(-1).inputs?.[0]?.secret], ["key", true]);
	assert.match(env(), new RegExp(`^BRAVE_API_KEY=${GOOD}$`, "m"));
	assert.equal(fs.readFileSync(path.join(h.home, "pine.json"), "utf8"), pineJson, "no file of the configuration is edited");
	assert.equal(Object.keys(h.pine.cfg.mcp).join(","), "web", "and no second server is added");

	// Every agent's next search goes to Brave, with the key in Brave's header.
	await search("gonzo");
	assert.match(h.toolResults().at(-1)!, /^Searched with Brave\b/);
	assert.equal(e.seen.at(-1)!.headers["x-subscription-token"], GOOD);
	assert.ok(!JSON.stringify(h.mock.state.requests).includes(GOOD), "the key is in no request to a model");
	assert.ok(!h.logs.join("\n").includes(GOOD), "and in no log line");
	assert.ok(!asked.some((r) => JSON.stringify(r).includes(GOOD)), "and in no question");

	// The owner's choice of engine is a setting; a search still names another when it has a reason.
	answer = () => ({ allow: true });
	await h.pine.agents.run({ agent: "main", prompt: call("set_setting", { key: "defaults.search", value: "keenable" }), ...owner });
	assert.match(h.toolResults().at(-1)!, /defaults\.search is now keenable/);
	await search("gonzo");
	assert.match(h.toolResults().at(-1)!, /^Searched with Keenable\b/);
	await h.pine.agents.run({ agent: "main", prompt: call("set_setting", { key: "defaults.search", value: "default" }), ...owner });

	// Taken away again: out of .env, and search goes on without Brave, without a restart.
	await h.pine.agents.run({ agent: "main", prompt: call("sign_out", { provider: "brave" }), ...owner });
	assert.match(h.toolResults().at(-1)!, /^pine's Brave key is gone/);
	assert.ok(!env().includes("BRAVE_API_KEY"));
	await search("gonzo");
	assert.match(h.toolResults().at(-1)!, /^Searched with DuckDuckGo/);

	// The owner's own hand, through the control API: the same check, the same .env entry.
	const api = async (url: string, body?: unknown) => {
		const res = await fetch(`http://127.0.0.1:${h.pine.http!.port}${url}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${h.pine.token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
		return { status: res.status, body: (await res.json()) as any };
	};
	assert.equal((await api("/search/key", { engine: "brave", key: "wrong-again-1234" })).status, 409);
	const set = await api("/search/key", { engine: "brave", key: GOOD });
	assert.deepEqual([set.status, set.body.engine, set.body.keys.brave.set, set.body.keys.keenable.set], [200, "brave", true, false]);
	assert.equal((await api("/search/key", { engine: "google", key: GOOD })).status, 400);
	assert.deepEqual((await api("/search/key/remove", { engine: "brave" })).body.keys.brave.set, false);
	assert.equal((await api("/search")).body.engine, "duckduckgo");
});
