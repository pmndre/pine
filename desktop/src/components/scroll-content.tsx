import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area";
import { cn } from "cn";

/** Fade-on-hover/scroll `ScrollArea` classes for command lists and menus; compose with a viewport `max-h-*`. */
export const SCROLL_LIST_CLASS =
	"min-w-0 *:data-[slot=scroll-area-viewport]:scroll-fade *:data-[slot=scroll-area-scrollbar]:pointer-events-none *:data-[slot=scroll-area-scrollbar]:opacity-0 *:data-[slot=scroll-area-scrollbar]:transition-opacity *:data-[slot=scroll-area-scrollbar]:data-hovering:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-hovering:opacity-100 *:data-[slot=scroll-area-scrollbar]:data-scrolling:pointer-events-auto *:data-[slot=scroll-area-scrollbar]:data-scrolling:opacity-100";

/**
 * The content container inside a stock `ScrollArea`: Base UI's `ScrollAreaPrimitive.Viewport` only
 * observes its own box, so content that shrinks or grows inside a fixed-height viewport leaves
 * `[data-slot=scroll-area-scrollbar]` and `scroll-fade` stale until a scroll or resize.
 * `ScrollAreaPrimitive.Content` observes the content box instead, and clearing its default inline
 * `minWidth: "fit-content"` in favour of `min-w-0` keeps flex truncation intact in vertical
 * scroll areas (pass `min-w-fit` where horizontal scrolling is wanted).
 */
export function ScrollContent({ className, style, ...props }: ScrollAreaPrimitive.Content.Props) {
	return (
		<ScrollAreaPrimitive.Content
			data-slot="scroll-area-content"
			className={typeof className === "function" ? (state) => cn("min-w-0", className(state)) : cn("min-w-0", className)}
			style={typeof style === "function" ? (state) => ({ minWidth: undefined, ...style(state) }) : { minWidth: undefined, ...style }}
			{...props}
		/>
	);
}
