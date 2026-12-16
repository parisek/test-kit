# Accessibility pack (axe)

An opt-in pack for the pack API (`src/packs`). It checks one stored `a11y` artifact with the axe-core rules (R7.2, R13.42).
Nothing here runs by default. A project must select the pack (G3, R5.1).
The pack API of this pack is frozen at 1.0 (decided by the owner, 2026-10-19; `docs/seam.md`, section 5).
Automated rules find only part of the accessibility problems. This pack does not replace manual testing.

## Parts

| File | Role | Needs |
| --- | --- | --- |
| `axe.js` | Pure. Reduces an axe result to an artifact. Maps an artifact to findings. | Nothing (R4.4) |
| `index.js` | Entry point `@parisek/test-kit/packs/a11y`. Exports `a11yPack`, `reduceAxeResults`, `gapArtifact`. | Nothing |
| `frames.js` | Pure. Decides which frames of a page axe may enter. | Nothing (R4.4) |
| `runner.js` | Entry point `@parisek/test-kit/packs/a11y/runner`. Exports `runAxe(page, options)`. | A Playwright page and `axe-core` |

`axe-core` is an optional peer dependency. Install it in the project that uses the runner. The pure files never import it.

## Use

```js
import { resolveChecks, runChecks } from '@parisek/test-kit/packs';
import { a11yPack } from '@parisek/test-kit/packs/a11y';
import { runAxe } from '@parisek/test-kit/packs/a11y/runner';

const artifact = await runAxe(page, { tags: ['wcag2a', 'wcag2aa'] }); // page is already on the URL to check
const plan = resolveChecks({ available: [a11yPack], packs: ['a11y'] });
const result = runChecks(plan, { artifact: 'a11y', value: artifact }, { targetId: 'example-site', viewportId: 'desktop' });
```

`runAxe` options: `tags` (a list of axe rule tags; the default is the axe default rule set), `timeoutMs` (a finite number from 1 to 2147483647; the default is 30000), `axePath` (path to `axe.min.js`). A bad option gives a `failed` artifact. It never throws.
`runAxe` checks each tag with `axe.getRules`. A tag that matches no rule gives `failed`.
The runner checks the top document and the frames that axe may enter (R13.51, owner decision on #316, 2026-11-06). In Chromium it uses the DevTools protocol (CDP). It reads the frame tree from the browser. For the top document and for each frame it creates an isolated world (`Page.createIsolatedWorld`). An isolated world shares the DOM with the page, but not its JavaScript globals, so page script cannot redefine `self.origin` or `window.axe` there. Axe never runs in the main world of a frame, and the runner writes nothing to the page apart from the busy flag. Axe runs with `iframes: false`, so it never messages frames. The runner runs it once per document and merges the results by rule id, with the selector chain of the frame in front of each node target. It computes the chain in the isolated world of the parent frame.
A frame is reachable when its URL passes a cheap pre-filter (the page origin, or `about:blank` or `about:srcdoc` below a reachable parent), and when one evaluation in its own isolated world passes. That evaluation starts with a check that `self.origin` equals the origin of the top document. The same evaluation then loads and runs axe. A navigation destroys the world, so a frame that moved in between cannot run the code and counts as unreachable. A sandboxed frame without `allow-same-origin` has an opaque origin and fails the check. A page with an opaque origin (`setContent`, `data:`) reaches no frame. A frame below an unreachable frame is not run. A frame that navigates during its run, and so loses its world, counts as unreachable. The frame list is one snapshot taken before the runs. One more read of the tree at the end counts frames added meanwhile as unreachable; a frame removed meanwhile is not subtracted. Only the first 50 frames can run; the rest count as unreachable. A frame that passes the checks but where axe or the merge breaks counts as `failed`. Only the exact CDP and Playwright messages for a gate, a lost context, a missing frame, a closed target or session, or a detached frame count a broken frame as unreachable (#347). The error text must start with such a message, after only the prefixes that Playwright and CDP add. Any other error counts as `failed`, also when it contains the words "not found" or "detached", or quotes such a message later.
Without a CDP session (a browser other than Chromium) axe runs in the main world of the top document only, and every frame counts as unreachable.
What this does not guarantee: a hostile page can still change the DOM that axe reads, and it can fake the busy flag. Run the pack on pages you control. The artifact records `frames: { injected, unreachable }`, with `failed` added only when it is above zero.

Limits of the runner:

- Every step of `runAxe` that touches the page runs inside the timer, so a busy page cannot hang the caller.
- `runAxe` claims the page with one atomic step on the top document. Frames get no claim of their own: the page claim covers the whole run, and the timeout acts on the whole run, not on a frame.
- `runAxe` claims the page with one atomic step and releases it only if it claimed it. Two runs at once on one page: one runs and the other returns `failed`.
- After a timeout, axe may still run on the page. Do not reuse that page. A second run on it returns `failed` with the message "An axe run is active on this page, or an earlier one did not finish. Use a new page."
- With CDP (Chromium) axe runs in an isolated world, so page script cannot replace `window.axe` there. Without CDP, axe runs in the main world of the top document only, and a hostile page can lock or replace `window.axe` and fake a clean result. In both cases a hostile page can still change the DOM that axe reads. Run the pack on pages you control.

## Artifact

The artifact is JSON-like data:

- `tool`: `axe-core`.
- `status`: `complete`, `missing` or `failed`.
- With `complete`: `version`, `counts` (`passes`, `violations`, `incomplete`, `inapplicable`: numbers of rules), `violations`, `incomplete` and `omittedNodes`. A rule has `id`, `impact`, `help`, `helpUrl`, `nodeCount`, `omitted` and `nodes` (`selector`, `html`). For a violation rule, `nodeCount` equals the kept nodes plus `omitted`. `omittedNodes` equals the sum of `omitted`.
- With `complete`, `frames` is optional: `injected`, `unreachable` and, only when above zero, `failed`: the numbers of child frames axe entered, did not enter, and where axe or the merge broke. A frame beyond the tree bound of 10000 and a frame added during the run count as unreachable. Added frames are counted by frame id; a frame with no id counts only by the growth of such frames. Above 100000 frames the count falls back to the growth of the total and can undercount (#347). An artifact with no `frames` field reads as no unreachable frame.
- With `missing` or `failed`: `reason`.

The reducer keeps at most 500 nodes, 300 characters of HTML and 300 characters of selector. It counts the violation nodes it leaves out in `omittedNodes`. For an incomplete rule it keeps at most 5 nodes and records `nodeCount`. Node text is cut so that its JSON-escaped form stays small (600 characters for review nodes), so one odd node cannot push the evidence over its cap. The caps are chosen safety bounds, not measured numbers.
`helpUrl` is kept only when it is an `https:` URL on `dequeuniversity.com` with no credentials, port or whitespace. It is stored in normalized form (`url.href`). Otherwise it is `null`.
`reduceAxeResults` never throws. A malformed result, more than 200 rules, a rule with no `nodes` list, a target nested deeper than 5 levels, a violation with no usable impact, or a run in which no rule ran gives a `failed` artifact with a reason.
`axeFindings` does not trust a stored artifact. It checks every field again and fails closed. Rule counts must match the stored rules, `nodeCount` must match kept plus omitted nodes, and counts are safe integers up to 1e9.

## Findings

The check `a11y-axe` has basis `absolute` and layer `package`. Each violation node gives one finding. A violation rule with no kept node still gives one finding (empty `selector` and `html`):

| Field | Value |
| --- | --- |
| `layer` | `package` (set by `runChecks`) |
| `message` | `<rule id>: <axe help text>` |
| `severity` | From impact: `minor` is `info`, `moderate` is `warning`, `serious` and `critical` are `error` |
| `evidence` | `ruleId`, `impact`, `selector`, `html`, `nodeCount`, `helpUrl` |

An impact outside this list makes the check `failed`.

A frame that axe did not enter gives one finding, even for many frames (R8.14, R13.51):

| Field | Value |
| --- | --- |
| `severity` | `warning` |
| `message` | `<count> frames were not checked: ...` |
| `evidence` | `needsReview: true`, `unreachableFrames`, `injectedFrames`. No `state`. |

An axe `incomplete` rule (axe could not decide) gives one finding for each rule, even a rule with no node:

| Field | Value |
| --- | --- |
| `severity` | `warning` |
| `message` | `<rule id> needs review: <axe help text>` |
| `evidence` | `ruleId`, `needsReview: true`, `impact`, `nodeCount`, `nodes` (up to 5), `helpUrl`. No `state`. |

## States (R8.7)

| Case | Check state |
| --- | --- |
| No artifact | `missing` |
| `status: missing` (for example axe-core is not installed) | `missing` |
| `status: failed` (axe threw, timed out, bad options, or a malformed result) | `failed` |
| No rule ran (all counts zero, or tags match no rule) | `failed` |
| Frames that axe did not enter | `complete`. One `warning` finding with `needsReview: true` and `unreachableFrames` says how many (R8.14). |
| Violation nodes left out by the caps | `complete`. Kept violations stay. One `warning` finding with `truncated: true` and `omittedNodes` says the list is cut. |
| A malformed or tampered artifact, or counts that do not match | `failed` |
| Run complete, with violations or review warnings | `complete`. The findings carry the result. |

Decision, ratified by the owner on 2026-10-19 as R8.14: an axe `incomplete` result does not open the check. Real pages nearly always have incomplete rules. A `missing` check gives its cell and its artifact class `null` (R8.12), so a real violation next to one undecidable rule would not show there. The review warning keeps the doubt visible and keeps the violations.
The same reasoning applies to cut evidence: the check stays `complete`, the kept violations stay, and one `warning` says the list is cut. A cut list is never a clean page, because the cap leaves at least 500 kept violation nodes.
Consequence, as R8.14 states: these warnings have no `evidence.state`. A consumer that gates only on severity `error` reads review items and a cut list as a pass. That is by design. A consumer that wants to gate on them must test `evidence.needsReview` or `evidence.truncated`.

`runAxe` never throws for a bad run. It returns an artifact with `missing` or `failed`.

## Tests

- `tests/unit/a11y-pack.test.js` tests the mapping with fixtures. It needs no browser and no axe-core.
- `tests/unit/a11y-frames.test.js` tests the frame decision and the frame warning.
- `tests/integration/check-a11y-frames.mjs` runs axe on a page with a same-origin frame, a `srcdoc` frame and a frame of a second local origin. The first two give violations. The two sandboxed frames and the foreign frame get no axe, and the warning counts 3. It also covers a sandboxed frame that redefines `window.origin`, a page that moves attributes with a `MutationObserver`, a frame that navigates to another origin or to a spoofing opaque document after the origin check, 55 frames (50 run), and a foreign frame nested in a same-origin frame. It skips like the runner check.
- `tests/integration/check-a11y-runner.mjs` runs axe on `tests/fixtures/a11y/page.html`. It skips when Playwright, Chromium or axe-core is missing.

## Not built yet

Component-level axe contracts. There are no per-state runs and no state axis: a state is its own target, reached with `settle.reveal` (ADR 0004; owner decision on #316, 2026-11-06). Accessibility per component state is a target with a `reveal` list.

## Command line

`test-kit capture --side ID --packs` runs this pack on the page that capture already has open, when the `packs` key lists `a11y` (R13.51). It stores the artifact in the run, and `diff` writes it into the report as an absolute result. The command takes no pack option, so `runAxe` runs with its defaults and the capture timeout.

`contrast.js` keeps the contrast facts of the rule `color-contrast` (R6.47, #525). When the rule ran, the reducer adds `contrast: { version: 1, nodes, omitted }` to a `complete` artifact. Each node is `{ result, selector, ratio, expected, foreground, background, fontSizePx, fontWeight }`, from the axe check data of violations, incomplete and passes, in that order, the lowest ratio first. At most 500 nodes stay, and the sidecar stays under 2 MiB. The frame merge keeps the `color-contrast` pass nodes of each frame with the frame chain. The key holds no HTML and no page text, adds no finding and changes no count. `readContrast` accepts the key only in its shape and counts a bad node in `omitted` (R6.48). Measured 2026-12-15 with axe-core 4.14.0 in Chromium 1243 on the six pages of `example-site`: 2 nodes on each page, the sidecar grows from 218 to 556 bytes (547 to 887 bytes on `/motion`), about 170 bytes for each node.
