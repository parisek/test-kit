# src/interaction

The `interaction` artifact (spec R6.74 to R6.77, #535). Opt-in (R5.1).

- `collect.js`: the record of one cell. Pure. Four probes, each `{ state, ... }` with its own state (`complete`,
  `failed` with a reason, or `skipped`), so one failed probe does not hide the others. Page text is untrusted: control
  characters become spaces, a URL keeps its origin only, and each value is cut to its bound.
- `layer.js`: the reader, the absolute check `interaction` (run B: a keyboard trap, each focus stop with
  `visible: false` (one for each stop, at most 20, then a truncated finding), `overflowX` under zoom or reflow, and
  each infinite animation under reduced motion) and the answer of `query --artifact interaction` with its notes.
- The browser part is `src/capture/interaction.js`. It runs after the read-only steps and after the consent action.
  - Keyboard (R6.75): the probe moves the focus start to the top of the document (a short `tabindex` on the body, focus,
    blur; this runs the blur handlers of the page once). Then it reads the outline and box-shadow of every element
    without focus, once, before the first press. Each stop compares the element and two ancestors with that style, after it finishes
    their CSS transitions. A date or time input keeps the focus while Tab moves through its fields: one stop, never a trap.
    The probe follows the focus into open shadow roots and same-origin frames. A frame of another origin, and a host
    with a closed shadow root (read through the DevTools protocol, which does not change the page), is one stop, is
    never a trap, and reads `visible: null` (not measured). Each stop with `visible: false` gives one finding. Role and name
    are an approximation from the DOM (`role`, the implicit role of common elements, `aria-label`, `aria-labelledby`,
    labels, text). `unreachable` is only read when the focus left the page; after a trap or 200 presses it is `null`.
  - Zoom and reflow (R6.76): the viewport is set to half its size, then to 320 CSS px wide, then restored. A viewport
    whose overflow-x is hidden or clip (on html, or on body when html keeps visible) cannot scroll sideways: no overflow.
  - Motion (R6.77): `prefers-reduced-motion: reduce`, then the running animations.
- A probe that is not complete gives no finding and makes the artifact `missing` in the report; the complete probes of
  run B keep their findings.
- Time: all probes have 10000 ms. The clean-up waits at most 500 ms, so a blocked page cannot hold the step. A step that reaches the limit fails the artifact, and the probes that finished stay in
  the file. Measured 2026-12-16 in Chromium 159: 200 presses with all four probes take about 0.8 to 1.3 s.
- After a navigation of the consent action (R6.62) every probe is `skipped` with the reason. The entry stays
  `captured`, and the report reads the artifact as `missing` (R8.7 has no `skipped` state), with the reason.
