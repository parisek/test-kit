# src/query

`summary.js` exports the pure `summarizeReport` query. It shares classification
with the viewer. Lists are bounded; aggregate counts cover the full report.
Other section 11 queries remain planned.

artifact.js exports queryArtifact(reportPath, {target, viewport, artifact, maxLines}).
HTML uses a bounded replacement window. HTTP status uses a fixed metadata schema.

The query command returns bounded HTML windows or HTTP metadata (R11.1).
It requires a target, viewport, and artifact. It strips unknown sidecar fields.
The artifacts `lint` and `a11y` are absolute results (R9.9). They need no viewport. A lint result sits at target scope. Their query returns the artifact `result`, `scope` and `evidence` path, and reads no sidecar.
`summarizeReport` returns `pair` or `subject`, and `null` for the other (R11.6).
Both `summary` and `query` add a `decisions` key with the count of decision entries by status (R11.9). The key appears only when the report holds an entry. `query --artifact layout` adds the `decision` label of its key to each listed difference.
`query --artifact lighthouse` returns the speed facts of the comparison sidecar beside the metrics (`diff.facts`, R6.58). A sidecar written before R6.57 gives `facts: null` and a `next` that says to run `diff` again.
Both `summary` and `query` add an `allowlist` key with the count of allowlist entries by status (R9.12). The key appears only when the report holds an entry, so the pinned output stays the same.


Artifact query returns the ordered pair key, at most 50 scoped rules, bounded
rule text and evidence, and an omitted-rule count. Raw and normalized windows
use the same requested display-line cap (R11.6).

Every `summary` and `query` answer stays under one byte limit, `OUTPUT_BYTE_LIMIT` in `bound.js` (60000 bytes, the first limit of the behavior query). It implements the size limit of R11.2. `summary` copies the documented keys of `pair`. It cuts a target id to 200 characters, ends it with an ellipsis and sets `idTruncated`, so `--target` with that id does not match. A run id of `pair` or `subject` gets the same cut with `aRunIdTruncated`, `bRunIdTruncated` or `runIdTruncated`. `query` halves the longest list of the difference first (lines, findings, steps, redirects). If the answer still does not fit, it drops the difference and sets `diffOmitted`. Only then does it cut the rules and `scope.checks`, so an oversize difference does not cost the rules. Each cut adds an omitted count (`omitted`, `checksOmitted`, `rulesOmitted`, `redirectsOmitted`).

For `content`, `diff.oneSided` comes first. It holds `sides` (the side names), `lines` (`side`, `name`, `text`; at most `--max-lines`, 200 characters each) and `omittedLines`. A byte bound that halves lists must treat `oneSided.lines` as one of them. `summary` adds `lineGapTargets`, one integer, when a target has a gap (#281).

`summary` adds `sizeMismatches` and `sizeMismatchesOmitted` when the two screenshots of a cell differ in size (R8.18, #390). It derives each entry from `diff.size` with `src/report/size.js` and never copies a stored value.

`durations.js` answers `query REPORT --target ID --durations [--viewport ID] [--store PATH] [--config FILE]` (R6.41). For each viewport it returns `{ viewportId, a, b, diagnostic? }`, where `a` and `b` are `{ ms, steps }` from `runs/<id>/run.json` of each run, or null. The run ID comes from the untrusted report: it must have the form of `createRunId`. No component of the path may be a symbolic link: from the working directory (for `--store` and the default store) or the directory of the configuration (for its `runsRoot`) down to the runs root, then the run directory and the file. A store outside the working directory is checked from the folder that holds it, so the store and its `runs` folder must not be links. The folders above it are where the person put the store; they are not checked, because the macOS temp folder is a link. The file must be a regular file of at most 16 MiB, and the timings must pass R6.42. A side that fails gets null and a reason in `diagnostic`; it never fails the query. The check runs before the open, so a directory that another process swaps for a link between the two can still be followed; only values that pass R6.42 and fixed reasons leave the reader. The answer stays under the byte limit of R11.2 and counts the cut rows in `durationsOmitted`. The answer says that the values are measured on the machine of each run.

`components.js` answers `query REPORT --components [--target ID] [--component ID] [--max-targets N]` (R6.52). With `--target` it returns the map of each viewport and side. With `--component` it returns, for each side, the cells whose map lists the component, the number of targets and cells, and `unmeasured`. Without either it lists each component ID with the number of targets that use it on each side, at most 500 IDs, and `unmeasured` for each side. A cell is `unmeasured` when its side is not `complete`, was cut (`omitted`), or has no capture entry. `lowerBound: true` says that a count can be higher. A report without the map returns `components: null` and a `next` that names `components.classPrefix`. The answer stays under the byte limit of R11.2.

`contrast.js` adds the contrast facts to `query REPORT --target ID --viewport ID --artifact a11y` (R6.48). It reads the sidecar of run B from `evidence.src`: a plain relative path inside the report folder, no symbolic link, at most 2 MiB. The answer holds at most `--max-lines` nodes, `nodesOmitted` and `counts`, and drops nodes from the end above the byte limit. A cell without the pack or without the key gives `contrast: null` and a `next` that names `capture --packs`.

`inventory.js` answers `tests --component ID [--config FILE] [--store PATH] [--last N]` (R11.30, R11.31). `configured` comes from the configuration: the targets of kind `component` with the ID or a variant `ID--...` (`byPrefix: true`), and the project `artifacts`, `checks` and `packs`. `results` comes from the newest N reports of the store (default 5, at most 20), read with `readReportFile` of `src/delta/store.js`: at most the 200 newest folders and 64 MiB. A file that fails a check counts in `reportsSkipped`; a stopped walk counts the rest in `reportsOmitted`. It never loads a behavior contract; the contracts come from the `behavior.<name>` keys of the reports. The answer keeps at most 50 targets in each part and stays under 60000 bytes: it removes the oldest report first (`resultsOmitted`), then the last configured targets. Measured 2026-12-15 on a 4-core Xeon 2.3 GHz cloud container, Node 22.23: a walk of 20 reports (77 KB each, 100 targets) in a store of 50 reports takes 23 to 35 ms.
