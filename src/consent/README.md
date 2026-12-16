# src/consent

The `consent` artifact (spec R6.60 to R6.64, #531). Opt-in (R5.1).

- `collect.js`: the log of one cell. Pure. The route of the capture passes each decided request (URL, resource type,
  outcome `loaded`, `allowed` or `dropped`, monotonic time). The window before consent starts with the navigation and
  ends `cookieBar.waitMs` after the `load` event (default 3000, at most 10000). Requests of the window become groups
  `{ resourceType, origin, party, outcome, count, atMs }` (at most 200, `requestsOmitted`). Requests after the window and
  before the action count in `lateRequests`. After a click the requests of the next 3000 ms are the groups of `after`.
  The cookies of the context at the end of the window keep their name, domain and flags only (at most 200). No path, no
  query and no cookie value is stored.
- `layer.js`: the reader (a malformed group or cookie counts in `malformed`), the absolute check `consent-requests` (one
  `warning` for each third-party origin and resource type of run B; the message holds only the origin and the type, so
  the fingerprint stays equal across runs), the relative list of origins that are new or gone (`diff.origins`, no
  finding), the answer of `query --artifact consent` with the notes of R6.61 and R6.62, and the settings
  (`cookieBar`, which enters the settings hash of this artifact only).
- `plan.js`: the checks before any run directory exists: the side needs `thirdParty: "drop"` (R6.60), and no captured
  target may have `reveal` steps (R6.61).
- The browser part is `src/capture/consent.js`. The consent action runs after every read-only step. A write, a navigation
  to another origin or a failed click fails the consent artifact only; the route still aborts the request, so nothing
  leaves the machine. A popup of the click is closed and recorded (`popup: true`). A same-origin navigation ends the
  window after the click (`navigated: true`).
- The configuration refuses `consent` or `interaction` together with `behavior`, because each changes the page.
