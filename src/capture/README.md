# src/capture

Captures one side into a run. One page load feeds every artifact the run asks for. Spec section 4 (R4.2) and section 6.

`capture({configPath, side, label, runsRoot, artifacts, packs})` returns the run, run directory and
manifest path. It loads and freezes project configuration. It starts Chromium
on the host. Install `@playwright/test` and its Chromium browser first.

Each target and viewport gets an isolated browser context. Capture stores one
navigation response status and the requested artifacts. Screenshots are the default.
Optional artifacts are HTML response bytes and HTTP metadata. It blocks nonlocal requests in
all frames and popups. A side with `remote: true` reads its own origin with GET and HEAD,
drops frames and subresources of other origins without failing, and blocks a top-level
navigation, popup, redirect or non-read method that leaves it. It blocks requests that submit data. It checks redirect
destinations before network access. It does not save cookies or credentials.
A remote side with `userAgent` sends that User-Agent on every request (R3.4). The run
settings record it. It is not part of the settings hash, like the certificate option.
A remote side with `challenge: "cloudflare"` also sends a POST that is not a navigation to
`/cdn-cgi/challenge-platform/` on its own origin, when each path segment below it holds only letters, digits and `._~:+=-` (R3.5). A redirect of
that POST fails the capture. Every other non-read request still fails.
A remote run stops at a `cf-mitigated` header on an own-origin response, or a 403 or 429 on the page
(R3.6). That capture fails with `REMOTE_EDGE_STOP`; the later ones fail with `RUN_STOPPED` and send nothing.
A screenshot capture with `lazyImages` off counts the visible lazy images that did not load (inside the selected elements for a `selector` target) and stores `warnings: [{ code: "LAZY_IMAGES_NOT_SWEPT", count }]` when the count is above 0 (R5.11). The count is capped at 1000 and enters no hash. `capture`, `run`, `before` and `after` print one stderr line for it. Reader and rules: `src/report/warnings.js`.
A screenshot capture of a `selector` target counts the matches of each selector and stores `warnings: [{ code: "SELECTOR_MULTIPLE_MATCHES", count }]` when the highest count is above 1 (R5.17). The capture still takes the first match. The read is `countSelectorMatches` in `settle.js`. It changes nothing on the page and enters no hash.
A screenshot capture with masks reads the boxes of every mask match and of the captured area, and stores `warnings: [{ code: "MASK_COVERS_TARGET", count }]` when the masks cover at least 95 % of the area (R5.18). The read is `readMaskCover` in `settle.js`. The pure rule is `mask-cover.js`. Nothing enters a hash.
`capture({..., keepExisting})` (R5.13) needs a `remote: true` side. For each cell it looks for an earlier `complete` run of the store, newest first, whose side declaration, settings hash, `tools` list, target declaration, selected artifacts, provenance and `recipe` all equal the new capture's. It then copies the stored files into the new run and adds `kept: { runId, at }` and the warning `REFERENCE_KEPT`. `keep.js` holds the pure rules. `keep-store.js` lists the runs and copies the files: it rebuilds each path from IDs, refuses a symbolic link, and checks the PNG header and the stored byte counts. The content index must also pass its gzip CRC and parse as JSON, decompressed up to 16 MiB (#347). A cell that selects `behavior` is captured fresh. No hash changes.
`capture({..., retries})` takes 0 to 2 (R5.14). With N above 0, a failed cell runs again up to N times, only for a transient error: a Playwright `TimeoutError`, the capture deadline, or one of six Chromium network errors. `retry.js` holds the closed list and the pure loop. The wait is 1000 ms times the attempt. A cell that succeeds on a retry stores the warning `CAPTURE_RETRIED`. No retry enters a hash or `recipe`. A failed request for the page itself that Node reports as a reset or an early close is aborted with the matching Chromium code, so the retry check sees the real class.
A remote capture records each request it aborts and keeps, per resource type and origin, as `dropped` (R3.8). The record has no path or query. It holds at most 50 entries.
A side with `thirdParty`, local or remote, sets the mode for a GET or HEAD frame or subresource of another origin (R3.10): `"drop"` aborts it and keeps the capture, `"block"` fails the capture. Unset, a local side blocks and a remote side drops. A top-level navigation and every non-read method still fail. The value is part of the settings hash. A dropped request enters the `dropped` record on either side.
A side with `allowOrigins`, local or remote, also reads the named HTTPS origins with GET and HEAD for the named resource types (`stylesheet`, `font`) (R3.9). A navigation never uses the list. A redirect from an allowed origin must end at an allowed origin. A local side verifies the certificate of these origins through a separate verifying context. The list is part of the settings hash.
Service workers are blocked. HTTPS errors are ignored for local DDEV certificates.
Channels that the context route does not see are guarded too (R3.13): Chromium runs behind a loopback proxy that closes every connection (`startDeadProxy` of `src/design/claude-design.js`), with a bypass for the own hosts a permitted redirect may reach only (`captureChromiumArgs` in `helpers.js`), and an init script removes WebRTC, WebTransport, `WebSocketStream`, `fetchLater` and `SharedWorker` from every frame (`CAPTURE_GLOBALS_SCRIPT`). Playwright routes only the first URL of a redirect, so the browser follows a permitted redirect to the own side itself through that bypass. An `allowOrigins` origin is not on the bypass list: for a subresource the route follows the redirect chain in Node, at most 5 hops, with the checks of R3.9 on each hop, and without the cookies of the own side. A chain that stays on the own side goes back to the browser unchanged. A stylesheet at the end of a chain reaches the browser as an `@import` of its final URL (`cssImportOf`), a font with only the headers that describe its body (`thirdPartyResponseHeaders`). The guards enter no hash.
WebSockets are blocked, including local sockets. Version 0.1 captures a static
state. It does not permit socket traffic. This policy is part of the settings
hash. Playwright 1.49 or newer is required for the socket guard.
The run records these fixed browser settings in its capture settings hash.
It records the actual Chromium version as well as the Playwright version.

DDEV origins require a nearest ancestor `.ddev` directory. Capture runs
`ddev describe --json-output` before Playwright loads. The description must
show a running project and the configured host. A stopped project stops
capture with "The DDEV project is not running (status: stopped). Run ddev
start." No browser starts and no run directory exists. Capture then runs
`ddev mutagen sync` once before browser work. A wrong checkout or sync
failure stops capture.

`capture({..., targets, viewports})` takes lists of IDs. The run captures only the selected cells and records
`selection` in `run.json`. `settings` keeps the full lists, so no settings hash changes (R4.5). `selection.js`
holds the pure logic. `run.state` is `complete` when every selected cell is captured.

The manifest starts as partial and updates atomically after each capture.
The screenshot timeout bounds the complete target operation, including font
settlement. A timeout closes its browser context before the next target starts.
Failures retain diagnostics and omit PNG paths. A failed result keeps the run
partial. HTTP errors can retain screenshot evidence. Original PNG dimensions
and device scale factors remain explicit. Images have a 40 million pixel limit
and a 30000 pixel height limit. Selector screenshots use the first match. That match must be visible.

Opt-in HTML and status reuse the navigation response (R4.2).
Each response artifact has its own provenance and failure state.
A failed requested response artifact keeps the run partial. HTML and status
can run without a screenshot. Completed response evidence survives a later
screenshot failure. Raw HTML stays local and has a 2 MiB storage limit.

A target can set `selector` to a string or an array of 1..50 selectors.
A string keeps the element screenshot path. An array captures the union of
the first match for each selector. Each match must be visible. A missing
match fails capture.
A union outside the viewport uses a document clip. The image limits apply
before capture, including the device scale factor.

Set `box: "content"` on a target to omit CSS padding and borders. Content
clips round outwards to CSS pixels. Transformed content boxes are unsupported. Content targets with reserved
scrollbar gutters or automatic/scrolling overflow are unsupported.
The default remains the border box. Page screenshots do not accept `box`.
New scoped modes require settled animations when `disableMotion` is true.
An active animation fails capture before the crop uses unstable geometry.

Each new screenshot records a scope hash. Comparison also checks the stored
target selector and box. A changed scope is incompatible for that target.
Changes to another target do not change this result. Recorded acceptance
binds the same scope to the raw screenshot bytes. Paths can differ between
sides. Titles and paths do not define screenshot geometry (R4.4, R13.11).

Settlement stays opt-in. Set `lazyImages: true` in a settle recipe to sweep
the page before capture. The sweep has limits of 50 steps, 30000 CSS pixels,
and 1000 visible images. Image load and decode each have a 2-second limit.
An unfinished load or growing page fails capture. A broken image stays
available for content checks. The sweep restores the original scroll position.
Each scroll of the sweep, and the restore, is instant, so a page with
`scroll-behavior: smooth` does not animate it. Scroll-driven state, such as a
header that hides a strip, is back in its top state before the screenshot
(R5.9, #353). By default no settle step runs again after the restore. The
engine version stays `1`; whether R5.6 needs a raise here is an open owner
question.

A page whose scroll-driven state reverts asynchronously (a debounced scroll
listener, a timer) is still scrolled at the screenshot. A recipe with
`lazyImages: true` can set `afterSweep` to at most 20 selectors (R5.15). After
the restore, capture waits until the first match of each selector is visible,
with the timeout of the wait selectors, then for fonts and two animation
frames. `normalizeConfig` refuses a non-empty effective list without
`lazyImages: true`, for each target on each browser side. A list on the side
is valid when each target sets `lazyImages: true` in a later layer. With
`targetSource` the side recipe is the effective one, so the side check runs. A
hidden selector fails the capture. The stored `error.code` is
`CAPTURE_SETTLEMENT_FAILED`, as for a pin with no match, and the message names
the selector. `AFTER_SWEEP_NOT_VISIBLE` is the internal code that keeps that
message.
`settlePage` records the pending selector in `progress.afterSweep`, so a
capture deadline during the wait gives the same failure. The failure is not
transient (R5.14).

`hide` (R5.21) is a list of at most 50 selectors. `hideStyle` in `hide.js`
builds one `visibility: hidden !important` rule for each selector, and the
screenshot passes it as the Playwright `style` option. The configuration
refuses `{`, `}`, `;`, `@`, `/*` and `*/` in a selector, an open bracket,
parenthesis or quote, and a trailing backslash (`hideSelectorProblem`). All
rules share one style sheet, so one selector cannot end its rule, start
another, or swallow the later rules. A descendant with its own
`visibility: visible` still paints, and so does an element with an inline
`visibility: visible !important`. The content and layout settings leave `hide`
out, like the masks.

A recipe can set `reveal` to at most 20 `{action, selector}` steps. Actions
are `click`, `hover`, and `focus`. They run before wait selectors. A reveal
cannot navigate another page, open a popup, or submit a request.

A recipe can set `pin` to at most 20 selectors (R5.12). After the reveal and wait
steps and before the lazy-image sweep, each match gets an inline
`position: static !important`. A selector with no match fails the capture. The
step sends no request and does not change the engine version.

Targets can set partial `settle` overrides and `settleBySide` overrides for
configured sides. Scalar options inherit. An explicit array replaces the
inherited array. The report timeline shows the global recipe and target
overrides (R5.4). Screenshot, content, and behavior comparison bind the
effective recipe. A changed recipe is incompatible for that target.
Defaults retain their previous capture hashes.

## Packs (`--packs`, R13.51)

`capture --packs` runs the packs of the `packs` key that have a page step. Today this is `a11y`. The step runs on the page that capture already has open, after settlement and content, and after the screenshot when there is one, before the behavior steps. A remote side refuses `--packs` before a browser starts. It adds no navigation and no request, and the request policy and the timeouts stay as they are. `src/packs/select.js` plans the run and `packs.js` runs it.
Each result is a sidecar `<pack>/<target>/<viewport>.json` and an index `captures[].artifacts.<pack>`. A pack that is missing (axe-core is not installed) or broken stores the reason and makes the run `partial`.
`run.packs` records `selected` and `skipped` (a pack with no page step). It exists only when the flag is set. The selection is not in the settings hash or in the comparable tools. Without the flag nothing here runs (R5.1).
`--packs` with no `packs` key fails before a run directory exists.
## Styleguide targets

With `targetSource` in the configuration, `capture` first reads `<mount>/api/components` of the named side (one GET, no redirect).
It makes one `component` target for each entry and stores the list in the run settings.
The run manifest holds `targetSource` with the count and the IDs that have no fixture.
It reads before any run directory exists, so a bad catalogue leaves no run. `--side` must be the side of the source.
A component with `has_styleguide: false` makes no target and sends no request. The manifest lists it under `targetSource.noFixture`, and the report and `summary` list it as "no fixture".
With `variants: true` it also makes one target for each variant. With `pages: true` it reads `<mount>/api/pages` (a second GET) and makes one `page` target for each page.
See `src/styleguide/README.md`.

## Durations (R6.40 to R6.42, #520)

`timings.js` holds the pure cell timer and the reader of R6.42. `captureOne` starts the timer with the step `navigate` and moves it at each step: `html` and `status` (through `storeResponse`), `settle`, `content`, `screenshot`, `layout`, `packs` and `behavior`. Each return and each failure stores `timings: { ms, steps }` in the entry; a failed entry holds the step that failed with its time up to the failure. With `--retries`, the capture loop sets `ms` to the time of every attempt and wait; `steps` stays that of the last attempt. A kept entry (R5.13) and a `RUN_STOPPED` entry get no `timings`. The last write of `run.json` adds `timings: { ms }` for the run. The clock is `performance.now()`; tests pass `dependencies.clock`. `timings` enters no hash.

A behavior step gets `ms` only when it ran. A `skipped` step and a step of a contract that does not apply had no time, so they have no `ms`, never 0. The readers of a snapshot and of a stored comparison drop an `ms` outside R6.42.

## New layers of 1.9 (section 6, "New layers")

A layer of 1.9 is a capture artifact with its own sidecar and entry (`src/layers/`). Its read-only step runs after the
screenshot, the layout read and the packs, before `behavior`, on the one navigation of the cell. Each failure fails that
artifact only. The settings hash of a layer binds its version and its own settings, and enters no other capture hash.
`--keep-existing` never copies a cell that selects a layer.

- `console` (R6.65, #532): `console.js` attaches the listeners before the navigation and ends the window after the last
  read-only step. The bounded log is `src/console/collect.js`.
- `security` (R6.68, #533): `security.js` records the `http:` requests from the navigation on and reads the navigation
  response, the cookies of the context and the settled DOM once, before the console window ends.
- `aria` (R6.71, #534): `aria.js` reads the aria snapshot of the scope of the screenshot after it.
- `consent` (R6.60 to R6.62, #531): `consent.js` takes each decision of the route from the navigation on. The consent
  action runs after the read-only steps, with its own time limit (the rest of the window plus 8000 ms). A write or a
  navigation to another origin of the click fails `consent` only. A popup of the click is closed and recorded.
- `interaction` (R6.74 to R6.77, #535): `interaction.js` runs the keyboard, zoom, reflow and motion probes last, with a
  time limit of 10000 ms. After a navigation of the consent action they are `skipped`.

## Progress (R6.44 to R6.46, #521)

`progress.js` holds the rules of `runs/<id>/progress.json`. `createProgressWriter` writes the file at the start, when a step of R6.40 starts (the cell timer tells it), when a cell ends, at least every 5 seconds and once at the end. Between the first and the last write it writes at most once each 250 ms; a write inside that window waits for its end and carries the latest values. `capture` writes each file as a temp file in the run directory plus a rename. A failed write prints one warning on stderr and changes nothing else. `acceptProgress` is the reader rule of R6.46 and `derivedState` gives `stalled` for a running file older than 30 seconds.

`progress-file.js` holds `failEndedProgress`. `after` calls it when it stops after its capture and before its report (R6.44).

The option `onStarted` of `capture` runs once, with the run ID, after the first write of the file and before the first cell. The commands pass the refresh of the store viewer (R10.24). Its time counts in `timings.ms` of the run (R6.40). Measured 2026-12-27 on a 4-core Xeon 2.1 GHz cloud container, Node 22.23, with 20 synthetic reports of 3 viewports: 343 to 423 ms with 10 targets in each report, 2.9 to 3.1 s with 100 targets (5 refreshes each). The refresh reads every report twice, as the refresh at the end does.

`estimateRemaining` (R6.45) uses the mean cell `ms` of this run, else of the newest earlier run with state `complete`, the same side and the same `settingsHash` and timings in every cell (`progress-history.js`), else none. The walk reads at most the 20 newest runs by capture run ID and 64 MiB in all, with the file rules of R6.41 (`readRun` of `src/query/durations.js`).

Measured 2026-12-15, Intel Xeon 2.10 GHz, 4 cores, Node 22.23.5, Linux container, three runs each, 20 runs of another side so the walk reads all of them: 20 runs of 12 cells 15, 8 and 8 ms; 20 runs of 2000 cells (about 3.2 MB each, 64 MiB in all) 134, 128 and 155 ms. The walk runs once, before the first cell.
