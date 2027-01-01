# Viewer workflow and navigation map

Status: design authority for viewer 2.0 (milestone 2.0, roadmap #5, gate 5). The owner accepted variant M of the design canvas as the binding design on 2026-12-06 (#515). Since wave 2.0-R (R10.50) `frontend/` holds the 2.0 viewer (R10.20). The specification wins where it disagrees; R10.20 to R10.98 hold the viewer rules, R10.21 maps every requirement outside section 10 that names a 1.x view to its 2.0 place, and R9.14 holds the viewer part of Record decision. A change to a rule or a path in this file is Tier 3. A record of an approved decision is Tier 1 (`docs/vision.md`, Design authority, rule 6). It serves principles 1, 2 and 3 of `docs/vision.md` (V1 to V6 in `PRODUCT.md`). Sample data comes from `example-site`.

A line marked **Open point** is not binding until the owner decides it (`docs/vision.md`, Design authority, rule 1).

## Who uses the viewer

| Reader | Situation | Job |
| --- | --- | --- |
| Developer (primary) | Starts a run and keeps the viewer open, or gets a link to one finding. Desktop browser, sometimes a phone. | Follow the progress of a run, then see what needs a decision when its report exists (R10.24, owner decision of 2026-12-15 on a card in the project thread). Decide each item: OK, not OK, not sure yet. |
| Project lead | Opens Runs to check the latest run. | Answer "what is still open, what got fixed, what got slower since the previous run?" |
| Designer | Opens a component or a site layer (contrast). | Check a component against the design file and the token color pairs. |
| Agent | Reads the CLI and bounded JSON (`summary`, `query`, `report.json`, 1.8 commands). | Not a viewer user. The viewer must not change this interface. |

## Screens

The canvas screen names are in brackets. The data that each screen needs is in #506 (1.8 Data) and #507 (1.9 New layers). A screen part whose data does not exist in the report says "not in this report" and names the 1.8 or 1.9 item that adds it. "Not set up" stays reserved for a test the project has not switched on. It never shows sample data.

| Screen | Holds | Reached from |
| --- | --- | --- |
| **Runs** (M0) | The running run with progress and the estimate (no results before the report, R10.24); finished runs, newest first, with result, delta against the previous run and time; unexplained over the last 8 runs; run time over the same runs. Filters: All, With differences, Incomplete, one for each pair kind (R10.25). | Navigation; directory root |
| **Run review** (M3) | The progress of a run while it runs. Once the report exists, the review screen of that report below it. | Run chip; a row of Runs |
| **Review screen** | The changes to decide, the evidence of the selected change, the three decisions, and "About this run" (section "Review screen"). | A finished row of Runs; any evidence link with a finding to decide in its scope, unless it names an explained finding (R10.94) |
| **Tests** (M1, atlas) | Components and pages by test type, with the result of the last finished run and the time against the median. | Navigation |
| **Component** (M2) | Tabs Overview, Tests, Where used. The tests of the component, the last 10 runs, time on the component, what is set up. | A row of Tests; a component on a Page or in the components panel of Live; the review screen; Evidence next to an adjacent `report.json` |
| **Page** (M-Page) | Tabs Structure, Tests, History. The page as a whole; the components found by the class prefix; for each component its styleguide result and its behavior contract on this page. | A row of Tests; "Where used" of Component; the review screen; Evidence next to an adjacent `report.json` |
| **Evidence** (M5, M7, M8, M10, M-Flow, M-Map, M-Contrast) | One item of one run: the viewport row, the evidence of the type (screenshot comparison, behavior steps, page evidence tabs, design overlay, flow paths, map checks, contrast texts), the run strip of the cell. It has no decision. | "About this run"; the viewport row, the other results of the cell, the "where it fails" grid, the run strip and the unexplained results without a finding of the review screen; an evidence cell of Tests, Component, Page or a site layer, the last comparison of Live, and a finding link. Each opens the review screen when its scope holds a finding to decide. A link that names an explained finding always opens Evidence (R10.94) |
| **Site layers** (M-ContrastSite, M-Speed, M-Readability, M-Health) | One fact over all pages: contrast, speed, machine readability, site health. By page, worst first; by cause (color pair, column of a template); drill-down to one page. Exceptions only; the rest folds. | Tests (a layer column; a cell of it opens the layer of that page, R10.85); navigation inside Tests; "About this run" next to an adjacent `report.json` (R10.60) |
| **Live** (M4) | One page on two sides as live pages. No class, no verdict. | Navigation; "Open in Live" of the review screen, Evidence and Page; a Live link |
| **States** (M9) | No data ("Open a report", R10.10), empty store, run failed, side not reachable, loading, Live without the proxy, run seems stalled. | Any screen |

The map of test layers (M-Layers) is a planning picture, not a screen.

A viewer copy next to a `report.json` (a `report --export` directory, R10.11) opens the review screen of that report directly. It has no Runs list and no Tests history; the header path starts at that run.

## Map

```mermaid
flowchart TD
  ROOT[Directory root] --> RUNS
  LL[Live link] --> LIVE
  RL[Report link] --> REVIEW
  FL[Finding link] -->|a finding to decide| REVIEW
  FL -->|any other finding| EV

  NAV{{Header: Tests · Runs · Live · run chip}}
  NAV --> TESTS
  NAV --> RUNS
  NAV --> LIVE
  NAV -->|run chip| PROG

  RUNS[Runs] -->|running row| PROG[Run review: progress]
  RUNS -->|finished row| REVIEW[Review screen]
  PROG -->|the report exists| REVIEW
  REVIEW -->|1, 2, 3 and j, k| REVIEW
  REVIEW -->|Copy for the agent| TEXT[One text with all decisions]
  REVIEW -->|About this run, a viewport, another result, where it fails, a run of the strip: a finding to decide| REVIEW
  REVIEW -->|the same links: any other| EV
  REVIEW -->|an unexplained result without a finding| EV
  REVIEW -->|Open the component| COMP
  REVIEW -->|Open the page| PAGE
  EV -->|Open the component, adjacent report| COMP
  EV -->|Open the page, adjacent report| PAGE
  REVIEW -->|About this run of the last finished run: matching results| TESTS
  REVIEW -->|About this run, adjacent report| LAYER

  TESTS[Tests atlas] -->|component row| COMP[Component]
  TESTS -->|page row| PAGE[Page]
  TESTS -->|layer, or a cell of a layer column: the layer of that page| LAYER[Site layer]
  COMP -->|component on a page| PAGE
  PAGE -->|component| COMP
  TESTS & COMP & PAGE & LAYER -->|evidence cell with a finding to decide| REVIEW
  TESTS & COMP & PAGE & LAYER -->|any other evidence cell| EV

  EV[Evidence of one item] -->|viewport, type, mode| EV
  EV -->|viewport or type with a finding to decide, Open the finding to decide| REVIEW
  EV -->|Open in Live| LIVE
  REVIEW -->|Open in Live| LIVE
  PAGE -->|Open in Live| LIVE
  LIVE -->|components panel| COMP
  LIVE[Live] -->|Measure this view| MEAS[Copy measurement command]
  LIVE -->|Last comparison: a finding to decide| REVIEW
  LIVE -->|Last comparison: any other| EV
```

## Rules for every path

- One way up: the path in the header. Each part is a link to its level.
- One way across: the navigation Tests, Runs, Live, always in the header (in the bottom bar at 390 px).
- One way to the current run: the run chip, while a run is running.
- j and k move to the next and previous change of the review screen. The page says "1 of 3 to decide" (R10.29).
- Browser Back steps through views. A view change adds a history entry. A swap on the Live page replaces the entry. So does a change of the filter, the viewport or the search of Tests (R10.63), and of the tab or the sort of Component and Page (R10.64, R10.65, owner decision of 2026-12-26).
- The app never changes the active page or item without saying why. A run that ends does not move the person: the Run review shows "finished" and keeps the item in focus.
- A finished result names its run: "results of the last finished run (09:12)". During a run, Tests, Component and Page show the last finished run and say so.

## Review screen

Approved by the owner on 2026-12-29 (#698, option 1). The rules are R10.90 to R10.95. It replaced the screens Finished run and Exceptions, the cards, the decision groups and Collected.

| Part | Holds |
| --- | --- |
| List (left) | The run sentence and the scope line. How many changes are left. One row for each change: what changed, where, its parts, its decision. A part, a target or a viewport can be split off and decided alone. |
| Evidence (right) | The changed area before and after, the viewport row of the item with the class of each viewport, the other parts, the measured values, where it fails and what is different there. |
| Decisions (bottom) | This is OK (1), Fix it (2), Not sure yet (3). Always in view. |
| About this run (closed) | The delta line, fixed since, slower than usual, the lists of the explained, the oracle, the unclassified and the not measured results, near misses, run details. Matching results are one line with their count. |

The viewer is a static application. It cannot run a command or write a file. The person decides, "Copy for the agent" gives one text with all decisions, and the agent runs the commands. Recording stays a command (R5.3, R11.5). A decision covers the findings that its row names and no other (R10.92). When "This is OK" cannot explain each of them, the screen names the others before the decision, and the text lists them as still open. A decision marks the row and opens the next open change. The same decision a second time takes the mark away. A key decides nothing while the focus is on another item: another row, or a result of "About this run" (R10.29).

A decision belongs to one content of one report. When a run gets a newer report, Run review links to the earlier one while its decisions are not copied. When the store no longer lists the earlier report, Run review says that its decisions are gone. When the same report gets another content, the review screen says that the decisions on the earlier content are gone.

| Decision | What the text for the agent holds | When it applies |
| --- | --- | --- |
| This is OK (1) | The first command that applies to the finding: `record-known` with one line for each viewport (R7.3), `record-decision` with `report-only` for a layout difference (R9.14), `record-allowed` for an unexplained absolute finding with an `evidenceFingerprint` (R9.12). | When R7.3, R9.12 and R9.14 let at least one finding of the change be explained. Never for a speed budget (R9.12). Else the screen says why it is absent. |
| Fix it (2) | The finding, its link, and that it gets a fix and a new run. For a layout difference also `record-decision` with `implement`, where R9.14 allows it (a design value, no decision yet, a complete artifact): it labels the difference and never explains it (gate 8, 2026-12-15). | Every finding. |
| Not sure yet (3) | The finding and its link. For "Noise or unstable" also `test-kit run --config FILE --side ID --target ID --viewport ID` with the compared side of the report, or the other side when that one is a design. | Every finding. The capture command needs an item with a viewport and at least one side that is not a design (R10.40). |

Each decision also names the command that returns the evidence: `query` where it answers for the type and the viewport, else `bundle` for the finding, such as a screenshot (R10.93 for `query`, R11.10 for `bundle`).

`--config`, `--cause`, `--reason`, `--owner` and `--output` stay placeholders. The cause, the reason and the owner come from the person (R10.93). The config is the config file of the project. The output is a folder for the evidence files. A value from the report reaches the text only when it passes the rules of R10.41, else the text counts it as left out.

## Deep link

Decided at gate 8 (#581, 2026-12-15; R10.26). 2.0 adds links for Runs, a run, Tests, a component, a page and a site layer. The viewer keeps `#r-<report id>/<view>/<target id>/<viewport id>/<artifact>/<finding id>?mode=` for the evidence of one finding, so every 1.x finding link still opens its evidence, and adds `#runs`, `#run/<run id>` (the Run review of a running run; a finished run opens through `#r-<report id>`), `#r-<report id>/exceptions` and `#exceptions` (both open the review screen, R10.94), `#tests`, `#component/<id>`, `#page/<id>` and `#layer/<id>`. `#tests` keeps its filter, viewport and search in a query, `#tests?filter=&viewport=&q=` (R10.63), `#component/<id>?tab=&sort=` and `#page/<id>?tab=` keep the tab and the sort (R10.64, R10.65, owner decision of 2026-12-26), and `#layer/<id>?page=<target id>` opens a layer filtered to one page (R10.85). Each part is percent-encoded. A report id passes `validId`; the other ids are matched against the report data, as in R10.14, so `@project` works. The hash never carries a URL. `#live/...` stays as in R10.17. `artifact` also takes `a11y` (Accessibility) and `layout` (Design) (owner decision of 2026-12-26, R10.26). The `mode` values change with the screenshot modes of `DESIGN.md` (Side by side, Slider, Difference, Blink); an old link with `mode=overlay` opens Side by side and says so.

## Live page (R10.17, R10.18)

Owner decisions on #445, 2026-11-26: 1A, 2A, 3A. Issue #444 holds the plan.

The developer rebuilds a page and wants to click through the reference and the new site. The Live page shows one target of the config on two sides at one viewport, as live pages. It replaces a hand-written page with two frames that a project kept beside the config.

| Part | Rule |
| --- | --- |
| Pickers | Target, side A, side B, viewport. The lists come from the config through `/live.json`. The viewer checks each id and drops an entry that fails. A design side is not offered. A target with a `null` path on a picked side is not offered. |
| Layout | `swap` (default): one frame. The space bar and a button swap the sides. The space bar swaps only when the focus is not in a form control, not on a button or a link, and not in a frame. The scroll position carries over as a ratio of the page height. `side-by-side`: two frames. Scroll sync `on` (default) or `off`: with `on`, a scroll of one frame scrolls the other to the same ratio of the page height (#468). The control shows only side by side. When a frame does not answer the scroll script, the page says that the scroll does not sync. |
| Scale | Each frame lays out at the viewport width and height in CSS px, then scales down as a whole. Side by side, one factor for both. The factor shows next to the viewport: `desktop · 1440 px at 46 %`. Zoom: fit (default), 50 %, 75 %, 100 %. Height: `viewport` (default) or `window` (#469): `window` keeps the width and fills the window height at the current scale, the factor line names the height (`desktop-l · 1600 × 1700 px at 71 %`), and the page says that elements sized by the viewport height grow and that a measurement uses the viewport height. The Live page uses the full window width (`DESIGN.md`, Layout). |
| Frames | Each frame is sandboxed with no top navigation. Its `src` is the proxy origin from `/live.json` (`http://127.0.0.1:<port>` only) plus the target path. This is the one URL attribute that leaves the page origin. |
| State | The hash `#live/<target>/<side A>/<side B>/<viewport>?layout=&zoom=&show=&sync=&height=` holds it. An omitted side B is the first side that is not side A. A swap replaces the current history entry. Any other change adds one. |
| Measure this view | Copies `test-kit before ... && test-kit after ...` for exactly the shown cell. The button says that `before` replaces the stored baseline of that selection. It runs nothing. A server route follows later as its own Tier 3 change. |
| Without the proxy | No frame. The page shows `test-kit serve REPORT --live`. |
| Security | Each side has its own proxy origin, apart from the viewer. The proxy refuses a foreign `Host`, a cross-site request, a method other than GET and HEAD, a service worker, and a `same-site` request that is not a frame or page load. It drops the `Access-Control-*` and `Clear-Site-Data` headers of the side (R10.18). The viewer drops a side on its own origin or on a shared origin. The viewer accepts a scroll message only from the origin and the window of that frame. |

The Live page shows no class and no verdict. It is a look, not evidence (V3). The copied command makes the measurement.

**Added in 2.0** (canvas M4):

| Part | Rule |
| --- | --- |
| Components panel | A collapsible panel at the left lists the components found on the page from the component map of the last comparison report (class prefix, #506 item D4, R10.72). Key `[` shows or hides it. The panel draws nothing inside a frame, and it needs no message from the proxy script (owner decision of 2026-12-18 on a card in the project thread: panel from the report only; names over the component boxes inside a frame are a Backlog item). Without the map the panel says "not in this report" and names `components.classPrefix`. |
| Height | `viewport` (default) or `window` (#469, owner decision option A, 2026-11-27). The Live hash holds it as `height=viewport\|window`, so the view stays reproducible (V2). |
| Last comparison | A line names the last comparison of this page and links to its evidence. It shows no class on the frames. |
| Header | The page states "live pages, not evidence · no verdict here". |


## Decided points

These decisions of 1.x stay valid in 2.0 unless this file says otherwise. Where a line names a 1.x view (the Overview matrix, the Evidence view, Run details), the same text shows in its place now: a cell of Tests, the Evidence screen, the review screen and its "About this run" (R10.21, R10.90). Finished run, Exceptions, the decision cards and Collected ended with 2.1. Where a line names one of them, read "the review screen". Where a line names a decision action, read the decision that covers it: "This is OK" for Known difference, Record decision `report-only` and Allowlist entry, "Fix it" for Fix and Record decision `implement`, "Not sure yet" for Pass on and Noise or unstable. A cell of Tests stays short: it shows its class and its state, and no warning line and no size line (owner decision of 2026-12-29, #673). The 1.x view set (Overview, Evidence, Findings, Run info) and the breadcrumb are replaced by the screens and paths above (gate 5).

The owner decided these on 2026-10-22:

- "Noise or unstable" copies a re-capture command. It stores nothing.
- The viewer builds the `record-known` command text (see the table above).
- Content and Speed are evidence types of the Evidence view (R10.30, issue #155).
- Behavior is an evidence type of the Evidence view too (R10.30). Decided on 2026-10-22.
- A report with `meta.scope` shows one scope line with the result of a finished run: on Finished run, and on Run review when it shows that result. No other screen shows it (owner decision of 2026-12-29, #673): "Scope: 2 of 63 targets, 1 of 4 viewports. 250 cells skipped." The full lists sit in "Run details". A skipped cell is not a target. A report with no `meta.scope`, no `noFixture` and no valid capture warning shows no line (owner decision of 2026-11-05, #287, option C).
- A report whose runs list `noFixture` components adds one sentence to the same header line: "Not compared: 3 components have no fixture." The list sits in "Run details". A report without `noFixture` shows nothing new. The count equals `summary` (owner decision of 2026-11-05, #290).
- The Checks list shows the allowlist entries of the target beside the overrides, with the check, the status, the reason, the owner, the expiry and a short fingerprint (ADR 0004, section 7, point 3). An unexplained absolute finding gets a fifth decision action, "Allowlist entry", after "Known difference": it copies the `record-allowed` command and records nothing. A finding that is not absolute still shows four actions (owner decision of 2026-11-06, #331).
- A report whose rows hold capture warnings (`row.warnings`, R5.11) adds one last sentence to the same header line: "Capture warnings: LAZY_IMAGES_NOT_SWEPT in 3 cells (12 in all)." Each cell shows one line with the detail on its decision card and on Evidence: "A: LAZY_IMAGES_NOT_SWEPT (7) · B: none". A report without a valid warning shows nothing new. The counts equal `captureWarnings` of `summary`. The viewer adds no badge, no filter and no verdict from a warning (owner decision of 2026-11-06, #329).
- The Live page and its hash form `#live/...` (owner decisions on #445, 2026-11-26: frames on their own proxy origin, the proxy only with `serve --live`, and "Measure this view" copies a command; R10.17, R10.18).
- Any future change to the adopted view set or the deep link grammar needs a new owner decision and a specification change.
