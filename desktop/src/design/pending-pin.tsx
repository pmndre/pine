import { SendIcon, XIcon } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { basenameOf, type PendingPin } from "./types.ts";

export const PendingPinPopover = memo(function PendingPinPopover({
	pendingPin,
	onCancel,
	onSave,
}: {
	pendingPin: PendingPin;
	onCancel: () => void;
	onSave: (note: string, sendNow: boolean) => void;
}) {
	// Isolated locally so typing a pin note never re-renders the canvas, toolbar, or inspector.
	const [draft, setDraft] = useState("");
	useEffect(() => setDraft(""), [pendingPin]);

	const trimmed = draft.trim();

	return (
		<div className="absolute top-3 left-1/2 z-30 w-80 max-w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-xl border border-line bg-popover p-3 shadow-lg">
			<div className="mb-1.5 flex items-center justify-between gap-2">
				<span className="truncate font-mono text-xs font-medium text-foreground">
					Pin on {basenameOf(pendingPin.file)} · &lt;{pendingPin.selection.tag}&gt;
				</span>
				<Button variant="ghost" size="icon-xs" aria-label="Cancel pin" onClick={onCancel}>
					<XIcon />
				</Button>
			</div>
			<Textarea
				autoFocus
				value={draft}
				onChange={(e) => setDraft(e.target.value)}
				placeholder="What should change here?"
				rows={2}
				className="min-h-14 resize-none text-xs"
				onKeyDown={(e) => {
					if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
						e.preventDefault();
						if (trimmed) onSave(trimmed, true);
					} else if (e.key === "Escape") {
						onCancel();
					}
				}}
			/>
			<div className="mt-2 flex items-center justify-end gap-1.5">
				<Button size="xs" variant="ghost" onClick={onCancel}>Cancel</Button>
				<Button size="xs" variant="outline" disabled={!trimmed} onClick={() => trimmed && onSave(trimmed, false)}>Pin</Button>
				<Button size="xs" disabled={!trimmed} onClick={() => trimmed && onSave(trimmed, true)}>
					<SendIcon data-icon="inline-start" />
					Pin & send
				</Button>
			</div>
		</div>
	);
});
