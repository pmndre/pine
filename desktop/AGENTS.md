# Working on pine's desktop app

Before you change anything under `src/`, and when you review such a change, read the shadcn skill
(`.agents/skills/shadcn/SKILL.md` and every file in its `rules/`), then `DESIGN.md`, and hold the
change to both. The skill says how shadcn works; `DESIGN.md` says how pine holds to it.

@.agents/skills/shadcn/SKILL.md
@DESIGN.md

Run `npm install` in `desktop/` once before running scripts directly in `desktop/` (root `npm run desktop`, `desktop:test`, and `desktop:pack` run it automatically when `desktop/node_modules` is missing). Installing also writes `.claude/launch.json` via `scripts/launch-json.mjs`; re-run `node scripts/launch-json.mjs` if `desktop-preview` is missing.

## Commands

| Command | What it does |
|---|---|
| `npm run desktop` (root) / `npm run dev` (here) | Build and open the Electron app (`dev` reloads on edit). On macOS, launches a locally signed `Pine` copy (`scripts/dev-electron.mjs`, cached in `node_modules/.cache/pine-dev`). |
| `npm run check` | Type check (`tsc --noEmit`). |
| `npm test` / `npm run test:unit` | Pure-Node unit and renderer-security tests (`test/*.test.ts`). No build, no Electron window, no browser (~5 s). Run after changing `desktop/`, `src/http.ts`, or `src/owner.ts`. |
| `npm run dev:preview` / `dev:preview:home` | Page in a normal browser on a throwaway pine or `~/.pine` (never stops `~/.pine`'s daemon). |
| `npm run storybook` | Component stories at port 6006 (`*.stories.tsx`; toolbar covers themes + 360/1280 widths). Update stories when changing `src/components/` outside `ui/`. |
| `npm run desktop:pack` (root) + `node desktop/scripts/smoke.mjs` | Pack `Pine.app` / unpacked folder (`--dist` for AppImage/deb/NSIS) and run headless bundle verification (`node-pty`, `node-datachannel`, bundled Node & daemon, `codesign`). No Electron window, no Playwright. |

## Layout

- `electron/` — Main process (window, daemon token, `pine service`, `pine` CLI installer, updates, terminal PTY, embedded `WebContentsView` browser host).
- `electron/access/` — Browser access (pure Node, no Electron): SSH server on `ssh2`, host key & paired devices, QR/code pairing, WebRTC data channel on `node-datachannel`, meeting host.
- `src/` — Renderer page (React, Tailwind v4, shadcn on Base UI, Streamdown for markdown, lucide icons, `usehooks-ts`).
- `test/` — `*.test.ts` (main/pure & renderer security unit tests). Read root [TESTS.md](../TESTS.md) first: do not add new tests unless explicitly asked or for a security boundary; no Electron window, browser, UI, or timing/promise-race tests.
- `scripts/` — Build, test, preview, pack, smoke, update feed.

## Further reading

- [docs/dev/desktop.md](../docs/dev/desktop.md) — Packing, signing, updates, layout, page drawing, stories.
- [docs/dev/invariants.md](../docs/dev/invariants.md) — Rule 8 (embedded browser), Rule 10 (renderer isolation, Streamdown `CLEAN`/links/images, `view-frame` sandbox, terminal Run button, preview bridge, browser access), Rule 14 (views & boards).
- [docs/dev/testing.md](../docs/dev/testing.md) — `startApp()`, `quiet`, `PINE_DESKTOP_*`, `PINE_PERF=1` (`view-perf`), `PINE_LIVE=1`.
- [docs/references/desktop.md](../docs/references/desktop.md) — Owner-facing docs.
