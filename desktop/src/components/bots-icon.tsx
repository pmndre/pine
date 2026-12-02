import { createLucideIcon } from "lucide-react";

/**
 * "All agents": lucide's bot scaled by 0.75 without its ears, in front on the left, and a second head behind it to the
 * right that shows only its right part, laid out as lucide's `users`. Drawn like any lucide icon (24 viewBox, stroke 2,
 * round caps and joins), so it sizes and colours as they do.
 */
export const BotsIcon = createLucideIcon("bots", [
	["path", { d: "M8 9V6H5", key: "antenna" }],
	["rect", { x: "2", y: "9", width: "12", height: "9", rx: "1.5", key: "head" }],
	["path", { d: "M5.75 12.75v1.5", key: "left-eye" }],
	["path", { d: "M10.25 12.75v1.5", key: "right-eye" }],
	["path", { d: "M18 9h2.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H18", key: "back-head" }],
	["path", { d: "M18.25 12.75v1.5", key: "back-eye" }],
]);
