import { SendIcon, XIcon } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { basenameOf, type PendingPin } from "./types.ts";

export const PendingPinPopover = memo(function PendingPinPopover({
	pendingPin,
	allowSend = true,
	saving = false,
	error,
	onCancel,
	onSave,
}: {
	pendingPin: PendingPin;
	allowSend?: boolean;
	saving?: boolean;
	error?: string | null;
	onCancel: () => void;
	onSave: (note: string, sendNow: boolean) => void;
}) {
	// Isolated locally so typing a pin note never re-renders the canvas, toolbar, or inspector.
	const [draft, setDraft] = useState("");
	useEffect(() => setDraft(""), [pendingPin]);

	const trimmed = draft.trim();

	return (
		<div data-slot="design-pending-pin" className="absolute top-3 left-1/2 z-30 flex max-h-[calc(100%-1.5rem)] w-80 max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-col gap-1.5 overflow-y-auto rounded-xl border border-line bg-popover p-3 shadow-lg">
			<div className="flex shrink-0 items-center justify-between gap-2">
				<span className="truncate font-mono text-xs font-medium text-foreground">
					Pin on {basenameOf(pendingPin.file)} · &lt;{pendingPin.selection.tag}&gt;
				</span>
				<Button variant="ghost" size="icon-xs" aria-label="Cancel pin" onClick={onCancel}>
					<XIcon />
				</Button>
			</div>
			<Textarea
				autoFocus
				aria-label="Pin note"
				value={draft}
				onChange={(e) => setDraft(e.target.value)}
				placeholder="What should change here?"
				rows={2}
				className="max-h-40 min-h-14 resize-none overflow-y-auto"
				onKeyDown={(e) => {
					if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
						e.preventDefault();
						if (trimmed && !saving) onSave(trimmed, allowSend);
					} else if (e.key === "Escape") {
						e.preventDefault();
						e.stopPropagation();
						onCancel();
					}
				}}
			/>
			{error ? <p className="text-[11px] text-destructive">{error}</p> : null}
			<div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
				<Button size="xs" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button>
				<Button
					size="xs"
					variant={allowSend ? "outline" : "default"}
					disabled={!trimmed || saving}
					onClick={() => trimmed && onSave(trimmed, false)}
				>
					{saving ? "Saving…" : "Pin"}
				</Button>
				{allowSend ? (
					<Button size="xs" data-action="send" disabled={!trimmed || saving} onClick={() => trimmed && onSave(trimmed, true)}>
						<SendIcon data-icon="inline-start" />
						Pin & send
					</Button>
				) : null}
			</div>
		</div>
	);
});
