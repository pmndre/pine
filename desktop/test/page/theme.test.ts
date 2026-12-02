// The window's theme, without a window: the one pine names is the one in force, a theme picked is
// pine's setting, a VS Code theme dropped into the folder is offered, and a choice made by another
// hand is followed (test/support/page.ts). What is drawn is the root element's; what is checked is
// the theme the store has in force and the colors the app is handed to open in next time.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { openPage, type Page } from "../support/page.ts";

/** The theme the app was last handed, to open its window in: its name, whether it is dark, its colors by role. */
const look = (p: Page) => p.prefs().look as { id: string; kind: string; colors: Record<string, string> } | undefined;
/** The page has asked pine for its themes, and the app was handed the one in force. */
const drawn = (p: Page, id: string) => p.until(() => p.store.themesRead && p.store.theme === id && look(p)?.id === id, `the page to be in the theme ${id}`);
const setting = (p: Page) => JSON.parse(fs.readFileSync(path.join(p.h.home, "pine.json"), "utf8")).ui?.theme;

test("the theme in force is pmndre, the one pine names when pine.json names none, and pine's own themes are offered", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await drawn(p, "pmndre");
	assert.equal(look(p)!.kind, "dark");
	assert.equal(setting(p), undefined);
	// pine put its set of themes into the home that had none.
	for (const id of ["pmndre", "github-light"]) {
		assert.ok(fs.existsSync(path.join(p.h.home, "themes", `${id}.json`)), `${id}.json is in the home's themes folder`);
		assert.ok(p.store.themes.some((x) => x.id === id && !("problem" in x)), `${id} is offered`);
	}
});

test("a theme picked is pine's setting and the one in force, and the app keeps it to open in next time", async (t) => {
	let p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await drawn(p, "pmndre");
	await p.store.setTheme("github-light");
	await drawn(p, "github-light");
	assert.equal(look(p)!.kind, "light");
	assert.equal(setting(p), "github-light");
	// The app closed and opened again: the window has its theme before pine answers, and pine names the same one.
	p = await p.reload();
	assert.equal(look(p)!.id, "github-light");
	await drawn(p, "github-light");
});

test("a VS Code theme dropped into the themes folder is offered and handed on in its own colors; a file that is no theme is named and cannot be picked", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await drawn(p, "pmndre");
	// A theme of the owner's own, as VS Code writes them (comments, a trailing comma), and a file that is no theme.
	fs.writeFileSync(
		path.join(p.h.home, "themes", "mine.json"),
		`// my theme
{
	"name": "Mine",
	"type": "dark",
	"colors": { "editor.background": "#102030", "editor.foreground": "#e0e0e0", "button.background": "#ff8800", },
	"tokenColors": [{ "scope": "keyword", "settings": { "foreground": "#ff00aa" } }],
}`,
	);
	fs.writeFileSync(path.join(p.h.home, "themes", "broken.json"), `{ "name": "Broken", "colors": {} }`);
	// Asked again, as the settings page does when it opens.
	await p.store.refreshThemes();
	const broken = p.store.themes.find((x) => x.id === "broken")!;
	assert.ok("problem" in broken && broken.problem, "the file that is no theme is listed with what is wrong with it");
	assert.ok(p.store.themes.some((x) => x.id === "mine" && !("problem" in x)));

	await p.store.setTheme("mine");
	await drawn(p, "mine");
	// The colors its file names (the test wrote them), by the roles the window draws from.
	const colors = look(p)!.colors;
	assert.deepEqual([look(p)!.kind, colors.bg, colors.text, colors.brand, colors["code-keyword"]], ["dark", "#102030", "#e0e0e0", "#ff8800", "#ff00aa"]);

	// The file that is no theme is not taken: said as an error, and the theme stays.
	await p.store.setTheme("broken");
	assert.equal(p.toasts.at(-1)?.type, "error");
	assert.ok(String(p.toasts.at(-1)?.description).includes("broken"), "the refusal names the theme");
	assert.deepEqual([p.store.theme, look(p)!.id, setting(p)], ["mine", "mine", "mine"]);
});

test("a theme chosen by another hand is followed, and one that pine cannot draw is not taken there either", async (t) => {
	const p = await openPage({ agents: { main: {} } });
	t.after(() => p.close());
	await drawn(p, "pmndre");
	// The main agent's set_setting, another UI: through pine, which says that the setting changed.
	await p.call("POST", "/settings", { key: "ui.theme", value: "dracula" });
	await drawn(p, "dracula");
	fs.writeFileSync(path.join(p.h.home, "themes", "broken.json"), `{ "name": "Broken", "colors": {} }`);
	await assert.rejects(p.call("POST", "/settings", { key: "ui.theme", value: "broken" }));
	// Back to pine's default: the setting is gone, and the theme pine names is in force again.
	await p.call("POST", "/settings", { key: "ui.theme", value: "default" });
	await drawn(p, "pmndre");
	assert.equal(setting(p), undefined);
});
