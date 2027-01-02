// Pure submission helper for shared-room media attachments (`LiveShareComposer` and `GuestConversation`).
// Uploads queued attachments sequentially, caches host-assigned `share:<file>` refs per item so
// retries never re-upload already-transferred files, and preserves attachments + draft on failure.

export type PendingShareMediaStatus = "done" | "uploading" | "error";

export interface PendingShareMedia {
	id: string;
	kind: "image" | "video";
	name: string;
	size: number;
	previewUrl: string;
	dataBase64: string;
	uploadedRef?: string;
	status?: PendingShareMediaStatus;
	error?: string;
}

export interface SubmitShareMediaOutcome {
	ok: boolean;
	items: PendingShareMedia[];
	uploadedRefs: string[];
	error?: string;
}

function errorMessage(err: unknown): string {
	if (err instanceof Error) return err.message || "unknown error";
	return String(err || "unknown error");
}

/** Merge updated item statuses/refs back into current composer `pendingMedia` list by `id`. */
export function mergePendingShareMedia(
	prev: readonly PendingShareMedia[],
	updated: readonly PendingShareMedia[],
): PendingShareMedia[] {
	const byId = new Map(updated.map((item) => [item.id, item]));
	return prev.map((item) => byId.get(item.id) ?? item);
}

/**
 * Upload all pending media items lacking `uploadedRef`, then post the message with all refs.
 * On any upload or send failure, preserves every item (including cached `uploadedRef`s for items
 * that already succeeded) so the user can retry without re-attaching files.
 */
export async function submitPendingShareMedia(opts: {
	items: readonly PendingShareMedia[];
	text: string;
	upload: (item: PendingShareMedia) => Promise<string | undefined>;
	send: (text: string, mediaRefs: string[]) => Promise<void>;
	onProgress?: (items: PendingShareMedia[]) => void;
}): Promise<SubmitShareMediaOutcome> {
	const current: PendingShareMedia[] = opts.items.map((item) =>
		item.uploadedRef
			? { ...item, status: "done", error: undefined }
			: { ...item, status: "uploading", error: undefined },
	);
	opts.onProgress?.([...current]);

	const uploadedRefs: string[] = [];
	for (let i = 0; i < current.length; i++) {
		const item = current[i];
		if (item.uploadedRef) {
			uploadedRefs.push(item.uploadedRef);
			continue;
		}
		try {
			const ref = await opts.upload(item);
			if (!ref) throw new Error("host did not return a media reference");
			current[i] = { ...item, uploadedRef: ref, status: "done", error: undefined };
			uploadedRefs.push(ref);
			opts.onProgress?.([...current]);
		} catch (err) {
			const msg = errorMessage(err);
			current[i] = { ...item, status: "error", error: msg };
			for (let j = i + 1; j < current.length; j++) {
				if (current[j].status === "uploading") {
					current[j] = { ...current[j], status: "done", error: undefined };
				}
			}
			opts.onProgress?.([...current]);
			return {
				ok: false,
				items: current,
				uploadedRefs,
				error: `Could not attach ${item.name}: ${msg}`,
			};
		}
	}

	try {
		await opts.send(opts.text, uploadedRefs);
		return { ok: true, items: current, uploadedRefs };
	} catch (err) {
		const msg = errorMessage(err);
		return {
			ok: false,
			items: current,
			uploadedRefs,
			error: `Could not send message: ${msg}`,
		};
	}
}
