// The Automations lens and the lists that show sources, schedules and routes, tested through the real store on a
// real pine daemon (test/support/page.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { openPage } from "../support/page.ts";

test("the Automations lens asks again for its lists when a source or a schedule is added by another hand", async (t) => {
	const p = await openPage({ agents: { main: {}, ops: {} } });
	t.after(() => p.close());
	const { LISTS } = await p.load<typeof import("../../src/things.ts")>("things.ts");
	p.store.setLens("automations");
	assert.deepEqual(await p.api.sources(), [], "the lens loads an empty list at first");

	// An agent, the CLI or another UI sets one up while the lens is open: the page did not make the change itself.
	const before = LISTS.v;
	await p.call("POST", "/sources", { name: "disk-space", type: "command", options: { run: "df -h /", every: "6h" }, agent: "ops" });
	await p.until(() => LISTS.v > before, "the lists asked again after a source was added");
	assert.deepEqual((await p.api.sources()).map((x) => x.name), ["disk-space"]);

	const seen = LISTS.v;
	await p.call("POST", "/schedules", { name: "plants", task: "Water the plants", every: "3d", agent: "ops" });
	await p.until(() => LISTS.v > seen, "the lists asked again after a schedule was added");
	assert.deepEqual((await p.api.schedules()).map((x) => x.name), ["plants"]);
});
