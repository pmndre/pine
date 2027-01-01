// A TV remote for Android TV apps in the Simulator tab: TV apps are driven by D-pad focus, not
// touch. Each key sends a `button` op (dpad_*, menu, back, play_pause, rewind, fast_forward), which
// mcp/simulator-apksim.ts and mcp/simulator-android.ts turn into Android key events. No Home: an
// apksim instance has no launcher to go to. The arrow keys and Enter on a focused screen do the same.
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, FastForwardIcon, MenuIcon, PlayIcon, RewindIcon, UndoIcon } from "lucide-react";
import type { ReactNode } from "react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type RemoteKey = "dpad_up" | "dpad_down" | "dpad_left" | "dpad_right" | "dpad_center" | "back" | "menu" | "play_pause" | "rewind" | "fast_forward";

function Key({ label, kbd, className, onPress, children }: { label: string; kbd?: string; className?: string; onPress: () => void; children: ReactNode }) {
	return (
		<HoverTooltip>
			<TooltipTrigger
				render={
					<Button variant="ghost" size="icon-sm" aria-label={label} className={cn("rounded-full", className)} onClick={onPress}>
						{children}
					</Button>
				}
			/>
			<TooltipContent side="left">
				{label}
				{kbd ? <Kbd>{kbd}</Kbd> : null}
			</TooltipContent>
		</HoverTooltip>
	);
}

export function SimulatorRemote({ onKey, className }: { onKey: (key: RemoteKey) => void; className?: string }) {
	return (
		<div
			data-slot="simulator-remote"
			role="group"
			aria-label="TV remote"
			className={cn("flex w-28 flex-col items-center gap-3 rounded-[2rem] border border-line-soft bg-card px-2 py-4 shadow-md select-none", className)}
		>
			{/* D-pad: four arrows around OK, as on an Android TV remote. Centred with auto margins, not
			    translate: a Button nudges itself down with translate-y while pressed, which would undo it. */}
			<div className="relative size-24 rounded-full bg-muted/60">
				<Key label="Up" kbd="↑" className="absolute inset-x-0 top-0.5 mx-auto" onPress={() => onKey("dpad_up")}>
					<ChevronUpIcon />
				</Key>
				<Key label="Down" kbd="↓" className="absolute inset-x-0 bottom-0.5 mx-auto" onPress={() => onKey("dpad_down")}>
					<ChevronDownIcon />
				</Key>
				<Key label="Left" kbd="←" className="absolute inset-y-0 left-0.5 my-auto" onPress={() => onKey("dpad_left")}>
					<ChevronLeftIcon />
				</Key>
				<Key label="Right" kbd="→" className="absolute inset-y-0 right-0.5 my-auto" onPress={() => onKey("dpad_right")}>
					<ChevronRightIcon />
				</Key>
				<HoverTooltip>
					<TooltipTrigger
						render={
							<Button
								variant="secondary"
								aria-label="OK"
								className="absolute inset-0 m-auto size-10 rounded-full text-xs font-medium"
								onClick={() => onKey("dpad_center")}
							>
								OK
							</Button>
						}
					/>
					<TooltipContent side="left">Select</TooltipContent>
				</HoverTooltip>
			</div>
			<div className="flex gap-2">
				<Key label="Back" onPress={() => onKey("back")}>
					<UndoIcon />
				</Key>
				<Key label="Menu" onPress={() => onKey("menu")}>
					<MenuIcon />
				</Key>
			</div>
			<div className="flex gap-0.5">
				<Key label="Rewind" onPress={() => onKey("rewind")}>
					<RewindIcon />
				</Key>
				<Key label="Play / pause" onPress={() => onKey("play_pause")}>
					<PlayIcon />
				</Key>
				<Key label="Fast forward" onPress={() => onKey("fast_forward")}>
					<FastForwardIcon />
				</Key>
			</div>
		</div>
	);
}
