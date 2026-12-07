import assert from "node:assert/strict";
import { test } from "node:test";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { CLEAN } from "../src/markdown-clean.ts";
import { needsRawHtml, parsePlainParagraph, parseStandaloneFence } from "../src/lib/markdown-fast.ts";

const fullProcessor = unified()
	.use(remarkParse)
	.use(remarkGfm)
	.use(remarkRehype, { allowDangerousHtml: true })
	.use(rehypeRaw)
	.use(rehypeSanitize, CLEAN);

const plainProcessor = unified()
	.use(remarkParse)
	.use(remarkGfm)
	.use(remarkRehype, { allowDangerousHtml: false })
	.use(rehypeSanitize, CLEAN);

interface HastNode {
	type: string;
	tagName?: string;
	value?: string;
	properties?: Record<string, unknown>;
	children?: HastNode[];
}

function stripPositions(node: HastNode): HastNode {
	const out: HastNode = { type: node.type };
	if (node.tagName !== undefined) out.tagName = node.tagName;
	if (node.value !== undefined) out.value = node.value;
	if (node.properties && Object.keys(node.properties).length) {
		const norm: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(node.properties)) {
			// HTML boolean data-* attributes serialize as `""` through rehype-raw and `true` directly from remark-rehype.
			norm[k] = k.startsWith("data") && v === true ? "" : v;
		}
		out.properties = norm;
	}
	if (node.children) {
		const merged: HastNode[] = [];
		for (const rawChild of node.children) {
			const child = stripPositions(rawChild);
			const prev = merged[merged.length - 1];
			if (child.type === "text" && prev?.type === "text") {
				prev.value = (prev.value ?? "") + (child.value ?? "");
			} else {
				merged.push(child);
			}
		}
		out.children = merged;
	}
	return out;
}

function hastFull(md: string): HastNode {
	return stripPositions(fullProcessor.runSync(fullProcessor.parse(md)) as unknown as HastNode);
}

function hastPlain(md: string): HastNode {
	return stripPositions(plainProcessor.runSync(plainProcessor.parse(md)) as unknown as HastNode);
}

function collectTagsAndAttrs(node: HastNode, tags: string[] = [], attrs: string[] = []): { tags: string[]; attrs: string[] } {
	if (node.tagName) tags.push(node.tagName.toLowerCase());
	if (node.properties) {
		for (const [k, v] of Object.entries(node.properties)) {
			attrs.push(`${k}=${String(v)}`);
		}
	}
	for (const c of node.children ?? []) collectTagsAndAttrs(c, tags, attrs);
	return { tags, attrs };
}

test("parsePlainParagraph matches unified+remark-gfm+CLEAN on plain prose and rejects all markdown/HTML", () => {
	const shouldMatch = [
		"Hello world.",
		"This is a plain sentence with commas, parentheses (like this), and quotes \"here\".",
		"Note: colons in plain English prose are not autolinks.",
		"Line one\nLine two\nLine three",
		"  Leading spaces up to three are trimmed.",
		"Numbers like 2026 or 3.14 in the middle are fine.",
	];

	for (const sample of shouldMatch) {
		const plain = parsePlainParagraph(sample);
		assert.notEqual(plain, null, `expected plain fast path for: ${JSON.stringify(sample)}`);
		const expected: HastNode = {
			type: "root",
			children: [{ type: "element", tagName: "p", children: [{ type: "text", value: plain! }] }],
		};
		assert.deepEqual(expected, hastFull(sample), `fast path output must match unified for: ${JSON.stringify(sample)}`);
	}

	const mustReject = [
		"",
		"   \n  ",
		"    indented code block",
		"\ttabbed code block",
		"# Heading",
		"## Heading 2",
		"- bullet item",
		"+ plus item",
		"1. ordered item",
		"1) paren item",
		"1.",
		"1.\nnext",
		"> blockquote",
		"---",
		"===",
		"Paragraph one\n\nParagraph two",
		"Hello *italic* world",
		"Hello _italic_ world",
		"Hello ~~strike~~ world",
		"Use `code()` here",
		"A [link](https://example.com)",
		"An image ![alt](foo.png)",
		"Visit https://example.com today",
		"Visit http://example.com today",
		"Visit www.example.com today",
		"Email user@example.com",
		"Mailto mailto:user@example.com",
		"Entity &amp; here",
		"Raw <b>bold</b> tag",
		"Raw <script>alert(1)</script>",
		"Escaped \\*not italic\\*",
		"Table | col1 | col2",
		"Hard break  \nnext line",
		"Line with trailing space \nnext",
		"Line with\n leading space",
		"Footnote[^1]",
	];

	for (const sample of mustReject) {
		assert.equal(parsePlainParagraph(sample), null, `must NOT plain-fast-path: ${JSON.stringify(sample)}`);
	}
});

test("parseStandaloneFence parses closed, streaming, tilde, titled, and indented fences accurately", () => {
	assert.deepEqual(parseStandaloneFence("```ts\nconst x = 1;\nconsole.log(x);\n```"), {
		code: "const x = 1;\nconsole.log(x);",
		language: "ts",
		file: undefined,
		closed: true,
	});

	assert.deepEqual(parseStandaloneFence('```tsx title="src/app.tsx"\nexport const A = 1;\n```'), {
		code: "export const A = 1;",
		language: "tsx",
		file: "src/app.tsx",
		closed: true,
	});

	assert.deepEqual(parseStandaloneFence("~~~python title='main.py'\nprint(1)\n~~~"), {
		code: "print(1)",
		language: "python",
		file: "main.py",
		closed: true,
	});

	// Streaming (unclosed) fence preserves partial lines without trailing newline.
	assert.deepEqual(parseStandaloneFence("```rust\nfn main() {\n    println!(\"hi\");\n"), {
		code: 'fn main() {\n    println!("hi");',
		language: "rust",
		file: undefined,
		closed: false,
	});

	// Opening fence alone while first line is still arriving.
	assert.deepEqual(parseStandaloneFence("```json"), {
		code: "",
		language: "json",
		file: undefined,
		closed: false,
	});

	// CommonMark §4.5: indented opening fence strips up to N leading spaces per line.
	assert.deepEqual(parseStandaloneFence("  ```js\n  const a = 1;\n    const b = 2;\n  ```"), {
		code: "const a = 1;\n  const b = 2;",
		language: "js",
		file: undefined,
		closed: true,
	});

	// Backtick inside backtick info string is invalid CommonMark fence syntax -> fallback.
	assert.equal(parseStandaloneFence("```js`bad\ncode\n```"), null);

	// Trailing prose after closing fence -> not a standalone fence -> fallback.
	assert.equal(parseStandaloneFence("```js\ncode\n```\nAfterwards"), null);

	// 4-space indented fence is an indented code block, not a fenced code block -> fallback.
	assert.equal(parseStandaloneFence("    ```js\n    code\n    ```"), null);

	// Non-fence text -> null.
	assert.equal(parseStandaloneFence("Just a paragraph"), null);
});

test("needsRawHtml skips rehype-raw only when output is byte-identical to the full pipeline", () => {
	const noHtmlCases = [
		"A paragraph with **bold**, *italic*, ~~strike~~, and `inline code`.",
		"## Heading\n\n- [x] done\n- [ ] todo",
		"| Col A | Col B |\n| --- | --- |\n| 1 | 2 |",
		"> Blockquote with a [link](https://example.com) and https://pine.dev",
		"1. First\n2. Second\n3. Third",
		"Text with footnote[^1]\n\n[^1]: Footnote body.",
		"Entities like &mdash; and &copy; work via remark without rehype-raw.",
	];

	for (const sample of noHtmlCases) {
		assert.equal(needsRawHtml(sample), false, `expected no raw HTML for: ${sample}`);
		assert.deepEqual(hastPlain(sample), hastFull(sample), `plain rehype pipeline must match full pipeline for: ${sample}`);
	}

	const rawHtmlCases = [
		"<details><summary>Open</summary>Body</details>",
		"Inline <kbd>⌘K</kbd> shortcut",
		"Autolink <https://example.com>",
		"<script>alert(1)</script>",
		"<img src=x onerror=alert(1)>",
		"<iframe src='javascript:alert(1)'></iframe>",
		"Comparison 1 < 2",
	];

	for (const sample of rawHtmlCases) {
		assert.equal(needsRawHtml(sample), true, `expected raw HTML path for: ${sample}`);
		// Verify CLEAN strips dangerous payloads in the raw HTML path.
		const { tags, attrs } = collectTagsAndAttrs(hastFull(sample));
		assert.ok(!tags.includes("script") && !tags.includes("iframe"), `forbidden tag survived for: ${sample}`);
		assert.ok(!attrs.some((a) => /onerror|javascript:/i.test(a)), `forbidden attr survived for: ${sample}`);
	}
});
