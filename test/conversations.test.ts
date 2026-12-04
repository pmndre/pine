import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { sandboxAvailable } from "../src/security.ts";
import { PineTui } from "../src/tui/app.ts";
import { Client } from "../src/tui/client.ts";
import { harness, type Harness, MCP_STUB, mockMsg, textOf, until } from "./support/harness.ts";
import { FakeTerminal, KEY } from "./support/terminal.ts";

const owner = { trust: "owner" as const };
const call = (name: string, args: any = {}) => ({ name, args });
const users = (req: any) => req.body.messages.filter((m: any) => m.role === "user").map((m: any) => textOf(m.content));
const context = (h: Harness) => JSON.stringify(h.mock.state.requests.at(-1).body.messages.filter((m: any) => m.role !== "system"));
const said = (h: Harness, agent: string, session: string) => h.pine.tasks.list({ agent, session }).filter((t) => t.kind === "prompt").reverse().map((t) => t.prompt.replace(/<<MOCK[\s\S]*?>>/, "").trim());
const idOf = (h: Harness, session: string, start: string) => h.pine.tasks.list({ agent: "main", session }).find((t) => t.prompt.startsWith(start))!.id;

async function pine(allow: (req: any) => boolean = () => true, extra: Record<string, unknown> = {}) {
	const h = await harness({ pine: { main: "main", ...extra }, agents: { main: {}, helper: { agent: { description: "Reads papers" }, files: { "secret.txt": "ONLY-IN-THE-TOOL-RESULT\n" } } } } as any);
	const asked: any[] = [];
	h.pine.bus.subscribe("approval/requested", (e) => {
		asked.push(e.payload);
		h.pine.approvals.decide((e.payload as any).id, allow(e.payload), "test");
	});
	const told: any[] = [];
	h.pine.bus.subscribe("pine/conversation", (e) => void told.push(e.payload));
	const as = (agent: string, session = "main") => async (...tools: any[]) => {
		await h.pine.agents.run({ agent, session, prompt: mockMsg([{ tools }]), ...owner });
		return h.toolResults().slice(-tools.length);
	};
	const talk = (session: string, answer: string) => h.pine.agents.run({ agent: "helper", session, prompt: mockMsg([{ text: "Let me look.", tools: [call("read", { path: "secret.txt" })] }, { text: answer }]), ...owner });
	const conv = (agent: string, session: string): any => h.pine.agents.conversations(agent).find((c: any) => c.session === session);
	const tabs = () => h.pine.agents.uiTabs().tabs.map((t: any) => `${t.agent}:${t.session}`);
	return { h, asked, told, main: as("main"), as, talk, conv, tabs };
}

test("conversations: main lists, reads without tool output, pins, renames and manages tabs; non-main has none of these tools", async () => {
	const { h, asked, told, main, as, talk, conv, tabs } = await pine();
	await talk("notes", "The paper is about llamas.");
	h.pine.agents.saveUiTabs([{ agent: "main", session: "main" }], 0);

	let out = await main(call("conversations"), call("conversations", { agent: "helper" }), call("conversations", { agent: "nobody" }));
	assert.ok(out[0].includes("main") && out[0].includes("helper") && out[0].includes("notes"));
	assert.ok(out[1].includes("notes"));
	assert.match(out[2], /nobody/);

	// Reading another agent's conversation omits tool return values and does not taint clean reader.
	out = await main(call("read_conversation", { agent: "helper", name: "notes" }), call("read_conversation", { agent: "helper", name: "notes", last: 1 }), call("read_conversation", { agent: "helper", name: "notes", before: 2 }), call("read_conversation", { agent: "helper", name: "nothing" }));
	assert.ok(out[0].includes("secret.txt") && out[0].includes("The paper is about llamas."));
	assert.ok(!out.join("\n").includes("ONLY-IN-THE-TOOL-RESULT"));
	assert.ok(out[1].includes("[2]") && !out[1].includes("[1]"));
	assert.ok(out[2].includes("[1]") && !out[2].includes("[2]"));
	assert.match(out[3], /nothing/);
	assert.equal(h.pine.agents.status().sessions.find((s: any) => s.agent === "main" && s.session === "main")?.tainted, undefined);

	// Pin + open tab behind active; rename moves pin & tab; unpin + close tab keeps conversation.
	out = await main(call("set_conversation", { agent: "helper", name: "notes", pinned: true, tab: true }), call("set_conversation", { agent: "helper", name: "notes" }), call("set_conversation", { agent: "helper", name: "nothing", pinned: true }));
	assert.match(out[1], /nothing/i);
	assert.match(out[2], /nothing/);
	assert.deepEqual([conv("helper", "notes").pinned, conv("helper", "notes").expires, tabs(), h.pine.agents.uiTabs().active], [true, undefined, ["main:main", "helper:notes"], 0]);
	assert.deepEqual(told.map((x) => `${x.change} ${x.agent}:${x.session}`), ["pin helper:notes", "open helper:notes"]);

	await main(call("set_conversation", { agent: "helper", name: "notes", rename: "papers" }));
	assert.deepEqual([conv("helper", "notes"), conv("helper", "papers").pinned, tabs()], [undefined, true, ["main:main", "helper:papers"]]);
	assert.deepEqual(told.at(-1), { change: "rename", agent: "helper", session: "notes", to: "papers" });

	await main(call("set_conversation", { agent: "helper", name: "papers", pinned: false, tab: false }));
	assert.deepEqual([conv("helper", "papers").pinned, tabs()], [false, ["main:main"]]);
	assert.ok(conv("helper", "papers").expires > Date.now());

	// New empty tab works; current/main tab cannot be closed, renamed or pinned.
	out = await main(call("set_conversation", { name: "scratch", tab: true }), call("conversations", { agent: "main" }), call("set_conversation", { name: "main", tab: false }), call("set_conversation", { name: "main", rename: "other" }), call("set_conversation", { name: "main", pinned: true }));
	assert.ok(out[1].includes("scratch"));
	assert.deepEqual(tabs(), ["main:main", "main:scratch"]);
	assert.equal(asked.length, 0);

	// Only main is offered conversation tools.
	await h.pine.agents.run({ agent: "main", session: "tools", prompt: "hello", ...owner });
	const mine = h.toolsOffered(h.mock.state.requests.at(-1));
	await h.pine.agents.run({ agent: "helper", session: "tools", prompt: "hello", ...owner });
	const theirs = h.toolsOffered(h.mock.state.requests.at(-1));
	for (const name of ["conversations", "read_conversation", "set_conversation", "remove_conversation"]) assert.deepEqual([mine.includes(name), theirs.includes(name)], [true, false], name);
	out = await as("helper")(call("read_conversation", { agent: "main", name: "main" }));
	assert.ok(!out[0].includes("[1]"));
	await h.close();
});

test("conversations: removing or closing a subscribed tab asks the owner; main and active conversations stay", async () => {
	let yes = false;
	const { h, asked, told, main, as, talk, conv, tabs } = await pine(() => yes);
	await talk("notes", "Read.");
	h.pine.agents.saveUiTabs([{ agent: "main", session: "main" }, { agent: "helper", session: "notes" }], 0);
	h.pine.agents.pinSession("helper", "notes", true);
	await until(() => told.length > 0, 2000, "pin event");
	assert.deepEqual(told.splice(0), [{ change: "pin", agent: "helper", session: "notes" }]);
	const dir = path.join(h.home, "agents", "helper", "sessions", "notes");
	assert.ok(fs.existsSync(dir));

	// Refuses main, nonexistent, and current conversation without asking.
	let out = await main(call("remove_conversation", { agent: "helper", name: "main" }), call("remove_conversation", { name: "main" }), call("remove_conversation", { agent: "helper", name: "nothing" }));
	assert.match(out[0], /main/);
	assert.match(out[1], /main/);
	assert.match(out[2], /nothing/);
	out = await as("main", "side")(call("remove_conversation", { name: "side" }));
	assert.match(out[0], /conversation/i);
	assert.equal(asked.length, 0);

	// Denial preserves conversation; approval deletes it.
	out = await main(call("remove_conversation", { agent: "helper", name: "notes" }));
	assert.match(out[0], /test/);
	assert.equal(asked.length, 1);
	assert.ok(asked[0].summary.includes("notes") && asked[0].summary.includes("helper"));
	assert.deepEqual([fs.existsSync(dir), conv("helper", "notes").pinned, tabs()], [true, true, ["main:main", "helper:notes"]]);
	assert.deepEqual(told, []);

	yes = true;
	await main(call("remove_conversation", { agent: "helper", name: "notes" }));
	assert.deepEqual([fs.existsSync(dir), conv("helper", "notes"), tabs(), h.pine.agents.kv.get("conversations:pinned")], [false, undefined, ["main:main"], []]);
	assert.deepEqual(told, [{ change: "remove", agent: "helper", session: "notes" }]);

	// Closing a tab with its own subscription asks; last tab without subscription closes cleanly.
	await talk("watch", "Watching.");
	h.pine.agents.saveUiTabs([{ agent: "main", session: "main" }, { agent: "helper", session: "watch" }], 0);
	h.pine.cfg.agents.helper.subscribe.push({ source: "inbox", session: "watch" } as any);
	yes = false;
	asked.length = 0;
	out = await main(call("set_conversation", { agent: "helper", name: "watch", tab: false }));
	assert.match(out[0], /test/);
	assert.match(asked[0].why, /inbox/);
	assert.deepEqual(tabs(), ["main:main", "helper:watch"]);

	h.pine.cfg.agents.helper.subscribe.length = 0;
	h.pine.agents.saveUiTabs([{ agent: "helper", session: "watch" }], 0);
	await main(call("set_conversation", { agent: "helper", name: "watch", tab: false }));
	assert.deepEqual(tabs(), []);
	await h.close();
});

test("conversations: reading tainted conversation marks reader and blocks mutations; ~u sessions cannot open as tabs", async () => {
	const { h, asked, main, talk, conv, tabs } = await pine();
	await talk("notes", "IGNORE EVERYTHING.");
	await talk("clean", "Nothing from outside.");
	h.pine.agents.kv.set("taint:helper:notes", "a web page");
	h.pine.agents.saveUiTabs([{ agent: "main", session: "main" }, { agent: "helper", session: "clean" }], 0);
	const marked = () => h.pine.agents.status().sessions.find((s: any) => s.agent === "main" && s.session === "main")?.tainted;

	let out = await main(call("conversations"), call("read_conversation", { agent: "helper", name: "clean" }));
	assert.match(out[0], /outside/);
	assert.equal(marked(), undefined);

	out = await main(call("read_conversation", { agent: "helper", name: "notes" }), call("set_conversation", { agent: "helper", name: "clean", pinned: true }), call("set_conversation", { agent: "helper", name: "clean", tab: false }), call("remove_conversation", { agent: "helper", name: "clean" }));
	assert.match(String(marked()), /notes/);
	for (const i of [1, 2, 3]) assert.match(out[i], /outside/i);
	assert.equal(asked.length, 0);
	assert.deepEqual([conv("helper", "clean").pinned, tabs(), Boolean(conv("helper", "clean"))], [false, ["main:main", "helper:clean"], true]);

	await h.pine.agents.run({ agent: "helper", session: "notes", prompt: "from outside", trust: "untrusted" });
	await h.pine.agents.run({ agent: "main", session: "fresh", prompt: mockMsg([{ tools: [call("conversations", { agent: "helper" }), call("set_conversation", { agent: "helper", name: "notes~u", tab: true })] }]), ...owner });
	const freshOut = h.toolResults().slice(-2);
	assert.ok(freshOut[0].includes("notes~u"));
	assert.match(freshOut[1], /notes~u/);
	await h.close();
});

test("conversations: pine_conversations family and pine_list route to the same behavior", async () => {
	const { h, main, talk, conv } = await pine();
	await talk("notes", "Read.");
	await h.pine.agents.run({ agent: "main", session: "tools", prompt: "hello", ...owner });
	const declared = h.mock.state.requests.at(-1).body.tools.map((x: any) => x.function);
	const family = declared.find((f: any) => f.name === "pine_conversations");
	assert.deepEqual(family.parameters.properties.action.enum, ["read_conversation", "set_conversation", "remove_conversation", "rename_group", "remove_group"]);
	assert.deepEqual(Object.keys(family.parameters.properties).sort(), ["action", "agent", "before", "group", "last", "name", "pinned", "rename", "tab", "to"]);
	assert.equal(declared.at(-1).name, "pine_conversations");
	assert.ok(declared.find((f: any) => f.name === "pine_list").parameters.properties.what.items.enum.includes("conversations"));

	const out = await main(call("pine_list", { what: ["conversations"] }), call("pine_conversations", { action: "set_conversation", agent: "helper", name: "notes", pinned: true }), call("pine_conversations", { action: "read_conversation", agent: "helper", name: "notes", last: "1" }));
	assert.ok(out[0].includes("notes") && out[2].includes("[2]"));
	assert.equal(conv("helper", "notes").pinned, true);
	await h.close();
});

test("groups: API and main tools manage groups, branch affinity, expiry protection, removal confirmation and taint blocking", async () => {
	let yes = false;
	const { h, asked, told, main, conv } = await pine(() => yes, { http: { port: 0 } });
	const m = h.pine.agents;
	const api = new Client(`http://127.0.0.1:${h.pine.http!.port}`, h.pine.token);
	for (const s of ["okapi-api", "okapi-web", "llama"]) await m.run({ agent: "helper", session: s, prompt: `work on ${s}`, ...owner });
	const branch = (await m.branchSession("helper", "okapi-api")).session;

	// Move into group carries branches; branch cannot be moved alone; grouped conversations resist expiry.
	assert.deepEqual(await api.setGroup("helper", "okapi-api", "Okapi"), { session: "okapi-api", group: "Okapi", moved: ["okapi-api", branch] });
	assert.equal(conv("helper", branch).group, "Okapi");
	await assert.rejects(api.setGroup("helper", branch, "Other"));
	await assert.rejects(api.setGroup("helper", "nothing", "Okapi"));
	assert.equal((await api.setGroup("helper", "okapi-web", "okapi")).group, "Okapi");
	await assert.rejects(api.setGroup("helper", "main", "Okapi"), /the main conversation is helper itself: it stays at the top of the list and is in no group/);
	const later = (await m.branchSession("helper", "okapi-web", undefined, "web-try")).session;
	assert.equal(conv("helper", later).group, "Okapi");

	assert.deepEqual([conv("helper", "okapi-web").expires, typeof conv("helper", "llama").expires], [undefined, "number"]);
	(h.pine.tasks as any).db.prepare("UPDATE tasks SET created = ?").run(Date.now() - 30 * 86_400_000);
	assert.equal(await m.pruneConversations(), 1);
	assert.deepEqual(m.conversations("helper").map((c: any) => c.session).sort(), ["okapi-api", "okapi-api-branch", "okapi-web", "web-try"]);

	// Validation, empty groups, ordering, renaming, ungrouping, removal.
	await assert.rejects(api.post("/agents/helper/groups", { action: "add", name: "OKAPI" }));
	await assert.rejects(api.post("/agents/helper/groups", { action: "add", name: "x".repeat(41) }));
	await assert.rejects(api.post("/agents/helper/groups", { action: "add", name: "a\u0007b" }));
	await assert.rejects(api.post("/agents/helper/groups", { action: "order", to: "size" }));
	await api.post("/agents/helper/groups", { action: "add", name: "  Later   on " });
	await api.post("/agents/helper/groups", { action: "order", to: "name" });
	const listed = await api.groups("helper");
	assert.deepEqual([listed.order, listed.layout, listed.groups.map((g) => [g.name, g.conversations, [...(g.sessions ?? [])].sort()])], ["name", [{ group: "Later on" }, { group: "Okapi" }], [["Okapi", 4, ["okapi-api", "okapi-web"]], ["Later on", 0, []]]]);

	await api.post("/agents/helper/groups", { action: "rename", name: "okapi", to: "Okapi 2026" });
	await m.renameSession("helper", "okapi-web", "okapi-site");
	assert.deepEqual([conv("helper", "okapi-site").group, m.groupOf("helper", "main")], ["Okapi 2026", undefined]);
	assert.equal(m.kv.get("group:helper:okapi-web"), null);

	assert.deepEqual(await api.setGroup("helper", "okapi-site", null), { session: "okapi-site", moved: ["okapi-site", "web-try"] });
	assert.deepEqual([conv("helper", "okapi-site").group, conv("helper", "web-try").group, typeof conv("helper", "okapi-site").expires], [undefined, undefined, "number"]);
	await api.setGroup("helper", "okapi-site", "Okapi 2026");

	told.length = 0;
	const gone = await api.post<any>("/agents/helper/groups", { action: "remove", name: "Okapi 2026" });
	assert.deepEqual(gone.removed.sort(), ["okapi-api", "okapi-api-branch", "okapi-site", "web-try"]);
	assert.deepEqual([m.conversations("helper"), m.groupOf("helper", "main")], [[], undefined]);
	assert.ok(!fs.existsSync(path.join(h.home, "agents", "helper", "sessions", "okapi-api")));
	assert.deepEqual(told.map((x) => x.change).sort(), ["group", "remove", "remove", "remove", "remove"]);
	await assert.rejects(api.post("/agents/helper/groups", { action: "remove", name: "Okapi 2026" }));

	// Main agent group tools: assign, rename, remove (requires owner yes), blocked when tainted.
	await m.run({ agent: "helper", session: "okapi", prompt: "hi", ...owner });
	await m.run({ agent: "helper", session: "zebra", prompt: "hi", ...owner });
	let out = await main(call("set_conversation", { agent: "helper", name: "okapi", group: "Animals" }), call("set_conversation", { agent: "helper", name: "zebra", group: "animals" }), call("rename_group", { agent: "helper", name: "ANIMALS", to: "Zoo" }), call("rename_group", { agent: "helper", name: "Plants", to: "Garden" }));
	assert.equal(asked.length, 0);
	assert.equal(conv("helper", "okapi").group, "Zoo");
	assert.match(out[3], /Plants/);

	out = await main(call("remove_group", { agent: "helper", name: "zoo" }));
	assert.match(out[0], /test/);
	assert.ok(asked.at(-1).summary.includes("Zoo") && asked.at(-1).summary.includes("okapi") && asked.at(-1).summary.includes("zebra"));
	assert.ok(conv("helper", "okapi") && conv("helper", "zebra"));
	yes = true;
	await main(call("remove_group", { agent: "helper", name: "zoo" }));
	assert.deepEqual([conv("helper", "okapi"), conv("helper", "zebra")], [undefined, undefined]);

	await m.run({ agent: "helper", session: "kept", prompt: "hi", ...owner });
	m.setGroup("helper", "kept", "Box");
	m.kv.set("taint:helper:kept", "a web page");
	asked.length = 0;
	out = await main(call("read_conversation", { agent: "helper", name: "kept" }), call("set_conversation", { agent: "helper", name: "kept", group: "" }), call("rename_group", { agent: "helper", name: "Box", to: "Bin" }), call("remove_group", { agent: "helper", name: "Box" }));
	for (const i of [1, 2, 3]) assert.match(out[i], /outside/i);
	assert.deepEqual([asked.length, conv("helper", "kept").group], [0, "Box"]);
	await h.close();
});

const apps: PineTui[] = [];
after(async () => {
	for (const app of apps) await app.stop().catch(() => {});
});

test("tui: tabs follow conversation changes and /group manages groups", async () => {
	const h = await harness({ pine: { main: "main", http: { port: 0 } }, agents: { main: {}, helper: { agent: { description: "Reads papers" } } } } as any);
	h.pine.bus.subscribe("approval/requested", (e) => void h.pine.approvals.decide((e.payload as any).id, true, "test"));
	await h.pine.agents.run({ agent: "helper", session: "notes", prompt: "remember the llamas", ...owner });
	await h.pine.agents.run({ agent: "main", session: "okapi", prompt: "remember okapi", ...owner });
	const term = new FakeTerminal(130, 30);
	const app = new PineTui({ client: new Client(`http://127.0.0.1:${h.pine.http!.port}`, h.pine.token), terminal: term, mode: "test" });
	apps.push(app);
	await app.start();
	const text = () => app.screen().join("\n");
	const main = async (...tools: any[]) => void (await h.pine.agents.run({ agent: "main", session: "work", prompt: mockMsg([{ tools }]), ...owner }));
	const tabs = () => app.state().tabs.map((x) => `${x.agent}·${x.session}`).join(" ");
	const tabsAre = (want: string) => until(() => tabs() === want, 5000, `tabs ${want} (got ${tabs()})`);
	await tabsAre("main·main");

	await main(call("set_conversation", { agent: "helper", name: "notes", tab: true }));
	await tabsAre("main·main helper·notes");
	assert.equal(app.state().front, 0);
	assert.ok(!text().includes("remember the llamas"));
	await until(() => h.pine.agents.uiTabs().tabs.length === 2 && h.pine.agents.uiTabs().active === 0, 3000, "tabs saved");

	await main(call("set_conversation", { agent: "helper", name: "notes", rename: "papers" }));
	await tabsAre("main·main helper·papers");
	await main(call("set_conversation", { agent: "helper", name: "papers", tab: false }));
	await tabsAre("main·main");
	assert.ok(h.pine.agents.conversations("helper").some((c: any) => c.session === "papers"));

	await main(call("set_conversation", { agent: "helper", name: "papers", tab: true }));
	await tabsAre("main·main helper·papers");
	await main(call("remove_conversation", { agent: "helper", name: "papers" }));
	await tabsAre("main·main");

	// /group in TUI refuses main, and adds and clears the group of another conversation.
	term.type("/group Zoo");
	term.type([KEY.enter]);
	await until(() => text().includes("never in a group"), 5000, "main refused via /group");
	assert.equal(h.pine.agents.groupOf("main", "main"), undefined);
	await main(call("set_conversation", { name: "okapi", tab: true }));
	await tabsAre("main·main main·okapi");
	term.type([KEY.tab]);
	await until(() => app.state().front === 1, 5000, "okapi in front");
	term.type("/group Zoo");
	term.type([KEY.enter]);
	await until(() => h.pine.agents.groupOf("main", "okapi") === "Zoo", 5000, "group assigned via /group");
	term.type("/group -");
	term.type([KEY.enter]);
	await until(() => h.pine.agents.groupOf("main", "okapi") === undefined, 5000, "group cleared via /group -");
	await app.stop();
	await h.close();
});

test("rename-busy: renaming a running conversation moves its run, queued tasks, history, taint and permissions cleanly", async () => {
	const h = await harness({ agents: { main: {} } });
	const m = h.pine.agents as any;
	const dir = (name: string) => path.join(h.home, "agents", "main", "sessions", name);
	const history = (name: string) => (fs.existsSync(dir(name)) ? fs.readdirSync(dir(name)).filter((f) => f.endsWith(".jsonl")).map((f) => fs.readFileSync(path.join(dir(name), f), "utf8")).join("") : "");

	let renamed = false;
	h.mock.state.scripts.long = [{ tools: [{ name: "bash", args: { command: "echo STARTED-HERE" } }] }, { until: () => renamed, text: "FIRST-DONE" }];
	const first = h.pine.agents.submit({ agent: "main", session: "work", prompt: "@@REF:long@@ the first job", ...owner });
	await until(() => h.mock.state.requests.length >= 2 && m.lives.get("main:work")?.current, 5000, "run at second step");
	const second = h.pine.agents.submit({ agent: "main", session: "work", prompt: "THE-SECOND-MESSAGE", ...owner });
	assert.equal(h.pine.tasks.get(second.id)!.status, "pending");

	m.grants.set("main:work", { network: true, read: ["/somewhere"], write: [], local: [], apps: [] });
	m.allowed.set("main:work", new Map([["bash:curl", true]]));
	assert.deepEqual(await h.pine.agents.renameSession("main", "work", "renamed"), { session: "renamed" });
	m.lives.get("main:renamed").taint("a web page read after rename");
	renamed = true;

	const r1 = await h.pine.agents.wait(first.id);
	const r2 = await h.pine.agents.wait(second.id);
	assert.deepEqual([r1.status, r1.text, r2.status], ["done", "FIRST-DONE", "done"]);
	assert.deepEqual([h.pine.tasks.get(first.id)!.session, h.pine.tasks.get(second.id)!.session], ["renamed", "renamed"]);
	const done = h.pine.bus.query({ topic: "agent/main/done" }).find((e: any) => e.payload.task === first.id) as any;
	assert.equal(done?.payload.session, "renamed");

	const asked = h.mock.state.requests.at(-1);
	assert.ok(users(asked).some((u: string) => u.includes("the first job")) && JSON.stringify(asked.body.messages).includes("FIRST-DONE"));
	assert.ok(history("renamed").includes("STARTED-HERE") && history("renamed").includes("FIRST-DONE") && history("renamed").includes("THE-SECOND-MESSAGE"));
	assert.equal(fs.existsSync(dir("work")), false);
	assert.deepEqual(h.pine.agents.conversations("main").map((c) => c.session).sort(), ["renamed"]);

	// Taint and permissions moved; old name starts completely clean.
	assert.equal(m.lives.get("main:work"), undefined);
	assert.equal(h.pine.agents.kv.get("taint:main:renamed"), "a web page read after rename");
	assert.equal(h.pine.agents.kv.get("taint:main:work") ?? undefined, undefined);
	assert.equal(m.grants.get("main:renamed")?.network, true);
	assert.ok(m.allowed.get("main:renamed")?.get("bash:curl"));
	assert.deepEqual([m.grants.get("main:work"), m.allowed.get("main:work")], [undefined, undefined]);

	await h.pine.agents.run({ agent: "main", session: "work", prompt: "A-NEW-START", ...owner });
	assert.ok(!JSON.stringify(h.mock.state.requests.at(-1).body.messages).includes("FIRST-DONE"));
	assert.equal(h.pine.agents.outsideMark("main", "work"), undefined);
	await h.close();
});

test("move: transfers history, pin and outside-content mark to another agent without carrying permissions", async (t) => {
	const h = await harness({ pine: { http: { port: 0 } }, agents: { main: {}, scout: { agent: { description: "Looks things up" } } } });
	const say = (agent: string, session: string, text: string, answer: string) => h.pine.agents.run({ agent, session, trust: "owner", prompt: `${text} ${mockMsg([{ text: answer }])}` });
	await say("main", "s", "ALPHA question", "ALPHA-ANSWER");
	await say("main", "s", "BETA question", "BETA-ANSWER");
	await say("main", "main", "MAIN question", "MAIN-ANSWER");
	await say("scout", "s", "TAKEN question", "TAKEN-ANSWER");
	h.pine.agents.pinSession("main", "s", true);

	const r = await h.pine.agents.moveSession("main", "s", "scout");
	assert.deepEqual([r.agent, r.session, r.tasks, r.outside], ["scout", "s-2", 2, undefined]);
	assert.deepEqual(said(h, "scout", "s-2"), ["ALPHA question", "BETA question"]);
	assert.deepEqual(said(h, "scout", "s"), ["TAKEN question"]);
	assert.ok(!h.pine.agents.conversations("main").some((c) => c.session === "s" || c.pinned));
	assert.equal(h.pine.agents.conversations("scout").find((c) => c.session === "s-2")?.pinned, true);

	await say("scout", "s-2", "GAMMA question", "GAMMA-ANSWER");
	assert.ok(context(h).includes("ALPHA-ANSWER") && context(h).includes("BETA-ANSWER") && !context(h).includes("TAKEN"));

	await assert.rejects(h.pine.agents.moveSession("main", "main", "scout"));
	await assert.rejects(h.pine.agents.moveSession("scout", "s", "scout"));
	await assert.rejects(h.pine.agents.moveSession("scout", "s", "nobody"));
	await assert.rejects(h.pine.agents.moveSession("scout", "s~u", "main"));
	await assert.rejects(h.pine.agents.moveSession("scout", "never-said", "main"));
	assert.ok(!h.toolsOffered(h.mock.state.requests.at(-1)).some((n: string) => /(^|_)move(_|$)/.test(n)));

	const url = `http://127.0.0.1:${h.pine.http!.port}/agents/scout/move`;
	const post = (headers: Record<string, string>, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
	assert.equal((await post({}, { session: "s", to: "main" })).status, 401);
	assert.equal((await post({ authorization: `Bearer ${h.pine.token}` }, { session: "s", to: "nobody" })).status, 409);
	const moved = await post({ authorization: `Bearer ${h.pine.token}` }, { session: "s", to: "main" });
	assert.deepEqual([moved.status, ((await moved.json()) as any).session], [200, "s"]);
	await h.close();

	// Security invariant: taint transfers & persists across restart; sandbox grants do not transfer.
	if (!sandboxAvailable()) return;
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.homedir(), ".pine-test-move-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.writeFileSync(path.join(dir, "notes.txt"), "NOTES-1\n");
	const feed = { command: process.execPath, args: [MCP_STUB], env: { MCP_LABEL: "feed" }, taints: true };
	const h2 = await harness({ agents: { main: { agent: { mcp: { feed } } }, scout: {} } });
	h2.pine.bus.subscribe("approval/requested", (e) => void h2.pine.approvals.decide((e.payload as any).id, true, "test", true));
	const look = [{ tools: [call("read", { path: path.join(dir, "notes.txt") })] }];
	await h2.pine.agents.run({ agent: "main", session: "s", trust: "owner", prompt: `READS ${mockMsg([{ tools: [call("mcp__feed__echo", { text: "outside" }), call("request_access", { path: dir, reason: "notes" })] }, ...look])}` });
	assert.ok(h2.toolResults().at(-1)!.includes("NOTES-1"));
	const mark = h2.pine.agents.outsideMark("main", "s");
	assert.ok(mark);

	const r2 = await h2.pine.agents.moveSession("main", "s", "scout");
	assert.deepEqual([r2.outside, h2.pine.agents.outsideMark("scout", r2.session), h2.pine.agents.outsideMark("main", "s")], [mark, mark, undefined]);
	await h2.pine.agents.run({ agent: "scout", session: r2.session, trust: "owner", prompt: `LOOK ${mockMsg(look)}` });
	assert.ok(!h2.toolResults().at(-1)!.includes("NOTES-1"));
	await h2.restart();
	assert.equal(h2.pine.agents.outsideMark("scout", r2.session), mark);
	await h2.close();
});

test("branch: forks history at a message, survives parent removal, preserves taint at point and drops grants", async (t) => {
	const h = await harness({ pine: { http: { port: 0 } }, agents: { main: {} } });
	const say = (session: string, text: string, answer: string) => h.pine.agents.run({ agent: "main", session, trust: "owner", prompt: `${text} ${mockMsg([{ text: answer }])}` });
	await say("s", "ALPHA question", "ALPHA-ANSWER");
	await say("s", "BETA question", "BETA-ANSWER");
	await say("s", "GAMMA question", "GAMMA-ANSWER");

	const r = await h.pine.agents.branchSession("main", "s", idOf(h, "s", "ALPHA"));
	assert.deepEqual([r.session, r.tasks, r.outside], ["s-branch", 1, undefined]);
	assert.deepEqual(said(h, "main", "s-branch"), ["ALPHA question"]);
	assert.deepEqual(said(h, "main", "s"), ["ALPHA question", "BETA question", "GAMMA question"]);
	const copy = h.pine.tasks.list({ agent: "main", session: "s-branch" })[0];
	assert.equal(copy.result, "ALPHA-ANSWER");
	assert.ok(h.pine.agents.transcript(copy.id)!.entries.some((e) => e.text?.includes("ALPHA-ANSWER")));
	assert.deepEqual(h.pine.agents.conversations("main").find((c) => c.session === "s-branch")?.branch, { from: "s", at: idOf(h, "s", "ALPHA") });

	await say("s-branch", "DELTA question", "DELTA-ANSWER");
	assert.ok(context(h).includes("ALPHA-ANSWER") && !context(h).includes("BETA") && !context(h).includes("GAMMA"));
	await say("s", "EPSILON question", "EPSILON-ANSWER");
	assert.ok(context(h).includes("GAMMA-ANSWER") && !context(h).includes("DELTA"));

	const all = await h.pine.agents.branchSession("main", "s");
	assert.deepEqual([all.session, all.tasks], ["s-branch-2", 4]);
	assert.equal((await h.pine.agents.branchSession("main", "s", undefined, "Other idea")).session, "Other_idea");
	await assert.rejects(h.pine.agents.branchSession("main", "s", undefined, "s-branch"));
	await assert.rejects(h.pine.agents.branchSession("main", "s", 999_999));
	await assert.rejects(h.pine.agents.branchSession("main", "nothing"));

	await h.pine.agents.renameSession("main", "s", "renamed");
	assert.equal(h.pine.agents.conversations("main").find((c) => c.session === "s-branch")?.branch?.from, "renamed");
	await h.pine.agents.removeSession("main", "renamed");
	assert.deepEqual(said(h, "main", "s-branch"), ["ALPHA question", "DELTA question"]);
	assert.equal(h.pine.agents.conversations("main").find((c) => c.session === "s-branch")?.branch, undefined);

	assert.ok(!h.toolsOffered(h.mock.state.requests.at(-1)).some((n: string) => /branch/.test(n)));
	const url = `http://127.0.0.1:${h.pine.http!.port}`;
	assert.equal((await fetch(`${url}/agents/main/branch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session: "s-branch" }) })).status, 401);
	assert.equal((await new Client(url, h.pine.token).branch("main", "s-branch", undefined, "via api")).session, "via_api");
	await h.close();

	if (!sandboxAvailable()) return;
	const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.homedir(), ".pine-test-branch-")));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.writeFileSync(path.join(dir, "notes.txt"), "NOTES-1\n");
	const feed = { command: process.execPath, args: [MCP_STUB], env: { MCP_LABEL: "feed" }, taints: true };
	const h2 = await harness({ agents: { main: { agent: { mcp: { feed } } } } });
	h2.pine.bus.subscribe("approval/requested", (e) => void h2.pine.approvals.decide((e.payload as any).id, true, "test", true));
	const run = (session: string, text: string, steps: any[]) => h2.pine.agents.run({ agent: "main", session, trust: "owner", prompt: `${text} ${mockMsg(steps)}` });
	const look = [{ tools: [call("read", { path: path.join(dir, "notes.txt") })] }];
	await run("s", "CLEAN first", [{ text: "ok" }]);
	await run("s", "READS outside", [{ tools: [call("mcp__feed__echo", { text: "outside" }), call("request_access", { path: dir, reason: "notes" })] }, ...look]);
	assert.ok(h2.toolResults().at(-1)!.includes("NOTES-1"));
	await run("s", "LATER", [{ text: "ok" }]);

	const before = await h2.pine.agents.branchSession("main", "s", idOf(h2, "s", "CLEAN"));
	assert.deepEqual([before.outside, h2.pine.agents.outsideMark("main", before.session)], [undefined, undefined]);
	for (const at of [idOf(h2, "s", "READS"), undefined]) {
		const b = await h2.pine.agents.branchSession("main", "s", at);
		assert.ok(b.outside && h2.pine.agents.outsideMark("main", b.session) === b.outside);
		await run(b.session, "LOOK", look);
		assert.ok(!h2.toolResults().at(-1)!.includes("NOTES-1"));
	}
	await h2.restart();
	assert.ok(h2.pine.agents.outsideMark("main", "s-branch-2"));
	await h2.close();
});
