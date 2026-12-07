# Design

Design is a per-agent, multi-frame infinite canvas inside the Code panel (**Design** tab) for building, inspecting, editing, and annotating HTML artboards and reference images side by side.

## Storage and workspace layout

Each agent keeps its design workspaces in its own `designs/` directory, alongside `workspace/`, `skills/`, and `packages/`:

```text
~/.pine/agents/<agent-id>/designs/
  <workspace-slug>/
    workspace.json
    flyer-portrait.html
    flyer-landscape.html
    moodboard.png
    assets/
```

- Every subdirectory of `agents/<agent-id>/designs/` is one **design workspace**.
- An agent has full read/write access to its own `agents/<agent-id>/designs/` folder in all sandbox modes, and cannot read or write another agent's `designs/`.
- `workspace.json` stores the workspace display name, optional `indexed` flag, and ordered frame list:

```json
{
  "name": "Spring Campaign",
  "indexed": false,
  "frames": [
    { "file": "flyer-portrait.html", "kind": "html", "label": "A4 Flyer", "x": 0, "y": 0, "width": 794, "height": 1123, "preset": "flyer-a4" },
    { "file": "flyer-landscape.html", "kind": "html", "label": "Landscape", "x": 854, "y": 0, "width": 1123, "height": 794 },
    { "file": "moodboard.png", "kind": "image", "x": 2037, "y": 0, "width": 800, "height": 600 }
  ]
}
```

### Frame discovery rules

- **HTML frames (`kind: "html"`)**: `.html` and `.htm` files. In a normal workspace (`indexed` is false/omitted), any top-level `.html`/`.htm` file written into the workspace folder is automatically picked up and placed beside existing frames. Dimensions come from `<meta name="pine-artboard" content="WxH" data-label="Label">` if present, otherwise `1024×900`.
- **Image frames (`kind: "image"`)**: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`, `.avif`, `.bmp`, `.ico`. Images are **not** auto-added as frames just by existing in the folder (so images used by `<img src="...">` inside an HTML artboard stay assets). An image becomes a canvas frame when loaded via **Load file** / drag-and-drop or explicitly passed in `file`/`files` to the `design` tool.
- **Indexed workspaces (`indexed: true`)**: created when importing a folder. Only `index.html` is registered as a frame automatically; additional frames are added explicitly.

## Opening, creating, and loading

- **Open Design**: click the **Design** tab in the Code panel (`⌥⌘B` / `Ctrl+Alt+B`), press `⇧⌘U` (`Ctrl+Shift+U`), or run `/design` (`/design <workspace>` to open one by slug, `/design off` to close).
- **Links in chat**: always open in the browser, never in Design.
- **Workspace picker**: searchable dropdown in the top-left of the Design toolbar listing all workspaces in `agents/<agent-id>/designs/`.
- **`+` menu**:
  - **New design**: creates a new workspace with a blank HTML artboard, or adds a blank artboard frame to the active workspace.
  - **Load file (HTML or image)…**: copies one or more `.html`/`.htm` or image files into `agents/<agent-id>/designs/<workspace>/` (into the active workspace, or a new workspace if none is open). Dragging files onto the canvas does the same.
  - **Open folder…**: copies an existing folder into `agents/<agent-id>/designs/<slug>/` and opens its root `index.html`. The folder **must** contain an `index.html` at its root; if `index.html` is missing, nothing is copied and an error explains what is missing.

## Multi-frame canvas and inspector

All frames of the active workspace render simultaneously on one infinite pan/zoom canvas:

- **Navigate**: scroll/trackpad to pan, pinch or `⌘`/`Ctrl`+wheel to zoom, hold `Space` + drag (or drag empty canvas) to pan, click the zoom percentage to fit all frames.
- **Arrange & export frames**: drag any frame's top label bar to move it on the canvas (persists `(x, y)` to `workspace.json`). Use the frame's `⋯` menu or the toolbar's **Export** button to rename, duplicate, export as **PDF**, **PNG (2× or 1×)**, or **standalone HTML** (with local CSS, scripts, images, and fonts inlined), or delete a frame. PDF and PNG exports render offline at the frame's artboard dimensions using Pine's headless browser (`pine browser-install`).
- **Select and edit HTML elements**:
  - Click any static or JS-rendered element to inspect tag, selector, source lines, classes, attributes, and computed styles.
  - Double-click text on an artboard or edit in **Style > Text** for instant preview and surgical file patching.
  - Drag any of the 8 resize handles to resize an element; edit typography, colors, spacing, border, layout, attributes (`class`, `src`, `alt`, `href`), or `:root` CSS custom properties in **Tokens**.
  - Reorder, duplicate, delete, and undo/redo per HTML frame.
- **Select and edit image frames**:
  - Click an image frame to select it, drag its 8 resize handles to resize it on the canvas, or switch to **Annotate** mode to pin feedback directly at `(x, y)` on the image.
- **Presets**: Auto, Desktop (`1440×900`), Tablet (`768×1024`), Mobile (`390×844`), A4 Flyer (`794×1123`), US Letter (`816×1056`), Square Post (`1080×1080`), Story 9:16 (`1080×1920`), Slide 16:9 (`1280×720`). Change a frame's preset or `W×H` in the top of the **Style** inspector.
- **Annotate**: switch to **Annotate** mode (or use **Point out to agent** in the inspector) to place numbered pins across any HTML or image frame. Pins and the current selection appear as chips above the composer; sending a message delivers all pins to the agent and clears them.

## Inspecting live pages in the Browser tab

In the Code panel's **Browser** tab, click the **Inspect** crosshair to pick any element on a live web page. Its selector, bounding box, text, and computed styles sync as the active selection and can be pinned to the composer the same way.

## Agent guide: the `design` tool

Owner-trusted agents control and inspect Design through the `design` tool.

### Actions and arguments

| Action | Arguments | Behavior |
|---|---|---|
| `list` | — | Returns the exact `designs/` directory path and every workspace (`slug`, `name`, and frame list with dimensions). |
| `open` | `workspace?`, `file?`, `files?`, `preset?` | Opens the Design pane on the given workspace (defaults to the active workspace or `"default"`), creates it if missing, registers any explicit `file`/`files` (HTML or images) as frames, and displays all frames side by side. Returns the workspace path and frame list. |
| `status` | — | Returns the open workspace, its directory path, all frames, the currently selected element (file, selector, source lines, snippet, computed styles, rect), and all pinned annotations. |
| `export` | `format`, `workspace?`, `file?`, `scale?` | Renders an HTML artboard offline to `"pdf"` or `"png"` (at the frame's dimensions; PNG defaults to `scale: 2`) and writes the file into `exports/<name>.pdf` or `exports/<name>.png` inside the workspace. |
| `clear_pins` | `ids?` | Clears specific pin IDs, or all pins if `ids` is omitted. |
| `close` | — | Closes the Design pane. |

### Exact workflow for agents

1. **Locate your designs directory**: call `design({ action: "list" })` (or read the path already provided in `<pine-note>`). Never write Design files into `workspace/` unless the owner specifically asked for them there — put them in `agents/<your-id>/designs/<workspace-slug>/`.
2. **Write artboards and assets into one workspace folder**:
   - Use one folder per project (for example `agents/design/designs/summer-flyer/`).
   - Put theme colors, fonts, and spacing in `:root { --bg: ...; --accent: ...; }` so the owner can edit them in the **Tokens** tab.
   - Declare native artboard dimensions with `<meta name="pine-artboard" content="794x1123" data-label="A4 Flyer">` (or `1123x794` for landscape, `1280x720` for slides, etc.).
   - Keep images, CSS, fonts, and local JS inside the same workspace folder using relative paths (`./hero.png`, `./styles.css`).
3. **Open the workspace**: call `design({ action: "open", workspace: "summer-flyer", files: ["portrait.html", "landscape.html", "moodboard.png"] })`. All listed frames appear side by side on the infinite canvas.
4. **Respond to feedback**:
   - On every turn while Design is open, `<pine-note>` tells you the open workspace slug, exact folder path, frame list, current selection (file, selector, source lines, HTML, styles), and pin count.
   - When the owner sends pinned notes, apply the edits directly to the files inside that workspace folder, then call `design({ action: "clear_pins" })` if any remain.

## Settings, storage, and automatic cleanup

Design workspaces are tracked in disk usage and cleaned up automatically when unused:

- **Settings > Storage > Disk usage**: shows each agent's `designs` size alongside workspace, temp files, caches, and trash, with **Clear > Designs** to delete all workspaces for that agent.
- **Settings > Agents > `<agent>` > Overview**: shows the `designs/` path and workspace count with **Show** and **Clear…** actions.
- **CLI**: `pine storage` lists designs disk usage; `pine storage clear <agent> designs` deletes all workspaces for that agent.
- **Automatic cleanup (`cleanup.designDays`)**: default `30` days (`0` keeps forever). Workspaces whose files have not been modified for `designDays` are removed during periodic tidy passes (`pine storage tidy` / **Tidy now**). Any workspace currently open in a conversation is never pruned. Configure globally in **Settings > Storage > Cleanup rules** or per agent in **Settings > Agents > `<agent>` > Cleanup** (or via `cleanup` tool's `designDays` argument).

## Security

- Each HTML artboard renders inside its own opaque-origin `<iframe src="design.html" sandbox="allow-scripts">` with strict `DESIGN_CSP`: no `allow-same-origin`, no forms, no popups, no network (`connect-src 'none'`, `frame-src 'none'`, `object-src 'none'`, `worker-src 'none'`), and no remote scripts (`script-src 'self' blob: 'unsafe-eval'`).
- Inline `<script>` blocks and local `.js`/`.mjs` files inside the workspace execute offline via `blob:` URLs; external remote scripts are blocked and flagged in a banner.
- Each iframe binds a private `MessageChannel` port once on boot before any design script runs, preventing design scripts from spoofing host messages or writing files.
- Local assets and image frames resolve strictly inside the workspace directory (blocking path traversal and symlinks escaping the workspace).
- All workspace mutations run through Pine's OS-sandboxed file helpers, and the `design` tool is only exposed in owner-trusted conversations.
