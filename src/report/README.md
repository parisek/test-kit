# src/report

Validates report schema version 4 (R9.28) and adapts versions 1, 2 and 3 (R9.1). Version 4 is version 3 (R9.7 to R9.12) with optional keys.

## Schema 4 (R9.28, #530)

`adaptToCurrent` runs the chain 1 to 2 to 3 to 4. Each step drops nothing. `adaptV3` sets `schemaVersion` to 4 and adds no key, so a converted report has no new fact: every new key is absent (unmeasured), never 0. `adaptReport` adapts and then validates. `validateReport` accepts version 4 only. Any other version gets the message `Unsupported report schemaVersion (N). This reader reads schemaVersion 1 to 4.` So a reader of version 3 (1.6.0 and earlier) rejects a version 4 file.

`v4.js` checks each key that version 4 adds: `runs[].settingsHash` and `binding` (sha256 hashes), `runs[].durationMs` and the row `durations` (R6.41, R6.42: whole milliseconds from 0 to 86400000, or `null`), the row `components` and `meta.componentsOmitted` (R6.51), and `delta` (R9.22). An absent key is valid. A key of the wrong shape fails the report. The producer `compareRuns` writes `runs[].settingsHash` (only when `run.json` holds a valid hash) and `binding` (`src/compare/binding.js`) now. The other keys come with their items of milestone 1.8. The validator wants component IDs in JavaScript code-unit order (`<` on strings), each ID once; the producer of #523 sorts the same way. `delta.since.generated` and `delta.runs.a` are `null` together, only in an incompatible delta for which no report A was found (R9.22); then `since.reportId` is `null` too. A `screenshot` item carries `ratio: { a, b }`, an item of another artifact has none (R9.21). The producer of the delta is `src/delta/`.

## Readers of `report.json` (R9.29)

Every reader in the package, and the version it reads. A raw reader reads only keys that version 3 and version 4 share, so it needs no adapter.

| Reader | Path | How it reads |
| --- | --- | --- |
| `serve` | `src/server/serve.js` | `adaptReport` |
| `summary` | `src/query/summary.js` | `adaptReport` |
| `query` | `src/query/artifact.js` | `adaptReport` |
| `bundle` | `src/export/bundle.js` | `adaptReport` |
| `record-known` | `src/rules/record.js` | `adaptReport` |
| `record-known --standing` | `src/standing/record.js` | `adaptReport` |
| `record-allowed` | `src/allowlist/record.js` | `adaptReport` |
| `record-decision` | `src/decisions/record.js` | `adaptReport` |
| Report export (R10.11) and `prepareReportEvidence` (store viewer, `history --publish`) | `src/export/report.js` | `adaptReport` |
| Viewer | `frontend/src/state/viewer.js` (compiled into `viewer/`) | `adaptReport` |
| `index.json` writer (R10.13) | `src/export/index-file.js` | `adaptToCurrent` and `validateReport`, versions 2 to 4; version 1 gets no summary and no preview |
| Producer `compareRuns` | `src/compare/runs.js` | `validateReport` on the report it writes |
| `scanHistory` (history page) | `src/history/index.js` | raw JSON: `meta.title`, `meta.generated`, `findings.length` |
| `delta`, `after --delta`, `diff --since` (R9.22, R11.40) | `src/delta/store.js` | `adaptReport` |
| `history --prune` (R12.5) | `src/history/prune.js` | raw JSON: `pair`, `subject`, `runs[].id`, `runs[].side`, `pair.key`, `meta.generated` |
`catalog.js` holds the pure constants of the checks catalog: bases, layers, artifact kinds, the six built-in checks and the behavior key `behavior.<contract name>`. The viewer bundles it, so it imports no check module.
A report has exactly one of `pair` and `subject`. The classifier reads the basis of a finding from the catalog: an absolute finding is `explained` only through an active entry of `report.allowlist` (R9.12, `src/allowlist/`). `validateReport` checks that key and the finding `evidenceFingerprint`. An absolute artifact index (`evidence`, `result`) sits at viewport or target scope (R9.9), and `targetState` and `targetClass` read both scopes.
Classification is pure and shared by the viewer and queries (R4.4, R11.6). A layout finding is `explained` only through an active `report-only` entry of `report.decisions` (R9.14, `src/decisions/`). `validateReport` checks that key, the layout finding keys and the pair kind `drift` (R3.12).

`cellState` and `targetState` aggregate every selected artifact, `status` included.
A failed artifact keeps the target incomplete. Availability remains separate.

`artifactState` and `artifactClass` describe the selected artifact. A complete
screenshot or HTML comparison remains readable when a sibling artifact fails.
Findings and recorded acceptance stay scoped to the selected artifact and
viewport. Missing or failed evidence cannot prove a match. Status has no
comparison verdict. Content needs measured checks before it can prove a match.

The legacy screenshot adapter keeps stored cell states when there is no
artifact map. New reports keep their artifact-specific states.

`failures.js` builds the stderr lines for the failed cells of a capture (R5.16). It is pure and reads the run as untrusted data.

`run-items.js` holds the items of a report by class (R10.43): what is to decide, explained, not measured, and the counts of the rest. The viewer and `query --changes` share it. `changes.js` groups the findings to decide into changes (R10.91) for `query --changes`. The review screen of 2.1 will use it too (#703). `text.js` holds the title of an entry and the text of a pixel ratio.

`atlas.js` holds the pure facts of the test screens (R10.60 to R10.63, R11.32): the test types in their order, the history walk that the viewer and `tests` share (`walkHistory`: the newest 10 report IDs, gaps in place, 64 MiB; the caller gives the reader), the cell of a test type, the atlas rows, and the time against the median of at most 8 older comparable reports. "Slower than usual" is a change of time, never a class or a finding (R6.41). `component.js` holds the pure facts of the Component screen (R10.64, R10.66, R6.52, R11.30): the targets of a component (`componentMatch`, `reportTarget`, moved from `src/query/inventory.js`), the class of a test type or a behavior contract over its targets, what the report indexes for it, the run strip and its sentence, and "where used" from the component map (`usedOn`, which `query --components` uses). `page.js` holds the pure facts of the Page screen (R10.65): the component map of a page (`pageMap`, moved from `src/query/atlas.js`), the result of a component in the styleguide, the behavior contract of a component on a page, the findings of the absolute checks of a page, and which of these checks were measured (`absoluteCoverage`). `cut.js` holds `markCut` and `wasCut` (an id cut for an answer, R11.2), shared by the query layer and the viewer. `exceptions.js` holds the exception model of one check (R9.23, R9.24): the cells by group, the facts that differ, and the `steps` fact through a reader that the caller gives. `near.js` holds the near misses (R9.26, R9.27), with a reader too. `query --exceptions`, `query --near` and the Exceptions screen of the 2.0 viewer (R10.44) share them. `run-id.js` holds the form of a capture run ID (R6.41), so the viewer can check a report ID without the file system.
