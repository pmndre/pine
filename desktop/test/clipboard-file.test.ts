// Pure-Node tests for OS file-reference clipboard entries (desktop/electron/clipboard-file.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileClipboardEntries } from "../electron/clipboard-file.ts";

const decodeUtf8 = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

test("fileClipboardEntries formats macOS public.file-url with percent-encoded file URL", () => {
	const entries = fileClipboardEntries("darwin", "/Users/alice/my clip #1.mp4");
	assert.deepEqual(Object.keys(entries), ['electron application/osclipboard;format="public.file-url"']);
	assert.equal(decodeUtf8(entries['electron application/osclipboard;format="public.file-url"']), "file:///Users/alice/my%20clip%20%231.mp4");
});

test("fileClipboardEntries formats Windows FileNameW as NUL-terminated UTF-16LE", () => {
	const filePath = "C:\\Users\\alice\\café clip.mp4";
	const entries = fileClipboardEntries("win32", filePath);
	assert.deepEqual(Object.keys(entries), ['electron application/osclipboard;format="FileNameW"']);
	const bytes = entries['electron application/osclipboard;format="FileNameW"'];
	assert.equal(bytes.byteLength, (filePath.length + 1) * 2);
	assert.equal(bytes[bytes.byteLength - 2], 0);
	assert.equal(bytes[bytes.byteLength - 1], 0);
	assert.equal(Buffer.from(bytes).toString("utf16le"), `${filePath}\0`);
});

test("fileClipboardEntries formats Linux text/uri-list and x-special/gnome-copied-files", () => {
	const entries = fileClipboardEntries("linux", "/home/alice/my tone.wav");
	assert.deepEqual(Object.keys(entries), [
		'electron application/osclipboard;format="text/uri-list"',
		'electron application/osclipboard;format="x-special/gnome-copied-files"',
	]);
	assert.equal(decodeUtf8(entries['electron application/osclipboard;format="text/uri-list"']), "file:///home/alice/my%20tone.wav\r\n");
	assert.equal(decodeUtf8(entries['electron application/osclipboard;format="x-special/gnome-copied-files"']), "copy\nfile:///home/alice/my%20tone.wav");
});
