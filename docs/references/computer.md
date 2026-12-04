# Operating apps on the computer

The bundled `computer` MCP server lets an agent operate desktop apps on the computer running pine,
much like a person does: reading windows, pressing buttons, filling in fields, picking from menus,
clicking, and typing. It's meant for things that don't have a command line or web page: a note in
Notes, a system setting, or an app you built.

It works on macOS, Windows, and Linux with X11. Under Wayland or without a screen, the tools aren't
available (`pine check` notes this on the agent's `apps` line). `pine init` writes
`"computer": { "pine": "computer" }` into `pine.json`. Remove that entry or set `"enabled": false`
to turn app control off.

## Who has it

App control runs with your whole account, so it's only available to agents in `auto` or `bypass`
mode (like the main agent by default), and only in your own conversations. Pine asks for permission
once per app. Sub-agents inherit that access and those approvals when `subagents.mcp` is on (the
default).

Agents in `safe` or `manual` mode don't get app control, and neither do runs triggered from outside
(email, webhooks, or someone else's messages). `request_access` won't grant it either: switch the
agent to `auto` mode (`/mode auto`, or set `mode` in its `agent.json`; [security.md](security.md),
"The whole account").

## Two ways to work

With any model, `app_snapshot` reads a window from the accessibility tree and returns it as a text
outline:

```
TextEdit, window 1 "Untitled".
- button "Bold" [ref=e7]
- text area [ref=e2] (focused): "Dear Ada"
```

Each reference stays valid as long as its control exists, so take a fresh snapshot after anything
changes.

If your model supports vision, `app_screenshot` captures a picture of the window, and `app_click`,
`app_drag`, and `app_scroll` take pixel coordinates (`x`, `y`) relative to that image regardless of
where the window sits on screen. Even a covered window can be captured; opening a menu or sheet
brings the app to the front.

Stick to the text outline whenever it works. Fall back to pictures for drawings, maps, custom views,
apps with sparse accessibility trees (like games that draw their own UI), or visual checks.
Browser-based apps like Slack and Visual Studio Code often report more details from the second
snapshot onward.

## The tools

Tools are named `mcp__computer__apps`, `mcp__computer__app_open`, and so on. Every tool except
`apps` takes an `app` parameter: the name shown by `apps` (case-insensitive, like `TextEdit`), a
bundle id (`com.apple.TextEdit`), or on Windows and Linux the program or window class (`notepad`,
`gedit`).

| Tool | What it does |
|---|---|
| `apps` | Lists running apps, their windows (front first), and screens. Doesn't prompt for approval |
| `app_open` | Opens an app by name (not a path), or brings it to the front |
| `app_snapshot` | A window as an outline (`window`: number or part of the title). Cut at 24,000 characters |
| `app_press` | Presses control `ref` (button, checkbox, link, tab, list row) |
| `app_set_text` | Sets text field `ref` to `text`. Search fields still need `app_key` `return` afterward |
| `app_menu` | Picks `path` like `File > Save`. Without `path`: the menus; with a menu's name: its entries |
| `app_screenshot` | Captures a picture of a window (`app`, `window`), or the whole screen (`screen`) when `app` is omitted |
| `app_click` | Clicks at `x`, `y` in the last picture. `count`: 2 or 3; `button`: `"right"` |
| `app_drag` | From `x`, `y` to `to_x`, `to_y` |
| `app_scroll` | At `x`, `y`; `direction` `up`, `down`, `left`, `right`; `amount` in lines, default 5 |
| `app_type` | Types `text` at the cursor; a line break presses return. The app may autocorrect; `app_set_text` writes exactly |
| `app_key` | Presses `keys`: `return`, `tab`, `escape`, `space`, `delete`, arrows, `home`, `end`, `pageup`, `pagedown`, `f1`-`f12`, a character, with `cmd`, `ctrl`, `alt`, `shift`, `fn` (`cmd+shift+z`); several separated by spaces. On Windows and Linux `cmd` is `ctrl` and `fn` is refused |

Calls run one at a time right on screen, so you can step in and take over whenever you like.

## What the owner is asked

- **Per app:** Once per app in a conversation, on the first call that names it. Approving it holds
  for the rest of the conversation and its sub-agents until a reset or restart, and "Always here"
  covers every app. If you say no, the agent stops and doesn't try another route.
- **Whole screen:** Once per conversation for `app_screenshot` without `app`. `apps` never prompts.
- **By mode:** `bypass` mode never asks; `manual` mode asks before each action (not read-only
  calls); `plan` mode only allows reading. Setting `"approve": "always"` prompts on every call.

Anything read from a window counts as outside content and marks the conversation as tainted
([security.md](security.md), "4. Taint and approvals"). Every action is locked to the app you
approved: a reference must belong to that app, coordinates must fall inside its window, and
keystrokes go only to it.

Pine won't act in the terminal it started from or in the Pine app itself, where you answer approval
questions (it can only look at them). Beyond that, there's no list of forbidden apps: saying yes to
a terminal or Finder gives the agent everything you can reach there.

## Options

| Option | Default | Meaning |
|---|---|---|
| `images` | `true` | `false`: no picture tools (`app_screenshot`, `app_click`, `app_drag`, `app_scroll`) |
| `imageSize` | `1280` | Longer side of a picture in pixels (at most about 1.15 million pixels) |
| `block` | none | Tools to leave out: `["app_type", "app_key"]` |

`description`, `enabled`, `agents`, `approve`, and `timeout` work just like they do on any other
MCP server ([mcp.md](mcp.md)).

## What macOS has to be told, once

The host app running pine (either the Pine app or the daemon's terminal) needs two permissions under
System Settings > Privacy & Security. If either one is missing, the tool error tells you which.

| Grant | Needed for | Where |
|---|---|---|
| Accessibility | All but `apps` and `app_open` | Accessibility |
| Screen Recording | `app_screenshot` | Screen & System Audio Recording (or Screen Recording). Then reopen that app and restart pine |

## The helper, and what it needs

A small native helper reads windows and sends input. On macOS, pine compiles it with `swiftc` on
first use (this takes about half a minute; calls in the meantime ask you to try again shortly). The
Pine desktop app already bundles a prebuilt binary. If Apple's command line developer tools aren't
already installed, run `xcode-select --install`.

## Windows

Windows doesn't require extra system permissions. Because input goes to the foreground window, pine
brings the target app to the front, re-checks focus before every key and click, and bails out if
another window steals focus. Apps running as administrator can't be controlled unless you start pine
as administrator too.

`app_menu` opens a menu to inspect its items (press `escape` via `app_key` to close it), and any
menu rendered outside its parent window only appears in a full-screen screenshot. `app_open` accepts
a program name (`excel`, `notepad`) or a Start menu entry. Note that pine running inside WSL can't
control native Windows apps.

## Linux

App control on Linux requires an X11 session (on Ubuntu, pick "Ubuntu on Xorg" at login) along with
these packages (if any are missing, the tool output lists them):

```bash
sudo apt install python3-pyatspi python3-xlib xdotool imagemagick
```

Input and screenshots work just like on Windows, bringing the window to the front first. An app has
to expose its accessibility tree (GTK, Qt, Firefox, and LibreOffice do), though some need the
accessibility service turned on first (`gsettings set org.gnome.desktop.interface
toolkit-accessibility true`, followed by logging back in). Many GNOME apps don't have a traditional
menu bar, so `app_menu` returns nothing and you'll find the menu button in the outline instead.

## When something does not work

| What the agent is told | What it means |
|---|---|
| "macOS does not let pine operate apps yet" | Accessibility permission missing |
| "macOS does not let pine take pictures of the screen yet" | Screen Recording permission missing |
| "App control needs Apple's command line developer tools" | `xcode-select --install` |
| "pine is building the helper for app control" | First use; try again shortly |
| "Another window came to the front ..." | Windows, Linux: someone else is using the screen |
| "does not describe its windows" | No accessibility support, or started before the service: use pictures, or restart the app |
| "At that position is ..., not ..." | Another app is there: new `app_screenshot`, or name that app |
| "... is the app pine itself runs in", "... is the Pine app" | pine won't act where you answer its questions |
| "... could not be brought to the front" | A system dialog or full-screen app holds the screen |
| "Operating apps uses your owner's whole account, which this conversation does not have" | `safe` or `manual` mode; switch to `auto` |
| The tools are not in the list | `safe` or `manual` mode, a run from outside, no usable desktop (Wayland), or no server entry |
