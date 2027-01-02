import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mergePendingShareMedia, type PendingShareMedia, submitPendingShareMedia } from "../src/live-share-upload.ts";

function makeItem(id: string, name: string): PendingShareMedia {
	return {
		id,
		kind: "image",
		name,
		size: 5 * 1024 * 1024,
		previewUrl: `blob:${id}`,
		dataBase64: "iVBORw0KGgo=",
	};
}

describe("submitPendingShareMedia", () => {
	it("preserves pending attachments, surfaces the exact failure, and skips send on upload drop", async () => {
		const item = makeItem("img-1", "screenshot.png");
		let sent = false;
		const states: PendingShareMedia[][] = [];

		const outcome = await submitPendingShareMedia({
			items: [item],
			text: "look at this",
			upload: async () => {
				throw new Error("relay closed (code 1011: relay send failed)");
			},
			send: async () => {
				sent = true;
			},
			onProgress: (next) => states.push(next),
		});

		assert.equal(outcome.ok, false);
		assert.equal(sent, false);
		assert.equal(outcome.items.length, 1);
		assert.equal(outcome.items[0].previewUrl, "blob:img-1");
		assert.equal(outcome.items[0].status, "error");
		assert.match(outcome.error ?? "", /screenshot\.png/);
		assert.match(outcome.error ?? "", /1011/);
		assert.equal(states[0][0].status, "uploading");
		assert.equal(states.at(-1)?.[0].status, "error");
	});

	it("caches uploaded refs across partial failure so retry only uploads the failed item", async () => {
		const a = makeItem("img-a", "first.png");
		const b = makeItem("img-b", "second.png");
		const uploadedCalls: string[] = [];
		let failSecond = true;
		let sentPayload: { text: string; refs: string[] } | undefined;

		const firstAttempt = await submitPendingShareMedia({
			items: [a, b],
			text: "two shots",
			upload: async (item) => {
				uploadedCalls.push(item.id);
				if (item.id === "img-b" && failSecond) throw new Error("temporary drop");
				return `share:${item.id}.png`;
			},
			send: async (text, refs) => {
				sentPayload = { text, refs };
			},
		});

		assert.equal(firstAttempt.ok, false);
		assert.equal(sentPayload, undefined);
		assert.equal(firstAttempt.items[0].uploadedRef, "share:img-a.png");
		assert.equal(firstAttempt.items[0].status, "done");
		assert.equal(firstAttempt.items[1].uploadedRef, undefined);
		assert.equal(firstAttempt.items[1].status, "error");

		// Retry with preserved items: img-a is skipped and only img-b is uploaded.
		failSecond = false;
		const retry = await submitPendingShareMedia({
			items: firstAttempt.items,
			text: "two shots",
			upload: async (item) => {
				uploadedCalls.push(item.id);
				return `share:${item.id}.png`;
			},
			send: async (text, refs) => {
				sentPayload = { text, refs };
			},
		});

		assert.equal(retry.ok, true);
		assert.deepEqual(uploadedCalls, ["img-a", "img-b", "img-b"]);
		assert.deepEqual(sentPayload, { text: "two shots", refs: ["share:img-a.png", "share:img-b.png"] });
	});

	it("preserves cached refs when send fails so retrying skips re-uploading", async () => {
		const a = makeItem("img-a", "chart.png");
		let uploads = 0;
		let failSend = true;

		const failed = await submitPendingShareMedia({
			items: [a],
			text: "chart",
			upload: async () => {
				uploads++;
				return "share:chart.png";
			},
			send: async () => {
				if (failSend) throw new Error("offline");
			},
		});

		assert.equal(failed.ok, false);
		assert.equal(uploads, 1);
		assert.equal(failed.items[0].uploadedRef, "share:chart.png");
		assert.match(failed.error ?? "", /Could not send message: offline/);

		failSend = false;
		const retry = await submitPendingShareMedia({
			items: failed.items,
			text: "chart",
			upload: async () => {
				uploads++;
				return "share:chart.png";
			},
			send: async () => {},
		});

		assert.equal(retry.ok, true);
		assert.equal(uploads, 1);
	});

	it("merges updated item states back into pendingMedia without dropping newly added items", () => {
		const a = makeItem("a", "a.png");
		const b = makeItem("b", "b.png");
		const merged = mergePendingShareMedia([a, b], [{ ...a, status: "error", error: "boom" }]);
		assert.equal(merged.length, 2);
		assert.equal(merged[0].status, "error");
		assert.equal(merged[1].id, "b");
		assert.equal(merged[1].status, undefined);
	});
});
