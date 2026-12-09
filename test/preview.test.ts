import assert from "node:assert/strict";
import { test } from "node:test";
import { previewText } from "../src/preview.ts";

test("previewText: plain text and empty/invalid inputs", () => {
	assert.equal(previewText("Hello world"), "Hello world");
	assert.equal(previewText(""), undefined);
	assert.equal(previewText("   \n\t\r\n  "), undefined);
	assert.equal(previewText("Hello world", 0), undefined);
	assert.equal(previewText("Hello world", -10), undefined);
	assert.equal(previewText("Hello world", Number.NaN), undefined);
});

test("previewText: strips markdown syntax and HTML tags", () => {
	assert.equal(previewText("# Main Heading\n### Subheading"), "Main Heading Subheading");
	assert.equal(
		previewText("Use **bold**, __also bold__, *italic*, ~~old~~, and `const x = 1` with snake_case_name."),
		"Use bold, also bold, italic, old, and const x = 1 with snake_case_name.",
	);
	assert.equal(
		previewText("See [the docs](https://example.com/a(b)) and ![chart preview](https://example.com/chart.png) plus ![](https://example.com/empty.png)."),
		"See the docs and chart preview plus .",
	);
	assert.equal(
		previewText("- first item\n* second item\n+ third item\n1. fourth item\n2) fifth item"),
		"first item second item third item fourth item fifth item",
	);
	assert.equal(
		previewText("> quoted line\n>> nested quote\n---\n***\n___\nAfter rule"),
		"quoted line nested quote After rule",
	);
	assert.equal(previewText("---\n***\n___"), undefined);
	assert.equal(
		previewText("<p>Hello <strong>world</strong><br/>from <em>HTML</em></p>"),
		"Hello world from HTML",
	);
});

test("previewText: folds details blocks to summary or omits without summary", () => {
	assert.equal(previewText("<details><summary>Summary</summary>hidden body</details>"), "Summary");
	assert.equal(previewText("<details>hidden body</details>"), undefined);
	assert.equal(
		previewText("Before <details>hidden</details> after"),
		"Before after",
	);
	assert.equal(
		previewText("Intro <details><summary>Outer</summary><details><summary>Inner</summary>deep</details></details>"),
		"Intro Outer",
	);
});

test("previewText: handles fenced code blocks with backticks and tildes", () => {
	assert.equal(
		previewText("Here is the fix:\n```ts\nconst a = 1;\n```\nDone."),
		"Here is the fix: [code] Done.",
	);
	assert.equal(
		previewText("Run this:\n~~~sh\necho hello\n~~~"),
		"Run this: [code]",
	);
	assert.equal(
		previewText("```ts\nconst a = 1;\nconst b = 2;\n```"),
		"const a = 1; const b = 2;",
	);
	assert.equal(
		previewText("~~~\nline one\nline two\n~~~"),
		"line one line two",
	);
	assert.equal(
		previewText("Run ```npm test``` now"),
		"Run npm test now",
	);
});

test("previewText: strips trailing owner annotations in either order", () => {
	assert.equal(
		previewText("Fix the bug\n\n[your owner points at src/app.ts:12]"),
		"Fix the bug",
	);
	assert.equal(
		previewText("Check the screenshot\n\n[files attached by your owner, shot.png]"),
		"Check the screenshot",
	);
	assert.equal(
		previewText("Look here\n\n[your owner points at src/app.ts]\n\n[files attached by your owner, a.png]"),
		"Look here",
	);
	assert.equal(
		previewText("Look here\n\n[files attached by your owner, a.png]\n\n[your owner points at src/app.ts]"),
		"Look here",
	);
	assert.equal(
		previewText("[files attached by your owner, photo.png]"),
		undefined,
	);
});

test("previewText: strips bidi/control characters, collapses whitespace, and truncates with ellipsis", () => {
	assert.equal(
		previewText("  hello\u202e\u200e\u200f\u2066\u2069\u0000\u0007\u007f\u0085\t\t  world\n\n  again  "),
		"hello world again",
	);
	assert.equal(previewText("\u202e\u0000\u200f"), undefined);
	assert.equal(previewText("12345", 5), "12345");
	assert.equal(previewText("hello world", 8), "hello w…");
	assert.equal(previewText("hello world", 7), "hello…");
	assert.equal(previewText("hello world", 1), "…");
	const long = "a".repeat(150);
	const capped = previewText(long);
	assert.equal(capped?.length, 120);
	assert.ok(capped?.endsWith("…"));
});
