# Tests

pine moves fast. Layout, visuals, wording, and UI structure change every week. Tests must survive
that churn without breaking. A test that fails because a label was reworded, a panel moved, a
color shifted, a canvas animation changed, or a doc paragraph was edited is not protecting the
product: it is a tax on every commit.

Every test must pass one check before it is written: **would this still pass if a designer rebuilt
the entire visual layout and a writer rewrote all the copy, while the underlying behavior stayed
the same?** If the answer is no, rewrite it against behavior or delete it.

## What we test: Ground Rules and Functionality

Organize tests into three tiers, always testing at the lowest layer that holds the contract:

| Tier | What it covers | Command | Budget (local) |
|---|---|---|---|
| **1. Ground Rules & Security** | Every security boundary (`AGENTS.md`: sandbox, taint, approvals, tool gating, path/symlink containment, SSRF/redirects, secrets, HTTP/CSRF/Origin, Electron preload/CSP/view-frame, SSH access/pairing/relay limits) and core daemon/storage invariants. | `npm run test:rules` | < 10 s |
| **2. Functional Contracts** | Daemon behavior, agent runs, delegation, boards, swarms, schedules, sources, MCP/ACP, worktrees, undo, cleanup, desktop store (`openPage()`), web/relay/mobile protocols. | `npm test`, `desktop`: `npm run test:unit` | < 30 s root, < 15 s desktop |
| **3. Real App Boundaries** | Only what requires a real Electron window: app boot & bridge, daemon start/attach/restart/self-update, renderer security (`outside-content`, `view-frame`, `prefs`). | `desktop`: `npm run test:app` | < 60 s (with build) |

### Tier 1: Ground Rules (pinned hard)

These are non-negotiable invariants. Assert them strictly and let them fail loudly:

- **Security boundaries** (`AGENTS.md`): workspace/symlink containment, sandbox confinement, tainted-turn gating, approval bypass prevention, secret redaction and non-persistence, HTTP auth/Origin/CSRF/path checks, SSRF & redirect blocking, MCP/tool collision gating, terminal escape sanitization, Electron renderer isolation (`nodeIntegration: false`, CSP, view-frame sandbox), SSH pairing/access/relay limits.
- **Data & lifecycle integrity**: atomic config/prefs writes, SQLite store durability and cleanup, worktree isolation, undo/revert safety, daemon start/stop/restart without leaked processes or FDs.
- **Wire & storage contracts**: control API payloads, event schemas, cross-platform `/` paths in stored/API data, protocol framing and size limits.

### Tier 2: Functional Contracts (lean and behavior-driven)

Test **what the software does**, not how it looks or phrases its output:

- **Core daemon & features (`test/*.test.ts`)**: use `harness()` (`test/support/harness.ts`) with an isolated temp home, in-process daemon, and scripted mock model. Test the main happy path, key edge cases, and failure handling. Do not write dozens of micro-tests for every minor flag or wording permutation.
- **Desktop page behavior (`desktop/test/page/*.test.ts`)**: use `openPage()` (`desktop/test/support/page.ts`) to drive `desktop/src/model.ts` against a real in-process daemon in plain Node (no Electron, no DOM). Assert store state (`store.asking`, items, tabs, groups, settings), control-API effects, and persisted state.
- **Pure logic (`test/*.test.ts`, `desktop/test/*.test.ts`, `web/test`, `web/relay/test`, `mobile/test`)**: import the module and call it directly. No daemon, no subprocess, no window.
- **Terminal UI (`test/tui.test.ts`)**: run on `FakeTerminal` in-process. Assert core behavioral contracts only (rendering/streaming, cancelling a run, approval approve/deny, clean terminal restore, escape sanitization, slash-command effects). Do not script long interactive menu walkthroughs.

### Tier 3: Real App (`desktop/test/app/*.test.ts`)

Keep this list tiny (~7 files). Add a file only for behavior that cannot exist without Electron:

- App launches, connects over the bridge, and displays a reply (`start.test.ts`).
- Main process daemon lifecycle: `attach.test.ts`, `restart.test.ts`, `self-update.test.ts`, `prefs.test.ts`.
- Renderer security boundaries: `outside-content.test.ts`, `view-frame.test.ts`.

Manual benchmarks and live-hardware checks (`view-perf`, `browser-live`, `voice-live`) are opt-in
(`live:` / `perf:`) and never block normal runs or CI.

## Forbidden

Reject or delete any test that does any of the following:

- **Visuals, canvas art, animations, and themes.** No assertions on canvas drawing details, sprites, sky colors, seasons, camera zoom, Bezier curves, theme palettes, or visual polish. Bundled canvas views get one smoke test verifying they load and draw empty and active state without throwing.
- **Layout and UI chrome geometry.** No assertions on widths, heights, split percentages, drag zones, cascade offsets, font sizes, margins, sidebar section ordering, lens folding, or incidental DOM structure/classes.
- **Walking the UI.** Never click/type through Electron or a long TUI key sequence to verify logic that belongs in the store, control API, or a pure function.
- **Exact prose and copy assertions.** Never assert full sentences of UI copy, tool explanations, notices, or error prose (`assert.match(out, /long exact sentence/)`). Assert structured fields (`status`, `kind`, `state`, `value`, `tone`), data the test supplied, or a short 1–3 word stable token (e.g. a fingerprint, `http`, `refused`, an ID).
- **Doc-wording & search-ranking pins.** Never pin dozens of natural-language queries to exact top-N BM25 doc rankings; prose edits will break them every commit. Test the search mechanics and a few stable chapter landmarks only.
- **Subprocess-per-case CLI storms.** Do not spawn a fresh `node src/cli.ts` process for every CLI subcommand and flag. Keep a few end-to-end CLI process tests (init/check, daemon lifecycle, service, `--ssh` safety) and test command logic in-process or against one shared daemon.
- **`sleep()` synchronization.** Never use `sleep()` to wait for async work or "let things settle". Wait deterministically with `until()` / `p.until()` or a scripted mock gate (`until`, `reasoningUntil`, `textUntil`). Any remaining real-time wait (such as testing a short expiry timer) must be <= 200 ms.
- **Shared state across tests.** No test may depend on a daemon, file, conversation, or window left behind by an earlier test.
- **Waiting on external or host services.** No real models, public network, host clipboard, system logs, or real browsers in normal tests.

## Size and Speed Discipline

Keep the suite small enough to stay fast and maintainable:

- **Root `npm test`**: target **< 30 s** local (< 90 s on CI).
- **Root `npm run test:rules`**: target **< 10 s** local.
- **Desktop `npm run test:unit`**: target **< 15 s** local (< 45 s on CI).
- **Per-test runtime**: under **2 s** locally. Any test that needs more must document why in a comment.
- **File size**: keep test files focused and concise (aim for <= 400–500 lines). Prefer one cohesive behavioral test that verifies a full contract over ten repetitive micro-tests.
- **Retries**: `scripts/test.mjs` re-runs up to 4 failed files alone once to catch runner CPU contention. A test that relies on retries is a bug: fix the race or remove the test.

## Cross-Platform Rules (Windows, macOS, Linux)

CI runs on Linux, macOS, and Windows. Every test must pass on all three unless the feature itself
does not exist on that OS:

- **Paths**: build expected native paths with `path.join` / `path.resolve` (and `fs.realpathSync` for `os.tmpdir()` on macOS). Where pine's API/config contract mandates `/`, assert `/` directly.
- **Line endings & case**: split with `/\r?\n/`. Never rely on case-sensitive or case-insensitive filesystems.
- **Temp & home**: always use `os.tmpdir()`, `os.homedir()`, or `harness()`. Never hardcode `/tmp`, `~`, or `$HOME`.
- **Open file handles on Windows**: close daemons, SQLite databases, servers, and child processes cleanly before deleting temp directories, and use `{ recursive: true, force: true, maxRetries: 5, retryDelay: 50 }` when removing temp folders. Use `assertPrivate` from the harness instead of raw POSIX mode checks.
- **Processes & shells**: spawn `process.execPath` with inline JS instead of `/bin/sh`, `cat`, `ls`, or `kill -9`. Swallow expected `EPIPE` on torn-down child stdin pipes.
- **OS-specific skips**: skip explicitly with a reason (`skip: process.platform === "win32" && "no sandbox on Windows"`). Never skip just to avoid fixing portability.

## Writing Good Assertions

```ts
// Good: assert store state, control-API result, and data the test supplied
const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } } } });
t.after(() => p.close());
await p.store.submit(p.tab(), mockMsg([{ tools: [{ name: "bash", args: { command: "echo hi" } }] }, { text: "done" }]));
await p.until(() => p.store.asking !== undefined, "approval prompt");
await p.store.decide(p.store.asking!, true);
await p.until(() => p.answers().length === 1, "reply after approval");

// Bad: brittle prose, sleep, or layout checks
await sleep(500);
assert.match(bannerText, /^Are you sure you want to let main run this command\?$/);
```

- Always pass a descriptive reason to `until(fn, "what was expected")` so timeouts explain what failed.
- In Playwright (`desktop/test/app/`), never pass an `ElementHandle` directly to `assert.equal` (it freezes on failure); assert `locator.count()` or `waitForSelector(..., { state: "detached" })`.
- Every new security fix must include a focused regression test that fails without the fix.
- When a CI failure comes from harmless copy, layout, or visual drift, fix or delete the brittle test; never re-pin it to the new wording.
