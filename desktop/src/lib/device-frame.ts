// The drawn device frame of the Simulator tab (when no native Apple bezel is there), as data: one
// spec per device says its shape, bezel, corner radius, side keys, and cutout, and the tab draws
// only that. An apksim instance is one app in a window: no keys, no camera, no earpiece; a Wear
// profile is round. Sizes are fractions of the screen's shorter side, so the frame follows any
// screen size, including a resized apksim display.

export type FrameKeyAction = "volume_up" | "volume_down" | "lock";

export interface FrameKey {
	action: FrameKeyAction;
	label: string;
	side: "left" | "right";
	/** Top edge, as a fraction of the frame's height. */
	top: number;
	/** Length, as a fraction of the frame's height. */
	length: number;
}

export interface FrameSpec {
	/** Screen corner radius, as a fraction of the screen's shorter side (0.5 on a square screen: a round watch face, bezel and all). */
	radius: number;
	/** Bezel width, as a fraction of the room the frame has, within min and max pixels. */
	bezel: { frac: number; min: number; max: number };
	keys: FrameKey[];
	/** A punch-hole camera at the top of the screen. */
	cutout: boolean;
	/** An earpiece slit in the top bezel. */
	earpiece: boolean;
}

export interface FrameInput {
	platform?: "ios" | "android";
	/** An apksim instance: one app in a window, with nothing of a phone's hardware. */
	apksim: boolean;
	/** apksim profile ("wear", "tv", "tablet", ...), when known. */
	profile?: string;
	tablet: boolean;
	landscape: boolean;
}

export function deviceFrame(d: FrameInput): FrameSpec {
	const portraitPhone = !d.tablet && !d.landscape;
	const bezel = d.tablet ? { frac: 0.042, min: 9, max: 20 } : { frac: 0.046, min: 7, max: 14 };
	if (d.apksim) {
		if (d.profile === "wear") return { radius: 0.5, bezel: { frac: 0.05, min: 8, max: 18 }, keys: [], cutout: false, earpiece: false };
		// A TV is a panel with thin bezels and nearly square corners; the rest keep a phone or tablet outline.
		if (d.profile === "tv") return { radius: 0.01, bezel: { frac: 0.02, min: 5, max: 10 }, keys: [], cutout: false, earpiece: false };
		return { radius: d.tablet ? 0.03 : 0.08, bezel, keys: [], cutout: false, earpiece: false };
	}
	const keyH = d.tablet ? 0.06 : 0.085;
	const powerH = d.tablet ? 0.07 : 0.11;
	const keys: FrameKey[] =
		d.platform === "ios"
			? [
					{ action: "volume_up", label: "Volume Up", side: "left", top: 0.23, length: keyH },
					{ action: "volume_down", label: "Volume Down", side: "left", top: 0.33, length: keyH },
					{ action: "lock", label: "Sleep/Wake", side: "right", top: 0.29, length: powerH },
				]
			: [
					{ action: "volume_up", label: "Volume Up", side: "right", top: 0.21, length: keyH },
					{ action: "volume_down", label: "Volume Down", side: "right", top: 0.305, length: keyH },
					{ action: "lock", label: "Sleep/Wake", side: "right", top: 0.42, length: powerH },
				];
	return {
		radius: d.tablet ? 0.03 : 0.08,
		bezel,
		keys,
		// iOS draws its own Dynamic Island; Android phones get a pinhole camera.
		cutout: d.platform === "android" && portraitPhone,
		earpiece: portraitPhone,
	};
}

type Size = { width: number; height: number };

/**
 * A screen's corner radius in layout pixels, for a screen drawn `drawn` (layout pixels) big. On an
 * apksim device the corners belong to the device, not to its current size: they come from the
 * profile's own screen (`natural`, device pixels), so a display resized bigger or smaller keeps the
 * same corners instead of growing them. A round watch stays a circle.
 */
export function cornerRadius(frame: FrameSpec, drawn: { w: number; h: number }, device?: { screen?: Size; natural?: Size }): number {
	const short = Math.min(drawn.w, drawn.h);
	if (frame.radius >= 0.5) return short / 2;
	const { screen, natural } = device ?? {};
	if (!screen || !natural || screen.height <= 0) return Math.round(short * frame.radius);
	const px = Math.min(natural.width, natural.height) * frame.radius;
	return Math.round(Math.min(px * (drawn.h / screen.height), short / 2));
}
