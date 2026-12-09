// On Linux a dock links a window to its launcher by name: Electron names the window after package.json's
// desktopName (Wayland app_id, X11 WM_CLASS), the packer names the .desktop file after it
// (linux.syncDesktopName in scripts/pack.mjs), and AppStream's metainfo names that file in <launchable>.
// Without desktopName the window is called "pine" and GNOME shows a gear that cannot be pinned.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.join(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const metainfo = fs.readFileSync(path.join(root, "assets", "dev.pine.desktop.metainfo.xml"), "utf8");

test("desktop entry: the window's name is the .desktop file AppStream launches", () => {
	assert.equal(typeof pkg.desktopName, "string", "package.json needs desktopName, or Electron names the window after productName in lower case");
	assert.match(pkg.desktopName, /^[\w.-]+\.desktop$/);
	const launchable = metainfo.match(/<launchable type="desktop-id">([^<]+)<\/launchable>/)?.[1];
	assert.equal(pkg.desktopName, launchable);
});
