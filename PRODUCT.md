# Product

<!-- impeccable:product-schema 1 -->

Tier 3 by the owner's rule of 2026-10-20 (see #151): the owner approves a change to this file.

Status: design authority for viewer 2.0 (milestone 2.0, roadmap #5, gate 5). The owner accepted variant M of the design canvas as the binding design of 2.0 on 2026-12-06 (#515). Since wave 2.0-R (R10.50) `frontend/` holds the 2.0 viewer (R10.20). R10.20 to R10.89 hold the 2.0 rules, and R10.21 maps every requirement outside section 10 that names a 1.x view to its 2.0 place. The specification wins where it disagrees (`docs/vision.md`, "Design authority", rule 1).

## Platform

web

## Users

The viewer is for people only (owner decision, 2026-11-29). An agent reads the same facts through the CLI and bounded JSON (vision, "Two readers"). The viewer shows no raw JSON and no agent persona.

- **Developer (primary).** Rebuilds or updates a site. Starts a run, watches it, and decides each difference: OK, not OK, or not sure yet. Gets a link to one finding from an agent, a task or a colleague, and sees the same view as the sender.
- **Project lead.** Checks the state of the latest run and the change since the previous one. Asks "what is still open, and what got slower?"
- **Designer.** Checks a component against the design file and the color pairs of the styleguide tokens.

## Product Purpose

`test-kit` answers one question: what is different between side A and side B, and is each difference explained (specification section 1). The viewer shows the evidence for that answer, and only the part that needs a person. Owner goal of 2026-11-29: "not the whole, but edge cases and errors, for good decisions; focus only on what matters". Success: a developer follows a run in the viewer, sees what needs a decision as soon as its report exists, and decides each item in under a minute (results come with the report, owner decision of 2026-12-15).

## Positioning

The tool measures and reports. It does not gate and does not fix (N1, N4). A missing, failed or incompatible measurement never becomes a pass (principle 1). The viewer states what it could not measure. There is no single health score: every number is a measured fact with its limit (N1, owner rule of variant J "facts, no score").

## Operating Context

- A project runs `run`, `before` and `after` around a change. The package writes data to a local store. The store viewer refreshes after the workflow commands, as R10.16 lists them.
- During a run the viewer shows progress and an estimate of the end time, from the progress file of the run (R6.44). The results come with the report of the run, after the comparison: 2.0 shows no results before it (R10.24, owner decision of 2026-12-15 on a card in the project thread; results during a run are a Backlog item). The estimate says that it is an estimate and what it is based on.
- `history --publish DIR` writes a stable static directory. Captured pages can hold client data, so sharing is a project decision (vision, "Static first").
- The viewer loads under any URL prefix, from any static host.
- The main case is a desktop browser. A phone at 390 px shows the run, the items to decide and the evidence of one item.

## Capabilities and Constraints

- One result, two readers: the viewer and the query interface use the same classification code (R11.6). Every fact in the viewer exists in the CLI first (parity rule, #5). The viewer does not show the CLI command for a fact.
- Report data is untrusted. Text goes in as text. A URL attribute stays on the page origin. The one exception is the `src` of a Live frame: `http://127.0.0.1:<port>` from `/live.json` plus a path (R10.17).
- The viewer writes no file and runs no command. It keeps only view settings (theme, shortcuts on or off, the open or closed side panel) in the browser storage. A decision copies a link or a command and adds it to the Collected tray of the page (R5.3, R11.5). The person runs the command.
- Decisions group the decision actions by intent:
  - **This is OK:** Known difference (copies `record-known`), or Record decision with `report-only` for a layout difference (copies `record-decision`; `implement` sits under "This is not OK", R9.14, R10.40), or Allowlist entry for an unexplained absolute finding (copies `record-allowed`).
  - **This is not OK:** Fix (copies the link), and Record decision with `implement` for a layout difference (copies `record-decision`).
  - **Not sure yet:** Pass on (copies the link, or the bundle command of R11.10 with `--output DIR` as a placeholder) and Noise or unstable (copies a re-capture command).
- From milestone 2.1 (#698, R10.92, R10.93) the three intents are the three decisions of the review screen. One text for the agent holds all of them. It takes the place of the separate copies and of the Collected tray when step 5 (#703) merges. The person, not the agent, gives the reason and the owner.
- Live look before a measurement: the Live page shows one page on two sides as live pages through the local proxy of `serve --live` (R10.17, R10.18). It is not evidence and shows no class.
- Components are found on pages by an opt-in CSS class prefix, for example `component-<id>`. The prefix is planned for 1.8 (#506, item D4) and is not in the specification yet. A component is tested in the styleguide. A page is tested as a whole. A difference in the styleguide does not change the class of a page.
- Terms in use. Classes (R8.12): match, explained, unexplained, oracle. Incomplete is a measurement state, not a class (R8.7). Not set up: the project has not switched the test on (R5.1). Not selected: the run did not select the test; the viewer says this instead of "not set up", because it reads no configuration (R10.61). Cannot run: no fixture or no styleguide entry. Also: reference (A) and compared side (B); noise floor; known difference; exception (a result that is not match); near miss (a match close to its limit).

## Brand Commitments

The name is `test kit`. The viewer shows a `tk` mark, and the project name when a loaded file holds it (R10.22). No other identity commitment is recorded.

## Evidence on Hand

Sample data comes from `example-site` only. This repository is public: no client name, URL or screenshot (R12.4). Real screenshots of a client site are never evidence in this repository.

## Product Principles

These are viewer principles V1 to V6. They refine the numbered principles of `docs/vision.md`. They do not replace them.

- V1. Honest evidence first: show the gap before the pass (vision principle 1). "Incomplete" is never a verdict. No count shows before the data is read.
- V2. One item, one link: any finding, component, page and Live view is reachable and reproducible from a URL.
- V3. Evidence, not verdict: the viewer measures and informs. The person decides (vision principle 3). "The viewer gives facts, not approval."
- V4. The same facts for the agent and the person: nothing exists only in the viewer (vision principle 2).
- V5. Exceptions first: a view lists what needs a person and folds the rest to one line with its count ("238 results match and need nothing from you").
- V6. Show the difference, then its context: where exactly it happens, what is different about the failing case, and how it behaved in the last runs.

## Accessibility & Inclusion

Keyboard operation for every action. Keys: j and k move between items. 1 to 4 pick a decision (1 to 3 on the review screen of 2.1, R10.92) when an item has focus. s toggles sync scroll. A single-key shortcut works only when the focus is not in a form control (an input, a select, a text area or editable text) or a frame (R10.29). The space bar follows R10.17. The help lists every key and lets the person turn the single-key shortcuts off (WCAG 2.1.4). Every action has a named control. Contrast meets WCAG AA. Color never carries a verdict alone. The viewer has a light and a dark theme with a toggle. The choice stays in the browser storage and the default is light. Following the system theme is a target, not a fact today. Every control has a 44 px touch area on a coarse pointer.
