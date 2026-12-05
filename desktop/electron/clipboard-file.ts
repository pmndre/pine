// OS clipboard entries for copying a local file reference (like ⌘C in Finder / Ctrl+C in Explorer),
// using Electron's `electron application/osclipboard;format="..."` ClipboardItem MIME types.
import { pathToFileURL } from "node:url";

const OS_CLIPBOARD = (format: string) => `electron application/osclipboard;format="${format}"`;

const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

function utf16leNull(text: string): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(new ArrayBuffer((text.length + 1) * 2));
	const view = new DataView(out.buffer);
	for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), true);
	return out;
}

function posixFileUrl(filePath: string): string {
	if (process.platform !== "win32") return pathToFileURL(filePath).href;
	// Fallback when unit tests exercise macOS/Linux formatting on a Windows host.
	const u = new URL("file:///");
	u.pathname = filePath.replace(/%/g, "%25").replace(/#/g, "%23").replace(/\?/g, "%3F").replace(/\\/g, "%5C");
	return u.href;
}

/**
 * Formats a local file path for Electron's `clipboard.write([new ClipboardItem(...)])`:
 * - macOS: `public.file-url` (UTF-8 `file://` URL)
 * - Windows: `FileNameW` (NUL-terminated UTF-16LE path)
 * - Linux / other POSIX: `text/uri-list` and `x-special/gnome-copied-files`
 */
export function fileClipboardEntries(platform: NodeJS.Platform, filePath: string): Record<string, Uint8Array<ArrayBuffer>> {
	if (platform === "win32") {
		return { [OS_CLIPBOARD("FileNameW")]: utf16leNull(filePath) };
	}
	const url = posixFileUrl(filePath);
	if (platform === "darwin") {
		return { [OS_CLIPBOARD("public.file-url")]: utf8(url) };
	}
	return {
		[OS_CLIPBOARD("text/uri-list")]: utf8(`${url}\r\n`),
		[OS_CLIPBOARD("x-special/gnome-copied-files")]: utf8(`copy\n${url}`),
	};
}
