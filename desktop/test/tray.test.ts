// Pure unit tests for Linux/Windows system tray lifecycle, icon PNG rendering, menu, and badge updates.
import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import {
	DEFAULT_BADGE_COLOR,
	encodePngRgba,
	parseHexColor,
	renderTrayIconPng,
	renderTrayIconRgba,
	shouldShowTray,
	staysOpenWithoutWindows,
	supportsTray,
	TrayController,
	trayIconSizes,
	trayMenuTemplate,
	trayTooltip,
	type NativeTrayLike,
	type TrayMenuItem,
} from "../electron/tray.ts";

class FakeTray implements NativeTrayLike<string, TrayMenuItem[]> {
	image: string;
	images: string[] = [];
	tooltips: string[] = [];
	menus: Array<TrayMenuItem[] | null> = [];
	destroyed = false;
	private clickListeners: Array<() => void> = [];

	constructor(image: string) {
		this.image = image;
		this.images.push(image);
	}

	on(event: "click", listener: () => void): this {
		if (event === "click") this.clickListeners.push(listener);
		return this;
	}

	setImage(image: string): void {
		this.image = image;
		this.images.push(image);
	}

	setToolTip(toolTip: string): void {
		this.tooltips.push(toolTip);
	}

	setContextMenu(menu: TrayMenuItem[] | null): void {
		this.menus.push(menu);
	}

	destroy(): void {
		this.destroyed = true;
	}

	isDestroyed(): boolean {
		return this.destroyed;
	}

	click(): void {
		for (const fn of [...this.clickListeners]) fn();
	}
}

test("platform and window-all-closed lifecycle helpers", () => {
	assert.equal(supportsTray("linux"), true);
	assert.equal(supportsTray("win32"), true);
	assert.equal(supportsTray("darwin"), false);

	assert.equal(shouldShowTray("linux", true, false), true);
	assert.equal(shouldShowTray("win32", true, false), true);
	assert.equal(shouldShowTray("linux", false, false), false);
	assert.equal(shouldShowTray("win32", false, false), false);
	assert.equal(shouldShowTray("linux", true, true), false, "headless test runs skip the OS tray");
	assert.equal(shouldShowTray("darwin", true, false), false, "macOS uses the Dock");

	assert.equal(staysOpenWithoutWindows("darwin", false), true);
	assert.equal(staysOpenWithoutWindows("linux", false), false);
	assert.equal(staysOpenWithoutWindows("win32", false), false);
	assert.equal(staysOpenWithoutWindows("linux", true), true);
	assert.equal(staysOpenWithoutWindows("win32", true), true);
});

test("trayIconSizes and trayTooltip produce platform-appropriate values", () => {
	assert.deepEqual(trayIconSizes("win32"), [
		{ scaleFactor: 1, size: 16 },
		{ scaleFactor: 1.5, size: 24 },
		{ scaleFactor: 2, size: 32 },
	]);
	assert.deepEqual(trayIconSizes("linux"), [
		{ scaleFactor: 1, size: 22 },
		{ scaleFactor: 2, size: 44 },
	]);

	assert.equal(trayTooltip(0), "Pine");
	assert.equal(trayTooltip(-2), "Pine");
	assert.equal(trayTooltip(Number.NaN), "Pine");
	assert.equal(trayTooltip(1), "Pine — 1 waiting for you");
	assert.equal(trayTooltip(4), "Pine — 4 waiting for you");
});

test("trayMenuTemplate builds Open Pine, New Window, Add a Device…, separator, and Quit", () => {
	const called: string[] = [];
	const items = trayMenuTemplate({
		open: () => called.push("open"),
		newWindow: () => called.push("newWindow"),
		addDevice: () => called.push("addDevice"),
		quit: () => called.push("quit"),
	});
	assert.deepEqual(
		items.map((item) => ("type" in item ? item.type : item.label)),
		["Open Pine", "New Window", "Add a Device…", "separator", "Quit"],
	);
	for (const item of items) if ("click" in item) item.click();
	assert.deepEqual(called, ["open", "newWindow", "addDevice", "quit"]);
});

test("renderTrayIconPng encodes valid RGBA PNGs and distinguishes badged icons", () => {
	assert.deepEqual(parseHexColor("#ff3366"), [0xff, 0x33, 0x66]);
	assert.deepEqual(parseHexColor("not-a-color"), parseHexColor(DEFAULT_BADGE_COLOR));

	const size = 22;
	const plainRgba = renderTrayIconRgba({ size, badge: false });
	const badgedRgba = renderTrayIconRgba({ size, badge: true, badgeColor: "#ff2244" });
	assert.equal(plainRgba.length, size * size * 4);
	assert.equal(badgedRgba.length, size * size * 4);

	// Outer corner (0, 0) stays transparent; center of the P mark is dark and opaque.
	assert.equal(plainRgba[3], 0, "top-left corner is transparent");
	const centerIdx = (Math.floor(size / 2) * size + Math.floor(size / 2)) * 4;
	assert.equal(plainRgba[centerIdx + 3], 255, "center pixel is opaque");
	assert.ok(plainRgba[centerIdx] < 40 && plainRgba[centerIdx + 1] < 40 && plainRgba[centerIdx + 2] < 40, "center pixel belongs to the dark P mark");

	// Bottom-right badge dot pixel reflects the requested badge color only when badged.
	const dotX = Math.floor(0.77 * size);
	const dotY = Math.floor(0.77 * size);
	const dotIdx = (dotY * size + dotX) * 4;
	assert.ok(badgedRgba[dotIdx] > 230 && badgedRgba[dotIdx + 1] < 60 && badgedRgba[dotIdx + 2] < 90 && badgedRgba[dotIdx + 3] === 255, "badge dot uses requested color");
	assert.notDeepEqual(Array.from(plainRgba.subarray(dotIdx, dotIdx + 4)), Array.from(badgedRgba.subarray(dotIdx, dotIdx + 4)));

	// PNG encoding round-trips dimensions and raw scanlines cleanly.
	const png = renderTrayIconPng({ size, badge: true, badgeColor: "#ff2244" });
	assert.deepEqual(Array.from(png.subarray(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	assert.equal(png.subarray(12, 16).toString("ascii"), "IHDR");
	assert.equal(png.readUInt32BE(16), size);
	assert.equal(png.readUInt32BE(20), size);
	assert.equal(png[24], 8);
	assert.equal(png[25], 6);

	// Locate IDAT and verify decoded scanlines match the rendered RGBA buffer.
	const idatPos = png.indexOf(Buffer.from("IDAT", "ascii"));
	assert.ok(idatPos > 0);
	const idatLen = png.readUInt32BE(idatPos - 4);
	const raw = inflateSync(png.subarray(idatPos + 4, idatPos + 4 + idatLen));
	assert.equal(raw.length, (size * 4 + 1) * size);
	assert.deepEqual(Array.from(raw.subarray(1, 1 + size * 4)), Array.from(badgedRgba.subarray(0, size * 4)));
	assert.throws(() => encodePngRgba(4, 4, new Uint8Array(3)));
});

test("TrayController manages lifecycle, menu, click, and badge caching on Linux and Windows", () => {
	const created: FakeTray[] = [];
	const builtImages: string[] = [];
	const actions: string[] = [];

	const controller = new TrayController<string, TrayMenuItem[]>({
		platform: "linux",
		headless: false,
		createTray: (image) => {
			const t = new FakeTray(image);
			created.push(t);
			return t;
		},
		createImage: (hasBadge, color) => {
			const img = `${hasBadge ? "badged" : "plain"}:${color}`;
			builtImages.push(img);
			return img;
		},
		buildMenu: (template) => template,
		actions: {
			open: () => actions.push("open"),
			newWindow: () => actions.push("newWindow"),
			addDevice: () => actions.push("addDevice"),
			quit: () => actions.push("quit"),
		},
	});

	// With keepRunning off, no tray is created; badge updates are remembered for later.
	assert.equal(controller.sync(false), false);
	assert.equal(controller.active, false);
	assert.equal(created.length, 0);
	controller.setBadge(2, "#e05577");
	assert.equal(builtImages.length, 0);

	// Turning keepRunning on creates the tray with the remembered badge and menu.
	assert.equal(controller.sync(true), true);
	assert.equal(controller.active, true);
	assert.equal(created.length, 1);
	const first = created[0];
	assert.equal(first.image, "badged:#e05577");
	assert.deepEqual(first.tooltips, ["Pine — 2 waiting for you"]);
	assert.equal(first.menus.length, 1);

	// Clicking the tray opens Pine; menu items trigger every action.
	first.click();
	for (const item of first.menus[0] ?? []) if ("click" in item) item.click();
	assert.deepEqual(actions, ["open", "open", "newWindow", "addDevice", "quit"]);

	// Increasing count (2 -> 5) updates tooltip without rebuilding the icon or menu.
	controller.setBadge(5, "#e05577");
	assert.equal(builtImages.length, 1);
	assert.equal(first.images.length, 1);
	assert.equal(first.menus.length, 1);
	assert.deepEqual(first.tooltips, ["Pine — 2 waiting for you", "Pine — 5 waiting for you"]);

	// Repeating the same count and color is a no-op.
	controller.setBadge(5, "#e05577");
	assert.equal(first.tooltips.length, 2);

	// Changing theme badge color updates the icon without duplicating tooltip updates.
	controller.setBadge(5, "#33aa88");
	assert.equal(first.image, "badged:#33aa88");
	assert.equal(first.tooltips.length, 2);

	// Clearing badge count returns to the plain icon and default tooltip.
	controller.setBadge(0, "#33aa88");
	assert.equal(first.image, "plain:#33aa88");
	assert.equal(first.tooltips.at(-1), "Pine");

	// Turning keepRunning off destroys the tray; calling destroy again is idempotent.
	assert.equal(controller.sync(false), false);
	assert.equal(controller.active, false);
	assert.equal(first.destroyed, true);
	controller.destroy();
});

test("TrayController stays inactive on macOS, in headless mode, and if Tray creation fails", () => {
	let attempts = 0;
	const mac = new TrayController<string, TrayMenuItem[]>({
		platform: "darwin",
		createTray: (img) => ((attempts++), new FakeTray(img)),
		createImage: () => "img",
		buildMenu: (t) => t,
		actions: { open: () => {}, newWindow: () => {}, addDevice: () => {}, quit: () => {} },
	});
	assert.equal(mac.sync(true), false);
	assert.equal(mac.active, false);
	assert.equal(attempts, 0);

	const headless = new TrayController<string, TrayMenuItem[]>({
		platform: "win32",
		headless: true,
		createTray: (img) => ((attempts++), new FakeTray(img)),
		createImage: () => "img",
		buildMenu: (t) => t,
		actions: { open: () => {}, newWindow: () => {}, addDevice: () => {}, quit: () => {} },
	});
	assert.equal(headless.sync(true), false);
	assert.equal(headless.active, false);
	assert.equal(attempts, 0);

	const failing = new TrayController<string, TrayMenuItem[]>({
		platform: "linux",
		createTray: () => {
			throw new Error("no display");
		},
		createImage: () => "img",
		buildMenu: (t) => t,
		actions: { open: () => {}, newWindow: () => {}, addDevice: () => {}, quit: () => {} },
	});
	assert.equal(failing.sync(true), false);
	assert.equal(failing.active, false);
	assert.equal(staysOpenWithoutWindows("linux", failing.active), false);
});
