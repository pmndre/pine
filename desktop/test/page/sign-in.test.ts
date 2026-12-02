// A sign-in an agent starts (its `sign_in` tool), without a window: the sign-in itself is put to
// the owner as an approval, what its flow asks to choose is a request with choices that the card
// above the composer answers by a pick (`openChoice`, `answer`, `putOff`), and what it asks to be
// typed is a request with a field, which opens the approval dialog (test/support/page.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { mockMsg } from "../../../test/support/harness.ts";
import { openPage, type Page } from "../support/page.ts";

// Amazon Bedrock's sign-in in pi asks first how to sign in (a choice), then for a token (typed).
const signsIn = mockMsg([{ tools: [{ name: "sign_in", args: { provider: "amazon-bedrock", way: "key" } }] }, { text: "sign-in ended" }], "sign in to bedrock ");
/** Whether pine holds a sign-in for the provider. */
const kept = (p: Page, provider: string) => {
	const file = path.join(p.h.home, "auth.json");
	return fs.existsSync(file) && provider in JSON.parse(fs.readFileSync(file, "utf8"));
};
/** The sign-in was asked for and allowed: its flow's choice is open in the tab in front. */
async function untilChoice(p: Page) {
	const tab = p.tab();
	await p.store.submit(tab, signsIn);
	// The sign-in itself is put to the owner first, in the approval dialog.
	await p.until(() => p.store.asking !== undefined, "the sign-in to be asked about");
	const first = tab.approvals.get(p.store.asking!)!;
	assert.equal(first.req.tool, "sign_in");
	assert.ok(!first.req.choices?.length, "the sign-in itself is a yes or a no");
	await p.store.decide(first.req.id, true);
	await p.until(() => p.store.openChoice(tab), "the flow's choice");
	return p.store.openChoice(tab)!;
}

test("a sign-in's choice is a card answered by a pick, and what it then asks to be typed opens the approval dialog", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	// The window is behind another app: what is asked is told in a notification.
	p.store.focused = false;
	const choice = await untilChoice(p);
	// The flow's own options (the provider's, so read rather than known), and no dialog for them.
	const offered = choice.req.choices ?? [];
	assert.ok(offered.length > 1 && offered.every((o) => o.trim()), JSON.stringify(offered));
	assert.equal(p.store.asking, undefined, "no dialog opens for a sign-in's choice");
	assert.equal(p.store.cardAbove(tab), "choice");
	assert.equal(choice.state, "open");
	assert.ok(p.store.waits(tab));
	// Both were told while the window was behind, for this conversation, and not in the same words: the
	// sign-in to approve, then the choice to make.
	const told = p.outside.filter((o) => o.what === "notify");
	assert.ok(told.length >= 2 && told.every((o) => o.args[2] === tab.key), JSON.stringify(told));
	assert.ok(new Set(told.map((o) => o.args[1])).size >= 2, JSON.stringify(told));
	// A pick answers it, and the request folds into what was picked.
	await p.store.answer(choice.req, [1]);
	await p.until(() => choice.state === "allowed", "the choice to be taken");
	assert.equal(choice.answer, offered[0]);
	// What the flow asks next is typed: that request has a field, and opens the approval dialog.
	await p.until(() => p.store.asking !== undefined, "the request with a field");
	const typed = tab.approvals.get(p.store.asking!)!;
	assert.ok(typed.req.inputs?.length, "it has something to type");
	assert.ok(!typed.req.choices?.length);
	assert.equal(p.store.openChoice(tab), undefined);
	assert.notEqual(p.store.cardAbove(tab), "choice");
	await p.store.decide(typed.req.id, false);
	await p.until(() => p.answers().includes("sign-in ended") && !tab.busy, "the turn to end");
	assert.equal(typed.state, "denied");
	assert.equal(p.store.asking, undefined);
	assert.ok(!p.store.waits(tab));
	// Nothing was stored: pine holds no sign-in for that provider.
	assert.ok(!kept(p, "amazon-bedrock"), "a sign-in that was denied was kept");
});

test("a sign-in's choice folds away and comes back, and a message typed while it is folded closes it without an answer", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	const tab = p.tab();
	const choice = await untilChoice(p);
	p.store.putOff(choice.req.id);
	assert.equal(p.store.openChoice(tab), undefined);
	assert.equal(p.store.hiddenChoice(tab), choice);
	assert.equal(p.store.cardAbove(tab), undefined);
	assert.ok(p.store.waits(tab), "folded is not answered");
	// The line in the card's place brings it back.
	p.store.ask(choice.req.id);
	assert.equal(p.store.openChoice(tab), choice);
	assert.equal(p.store.asking, undefined, "a choice opens no dialog");
	// Folded again, what the owner writes sets it aside: the flow gets no answer, and the agent goes on.
	p.store.putOff(choice.req.id);
	await p.store.submit(tab, "leave the sign-in for now");
	await p.until(() => choice.state === "denied", "the folded choice to be closed");
	await p.until(() => !tab.busy && p.answers().length > 0, "the turn to end");
	assert.equal(p.store.hiddenChoice(tab), undefined);
	assert.equal(tab.approvals.size, 0);
	assert.ok(!kept(p, "amazon-bedrock"));
});
