import type { ComponentProps, ComponentType } from "react";
import { StarIcon, XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Pulse } from "@/components/pulse";
import { cn } from "@/lib/utils";
import { type Standing, STANDING_WORD } from "../standing.ts";

/**
 * What a side-bar line or a tab calls for, as every one draws it: one round mark in the same square box for every
 * state, centred, so that marks line up in any column. Where the owner is needed, a red disc: `!` where they are
 * waited for, a cross where the last run failed. Where an agent works, the pulse; where something is new, a dot.
 * Nothing when it calls for nothing.
 */
export function StatusMark({ standing, className, ...props }: { standing?: Standing } & ComponentProps<"span">) {
	if (!standing) return null;
	return (
		<span data-slot="status-mark" data-standing={standing} className={cn("grid size-4 shrink-0 place-items-center", className)} {...props}>
			{standing === "waits" ? <Badge variant="destructive" aria-label={STANDING_WORD.waits} className="size-4 p-0">!</Badge>
				: standing === "failed" ? <Badge variant="destructive" aria-label={STANDING_WORD.failed} className="size-4 p-0"><XIcon /></Badge>
				: standing === "working" ? <Pulse label={STANDING_WORD.working} />
				: <Badge aria-label={STANDING_WORD.unread} className="size-2 p-0" />}
		</span>
	);
}

/**
 * An icon with optional corner marks so a row or folder always keeps its own icon: a pinned star in superscript
 * (top-right) and its standing in subscript (bottom-right).
 */
export function MarkedIcon({
	icon: Icon,
	pinned,
	standing,
	className,
	...props
}: {
	icon: ComponentType<{ className?: string }>;
	pinned?: boolean;
	standing?: Standing;
} & ComponentProps<"span">) {
	const urgent = standing === "waits" || standing === "failed";
	return (
		<span
			data-slot="marked-icon"
			data-pinned={pinned || undefined}
			data-standing={standing}
			className={cn("relative grid size-4 shrink-0 place-items-center [&>svg]:size-4 [&>svg]:shrink-0", className)}
			{...props}
		>
			<Icon className="text-faint" />
			{pinned ? (
				<span data-slot="pin-mark" aria-hidden className="pointer-events-none absolute -top-1 -right-1 grid size-2 place-items-center">
					<StarIcon className="size-2! fill-current text-warn" />
				</span>
			) : null}
			{standing ? (
				<span
					data-slot="status-mark"
					data-standing={standing}
					className={cn(
						"pointer-events-none absolute grid place-items-center",
						urgent ? "-right-1 -bottom-1 size-2.5" : "-right-0.5 -bottom-0.5 size-1.5",
					)}
				>
					{standing === "waits" ? (
						<Badge variant="destructive" aria-label={STANDING_WORD.waits} className="size-2.5 bg-destructive! p-0 text-[8px] leading-none font-bold text-background">!</Badge>
					) : standing === "failed" ? (
						<Badge variant="destructive" aria-label={STANDING_WORD.failed} className="size-2.5 bg-destructive! p-0 text-background"><XIcon className="size-2! stroke-[3]" /></Badge>
					) : standing === "working" ? (
						<Pulse label={STANDING_WORD.working} className="size-1.5" />
					) : (
						<Badge aria-label={STANDING_WORD.unread} className="size-1.5 p-0" />
					)}
				</span>
			) : null}
		</span>
	);
}
