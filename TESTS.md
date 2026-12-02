# Tests

pine moves fast and its UI changes constantly. A test must survive that. A test that breaks when
a button is reworded, a sentence is rephrased, a color shifts, a box moves a few pixels or a
dialog becomes a card is not protecting anything: it is a tax on every commit. Those tests are
**forbidden**. So is a test that passes on the computer it was written on and fails on another
system, and a test that is slow enough that nobody waits for it.

Three things made CI red commit after commit, and the rules below exist to keep them out:

1. **Tests that walked the UI.** The app's behaviour was tested by clicking through its window.
   Every change to the page broke some of them, and the tests of a file followed each other in one
   window, so one failure took the thirty after it along.
2. **Tests that knew one system.** A path with a `/` in it, a file's mode, what a sandbox says
   when it refuses: written on a Mac, red on Windows or Linux, and found out after the push.
3. **Tests that waited for the computer.** A service of the system's own, a clock, a busy runner.
   A suite that takes half an hour is not read, and a red that arrives three commits late is
   nobody's.

The one question to ask before writing any assertion: **would this still pass if a designer
reworded the copy and rearranged the page, without changing what the software does?** If the
answer is no, the assertion is wrong: rewrite it to check the behaviour, not the surface.

## Where a test goes

Test at the lowest place that holds the behaviour. From the top, take the first that fits:

| What is tested | Where | How |
|---|---|---|
| A function: what it returns for what it is given (a parser, a check, a layout, a rule) | beside its kind: `test/*.test.ts`, `desktop/test/*.test.ts`, `web/test`, `mobile/test` | Import it and call it. No daemon, no window. |
| What pine does: an agent's run, the gate, the sandbox, the control API, a source, the CLI | `test/*.test.ts` | `harness()` (`test/support/harness.ts`): a home of the test's own, a daemon in this process, the scripted model server. |
| What the app's page does: what a message, an answer, an approval, a question, a tab, a setting becomes | `desktop/test/page/*.test.ts` | `openPage()` (`desktop/test/support/page.ts`): the page's real store on a real pine, in plain Node. No Electron, no browser, no DOM. |
| What only the real app can prove | `desktop/test/app/*.test.ts` | `startApp()` (`desktop/test/support/app.ts`): the real app through its window. A short list: see below. |

The page keeps what it does in its store (`desktop/src/model.ts`); a component draws what the
store holds and calls a method of the store when something is clicked. So the page's behaviour is
tested by calling that method and reading the store: "the approval is asked, and a yes lets the
turn go on" is `store.asking`, `store.decide(...)` and the tab's items. Nothing about how it
looks is in such a test, so nothing about how it looks can break it. It runs on every system, in
a fraction of a second.

When behaviour lives in a component and cannot be reached this way, move it into the store (or a
module of its own) and test it there. That is a better page, not a workaround. Do not reach for
the window instead.

### The real app: a short list

A test may start the app only for what exists nowhere else:

- that the app starts, reaches its pine through the bridge and draws an answer (one test);
- what the app's main process does with a pine: starts it, attaches to one, leaves or stops it,
  starts it again, updates itself around it;
- a security boundary of the real renderer: what an answer may load or run in the page, the view
  frame's sandbox, that the page holds neither Node nor the token.

Everything else is not on the list: that a button is there, what a dialog says, how a setting is
found, the keyboard, focus, scrolling, dragging, a narrow window, a theme. None of it gets a test
through the window. What of it is behaviour is the store's, and tested there; what of it is looks
is looked at (Storybook, the app itself), not tested.

Each of these tests starts an app, a home and a pine of its own and closes them: none needs what
another left. They are few on purpose (about a dozen): adding one needs a reason from the list
above, said in the comment at the top of its file.

The terminal UI is tested on `FakeTerminal`, in this process. It is a UI all the same: assert on
what a key did (the state, the call it made, data the test supplied on the screen), not on the
wording of a line or the column something stands in.

## Forbidden

An agent must not add a test that does any of these. A reviewer must reject one that does.

- **Walking the UI to test behaviour.** No test clicks, types and reads its way through the
  window to check something the store, the control API or a function decides.
- **A test that needs another test.** No test relies on what an earlier one left behind: a
  window, a daemon, a conversation, a file. Every test makes what it needs and ends it. A file
  whose tests "follow each other" fails as a whole.
- **Pixel and layout assertions.** No widths, heights, font sizes, font-size ratios, margins,
  paddings, offsets or coordinates. Layout is the design's to change.
- **Exact UI copy.** No asserting a full sentence of on-screen prose, and no anchored
  (`/^…entire sentence…$/`) matches on a label, heading, status line, explainer or toast. Wording
  is the writer's to change.
- **Screenshot / visual-diff regression.** No image comparison that fails on any rendered-pixel
  change. (Saving a screenshot as a debugging artefact is fine; asserting on one is not.)
- **Incidental DOM shape.** No asserting tag names, class names, element nesting depth or child
  order that the feature does not actually depend on.
- **Order and timing that the code does not guarantee.** No sleep to make a race come out right,
  no delay that is "long enough", no asserting an order the implementation is free to change,
  and no assertion that needs to catch something while it happens (see it at work, then see it
  done): assert what is true once it is over.
- **Waiting for the computer.** No test depends on a service of the system that is shared with
  everything else on it and answers when it likes: the system's log, a notification server, the
  clipboard, a real browser, the network. Such a thing gets a stand-in, and the one test of the
  real thing is a `live:` test that the ordinary run skips.

## Required

Assert on what the software *commits to*, which outlives the UI:

- **State and structure the code owns.** A field of the store, an item's kind and state, a
  route's response, a stored value, a tool call and its arguments, what the model was sent. In
  the few tests of the real app: `data-slot`, `data-state`, `data-item`, `role`, `aria-*`. These
  change only when behaviour changes. If a state is visible only in prose, give it a
  machine-readable form (a `state` field, a `data-state`) and assert on that.
- **Data the test itself supplied.** A name, message, count or id the test fed in is a stable
  contract: matching it back is fine, because the test controls it.
- **The established rule, in full.** Invariants are meant to be pinned hard: a security property,
  a protocol, an API shape, a documented behaviour (the files in `docs/references/`, the rules in
  `AGENTS.md`). Assert these exactly and let them fail loudly: that is their job. A changed
  invariant is a real change, not churn.
- **A distinct outcome by its stable token, not its sentence.** When a test must prove the *right*
  error or state was surfaced, match the one distinctive token (a fingerprint, `over http`,
  `not installed`, a `value`/`tone` field), not the whole message. Loosen the wording, keep the
  distinction.
- **A failure that says what was there.** A wait that runs out names what it waited for and what
  it found instead (`until(fn, "what")`, `p.until`). "Timed out" is not a failure message.

## Three systems

pine runs on Windows, macOS and Linux, and CI runs the tests on all three. A test written on one
of them must not assume it. A test that passes on a Mac and fails on Windows for a reason that has
nothing to do with what it tests is fragile in the same way a pixel test is.

- **The same test on every system.** A test's world is made the same everywhere: the harness
  turns off what only one system has (macOS's log of what a sandbox refused), so that a command
  that is refused reads to the test as it does on the other two. What differs by system for good
  reason is matched by what all of them say (`refused` in the harness), never by one system's
  words.
- **Paths.** Never write a path with a separator in an expected value. Build what you expect the
  way the code builds it (`path.join`, `path.relative`, `path.sep`), or compare after
  `path.normalize` / `path.resolve` on both sides. Where pine *hands a path out or keeps one* (a
  control API answer, an event, a tool result, a value stored in a configuration file) it uses
  `/` on every system: that is the product's contract, so the fix for a `\` there is in the
  product, and the test then pins `/`. A path that is opened on this computer stays native and is
  compared natively.
- **Line endings and case.** Split lines with `/\r?\n/`. Do not rely on a file system telling
  `A.txt` from `a.txt`, nor on it not doing so.
- **Temp, home and the environment.** `os.tmpdir()`, `os.homedir()`, `harness()`: never `/tmp`,
  `~` or `$HOME` written out. macOS's temp folder is a link (`fs.realpathSync` it before comparing),
  Windows' has a short and a long name.
- **Files in use, and their modes.** Windows refuses to rename, replace or delete a file another
  process has open. A test that swaps a file under a running stand-in retries for that moment, and
  a clean-up removes with `force` and does not fail the test. A file has no mode bits on Windows:
  assert them with `assertPrivate` (the harness), not with a number.
- **Shell, programs and signals.** No `/bin/sh`, `ls`, `cat`, `kill -9` or a signal's name in a
  test that is to run everywhere: start `process.execPath` with a script, and end a process with
  what the harness gives. Links (`fs.symlinkSync`) need a right on Windows that a runner may lack.
- **What a system cannot do.** A test of something one system does not have (the sandbox on
  Windows, a Swift helper off a Mac) skips itself with the reason, in words
  (`skip: process.platform === "win32" && "no sandbox on Windows"`), never silently and never by
  failing. Everything else runs on all three: do not skip a test because making it portable is work.

Before pushing a test, read it once as each of the three systems would. You cannot run the other
two at your desk, and CI will: a red there is found by reading the failed job's log
(`gh run view --log-failed`), not by pushing again and hoping.

## Fast

A suite is read only while it is fast. These are the budgets on a desk; a change that breaks one
is looked into like a failure.

| Suite | Command | Budget |
|---|---|---|
| pine | `npm test` | a minute |
| the app without the app | `npm run test:unit` in `desktop/` | twenty seconds |
| the real app | `npm run test:app` in `desktop/` | a minute, the build included |

- A test that takes more than a few seconds has a reason that is written beside it.
- No sleep above a few hundred milliseconds, and none to "let things settle": wait for the
  condition (`until`, `p.until`). `PINE_TEST_PATIENCE` multiplies how long a wait may take on a
  slow runner, never what is waited for.
- No real model, no network, no real browser, no download.
- A test file runs beside the others: port 0, temp folders, nothing shared.
- A file with a failure is run again, alone, by the runner. One that passes then is named in the
  output and does not fail the run. That is for a wait that ran out on a busy computer, and it is
  not a place to keep a test that fails now and then: such a test is fixed or removed.

## In practice

- **A page test** (`desktop/test/page/`):

  ```ts
  const p = await openPage({ agents: { main: { agent: { approve: ["bash"] } } } });
  t.after(() => p.close());
  await p.store.submit(p.tab(), mockMsg([{ tools: [{ name: "bash", args: { command: "echo hi" } }] }, { text: "done" }]));
  await p.until(() => p.store.asking !== undefined, "the approval to be asked");
  await p.store.decide(p.store.asking!, true);
  await p.until(() => p.answers().length === 1, "the answer after the yes");
  ```

  Find the store method a click calls by reading the component (`grep` for `store.` in it).
  `p.call` is another UI's hand on the control API, `p.reload()` the page opened again,
  `p.focus()` the window coming to the front, `p.load("commands.ts")` another module of the page
  with this page's store, `p.toasts` and `p.outside` what the page said and asked of the world
  outside. A turn is held where the test wants to look at it with a function on a scripted step
  (`until`, `reasoningUntil`, `textUntil` in `baseline/tests/mock.mjs`), never with a delay.
- Backend notices (swarm/goal lifecycle, status lines) carry a stable `status`/`kind`/`state`
  field; the human `note` is prose. Assert the field.
- Confirmations and pickers: assert the choices offered (`value`, `tone`, that a destructive
  action and a cancel exist), not the dialog's title or body copy.
- When an assertion on text is genuinely about behaviour (a privacy guarantee that a name does
  *not* leak, that an error reached the page at all), say so in the assertion message and match
  the smallest token that proves it.
- In a test of the real app, never hand an object of the browser driver to an assertion:
  `assert.equal(await page.$(sel), null)` freezes the test process when the element is there,
  because the failure message prints the whole handle. Count instead
  (`assert.equal(await page.locator(sel).count(), 0)`), or wait for the state
  (`waitForSelector(sel, { state: "detached" })`).
- A new security property needs a test that fails without the code that provides it.
- Commit a test by its file's name. A checkout may hold somebody else's work in progress.

A test that fails on CI for a harmless wording, layout or system difference is a bug in the test.
Remove it or rewrite it to the rules above; do not re-pin it to the new copy, and do not move the
behaviour's test up to the window to make it pass.
