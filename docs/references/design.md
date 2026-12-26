# Design

Design is a multi-frame infinite canvas in the Code panel (**Design** tab) for building, inspecting,
live-editing, streaming A2UI v1.0 surfaces, exporting, and annotating HTML artboards, `.a2ui.jsonl`
frames, and reference images side by side.

## Scopes, workspaces, and frame discovery

Workspaces live in two scopes, and both scopes hold as many workspaces as you need:

| Scope | Location on disk | When to use |
|---|---|---|
| `session` (default) | `~/.pine/agents/<agent-id>/conversations/<session>/designs/<workspace-slug>/` | Project-, app-, feature-, or task-specific mockups tied to one conversation. Removed, renamed, or moved along with the conversation. |
| `agent` | `~/.pine/agents/<agent-id>/designs/<workspace-slug>/` | Reusable assets meant for every conversation of that agent (brand kits, shared design systems, templates) or when the owner asks for an agent-wide design. |

Every owner conversation has read/write access to its own session designs folder and its agent's
shared `designs/` folder in all sandbox modes, and cannot read or write another agent's designs or
another conversation's local skills.

```text
~/.pine/agents/<agent-id>/conversations/<session>/designs/<workspace-slug>/
~/.pine/agents/<agent-id>/designs/<workspace-slug>/
  workspace.json        # Display name, optional indexed flag, active catalogs[], ordered frames
  theme.css             # Shared CSS variables (:root / dark modes) applied across HTML and A2UI frames
  flyer-portrait.html   # HTML artboard frame
  screen.a2ui.jsonl     # Streamed A2UI v1.0 surface frame
  moodboard.png         # Reference image frame or asset
  catalogs/<slug>/      # Workspace-scoped A2UI Catalog Pack (owner-imported)
  exports/              # Offline PDF/PNG exports created by the agent's design tool

~/.pine/agents/<agent-id>/designs/_catalogs/<slug>/   # Agent-scoped shared A2UI Catalog Packs
```

| Frame kind | Extensions | Discovery and default sizing |
|---|---|---|
| `html` | `.html`, `.htm` | Auto-added to the canvas in normal workspaces (`indexed` omitted/false). Dimensions come from `<meta name="pine-artboard" content="WxH" data-label="Label">`; otherwise `1280×900` (or the requested preset). |
| `a2ui` | `.a2ui.jsonl` | Newline-delimited A2UI v1.0 messages (`createSurface`, `updateComponents`, `updateDataModel`, `deleteSurface`). Auto-added in normal workspaces; dimensions come from `createSurface` `width`/`height` (otherwise preset or `1280×900`). |
| `image` | `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`, `.avif`, `.bmp`, `.ico` | Never auto-added (so `<img>` assets stay assets). Registered when loaded via **Load file**, drag-and-drop, or `design({ action: "open", file/files })`. Intrinsic dimensions scale down to a max side of `760px` (min `120px`; fallback `560×420`). |
| Indexed workspace | `indexed: true` | Created by **Open folder…**. Only root `index.html` registers automatically; extra frames are added explicitly. |

## Opening, creating, and importing

- **Open Design**: click **Design** in the Code panel (`⌥⌘B` / `Ctrl+Alt+B`), press `⇧⌘U`
  (`Ctrl+Shift+U`), or run `/design` (`/design <workspace>`, `/design fullscreen`, `/design off`).
  Click the trailing **Fullscreen** toggle in the Design toolbar (or run **Toggle Design fullscreen**
  from the Command Palette) to expand Design to fill the window without reloading artboards; press
  `Esc` (once no popup, pending pin, or selection is active) or click **Exit fullscreen** to return.
  Links in chat always open in the browser, never in Design.
- **Workspace picker & actions**: searchable top-left dropdown grouped into **This session** and
  **Agent (`<agent>`)**. The `⋯` menu renames, moves a workspace between this session and the
  agent's shared scope, refreshes, fits all frames, or deletes the workspace.
- **`+` menu**:
  - **Add frame / New in this session**: creates a blank HTML artboard in preset sizes (A4 Flyer,
    Webpage, Slide 16:9, Social Post) in the current workspace or a new session-scoped workspace.
    Use **New for `<agent>` (all sessions)** to create or import directly into agent scope.
  - **Load file (HTML or image)…** (or drag-and-drop onto canvas): copies files into the workspace
    (max `25 MB` per file).
  - **Open folder…**: copies an existing folder containing a root `index.html` into a new indexed
    workspace (max `500` files / `100 MB`; skips `.git`, `node_modules`, `.DS_Store`, `Thumbs.db`,
    `.pine`). Missing `index.html` aborts without copying.

## Canvas, live editing, inspector, and export

All frames of the active workspace render together on one pan/zoom canvas.

- **Pan & zoom**: scroll/trackpad or `Space` + drag (or drag empty canvas) to pan; pinch or
  `⌘`/`Ctrl`+wheel to zoom; click the zoom percentage to fit all frames. Drag a frame's top label
  bar to reposition it (saved to `workspace.json`).
- **Canvas modes**: **Select & edit** (click elements to style, double-click text to edit inline),
  **Annotate** (place numbered feedback pins at `(x, y)` on any HTML or image frame), and
  **Interactive preview** (hides overlays and pins so you can interact with the page).
- **Live editing & shortcuts**: click any static or JS-rendered element to inspect selector, source
  lines, attributes, and computed styles. Drag any of the 8 resize handles on an element or image
  frame to resize. `Delete`/`Backspace` deletes and `⌘D`/`Ctrl+D` duplicates a selected static
  element; `Esc` clears selection; per-frame Undo/Redo sits in the toolbar.
- **Inspector tabs** (resizable panel on the right, or below when narrow):
  - **Style**: focused frame label, size preset, and `W×H`, plus element **Content & Attributes**
    (`class`, `src`, `alt`, `href`, `target`, `placeholder`, `type`), **Layout & Spacing**,
    **Typography**, **Fill & Background**, and **Border & Radius**. When the frame defines CSS
    tokens, color, spacing, radius, typography, shadow, and gradient controls support one-click
    **token binding** (`var(--token)` with live resolved swatches and detach).
  - **Layers**: DOM tree for the focused HTML frame (reorder, duplicate, delete).
  - **Tokens**: live editor for CSS custom properties (`--*`) across `:root` and theme modes, with
    full W3C DTCG 2025.10 Format + Color + Resolver Module (`.tokens.json` / `.resolver.json`)
    **Import** and **Export** (compatible with the 2022 draft and Figma Variables JSON via
    `$extensions["com.figma.codeSyntax"].WEB`), including resolved color swatches for wide-gamut
    colors and `var(--*)` aliases:
    - **Modes & W3C DTCG Resolver 2025.10**: auto-detects CSS theme modes (`:root`,
      `.dark`/`.light`, `[data-theme="..."]`, `[data-mode="..."]`,
      `@media (prefers-color-scheme: ...)`) with a live mode switcher and per-mode edits; imports
      and exports `.resolver.json` (`version: "2025.10"`, `sets`, `modifiers`, `contexts`,
      `resolutionOrder`) alongside `.tokens.json`.
    - **Color spaces (14)**: `srgb`, `oklch`, `oklab`, `display-p3`, `lch`, `lab`, `hwb`, `hsl`,
      `srgb-linear`, `a98-rgb`, `prophoto-rgb`, `rec2020`, `xyz-d65`, `xyz-d50`, with CSS Color 4
      round-trips and 6-digit sRGB `hex` fallback.
    - **Token types (13 + fallback)**: `color`, `dimension`, `duration`, `fontFamily`, `fontWeight`,
      `cubicBezier`, `number`, `strokeStyle`, `border`, `transition`, `shadow`, `gradient`,
      `typography` (fanned out to sibling CSS variables), plus `string` fallback.
    - **Format features & round-trip**: supports group `$extends`, RFC 6901 `$ref`, `$root`, and
      alias preservation (`{group.token}` ↔ `var(--name)`). **Export** writes
      `<frame-or-workspace>.tokens.json` with `com.figma.codeSyntax.WEB` (`var(--<name>)`).
      **Import** (also in the empty "No CSS tokens" state) maps tokens by `com.figma.codeSyntax.WEB`
      → existing `--<path-kebab>` / unique `--<leaf>` → new `--<path-kebab>`, keeps matching CSS
      font fallback stacks, and applies all edits atomically (creating `:root` / `<style>` if
      missing) as one Undo/Redo step.
  - **Notes**: numbered pins across the workspace. Pins and the current selection appear as chips
    above the composer; sending a message delivers them to the agent and clears the pins.
- **Frame presets**:

| Preset | Dimensions | Preset | Dimensions |
|---|---|---|---|
| `auto` | Content / `<meta>` | `flyer-a4` | `794×1123` |
| `desktop` | `1440×900` | `flyer-letter` | `816×1056` |
| `tablet` | `768×1024` | `square` | `1080×1080` |
| `mobile` | `390×844` | `story` | `1080×1920` |
| `slide` | `1280×720` | | |

- **Exporting**: use a frame's `⋯` menu or the toolbar's **Export** button to export **PDF**,
  **PNG (2× or 1×)**, or **standalone HTML** (inlining local CSS, scripts, images, and fonts).
  PDF/PNG export renders offline at artboard dimensions via Pine's headless Chromium helper
  (`pine browser-install`) with all network access blocked (`64–10000` px bounds, `1–4×` PNG scale,
  max 2 concurrent jobs, `30 s` timeout, `50 MB` output limit).
- **Live Browser inspection**: click the **Inspect** crosshair in the Code panel's **Browser** tab
  to select and pin elements on live web pages with the same composer chip workflow.

## A2UI frames and Catalog Packs

Pine Design is catalog-agnostic: owners can import any **A2UI v1.0 Catalog Pack** and agents can
stream `.a2ui.jsonl` surfaces live into the canvas with shared tokens, component-level pins,
one-way HTML detach, and offline PDF/PNG export.

### Catalog Packs (owner-only import)

A Catalog Pack is a self-contained folder imported by the owner from the Design toolbar
(**Catalogs > Import catalog…**) or Control API (`POST /agents/<id>/design/catalog/import`, max
`50 MB`). Agents can inspect installed catalog metadata and schemas on demand (`catalogs` /
`catalog`) and cannot import or modify executable `catalog.js`.

| File | Required | Role |
|---|---|---|
| `catalog.json` | Yes | Standard A2UI v1.0 manifest (`catalogId`, `protocolVersion: "1.0"`, `components`, optional `title`, `description`, `version`, `functions`). |
| `catalog.js` | Yes | Self-contained bundle executed only inside the sandboxed `design.html` iframe; registers a `PineA2UICatalogAdapter` on `globalThis.__PINE_A2UI_CATALOGS__`. |
| `catalog.css` | No | Catalog stylesheet automatically wrapped in `@layer a2ui-catalog-<slug>` so multiple catalogs coexist and consume `theme.css` variables. |
| `tokens.json` | No | Optional W3C DTCG 2025.10 tokens loaded into the workspace **Tokens** tab. |

| Catalog scope | Location on disk | Lifetime |
|---|---|---|
| `session` (workspace) | `<workspace>/catalogs/<slug>/` | Tied to one workspace / conversation. |
| `agent` (shared) | `~/.pine/agents/<agent-id>/designs/_catalogs/<slug>/` | Reusable across all conversations and workspaces of that agent. |

### Streaming, multi-catalog `@catalogId`, shared tokens, pins, and Detach to HTML

- **Live streaming (`.a2ui.jsonl`)**: each line is an A2UI v1.0 message (`createSurface`,
  `updateComponents`, `updateDataModel`, `deleteSurface`). When an agent calls
  `design({ action: "a2ui", ... })`, the daemon updates the `.a2ui.jsonl` file and publishes a
  `pine/design/a2ui` delta so open Design frames update in-place without reloading the iframe.
- **Multi-catalog `@catalogId`**: `createSurface` sets the surface's default `catalogId`, and any
  component node can set `"@catalogId"` to render a subtree through another installed catalog
  adapter while keeping each catalog's styles isolated in its own `@layer`.
- **Shared `theme.css` & Tokens**: `.a2ui.jsonl` and `.html` frames in the same workspace share
  `theme.css` and the **Tokens** tab; Light/Dark mode switches and CSS variable edits update every
  frame live with zero reload.
- **Component pins (`componentId`)**: rendered A2UI roots emit `data-a2ui-id` and
  `data-a2ui-type`. Selecting or pinning inside an `.a2ui.jsonl` frame captures `componentId` and
  `componentType` alongside the DOM selector so agents can respond with minimal `updateComponents`
  or `updateDataModel` patches.
- **Detach to HTML**: **Convert to HTML** (`POST /agents/<id>/design/a2ui/detach`) snapshots the
  rendered A2UI DOM, active catalog CSS, and `theme.css` into a sibling `.html` frame in the same
  workspace (one-way detach for manual HTML/CSS editing).

## Agent tool: `design`

Available in owner-trusted conversations only. Catalog import/removal is strictly owner-only and is
never exposed as an agent tool action.

| Action | Arguments | Behavior |
|---|---|---|
| `list` | — | Returns both the session designs folder and the agent designs folder with every workspace (`slug`, `name`, frames with dimensions). |
| `open` | `scope?`, `workspace?`, `file?`, `files?`, `preset?` | Opens the Design pane. Defaults to `scope: "session"` for new workspaces (existing workspaces check session scope first, then agent scope). Creates the workspace if missing, registers explicit `file`/`files` (`.html`, `.a2ui.jsonl`, images), and shows all frames side by side. |
| `status` | — | Returns the open workspace, scope, directory path, active catalogs, frames, active selection (file, A2UI `componentId`/`componentType`, selector, lines, HTML, styles, rect), and all pinned annotations (including `componentId`). |
| `catalogs` | `workspace?`, `scope?` | Lists installed A2UI catalogs across the workspace and agent shared scopes, returning metadata only (`slug`, `catalogId`, `title`, `scope`, `active`, `componentCount`, component names) — never `catalog.js` source. |
| `catalog` | `catalogId`, `components?`, `workspace?`, `scope?` | Reads `catalog.json` for `catalogId` (accepts `catalogId` or `slug`) and returns a compact Markdown component schema, optionally filtered to specific `components`. |
| `a2ui` | `file`, `messages`, `workspace?`, `scope?`, `replace?`, `preset?` | Appends (or replaces when `replace: true`) A2UI v1.0 messages (array of message objects or JSONL string) to a `.a2ui.jsonl` frame, opens/focuses the workspace and frame in Design if needed, and streams the delta live over `pine/design/a2ui`. |
| `export` | `format`, `scope?`, `workspace?`, `file?`, `scale?` | Renders an HTML or A2UI frame offline to `"pdf"` or `"png"` (`scale` `1–4`, default `2`) and saves to `<workspace>/exports/<name>.<ext>`. |
| `move` | `toScope`, `workspace?`, `scope?` | Moves a workspace between `"session"` and `"agent"` scope (updating the open Design pane if it is currently shown). |
| `handoff` | `workspace?`, `scope?`, `toAgent?`, `toSession?`, `toScope?`, `name?` | Copies a workspace safely to another session or agent while leaving the original intact. Cross-agent handoffs require delegation permission (or replying to the calling agent) and strip instruction filenames (`AGENTS.md`, `SKILL.md`, etc.). Omitting the target during a delegated task hands a copy back to the calling session. To pull a design from another session or agent, ask that session with `ask_conversation` to call `design({ action: "handoff" })`. |
| `clear_pins` | `ids?` | Clears listed pin IDs, or all pins when `ids` is omitted. |
| `close` | — | Closes the Design pane. |

**Choosing a scope**:
- Lean toward `scope: "session"` (the default) for project, app, feature, and one-off design work so
  unrelated designs stay tied to the conversation that made them.
- Use `scope: "agent"` only for reusable cross-session assets (brand kits, shared templates, design
  systems) or when the owner asks for an agent-wide design.

**Agent workflow**:
1. Call `design({ action: "list" })` (or check `<pine-note>`) for the exact session and agent
   designs paths. Write project files into the chosen designs folder, not `workspace/`.
2. For **A2UI surfaces**: call `design({ action: "catalogs" })` to discover installed catalogs, call
   `design({ action: "catalog", catalogId: "<id>", components: [...] })` to inspect only the
   components you need (keeps prompt cache small), then stream messages via
   `design({ action: "a2ui", file: "screen.a2ui.jsonl", messages: [...] })`.
3. For **HTML artboards**: define theme variables in `:root { --bg: ...; }` (for **Tokens**),
   declare dimensions via `<meta name="pine-artboard" content="794x1123" data-label="A4 Flyer">`,
   reference local assets with relative paths (`./hero.png`), and call
   `design({ action: "open", workspace: "<slug>", files: ["portrait.html", "mood.png"] })`
   (adding `scope: "agent"` only when it should be shared across all sessions).
4. Read active workspace, scope, selection, and pin count from `<pine-note>` on each turn; for A2UI
   pins, patch by `componentId` via `design({ action: "a2ui", ... })`; after applying pinned edits,
   call `design({ action: "clear_pins" })` if any remain.

## Control API endpoints

All endpoints require owner auth and accept `session` and `scope` (`"session"` or `"agent"`):

| Endpoint | Purpose |
|---|---|
| `GET /agents/<id>/design/workspaces?session=<key>` | List session-scoped and agent-scoped workspaces for `<id>`. |
| `GET /agents/<id>/design/catalogs?session=<key>&scope=<scope>&workspace=<slug>` | List installed catalogs (workspace + agent scopes) and active workspace `catalogId`s. |
| `GET /agents/<id>/design/a2ui?session=<key>&scope=<scope>&workspace=<slug>&file=<path>&etag=<etag>` | Fetch reduced A2UI surface state, scoped catalog packs, and `theme.css` for an `.a2ui.jsonl` frame. |
| `POST /agents/<id>/design/workspace` | Create workspace (`session?`, `scope?`, `name?`, `slug?`, `preset?`, `blank?`). |
| `POST /agents/<id>/design/workspace/rename` | Rename workspace (`session?`, `scope?`, `workspace`, `name`). |
| `POST /agents/<id>/design/workspace/move-scope` | Move workspace between session and agent scope (`session`, `scope`, `workspace`, `toScope`). |
| `POST /agents/<id>/design/workspace/catalogs` | Set active `catalogs` (`catalogId[]`) on a workspace (`session?`, `scope?`, `workspace`, `catalogs`). |
| `POST /agents/<id>/design/workspace/delete` | Delete workspace (`session?`, `scope?`, `workspace`). |
| `POST /agents/<id>/design/workspace/layout` | Persist frame coordinates/sizes (`session?`, `scope?`, `workspace`, `frames`). |
| `POST /agents/<id>/design/catalog/import` | Owner-only import of a Catalog Pack from `sourceDir` or `files` (`session?`, `scope?`, `catalogScope?`, `workspace?`, `slug?`). |
| `POST /agents/<id>/design/catalog/remove` | Owner-only removal of an installed Catalog Pack (`session?`, `scope?`, `catalogScope?`, `workspace?`, `slug`). |
| `POST /agents/<id>/design/a2ui/detach` | Snapshot an `.a2ui.jsonl` frame into a sibling `.html` frame (`session?`, `scope?`, `workspace`, `file`, `html`, `themeCss?`). |
| `POST /agents/<id>/design/frame/create` | Create blank HTML or A2UI frame (`session?`, `scope?`, `workspace`, `kind?`, `catalogId?`, `title?`, `preset?`, `file?`). |
| `POST /agents/<id>/design/frame/write` | Write HTML frame text (`session?`, `scope?`, `workspace`, `file`, `text`). |
| `POST /agents/<id>/design/frame/duplicate` | Duplicate frame (`session?`, `scope?`, `workspace`, `file`). |
| `POST /agents/<id>/design/frame/rename` | Rename frame (`session?`, `scope?`, `workspace`, `file`, `to`). |
| `POST /agents/<id>/design/frame/delete` | Delete frame (`session?`, `scope?`, `workspace`, `file`). |
| `POST /agents/<id>/design/import-file` | Import HTML or image file (`session?`, `scope?`, `workspace?`, `name`, `data`, `encoding?`, `width?`, `height?`). |
| `POST /agents/<id>/design/import-folder` | Import folder with root `index.html` (`session?`, `scope?`, `sourceDir`, `name?`). |
| `POST /agents/<id>/design/export` | Render HTML or A2UI frame offline and return binary PDF/PNG (`session?`, `scope?`, `workspace`, `file`, `format`, `width?`, `height?`, `scale?`). |

## Storage and cleanup

| Setting / Command | Details |
|---|---|
| `cleanup.designDays` | Default `30` days (`0` keeps forever, max `3650`). Unused workspaces older than `designDays` are pruned during tidy passes (`pine storage tidy` / **Tidy now**). Any workspace open in a conversation is never pruned. Configurable globally in **Settings > Storage > Cleanup rules**, per agent in **Settings > Agents > `<agent>` > Cleanup**, or via the `cleanup` tool. |
| Disk usage & clearing | **Settings > Storage > Disk usage** (`Clear > Designs`), **Settings > Agents > `<agent>` > Overview** (`Show` / `Clear…`), or CLI `pine storage` / `pine storage clear <agent> designs`. |

## Security

- Each HTML and A2UI artboard renders in its own opaque-origin `<iframe src="design.html" sandbox="allow-scripts">`
  under `DESIGN_CSP` (`default-src 'none'`, `script-src 'self' blob: 'unsafe-eval'`,
  `style-src 'self' 'unsafe-inline' blob: data:`, `img-src data: blob:`, `font-src 'self' data: blob:`,
  `media-src data: blob:`, `connect-src 'none'`, `frame-src 'none'`, `object-src 'none'`,
  `worker-src 'none'`, `form-action 'none'`).
- A2UI `catalog.js` bundles run strictly inside that sandboxed iframe — never in the daemon or
  Electron/web host page. Catalog Pack import and removal are strictly owner-only (bounded reads,
  `50 MB` max, `INSTRUCTION_NAMES` rejected); no agent tool can install or modify catalog JS.
- Inline `<script>` blocks and local `.js`/`.mjs` files run offline via `blob:` URLs; external
  remote scripts are blocked and flagged in a banner.
- Each iframe receives a private `MessageChannel` port once at boot before design scripts run, so
  page scripts cannot spoof host messages or trigger writes.
- Design reads frames and assets only from regular files inside the workspace. Frame edits,
  renames, deletions and exports can't follow a parent directory symlink into another workspace.
  Where available, the OS sandbox limits these writes to that workspace.
- Deleting a frame removes only the file or symlink, never a symlink's target or a folder.
