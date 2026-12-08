// HTTP/1.1 tunnel parser bounds and framing regression tests (web/src/tunnel.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Channel } from "../src/ssh.ts";
import { exchange } from "../src/tunnel.ts";

function fakeChannel(response: string): Channel {
	let listener: ((data: Uint8Array) => void) | undefined;
	let resolveClosed!: (status: { exitStatus?: number }) => void;
	const closed = new Promise<{ exitStatus?: number }>((r) => (resolveClosed = r));
	return {
		onData: (fn) => {
			listener = fn;
		},
		onStderr: () => {},
		send: async () => {
			queueMicrotask(() => {
				listener?.(new TextEncoder().encode(response));
				resolveClosed({ exitStatus: 0 });
			});
		},
		close: async () => {
			resolveClosed({ exitStatus: 0 });
		},
		closed,
	};
}

const REQ = { method: "GET", path: "/", host: "127.0.0.1", headers: {} };

test("exchange rejects negative and malformed chunk sizes without looping", async () => {
	for (const raw of [
		"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n-5\r\nhello\r\n0\r\n\r\n",
		"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n+5\r\nhello\r\n0\r\n\r\n",
		"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nxyz\r\n0\r\n\r\n",
	]) {
		await assert.rejects(
			() => exchange(fakeChannel(raw), REQ, () => {}, () => {}),
			/chunk/,
		);
	}
});

test("exchange rejects invalid or negative Content-Length headers", async () => {
	for (const len of ["abc", "-10", "12.5", "1e5"]) {
		const raw = `HTTP/1.1 200 OK\r\nContent-Length: ${len}\r\n\r\nhello`;
		await assert.rejects(
			() => exchange(fakeChannel(raw), REQ, () => {}, () => {}),
			/Content-Length/,
		);
	}
});

test("exchange rejects unbounded response headers over 64 KiB", async () => {
	const raw = `HTTP/1.1 200 OK\r\nX-Pad: ${"a".repeat(70 * 1024)}`;
	await assert.rejects(
		() => exchange(fakeChannel(raw), REQ, () => {}, () => {}),
		/too large/,
	);
});
