// A pine whose agents have no model that answers, without a window: the store opens the main
// agent's conversation `setup` first, follows a model that comes or goes, and the page's sign-in
// (src/sign-in.ts) leads to one (test/support/page.ts). The steps drawn in that conversation
// (src/setup/*.tsx: which card comes next, what typed text names) are components and not in reach
// here: these tests hold what they stand on, the store and what the daemon tells the page.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { openPage, type Page } from "../support/page.ts";

/** A pine as `pine init` leaves it: no model server, no default model, nobody signed in anywhere. */
const NO_MODEL = { agents: { main: {} }, pine: { defaults: { model: undefined } }, files: { "models.json": JSON.stringify({ providers: {} }) } };

/** A variable the test's daemon reads (it runs in this process), for one test. */
function env(t: TestContext, name: string, value: string): void {
	const was = process.env[name];
	process.env[name] = value;
	t.after(() => {
		if (was === undefined) delete process.env[name];
		else process.env[name] = was;
	});
}

let loads = 0;
/**
 * The page's sign-in (src/sign-in.ts) for the page that is open: a copy of the module of its own, which
 * finds that page's bridge as the page's own modules do.
 */
async function signIn(provider: string, type: "api_key" | "oauth") {
	const { SignInRun } = (await import(`../../src/sign-in.ts?page=${1_000_000 + ++loads}`)) as typeof import("../../src/sign-in.ts");
	return new SignInRun(provider, type);
}

const main = (p: Page) => p.store.agents.find((a) => a.main)!;
const setupTab = (p: Page) => p.store.tabs.find((t) => p.store.isSetup(t));
/** The setup conversation is in front (it comes there a moment after the page knows that no model answers). */
const inSetup = (p: Page) => p.until(() => p.store.active && p.store.isSetup(p.store.active), "the setup conversation to be in front");
/** The daemon has the setup conversation among the tabs it keeps for the next page. */
const tabKept = (p: Page) => p.until(async () => (await p.api.tabs()).tabs.some((x) => x.agent === "main" && x.session === "setup"), "the daemon to keep the setup conversation's tab");
const opened = (p: Page) => p.outside.flatMap((o) => (o.what === "open" ? [String(o.args[0])] : []));
/** The tasks of the setup conversation: what was said in it. */
const saidInSetup = (p: Page): Promise<any[]> => p.call("GET", "/tasks?agent=main&session=setup&limit=40");
const defaultModel = (p: Page) => JSON.parse(fs.readFileSync(path.join(p.h.home, "pine.json"), "utf8")).defaults?.model;
/** The conversations the daemon keeps pinned. */
function pinned(p: Page): string[] {
	const db = new DatabaseSync(path.join(p.h.home, "data", "pine.db"));
	try {
		db.exec("PRAGMA busy_timeout = 5000");
		const row = db.prepare("SELECT value FROM kv WHERE key = ?").get("conversations:pinned") as { value: string } | undefined;
		return row ? (JSON.parse(row.value) as string[]) : [];
	} finally {
		db.close();
	}
}
/** Every file under a folder of the test's home whose bytes hold the text. */
function holding(p: Page, dir: string, text: string): string[] {
	const root = path.join(p.h.home, dir);
	if (!fs.existsSync(root)) return [];
	return fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).filter((f) => fs.readFileSync(f).includes(text));
}
/** The scripted model server as a model server of the owner's own, with a few models: written into pine's home, and pine told. */
async function addModels(p: Page, ids: string[]): Promise<void> {
	const model = (id: string) => ({ id, name: id, contextWindow: 128000, maxTokens: 4096, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
	fs.writeFileSync(path.join(p.h.home, "models.json"), JSON.stringify({ providers: { mock: { name: "Mock", baseUrl: p.h.mock.baseUrl, api: "openai-completions", apiKey: "sk-mock", models: ids.map(model) } } }));
	await p.call("POST", "/models/refresh", {});
}

test("a pine whose main agent has no model opens the setup conversation in front, pinned, with nothing said in it", async (t) => {
	const p = await openPage(NO_MODEL);
	t.after(() => p.close());
	assert.equal(p.store.hasModel, false);
	assert.ok(main(p).modelProblem, "the daemon says why the main agent cannot answer");
	await inSetup(p);
	const tab = p.tab();
	assert.deepEqual([tab.agent, tab.session], ["main", "setup"]);
	assert.ok(p.store.isSetup(tab));
	// pine's own step stands above its composer.
	assert.equal(p.store.cardAbove(tab), "setup");
	// Pinned: on its line in the side bar, and the daemon keeps the pin.
	await p.until(() => p.store.pins.has("main:setup"), "the pin");
	await p.until(() => pinned(p).includes("main:setup"), "the daemon to keep the pin");
	assert.deepEqual(await saidInSetup(p), []);
});

test("a pine whose agents have a model opens no setup conversation", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	assert.equal(p.store.hasModel, true);
	assert.equal(setupTab(p), undefined);
	assert.deepEqual([p.tab().agent, p.tab().session], ["main", "main"]);
	assert.equal(p.store.cardAbove(p.tab()), undefined);
});

test("a subscription's sign-in opens its page once and shows its code; let go, it is cancelled and there is still no model", async (t) => {
	const file = path.join(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "pine-page-signin-")), "browser-signed-in");
	t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
	env(t, "PINE_LOGIN_STAND_IN", file);
	const p = await openPage(NO_MODEL);
	t.after(() => p.close());
	await inSetup(p);
	const run = await signIn("anthropic", "oauth");
	await p.until(() => run.state?.code && run.state.url, "the sign-in's page and code");
	const url = run.state!.url!;
	await p.until(() => opened(p).length > 0, "the sign-in page to be opened");
	assert.deepEqual(opened(p), [url], "opened by itself");
	run.openPage();
	assert.deepEqual(opened(p), [url, url], "and again when asked for");
	assert.equal(run.done, false);
	// Cancel: the daemon's sign-in ends without one.
	run.end();
	await p.until(async () => (await p.api.loginState(run.id!)).done, "the sign-in to end on the daemon");
	assert.ok((await p.api.loginState(run.id!)).error, "it ended as cancelled, not as signed in");
	await p.store.refreshAgents();
	assert.equal(p.store.hasModel, false);
	assert.ok(!(await p.api.providers()).find((x) => x.id === "anthropic")!.signedIn);
	assert.deepEqual(opened(p), [url, url], "the page is not opened again by itself");
});

test("a subscription signed in to brings a model: the agents run on one of the provider's, with nothing said in the setup conversation", async (t) => {
	const file = path.join(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "pine-page-signin-")), "browser-signed-in");
	t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
	env(t, "PINE_LOGIN_STAND_IN", file);
	let p = await openPage(NO_MODEL);
	t.after(() => p.close());
	await inSetup(p);
	const token = "sk-ant-not-a-real-key-0123456789";
	const run = await signIn("anthropic", "oauth");
	await p.until(() => run.state?.code, "the sign-in's code");
	// The owner signs in in the browser.
	fs.writeFileSync(file, token);
	await p.until(() => run.done, "the sign-in to be done");
	assert.equal(run.state!.error, undefined);
	// pine chose a model of that provider, since none answered before, and the page is told which.
	const chosen = run.state!.chosen;
	assert.ok(chosen?.startsWith("anthropic/"), String(chosen));
	await p.store.refreshAgents();
	assert.equal(p.store.hasModel, true);
	assert.equal(main(p).model, chosen);
	assert.equal(main(p).modelProblem, undefined);
	assert.ok((await p.api.models()).includes(chosen!), "it is among the models the agents can use now");
	const provider = (await p.api.providers()).find((x) => x.id === "anthropic")!;
	assert.deepEqual([provider.signedIn, provider.via], [true, "oauth"]);
	// The setup conversation stays in front for what comes next, and nothing of the sign-in is in its history.
	assert.ok(p.store.isSetup(p.tab()));
	assert.deepEqual(await saidInSetup(p), []);
	assert.ok(!JSON.stringify(run.state).includes(token), "what the sign-in says does not repeat the token");
	// A page loaded anew has it all from the daemon: the model, and the setup conversation still open.
	await tabKept(p);
	p = await p.reload();
	assert.equal(p.store.hasModel, true);
	assert.equal(main(p).model, chosen);
	assert.ok(setupTab(p), "the setup conversation is open again");
	assert.deepEqual(await saidInSetup(p), []);
});

test("an API key typed for a provider brings a model, and the key is in pine's key store and nowhere else", async (t) => {
	const p = await openPage(NO_MODEL);
	t.after(() => p.close());
	await inSetup(p);
	const KEY = "sk-ant-api03-SETUP-KEY-not-real-0123456789abcdef";
	const run = await signIn("anthropic", "api_key");
	// The flow asks for the key, as a secret.
	await p.until(() => run.state?.question, "the sign-in to ask for the key");
	assert.equal(run.state!.question!.secret, true);
	await run.answer(KEY);
	await p.until(() => run.done, "the sign-in to be done");
	assert.equal(run.state!.error, undefined);
	assert.equal(run.error, undefined);
	await p.store.refreshAgents();
	assert.equal(p.store.hasModel, true);
	assert.ok(main(p).model.startsWith("anthropic/"), main(p).model);
	assert.equal(main(p).modelProblem, undefined);
	// Signed in with a key, which the page tells from a subscription of the same provider.
	assert.equal((await p.api.providers()).find((x) => x.id === "anthropic")!.via, "api_key");
	// The key is in nothing the page was told or said, and in nothing of the conversation's history.
	assert.ok(!JSON.stringify(run.state).includes("SETUP-KEY"), "what the sign-in says does not repeat the key");
	assert.ok(!JSON.stringify([p.toasts, p.outside, p.store.tabs.map((x) => x.items)]).includes("SETUP-KEY"));
	assert.deepEqual(await saidInSetup(p), []);
	assert.deepEqual(holding(p, "agents", KEY), []);
	assert.deepEqual(holding(p, "data", KEY), []);
	// Where it went: pi's credentials in pine's home.
	assert.ok(fs.readFileSync(path.join(p.h.home, "auth.json"), "utf8").includes(KEY), "the key is stored in auth.json");
});

test("a model server added to pine's home brings a model by itself: pine chooses one of its models, and the page follows", async (t) => {
	const p = await openPage(NO_MODEL);
	t.after(() => p.close());
	await inSetup(p);
	await addModels(p, ["m", "m2", "m3"]);
	// Nobody tells the page but pine: the default model changed.
	await p.until(() => p.store.hasModel, "the page to hear of the model");
	const pines = main(p).model;
	assert.ok(["mock/m", "mock/m2", "mock/m3"].includes(pines), pines);
	assert.equal(defaultModel(p), pines);
	// What the card of the default model lists from: pine's choice is among the models that can be used now.
	assert.deepEqual([...(await p.api.models())].sort(), ["mock/m", "mock/m2", "mock/m3"]);
	assert.ok(p.store.isSetup(p.tab()), "the setup conversation stays in front");
	assert.deepEqual(await saidInSetup(p), []);
});

test("the search of every model: closed, nothing changes; a model picked there becomes the default", async (t) => {
	const p = await openPage(NO_MODEL);
	t.after(() => p.close());
	await inSetup(p);
	await addModels(p, ["m", "m2", "m3"]);
	await p.until(() => p.store.hasModel, "the page to hear of the model");
	const pines = main(p).model;
	// "Another…": the picker lists every model the agents can use, pine's choice marked as the one in force.
	const closed = p.store.chooseDefaultModel();
	await p.until(() => p.store.picker && !p.store.picker.loading, "the picker with its models");
	assert.deepEqual(p.store.picker!.items.map((i) => i.value).sort(), ["mock/m", "mock/m2", "mock/m3"]);
	assert.equal(p.store.picker!.current, pines);
	p.store.picker!.done(undefined);
	assert.equal(await closed, undefined);
	assert.equal(defaultModel(p), pines);
	assert.deepEqual(await saidInSetup(p), []);
	// Picked: the setting is pine's, and the agents run on it.
	const other = ["mock/m", "mock/m2", "mock/m3"].find((m) => m !== pines)!;
	const picking = p.store.chooseDefaultModel();
	await p.until(() => p.store.picker && !p.store.picker.loading, "the picker again");
	p.store.picker!.done(other);
	assert.equal(await picking, other);
	assert.equal(defaultModel(p), other);
	assert.equal(main(p).model, other);
	assert.ok(p.toasts.some((x) => x.type === "success" && String(x.description).includes(other)), "the page says which model the agents run on now");
});

test("another model of the list becomes the default; once a model answers, what is said in the setup conversation is answered there and stays", async (t) => {
	let p = await openPage(NO_MODEL);
	t.after(() => p.close());
	await inSetup(p);
	await addModels(p, ["m", "m2", "m3"]);
	await p.until(() => p.store.hasModel, "the page to hear of the model");
	const other = ["mock/m", "mock/m2", "mock/m3"].find((m) => m !== main(p).model)!;
	assert.equal(await p.store.setDefaultModel(other), true);
	assert.equal(defaultModel(p), other);
	assert.equal(main(p).model, other);
	// The owner's message that goes on from there is an ordinary one in `setup`, and the main agent answers it.
	const tab = p.tab();
	assert.ok(p.store.isSetup(tab));
	await p.store.submit(tab, "go-on-from-here");
	await p.until(() => p.answers().length === 1 && !tab.busy, "the main agent's answer in setup");
	const said = await saidInSetup(p);
	assert.deepEqual(said.map((x) => [x.status, x.meta.trust]), [["done", "owner"]]);
	assert.ok(p.store.isSetup(p.tab()), "the setup conversation is still in front");
	// Done for good: a page loaded anew has the conversation with what was said, still pinned.
	await tabKept(p);
	p = await p.reload();
	const again = setupTab(p)!;
	await p.until(() => again.loaded, "the setup conversation to be read again");
	assert.deepEqual(again.items.filter((i) => i.t === "user").map((i) => i.text), ["go-on-from-here"]);
	assert.equal(p.answers(again).length, 1);
	assert.ok((await p.api.sessions("main")).find((c) => c.session === "setup")?.pinned, "the daemon lists it as pinned");
});

test("a model that is gone opens the setup conversation again, and the notice that no model answers leads there", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const own = p.tab();
	assert.equal(setupTab(p), undefined);
	// The default model is unset (in another UI): pine says so, and the page asks which agents there are.
	await p.call("POST", "/settings", { key: "defaults.model", value: null });
	await inSetup(p);
	assert.equal(p.store.hasModel, false);
	await p.until(() => p.store.pins.has("main:setup"), "the pin");
	// Back in main's own conversation, its welcome card says so in a notice that stays, with the way to the setup.
	p.store.activate(own);
	p.store.noModelNotice({ title: "NO-MODEL-TITLE", description: "NO-MODEL-TEXT" });
	const notice = () => p.toasts.find((x) => x.title === "NO-MODEL-TITLE");
	assert.equal(notice()?.type, "warning");
	assert.equal(notice()?.timeout, 0, "it stays until it is closed");
	(notice()!.actionProps as { onClick: () => void }).onClick();
	await inSetup(p);
	// It points there, so it is not shown over it; on any other tab it is back.
	assert.equal(notice(), undefined);
	p.store.activate(own);
	assert.ok(notice());
	// A model answers again: the notice goes by itself.
	await p.call("POST", "/settings", { key: "defaults.model", value: "mock/m" });
	await p.until(() => p.store.hasModel, "the page to hear of the model");
	assert.equal(notice(), undefined);
});

test("model servers that answer on this computer are found by pine, one that wants a key is unlocked with it, and the page follows the model it brings", async (t) => {
	const KEY = "sk-studio-not-a-real-key-4471";
	const servers: http.Server[] = [];
	t.after(() => servers.forEach((s) => s.close()));
	const listen = async (handler: http.RequestListener) => {
		const server = http.createServer(handler);
		await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
		servers.push(server);
		return (server.address() as { port: number }).port;
	};
	const models = (id: string, key?: string): http.RequestListener => (req, res) => {
		if (key && req.headers.authorization !== `Bearer ${key}`) return void res.writeHead(401).end("{}");
		if (req.url === "/v1/models") return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id, context_length: 32000 }] }));
		res.writeHead(404).end("{}");
	};
	// The usual ports, moved to stand-ins: a llama.cpp server with Pinecone's MCP server beside it, and an LM Studio that wants a key.
	const llama = await listen(models("qwen3"));
	const mcp = await listen((req, res) => {
		if (req.method === "POST" && req.url === "/mcp") return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "pinecone" } } }));
		res.writeHead(404).end();
	});
	const studio = await listen(models("gemma", KEY));
	env(t, "PINE_LOCAL_PORTS", `8080=${llama},8090=${mcp},1234=${studio}`);
	const p = await openPage(NO_MODEL);
	t.after(() => p.close());
	await inSetup(p);
	// What answered, by pine's names for them, in the order they are offered.
	const { found } = await p.api.localServers();
	assert.deepEqual(found.map((s) => s.id), ["pinecone", "lmstudio"]);
	const locked = found.find((s) => s.id === "lmstudio")!;
	assert.deepEqual([locked.locked, locked.models], [true, []]);
	// A wrong key is refused as a locked server, which is what asks for the key again, and nothing is added.
	const refused = await p.api.addModelServer({ name: "lmstudio", url: locked.url, key: "sk-wrong" }).then(() => undefined, (e) => e);
	assert.equal(refused?.data?.locked, true, String(refused));
	assert.deepEqual(await p.api.modelServers(), []);
	assert.equal(p.store.hasModel, false);
	// The right key adds it, pine runs on its model, and the page hears of it by itself.
	const added = await p.api.addModelServer({ name: "lmstudio", url: locked.url, key: KEY });
	assert.deepEqual(added.models, ["lmstudio/gemma"]);
	await p.until(() => p.store.hasModel, "the page to hear of the model");
	assert.equal(main(p).model, "lmstudio/gemma");
	assert.ok(p.store.isSetup(p.tab()), "the setup conversation stays in front");
	assert.deepEqual(await saidInSetup(p), []);
	assert.ok(!JSON.stringify([await p.api.modelServers(), p.toasts, p.outside]).includes(KEY), "the key is in nothing the page is told");
});

test("when main has its own broken model override while defaults.model already works, choosing that default clears main's override and ends the notice", async (t) => {
	const p = await openPage({ agents: { main: {}, dev: {} } });
	t.after(() => p.close());
	await addModels(p, ["m", "m2"]);
	await p.store.refreshAgents();
	// Give main its own model from a provider, then sign out so main's own model breaks while dev keeps working on defaults.model.
	const run = await p.api.login("opencode", "api_key");
	let state = await p.api.loginState(run.id);
	await p.until(async () => Boolean((state = await p.api.loginState(run.id)).question || state.done), "opencode key prompt");
	await p.api.loginAnswer(run.id, { answer: "sk-opencode-test-broken-main" });
	await p.until(async () => (state = await p.api.loginState(run.id)).done, "opencode login done");
	const ownModel = state.models![0];
	await p.api.updateAgent("main", { model: ownModel });
	await p.api.logout("opencode");
	await p.store.refreshAgents();
	assert.equal(p.store.hasModel, false);
	assert.equal(main(p).model, ownModel);
	assert.equal(main(p).ownModel, true);
	assert.ok(main(p).modelProblem, "main's own override cannot answer");
	assert.equal(p.store.agent("dev")!.modelProblem, undefined, "dev still works on defaults.model");
	assert.equal(p.store.shouldAutoOpenSetup, false, "Onboarding does not hijack the window while other agents still work");
	assert.equal(setupTab(p), undefined, "Onboarding was not opened");

	// The no-model notice shows on dev's tab with a direct "Use default model" action instead of Onboarding.
	await p.store.openTab("dev", "main");
	p.store.noModelNotice({ title: "MAIN-BROKEN-NOTICE", description: "main cannot answer" });
	const notice = p.toasts.find((x) => x.title === "MAIN-BROKEN-NOTICE");
	assert.ok(notice);
	assert.equal((notice!.actionProps as { children: string }).children, "Use default model");

	// Choosing the model that is ALREADY defaults.model still clears main's broken override and dismisses the notice.
	const current = defaultModel(p);
	assert.equal(current, "mock/m");
	const picking = p.store.chooseDefaultModel(["mock/m", "mock/m2"]);
	await p.until(() => p.store.picker && !p.store.picker.loading, "the model picker");
	p.store.picker!.done("mock/m");
	assert.equal(await picking, "mock/m");
	assert.equal(p.store.hasModel, true);
	assert.equal(main(p).model, "mock/m");
	assert.equal(main(p).modelProblem, undefined);
	assert.equal(JSON.parse(fs.readFileSync(path.join(p.h.home, "agents", "main", "agent.json"), "utf8")).model, undefined);
	assert.ok(!p.toasts.some((x) => x.title === "MAIN-BROKEN-NOTICE"), "notice cleared once main can answer");

	// A working per-agent model on main is still preserved when defaults.model changes.
	await p.api.updateAgent("main", { model: "mock/m2" });
	await p.store.refreshAgents();
	assert.equal(main(p).model, "mock/m2");
	assert.equal(await p.store.setDefaultModel("mock/m"), true);
	assert.equal(main(p).model, "mock/m2");
});

test("once past onboarding, losing all models does not reopen Onboarding on refresh or reload, and the notice opens Model settings", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	// Answer one owner message so this pine has moved past onboarding.
	await p.store.submit(p.tab(), "hello");
	await p.until(() => p.answers(p.tab()).length === 1, "first answer");
	await p.store.refreshAgents();
	assert.equal(main(p).onboarded, true);

	// Lose the only model: Onboarding must NOT open automatically.
	await p.call("POST", "/settings", { key: "defaults.model", value: null });
	await p.until(() => !p.store.hasModel, "page hears that no model answers");
	assert.equal(p.store.shouldAutoOpenSetup, false);
	assert.equal(setupTab(p), undefined, "Onboarding did not auto-open on model loss");

	// Reloading the app also must NOT open Onboarding.
	p = await p.reload();
	assert.equal(p.store.hasModel, false);
	assert.equal(main(p).onboarded, true);
	assert.equal(p.store.shouldAutoOpenSetup, false);
	assert.equal(setupTab(p), undefined, "Onboarding did not auto-open on reload");

	// The no-model notice points to Model settings instead of Onboarding.
	p.store.noModelNotice({ title: "PAST-ONBOARDING-NOTICE", description: "no model answers" });
	const notice = p.toasts.find((x) => x.title === "PAST-ONBOARDING-NOTICE");
	assert.ok(notice);
	assert.equal((notice!.actionProps as { children: string }).children, "Model settings…");
	(notice!.actionProps as { onClick: () => void }).onClick();
	assert.equal(p.store.active?.kind, "settings");
	assert.equal(p.store.settingsSection, "models");
	assert.equal(setupTab(p), undefined, "clicking the notice did not open Onboarding");
});

test("settleModel clears main's broken per-agent override when settling defaults.model from a new model server", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	// Give main its own opencode model, clear defaults.model, and sign out of opencode so both are broken.
	const run = await p.api.login("opencode", "api_key");
	let state = await p.api.loginState(run.id);
	await p.until(async () => Boolean((state = await p.api.loginState(run.id)).question || state.done), "opencode key prompt");
	await p.api.loginAnswer(run.id, { answer: "sk-opencode-test-settle-main" });
	await p.until(async () => (state = await p.api.loginState(run.id)).done, "opencode login done");
	await p.api.updateAgent("main", { model: state.models![0] });
	await p.call("POST", "/settings", { key: "defaults.model", value: null });
	await p.api.logout("opencode");
	fs.writeFileSync(path.join(p.h.home, "models.json"), JSON.stringify({ providers: {} }));
	await p.call("POST", "/models/refresh", {});
	await p.store.refreshAgents();
	assert.equal(p.store.hasModel, false);
	assert.ok(main(p).modelProblem);

	// Adding a working model server settles defaults.model AND clears main's broken override.
	await addModels(p, ["m"]);
	await p.until(() => p.store.hasModel, "main to recover once settleModel runs");
	assert.equal(defaultModel(p), "mock/m");
	assert.equal(main(p).model, "mock/m");
	assert.equal(main(p).modelProblem, undefined);
	assert.equal(JSON.parse(fs.readFileSync(path.join(p.h.home, "agents", "main", "agent.json"), "utf8")).model, undefined);
});
