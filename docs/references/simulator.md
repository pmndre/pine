# iOS simulators and Android emulators

The bundled `simulator` MCP server lets an agent boot, view, install apps on, and drive local iOS simulators (macOS + Xcode), Android emulators or connected USB/Wi-Fi phones (macOS, Linux, Windows), and apksim instances (one Android app run natively, many at once).

Everything stays lazy until you use it: Pine never probes Xcode or the Android SDK at startup, and the **Simulator** tab in the Code pane stays hidden until a device is started or you run `/simulator`.

## Requirements and availability

- Registered only for owner conversations in `auto` or `bypass` mode (never untrusted or sandboxed runs).
- **iOS (macOS only):** Requires Xcode with at least one iOS simulator runtime installed. Pine compiles its small native IndigoHID helper on first use (packed macOS builds carry it prebuilt) and sends touches, swipes, keys, and hardware buttons directly without moving your cursor.
- **Android (macOS, Linux, Windows):** Requires the Android SDK (`adb` and/or `emulator` on `ANDROID_HOME`, `ANDROID_SDK_ROOT`, the OS default SDK folder, or `PATH`). Emulators boot headlessly with gRPC enabled and relay LAN mDNS into the guest so apps see local services. USB and Wi-Fi phones work over `adb`.
- **apksim (macOS Apple silicon, Linux x86_64):** Requires the Android CLI (`android` on `PATH`, `/opt/homebrew/bin`, or `~/.android/bin/android-cli`) with apksim (`ANDROID_CLI_APKSIM=1 android apksim`; pine sets the variable itself). No SDK, emulator, or system image: each instance runs one app as one process, with its data in `~/.apksim/run/<instance>/`. On macOS pine builds a small SDL2 stand-in on first use (`mcp/simulator-apksim-sdl.c`, needs the command line tools; the packed app carries it) that apksim loads instead of a window: it passes on every frame at screen rate (30–45 fps per instance in the Simulator tab instead of ~10). Without it (Linux, or `PINE_APKSIM_SDL=0`), instances run headless and frames come as PNG screenshots.

## Tools

| Tool | What it does |
|---|---|
| `sim_devices` | List available iOS simulators, Android AVDs, and connected USB/Wi-Fi Android phones |
| `sim_boot` | Boot or attach to a simulator, emulator, or phone and open the Simulator tab |
| `sim_shutdown` | Shut down a booted simulator or emulator (physical phones are never shut down) |
| `sim_screenshot` | Capture the current screen with its pixel size for `sim_tap` and `sim_swipe` |
| `sim_tap` | Tap at pixel coordinates `(x, y)` from the last screenshot, or an apksim `element` by its `sim_views` name (`holdMs` for long press; `device: "all"` for every device of the set) |
| `sim_swipe` | Swipe or scroll from `(x, y)` to `(to_x, to_y)` |
| `sim_type` | Type literal text into the focused input field (`submit: true` presses Enter) |
| `sim_button` | Press a hardware or navigation button (`home`, `back`, `recents`, `lock`, `volume_up`, `volume_down`, `rotate_left`, `rotate_right`, `shake`), or a TV remote key on Android (`dpad_up`, `dpad_down`, `dpad_left`, `dpad_right`, `dpad_center`, `menu`, `play_pause`, `rewind`, `fast_forward`) |
| `sim_install` | Install a built `.app` (iOS) or `.apk` (Android) onto the active device |
| `sim_launch` | Launch an app by bundle ID or package name (`stop: true` terminates it) |
| `sim_open_url` | Open a web URL or custom deep link on the device |
| `sim_logs` | Read recent iOS unified logs or Android `logcat` output |
| `sim_run_apk` | Run an `.apk` in apksim on a group of devices: `group` (`mobile`: phone, foldable, tablet; `wear`: round, round small, square; `tv`: 720p, 1080p, 4K; or one profile: `phone`, `phone-small`, `foldable`, `tablet`, `tv`, `wear`, `auto`) or `profiles`, plus `overlay` variations (every combination one device); `fresh` wipes the primary's data, `systemBars` adds status and navigation bars |
| `sim_fork` | Copy an apksim device (primary or follower) into a throwaway follower with the same data, optionally as another `profile` or with an `overlay` |
| `sim_resize` | Resize an apksim instance's display to `width` x `height` pixels, live (160–4096 per side by default: larger sides crash apksim's GPU renderer; `PINE_APKSIM_MAX_SIDE` lifts it); `reset: true` puts the profile's size back |
| `sim_views` | List an apksim app's on-screen elements from its own view tree (text, buttons, fields), each by the name `sim_tap`'s `element` takes |

## apksim devices

An apksim device is one app, so it works a little differently from an emulator:

- **Primary and followers:** `sim_run_apk` starts the app's **primary** (the first device of the group), which keeps the app's data: sign in or set up once there. Every other device is a **follower**, a copy-on-write clone of the primary's data (no extra disk until it changes) started as another device. A follower is thrown away when it stops; nothing it does reaches the primary unless you make it the primary. One primary per app per conversation.
- **Groups and overlays:** `group` picks the devices (`mobile`, `wear`, `tv`, or one profile); `overlay` adds variations to every device, each combination one device, e.g. `{"night": [false, true], "fontScale": [1, 1.3]}` on `mobile` is 12 devices labelled like "tablet · dark · 1.3×". Axes: `night`, `fontScale` (0.85–2), `locale`, `densityDpi` (120–640), `systemBars`, `orientation`. A single value is a plain override. Requests are not saved.
- **New builds** go to the primary: running a changed `.apk` installs it over the primary (data kept, as a store update would) and copies the followers again.
- **Where they live:** in the conversation's folder (`conversations/<session>/devices/`, apksim's `DROIDSIM_ROOT`), tracked in `sets/<app>.json` (primary, followers, what each was cloned from and when, which build). Pine never lists, copies, stops, or deletes apksim instances anywhere else: your own in `~/.apksim` are untouched. Pine starts apksim with `DROIDSIM_CONFIG=none`, so your apksim defaults (`~/.config/droidsim/config.json`) do not change its runs. They go with the conversation, and after `cleanup.deviceDays` unused ([cleanup.md](cleanup.md)).
- **How many:** as many as 60 % of the machine's memory holds at ~350 MB each (about 63 on 36 GB, 28 on 16 GB; at least 4); the `PINE_APKSIM_MAX` environment variable sets the number by hand. `sim_shutdown` with device `apksim` stops all of this conversation's devices (followers are removed, the primary keeps its data).
- **Device ids** are `apksim:<instance>`: the primary is `apksim:<app>`, a follower `apksim:<app>--<label>`, e.g. `apksim:app-debug--tablet-dark`. Pass one as `device` to any tool; every running device takes input at the same time.
- **All at once:** `sim_screenshot` with `all: true` returns one screenshot per running device. `sim_tap`, `sim_swipe`, `sim_type` and `sim_button` with `device: "all"` do the same step on every running device of the active app's set, e.g. signing in on all of them: tap the field by `element`, type, tap `Sign in`. A tap finds the element by name on each device (its own text, or the text inside it, like a field's label; `Filled#2` is the second of that name, in order), wherever that device's layout puts it, also when given as `x`/`y` of the active device. A device that does not show it is left alone; a swipe starts on the same element and goes as far in dp. The answer says per device what happened and which devices ended up on another screen. The owner's own input in the tab goes to one device only. Screen actions (`sim_tap`, `sim_swipe`, `sim_type`, `sim_button`) called together run one after another in the order called, and `sim_type` waits up to 1.5 s for a just-tapped field to take focus.
- **No system UI:** there is no launcher, no lock screen, and no hardware keys. `back` and rotation work; `home`, `lock`, volume, `recents` and `shake` do not, and the Simulator tab draws apksim devices without side keys or a camera cutout (a round Wear profile round). Back on the app's first screen finishes the app, which ends the device (apksim has no launcher); pine then opens the app again in a device it started, with its data kept but not what was on screen.
- **System bars** (status and navigation bar drawn by apksim) are off unless asked for. apksim reads them at start, so turning them on or off restarts the device; app data stays.

## Code pane

When an agent boots or interacts with a device (or when you run `/simulator`), the **Simulator** tab appears inside the Code pane beside the conversation. Click or drag directly on the screen to tap and swipe, type while the screen is focused, or use the toolbar for device switching, hardware buttons, rotation, and shutdown. Frame capture pauses whenever the tab or window is hidden. A device an agent is driving glows at its screen edge, as the browser does, and fades a few seconds after the agent's last action; your own taps never light it. The drawn frame follows the device: side keys and camera where it has them, none on apksim, round for Wear. A TV (apksim `tv` profile or an Android TV emulator) gets a remote beside it (D-pad, OK, Back, Menu, rewind, play/pause, fast forward); in the grid it opens from the TV button on the tile.

When two or more apksim instances run, the tab shows them all as a live grid. It is a canvas: pinch or ⌘/Ctrl-scroll zooms, scrolling over a device scrolls the app live (a wheel event, as a mouse on Android, with no swipe and no fling), dragging between devices pans, and double-clicking a device's name zooms to it. Drag a corner or an edge of a device's screen, in the grid or shown alone, to resize its display (the same handles as the Design canvas; the opposite side stays put, so a device at the pane's edge grows from the side that has room, and an edge changes one side only) (apksim resizes live and the app adapts, as in a resizable window; the outline shows the size in pixels, Shift keeps the shape, double-click resets; a round Wear watch always scales uniformly). Devices are grouped by app, the primary first (marked with a star); a dot on a follower says the primary changed since it was copied. Each device's **⋯** menu has Zoom to this device, Back, Rotate, Reset size, Show alone, System bars, Refresh from primary and Make primary (followers), Copy device, and Stop (a follower: Remove); the toolbar's **+** adds a group or one device as followers of the shown app, with ticked variations (Dark theme, Large text, Landscape, Right-to-left), has **System bars** for all devices (the default for new ones; restarts running ones) and for the shown device, and **Stop all**. Devices off screen fetch no frames, and an instance nobody watches is slowed to a few frames a second until its tile asks again.

## apksim settings

Set these in the simulator server's `env` in `pine.json` (a daemon started by the Pine app does not see your shell's variables).

| Variable | Default | What it does |
|---|---|---|
| `PINE_APKSIM_MAX` | 60 % of memory / 350 MB (at least 4) | Most apksim instances that may run at once |
| `PINE_APKSIM_SDL` | on (macOS) | `0`: run instances headless with PNG screenshots instead of pine's SDL frame helper |
| `PINE_APKSIM_IDLE_HZ` | `4` | Frame rate of an instance nobody watches (1–60) |
| `PINE_APKSIM_MAX_SIDE` | `4096` | Largest display side a resize may ask for (up to 8192). A stopgap: above 4096 apksim's GPU renderer gets no surface and the app crashes |
| `PINE_APKSIM_SYSTEM_BARS` | off | `1`: new instances start with system bars (the tab's global toggle starts on) |
