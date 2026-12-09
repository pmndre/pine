// Plain one-line preview derived from a conversation's latest message. Pure, with no Node in it:
// the daemon and UI pages share it.

const TRAILING_ANNOTATION = /(?:^|\n\n)\[(?:your owner points at |files attached by your owner, )[^\]]+\]\s*$/;
const DETAILS_INNER = /<details\b[^>]*>((?:(?!<details\b)[\s\S])*?)<\/details>/gi;
const SUMMARY = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i;
const IMAGE_LINK = /!\[([^\]]*)\]\((?:[^()]+|\([^()]*\))*\)/g;
const LINK = /\[([^\]]*)\]\((?:[^()]+|\([^()]*\))*\)/g;
const HTML_TAG = /<[^>]+>/g;
const CONTROL_OR_BIDI = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

function foldFences(input: string): string {
	const lines = input.split(/\r?\n/);
	const segments: Array<{ fenced: boolean; text: string }> = [];
	const prose: string[] = [];
	let i = 0;
	let sawFence = false;
	while (i < lines.length) {
		const open = lines[i].match(/^[ \t]*(`{3,}|~{3,})/);
		if (open) {
			const fence = open[1];
			// Backtick info strings cannot contain backticks; avoids swallowing inline triple-backtick spans.
			if (fence[0] === "`" && lines[i].slice(open[0].length).includes("`")) {
				prose.push(lines[i]);
				i++;
				continue;
			}
			if (prose.length) {
				segments.push({ fenced: false, text: prose.join("\n") });
				prose.length = 0;
			}
			sawFence = true;
			const char = fence[0];
			const len = fence.length;
			const body: string[] = [];
			i++;
			while (i < lines.length) {
				const close = lines[i].match(/^[ \t]*(`{3,}|~{3,})[ \t]*$/);
				if (close && close[1][0] === char && close[1].length >= len) {
					i++;
					break;
				}
				body.push(lines[i]);
				i++;
			}
			segments.push({ fenced: true, text: body.join("\n") });
		} else {
			prose.push(lines[i]);
			i++;
		}
	}
	if (prose.length) segments.push({ fenced: false, text: prose.join("\n") });
	if (!sawFence) return input;
	const hasProse = segments.some((seg) => !seg.fenced && seg.text.trim().length > 0);
	return segments
		.map((seg) => (seg.fenced ? (hasProse ? " [code] " : seg.text) : seg.text))
		.join("\n");
}

/**
 * Strip markdown, HTML, submit annotations and control characters into a clean single-line
 * conversation preview capped at `max` characters.
 */
export function previewText(text: string, max = 120): string | undefined {
	if (!text || !(max > 0)) return undefined;

	let s = text;
	// 1. Strip trailing submit annotations in either order.
	while (TRAILING_ANNOTATION.test(s)) s = s.replace(TRAILING_ANNOTATION, "");

	// 2. Fold <details> blocks to their <summary> text (innermost first so nested blocks resolve).
	let prev: string;
	do {
		prev = s;
		s = s.replace(DETAILS_INNER, (_m, body: string) => {
			const sm = SUMMARY.exec(body);
			return sm ? ` ${sm[1]} ` : " ";
		});
	} while (s !== prev);

	// 3. Fenced code blocks: placeholder when prose exists outside, otherwise surface code body.
	s = foldFences(s);

	// 4. Replace markdown images and links with their alt/label text.
	s = s.replace(IMAGE_LINK, "$1").replace(LINK, "$1");

	// 5. Strip HTML tags.
	s = s.replace(HTML_TAG, " ");

	// 6. Per line, strip blockquotes, horizontal rules, headings and list markers.
	s = s
		.split(/\r?\n/)
		.map((line) => {
			let l = line.replace(/^(?:\s*>\s?)+/, "");
			if (/^\s*[-*_]{3,}\s*$/.test(l)) return "";
			l = l.replace(/^\s*#{1,6}\s+/, "");
			l = l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "");
			return l;
		})
		.join("\n");

	// 7. Strip inline code, bold, strikethrough and italic markers.
	s = s
		.replace(/`+([^`]+)`+/g, "$1")
		.replace(/\*\*([\s\S]+?)\*\*/g, "$1")
		.replace(/(?<!\w)__([\s\S]+?)__(?!\w)/g, "$1")
		.replace(/~~([\s\S]+?)~~/g, "$1")
		.replace(/\*([^\s*](?:[^*\n]*?[^\s*])?)\*/g, "$1");

	// 8. Collapse whitespace first so newlines/tabs become spaces before stripping remaining control/bidi chars.
	const cleaned = s.replace(/\s+/g, " ").replace(CONTROL_OR_BIDI, "").replace(/\s+/g, " ").trim();

	// 9. Cap length with ellipsis.
	if (!cleaned) return undefined;
	if (cleaned.length <= max) return cleaned;
	if (max === 1) return "…";
	return `${cleaned.slice(0, max - 1).trimEnd()}…`;
}
