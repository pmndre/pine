// What a conversation left running, and the way from it into the conversation's browser, without a
// window: an agent that starts a small server and returns, the list the tab keeps of it, the stop,
// and where an address goes when it is opened from that list or from a link of an answer
// (test/support/page.ts). No browser is started: the conversation's browser is a stand-in for its
// door, and what would open in the owner's own is noted by the page's bridge.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type net from "node:net";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { sandboxAvailable } from "../../../src/security.ts";
import { mockMsg } from "../../../test/support/harness.ts";
import { localAddress } from "../../src/text.ts";
import { openPage, type Page } from "../support/page.ts";

/**
 * A stand-in for the door of a conversation's browser (mcp/browser.ts), noted where the daemon looks for
 * it: it says no page is open until an address was, and keeps what it was asked to open.
 */
async function door(t: TestContext, p: Page, agent: string, session: string) {
	const token = "ef".repeat(32);
	const asked: string[] = [];
	const where = { open: false, tabs: [] as Array<{ title: string; url: string }>, current: 0, window: false };
	const server = http.createServer(async (req, res) => {
		if (req.headers.authorization !== `Bearer ${token}`) return void res.writeHead(401).end();
		let text = "";
		for await (const chunk of req) text += chunk;
		if (req.url === "/open") {
			const url = String(JSON.parse(text || "{}").url);
			asked.push(url);
			Object.assign(where, { open: true, tabs: [{ title: "page-of-the-test", url }] });
		}
		res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(where));
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	t.after(() => void server.close());
	const file = path.join(p.h.pine.cfg.dataDir, "browser-view", `${encodeURIComponent(`${agent}:${session}`)}.json`);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify({ port: (server.address() as net.AddressInfo).port, token, pid: process.pid }));
	return asked;
}

/** What the page asked to have opened in the owner's own browser. */
const outside = (p: Page) => p.outside.flatMap((o) => (o.what === "open" ? [o.args[0]] : []));

// Without a sandbox an agent of the owner's works with the owner's account, as on Windows: its programs are found the same way.
const noPrograms = !sandboxAvailable() && process.platform !== "win32" && "no sandbox on this system";

test("a server the agent left running is listed for its conversation with the port it listens on, and is gone from the list once it is stopped", { skip: noPrograms }, async (t) => {
	// The agent as pine ships it, with the owner's account, so that a server of its own can listen. The server
	// says in a file when it listens, and ends by itself should the test not get to stop it.
	const serve = `import fs from "node:fs";\nimport http from "node:http";\nconst server = http.createServer((q, s) => s.end("ok")).listen(0, "127.0.0.1", () => fs.writeFileSync("listening.txt", String(server.address().port)));\nsetTimeout(() => process.exit(0), 120000);\n`;
	const p = await openPage({ pine: { defaults: { mode: undefined } }, agents: { main: { files: { "serve.mjs": serve } } } });
	const tab = p.tab();
	const programs = () => p.api.programs(tab.agent, tab.session);
	t.after(async () => {
		for (const program of await programs().catch(() => [])) await p.api.stopProgram(tab.agent, tab.session, program.id).catch(() => {});
		await p.close();
	});
	await p.until(() => tab.programsRead, "the tab to have asked what is running");
	assert.equal(tab.programs.length, 0);
	// The way an agent starts a development server and returns.
	const command = `nohup "${process.execPath.replace(/\\/g, "/")}" serve.mjs >/dev/null 2>&1 &`;
	await p.store.submit(tab, mockMsg([{ tools: [{ name: "bash", args: { command } }] }, { text: "The server runs." }], "Start the server. "));
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	const noted = path.join(p.h.workspace("main"), "listening.txt");
	await p.until(() => fs.existsSync(noted) && fs.readFileSync(noted, "utf8"), "the server to listen");
	const port = Number(fs.readFileSync(noted, "utf8"));
	// The tab asks again when it comes to the front, and now and then while it is there.
	p.store.activate(tab);
	await p.until(() => tab.programs.some((x) => x.ports.includes(port)), "the server among what the conversation left running");
	assert.equal(tab.programs.length, 1);
	const [server] = tab.programs;
	assert.ok(server.command.includes("serve.mjs"), `it is known by the command the agent ran: ${server.command}`);
	// Another conversation of the agent's has none of it.
	assert.deepEqual(await p.api.programs(tab.agent, "other"), []);

	// Stopped by the owner: gone for the daemon, and the tab's list has no line for it any more.
	assert.deepEqual(await p.store.attempt(() => p.api.stopProgram(tab.agent, tab.session, server.id)), { stopped: true });
	await p.until(() => fetch(`http://127.0.0.1:${port}`).then(() => false, () => true), "the server to answer no more");
	p.store.activate(tab);
	await p.until(() => tab.programs.length === 0, "the tab's list to be empty");
	assert.deepEqual(await programs(), []);
});

test("an address of something the conversation left running opens in the conversation's browser, which the side panel then shows", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	const asked = await door(t, p, tab.agent, tab.session);
	const address = "http://localhost:4173";
	assert.equal(p.store.isOpen("code"), false);
	const tick = tab.codeTick;
	await p.store.showInBrowser(tab, address);
	assert.deepEqual(asked, [address]);
	assert.deepEqual([p.store.isOpen("code"), p.store.codeView], [true, "browser"]);
	assert.ok(tab.codeTick > tick, "the panel is told to look at the browser again");
	// The page that is open there now is what the page's calls answer.
	const state = await p.api.browser(tab.agent, tab.session);
	assert.deepEqual([state.open, state.tabs.map((x) => x.url)], [true, [address]]);

	// From the panel's list of what is running, the browser takes that list's place.
	await p.store.command("code-running");
	assert.equal(p.store.codeView, "running");
	await p.store.showInBrowser(tab, address);
	assert.deepEqual(asked, [address, address]);
	assert.deepEqual([p.store.isOpen("code"), p.store.codeView], [true, "browser"]);
	assert.deepEqual(outside(p), [], "nothing went to the owner's own browser");
});

test("in a conversation that has no browser the address opens in the owner's own, and the side panel is as it was", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	// A conversation nothing was said in: no browser was ever started for it, and none is for an address.
	await p.store.openTab("main", "quiet");
	const tab = p.tab();
	const before = [p.store.isOpen("code"), p.store.codeView];
	const said = p.toasts.length;
	await p.store.showInBrowser(tab, "http://localhost:4173");
	assert.deepEqual(outside(p), ["http://localhost:4173"]);
	assert.deepEqual([p.store.isOpen("code"), p.store.codeView], before);
	assert.equal(p.toasts.length, said + 1, "the owner is told where it went");
	assert.notEqual(p.toasts.at(-1)?.type, "error");
});

test("a link of an answer opens in the conversation's browser, one on this computer in the owner's own, and each can be sent the other way on purpose", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	const asked = await door(t, p, tab.agent, tab.session);
	const web = "https://example.com/docs";
	const local = "http://localhost:4173/local";
	// What tells them apart: an address on this computer is named, with its port, and a page on the web is not one.
	assert.equal(localAddress(web), undefined);
	assert.ok(localAddress(local)?.includes("localhost:4173"));

	// A page on the web: in the conversation's browser, where the agent sees it too.
	p.store.openLink(tab.agent, tab.session, web);
	await p.until(() => asked.length === 1, "the web link to open in the conversation's browser");
	assert.deepEqual([asked, outside(p)], [[web], []]);
	await p.until(() => p.store.codeView === "browser" && p.store.isOpen("code"), "the side panel to show the browser");

	// An address on this computer: in the owner's own browser, since the conversation's would let the agent reach it.
	p.store.openLink(tab.agent, tab.session, local);
	assert.deepEqual(outside(p), [local]);
	// A web link sent to the owner's own browser on purpose (a key held, the link's menu).
	p.store.openLink(tab.agent, tab.session, web, "outside");
	assert.deepEqual(outside(p), [local, web]);
	// The link's menu opens the local address in the conversation's browser on purpose.
	p.store.openLink(tab.agent, tab.session, local, "inPine");
	await p.until(() => asked.length === 2, "the local address to open in the conversation's browser");
	assert.deepEqual([asked, outside(p)], [[web, local], [local, web]]);

	// A link of an answer whose conversation is in no tab has no browser beside it to open in.
	p.store.openLink(tab.agent, "elsewhere", web);
	assert.deepEqual([asked.length, outside(p)], [2, [local, web, web]]);
});
