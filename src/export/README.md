# Static export

`exportReport` writes a portable viewer and its allowed evidence (R10.11).
`exportHistory` writes relative links to report viewers and standalone feedback.
Both commands require a new output directory. They start no server.
`store-viewer.js` holds `refreshStoreViewer({ store, now, fs })` (R10.16). It writes the viewer files and `index.json` at the store root with temp-file renames and reads the store in place. The first refresh writes the marker `.test-kit-viewer`. A store with a viewer file name and no marker is left untouched and the refresh returns a warning. A report whose `a11y` sidecar fails the file rules of R6.48 (a regular file, no symbolic link in the path, at most 2 MiB) is listed with `path: null`, because the contrast layer of the 2.0 viewer needs that file in place (R10.81). `capture`, `import` and plain `perf` refresh through `refreshDefaultStoreViewer` in `src/workflow/index.js` when `runsRoot` is the default. Tests: `tests/unit/store-viewer.test.js`.

`history --publish DIR` is a separate mode (R10.12, R10.13, ADR 0005). It refreshes one stable directory in place with `publish.js`.

`src/server/files.js` owns the shared allowed-file index. Export gives each
untrusted evidence file a generated safe name. HTML evidence uses text names.
Report and comparison sidecar references map to those names. Source files stay
unchanged. Only the trusted viewer and history shells remain HTML.

The project owns the static host, access control, and retention policy.

`index-file.js` holds `buildPublishIndex(history, { now, unavailableReportIds, evidencePaths, runningRunId })`.
It is a pure function (R4.4, R10.13). It takes the result of `scanHistory` and a
clock value, and returns the `index.json` object. `evidencePaths` maps a report id
to the published names of its evidence. Publish passes it, so `preview.src` names
the published image. The store viewer passes nothing and keeps the raw path.
`runningRunId` names the one run that gets a `progress` (R10.24). Only the store
viewer passes it (`runningRunId` of `store-viewer.js` finds it), so a publish directory holds `null`.
`buildPublishIndex` reads no file and writes none. `publish.js` and the store
viewer call it. The tests are in `tests/unit/export-index-file.test.js`.
`preview-path.js` holds the pure path check of `preview.src`. The viewer uses it too.

`publish.js` holds `publishHistory({ local, dir, now, cwd, home, fs })` and the
pure `recoveryAction(state, paths)`. `publishHistory` runs the nine preflight
checks in the order of R10.12, takes the lock with an exclusive `mkdir`, builds
the stage, swaps it with `DIR` (steps S1 to S6) and returns the warnings and the
stderr lines. It copies a report with `writeReportEvidence` from `report.js`, the
same evidence rewrite as `report --export`. The `fs` option replaces single
`node:fs/promises` functions; tests use it to inject failures. The tests are in
`tests/unit/export-publish.test.js`.

`bundle.js` holds `writeBundle({ reportPath, findingId, output })` and `listFindings({ reportPath })` (R11.10, #149). `writeBundle` reads one report and writes one new directory `<output>/<finding id>/` with `finding.json`, `finding.md` and, for a screenshot finding, the crops `a.png`, `b.png` and `diff.png`. The pure helpers `validRegions`, `cropBox`, `markdownText` and `bundleMarkdown` need no dependency; pngjs loads only when a bundle has images. The tests are in `tests/unit/bundle.test.js`.
