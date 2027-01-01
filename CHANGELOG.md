# Changelog

Versions follow semver. Each release uses an immutable git tag.

## [Unreleased]

### Added

- An accepted difference stays in force until it changes (R5.22, #730). A record of `record-known` now holds the pair kind and the two sides. It explains a later `diff` or `after` while the files of both sides and the settings are exactly the same. Before, the next `after` showed the same difference again. Migration: a stored record keeps its one pair, so accept the difference once more in a later pair. Version 2.1 and older refuse a configuration, a report or a stored run with a new record (a run holds the configuration of its capture), so update each copy of a project.

### Fixed

- `diff` and `bundle` refuse a 16-bit PNG with more than 20 million pixels (R11.10, #738). Such an image takes twice the memory for each pixel. The limit of 40 million stays for the other images, and the captures of the kit have 8 bits. Both commands also refuse a PNG with a bit depth or color type that PNG does not define: such a file could take about 4 GB.
- `summary`, `query --changes` and the viewer are faster for a report with many findings without a viewport (#680). With 30,000 viewports and 30,000 lint findings, `query --changes` takes less than 1 second (2.1.1: 18 seconds). With failed captures and 5,000 of each, it takes about 1 second (2.1.1: 1,000 of each do not finish in 45 seconds). The time for findings other than lint still grows with viewports times findings, also with failed captures: on a loaded Mac, 20,000 of each take 14 seconds with failed captures and 50 seconds with unexplained findings.

### Documentation

- The reviews of a pull request are smaller: a script sets their number, their scope and the effort of Codex (`docs/process.md`, section 4, "Size of a review"). The package does not change.

## [2.1.1] - 2027-01-01

A security patch for a run, a report or a store that somebody else made. No new check, command or option. The report keeps schema version 4.

**Migration from 2.1.0:** run `before` again after the update, as after each update that changes `package-lock.json` (R13.13). The captures of the kit itself stay valid. `diff` and `bundle` now refuse a screenshot file that no capture of the kit makes, for example one that is higher than 30,000 pixels.

**Security:** #725, #726 and #727 are fixed. #680 is fixed in part: a report with many findings without a viewport is still slow. When the captures failed too, a report of 232 KB keeps `query --changes` busy for more than 45 seconds. 2.1.0 has the same slow case. The release review found one more low finding: a 16-bit PNG takes up to twice the memory of an 8-bit one, about 2 GB in `diff` (#738). #681 stays as a documented risk (R3.13). The older issue #511 (only the first hop of a redirect chain is checked) stays open.

### Fixed

- Security, for a run, a report or a store that somebody else made:
  - `diff` and `bundle` check a PNG before they decode it (R11.10, #726). An interlaced file with more data than its size allows, a second header, an image without a pixel, a height over 30,000 pixels, a palette of more than 256 colors and more than 100,000 chunks are refused. They could take more than 1 GB of memory. A valid interlaced PNG still works.
  - A FIFO in place of a report, a run, a design file or a file of the store no longer makes a command wait without an end (#727).
  - A long run of digits in a color or a length of a layout file takes linear time (#725).
- `summary`, `query --changes` and the viewer no longer scan the whole report for each target, viewport and finding (#680). A hostile report of 11 MB took about 30 seconds and now takes less than one. The answers do not change. A report with many findings without a viewport is still slow, most of all when the captures failed.

### Changed

- The viewer is built with Vue 3.5.48, Vite 8.4.6 and Vitest 5.1.2. Nothing changes in its look or its behaviour.
- The kit is tested with Playwright 1.66.1. The peer range stays `>=1.49`. A project that updates Playwright gets another browser, so an old run and a new run are `incompatible` (R8.9): run `before` again.

### Documentation

- The README has a section on the project status and names `query --changes`. The status table of the specification shows what 1.1, 1.8 and 1.9 built (#692).
- The specification names a risk of a capture: a hostile site can exhaust the memory of the process with a compressed response (R3.13, #681).
- The specification has the rule that keeps an accepted difference in force until it changes (R5.22, #730). This version does not hold the code: a record of `record-known` still covers one exact pair of runs.

## [2.1.0] - 2026-12-31

The viewer gets one review screen: a person decides each change once, on one page, and copies one text for the agent. All screens use the stock look of shadcn-vue. No new check or artifact runs by default (R5.1), and the report keeps schema version 4.

**Migration from 2.0:** a project changes nothing in its configuration. Reports of 2.0 and their links still open. Two cases need an action, both under "Fixed": a baseline that was made while the configuration held `known_diffs` records, and a project that imports a file of a retired package.

**An accepted difference can come back.** A record of `record-known` belongs to the exact pair of runs that it compared (R5.2), so the next `after` shows the same difference again. A record of `record-allowed` or of `record-decision` with `report-only` stays in force for later runs while its finding or its design value stays the same (R9.12, R9.14).

**Trial:** `main` at `c671243`, the commit before the fix of #722, ran in a downstream project on a local site with 3 targets and 2 viewports (#706). The trial found #722. A small local site then proved the fix with the real commands. The commands of "Copy for the agent" hold a report path that starts at the store folder: run them from there, or correct the path. Not tried: `perf`, a remote side, `--live-remote` and `history --publish`.

**Security:** the release review (`docs/process.md` section 6, with a full audit) found no critical, high or medium finding. Low findings are open, all for a run, a report or a store that somebody else made, or for a hostile page: #680, #681, #725, #726 and #727. `query --changes` adds one more slow command to #680. The older issue #511 (only the first hop of a redirect chain is checked) stays open too.

### Added

- `query REPORT --changes [--max-targets N]` returns the findings to decide, grouped into changes: the appearance of a target, a layout part of a target, or the same check with the same message (R10.91, R11.34, #702). It is additive. `summary` and the other queries do not change.
- **One review screen in the viewer.** It shows the changes to decide at the left, the changed area before and after at the right, and three decisions: "This is OK", "Fix it" and "Not sure yet". A part, a target or a viewport of a change can be decided alone. "Copy for the agent" copies one text with all decisions, their links and the commands that record them (R10.90 to R10.95, #703). "Link to this change" gives the link of the first finding when the change opens at another place. A link to a type without a finding to decide opens Evidence (R10.94).

### Changed

- The viewer uses the stock components and colors of shadcn-vue (R10.96 to R10.98, #700, #701, #705).
- The review screen replaces the screens Finished run and Exceptions, the decision cards and the Collected tray (#704). Migration: none. A link to a report, to `#r-<report id>/exceptions` or to a finding still opens it.
- The key `4` has no action. "Noise or unstable" is part of "Not sure yet".

### Documentation

- The specification and the design files describe the review screen and the stock look (R10.90 to R10.98, R11.34, #698).
- `scripts/update-stock-components.mjs` copies stock components of shadcn-vue and records their source (R10.96, #701).

### Fixed

- `after` keeps the baseline when `record-known` writes a record into the configuration (R5.2, #722). Before, it stopped with "Run before with this selection...". Migration: a baseline that was made while the configuration held `known_diffs` records needs `before` once more after the update. Without it, `after` stops, or it uses an older baseline that was made without records. Any other baseline stays valid.
- The ESLint rule `portadesign/no-deprecated-dependency` also reports a file inside a retired package (`tippy.js/dist/tippy.css`), a dynamic `import()` and `export ... from`. The longest entry of the list wins. A project that has such an import gets a new error (R13.40). An entry of a project's own `deprecated` list now matches its path and every path below it, not only the exact name. Migration: replace the import, or disable the rule for that line with the reason.

## [2.0.1] - 2026-12-29

One fix of the capture. No new option, no change of a default, no change of the report schema. The capture engine version stays 1, so a baseline of a page with `sizes="auto"` can differ once when `settle.lazyImages` is on. Run `before` again for it.

**Security:** the two low findings of 2.0.0 stay open (#680, #681).

### Fixed

- `settle.lazyImages` keeps the loaded file of an image with `sizes="auto"` (R5.9, #694). The sweep makes a lazy image eager, and `auto` does not work on an eager image, so the full-page screenshot requested another file and could show the image blank. The sweep now writes the rendered width after `auto` first. A baseline of such a page can differ once: run `before` again for it.

## [2.0.0] - 2026-12-29

Stable release of 2.0. It holds `2.0.0-rc.1` (commit b72f31f) and two corrected texts of the command line. The README and the documents are new. The details of each change since 1.6 are in the section `[2.0.0-rc.1]`.

New since 1.6:

- **A new viewer.** It shows the results to decide first, then the evidence of each item, the tests by page and component, one fact over all pages, and two sites as live pages. The finding links of 1.x still open.
- **What changed since the last time.** `delta` and `after --delta` list what is fixed, new, changed or open since an earlier report. `query --exceptions` shows where one check fails and what is different there. `query --near` lists the results close to their limit.
- **A running run shows its progress.** `status` and the viewer show the step and an estimate of the end.
- **An inventory of the tests.** `tests` lists what is set up and the last results of a component, a page or the whole site.
- **New artifacts and checks:** `console`, `security`, `aria`, `consent`, `interaction`, `site-files`, and the check group `machine-readability`. Nothing new runs by default (R5.1).

**Migration from 1.6:** a project changes nothing in its configuration. The report has schema version 4, and a 1.6 reader refuses it, so update every place that reads the reports. Do not run an older version on the same store: it replaces the viewer with its own. A script that reads the markup of the 1.x viewer must change; `report.json` is the interface for scripts. An export and a publish directory no longer hold Playwright traces. The allowlist file must be a regular file; a symbolic link is refused. Versions 1.6.1, 1.8 and 1.9 have no release of their own; 2.0.0 holds their work.

**Trial:** `v2.0.0-rc.1` was installed from its tag in a downstream project and run against 1.5.0 on a local site. The commands, a seeded change, the viewer and Live worked. Not tried there: `perf`, a remote side, `--live-remote` and `history --publish`. The findings are fixed or documented (#689).

**Security:** the release review (`docs/process.md` section 6, with a full audit of every security path) found no critical or high finding. Two low findings are open in milestone 2.0.1: the check of a hostile report can be slow (#680), and a compressed response can use much memory (#681).

### Changed

- The README is one page for a new reader, with pictures of the 2.0 viewer from the demo. The details are in `docs/configuration.md`, `docs/workflow.md`, `docs/evidence.md` and `docs/viewer.md`, and `docs/README.md` lists all documents (#616).

### Fixed

- The capture warning `LAZY_IMAGES_NOT_SWEPT` says where to set `settle.lazyImages`: on the side or on the target (R5.11, #689). The configuration refuses `settle` at its root.
- `--help` says what `--store` takes: a plain path relative to the folder of the config file, and for `status` and `query --durations` a path from the working directory (R6.41, R12.1, #689).

## [2.0.0-rc.1] - 2026-12-29

First release candidate for 2.0.0. It is not a stable release. `package.json` says `2.0.0`, so `--version` prints `2.0.0` for this candidate too; `npm ls @parisek/test-kit` shows the commit. 2.0.0 also holds the planned 1.6.1, 1.8 and 1.9 work; these versions have no release of their own. New since 1.6: the viewer 2.0, the delta between two reports, the progress of a run, the test inventory, near misses and exceptions, the new opt-in artifacts, and report schema 4. No new check or artifact runs by default (R5.1). **Migration:** a project changes nothing in its config. A 1.6 reader refuses a report of version 4, so update every place that reads the reports. A script that reads the markup of the 1.x viewer must change; `report.json` is the interface for scripts. An export and a publish directory no longer hold Playwright traces. The details are under "Changed" and "Fixed". The release security review (`docs/process.md` section 6, full audit of every security path) found no critical or high finding. Two medium and three low findings are fixed (#675 to #679). Two low findings are open in milestone 2.0.1: the check of a hostile report can be slow (#680), and a compressed response can use much memory (#681). #616 rewrites the README and the documents for 2.0 before the stable release.

### Added

- The site layers in the CLI (R10.80 to R10.86, R11.33, #579): `query REPORT --layer contrast|speed|readability|health` returns one fact over all pages of a report, by page (worst first) and by cause, with the cell of each page for the Tests atlas. It lists the exceptions and counts the rest. It says what it did not read, what the report does not record and what the run did not select, and it gives no score. The pure functions in `src/report/site-layers.js` are for the 2.0 viewer too.
- The site layers of the 2.0 viewer (R10.80 to R10.86, #579): `#layer/contrast`, `#layer/speed`, `#layer/readability` and `#layer/health` show one fact over all pages of the last finished run, or of an adjacent `report.json`, by page (worst first) and by cause. A row opens its Evidence. Contrast shows the color pairs on a ratio scale, speed shows the measure bar with the budget of the report and keeps two environments apart. Each layer says what it did not read, what the report does not record and what the run did not select, and shows no score. Site health shows the console and the consent counts of `summary` apart. Next to an adjacent `report.json` the folded line lists its pages. The Tests atlas has one column for each layer that the run selected; the contrast and speed columns read their files only after a click. `?page=<target id>` limits a layer to one page.
- The Finished run of an adjacent `report.json` links the site layers that the run selected (R10.60, #579). Smaller fixes in the 2.0 viewer (#577, #578, #579): Tests names an unknown viewport and leaves it out of the next link, trims the search, and opens for `#tests/...` with a notice; "Where used" counts only pages for "at least"; the tabs of Component and Page leave a key with a modifier to the browser; Live keeps its panel and comparison while a new report is read; the last "Show N more" moves the focus to the first new row.
- The store viewer index checks the `a11y` sidecars of a report (R10.16, R10.81, #579): a report with a sidecar that is missing, larger than 2 MiB or behind a symbolic link is listed without a path, with a warning, as a report with a missing screenshot is. The contrast layer of the 2.0 viewer needs these files in place. `tests` reads such a report as a gap, by the same check.
- The build of the 2.0 viewer (R10.20, #574): Vue 3, Tailwind 4 and the new dependency `reka-ui` 2.12.0, with the header frame, unit tests and a browser check under the viewer CSP.
- The hash router of the 2.0 viewer (R10.26, #574): pure parse and build functions for `#runs`, `#run/<run id>`, the 1.x finding link `#r-<report id>/...`, `#tests`, `#component/`, `#page/`, `#layer/` and `#live`. An unknown or invalid part shows a notice and opens the nearest valid level. The 1.x mode `overlay` opens Side by side. At the mobile width of 390 px the bottom navigation bar keeps the 2.75rem touch area inside the screen (R10.22, R10.28).
- Runs, sources and states of the 2.0 viewer (R10.23, R10.25, R10.27, #574): the viewer reads `report.json`, then `index.json`, by the rule of R10.10. Runs lists the reports newest first with title, local time, counts, the change against the next older run when the two compare, the filters All, With differences, Incomplete and one per kind, and the unexplained count and the run time over the last 8 comparable runs (the run time is read from the `report.json` of those rows; with none it says "no durations recorded"). It reads `index.json` again every 30 seconds while the page is visible. The states Loading, No data, empty store and a read error show in words.
- The running run in the 2.0 viewer (R10.24, R10.25, R10.27, #574): the viewer reads `runs[].progress` of `index.json` and the progress file of the run with the content checks of R6.46 (the rules of `src/capture/progress.js`). The header shows the run chip `Run <time> · <percent>`, Runs shows the running row above the reports, and `#run/<run id>` opens Run review with the cells done, the current step, the estimate with its end time and basis, and how to stop the run. A `#run/<run id>` with no readable progress opens Runs with a notice (R10.26). It reads the file every 2 seconds while running and every 10 seconds while stalled, and stops while the page is hidden. The states run failed and run seems stalled show in words. After `after` ends, it reads `index.json` until the report of the run is listed and links it; `run`, `before` and `capture` say that they write no report.
- The header path and the row thumbnails of the 2.0 viewer (R10.22, R10.25, #574): the header shows the path of the current level (`/ Run 09:40` on Run review), each part a link to its level. The item part follows with the Evidence screen. A Runs row shows the difference thumbnail of its worst cell at `preview.focus`, as in 1.x, with the path checked against the page origin and folder.
- The Evidence screen of the 2.0 viewer, step 1 (R10.30, R10.31, #575): `#r-<report id>/evidence/<target>/<viewport>/<type>` (and `#evidence/...` next to a report) reads and validates the report, and shows the item with its viewport row and the class of each viewport, the evidence type tabs (only the types the report indexes), and the screenshots A and B side by side with the pixel difference. An item, viewport or type that the report does not hold opens the nearest level with a notice (R10.26). The header path adds the item part (`/ Run 09:40 / hero · mobile · Visual`).
- The Evidence screen of the 2.0 viewer, step 2 (R10.31, #575): the screenshot comparison has the modes Side by side, Slider, Difference and Blink as links (`?mode=`), zoom Fit, 100 % and 200 %, "Mark changed areas" with "What changed" in words, and sync scroll for Side by side (on by default; the key s toggles it while the focus is in the comparison). Slider and Blink need two images of one recorded size; else Side by side opens and says why. Blink switches twice per second at most, has a stop button, and never blinks when the browser asks for reduced motion.
- The Evidence screen of the 2.0 viewer, step 3 (R10.21, R10.30, R10.31, #575): the viewport row shows each viewport of the report, and a viewport that the item lacks as "missing" without a link. A cell shows the sides A and B whose availability is not "ok" ("Availability not measured" when neither was measured), as 1.x does, and the diagnostic of the cell as text. Below the tabs, the "Checks" list of the item shows each finding outside the evidence types (for example `lint` or `a11y`), of the whole item or of the viewport in view, with its check, its place and "unexplained" or "explained · allowlist entry", and then the allowlist entries of the item with the check, the status, the reason, the owner, the expiry and a short fingerprint (R10.30, R9.12). A finding link that names a place the report does not hold shows the finding notice and the place notice. A cell or tab with no class reads "unclassified". The `@project` entry has no viewport row. The evidence tabs have 8 px side padding. Slider has a visible split line and a label, and a screen reader reads the split as "B 70 %, A 30 %".
- The Evidence screen of the 2.0 viewer, step 4 (R10.30, R10.33, R10.40, R10.66, #575): an unexplained result has its decision group and Collected in the context column, with the keys 1 to 4 while the focus is in the group. "Where it fails" shows the cells of the check as items by viewport, and the facts that differ between the failing and the matching cells, or "not in this report". "Runs of this result" shows the run strip of the cell and marks the shown report. A result to decide without a tab (for example `a11y` or `lint`) can be selected there. The cell shows its cause, its standing known difference and its capture warnings, and Checks counts the findings at other viewports. A finding of an item that an oracle judges reads "oracle" (#646).
- The Evidence screen of the 2.0 viewer, step 5 (R10.4, R10.30, R10.32, #575): the evidence of Content (each check on A and B, with the lines that one side only holds), HTTP (status, final path, redirect chain and request counts), HTML (the changed part after the rules or raw, and the rules in scope) and Behavior (the step table: expected, seen, result, time, the reason in words for a step that did not finish, step screenshots and the trace command). The viewer reads the comparison file of the report, at most 2 MiB, and shows it only when the validator accepts it.
- The Evidence screen of the 2.0 viewer, step 6 (R10.30, R10.34, R8.6, R8.7, R9.9, #575): Speed shows each metric on the measure bar with the range, the median and the budget of both sides, the change against the noise, the samples, the page weight, the LCP element, the blocked requests and the Lighthouse reports. Runs that must not be compared (R6.9, R6.10) stand apart, with the reason and without a change. The "Checks" list shows the state of each accessibility or lint result, the checks of the catalog with a finding and their count, and, folded, the checks without a finding or switched off, with the reason of the override.
- The Evidence screen of the 2.0 viewer, step 7 (R10.29, R10.30, #575): "2 of 5 to decide" with Previous and Next, and the keys j and k, move between the items to decide of the run. A tab shows its class with a short count of findings.
- The Evidence screen of the 2.0 viewer, step 8 (R10.26, R10.30, R6.48, #575): the Accessibility tab lists the axe findings by rule, apart from the results that axe could not decide, and the contrast texts on the ratio scale. The store viewer reads the contrast data; next to a single report the tab says that it is not served. The tab has its own link (`.../<viewport>/a11y`), and an old finding link opens it.
- The Evidence screen of the 2.0 viewer, step 9 (R10.26, R10.35, #575): the Design tab shows the design file and the site side by side or as an overlay, and the layout parts with their differences in words. A design pair without layout parts has the tab with its images. The tab has its own link (`.../<viewport>/layout`).
- Runs of the 2.0 viewer says "unclassified" for an item without a class (R10.25, #575). That includes an item whose evidence is missing or failed, which "incomplete" counts too.
- The Finished run of the 2.0 viewer, step 1 (R10.43, R10.29, #576): `#r-<report id>` (and the adjacent report.json) shows the run sentence (results, one evidence type of one cell, and the items they are in), the 1.x header line (scope, components without a fixture, capture warnings), the delta line, only for a `complete` delta (an `incompatible` one shows no line and no "Fixed since"), with "new baseline" next to "fixed", the cards to decide (one per unexplained scope, with what changed, the change against the previous run and "Open evidence"), the explained scopes, the scopes not measured, the folded count of the match cells (with "Open Tests" for the newest report), the folded count of the oracle and unclassified results, "Fixed since" with "Open evidence" on each item, and "Slower than usual" (R10.62): the components and pages above the median of the comparable older reports, or the reason why there is no median. The keys j and k move the focus between the cards, and the page says "1 of N to decide". A "Keys" button next to the keys (on Finished run and next to Sync scroll) opens the key help, which lists every key and turns the single-key shortcuts off; the choice stays in the browser storage (WCAG 2.1.4). One rule reads every single key: never with a modifier, never in a form field, a frame or editable text (a button or a link keeps the key), and Caps Lock gives the same key. The key s follows it.
- The Page screen of the 2.0 viewer (R10.65, R10.66, R10.67, #577): `#page/<id>` shows one page target of the last finished run with the tabs Structure (the components of the map for each viewport and side, each with its result in the styleguide and its behavior contract on this page; a side whose map is not complete says "not measured"), Tests (the state of each test type for each viewport, with Evidence links, and the check list of the absolute checks with its allowlist entries) and History (the run strip and the time against the median). An id that the last finished run does not hold opens Tests with a notice. Next to an adjacent `report.json` the Component and the Page open too (R10.60): from the Evidence of their item, with that report as the last finished run and without history. `pageMap` moves to `src/report/page.js`, which `tests --page` uses too.
- The Tests tab of the Page screen in the 2.0 viewer shows the rest of the check list over every viewport of the page (R10.30, R10.65, #577): the state of each absolute result, the overrides with their reason, and the other checks of the catalog.
- The Live page in the 2.0 viewer (R10.70, R10.71, R10.76, #578): `#live/...` opens the Live page of R10.17 inside the new shell, with the same hash form, pickers, layouts, scale, height, scroll sync, "Measure this view" and "Live without the proxy". It uses the full window width, the header shows "Live" as its path, and the sentence "live pages, not evidence · no verdict here" stands under the pickers. It opens without report data, because it reads only `/live.json`. The frame `src` stays the only URL that leaves the page origin, and the page accepts only the ready and scroll messages from the origin and window of its frame.
- The components panel and the last comparison of the Live page (R10.72, R10.73, #578): a panel at the left lists the components of the shown target and viewport from the map (R6.51) of the comparison report, for each shown side, with their count, "in the server HTML", the time of the report and a link to `#component/<id>`. Next to an adjacent `report.json`, as `serve REPORT --live` serves it, the link opens the Component of that report. It says "not measured", "not in the last run" or that the map needs `components.classPrefix`. The key `[` hides and shows it, and the choice stays in the browser storage (`test-kit-sidebar`, as the 1.x side list). With no stored choice, the components panel starts hidden at a window of 860 px or less. The comparison report is the adjacent `report.json`, else the newest report of the history walk that holds the cell; a line names its time and links the Evidence of the cell, or says "no comparison of this page yet". No component data comes from a frame.
- Side not answering and Open in Live (R10.74, R10.75, #578): when a Live frame has loaded and its side sends no ready message of the scroll script within 10 seconds, the page shows "Side did not answer" beside the frame, with the side, its proxy origin as text, the likely causes and a Retry that loads that frame again with the same `src`. The viewer asks each load of a frame with a number and the scroll script answers with it (R10.18 item 6), so an answer never counts for another page. It takes the place of the 1.x note that the scroll does not sync. A side whose frame stays keeps its state when the other side changes. Evidence and Page have "Open in Live", a link to `#live/<target>/<side A>/<side B>/<viewport>` built from the runs of the report (side B left out when both runs are on one side).
- The Component screen of the 2.0 viewer (R10.64, R10.66, R10.67, #577): `#component/<id>` shows the targets of a component in the last finished run with their class, time against the median and run strip (one mark for each report of the history, oldest at the left, with a sentence such as "match × 9, then unexplained in this run (last mark)"), what the reports index for it ("You judge if it is enough"), its test types and behavior contracts with a run strip each and the sort Least stable, and the pages whose component map lists it (Where used). An id that the last finished run does not hold opens Tests with a notice. The pure functions move to `src/report/component.js`, which `tests --component` and `query --components` use too.
- The decision group of the 2.0 viewer (R10.40 to R10.42, #576, step 2): each card of Finished run has "This is OK" (Known difference, Record decision `report-only` for a layout difference, Allowlist entry for an absolute finding), "This is not OK" (Fix, Record decision `implement`) and "Not sure yet" (Pass on, Noise or unstable), with the keys 1 to 4 on the card in focus. An action copies a link or a command and adds it to Collected in the context column, with "Copy all"; a reload empties it. An action with "…" opens the command box, which says how many lines it copies. A value reaches a command only as a plain id, a plain relative REPORT, a fingerprint of R9.12, or a layout part and property in single quotes; `--config`, `--cause`, `--reason` and `--owner` stay placeholders. An action that cannot apply says why. The viewer stores nothing and runs nothing.
- The full decision card of the 2.0 viewer (R10.43, R9.15, R5.11, #576, step 4): a card of Finished run and of Run review shows a thumbnail (the difference image at its first notable change, or the screenshot of the compared side), the cause that the report names, and the capture warnings of its cell. A recorded cause that does not explain the difference says so. An explained item shows the record of the standing known difference that explains it: the bound, the reason, the owner and "review due".
- Run details in the 2.0 viewer (R10.21, #576, step 5): the context column of Finished run and of Run review ends with the runs of the report (side, label, state, time, run time, ID, settle recipe and tools), the full scope lists, and folded lists of the absent viewport measurements, the availability problems, the capture warnings of every cell and the aborted fonts and stylesheets.
- Exceptions in the 2.0 viewer (R10.44, #576): `#r-<report id>/exceptions` (and `#exceptions` next to an adjacent `report.json`) lists the checks with an unexplained result, the narrowest first, then new, then changed, then the most failing cells. The check in focus shows where it fails with links to its Evidence, the facts that differ between the failing and the matching cells, and the decision group of the item in focus. An unexplained finding of an artifact that is not complete has a row too, and the page always says how many results were not measured. The near misses are read when a person opens them. Finished run and Run review link the page. `query --exceptions` and `query --near` use the same functions (`src/report/exceptions.js`, `src/report/near.js`); their answers do not change, except that `query --near` now counts a complete cell of a report without artifact states (version 1) as measured.
- The decision sheet of the 2.0 viewer (R10.45, #576, step 3): at the mobile width of 390 px a card of Finished run and of Run review has "OK…", "Not OK…" and "Evidence". "OK…" and "Not OK…" open a sheet with the whole decision group of the card, "Not sure yet" included; the focus starts on the named group and goes back to the button on close. A decision key at this width opens the sheet too, so its command, its copy status or the reason for an absent action shows. Run review (`#run/<run id>`) shows the decision cards, the delta, "Fixed since", "Slower than usual" and Collected once the report of the run is listed (R10.24, R10.43).
- Smaller fixes in the decision screens of the 2.0 viewer (R10.21, R10.24, R10.28, R10.40, R10.41, R10.43, #653): Run review says when a newer report cannot be read while an older one shows (it needs the time of the newer one in `index.json`, which a report.json that does not parse does not have). A key whose action has nothing to copy answers with the reason. The folded line counts the results of cells that are not complete. An incomplete result with findings says that they are listed above. A small standing ratio reads "<0.01%". The command box says where the report path starts. Run details names what adds an absent value, says that an imported design has no settle recipe, and shows long recipe lists in parts.
- The Tests atlas of the 2.0 viewer (R10.60, R10.61, R10.63, #577): `#tests` shows the components and pages of the last finished run by test type, with the class, the viewport coverage and the measurement state of each cell, "not selected" (hatched), "cannot run" rows, the project line, the types not selected in the run, and the time against the median ("slower than usual" is never a verdict). The filters Everything, Nothing selected, No design check, With differences and Slower than usual, a viewport control and a search stay in the hash (`#tests?filter=&viewport=&q=`). The viewer reads the history walk of `tests --atlas` (`src/report/atlas.js`): at most 10 reports, gaps in place, and says when a newer report could not be read.
- Tests atlas, page and time in `tests` (R10.60 to R10.62, R11.32, #577): `tests --atlas` lists the targets of the newest report with the class, state and coverage of each test type, the "cannot run" components, the project line and the types not selected in the run. `tests --page ID` gives one page target as `--component` does, with its component map. All three forms of `tests` add `history` (the newest 10 reports by report ID, gaps in place, 64 MiB in all) and, for each target and report, the test types and the time against the median of at most 8 older comparable reports. "Slower than usual" (above the median by more than 20 % and by more than 500 ms, an estimate) is a change of time measured on the machine of each run, never a regression. The pure functions (`src/report/atlas.js`) are for the 2.0 viewer too. The store viewer index now lists a `report.json` that has a symbolic link in its path below the store folder or is not a regular file with `path: null` (R10.60); `tests` reads such a report, and a report whose evidence fails the index check, as a gap.
- Delta between two reports (R9.20 to R9.22, R11.40, #522): `delta REPORT [--since REPORT|previous]` prints what is fixed, new, changed, open, explained or unmeasured since an earlier report of the same comparison. `after --delta` and `diff --since REPORT` store it in `report.json` as `delta`. Two reports with another group, settings hash or selection give an incompatible delta, never "nothing changed". Opt-in: without the flag a report has no `delta`.
- Progress of a run (R6.44 to R6.46, R11.20, #521): `capture`, `run`, `before` and `after` write `runs/<id>/progress.json` with the cells done and failed, the current step and an estimate of the time that remains. `status [--run ID] [--watch]` prints it; a run that stops updating its file reads as `stalled`. Written by default (R5.1 exception): no capture step, artifact or check is added, and a failed write is a warning only.
- Near misses (R9.26, R9.27, #527): `query REPORT --near [--kind speed|layout|contrast|pixel|standing] [--within P]` lists results that pass within P percent (default 10) of their limit, smallest margin first: speed budgets, layout tolerances, contrast thresholds, the pixel noise floor and standing bounds. A near miss is never a finding. The lighthouse comparison sidecar now records `budgets`, the budgets of run B, so a speed near miss can name its limit; a sidecar written before 1.8 reads as `not-recorded`.
- Exceptions of one check (R9.23 to R9.25, #526): `query REPORT --exceptions --check ID` lists the cells where the check fails against the cells where it matches, and the facts of the report that differ between them (path prefix, kind, viewport, availability, components, behavior steps). Facts that are the same in both groups are hidden. It describes a correlation, not a cause, reads only the report and the behavior sidecars it indexes, and writes nothing.
- Durations of a capture (R6.40 to R6.42, #520): `capture`, `run`, `before` and `after` record in `run.json` how long the run, each cell and each step of a cell take, and each behavior step gets `ms`. The report copies the run and cell totals (`runs[].durationMs`, row `durations`), and `query REPORT --target ID --durations` shows the steps. Recorded by default (R5.1 exception): no capture step, artifact or check is added, and no hash changes. A duration is measured on one machine and is never a finding.

- Page to component map (R6.50 to R6.52, #523): with the optional `components.classPrefix`, `diff` and `after` read the stored `html` artifact of each cell and write the components of the server HTML to each row (`components: { a, b }`). `query REPORT --components` lists them, shows where a component is used and names each cell that is not measured. Off by default (R5.1): without the key no map is built, and the key changes no capture and no hash.

- Site files (R11.50 to R11.52, #537): the opt-in artifact `site-files` reads `/robots.txt` and `/llms.txt` of each side once per run, before the first cell, and compares them by normalised lines. A changed or missing file is a finding at the project entry, and `robots.txt` that blocks all crawlers is a warning. `query REPORT --artifact site-files` shows both sides and the changed lines; `summary` adds `siteFiles`. Without the artifact nothing changes, and the cells keep their settings hash.
- Behavior failure facts (R6.78, R6.79, #536): a failed behavior step stores `failure` with the cause that the Playwright call log names (`intercepted`, `not-visible`, `not-enabled`, `detached`, `outside-viewport`, `timeout` or `other`) and, for `intercepted`, a preview of the covering element. A contract gets `facts` as a third argument; `facts.at(locator)` records which element is on top at the centre of the match. `query --artifact behavior` returns it. No hash, comparison or state changes.

- Contrast facts (R6.47, R6.48, #525): with the `a11y` pack, the stored artifact keeps the ratio, the expected ratio, the colours and the text size of each `color-contrast` node of axe (violations, incomplete and passes, also inside frames). `query REPORT --target ID --viewport ID --artifact a11y` shows them with counts. The key is data, not a check: the findings, states and classes stay the same.

- Console artifact (R6.65 to R6.67, #532): `--artifacts console` records the console errors and warnings, the uncaught page errors and the failed requests of each cell, from the navigation to the end of the read-only steps, as bounded untrusted text with every URL reduced to its origin. It selects the checks `console-errors` (each error of run B) and `console-change` (each error of run B that run A lacks). `query --artifact console` and `summary` (`console`) show the facts. Opt-in: nothing runs by default. A report that holds the artifact is refused by the readers of 1.8 and earlier (unknown artifact kind).
- Security artifact (R6.68 to R6.70, #533): `--artifacts security` records the security headers of the navigation response, the meta Content-Security-Policy, the cookie flags (no value) and, on an https page, mixed content of the settled DOM and the requests (origins only). It selects the check `security-headers`: a missing HSTS header, a first-party cookie without Secure or mixed content on https, and a missing Content-Security-Policy or `nosniff` on any page. It never judges the content of a policy. `query --artifact security` lists the changed headers and cookie flags. Opt-in.
- Interaction artifact (R6.74 to R6.77, #535): `--artifacts interaction` runs four probes on the page after the other steps: keyboard (Tab order, focus style from outline and box-shadow, traps, controls that Tab never reaches), zoom 200 % (half the viewport), reflow at 320 CSS px, and reduced motion (running animations). It selects the check `interaction` (a trap, a focus stop without a visible style, a page wider than the viewport, an infinite animation). The probes approximate WCAG 1.4.4, 1.4.10 and 2.4.7 and do not prove them. `interaction` and `behavior` cannot run together. `query --artifact interaction` shows the facts. Opt-in.
- Consent artifact (R6.60 to R6.64, #531): `--artifacts consent` records what a page does before a visitor accepts the cookie bar: the requests of the window before consent (origin, resource type, outcome; no path) and the cookies of the browser context (name, domain and flags; no value). The optional key `cookieBar: { accept, waitMs }` names the accept button and the window length. The artifact needs `thirdParty: "drop"` on the side, so nothing leaves the machine; this enters the capture settings hash, so capture a new baseline. It selects the check `consent-requests` (one warning for each third-party origin and type before consent). A write or a navigation to another origin of the click fails `consent` only. `consent` and `behavior` cannot run together. `query --artifact consent` and `summary` show the facts. Opt-in.
- Aria artifact (R6.71 to R6.73, #534): `--artifacts aria` stores the Playwright aria snapshot of the page or of the selected component, without link targets or URL paths, and the controls with their accessible names. It selects the checks `control-names` (each control of run B without a name) and `aria-change` (the tree of B differs from A, with the changed lines). Another Playwright version is incompatible. `query --artifact aria` shows the changed lines and the unnamed controls. Opt-in.
- Test inventory of a component (R11.30, R11.31, #524): `tests --component ID` prints the configured targets of a component and its variants, the project checks and packs, and the results of the newest reports of the store (class, state and durations of each viewport, artifact states, findings by check and class, behavior contracts). It writes nothing and runs no contract.
- Speed facts (R6.57, R6.58, #529): the `lighthouse` comparison sidecar gets `facts` with the LCP element (from `lcp-breakdown-insight` of Lighthouse 13) and the page weight (`total-byte-weight`) of each side. `query REPORT --target ID --viewport ID --artifact lighthouse` returns them beside the metrics; an older sidecar returns `facts: null` and says to run `diff` again. No finding, budget or class.

- Machine readability checks (R6.53 to R6.56, #528): eight opt-in content checks read the stored server HTML (`meta-description`, `canonical`, `robots-noindex`, `json-ld`, `landmarks`, `button-link`, `control-label`, `text-without-js`). The name `machine-readability` selects all eight. They need the `html` artifact. The content check version rises to 1.2.0; sidecars of 1.0.0 and 1.1.0 still load.
- Smaller fixes in the 2.0 viewer (R10.29, R10.60, R10.72, R10.73, R10.81, R10.82, #646): Live names the last comparison when the first report with the shown cell is read, never of a report that left the ten newest, and says how many newer reports could not be read. The key `[` works on a keyboard layout that types it with AltGr, Option or Shift. A contrast or speed sidecar that failed on the network is read again when the layer opens again. The speed layer no longer calls the page counts of its causes a lower bound, because they come from the report.
- The index of the store viewer names the running run (R10.13, R10.24, #574). Only the viewer 2.0 shows it. `index.json` has `runs[].progress`: the path of the progress file of the newest run while that file says `running`, else `null`. `run`, `before`, `after` and `capture` refresh the store viewer once more right after the first write of `progress.json`, so an open page of the viewer 2.0 shows the run while it captures. `capture` refreshes only when it writes the default store. When the comparison of `after` fails, the command writes `failed` to the progress file of its run, so nobody waits for a report (R6.44). The extra refresh takes as long as the refresh at the end (measured about 0.4 s on a store of 20 small reports). `history --publish` writes `null`.

### Changed

- The package ships the viewer 2.0 (R10.50, #580). Its screens are Runs, Tests, Live, Run review, Finished run, Evidence, Exceptions, Component, Page and the site layers. They replace the Home and the report views Overview, Evidence, Findings and Run info. **Migration:** a project changes nothing. A stored report opens in the new viewer, and every 1.x link to a report or a finding stays valid (R10.26). A link with `mode=overlay` opens Side by side with a notice. A static export or a publish directory keeps the viewer that wrote it, until the next export or `history --publish`. A store keeps the 1.x viewer until the next command that refreshes it (R10.16). A script that reads the markup of the 1.x viewer (for example `[data-view=evidence]`) must change; the report data (`report.json`) is the interface for scripts.
- The command of "Noise or unstable" names the compared side (`--side`), or the browser side of a pair with a design (R10.40, #653). A result with designs only has no such action, and its group says why. Without `--side`, `run` takes the side `local`. PRODUCT.md, R10.29 and R10.44 say in plain words which elements own a typed key and which checks the folded line of Exceptions counts.
- The title of a report whose two runs have one side names the side and the runs: `local: before → after`, not `local → local` (R10.13, #565).
- The store viewer index checks the `a11y` sidecars of a report faster (R10.16, R10.60, R10.81, #646). One pass over a report checks each sidecar on its own, and each shared folder once before its files and once after the last file. The rules stay: a sidecar that is missing, oversized or behind a symbolic link lists the report without a path, and each refresh checks every file again. A refresh takes about a third less time (measured on one machine with synthetic reports: 10 reports with 1,000 sidecars each, one in each folder, 2.6 s before and 1.7 s after).
- `diff` refreshes the store viewer when it writes its report into `reports/<id>/` of the default store (R10.16, #566), so the Home lists the report at once. Any other `--output` folder stays outside the store and refreshes nothing.
- Report schema 4 (R9.28, R9.29, #530): `diff` and `after` write `schemaVersion` 4. It adds `runs[].settingsHash` and a `binding` hash on each artifact index, for the delta of milestone 1.8. Every reader adapts versions 1 to 3. A viewer or reader of 1.6.0 or earlier rejects a version 4 report with a message about `schemaVersion`; the store viewer and `history --publish` copy the viewer of the installed package, so they match.
- A link to Component and to Page of the 2.0 viewer keeps its view (R10.26, R10.64, R10.65, #646): `#component/<id>?tab=&sort=` and `#page/<id>?tab=`. A reload, a copied link and Back open the same tab and sort. A default is left out, and an unknown value is not used and shows a notice.

### Fixed

- Security audit of the release: an export and a publish directory no longer hold a Playwright trace, which can hold session cookies (R6.3, #675). The viewer of an export shows no command for a trace. A page error with many blank lines no longer blocks a capture with the `console` artifact (R6.65, #676). A system error or a module loader error with a code gives its code in a record, not its message with a local path (#677). The Live proxy answers 502 to a status code outside 200 to 999 and to a protocol switch (R10.18, #678). One malformed record no longer hides the history page (#679).
- Home thumbnail (R10.13, #563): `preview.focus` is the centre of the topmost region with at least 10 % of the changed pixels of the largest region. Content that is inserted in a tall page shifts the rest down, and the thumbnail no longer shows that rest. The cards of the 2.0 viewer use the same point.
- Allowlist file (R9.12, #552): the reader refuses a symbolic link, a FIFO, a device and a directory before any read, as the decisions and standing files do. A FIFO at the allowlist path no longer hangs `diff`, `after` or `record-allowed`.
- `record-known --standing --help` shows the help (#564). A command followed only by flags and then `--help` or `-h` shows the help, as `record-known --help` does.

## [1.6.0] - 2026-12-10

Stable release of 1.6. It holds `1.6.0-rc.2` (commit ebce1f8) without package changes; after the candidate only process scripts, CI workflows and the 1.8 specification text changed. 1.6.0 also holds the planned 1.5.1 work: the package fixes #423, #425, #426, #436 and #465, and the process fixes #424 and #427, which do not ship in the package. Trial: `v1.6.0-rc.1` and `v1.6.0-rc.2` were installed from their tags in a downstream project and run against 1.5.0 with a local side. The results matched, a seeded change was found, and the Host check, `--live-remote`, the dry run of `history --prune --reports` and the Home thumbnail of rc.2 worked. Not tried there: DDEV, `perf`, `settle.hide` and the Live page in a browser. Known limits, milestone 1.6.1: after inserted content the Home thumbnail shows the shifted rest of the page (#563); `record-known --standing --help` is refused (#564); a same-side comparison is named `local → local` (#565); `diff` does not refresh the store viewer index (#566); three low security findings (#551: a same-named check of another workflow; #552: the allowlist reader and a FIFO; #567: a comment marker in code can hide a Tier line from the process check). None of them blocks the release (`docs/process.md` section 6). Migration: as in `1.6.0-rc.1`.

## [1.6.0-rc.2] - 2026-12-09

Second release candidate for 1.6.0. It is not a stable release. It holds `1.6.0-rc.1` and one fix from its downstream trial: the Home thumbnail shows the largest change (owner decision of 2026-12-09, #559). The release security review of the range `v1.6.0-rc.1` to this commit found no new finding; the full audit of `1.6.0-rc.1` still counts. Migration: as in `1.6.0-rc.1`.

### Fixed

- Home thumbnail: the image shows the largest change, not the top edge of a tall page (R10.13, trial of 1.6.0-rc.1). `index.json` adds `focus` to `preview`. A reader that does not know it ignores it.

## [1.6.0-rc.1] - 2026-12-09

First release candidate for 1.6.0. It is not a stable release. `package.json` says `1.6.0`, so `--version` prints `1.6.0` for this candidate too; `npm ls @parisek/test-kit` shows the commit. 1.6.0 also holds the planned 1.5.1 fixes (#423, #425, #426, #436, #465); there is no separate 1.5.1. New in 1.6: standing known differences, `settle.hide`, Live scroll sync and height, Home names and thumbnails, and `history --prune --reports`. Nothing new runs by default (R5.1). Migration: `serve --live` proxies a remote side only with `--live-remote` (#465), and a tunnel or port forward to `serve` or `history` must keep the port and use a loopback name (#425). The release security review (`docs/process.md` section 6, full audit of every security path at this commit) found no critical, high or medium finding. Two low findings are open in milestone 1.6.1: the allowlist reader follows a link and waits on a FIFO (#552, local denial of service only), and the process scripts can take a same-named check of another app as green (#551, not in the package).

### Added

- Standing known differences (R9.15, #393): `record-known --standing` writes `test-kit.standing.json`, and `diff` and `after` read it. An entry explains the screenshot finding of one target and viewport while the ratio stays at most `maxRatio` and the size difference at most `maxSizeDelta` (default 0). Above the bound the finding is unexplained again. `summary` and `query` count the entries by status. The viewer shows such a finding as "Explained (standing)" with "ratio x % of max y %", the cause, the reason, the owner, the record path as text and "review due" when due (#474 point 8). Without the file nothing changes.
- `settle.hide`: a list of at most 50 selectors that the screenshot hides with `visibility: hidden` (R5.21, #440). Use it for an off-screen fixed element that an element screenshot paints. It is off by default, and a change makes only that target `incompatible`.
- Live page: side by side, a scroll of one frame scrolls the other frame to the same ratio of the page height (R10.17, #468). The control `Scroll sync` and the hash key `sync=on|off` hold the choice. The default is `on`. The proxy does not change.
- Viewer Home (#391, owner decision on #474 point 7): each comparison row and the latest comparison card show a name and a thumbnail. The name is `reference → styleguide` (the sides) unless a person labelled both runs. The thumbnail is the difference image of the worst target (worst class first, then the largest ratio), with its ratio. `index.json` adds `title` and `preview` to each report (R10.13). A reader that does not know them ignores them.
- `history --prune --reports [--keep N] [--yes]` removes old reports too (R12.5, item 8, #392). The newest N reports of each pair of sides stay, a report whose pair has a known difference stays, and the latest report of the workflow stays. Then the runs that only removed reports named are free for the normal run rules. Without `--yes` it lists and removes nothing. Without `--reports` nothing changes.
- Live page: a height control `viewport | window` (R10.17 items 3 and 5, #469). `window` makes each frame as tall as the window at the current scale. The page then says that elements sized by the viewport height grow. The default `viewport` stays as before. Hash key `height=viewport|window`.

### Changed

- Dev pin: `typescript-eslint` 8.74.0 (#500, with `minimatch` and `glob` in the dev lockfile). It does not reach users of the package.
- Dev pins: `eslint` 10.16.0 and `@eslint/js` 10.0.1 (#404, R13.46). The peer range stays `^9.39.5 || ^10.0.0`. CI runs the rules on ESLint 10 and, on Node 22.19, on ESLint 9. `typescript` stays 5.9.3: `typescript-eslint` 8 accepts only `<6.1.0`.
- Docs: the `serve` row of `docs/seam.md` names `--live-remote` and records the owner decision of 2026-12-07: the changes of #465 and #425 ship in 1.6.0 without a major version, as an exception to the freeze rule. R10.17 item 4 records the confirmation of `allow-forms`.
- Design authority for viewer 2.0 (gate 5, #5, #515): `PRODUCT.md`, `DESIGN.md` and `docs/viewer-workflow.md` now describe variant M (Tests, Runs, Live; exceptions first; decisions grouped as OK, not OK, not sure yet; Collected tray). The viewer of 1.x does not change until wave 2.0-1.
- Viewer build: Vue 3.5.46, Vite 8.3.8, @vitejs/plugin-vue 6.0.11, Vitest 5.1.1 and @vue/test-utils 2.6.0 (#498). The viewer is rebuilt; it behaves the same.
- Dev pin: `@playwright/test` 1.65.1 (Chromium 159, revision 1255; 1.65.0 had Chromium 158, revision 1254; #497). A comparison of a run captured with 1.65.0 and a run of 1.65.1 is `incompatible` (tool versions, R8.9). `docs/rc-trial.md` installs the same version. The peer range stays `>=1.49`.
- `serve --live` proxies a side with `remote: true` only with the new flag `--live-remote`, and a Live frame can no longer submit a form, also not with GET (R10.17 item 4, R10.18 item 1, #465). The specification, `serve --help` and `docs/usage.md` name the loopback risk. Migration: to see a remote side on the Live page, add `--live-remote` to `serve --live`; the output of `serve` lists each skipped side under `skipped`.
- Dev pins: `stylelint` 18.1.0 and `stylelint-config-standard` 41.1.0 (#459). The peer range stays `^17.15.0 || ^18.0.0` and `^40.0.0 || ^41.0.0`. CI runs the rules on Stylelint 18 (Node 22.22.2 and 24) and on Stylelint 17 (Node 22.19, the `engines` floor).
- Viewer (#471, owner decision on #474): the evidence type is a segmented control, like Viewport and Mode, and the "View" eyebrow is gone. The target list says "HTTP error", "Capture error" and "size" with a `title`, in place of `HTTP !`, `Capture !` and `Size Δ` (R8.18). The footer hint reads "Hide [". The Findings view shows one heading for each target and viewport, and one evidence link for each finding.

### Fixed

- Dev lockfile: `cross-spawn` 7.1.2, from ESLint (Dependabot alerts 17 and 20, command injection on Windows). It does not reach users of the package.
- Viewer Home: the hover of a verdict history dot is visible on the page background (#391).
- Viewer Home: each dot of the verdict history opens its comparison, like its row (R10.3, #391). A dot of an unavailable comparison stays text.
- `perf` stops a WebRTC TURN connection over TCP to the own address (R6.18, #426): Chrome runs behind a loopback proxy that refuses every `https` connection outside the own origin and `allowOrigins`. `http` requests do not change. An `https` request to a blocked host still counts as blocked evidence. The speed network policy moves to `host-allowlist-v2`, so a new speed run is not compared with an older one (owner decision).
- `capture` guards the network channels that its request route does not see (R3.13, #423): a proxy that closes every connection, a bypass for the own hosts a redirect may reach only (a redirect to an `allowOrigins` origin is followed in Node with the checks of R3.9 and without the own cookies; on a side with `allowOrigins` the own server gets each own redirect hop of a subresource chain that stays on the own side twice; a redirected stylesheet of an allowed origin reaches the browser as an `@import` of its final URL, and a redirected font without its cookie headers), and an init script that removes WebRTC, WebTransport, `WebSocketStream`, `fetchLater` and `SharedWorker`. Before, a shared worker, a worker WebSocket, a prefetch, `fetchLater` or a TURN connection could reach another origin. A worker WebSocket and a prefetch can still reach a host of the bypass list (residual risk in R3.13). No settings hash changes.
- The report server and the history server answer only a `Host` of `127.0.0.1`, `localhost` or `[::1]` with their own port, and refuse any other with 400 (R10.19, #425). A web page that rebinds its name to `127.0.0.1` can no longer read a report or the history. Migration: a tunnel or port forward must keep the port number and use a loopback name (for example `ssh -L 8080:127.0.0.1:8080`, then open `http://localhost:8080`).
- `--ddev` also binds a top-level navigation that is not an HTTP redirect (a meta refresh, `location.replace`, a `target=_top` link or form, a popup) to the discovered origin (R13.13, #436). A redirect chain that leaves the origin after its first hop now fails with `DDEV_REDIRECT_LEFT_ORIGIN` before any artifact is stored. Before, such a page could store the content of another local service as evidence.

## [1.5.0] - 2026-11-27

Stable release of 1.5. It holds `1.5.0-rc.1` (commit d2f0799) and two viewer fixes. The tag `v1.5.0-rc.1` was not pushed, so no install from the candidate tag and no downstream trial is recorded for this release. Unit tests, viewer tests and CI cover the changes. Read the known risk of `1.5.0-rc.1` before you use `serve --live`: a proxied page runs on a `127.0.0.1` origin that local dev servers trust (#465, fix planned for 1.5.1).

### Fixed

- The pickers of the Live page keep their arrow inside the field, as the report filters do (R10.17, #470).
- Viewer polish from the design review #471 (#472): the incomplete count sits beside the class counts, a verdict sentence of two or more parts ends with a full stop, a status dot on the selected sidebar row uses the light verdict color, the header controls keep their gap below 860px, and a decision command uses the command box of the Live page.

## [1.5.0-rc.1] - 2026-11-27

First release candidate for 1.5.0. It is not a stable release. `package.json` says `1.5.0`, so `--version` prints `1.5.0` for this candidate too; `npm ls @parisek/test-kit` shows the commit. New in 1.5: the Live page with `serve REPORT --live`, `bundle` for the evidence of one finding, and the size signal of a screenshot pair. Nothing new runs by default (R5.1). Known risk: under `serve --live` a proxied page and its third-party scripts run on a `127.0.0.1` origin that local dev servers and the cookies of host `127.0.0.1` trust. Use `--live` only with pages that you trust; the fix is planned for 1.5.1 (#465). The release security review (full audit, `docs/process.md` section 6) passed with no critical and no high finding; the medium finding is #465 in milestone 1.5.1, and the low finding was fixed before this candidate.

### Added

- `serve REPORT --live [--config FILE]` starts one loopback proxy for each side with an origin, for the Live page (R10.18, #444). Each proxy is its own origin. It refuses a foreign `Host`, a request from another web site, a method other than GET and HEAD, and a service worker. It sends no cookie and no `Authorization`, and it adds one scroll script to an HTML page. `serve` prints `{ url, live }`. Without `--live`, `serve` is as before. The Live page itself follows. Known risk: the proxied page runs on a `127.0.0.1` origin that local dev servers trust; use `--live` only with pages that you trust (#465, fix planned for 1.5.1).
- The viewer has a Live page (R10.17, #444). The header item `Live` opens it from every view. It shows one target on two sides at one viewport as live pages through the proxies of `serve --live`: swap the sides with the space bar or side by side, scaled to fit. The hash `#live/<target>/<side A>/<side B>/<viewport>?layout=&zoom=&show=` holds the view. "Measure this view" copies the `before` and `after` commands for exactly that cell. The page shows no verdict. Without the proxy it shows the command to start it.
- `bundle REPORT --finding ID --output DIR` writes the evidence of one finding to `DIR/<ID>/` for a task: `finding.json` for an agent, `finding.md` as the task text, and for a screenshot the cropped `a.png`, `b.png` and `diff.png` around the changed regions. `bundle REPORT` alone lists the findings and their ids. It uploads nothing. Attach the files through your task tool (R11.10, #149).
- The viewer shows the size signal of a screenshot pair (R8.18, #433). The target list adds `· Size Δ` after the ratio, and a cell of the Overview matrix and the Evidence view show one line such as `Size: A 1280×2000 px · B 1280×1340 px · height 33.0 %`. Before, a page that is a third shorter read only `1.4 %`.
- `run` takes `--artifacts LIST`, as `capture` does. The list replaces the artifacts of the config or the suite for that run only, for example `run --target home --artifacts content --checks expect-text`. It does not combine with `--suite` or `--selector`. `before` and `after` take no `--artifacts`, because a baseline must match its later comparison (R5.20, #443). Before, the run failed with `Unknown option: --artifacts`.
- The README shows `targets[].paths` with a two-side example: a styleguide page against the CMS page on one origin (#430).
- A target may set `paths: { "<side>": null }`. The target then does not run on that side: `capture` records it as outside its selection, and a pair with that side skips the target instead of capturing an error page (R5.19, #414).
- A target with a `selector` captures the `content` artifact of its scope: the first match of each selector. `expectText` and the content checks now read the component, not the whole page. Before, the capture failed with `CONTENT_CAPTURE_FAILED` (R7.9, #442). Each element of the scope counts once. `heading-outline` reads a component as a fragment: it has no h1 rule, and the outline starts at the highest heading of the component. The demo report now accepts the content change of its pricing card too.
- An `expect-text` finding names the missing string in its message, for example `The page does not contain the expected text "Missing footer".` A string longer than 80 characters is cut with `…`. The cut does not split a surrogate pair. Before, the message was `The page does not contain an expected text.` and the string was only in the evidence (R7.8, #441). Migration: the allowlist fingerprint includes the message, so an allowlist entry for an `expect-text` finding stops matching. Record it again with `record-allowed`.
- A capture whose masks cover at least 95 % of the captured area stores the warning `MASK_COVERS_TARGET` with the number of masks, and `capture`, `run`, `before` and `after` print one stderr line for it. Before, a mask on a container gave a 0 % diff with no sign that the target checked nothing (R5.18, #411).
- A capture with a `selector` that matches more than one element stores the warning `SELECTOR_MULTIPLE_MATCHES` with the highest match count, and `capture`, `run`, `before` and `after` print one stderr line for it. The capture still takes the first match. Before, nothing showed the other matches (R5.17, #410).
- A comparison row for a cell that one run does not hold now names the run and the cell, for example `Target news at desktop is not in run B (<run id>). Capture that side again.` Before, it said only `Evidence is missing.` (R8.19, #412).
- `capture`, `run`, `before` and `after` print one stderr line for each failed cell: the target, the viewport, the error code, and the status and final path when the entry holds them. At most 20 lines, then `and N more` (R5.16, #416). Before, the output said only `state: "incomplete"`.

### Changed

- The ESLint entry point accepts ESLint 10 (`eslint` and `@eslint/js` `^9.39.5 || ^10.0.0`) and the import plugin `eslint-plugin-import-x` `^4.18.1`. It loads `eslint-plugin-import-x` when it is installed and `eslint-plugin-import` otherwise, so a project of 1.4 keeps working. The rule ids `import/no-duplicates` and `import/no-self-import` stay (R13.46, R13.47, #437). To move to ESLint 10: `npm i -D eslint-plugin-import-x`, then `npm rm eslint-plugin-import`, because `eslint-plugin-import` 2.32.0 does not install with ESLint 10.
- The optional Stylelint peers accept the next major: `stylelint` `^17.15.0 || ^18.0.0` and `stylelint-config-standard` `^40.0.0 || ^41.0.0` (R13.46, #351). Before, a project on Stylelint 18 failed `npm install` with `ERESOLVE`, also when it used only the CLI. The `overrides` workaround in a project can go. The `portadesign` rules passed their tests on Stylelint 18.1.0 by hand. CI still runs them on 17.16.0. Stylelint 18 needs Node 22.22.2, 24.15 or 26: a project on an earlier Node 22 keeps Stylelint 17.

### Fixed

- `diff` with a path in place of a run ID now fails with `Run IDs are the directory names under runsRoot, not paths. Got: <value>.` The value shows only when it is a plain relative path. Before, the message was `Run must be a safe ID.` (#415).
- A capture that fails because the page grows during the lazy-image sweep now stores the message with both heights and a hint, for example `Lazy-image page grows during settlement (3120 px to 3480 px). Set settle.lazyImages only on targets with native lazy images.` Before, the stored message was `The settlement step fails. Check the local page and capture recipe.` (R5.9, #413).
- `run`, `before` and `after` print every capture warning line that `capture` prints, not only the line of `LAZY_IMAGES_NOT_SWEPT` (R5.11).

## [1.4.0] - 2026-11-17

Stable release of 1.4. It holds `1.4.0-rc.1` (commit 1bc74e9) and one fix that the trial found. Read the migration note of `1.4.0-rc.1` before you update: 1.4 needs Node 22.19 or newer, and speed runs of 1.3 do not compare with new speed runs. A trial on a downstream skeleton project ran the candidate on 2026-11-17 under DDEV, with Node 26 and Playwright 1.65.0. The trial checked these steps:

- Install from the tag `v1.4.0-rc.1`: `--version` prints `1.4.0`. `npm ls` shows commit 1bc74e9.
- `before`, then `after` and `summary` on two targets and two viewports: both runs are `complete`, and the verdict is the same as with 1.3.0.
- `after` with one target and one viewport of the baseline: it compares only that cell (#386). 1.3.0 refuses the same command.
- `before --ddev`: every cell has status 200 and its own path, with no DDEV router page (#348).
- `perf` on a local HTTPS side: three measurements, no blocked request (#383).
- `expectStatus: 404` reads `ok` in `availability` (#349). `expectText` in `before` and `after` reports a missing string (#378). `run` did not: see Fixed.

The trial did not run the `run` fix itself, `note --file` (#381), the consent-bar contract (#380), `"role": "reference"` (#387), `sizeMismatch` (#390) or the `capture --packs` fixes (#347). Unit tests and CI cover them.

### Fixed

- `run`: the check `expect-text` now reads the `expectText` strings of the target and the stored DOM body, as `before` and `after` do. Before, `run` reported "No expected text is configured for this target." for every target (R7.8, #378). Found in the downstream trial of `1.4.0-rc.1`. README: a target without `expectText` gives an `unknown` finding when the check is selected.

## [1.4.0-rc.1] - 2026-11-17

First release candidate for 1.4.0. It is not a stable release. `package.json` says `1.4.0`, so `--version` prints `1.4.0` for this candidate too; `npm ls @parisek/test-kit` shows the commit. Read the migration note under Changed before you update: 1.4 needs Node 22.19 or newer. Speed runs of 1.3 do not compare with new speed runs, because the speed settings hash changes. The capture engine version stays `1`. The release security review (full audit, `docs/process.md` section 6) passed with no critical and no high finding; the medium and low findings are #423 to #427 in milestone 1.4.1.

### Fixed

- `before`, `after` and `run` with `--ddev`: a page that redirects away from the discovered origin now fails with `DDEV_REDIRECT_LEFT_ORIGIN` and names the target origin. Before, a canonical redirect that dropped the port captured the DDEV router 404 page (#348, R13.13). The `status` sidecar records `finalOrigin` when a page ends on another origin than its side, and the viewer shows it.
- `capture --packs`: an axe error that only contains the words "not found" or "detached" now counts as a failed frame, not an unreachable one. Only the exact CDP and Playwright messages for a gate, a lost context, a missing frame, a closed target or session or a detached frame count as unreachable (#347, R13.51). The list holds the texts of Playwright 1.64 and Chromium. The error text must start with one of them, so an axe error that quotes one later counts as failed.
- `capture --packs`: a frame with no id that the first read of the frame tree held no longer counts as added at the end read (#347, R13.51).
- `capture --keep-existing`: a kept content index must also pass its gzip CRC and parse as JSON, not only match the stored byte count (#347, R5.13).
- `summary DIR` with a directory now says that `summary` reads a report file and names `DIR/report.json`. It printed "Report exceeds the size limit" before (#349, item 1). A path that `stat` reports as not a regular file (for example `/dev/null`) gets its own message too.
- Store viewer, Home: a row no longer shows a change against a previous row of another scope. Both rows must have the same kind and the same counts of targets and viewports (#349 item 2, R10.13). Before, an `update` report of 3 targets and a `migration` report of 16 targets gave "+15 unexplained, −2 match".

### Changed

- Breaking: Node 22.19 or newer is required (`engines.node` `>=22.19`, was `>=20.19`). Playwright 1.65 no longer tests on Node 20, and Lighthouse 13.6 already needed Node 22.19. The owner allowed the narrowing in the minor release 1.4.0 (`docs/seam.md`, "Runtime requirement"). Migration: run `node --version` and install Node 22.19 or newer before you update the pin. CI runs on Node 22.19 and 24.
- Pin the dev dependency `@playwright/test` to 1.65.0 (Chromium 158). `docs/rc-trial.md` installs the same version. The peer range stays `>=1.49`. Replaces the Dependabot pull request #372.
- Rebuild the viewer (`viewer/app.js`, `viewer/style.css`) with Vue 3.5.45 and Tailwind CSS 4.3.5. `THIRD_PARTY_NOTICES.txt` names both versions. The other `frontend/` dev dependencies move to `vite` 8.3.7, `@tailwindcss/vite` 4.3.5 and `vitest` 5.1.0. Replaces the Dependabot pull request #405, which could not pass `check:viewer` without the rebuild.
- R12.5 and R13.51 name two behaviours the code already had: `history --prune` refuses an explicit `--store` outside the configuration directory, and above 100000 frames the count of added frames falls back to the growth of the total (#347).

### Documentation

- README, store section: rsync does not read `.gitignore`, so the store always needs an rsync exclude. A store under the web root also needs a web server deny (#349, item 3).

### Added

- A screenshot pair of two sizes carries `sizeMismatch` (`axis`, both sizes, `percent`) in its difference, and `summary` lists such cells in `sizeMismatches` (#390, R8.18). `ratio` does not change: it counts the white padding of the smaller image as a match, so a side that is a third shorter could read 1.4 %. The viewer does not show the signal yet (#433).
- `note RUN --file FILE` attaches a free JSON object of server facts to a stored run (#381, R12.7). Without `--file`, it lists the notes of the run. A note is a new file in `runs/<id>/notes/`. It changes no evidence and no verdict, and `history --publish` does not copy it.
- A sample project contract for the consent bar, `templates/contracts/consent-bar.contract.js` (#380, R13.41). It checks that the bar renders and that its first layer offers refusal, and on request it clicks the refusal and checks the stored choice. It runs only when a project copies it into its behavior source folder and selects the `behavior` artifact.
- `perf` measures a local HTTPS side and a remote side (#383, R3.3, R6.5, R6.16, R6.17). It uses Chrome host rules and Lighthouse URL blocking instead of the local proxy. A blocked request is evidence (`blocked` in `run.json`), not a failure. A write method, a WebSocket or a page that leaves its origin fails the target. A side may set `perfBlockPaths`. The viewer and `query --artifact lighthouse` show the blocked requests of each side. **The speed settings hash changes: speed runs of 1.3 do not compare with new runs.**
- A target may set `expectText`, a list of strings that its page must contain (#378, R7.8). The new opt-in check `expect-text` reports each string that the stored DOM body of the page lacks. The key enters no hash, so a baseline stays valid. The `checks` list now takes up to 7 IDs.
- A target may set `expectStatus`, one HTTP status code (#349 item 4, R8.17). A capture with that code reads `ok` in `availability`, so a missing page that answers 404 on purpose no longer gives the verdict `availability-problems`. Any other status from 400 up stays `http-error`. The key enters no hash and changes no capture, so a baseline and a kept cell stay valid. Without the key nothing changes.
- `after` accepts a selection that is a subset of the baseline selection: fewer targets, fewer viewports, or both (#386, R13.13). It captures the baseline configuration with a recorded selection (R4.5), so the settings hashes match, and compares only the selected cells. A cell outside the baseline stays an error, and a subset run never replaces the baseline. With `targetSource`, only the viewports may be a subset, because a component ID also selects its variants (R13.52). `before` now records its `--target` and `--viewport` options in `state.json`. A baseline made with an earlier version has no such record and serves only its own selection: run `before` once more.
- A side may set `"role": "reference"` (#387, R3.11). A reference side in `before` and a local side without that role in `after` give the report kind `convergence`, so a static reference (for example an old static export served locally) against the styleguide reads as convergence and rules with `kinds: ["convergence"]` apply to it. The key changes no capture settings hash and no capture. It is part of the side configuration, so a change of the key on the same side stops `after` until a new `before`. Without the key nothing changes.

## [1.3.1] - 2026-11-11

Patch release. It fixes #384: a layout part on a fully rounded element no longer fails its target. The owner approved this release in a session on 2026-11-11.

### Fixed

- A layout part with `border-radius: calc(infinity * 1px)` (Tailwind CSS 4 `rounded-full`) no longer makes `diff` refuse the layout file of the target (#384, R6.14). Chromium computes the radius as 33554400px. The writer stored that value, and the reader refused every number above 1000000, so the cell was `failed`. The writer and the reader now share one bound (`MAX_NUMBER`, 1000000). A radius above it is stored as the bound, so two fully rounded corners compare equal. A token matched to the radius takes the same bound; for any other property it keeps its own length. Known gap (owner decision, 2026-11-11): The record reads only the top-left corner, and CSS scales all radii of a box by one factor when the corners overflow a side. Measured in Chromium: when the other corners are 0, or all store the bound (Tailwind CSS 4 `rounded-full` on every corner), the stored form renders the same pixels. When another corner is not 0, the rendered top-left corner also depends on it, so two boxes whose top-left radii both store the bound can render differently and still read `match`. Every other number above the bound (a box size, a gap, a padding) is stored as it is and still refuses the whole file, now with a named diagnostic. A value at or below the bound is stored as before, so the layout version stays `1.0.0` and no settings hash changes. A layout file that an earlier version wrote with such a value stays refused: capture the run again.
- The diagnostic of a layout file that the shape check refuses names the run. Where the refusal is in a record, it names the part and the property, and the refused value when there is one (a number, or the type of any other value), for example `The layout file of run A is invalid. Invalid layout snapshot: part tall, property box.height, value 1200000 (the bound is 1000000).` `query --artifact layout` shows it. A file that is missing, changed, too large or unreadable keeps the old text. The file is still refused as a whole.

## [1.3.0] - 2026-11-09

Stable release of 1.3. It holds the same code as `1.3.0-rc.1` (commit 47ca126), with no change. A trial on a downstream skeleton project ran the candidate on 2026-11-09 under DDEV. It found no bug in the package. The trial checked these steps:

- Install from the tag `v1.3.0-rc.1`: `--version` prints `1.3.0`. `npm ls` shows commit 47ca126.
- `before`, then `after` on one target, with no change between them: both runs are `complete`. The verdict is match.
- The store viewer and its `index.json` load. The index has no `inputs/` entry.
- `history --prune` without `--yes` lists nothing to remove.
- With a store present, the web server of the DDEV host denies `test-kit/inputs` (403).

The trial did not run a design side, `layout`, `record-decision`, `--keep-existing`, `--retries` or the `a11y` pack in frames. Read the migration notes under Changed of `[1.3.0-rc.1]` before you update from 1.2.0. The store reserves `inputs/` for project files: a `runsRoot` inside `test-kit/inputs` must move. A pair of the same remote side now gives the report kind `deploy`: add `deploy` to the `kinds` of a rule that must still apply.

The `--ddev` option still captures the DDEV router 404 for a page that redirects to its canonical URL (#348). Leave `--ddev` off for a remote-against-local comparison until #348 is fixed.

## [1.3.0-rc.1] - 2026-11-09

First release candidate for 1.3.0. It is not a stable release. `package.json` says `1.3.0`, so `--version` prints `1.3.0` for this candidate too; `npm ls @parisek/test-kit` shows the commit. Read the migration notes under Changed before you update. The store reserves `inputs/` for project files: a `runsRoot` inside `test-kit/inputs` must move. A pair of the same remote side now gives the report kind `deploy`, not `update`: add `deploy` to the `kinds` of a rule that must still apply. The capture engine version stays `1`.

### Added

- The `claude-design` provider of a design side: `{ kind: "design", provider: "claude-design", root }`, with an artboard reference for each viewport in `targets[].design` (`Example.dc.html`, or `Example.dc.html#<selector>` for one element; an ID is `Example.dc.html##hero`). `root` holds a local canvas export under `project/`, with the canvas runtime saved as `project/support.js`. The package never ships or downloads the runtime. `import` checks every file first, then serves `project/` on `127.0.0.1` and renders each artboard in Chromium at the viewport width and device scale, with motion off. Every other HTTP request is aborted, WebSockets close, WebRTC and WebTransport are removed from every frame before any artboard script runs, and the browser sends every other connection to a proxy that closes it. A worker keeps WebTransport, and the route does not see a worker WebSocket, a shared worker or a prefetch. A fetch from a `window.open('')` popup and a `fetchLater` pass the route. There the proxy is the guard. An artboard that navigates the top page fails the import with a message that names the target, the viewport and the reference. The server answers only under a random path token, so another local process that finds its port reads nothing. An artboard with a `{{` hole left or an empty `x-import` element fails the import by target name, and no run is written. One deadline of `screenshot.timeoutMs` covers each cell, from the load to the screenshot, so a script that never returns fails the cell by target and viewport. Each image is a band the viewport wide, so it pairs under R8.15. `import` reads every file under `project/` once (at most 2000 files, 40 MiB each, 256 MiB together) and serves only those bytes. The provenance adds `artboardSha256`, `runtimeSha256` and `projectSha256`, the hash of every file it served. The browser reaches no server but the loopback one. Owner direction to an agent in a session, 2026-11-08, #350 (R4.6, R5.5).
- The opt-in artifact `layout` (R6.14, R6.15, R9.13, R11.8, #350, owner direction 2026-11-08). A target declares `layout: { parts: [ { id, selector, repeat? } ] }`. With `--artifacts screenshot,layout` (or `artifacts`), capture stores `layout/<target>/<viewport>.json` after the screenshot: one record per part with box, layout (display, direction, wrap, justify, align, gap, padding), type (first family, size, weight, line-height ratio, letter spacing), paint (colour, background, border, radius) as px and `#rrggbb[aa]` (`oklab()` and `oklch()` included, one normal form with no alpha byte of ff; a colour syntax it does not convert keeps its lowercase text, so a change still shows), and the `:root` token of each value whose name fits the property. `diff` compares per part and property (1 px, 0.01 for line height, exact otherwise; the same token is a match; `layout.aliases` maps token names; a repeat with another count gives one `count` difference). Each difference is a relative finding of the check `layout`. `summary` adds `layout` counts and `query --artifact layout` lists the differences. The difference sidecar stays under the 2 MiB read limit of `query`: it keeps the differences in a stable order up to that bound and counts the rest in `differencesOmitted`. The `artifacts` list now takes up to 6 entries. Browser sides only. The viewer has no layout view yet; the findings show in its findings list. `record-known` and the allowlist do not explain a layout finding yet.
- The design-revision loop (R3.12, R4.6, R6.14, R6.15, R9.14, R11.9, #350 part C, owner direction to an agent in a session, 2026-11-08). A layout part may set `selectorBySide: { <side>: <selector> }`. With `layout` in the config key `artifacts`, a `claude-design` import also reads the layout records of each target with parts, in the rendered artboard after the screenshot, and stores them like a browser capture; `files` and `figma` stay raster. A pair with a `claude-design` run compares layout records by extractor, viewport and part shape, not by settle recipe. `diff --kind drift` compares two imports of one design side, the earlier import as run A; a reversed pair fails before any output and names both runs and their times. The new command `record-decision REPORT --target --viewport --part --property --decision implement|report-only --reason --owner [--config] [--decisions]` writes `test-kit.decisions.json` beside the config. An entry binds the design value of the difference through a fingerprint. `diff` reads the file (`--decisions FILE` overrides it); an invalid file fails before any report, and so does a path that is not a regular file (a symbolic link, a FIFO, a device or a directory). `report.decisions` holds each entry with the status `active`, `stale` (the design value moved), `absent` or `unchecked`. A layout finding gets `part`, `property`, `designFingerprint` and a `decision` label, and is `explained` only through an active `report-only` entry; `implement` never explains. `summary` and `query` count the entries in `decisions`. The viewer shows no decision yet. A config without the new keys and a report without a design run are unchanged, except that a layout finding now names `part` and `property`.
- The `a11y` pack enters frames (R13.51, R8.14, #316). `runAxe` runs axe in a CDP isolated world of the top document and of each frame of the page origin or `about:blank` / `srcdoc` frame below it, at most 50 frames, with no axe frame messaging and nothing written to the page. Each frame world starts with a check that `self.origin` equals the page origin, so another origin, an opaque (sandboxed) origin, a spoofed `window.origin` and a frame that navigates in between get no axe. Results merge by rule id with the frame selector chain in front. A frame it cannot enter gives one `warning` finding with `evidence.needsReview: true` and `evidence.unreachableFrames`, a frame where axe breaks gives `evidence.failedFrames`, and the check stays `complete`. The artifact gains an optional `frames: { injected, unreachable, failed? }` field, outside every hash. Without CDP (not Chromium) only the top document runs. A state stays its own target (ADR 0004); there is no state axis.
- `test-kit history --prune [--keep N] [--yes]` removes old runs on request (R12.5, #161). The default `--keep` is 20 runs for each side. Without `--yes` it lists what it would remove and removes nothing. It orders runs by the time in `run.json`. It keeps a run that a report or a baseline names, and a run with no readable time or side. It works only in a store with the `.test-kit-viewer` marker, refuses symbolic links, removes only `runs/<id>/`, stops at the first failed removal, prints one JSON line and refreshes the store viewer. It does not read a published `index.json` (owner decision: no `--published DIR` flag). Nothing deletes automatically. The owner approved the flag on the frozen command `history` on 2026-11-06.
- `capture --keep-existing` copies a capture from an earlier complete run of the store into the new run when it is provably the same capture. It needs a `remote: true` side. The entry gets `kept: { runId, at }` and the warning `REFERENCE_KEPT`, the command prints `Warning REFERENCE_KEPT:` on stderr, and the stdout line adds `kept` above zero. A cell of a `behavior` run is always fresh. No hash changes and no FORCE (R5.13, ADR 0009, #315).
- `capture --retries N` (0 to 2, default 0) tries a failed cell again for a transient error only: a Playwright timeout, the capture deadline, or a Chromium reset, close, timeout or empty response. It never retries an edge stop, a policy block, a 4xx or 5xx page, a refused connection or a crash. The wait is 1 s, then 2 s. A retried cell carries the warning `CAPTURE_RETRIED`, and the command prints `Warning CAPTURE_RETRIED:` on stderr. No hash changes (R5.14, ADR 0009, #315).
- The viewer lists the allowlist entries of a target in its Checks list, beside the overrides, with status, reason, owner, expiry and a short fingerprint. An unexplained absolute finding gets a fifth action, "Allowlist entry", that copies the `record-allowed` command with `--fingerprint` set to the finding's `evidenceFingerprint`. A finding with no fingerprint gets no text. Copying records nothing (R9.12, R5.3, #331).
- The viewer shows capture warnings (R5.11, #329). The report header line gets a last sentence, "Capture warnings: LAZY_IMAGES_NOT_SWEPT in 3 cells (12 in all).", and each cell shows "A: LAZY_IMAGES_NOT_SWEPT (7) · B: none" in the Overview matrix and on Evidence. The numbers equal the `captureWarnings` of `summary`. A warning adds no badge, no filter and no class.
- `record-allowed --fingerprint HASH` selects the one finding with this `evidenceFingerprint` when several match. It refuses a value that is not a hash and a value that matches no finding. The error for several matches names the option (R9.12, #331).
- `record-allowed` refuses the check `lighthouse-budget`. A budget finding has no fingerprint, stays `unexplained`, and a budget changes in the config. The rule is now in R9.8 and R9.12 (owner decision, #331).
- The `figma` provider of a design side: `{ kind: "design", provider: "figma", fileKey }`, with a node ID for each viewport in `targets[].design`. `import` exports each node as PNG at the viewport device scale and writes the same run as the `files` provider, with `fileKey` and `scale` in the provenance. It is opt-in and an exception to N3, G5 and vision principle 4. The token comes from `FIGMA_TOKEN` only. The network is used only during `import`, only to the Figma API and its image storage. A missing token fails before any request. Image URLs must be https on a Figma host. No redirect, no retry, bounded time and size. Tests use a local mock server only; nothing was run against Figma yet (R4.6, R5.5, #288).

### Changed

- The store reserves `inputs/` for project files, such as screenshot crops and the images of a `files` design side (`root: "test-kit/inputs/design"`). No command writes, moves or deletes anything there, and the store viewer does not list it. The store `.gitignore` covers it. A `runsRoot`, `--store`, `--export`, `--publish` or `diff --output` path equal to or inside it fails before any write. Migration: a project that keeps files in a second folder (for example `test-kit-local/`) can move them under `test-kit/inputs/` and drop that folder's ignore line, deny rule and deploy exclude. A configuration whose `runsRoot` is inside `test-kit/inputs` must move it (R12.6, #352). This narrows the frozen key `runsRoot` and frozen commands; the owner approved it as an exception to the freeze rule on 2026-11-08 (`docs/seam.md`).
- `before` and `after` in the scoped workflow give every pair of sides a report kind (R3.11, #324). The same local side gives `update`. The same remote side gives `deploy` (it gave `update`). A remote side then a local side gives `migration`. Any other pair of different sides gives `adhoc` (it stopped `after` with an error). A second `before` with another side replaces the first baseline. Migration: a rule with `kinds: ["update"]` no longer applies to a pair of the same remote side. Add `deploy` to its `kinds`. A `known_diffs` record for such a pair may need to be recorded again, because a rule it names may not apply. The owner decided this on 2026-11-06 (#324).
- Overlay parity of lazy-image settlement is defined and tested: a viewport-only capture (`screenshot.fullPage: false`) runs the same sweep as a full-page, element or clip capture (R5.9, #326). The integration check and a unit test cover it. No behavior change and no engine version change. R5.10 states that only `click`, `hover` and `focus` exist until a project needs more.
- A target with a `selector` now gets the `LAZY_IMAGES_NOT_SWEPT` warning too. It counts the lazy images inside the selected elements, each image once, and `run`, `before` and `after` print the same stderr line as `capture` (R5.11, #329). Stdout stays one JSON line. The count is outside every hash.

### Fixed

- The lazy-image sweep no longer captures a page before its scroll-driven state reverts (R5.9, #353). Each scroll of the sweep, and the restore, is instant, so `scroll-behavior: smooth` does not animate it. By default no settle step runs again after the restore. The capture engine version stays `1`: on a page without smooth scrolling the scroll is the same as before. Whether R5.6 needs a raise for this fix is an open owner question (section 17, item 12). A baseline of a page with smooth scrolling and a scroll-driven header, made before this fix, can differ once: run `before` again for it. A new integration check (`check-capture-lazy-settle.mjs`) captures such a page once and three more times and finds 0 differences.
- The opt-in settle key `afterSweep` waits after the restore of the lazy-image sweep for a page whose scroll-driven state reverts asynchronously, for example a header that a debounced scroll listener returns to its top state (R5.15, #355). It takes at most 20 selectors. After the restore, capture waits until the first match of each selector is visible, then for fonts and two animation frames. It needs `lazyImages: true` in the effective recipe, else the configuration fails. A selector that stays hidden fails the capture with a message that names it, and `--retries` does not try it again. The key enters `recipe.settle` and the settle hash only when set, so an unchanged declaration keeps its bytes. The integration check `check-capture-lazy-settle.mjs` has a header that reverts 1500 ms after the restore: without the key it is captured scrolled (30 px) in each capture, with `afterSweep: ["#header:not(.scrolled)"]` in its top state (70 px).
- Project `perf` (`perf --store`, `--ddev` or `--path`) no longer fails with "runsRoot must be a plain relative path" when the path to the configuration goes through a symbolic link, such as the macOS temp folder. It now compares the real store path with the real configuration directory (#359).

## [1.2.0] - 2026-11-08

Stable release of 1.2. It holds the same code as `1.2.0-rc.1` (commit 9abdfd6), with no change. A pilot on a WordPress project ran the candidate on 2026-11-07: the styleguide `before` and `after`, production against local with `before --side production` and `after --side local` (kind `migration`), the store viewer and `history --publish`. It found no blocking bug in the package. Read the migration notes under Changed of `[1.2.0-rc.1]` before you update from 1.1.0. The default store moves from `.test-kit/` to `test-kit/`, and the store holds page captures: keep it out of every deploy. A scoped-workflow baseline made before 1.2.0 never matches: run `before` again.

The `--ddev` option still captures the DDEV router 404 for a page that redirects to its canonical URL (#348). Leave `--ddev` off for a remote-against-local comparison until #348 is fixed.

This section was added after the release. The GitHub Release of `v1.2.0` holds the same text and the notes of `[1.2.0-rc.1]`.

## [1.2.0-rc.1] - 2026-11-06

First release candidate for 1.2.0. It is not a stable release. `package.json` says `1.2.0`, so `--version` prints `1.2.0` for this candidate too; `npm ls @parisek/test-kit` shows the commit. Read the migration notes under Changed before you update. The default store moves from `.test-kit/` to `test-kit/`, and a scoped-workflow baseline made before 1.2.0 never matches: run `before` again. The capture engine version is `1`. A run made before 1.2.0 has no stored `recipe` and still compares.

### Added

- A screenshot capture of a page target with `settle.lazyImages` off records `warnings: [{ code: "LAZY_IMAGES_NOT_SWEPT", count }]` when lazy images did not load (R5.11, #308). The field is outside every hash. `compareRuns` copies it to `row.warnings`, `summary` counts it as `captureWarnings`, and `capture` prints one stderr line. Stdout stays one JSON line. A bad stored value is ignored.
- The static viewer at the store root refreshes after every workflow command that writes the store (`run`, `before`, `after`, `report`, project `perf`), with no flag. `capture`, `import` and plain `perf` refresh it too when their `runsRoot` is the default store. `diff` does not. The store holds `index.html`, `app.js`, `style.css`, `favicon.svg` and `index.json` beside `runs/` and `reports/`. Serve `test-kit/` from any static server to browse history. Files are written as temp file plus rename. A report with raw HTML evidence is listed without a path and a warning: use `history --publish DIR` for an inert copy. The viewer guards only report links. A run can hold raw HTML (the Lighthouse `<base>.html` from `perf`), and a static server sends it as active content from the viewer's origin: use the viewer on a local site only and never deploy the store. This is new default behaviour that the owner allowed as an exception to R5.1 on 2026-11-06 (R10.16, #312). It writes only inside the store. The first refresh writes a marker `.test-kit-viewer`. A store that holds a viewer file name and no marker is left untouched, and the refresh returns a warning. The guarantee covers files that exist when a refresh checks the store; the store belongs to test-kit, so do not write your own files into it. The owner extended the refresh to the low-level commands in round 3 of #312 (2026-11-06).
- A side of kind `design` with the provider `files` holds supplied PNG images. `test-kit import --side <id>` imports the files that `target.design` maps (viewport ID to a path under the side `root`) into an immutable run, with the provider, source path, import time, sha256 and size of each image. `diff` compares that run with a captured run as a `convergence` pair. A viewport with no mapped file is `missing`, never `match`. An image whose width is not the viewport width times the device scale is `incompatible`, and the diagnostic names both sizes. A path must stay inside `root`: `..`, an absolute path and a symlink escape fail the import before a run exists. No network is used. A configuration without a design side changes nothing. The owner confirmed the command, the config keys and the run field on 2026-11-06 (R4.6, R5.5, R8.15, #288). The `figma` provider is not built.
- Each captured entry that `capture` writes stores its effective capture recipe as `recipe: { version, scope, settle }` (R5.6, ADR 0007, #49). `version` is the capture engine version, now `1`. Two captures of one target with different recipes, or a different version, are `incompatible` for that target only, and the diagnostic names the part, for example `recipe.version (A: 1, B: 2)` or `scope.selector` (R8.16). A run made before this change has no `recipe` and reads as version 1, so it still compares. The run `settingsHash` does not change.
- The content-box crop `target.box: "content"` has a requirement (R5.7) and tests that prove it is part of the recorded scope: `recipe.scope.box`, a per-target `incompatible` for a box change, and a diagnostic that names `scope.box` (#49, slice 2, ADR 0007). No behavior change.
- Per-target settlement (`target.settle`, `target.settleBySide`) has a requirement (R5.8) and tests that prove the merge order, the per-target and per-side `incompatible`, and the bounds, with the merged result stored as `recipe.settle` (#49, slice 3, ADR 0007). No behavior change.
- Lazy-image settlement (`settle.lazyImages`) has a requirement (R5.9), unit tests, and an integration check (`check-capture-lazy-images.mjs`) that proves a full-page, an element and a clip capture all show an image that a scroll-triggered loader sets, and that the recipe records the key (#49, slice 4, ADR 0007). No behavior change.
- Reveal steps (`settle.reveal`: `click`, `hover`, `focus`) have a requirement (R5.10), unit tests for the recorded order, replacement and bounds, and an integration case that a step with no match fails only its target (#49, slice 5, ADR 0007). No behavior change. New operations (class changes, modal state, blur) wait for an owner decision.
- `settle.pin` is a list of at most 20 selectors. For the capture only, each match gets `position: static !important`, so a sticky or fixed header no longer shows again in a full-page screenshot. It is off by default, merges like the other settle keys, is recorded as `recipe.settle.pin`, and a change makes only that target `incompatible`. A selector with no match fails that target's capture. It adds no request, so it works on a remote side. The content below a `fixed` header moves down by its height on both sides (R5.12, ADR 0008, #294). The capture engine version stays `1`.
- An allowlist for absolute findings (R9.8, R9.12, ADR 0004 questions 3 and 4, #254). Each absolute finding of a content check or the axe pack carries an `evidenceFingerprint` of its own evidence: SHA-256 over a canonical descriptor with no run id, so a new run of unchanged evidence keeps it. A person adds an entry to `test-kit.allowlist.json` beside the config with `test-kit record-allowed REPORT --target ID --check ID --reason TEXT --owner TEXT` (optional `--viewport`, `--expires`, `--config`, `--allowlist`). `diff` and `after` read the file (`--allowlist FILE` sets another path) and write `report.allowlist` with a status for each entry: `active`, `expired`, `stale`, `unchecked`, `wrong-basis`. Only an `active` entry makes a finding `explained`. A `stale` or an `expired` entry is reported, in `summary` and `query` counts too, and does not fail the run. An invalid file fails the command before any report is written. The `lighthouse-budget` finding has no fingerprint yet and stays `unexplained`. The viewer does not list allowlist entries yet.

### Changed

- `before --side production` followed by `after --side local` compares a remote side with a local side in the scoped workflow. The report has kind `migration` (R3.11, #240). The same side for both gives `update`, as before. Any other pair of sides stops `after` with an error. No new flag and no new command. The selection scope hash no longer holds the side. Migration: a baseline made with an earlier version never matches. Run `before` again, then `after`. The owner decided this on 2026-11-06 (`docs/seam.md`).
- The default store is `test-kit/` (was `.test-kit/`) and the `runsRoot` default is `test-kit/runs` (was `.test-kit/runs`). The owner allowed this as a one-time exception to the freeze rule in the minor release 1.2.0 (`docs/seam.md`, R12.1, #312). The folder has no leading dot, so a web server that denies dot-directories can serve it. Migration: delete the old `.test-kit/` by hand. A command never reads, moves or deletes it. Replace `.test-kit/` with `test-kit/` in the project `.gitignore` and in any deploy or rsync exclude list. The store holds page captures, and git-ignored is not deploy-excluded: keep it out of deploys. An explicit `--store` keeps the old store for `run`, `before`, `after`, `report`, `history` and project `perf` (`--store .test-kit`). An explicit `runsRoot` keeps working for `capture`, `import`, `diff` and plain `perf`. A project that keeps the old store with `--store .test-kit` must also set `"runsRoot": ".test-kit/runs"`, or `capture`, `diff` and plain `perf` use `test-kit/runs` and the stores split. Old baselines are not carried over, so run `before` again. A command prints one line on stderr when it uses the default store and finds an old `.test-kit/` beside the configuration.
- A store without a `.gitignore` gets one with `*`, also an explicit `--store`. Migration: a project that already has an unrelated `test-kit/` folder must rename it, or pass `--store`, before it upgrades. Otherwise new files there become ignored by Git. `capture`, `import` and plain `perf` write it too when they use the default `runsRoot`. The owner approved this, the stderr notice, the early `after` failure and the runtime copy in the store for the frozen commands in round 3 of #312 (2026-11-06; `docs/seam.md`).
- The runtime copy of the configuration now lives in the store (`.runtime-<uuid>.json`) for the length of one command.
- `after` with no baseline run tells you to run `before` again.
- The content extractor stores `hidden: true` on each hidden heading, and the `heading-outline` message names hidden headings. The finding set stays the full DOM outline, so nothing is suppressed (R7.5, #83). The extractor version rises to `1.1.0` (R7.4). A content snapshot from an earlier extractor is refused, so capture the content again before you compare.

## [1.1.0] - 2026-11-06

Stable release of 1.1. It holds `1.1.0-rc.3` and the change below. Read the migration notes of the candidates before you update from 1.0.0: `[1.1.0-rc.1]` (report `schemaVersion` 3, behavior version 2), `[1.1.0-rc.2]` (Node 20.19 or newer, status and redirect differences no longer read `match`) and `[1.1.0-rc.3]` (new text of an `incompatible` diagnostic). The owner released it without a pilot on a project.

### Changed

- The development dependency `lighthouse` moves from 13.5.0 to 13.6.0 (#247). The README names the pinned version. The optional peer range is unchanged.

## [1.1.0-rc.3] - 2026-11-06

Third release candidate for 1.1.0. It is not a stable release. `package.json` stays at `1.1.0`, so `--version` prints `1.1.0`; `npm ls @parisek/test-kit` shows the commit. Nothing new runs by default. The diagnostic text of an `incompatible` row changes: it now lists each differing setting with both values. A script that matches the old text must match the new form.

### Added

- `targetSource` takes two opt-in booleans, `variants` and `pages` (R13.52, #94). `variants: true` makes one `component` target for each `styleguide.<variant>.twig` of an entry: ID `<component>--<variant>`, path `<mount>/render/component/<id>?canvas&variant=<variant>`. `pages: true` reads `<mount>/api/pages` and makes one `page` target for each page: ID `page--<id>`, path `<mount>/render/page/<id>?canvas`, variants as `page--<id>--<variant>`. `include` now names target IDs, and a component ID also selects its variants. A page with `has_styleguide: false` is listed as no fixture, like a component. Without the keys nothing changes.
- An `incompatible` row names each differing capture setting and both values, for example `settle.lazyImages (A: false, B: true)` (R8.9, #279). The README has a section "Lazy images and reveal", and the template config has two sides with one `settle` recipe.
- A side, local or remote, may set `thirdParty` to `"drop"` or `"block"` (R3.10, #252). `"drop"` makes a local side abort a GET or HEAD frame or subresource of another origin and keep the capture, as a remote side does. Both sides record the aborted request in `dropped`. The value enters the capture settings hash, and a pair with different values is incompatible. A top-level navigation and every non-read request still fail. Unset keeps today's behavior.

### Fixed

- A target ID that equals a no-fixture ID, for example a component `page--x` and a page `x` with `has_styleguide: false`, now stops the `targetSource` read with `STYLEGUIDE_CATALOGUE_INVALID`. Before, both IDs entered the run (R13.52, #94).

## [1.1.0-rc.2] - 2026-11-06

Second release candidate for 1.1.0. It is not a stable release. `package.json` stays at `1.1.0`, so `--version` prints `1.1.0`; `npm ls @parisek/test-kit` shows the commit. Read the migration notes under Changed before you update: Node 20.19 or newer is required, and a pair with a status or redirect difference, or an incomplete `status` artifact, no longer reads `match`.

### Added

- The viewer shows the scope of a scoped report: one line in the report header on every view ("Scope: 2 of 63 targets, 1 of 4 viewports. 250 cells skipped."), and the full lists in "Run details". A report without `meta.scope` shows nothing new. The count of skipped cells equals the `skipped` of `summary` (R4.5, #287).
- Design record for the ESLint and Stylelint entry points: optional peers with set ranges, a clear error for a missing required peer, project values as project input, and disable comments and overrides as the "baselines" (R13.46 to R13.50, ADR 0006, #26). The owner approved the four details on 2026-11-05. No code changes.
- A difference in the final status code, the final path or the redirect chain between side A and side B is a finding of the `status` artifact, for every pair kind. It counts in the class of the target and in `summary`. Asset counts never make a finding. The viewer names the differing fields. `record-known` accepts `--artifact status`, so a known difference can explain an intended redirect. The report schema is unchanged: a `status` finding has no `checkId`, like a screenshot or HTML finding (R6.13, #278).
- Entry point `@parisek/test-kit/stylelint`: the shared config object and the five `portadesign` rules (`no-duplicate-import`, `no-undefined-tailwind-prose`, `prefer-utility-over-apply`, `import-order`, `no-length-division`). The entry is a CommonJS file, so `require` and `import` both load it. Rule IDs and the namespace stay as in the first consumer project. The config holds no project pseudo-classes and no ignore paths: a project adds them after the object. `stylelint` and `stylelint-config-standard` are marked optional in `peerDependenciesMeta`, which is a package-manager flag: both are required by this entry, and a missing one throws `LINT_PEER_MISSING`. Rule messages carry no project links, and the rules set no `meta.url` (R13.50). Loading the entry loads no browser package. Stylelint 17 needs Node 20.19, so this entry needs the new `engines` floor. The lint tests skip with a message when the peers are absent (R13.40, R13.46 to R13.50, #26).
- Entry point `@parisek/test-kit/eslint`: the shared flat config and the four `portadesign` rules (`no-top-level-heavy-lib-import`, `no-deprecated-dependency`, `no-top-level-throw`, `require-reduced-motion-guard`). Rule IDs and the namespace stay as in the first consumer project. The config holds no vendor globals and no ignore paths: a project adds them after the array. `eslint`, `@eslint/js`, `eslint-plugin-import`, `eslint-plugin-vue`, `vue-eslint-parser`, `globals` and `typescript-eslint` are optional peers. A missing `@eslint/js` or `eslint-plugin-import` throws `LINT_PEER_MISSING`. A missing enhancement drops its config block and prints one warning (`globals` also turns `no-undef` off). "Optional" in `peerDependenciesMeta` is a package-manager flag: the two required peers still fail at import. Rule messages carry no project links, and the `messageIds` stay. Importing the entry loads no browser package. The lint tests skip with a message when the peers are absent, so `npm test` needs no dependency (R13.40, R13.46 to R13.50, #26).
- `capture --packs` runs the packs of the `packs` key that have a page step on the page that capture already has open (R13.51, #231). Only `a11y` has one today. `lint` and `swiper` are listed in the output as skipped. `diff` writes the stored result into the report as an absolute result, and the viewer and `summary` show it. A missing `axe-core` gives `missing` and a broken run gives `failed`; both make the run `partial`. Without the flag nothing runs. The flag is an addition to the frozen `capture` command (`docs/seam.md`).
- A side, local or remote, may set `allowOrigins`, for example `[{"origin": "https://use.example-site.net", "types": ["stylesheet", "font"]}]`. The capture then reads those HTTPS origins with GET and HEAD for the named types (`stylesheet`, `font`), so a web font from a font host loads. A redirect from such an origin to an origin not on the list fails the capture. The capture verifies the certificate of these origins, also on a local side, and fails the capture when a request to such an origin fails or gets an HTTP error answer (400 and above). The list is part of the capture settings hash when it is not empty, so a pair with a list on one side only is incompatible and the diagnostic names `allowOrigins`. Owner decision in #251 (R3.9).
- The viewer names the components a `targetSource: styleguide` run skipped as no fixture: one sentence in the header line ("Not compared: 3 components have no fixture."), and the list in "Run details". A report without `noFixture` shows nothing new. The count equals the `noFixture` count of `summary` (#290).

### Changed

- The viewer build uses vite 8.3.5 (was 8.3.4), with the rebuilt `viewer/app.js`. This supersedes the Dependabot update #239.
- `engines.node` is now `>=20.19` (it was `>=20`). Stylelint 17 needs Node 20.19, and the ESLint and Stylelint entry points (R13.46 to R13.48, ADR 0006) need it. The owner approved the narrowing on issue #26 on 2026-11-05, and on 2026-11-06 allowed it in this minor release as a one-time exception to the freeze rule (`docs/seam.md`, #298). CI runs the Node 20 job on 20.19. Migration: a project on Node 20.0 to 20.18 updates Node to 20.19 or newer (22 works) before it updates its pin. `npm install` warns on an older Node, and `npm install` with `engine-strict` fails (`docs/seam.md`, "Runtime requirement", #26).
- Docs only: the tag lists name `v1.1.0-rc.1`. R11.2 names the 60000-byte bound and the cut marks. R4.5 records the scope line of the viewer. DESIGN.md names `noFixture` in the scope line rule.
- The `changed` flag of a stored `status` diff is true only when the final status, the final path or the redirect chain differs. Before, a change in the asset counts alone also set it. `query` and the viewer now agree with the finding. A report written earlier keeps `changed: true` for such a pair. Run `diff` again to refresh it (R6.13, #278).
- Migration note: a pair that captured `status` and had a redirect or status difference read `match` before. It now reads `unexplained` until a known difference explains it. A pair with equal status, path and chain is unchanged. A status-only cell stays unclassified. R6.1 now says so (#278).

### Fixed

- An incomplete `status` artifact (`failed`, `missing` or `incompatible`) now makes its cell incomplete, as a screenshot or HTML artifact does. Before, a cell with a complete screenshot read `match` while its status evidence was missing. `compareRuns` and `cellState` agree, so the viewer and `summary` agree. Migration: a report that read `match` with an incomplete `status` artifact now reads incomplete. Run `diff` again to refresh a stored report. A run without the `status` artifact selected is unchanged (R8.7, R6.13, #295).
- `summary` and `query` keep every answer under 60000 bytes, the limit of the behavior query. This implements the size limit of R11.2. `summary` copies only `kind`, `aRunId`, `bRunId` and `key` of `pair`. It cuts a run id of `pair` or `subject` to 200 characters, ends it with `…` and sets `aRunIdTruncated`, `bRunIdTruncated` or `runIdTruncated`. It cuts a target id to 200 characters, ends it with `…` and sets `idTruncated: true`, so `--target` with that id does not match. Both queries halve their longest list until the answer fits and add the omitted count (`checksOmitted`, `rulesOmitted`, `redirectsOmitted`, `omitted`). A normal answer does not change (R11.2, #272).
- `fast-uri` (a dev-only indirect dependency through `ajv`) is 3.1.9 (was 3.1.8). It fixes GHSA-333x-w4r6-6crp (#246).

## [1.1.0-rc.1] - 2026-11-05

First release candidate for 1.1.0. It is not a stable release. `package.json` says `1.1.0`, so `--version` prints `1.1.0` for this candidate too; `npm ls @parisek/test-kit` shows the commit. Read the migration notes under Changed before you update. The report is `schemaVersion` 3: a stored version 2 report reads as version 3. The behavior version is 2: a stored version 1 behavior run reads `incompatible` against a new run (R8.9).

### Added

- The optional config key `targetSource` reads component targets from a styleguide side: `{ "source": "styleguide", "side": "styleguide" }`, with optional `mount` (default `/styleguide`) and `include`. Capture reads `<mount>/api/components` and makes one `component` target for each entry, rendered at `<mount>/render/component/<id>?canvas`. A component with `has_styleguide: false` is skipped: it sends no request, it is no target, and the run manifest, the report and `summary` list it as "no fixture". A bad catalogue, a wrong mount or an unknown name in `include` stops the capture before a run exists. A removed component reads `missing` in a `self-baseline` pair. `perf` refuses these targets (R13.3, R8.7, #94). The key is absent by default and changes no existing config or settings hash (R5.1).
- `capture --target ID,ID --viewport ID,ID` captures only the selected cells and records `selection` in `run.json`. The run keeps the full target and viewport lists, so its settings hash equals the hash of a full run. `readRun` validates `selection`. `diff` skips a cell only when it lies outside a recorded selection, and a selected cell without a capture stays `missing` (R8.7). A run without `selection` behaves as before. `diff --target` and `--viewport` filter the pair on top of that. The report records `meta.scope` and `meta.skipped` when a selection or filter applies, and `summary` returns `skipped` when it is above zero. Both flags are additions to the frozen commands `capture` and `diff` (`docs/seam.md`; R4.5, #280). Only targets and viewports are selectable; there is no cell list.
- The report writes `schemaVersion` 3. A report has exactly one of `pair` and `subject`, a `checks` catalog with `basis`, `layer` and `title`, and an `overrides` list. A finding may carry `checkId`, `runId`, `layer` and `location`. An absolute result has an artifact index with `evidence` and `result`, at viewport or target scope. The reserved target `@project` holds lint findings with no component. `validateReport` rejects a mismatch of each rule (R9.7 to R9.11, #230).
- Each artifact index lists the selected checks in `scope.checks`. The producer derives the list from the run settings (ADR 0004, question 2).
- The behavior runner writes `contract` on each step. The catalog key is `behavior.<contract name>`, and a `-detect` or `-scoping` step folds into its contract. The registry records the origin of each contract. The feedback summary names the contract by its name and gives the same key (ADR 0004, question 1).
- The six built-in content checks export `basis`: `text-difference` is `relative`, the other five are `absolute` (R7.2).
- `summary` returns `subject` (`null` for a pair report) and `pair: null` for a subject report. `queryArtifact` reads `lint` and `a11y` artifacts at target scope.
- A rule scope (`applies`) and the scope of an override accept the artifacts `behavior`, `lighthouse`, `lint` and `a11y`, and the kind `single-run`. Before, only `screenshot`, `html`, `status` and `content` were valid. A rule or override can now limit these results on the same axes (R8.5, R9.7, #230).
- `query` copies only `violations` and `checks` from an absolute result, and the check names of `scope`. `summary` copies only `kind`, `runId` and `key` of `subject`. Other keys in a report file never reach the agent (R11.2).
- The viewer shows a subject report, the project entry, a "Checks" list for absolute checks (R8.6), and the check, layer and location of a finding.
- `text-difference` lists the lines that exist on one side only. Its finding evidence carries `onlyInA`, `onlyInB`, `onlyInACount`, `onlyInBCount`, `sideA` and `sideB`. The lines are whitespace-normalised and counted as multisets. The lists hold the first 20 lines, each cut at 200 characters. The counts are exact. A change of whitespace only gives no finding. The same lines in another order give a finding with `orderChanged: true`. `query --artifact content` prints these lines first as `diff.oneSided`, with the name of each side, and removes them from the findings. `summary` adds `lineGapTargets`, the number of targets with a gap, when it is above zero. The check version is `1.1.0`. Comparison sidecars of version `1.0.0` still load, and their finding keeps `before` and `after`. The evidence of a built-in check is Experimental (`docs/seam.md`) (#281).
- A remote capture records the requests it aborts per resource type and origin (no path or query) as `dropped` in `run.json`. `diff` copies it into the report. `summary` and the viewer warn when a `font` or `stylesheet` request was aborted, so a page that renders in a fallback font is visible. The verdict does not change (R3.8, #251).

### Changed

- Docs: the tag lists, status lines and install examples name `v1.0.0` as the stable release. The `runsRoot` notes say `1.0.0`, not `1.0.0-rc.8`, which no tag carries (#106).
- Docs: the README names the cause of `git+ssh` in `package-lock.json`: a DDEV `post-start` hook that runs `npm install`. The fix is on the project side: run `npm ci` in that hook (#289).
- The default report version changes from 2 to 3. `diff` writes `schemaVersion` 3. `adaptReport` reads versions 1, 2 and 3 and returns version 3 (R9.1, #230). `docs/seam.md` marks `report.json` "Not frozen" (`docs/seam.md`, versions table, row "Report `report.json`"), and the owner decided the break on #230. The alpha clause of R13.9 ended with the stable release and does not cover it.
- Migration note, cost 1: the behavior version is 2 (it was 1). `docs/seam.md` lists the bump, with the identity of a behavior finding ("Not frozen, decided 2026-11-04"). A stored version 1 behavior run no longer compares with a new run. The pair reads `incompatible` (R8.9). Capture the older side again.
- Migration note, cost 2: `known_diffs` no longer explains an absolute content finding. A known difference applies to a relative check only (R7.3). The five content checks other than `text-difference`, and `lighthouse-budget`, are absolute. Their findings stay `unexplained` until the allowlist ships (#254).
- Migration note, cost 3: `record-known` refuses an absolute finding with the error "A known difference applies to a relative check only (R7.3)". Existing `known_diffs` records stay in the config, and they still explain a relative finding.
- Migration note, cost 4: a stored version 2 report reads as version 3 and sorts its absolute findings again. A finding that the old report showed as `explained` now reads `unexplained`. Run `diff` again to write a version 3 file.
- Migration note: a reader that supports only version 2 rejects a version 3 file with a message about `schemaVersion`. Update the viewer and the package together. A version 2 behavior finding gets the catalog key `behavior`, because it names a step id and not a contract.

### Fixed

- `diff` no longer writes the fixture label `example-site` as `meta.project`. A report names no project, and the viewer shows "Local reports". A stored report with the label still loads (#282).
- A remote capture no longer records `data:`, `blob:` or other non-http(s) requests in `dropped`. They used list slots and could push real origins out. The viewer copy says "stylesheet" everywhere (R3.8, #251).
- `before`, `after`, `run` and `perf` with `--ddev` inside the DDEV container no longer fail with a raw "Unexpected token" parse error. They say to run `--ddev` on the host (#253).
- The JSON-like error of a pack names the class of a class instance ("an instance of class Box"), not "an Object" (R4.4, #259).
- `capture` and `perf` stop on a DDEV project that is not running and name the fix: "The DDEV project is not running (status: stopped). Run ddev start." The check runs before Playwright loads, so no browser starts and no run directory exists (#255).

## [1.0.0] - 2026-11-04

First stable release. It holds `1.0.0-rc.7` and the two changes below. The seam in `docs/seam.md` is frozen for 1.x. To move from 0.5, read `docs/upgrade-from-0.5.md` and the Migration section of `[1.0.0-rc.1]`.

### Changed

- Breaking: the default `runsRoot` is `.test-kit/runs`. It was `tests/visual/runs`, which sits outside the ignored store, so a first capture left captured pages as untracked files. An explicit `runsRoot` is unchanged. To keep the old place, set `"runsRoot": "tests/visual/runs"` (R12.1, #250).
- `LOCAL_NAVIGATION_REQUIRED` names the first blocked request: method, origin, resource type and kind (top-level navigation, frame navigation or subresource). It names no path, query or fragment. The code is unchanged (R3.7, #252).

## [1.0.0-rc.7] - 2026-11-04

Seventh release candidate for 1.0.0. It is not a stable release. A remote side can pass Cloudflare JavaScript detection, and a remote run stops at the site edge.

### Added

- A remote side may set `challenge: "cloudflare"`. The capture then lets through a `POST` that is not a navigation to `/cdn-cgi/challenge-platform/` on its own origin, with plain characters in each path segment below it, so Cloudflare JavaScript detection no longer fails the capture. A redirect of that `POST` and every other non-read request still fail. A local side refuses the key (R3.5, #243).
- A remote run stops at the first Cloudflare challenge mark (`cf-mitigated`) or at a 403 or 429 on the page. The rest of the run sends no request (R3.6, #243).

### Changed

- A remote side has no opt-out from R3.6. A remote page that answers 403 or 429 used to give a captured row. It now fails with `REMOTE_EDGE_STOP`, and every later row fails with `RUN_STOPPED`. A local side is unchanged (R3.6, #243).

## [1.0.0-rc.6] - 2026-10-27

Sixth release candidate for 1.0.0. It is not a stable release. A remote side can name itself with a User-Agent, Evidence opens on the worst target, and the viewer tab shows the tool mark.

### Added

- A remote side may set `userAgent`, so a site firewall that blocks `HeadlessChrome` lets the capture through. A local side refuses the key. The value is not part of the capture settings hash (R3.4, #241).

### Changed

- Evidence opens on the first target of the worst class when no target is selected. A target in a deep link or a click wins (#226).
- The viewer tab shows the tool mark as its icon. The icon is a same-origin file, so the `serve` CSP stays unchanged (R10.11, #237).
- The seam document records the owner's confirmation of the seam list (#236).

## [1.0.0-rc.5] - 2026-10-25

Fifth release candidate for 1.0.0. It is not a stable release. It fixes viewer findings of the redesign acceptance (#148), hardens two pack checks, and documents the server cache rule for a publish directory (#217).

### Fixed

- Muted viewer text takes its color from the token, not from opacity, so it meets the contrast rule in both themes (#219).
- The theme button shows its text at every width. "Clear filters" shows only when a filter is active. Decision commands stay on one line in a scroll box (#221).
- The target toggle label shows at every width (R10.2, #222, #227).
- The Evidence summary line is a named group, so its label reaches assistive technology (#216, #224).
- The viewer uses one ratio format everywhere. A ratio below 100 that rounds to 100 reads ">99.99%" (#206, #223).
- The pack snapshot walk stops at the depth limit when a frame is pushed, so a hostile Proxy cannot grow it without end. A failed copy of a contract set names the set (#115, #121, #233).
- The axe pack rejects a count of -0 in a stored artifact. Its README quotes the busy-page message of the code (#120, #234).

### Changed

- The tailwind-base migration guide names a server rule that serves the publish directory without a long cache (#217, #225).
- Seam, upgrade and migration documents name the existing tags and the pilot pin (#220, #228).

## [1.0.0-rc.4] - 2026-10-24

Fourth release candidate for 1.0.0. It is not a stable release. It replaces the viewer with the redesign of issue #148: a Home page with the history of comparisons, a report page with four views, and a deep link.

### Added

- The viewer Home lists the comparisons as a history, newest first, with the latest verdict, its counts and a verdict history (R10.2, #167, #168).
- The report page has four views: Overview, Evidence, Findings and Run info (R10.4, #171). It has a breadcrumb, the report time, and older and newer links (R10.3, #170).
- A deep link selects the report, the view, the target, the viewport, the evidence type and the finding (R10.14, #165, #174, #175). Behavior is an evidence type (#172).
- A finding offers four decision actions: Fix, Known difference, Noise or unstable, and Pass on. Each copies a link or a command (#197).
- `history --publish` writes `viewports` and `summary` for each report in `index.json` (R10.13, #160). `summary` agrees with the counts of the `summary` command. It is `null` for a legacy or invalid report. An index without them stays valid (schemaVersion 1).
- A side can carry `production: true`. `perf` against such a side needs `--consent` (#177).
- The review skill `vision-check` and the record checker `scripts/milestone/check-record.js` (#159).
- The design files `PRODUCT.md`, `DESIGN.md` and `docs/viewer-workflow.md`. They bind viewer work (#150, #151, #154).

### Fixed

- A target whose state is not `complete` never reads `match` (R8.12, R8.7, #189).
- `perf` refuses a remote side in its plan (R3.3, #181).
- The viewer treats an HTML body as a missing source and falls back to `index.json` (#147, #158).
- The viewer shows the source form only when `report.json` and `index.json` are both missing (R10.10, #169).
- Viewer accessibility and colors: every text size is at least 0.75rem (#185). Every control has a 2.75rem hit area on a coarse pointer (#187, #192). Badges and counts use the verdict colors of DESIGN.md (#186, #196). Red marks only unexplained, and an incomplete state is amber (#188, #191). The summary warning has a border, not a side stripe (#183).
- Viewer findings of the acceptance critique: a 1040px report column with incomplete shown as a state (#199), a verdict sentence on the report (#200), local run times with the ISO time in a title (#201), no green dot on local labels (#202), less repeated noise in the matrix (#205), a "View" group with the "Evidence type" label (#207), and no filters on Run info (#208).
- The viewer asks the server before it uses a cached `index.json`, `report.json` or evidence file, so a reload after a new publish shows the new data (#209, #210).
- The Filter group shows each class once: All, Unexplained and Match, with "More filters" for the other classes, Measurement and Cause (#203, #214).
- The Evidence view shows the run summary as one line with a "Run details" disclosure (#204, #215).

### Removed

- The viewer prototype mode for planned artifacts (#173).

### Changed

- Specify the viewer redesign (R10.2 to R10.5, R10.10, R10.13 to R10.15, #156) and record the owner decisions of 2026-10-22 (#164). The default set of checks is empty (R5.1). Snapshots stay until a person removes them.
- Measured findings of incomplete checks may set the target class (R8.12, #180).
- Spec wording notes after the ADR 0004 alignment (#176).
- DESIGN.md records the touch size rule (#195) and drops a stale badge color note (#190).
- DESIGN.md records the Filter group rule and the Evidence summary rule (#203, #204, #213).
- The migration guide records a second consumer run on 2026-10-23 (#136, #211).
- The `summary` and `query` output is pinned on fixtures (#157).
- README and `docs/rc-trial.md` put the static publish path first (#145).

## [1.0.0-rc.3] - 2026-10-20

Third release candidate for 1.0.0. It is not a stable release. It adds static-first output (ADR 0005): `history --publish DIR` writes a stable directory that the viewer reads without a server, and the viewer lists reports from its `index.json`. Try it with `docs/rc-trial.md`.

### Added

- Add to the viewer a list of reports and runs. It reads `index.json` of a publish directory when `report.json` is absent (R10.13).
- Add `buildPublishIndex` in `src/export/index-file.js`, the pure writer for the publish `index.json` (R10.13).
- Add `history --publish DIR` (R10.12, R10.13, ADR 0005). It refreshes one stable directory in place with a lock, a stage and a backup. It writes a marker, an `index.json`, one viewer copy, `run.json` files and report evidence. A report with missing or too large evidence, or one that fails validation, is listed with `path` `null`. It checks `DIR` again immediately before the swap and refuses a missing history store. It refuses unsafe directories before any write and reports crash states with the recovery table. It is opt-in and cannot combine with `--export` or `--port`.

### Changed

- Move `validId` to `src/history/valid-id.js`, so the pure index writer does not import the history I/O module. `src/history/index.js` still exports it. `buildPublishIndex` now throws when `now` is `null` or missing.
- Split `writeReportEvidence` out of `exportReport` in `src/export/report.js`. Export output is unchanged.
- Specify static-first output (ADR 0005). R10.1 and R10.11 change. R10.12 (in-place refresh of a publish directory) and R10.13 (`index.json`) are new. The vision gains a "Static first" section. The code now follows: the index writer, `history --publish` and the viewer list of reports from `index.json` exist.
- Record what one consumer project verified once with `v1.0.0-rc.2` on a local site. This changes documents only.
- Update `docs/migration-guide-tailwind-base.md`. The candidate tags exist. The verified steps are marked. The report path is free.
- Answer the R8.9 question in the guide and in `docs/seam.md`. A package version change does not make a run incompatible. A Playwright or Chromium version change does.
- Add to `docs/rc-trial.md` how to tell a candidate from a stable 1.0.0. Say that Playwright 1.64.1 is the tested version, not a requirement.
- Add a note on `git+ssh` URLs in the lockfile to the install documents. One consumer project saw them with npm 11.19 and 11.20. The note gives the `git+https` workaround.
- State in `README.md` that `--ddev` replaces the origin of the side. A side may name an `https://*.ddev.site` origin.

## [1.0.0-rc.2] - 2026-10-19

Second release candidate for 1.0.0. The owner tags it. It is not a stable release. It holds the changes merged since `1.0.0-rc.1`. They are repository setup and dependency updates. No change to the package code, the project configuration or the report format. The compiled viewer is rebuilt with a newer Vue. Try it with `docs/rc-trial.md`.

### Added

- Add Dependabot for the root package, `frontend/` and GitHub Actions, a code owners file, a pull request template and issue templates. These files are not part of the package. Dependabot opened its first update pull requests (#130 to #134) after the setup landed on `main`.

### Changed

- Rebuild the viewer (`viewer/app.js`) with Vue 3.5.44. `THIRD_PARTY_NOTICES.txt` names Vue 3.5.44. The other `frontend/` dev dependencies move to `@vitejs/plugin-vue` 6.0.10, `vitest` 5.0.5 and `jsdom` 30.1.3.
- Pin the dev dependency `@playwright/test` to 1.64.1. `docs/rc-trial.md` installs the same version and uses the tag `v1.0.0-rc.2`.
- Update the CI actions to `actions/checkout` 7, `actions/setup-node` 7 and `amannn/action-semantic-pull-request` 6.1.1. `release.yml` uses checkout 7 and setup-node 7. The tag rules and the checks in `release.yml` do not change.

## [1.0.0-rc.1] - 2026-10-19

First release candidate for 1.0.0. The owner tags it. It is not a stable release. The seam freeze in `docs/seam.md` starts at this tag. The candidate holds the changes merged since 0.5.0. Try it with `docs/rc-trial.md`.

### Added

- Add the opt-in accessibility pack `@parisek/test-kit/packs/a11y` (R7.2, R13.42, R8.7, issue 102). It maps axe-core results to findings with layer `package`, the axe rule id, severity from impact, and evidence (selector, capped HTML, help URL). A thin runner `@parisek/test-kit/packs/a11y/runner` injects axe-core into a Playwright page. `axe-core` is an optional peer dependency. A missing run gives `missing`. A broken run, bad options or a run in which no rule ran gives `failed`. None gives `complete`. An axe `incomplete` rule and cut evidence each give a `warning` finding and do not open the check. Every violation rule gives a finding, and rule counts are reconciled. Nothing runs by default (R5.1). No report change.
- Add the pack entry point `@parisek/test-kit/packs` (R7.2, R13.42, R13.43). It defines packs, layers custom checks (package, project, component, page) and runs them with fail-closed states (R8.7). Nothing runs by default (R5.1). No report change: the code still writes `schemaVersion` 2.
- Add versioned component contracts to the packs API (R13.42, R8.7). `detectMajor` reads an exact version and its source. `defineContractSet` and `defineVersionedPack` build contract sets keyed by library major, each with an owner. The new entry point `@parisek/test-kit/packs/swiper` holds Swiper 12 and Swiper 14 sets. An unknown or unsupported version gives `missing`, never a pass. Nothing runs by default (R5.1).

- Add the opt-in `lint` pack (`@parisek/test-kit/packs/lint`, R7.2, R8.10, R9.9, R9.11, #103). It reads ESLint and Stylelint JSON as two absolute checks, `eslint-rules` and `stylelint-rules`. A finding may carry a top-level `location` (R9.11). The runner `@parisek/test-kit/packs/lint/runner` starts the project's own linters in a process group with a timeout and a reduced environment. A missing tool gives `missing`, a crash or bad output gives `failed`, and exit code 1 with findings is a normal run (R8.7). Nothing runs by default (R5.1). No report change: `schemaVersion` stays 2.

- Document the project seam, the upgrade from v0.5.0 and a migration guide for a project that pins an old version (issue 105, vision open decision 9). Documentation only. No code, configuration or report change: `docs/seam.md`, `docs/upgrade-from-0.5.md`, `docs/migration-guide-tailwind-base.md`.
- Add the optional `packs` key to the project configuration (R13.44, #125). It takes a list of built-in pack IDs: `a11y`, `lint`, `swiper`. An absent key selects nothing (R5.1). An unknown ID, a duplicate or a value that is not an ID fails validation. The key takes no options. No command runs the selected packs yet.
- Add the vision (`docs/vision.md`), ADR 0004 for the result model (`docs/adr/0004-result-model.md`) and the process skills proposal (`docs/process-skills.md`).
- Add the trial guide `docs/rc-trial.md`.

### Changed

- Define the release candidate tag `vMAJOR.MINOR.PATCH-rc.N` (R13.45, R13.26). Only the owner tags it. `release.yml` now also runs on an rc tag, applies the same checks and creates a GitHub Release marked as a prerelease from the changelog section `[X.Y.Z-rc.N]`. A stable tag behaves as before. A dev tag still starts no run. A new unit test reads the workflow file.
- Align the specification with `docs/vision.md` (R13.9, R13.25, R13.26, R13.42). While the package is alpha, a step may break a project. Dev prerelease tags `vMAJOR.MINOR.PATCH-dev.N` are not releases. Accessibility and component packs move into the package as opt-in entry points.
- Relabel the content, behavior and Lighthouse sections of `docs/contracts.md` from "(unreleased)" to "(v0.2.0)". They shipped in v0.2.0. This is separate from the merge rule and R13.x.
- Accept ADR 0004 (one result model, option C) and change R7.3: a class applies by the basis of the check, and normaliser rules and known differences apply to relative checks only (R7.3, R11.6). No code changes. The schema, validator, classifier and viewer work follows in later pull requests (R13.9).
- Align the specification with accepted ADR 0004 (R7.2, R7.3, R8.2 to R8.7, R8.10 to R8.13, R9.1, R9.7 to R9.11, R10.5, R11.6). Define the check basis, the `subject` report, the `checks` catalog and `schemaVersion` 3. The code still writes version 2. No code changes (R13.9).
- State one merge rule in `AGENTS.md` and `docs/development-loop.md`.

- Run `release.yml` on stable tags (#110) and on rc tags (R13.45). A dev tag starts no run.
- Record the owner decisions of 2026-10-19: the package has no `init` command, the axe `incomplete` rule (R8.14), `basis` waits for `schemaVersion` 3, and the freeze scope of the packs (#124).
- Set `package.json` and `package-lock.json` to version `1.0.0` for the tag `v1.0.0-rc.1`.
- Note: the code still writes `schemaVersion` 2 and the built-in checks still export no `basis`. Both wait for `schemaVersion` 3.

### Fixed

- Fix `run`, `before` and `after` for a config without an `artifacts` key (R5.1, #128). Suite `all` now uses the same default as config validation (`screenshot`). Before, they stopped with "Unknown suite". No report change.

### Migration

- Breaking, planned (R13.9): the report schema goes to version 3, where `pair` is optional. Code that does this is not in this change. A reader of version 2 will fail at `schemaVersion`. No project change is needed today.
- No project change is needed. A project that pins a tag sees no change. `release.yml` runs on stable tags and rc tags (R13.45). A dev tag starts no run and creates no GitHub Release.

## [0.5.0] - 2026-10-13

### Added

- Capture a deployed site read-only with `remote: true` on a side. Compare it with a local side or with itself over time (R3.3).
- A remote side verifies TLS certificates, allows only `GET` and `HEAD`, drops frames and subresources of other origins, and fails the capture on a redirect, popup or top-level navigation that leaves its origin. `perf` and `--ddev` refuse it. A side without `remote: true` behaves as in 0.4.0.

## [0.4.0] - 2026-10-12

### Added

- Export report viewers and local history as portable static directories.
- Share the server evidence allowlist with export and give untrusted HTML inert names.

### Fixed

- Resolve viewer report and artifact URLs within their mounted directory prefix.

## [0.3.0] - 2026-10-11

### Added

- Own scoped run, baseline, comparison, report, and local history commands in the package.
- Store opt-in workflow evidence under a stable configurable local directory.
- Select content checks and browser contracts by stable names. Preserve skipped and incomplete evidence.
- Keep one complete baseline per selection and retain all local runs without automatic deletion.

## [0.2.1] - 2026-10-10

### Fixed

- Inset filter chevrons from the control edge. Reserve space between labels and arrows.

## [0.2.0] - 2026-10-10

### Added

- Capture compressed local content and run explicit checks without another crawl.
- Run project behavior contracts and retain failed steps, screenshots and local traces.
- Measure repeated local HTTP Lighthouse audits with load, noise and budget guards.
- Show real content, behavior and speed evidence in the viewer and bounded queries.

- Capture opt-in HTML response bytes and bounded HTTP status from the same navigation.
- Compare response sidecars, show safe text evidence, and query bounded artifact details.

- Link each measured audit to its original local Lighthouse HTML and JSON report.
- Add opt-in selector unions, content-box geometry, lazy-image settlement and target reveal recipes.
- Bind comparisons and recorded evidence to the effective target scope and settlement recipe.
- Export bounded legacy selection and harvest planners without browser dependencies.
- Verify packed installs in synthetic parent, WordPress and Drupal layouts.

### Changed

- Show A/B run labels, sides, capture dates, and global availability notices.
- Filter target lists by class, measurement state, and cause. Open exact viewport evidence.

- Build the viewer with Vue 3, Vite, and Tailwind 4. Ship the compiled files.
- Copy a pinned company UI token contract with provenance and licence notices.
- Open the first view from the pair kind and retain incomplete evidence.
- Verify component behavior, reproducible builds, mobile focus, and installed packages.

### Scope

- New artifacts, content checks and settlement recipes stay opt-in.
- Lighthouse requires Node 22.19 or newer and supports local HTTP pages only.
- Original Lighthouse HTML downloads remain local. Open them in a browser for the native interface.
- Legacy command replacement, lint migration and real CMS/DDEV pilot validation remain open.
- The package does not implement `init`. Copy and configure the included template for the pilot.
- This release does not change existing project aliases or snapshot assertion gates.

## [0.1.0] - 2026-10-09

### Added

- Explicit JSON configuration for local sides, targets, viewports, and settle settings.
- Chromium screenshot capture with frozen settings and partial-run evidence.
- Offline screenshot comparison with full-resolution originals and pixel regions.
- Shared report validation and classification for the viewer and bounded summary.
- Local report viewer and a read-only loopback report server.
- Separate measurement states and HTTP availability diagnostics.
- Synthetic integration fixtures and a local DDEV pilot recipe.
- MIT licence and git-tag installation with release checks.

### Scope

- Screenshots are the only enabled artifact. No content checks run by default.
- HTML, behavior, content, performance, lint migration, and legacy command migration remain later milestones.
- Pixel ratios provide evidence. They do not impose a pass or fail gate.
