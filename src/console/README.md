# src/console

The `console` artifact (spec R6.65 to R6.67, #532). Opt-in (R5.1).

- `collect.js`: the bounded log of one cell. Pure. It keeps console messages of type `error` and `warning`, uncaught
  page errors and failed requests, from the navigation to the end of the read-only steps. Each item is
  `{ kind, text, source, count }`: `text` is cut to 500 characters, every URL in it reduced to its origin, control
  characters as spaces; `source` is an origin or `null`. Equal `kind` and `text` count as one item. At most 100 items in
  the order of the first occurrence, with `itemsOmitted`. A request that the request policy aborts (R3.8) is not a failed
  request, and the console message in which Chromium reports it (`net::ERR_BLOCKED_BY_CLIENT`, located at an aborted URL)
  counts in `policyOmitted`.
- `layer.js`: the reader, the checks and the query answer. `console-errors` (absolute) gives one `warning` finding for
  each item of kind `error`, `pageerror` or `requestfailed` of run B. `console-change` (relative) gives one for each such
  item of run B whose `kind` and `text` are not on run A; the own origin of each side reads as `<own>` for this match.
  A warning item gives no finding. The finding evidence holds `kind`, `text` and `source`, never the count, so the
  fingerprint stays equal across runs (R9.12).
- The browser listeners are `src/capture/console.js`.

`summary` adds `console: { cells, errors }` (cells of run B with an error item, and their error items) only when a cell
has one. `query REPORT --target ID --viewport ID --artifact console [--max-lines N]` returns `facts: { a, b, added }`.

Measured (Chromium 159 of Playwright 1.65.1, 2026-12-16): a route abort with `blockedbyclient` gives the request error
`net::ERR_BLOCKED_BY_CLIENT.Inspector` and a console error "Failed to load resource: net::ERR_BLOCKED_BY_CLIENT.Inspector"
whose location is the aborted URL. The `requestfailed` event came first; the log does not rely on the order.

The step adds no key to the durations of R6.40: its time counts in the step before it.
