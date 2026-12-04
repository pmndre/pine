// Core theme contracts without a window: default seeding, persistence, custom VS Code theme loading,
// invalid-theme rejection/fallback, and external setting sync (test/support/page.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { openPage, type Page } from "../support/page.ts";

const look = (p: Page) => p.prefs().look as { id: string; kind: string; colors: Record<string, string> } | undefined;
const drawn = (p: Page, id: string) => p.until(() => p.store.themesRead && p.store.theme === id && look(p)?.id === id, `theme ${id}`);
const setting = (p: Page) => JSON.parse(fs.readFileSync(path.join(p.h.home, "pine.json"), "utf8")).ui?.theme;

test("default theme, selection persistence, custom theme loading, invalid theme rejection, and external sync", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await drawn(p, "pmndre");
	assert.equal(look(p)!.kind, "dark");
	assert.equal(setting(p), undefined);

	// Picking a bundled theme persists in pine.json and prefs across reload.
	await p.store.setTheme("github-light");
	await drawn(p, "github-light");
	assert.equal(look(p)!.kind, "light");
	assert.equal(setting(p), "github-light");
	p = await p.reload();
	assert.equal(look(p)!.id, "github-light");
	await drawn(p, "github-light");

	// Custom VS Code theme loads; broken theme is flagged and rejected without losing the active theme.
	fs.writeFileSync(
		path.join(p.h.home, "themes", "mine.json"),
		`// custom theme\n{ "name": "Mine", "type": "dark", "colors": { "editor.background": "#102030", "editor.foreground": "#e0e0e0" }, }`,
	);
	fs.writeFileSync(path.join(p.h.home, "themes", "broken.json"), `{ "name": "Broken", "colors": {} }`);
	await p.store.refreshThemes();
	const broken = p.store.themes.find((x) => x.id === "broken")!;
	assert.ok("problem" in broken && broken.problem);

	await p.store.setTheme("mine");
	await drawn(p, "mine");
	assert.equal(look(p)!.colors.bg, "#102030");

	await p.store.setTheme("broken");
	assert.equal(p.toasts.at(-1)?.type, "error");
	assert.deepEqual([p.store.theme, look(p)!.id, setting(p)], ["mine", "mine", "mine"]);

	// External setting changes sync and reject invalid themes; resetting to default clears ui.theme.
	await p.call("POST", "/settings", { key: "ui.theme", value: "dracula" });
	await drawn(p, "dracula");
	await assert.rejects(p.call("POST", "/settings", { key: "ui.theme", value: "broken" }));
	await p.call("POST", "/settings", { key: "ui.theme", value: "default" });
	await drawn(p, "pmndre");
	assert.equal(setting(p), undefined);
});
