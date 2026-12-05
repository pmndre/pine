// Right-click menu for pictures, videos and sounds in conversations and side panels:
// "Copy Image" (pictures), "Copy Video" / "Copy Audio" (desktop file-reference copy) and
// "Show in Finder / Explorer / Files" (when backed by a local file on disk).
import type React from "react";
import { contextMenu, type MenuEntry } from "@/components/page-menu";
import { api } from "./api.ts";
import { bridge, MEDIA_BASE } from "./bridge.ts";
import { SHOW_IN } from "./FileActions.tsx";
import { copyImagePng, mediaPathOf } from "./image-copy.ts";
import { store } from "./model.ts";

export type MediaMenuKind = "image" | "video" | "audio";

export async function mediaMenu(kind: MediaMenuKind, src: string, element?: HTMLImageElement): Promise<void> {
	const mediaPath = store.local && !store.remote ? mediaPathOf(src, MEDIA_BASE) : undefined;
	const file = mediaPath ? await api.mediaPath(mediaPath) : undefined;
	const items: MenuEntry[] = [];
	if (kind === "image") items.push({ id: "copy", label: "Copy Image" });
	else if (file && bridge.copyFile) items.push({ id: "copy-file", label: kind === "video" ? "Copy Video" : "Copy Audio" });
	if (file) items.push({ id: "reveal", label: SHOW_IN[store.platform] ?? SHOW_IN.darwin });
	if (!items.length) return;
	const picked = await contextMenu(items);
	if (picked === "copy") {
		try {
			await copyImagePng(src, {
				mediaBase: MEDIA_BASE,
				fetchMedia: api.mediaBytes,
				element,
				copyViaBridge: bridge.copyImage,
			});
			store.flash("Copied the image.");
		} catch {
			store.flash("Could not copy the image.", "warn");
		}
	} else if (picked === "copy-file" && file && bridge.copyFile) {
		try {
			await bridge.copyFile(file);
			store.flash(kind === "video" ? "Copied the video." : "Copied the audio.");
		} catch {
			store.flash(kind === "video" ? "Could not copy the video." : "Could not copy the audio.", "warn");
		}
	} else if (picked === "reveal" && file) {
		void bridge.reveal(file);
	}
}

export const onMediaContextMenu =
	(kind: MediaMenuKind, src: string) =>
	(e: React.MouseEvent<HTMLElement>) => {
		const canReveal = store.local && !store.remote && Boolean(mediaPathOf(src, MEDIA_BASE));
		if (kind !== "image" && !canReveal) return;
		e.preventDefault();
		e.stopPropagation();
		void mediaMenu(kind, src, e.currentTarget instanceof HTMLImageElement ? e.currentTarget : undefined);
	};
