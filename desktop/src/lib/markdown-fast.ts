/**
 * Pure, React-free fast paths for markdown blocks in chat answers (`desktop/src/markdown.tsx`).
 *
 * Keeps Streamdown's block-level memoization while skipping `unified` / `remark-parse` /
 * `remark-gfm` / `rehype-raw` (`parse5`) for the two most common hot-path block kinds:
 * 1. Standalone fenced code blocks (`parseStandaloneFence`) — avoids re-parsing the entire code
 *    block through remark + rehype + parse5 on every streaming delta.
 * 2. Plain-text single paragraphs with zero markdown/HTML syntax (`parsePlainParagraph`) —
 *    renders directly as a `<p>` text node (inherently XSS-safe: no HTML parsing, no URLs).
 * 3. For all other blocks, `needsRawHtml` tells `FastBlock` whether `rehype-raw` (`parse5`) can
 *    be skipped while still running `quietFootnotes`, `taskBoxes`, and `rehype-sanitize(CLEAN)`.
 */

export interface StandaloneFence {
	code: string;
	language: string;
	file?: string;
	closed: boolean;
}

const OPEN_FENCE_RE = /^( {0,3})(`{3,}|~{3,})([^\n]*)$/;
const TITLE_RE = /\btitle=(?:"([^"]*)"|'([^']*)'|(\S+))/;

function stripIndent(line: string, indent: number): string {
	if (indent <= 0) return line;
	let i = 0;
	while (i < indent && i < line.length && line.charCodeAt(i) === 32) i++;
	return i > 0 ? line.slice(i) : line;
}

/**
 * Matches a block that consists solely of one fenced code block (open or closed).
 * Returns `null` if the block has any other markdown before/after the fence or invalid info syntax,
 * so the caller falls back to full Streamdown/unified parsing.
 */
export function parseStandaloneFence(block: string): StandaloneFence | null {
	if (!block) return null;
	// Fast prefix check before scanning lines.
	let start = 0;
	while (start < block.length && block.charCodeAt(start) === 10) start++;
	if (start >= block.length) return null;
	const firstChar = block.charCodeAt(start);
	// Must begin with space (32), backtick (96), or tilde (126).
	if (firstChar !== 32 && firstChar !== 96 && firstChar !== 126) return null;

	const firstNl = block.indexOf("\n", start);
	const firstLineRaw = firstNl === -1 ? block.slice(start) : block.slice(start, firstNl);
	const firstLine = firstLineRaw.endsWith("\r") ? firstLineRaw.slice(0, -1) : firstLineRaw;
	const open = OPEN_FENCE_RE.exec(firstLine);
	if (!open) return null;

	const indent = open[1].length;
	const marker = open[2];
	const markerChar = marker[0];
	const infoRaw = open[3];
	// CommonMark §4.5: backtick code fence info strings cannot contain backticks.
	if (markerChar === "`" && infoRaw.includes("`")) return null;

	const info = infoRaw.trim();
	let language = "";
	let metastring = "";
	if (info) {
		const sp = info.search(/\s/);
		if (sp === -1) {
			language = info.toLowerCase();
		} else {
			language = info.slice(0, sp).toLowerCase();
			metastring = info.slice(sp + 1);
		}
	}
	const titleMatch = metastring ? TITLE_RE.exec(metastring) : null;
	const file = (titleMatch?.[1] ?? titleMatch?.[2] ?? titleMatch?.[3])?.trim() || undefined;

	if (firstNl === -1) {
		return { code: "", language, file, closed: false };
	}

	const rest = block.slice(firstNl + 1);
	const lines = rest.split("\n");
	let closingIndex = -1;
	for (let i = 0; i < lines.length; i++) {
		const raw = lines[i];
		const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
		if (isClosingFence(line, markerChar, marker.length)) {
			closingIndex = i;
			break;
		}
	}

	if (closingIndex !== -1) {
		// If anything non-whitespace follows the closing fence, this block contains more than one construct.
		for (let j = closingIndex + 1; j < lines.length; j++) {
			if (lines[j].trim().length > 0) return null;
		}
		const code = lines
			.slice(0, closingIndex)
			.map((l) => stripIndent(l.endsWith("\r") ? l.slice(0, -1) : l, indent))
			.join("\n");
		return { code, language, file, closed: true };
	}

	// Unclosed fence (still streaming): strip a single trailing newline to match hast code text extraction.
	const normalized = rest.includes("\r") ? rest.replace(/\r\n/g, "\n") : rest;
	const body = normalized.endsWith("\n") ? normalized.slice(0, -1) : normalized;
	const code = indent > 0 ? body.split("\n").map((l) => stripIndent(l, indent)).join("\n") : body;
	return { code, language, file, closed: false };
}

function isClosingFence(line: string, markerChar: string, minLen: number): boolean {
	let i = 0;
	let spaces = 0;
	while (i < line.length && line.charCodeAt(i) === 32 && spaces < 3) {
		i++;
		spaces++;
	}
	let count = 0;
	while (i < line.length && line[i] === markerChar) {
		i++;
		count++;
	}
	if (count < minLen) return false;
	while (i < line.length) {
		const c = line.charCodeAt(i);
		if (c !== 32 && c !== 9) return false;
		i++;
	}
	return true;
}

/**
 * Any character or sequence that can trigger CommonMark/GFM inline formatting, links, autolinks,
 * headings, blockquotes, tables, HTML, entities, escapes, or hard line breaks.
 *
 * Intentionally conservative: any false positive simply falls back to full Streamdown parsing,
 * while true plain paragraphs render in < 0.005ms with zero AST allocation.
 */
const PLAIN_SPECIAL_RE = /[*_~`[\]<>\\&#|@]|:\/\/|mailto:|www\.| {2}\n|\t/i;
const PLAIN_LINE_PREFIX_RE = /^(?: {4}| {0,3}[-+=]| {0,3}\d{1,9}[.)](?:[ \n]|$))/m;
const LINE_EDGE_SPACE_RE = /(?: \n|\n )/;

/**
 * Returns the plain text of a single-paragraph block guaranteed to contain no markdown, GFM,
 * autolink, entity, or HTML syntax; returns `null` if full markdown parsing is required.
 */
export function parsePlainParagraph(block: string): string | null {
	if (!block) return null;
	if (block.includes("\r") || block.includes("\t")) return null;
	// Check line prefixes BEFORE trimming so 4-space indented code blocks fall through to remark.
	if (PLAIN_LINE_PREFIX_RE.test(block)) return null;
	const trimmed = block.trim();
	if (!trimmed) return null;
	if (trimmed.includes("\n\n")) return null;
	if (PLAIN_SPECIAL_RE.test(trimmed)) return null;
	if (LINE_EDGE_SPACE_RE.test(trimmed)) return null;
	return trimmed;
}

/**
 * Whether a markdown block may contain raw HTML that requires `rehype-raw` (`parse5`).
 * Blocks without `<` cannot contain HTML tags or comments and can skip `parse5` while still
 * passing through `quietFootnotes`, `taskBoxes`, and `rehype-sanitize(CLEAN)`.
 */
export function needsRawHtml(block: string): boolean {
	return block.includes("<");
}
