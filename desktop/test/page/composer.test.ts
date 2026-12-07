// What the composer of a conversation does, without a window: what is sent and what is not, and
// the model and the reasoning chosen there (test/support/page.ts). A click on Send and Enter are
// the same call of the store (`submit`), so one test stands for both.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { mockMsg, textOf } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

/** What the owner said in the requests the model got, each message once, in order. */
const heard = (p: Page): string[] => [...new Set<string>(p.h.mock.state.requests.flatMap((r: any) => r.body.messages.filter((m: any) => m.role === "user").map((m: any) => textOf(m.content))))];
/** An agent's own settings, as pine keeps them. */
const kept = (p: Page, agent: string) => JSON.parse(fs.readFileSync(path.join(p.h.home, "agents", agent, "agent.json"), "utf8"));

test("an empty composer sends nothing: no message in the conversation, and nothing for the agent", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.submit(tab, "");
	await p.store.submit(tab, "  \n ");
	assert.equal(tab.items.length, 0);
	assert.equal(tab.awaiting.length, 0);
	assert.equal(tab.busy, false);
	// What is sent after it is the conversation's first message, for pine and for the model.
	await p.store.submit(tab, "the-first-real-message");
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	assert.deepEqual(tab.items.filter((i) => i.t === "user").map((i) => i.text), ["the-first-real-message"]);
	assert.deepEqual(p.h.pine.tasks.list({ agent: "main", session: tab.session }).map((x: any) => x.prompt), ["the-first-real-message"]);
	assert.deepEqual(heard(p), ["the-first-real-message"]);
});

test("what was typed is sent: it is the owner's message, the agent reads it, and the input is empty again", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	const typed = mockMsg([{ text: "sent-and-answered" }], "send-this-line ");
	tab.draft = typed;
	await p.store.submit(tab, typed);
	// At once, before the answer: the message stands in the conversation and the input holds nothing.
	assert.equal(tab.draft, "");
	assert.deepEqual(tab.items.map((i) => i.t), ["user"]);
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	assert.deepEqual(p.answers(), ["sent-and-answered"]);
	const mine = tab.items.find((i) => i.t === "user")!;
	assert.equal(mine.text, typed.trim());
	assert.equal(mine.from, undefined, "it is the owner's own, not one that came from elsewhere");
	assert.equal(typeof mine.task, "number", "it is a task of pine's, to go back to and to branch from");
	assert.ok(heard(p).some((said) => said.includes("send-this-line")), "the agent was given what was typed");
	// What was sent can be called back into the input (the arrows): the store keeps it.
	assert.deepEqual(tab.inputs, [typed.trim()]);
});

test("a model chosen in the picker applies only to that conversation: other sessions and agent.json stay untouched, and default switches back", async (t) => {
	const p = await openPage({ agents: { main: {} }, models: [{ id: "other" }] });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.openTab("main", "s2");
	const s2 = p.store.tabs.find((x) => x.kind === "chat" && x.agent === "main" && x.session === "s2")!;
	await p.until(() => s2.loaded, "the second conversation to be read");

	const picking = p.store.pickModel(tab);
	await p.until(() => p.store.picker && !p.store.picker.loading, "the picker with pine's models");
	const picker = p.store.picker!;
	// It lists the models pine has, the one in use marked.
	assert.equal(picker.current, "mock/m");
	const offered = picker.items.map((i) => i.value);
	assert.ok(offered.includes("mock/m") && offered.includes("mock/other"), JSON.stringify(offered));
	picker.done("mock/other");
	await picking;
	assert.equal(p.store.picker, undefined);
	// Only the picked tab switched; s2 and agent.json stay on the default.
	assert.equal(tab.model, "mock/other");
	assert.equal(p.store.modelOf(tab), "mock/other");
	assert.equal(s2.model, undefined);
	assert.equal(p.store.modelOf(s2), "mock/m");
	assert.equal(p.store.agent("main")!.model, "mock/m");
	assert.equal(kept(p, "main").model, undefined);

	await p.store.submit(tab, "hello-other-model");
	await p.until(() => p.answers(tab).length === 1 && !tab.busy, "the answer on the overridden tab");
	await p.store.submit(s2, "hello-default-model");
	await p.until(() => p.answers(s2).length === 1 && !s2.busy, "the answer on the second tab");
	const askedOther = p.h.mock.state.requests.filter((r: any) => JSON.stringify(r.body.messages).includes("hello-other-model"));
	const askedDefault = p.h.mock.state.requests.filter((r: any) => JSON.stringify(r.body.messages).includes("hello-default-model"));
	assert.deepEqual([...new Set(askedOther.map((r: any) => r.body.model))], ["other"]);
	assert.deepEqual([...new Set(askedDefault.map((r: any) => r.body.model))], ["m"]);

	// Picking the agent's default switches the conversation back.
	const pickingBack = p.store.pickModel(tab);
	await p.until(() => p.store.picker && !p.store.picker.loading, "the picker with default option");
	assert.equal(p.store.picker!.current, "mock/other");
	assert.equal(p.store.picker!.items[0].value, "default");
	p.store.picker!.done("default");
	await pickingBack;
	assert.equal(tab.model, undefined);
	assert.equal(p.store.modelOf(tab), "mock/m");

	// A model change made from another UI or API updates the matching tab via pine/conversation.
	await p.call("POST", "/agents/main/model", { session: "s2", model: "mock/other" });
	await p.until(() => s2.model === "mock/other", "s2 to follow the model change event");
	assert.equal(tab.model, undefined, "main tab stays on the default");
});

test("a picker closed without a choice leaves the conversation's model as it was", async (t) => {
	const p = await openPage({ agents: { main: {} }, models: [{ id: "other" }] });
	t.after(() => p.close());
	const tab = p.tab();
	const picking = p.store.pickModel(tab);
	await p.until(() => p.store.picker && !p.store.picker.loading, "the picker with pine's models");
	p.store.picker!.done(undefined);
	await picking;
	assert.equal(p.store.picker, undefined);
	assert.equal(tab.model, undefined);
	assert.equal(p.store.modelOf(tab), "mock/m");
	assert.equal(p.store.agent("main")!.model, "mock/m");
	assert.equal(kept(p, "main").model, undefined);
});

test("reasoning chosen in the composer applies only to that conversation, leaves other sessions and agent.json untouched, and default switches back", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.openTab("main", "s2");
	const s2 = p.store.tabs.find((x) => x.kind === "chat" && x.agent === "main" && x.session === "s2")!;
	await p.until(() => s2.loaded, "the second conversation to be read");

	const before = p.store.agent("main")!.thinking;
	const wanted = before === "high" ? "low" : "high";
	await p.store.setReasoning(tab, wanted);
	assert.equal(tab.reasoning, wanted);
	assert.equal(p.store.thinkingOf(tab), wanted);
	assert.equal(s2.reasoning, undefined);
	assert.equal(p.store.thinkingOf(s2), before);
	assert.equal(p.store.agent("main")!.thinking, before);
	assert.equal(kept(p, "main").thinking, undefined);
	// The conversation notes the change; choosing the same level again does nothing more.
	assert.equal(tab.items.filter((i) => i.t === "note").length, 1);
	await p.store.setReasoning(tab, wanted);
	assert.equal(tab.items.filter((i) => i.t === "note").length, 1);

	// Resetting to "default" clears the conversation override back to the agent default.
	await p.store.setReasoning(tab, "default");
	assert.equal(tab.reasoning, undefined);
	assert.equal(p.store.thinkingOf(tab), before);

	// A reasoning change from another UI or API updates the matching tab via pine/conversation.
	await p.call("POST", "/agents/main/thinking", { session: "s2", level: wanted });
	await p.until(() => s2.reasoning === wanted, "s2 to follow the thinking change event");
	assert.equal(tab.reasoning, undefined, "main tab stays on the default");
});

test("quiet model and reasoning changes update the conversation without spamming notes", async (t) => {
	const p = await openPage({ agents: { main: {} }, models: [{ id: "other" }] });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");

	const before = p.store.agent("main")!.thinking;
	const wanted = before === "high" ? "low" : "high";

	await p.store.setSessionModel(tab, "mock/other", { quiet: true });
	assert.equal(tab.model, "mock/other");
	assert.equal(p.store.modelOf(tab), "mock/other");

	await p.store.setReasoning(tab, wanted, { quiet: true });
	assert.equal(tab.reasoning, wanted);
	assert.equal(p.store.thinkingOf(tab), wanted);

	await p.store.setSessionModel(tab, null, { quiet: true });
	await p.store.setReasoning(tab, null, { quiet: true });
	assert.equal(tab.model, undefined);
	assert.equal(tab.reasoning, undefined);
	assert.equal(tab.items.filter((i) => i.t === "note").length, 0);
});

test("mode chosen in the composer applies only to that conversation, leaves other sessions and agent.json untouched, and default switches back", async (t) => {
	const p = await openPage({ agents: { main: { agent: { mode: "safe" } } } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.openTab("main", "s2");
	const s2 = p.store.tabs.find((x) => x.kind === "chat" && x.agent === "main" && x.session === "s2")!;
	await p.until(() => s2.loaded, "the second conversation to be read");

	await p.store.setMode(tab, "manual");
	assert.equal(tab.mode, "manual");
	assert.equal(p.store.modeOf(tab), "manual");
	assert.equal(s2.mode, undefined);
	assert.equal(p.store.modeOf(s2), "safe");
	assert.equal(p.store.agent("main")!.mode, "safe");
	assert.equal(kept(p, "main").mode, "safe");

	// Resetting to "default" clears the conversation override back to the agent default.
	await p.store.setMode(tab, "default");
	assert.equal(tab.mode, undefined);
	assert.equal(p.store.modeOf(tab), "safe");

	// A mode change from another UI or API updates the matching tab via pine/conversation.
	await p.call("POST", "/agents/main/mode", { session: "s2", mode: "auto" });
	await p.until(() => s2.mode === "auto", "s2 to follow the mode change event");
	assert.equal(tab.mode, undefined, "main tab stays on the default");
});

test("a message put aside keeps its quotes and files and comes back, and one in the input is put aside in its place", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	// An empty input has nothing to put aside.
	assert.equal(tab.stash(), false);
	assert.equal(tab.stashes.length, 0);
	const file = { name: "notes.txt", size: 5, data: "bm90ZXM=" };
	const quote = { id: 41, tab: tab.key, source: { task: 1, part: "answer" as const }, text: "the part quoted" };
	Object.assign(tab, { draft: "first thought", attachments: [file], quotes: [quote], replying: 41 });
	assert.equal(tab.stash(), true);
	assert.deepEqual([tab.draft, tab.attachments, tab.quotes, tab.replying], ["", [], [], undefined]);
	assert.deepEqual(tab.stashes.map((x) => [x.draft, x.attachments, x.quotes]), [["first thought", [file], [quote]]]);
	// Brought back while something else is written: nothing is lost, the other one is put aside.
	tab.draft = "second thought";
	tab.unstash(tab.stashes[0].id);
	assert.deepEqual([tab.draft, tab.attachments, tab.quotes], ["first thought", [file], [quote]]);
	assert.deepEqual(tab.stashes.map((x) => x.draft), ["second thought"]);
	tab.dropStash(tab.stashes[0].id);
	assert.equal(tab.stashes.length, 0);
	// Nothing of it reached the agent.
	assert.equal(tab.items.length, 0);
	assert.deepEqual(heard(p), []);
});

test("Stash Message in the menu puts the message aside, and what is put aside stays with the conversation when its tab is closed and opened again", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	tab.draft = "for later";
	await p.store.command("stash");
	assert.deepEqual([tab.draft, tab.stashes.map((x) => x.draft)], ["", ["for later"]]);
	tab.draft = "still typing";
	p.store.closeTab(tab);
	await p.store.openTab("main", tab.session);
	assert.notEqual(p.tab(), tab);
	assert.deepEqual([p.tab().draft, p.tab().stashes.map((x) => x.draft)], ["still typing", ["for later"]]);
});

test("clicking an attached file inserts an @ callout into the draft and sends it without confusing it with a workspace file", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	// Empty draft, then a second callout right after it: single spaces, caret after each.
	assert.equal(tab.mentionAttachment("foo.png"), "@foo.png ".length);
	assert.equal(tab.draft, "@foo.png ");
	assert.equal(tab.mentionAttachment("bar.png"), "@foo.png @bar.png ".length);
	assert.equal(tab.draft, "@foo.png @bar.png ");
	// Mid-text insertion: adds a leading space when needed, keeps an existing trailing space, replaces a selection or a bare `@`.
	tab.draft = "Compare and contrast";
	assert.equal(tab.mentionAttachment("foo.png", 7, 7), "Compare @foo.png".length);
	assert.equal(tab.draft, "Compare @foo.png and contrast");
	tab.draft = "Look at this file";
	assert.equal(tab.mentionAttachment("foo.png", 8, 12), "Look at @foo.png".length);
	assert.equal(tab.draft, "Look at @foo.png file");
	tab.draft = "Check @";
	assert.equal(tab.mentionAttachment("foo.png"), "Check @foo.png ".length);
	assert.equal(tab.draft, "Check @foo.png ");
	// Names with spaces are quoted so the reference stays bounded.
	tab.draft = "See";
	assert.equal(tab.mentionAttachment("my photo.png"), 'See @"my photo.png" '.length);
	assert.equal(tab.draft, 'See @"my photo.png" ');
	// Sent alongside the attachment, `@foo.png` reaches the agent as the owner wrote it and is not treated as a working-folder mention.
	tab.files.add("foo.png");
	tab.attachments.push({ name: "foo.png", size: 3, data: "aGk=" });
	tab.draft = "Check";
	tab.mentionAttachment("foo.png");
	await p.store.submit(tab, mockMsg([{ text: "noted" }], tab.draft));
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	const sent = heard(p).find((s) => s.includes("@foo.png")) ?? "";
	assert.ok(sent.includes("Check @foo.png"), sent);
	assert.ok(sent.includes("foo.png"), sent);
	assert.ok(!sent.includes("points at this file in your working folder"), sent);
});

test("store loads skills for /skill: autocomplete and submits /skill:<name> prompts to the daemon", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const skillDir = path.join(p.h.home, "skills", "checklist");
	fs.mkdirSync(skillDir, { recursive: true });
	fs.writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: checklist\ndescription: Run preflight checks.\nargument-hint: <target>\n---\nVerify all invariants.\n");
	await p.store.refreshSkills();
	const found = p.store.skills.find((s) => s.name === "checklist");
	assert.ok(found, "store caches skills from /skills");
	assert.equal(found.argumentHint, "<target>");

	const tab = p.tab();
	await p.until(() => tab.loaded, "the conversation to be read");
	await p.store.submit(tab, mockMsg([{ text: "checked" }], "/skill:checklist release"));
	await p.until(() => p.answers().length === 1 && !tab.busy, "the answer");
	assert.equal(p.answers()[0], "checked");
	assert.ok(heard(p).some((s) => s.includes("Verify all invariants.") && s.includes("release")), "daemon expanded /skill:checklist");
});
