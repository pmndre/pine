import { CrosshairIcon, MapPinIcon, XIcon } from "lucide-react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@/components/ui/attachment";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { SentDesignPin, SentDesignSelection } from "../../../src/design.ts";

function snippet(text: string | undefined, max = 80): string {
	const line = (text ?? "").replace(/\s+/g, " ").trim();
	return line.length > max ? `${line.slice(0, max).trimEnd()}…` : line;
}

export function designLocation(target: { file: string; lines?: { start: number; end: number }; source?: "canvas" | "browser" }): string {
	return target.source === "browser" ? (target.file || "browser") : `${target.file}${target.lines ? `:${target.lines.start}` : ""}`;
}

export function DesignSelectionChip({
	selection,
	tooltip,
	onOpen,
	onRemove,
	className,
}: {
	selection: SentDesignSelection;
	tooltip?: string;
	onOpen?: () => void;
	onRemove?: () => void;
	className?: string;
}) {
	const label = `<${selection.tag}>${selection.id ? `#${selection.id}` : ""}`;
	const text = snippet(selection.text);
	const tip = tooltip ?? (text ? `${selection.selector} — “${text}”` : selection.selector);
	return (
		<Attachment size="sm" data-design-chip="selection" className={cn("max-w-72 min-w-0", className)}>
			<HoverTooltip>
				<TooltipTrigger
					render={
						onOpen ? (
							<AttachmentTrigger
								onMouseDown={(e) => e.preventDefault()}
								onClick={onOpen}
								aria-label={`Jump to ${label} (${selection.selector})`}
							/>
						) : (
							<span className="absolute inset-0 z-10" />
						)
					}
				/>
				<TooltipContent>{tip}</TooltipContent>
			</HoverTooltip>
			<AttachmentMedia><CrosshairIcon /></AttachmentMedia>
			<AttachmentContent>
				<AttachmentTitle>{label}</AttachmentTitle>
				<AttachmentDescription>{designLocation(selection)}</AttachmentDescription>
			</AttachmentContent>
			{onRemove ? (
				<AttachmentActions>
					<HoverTooltip>
						<TooltipTrigger render={<AttachmentAction onClick={onRemove} aria-label="Clear selected element" />}><XIcon /></TooltipTrigger>
						<TooltipContent>Clear selection</TooltipContent>
					</HoverTooltip>
				</AttachmentActions>
			) : null}
		</Attachment>
	);
}

export function DesignPinChip({
	pin,
	index,
	showNote,
	onOpen,
	onRemove,
	className,
}: {
	pin: SentDesignPin;
	index?: number;
	showNote?: boolean;
	onOpen?: () => void;
	onRemove?: () => void;
	className?: string;
}) {
	const prefix = index ? `#${index} ` : "";
	const text = snippet(pin.text);
	const note = pin.note.trim();
	return (
		<Attachment size="sm" data-design-chip="pin" data-pin={index} className={cn("max-w-72 min-w-0", className)}>
			<HoverTooltip>
				<TooltipTrigger
					render={
						onOpen ? (
							<AttachmentTrigger
								onMouseDown={(e) => e.preventDefault()}
								onClick={onOpen}
								aria-label={index ? `Jump to annotation #${index}` : `Jump to annotated <${pin.tag}>`}
							/>
						) : (
							<span className="absolute inset-0 z-10" />
						)
					}
				/>
				<TooltipContent>
					{prefix}
					{pin.selector}
					{showNote && note ? `: ${note}` : text ? ` — “${text}”` : ""}
				</TooltipContent>
			</HoverTooltip>
			<AttachmentMedia><MapPinIcon /></AttachmentMedia>
			<AttachmentContent>
				<AttachmentTitle>
					{prefix}&lt;{pin.tag}&gt;{showNote && note ? ` · ${note}` : ""}
				</AttachmentTitle>
				<AttachmentDescription>{designLocation(pin)}</AttachmentDescription>
			</AttachmentContent>
			{onRemove ? (
				<AttachmentActions>
					<HoverTooltip>
						<TooltipTrigger render={<AttachmentAction onClick={onRemove} aria-label={index ? `Remove annotation #${index}` : "Remove annotation"} />}><XIcon /></TooltipTrigger>
						<TooltipContent>{index ? `Remove annotation #${index}` : "Remove annotation"}</TooltipContent>
					</HoverTooltip>
				</AttachmentActions>
			) : null}
		</Attachment>
	);
}
