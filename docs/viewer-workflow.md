# Viewer workflow and navigation map

Status: design authority for issue #148. The specification adopts the decided rules through R10.3 to R10.5, R10.10 and R10.13 to R10.15. It is not yet the state of `frontend/`; implementation follows in issue #148. A change to a rule or a path in this file is Tier 3. A record of an approved decision is Tier 1 (`docs/vision.md`, Design authority, rule 6). It serves principles 1, 2 and 3 of `docs/vision.md` (V1 to V4 in `PRODUCT.md`) and R10.1, R10.11, R10.13. Sample data comes from `example-site`.

## Who uses the viewer

| Reader | Situation | Job | What goes wrong today |
| --- | --- | --- | --- |
| Developer (primary) | Gets a link from an agent, a task or a colleague. Opens it in a desktop browser. | See the exact finding. Decide: fix, mark as a known difference, mark as noise, pass it on. | The link opens a report, not the finding. The report title is always "before → after". The capture date sits inside a closed "Capture details". |
| Project lead (secondary) | Opens the home to check the state of the latest run. | Answer "is the latest run clean, and what changed since the last one?" | The list has no verdicts. The answer needs two reports opened. |
| Agent | Reads bounded JSON (`summary`, `query`, `report.json`). | Find a difference, verify it, fix it, measure again. | Not a viewer user. The viewer must not change this interface. |

## Entry points

1. **Finding link.** The developer opens a link to one finding. The page shows that finding with the same view state as the sender. This is the main entry.
2. **Report link.** A link to one comparison opens its Overview.
3. **Directory root.** The publish directory opens the Home (history of comparisons).
4. **Viewer with no data.** The viewer loads the adjacent `report.json` first. It reads `index.json` only when `report.json` is missing: HTTP 404, or HTTP 2xx with an HTML body (R10.10, R10.13). When both are missing, it shows an empty state, "Open a report", with the source form of R10.10. This is the only place that asks for a file or a URL. A viewer copy with an adjacent `report.json` (a `report --export` directory) opens that report directly and has no Home.
5. **Live link.** A link with the hash `#live/...` opens the Live page with the same target, sides, viewport, layout, zoom and scroll sync as the sender (R10.17). The frames show only when the viewer runs under `serve --live` (R10.18). Otherwise the page shows the command that starts it.

## Map

```mermaid
flowchart TD
  F[Finding link] --> EV
  R[Report link] --> OV
  D[Directory root] --> HOME
  S[Viewer with no data] --> OPEN[Open a report]
  OPEN --> OV

  HOME[Home: history of comparisons] -->|open a row| OV
  OV[Report: Overview] -->|open a page cell| EV
  OV --> FD[Report: Findings]
  OV --> RI[Report: Run info]
  FD -->|open a finding| EV
  EV[Report: Evidence for one finding] -->|change viewport, artifact, mode| EV
  EV -->|copy link, copy command, copy bundle| DEC[Decision actions]

  OV -->|breadcrumb| HOME
  FD -->|breadcrumb| HOME
  RI -->|breadcrumb| HOME
  EV -->|breadcrumb: Overview| OV
  OV -->|older or newer| OV

  L[Live link] --> LIVE
  HOME -->|header: Live| LIVE
  OV -->|header: Live| LIVE
  FD -->|header: Live| LIVE
  RI -->|header: Live| LIVE
  EV -->|header: Live| LIVE
  LIVE[Live: one target, two sides, one viewport] -->|change target, side, viewport, layout, zoom, scroll sync| LIVE
  LIVE -->|swap: space bar or button| LIVE
  LIVE -->|copy: Measure this view| MEAS[Measurement command]
  LIVE -->|breadcrumb| HOME
  LIVE -->|breadcrumb in a viewer copy| OV
```

## Rules for every path

- One way home: the breadcrumb, always first in the content column. A viewer copy with an adjacent `report.json` has no Home item.
- One way sideways: older and newer comparison, in time order.
- One way up: from Evidence, the breadcrumb returns to the Overview.
- From Live, the breadcrumb returns to the Home, or to the Overview in a viewer copy with an adjacent `report.json`.
- Browser Back steps through views. A view change adds a history entry.
- The app never changes the active view without saying why.

## Decision actions

On a finding the page shows four labelled actions: Fix (copy the link), Known difference (copy the command), Noise or unstable (copy a re-capture command) and Pass on (copy the link). Decided by the owner on 2026-10-20 (#153, D15).

The viewer is a static application. It cannot run a command or write a file. A decision action therefore produces text for the person to use:

| Decision | What the viewer offers | What exists today |
| --- | --- | --- |
| Fix | Copy the link. The task or the agent gets the same view. | The link holds only `#r-<id>`. |
| Known difference | Copy the command `test-kit record-known REPORT --config FILE --target ID --viewport ID --artifact screenshot|html|status|content --cause ID --reason TEXT`. The viewer fills in the report, target, viewport and artifact. `--config`, `--cause` and `--reason` stay placeholders. The person adds them and runs the command. R5.3 and R11.5 say recording must not be a viewer action: copying text does not record anything. Decided by the owner on 2026-10-22. | The command exists. The viewer does not build it. |
| Allowlist entry (an unexplained absolute finding only) | Copy the command `test-kit record-allowed REPORT --config FILE --target ID --check ID --viewport ID --fingerprint HASH --reason TEXT --owner TEXT`. The viewer fills in the report, target, check, viewport and the `evidenceFingerprint` of the finding (no `--viewport` for a finding that has none). The fingerprint selects exactly that finding, so two findings of one check, target and viewport each get their own text. `--config`, `--reason` and `--owner` stay placeholders. Copying text records nothing: recording stays a command (R5.3, R9.12). A finding that is already explained gets no such action. The action shows its reason, and no text, for a finding with no `evidenceFingerprint` (a `lighthouse-budget` finding: change the budget in the config). Owner decision of 2026-11-06 (#331). | The command exists. The viewer does not build it. |
| Noise or unstable | Copy the command `test-kit run --config FILE --target ID --viewport ID` with the target and viewport filled in. The person runs it and sees whether the difference stays. Copying the command stores nothing. The run stores its evidence as any run does. A stored noise mark is not part of 1.0. Decided by the owner on 2026-10-22. | The command exists. The viewer does not build it. |
| Pass on | Copy the link. Later: an evidence bundle (issue #149). | None. |

## Deep link grammar (R10.14)

`#r-<report id>/<view>/<target id>/<viewport id>/<artifact>/<finding id>?mode=<mode>`

Each part is percent-encoded. In an export with an adjacent `report.json` the `r-<report id>` part is dropped.

- `view`: `overview`, `evidence`, `findings`, `info`.
- A missing or empty part takes the first valid value for its position. The report id must pass `validId`. The viewer matches target, viewport and finding ids against the open report, so the reserved target id `@project` is valid. A present but unknown part shows a message and opens the Overview of that report. A finding id selects the first finding with that id in report order (report data is untrusted).
- The hash stays under the page origin. It never carries a URL.

## Live page (R10.17, R10.18)

Owner decisions on #445, 2026-11-26: 1A, 2A, 3A. Issue #444 holds the plan.

The developer rebuilds a page and wants to click through the reference and the new site. The Live page shows one target of the config on two sides at one viewport, as live pages. It replaces a hand-written page with two frames that a project kept beside the config.

| Part | Rule |
| --- | --- |
| Pickers | Target, side A, side B, viewport. The lists come from the config through `/live.json`. The viewer checks each id and drops an entry that fails. A design side is not offered. A target with a `null` path on a picked side is not offered. |
| Layout | `swap` (default): one frame. The space bar and a button swap the sides. The space bar swaps only when the focus is not in a form control and not in a frame. The scroll position carries over as a ratio of the page height. `side-by-side`: two frames. Scroll sync `on` (default) or `off`: with `on`, a scroll of one frame scrolls the other to the same ratio of the page height (#468). The control shows only side by side. When a frame does not answer the scroll script, the page says that the scroll does not sync. |
| Scale | Each frame lays out at the viewport width and height in CSS px, then scales down as a whole. Side by side, one factor for both. The factor shows next to the viewport: `desktop · 1440 px at 46 %`. Zoom: fit (default), 50 %, 75 %, 100 %. Height: `viewport` (default) or `window` (#469): `window` keeps the width and fills the window height at the current scale, the factor line names the height (`desktop-l · 1600 × 1700 px at 71 %`), and the page says that elements sized by the viewport height grow and that a measurement uses the viewport height. The Live page uses the full window width, not the content column (`DESIGN.md`, Layout). |
| Frames | Each frame is sandboxed with no top navigation. Its `src` is the proxy origin from `/live.json` (`http://127.0.0.1:<port>` only) plus the target path. This is the one URL attribute that leaves the page origin. |
| State | The hash `#live/<target>/<side A>/<side B>/<viewport>?layout=&zoom=&show=&sync=&height=` holds it. An omitted side B is the first side that is not side A. A swap replaces the current history entry. Any other change adds one. |
| Measure this view | Copies `test-kit before ... && test-kit after ...` for exactly the shown cell. The button says that `before` replaces the stored baseline of that selection. It runs nothing. A server route follows later as its own Tier 3 change. |
| Without the proxy | No frame. The page shows `test-kit serve REPORT --live`. |
| Security | Each side has its own proxy origin, apart from the viewer. The proxy refuses a foreign `Host`, a cross-site request, a method other than GET and HEAD, a service worker, and a `same-site` request that is not a frame or page load. It drops the `Access-Control-*` and `Clear-Site-Data` headers of the side (R10.18). The viewer drops a side on its own origin or on a shared origin. The viewer accepts a scroll message only from the origin and the window of that frame. |

The Live page shows no class and no verdict. It is a look, not evidence (V3). The copied command makes the measurement.

## Decided points

The owner decided these on 2026-10-22:

- "Noise or unstable" copies a re-capture command. It stores nothing.
- The viewer builds the `record-known` command text (see the table above).
- Content and Speed are evidence types of the Evidence view (R10.4, issue #155).
- Behavior is an evidence type of the Evidence view too (R10.4). Decided on 2026-10-22.
- A report with `meta.scope` shows one scope line in the report header, on every view: "Scope: 2 of 63 targets, 1 of 4 viewports. 250 cells skipped." The full lists sit in "Run details". A skipped cell is not a target. A report with no `meta.scope`, no `noFixture` and no valid capture warning shows no line (owner decision of 2026-11-05, #287, option C).
- A report whose runs list `noFixture` components adds one sentence to the same header line: "Not compared: 3 components have no fixture." The list sits in "Run details" (in the closed "Scope details" disclosure on the other views). A report without `noFixture` shows nothing new. The count equals `summary` (owner decision of 2026-11-05, #290).
- The Checks list shows the allowlist entries of the target beside the overrides, with the check, the status, the reason, the owner, the expiry and a short fingerprint (ADR 0004, section 7, point 3). An unexplained absolute finding gets a fifth decision action, "Allowlist entry", after "Known difference": it copies the `record-allowed` command and records nothing. A finding that is not absolute still shows four actions (owner decision of 2026-11-06, #331).
- A report whose rows hold capture warnings (`row.warnings`, R5.11) adds one last sentence to the same header line: "Capture warnings: LAZY_IMAGES_NOT_SWEPT in 3 cells (12 in all)." Each cell, in the Overview matrix and on Evidence, shows one line with the detail: "A: LAZY_IMAGES_NOT_SWEPT (7) · B: none". A report without a valid warning shows nothing new. The counts equal `captureWarnings` of `summary`. The viewer adds no badge, no filter and no verdict from a warning (owner decision of 2026-11-06, #329).
- The Live page and its hash form `#live/...` (owner decisions on #445, 2026-11-26: frames on their own proxy origin, the proxy only with `serve --live`, and "Measure this view" copies a command; R10.17, R10.18).
- Any future change to the adopted view set or the deep link grammar needs a new owner decision and a specification change.
