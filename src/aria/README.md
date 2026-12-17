# src/aria

The `aria` artifact (spec R6.71 to R6.73, #534). Opt-in (R5.1).

- `collect.js`: the record of one cell. Pure. The Playwright aria snapshot (`locator.ariaSnapshot()`) of the `body`, or
  of the first match of each selector of the target, joined by line breaks. Each `- /url:` line goes (R6.71), every other
  URL in a line is reduced to its origin, and control characters become spaces, line by line. At most 1 MiB, else the
  artifact fails with `ARIA_CAPTURE_FAILED`. `controls` lists `{ role, name }` for the ten control roles of R6.71, read
  from the snapshot lines, the name cut to 200 characters and `null` when the control has none (at most 1000).
- `layer.js`: the reader, `control-names` (absolute, run B: one `warning` for each control without a name, at most 50,
  then one finding with `evidence.truncated: true`, R8.14) and `aria-change` (relative: one finding when the snapshot of
  B differs from A, with at most 20 lines of 200 characters on each side). `query --artifact aria` returns the changed
  lines and the unnamed controls, bounded by `--max-lines`.
- The settings hash binds the Playwright version and the scope of the target (its selector, or none), so two snapshots
  of other versions or of another scope are `incompatible` (R8.9, as R7.9 does for content).
- The browser read is `src/capture/aria.js`.
