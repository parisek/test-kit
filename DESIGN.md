---
name: test kit viewer
description: A calm laboratory notebook that shows only the differences that need a person.
colors:
  surface: "#ffffff"
  toolbar: "#fafafa"
  text: "#18181b"
  muted: "#52525b"
  border: "#e4e4e7"
  control-border: "#d4d4d8"
  active-surface: "#18181b"
  active-text: "#ffffff"
  focus: "#dc2626"
  verdict-match: "#15803d"
  verdict-unexplained: "#b91c1c"
  verdict-explained: "#1d4ed8"
  verdict-incomplete: "#b45309"
  verdict-oracle: "#52525b"
  dark-surface: "#18181b"
  dark-active-surface: "#f4f4f5"
  dark-active-text: "#18181b"
  dark-text: "#f4f4f5"
  dark-muted: "#d4d4d8"
  dark-border: "#27272a"
  dark-control-border: "#3f3f46"
  dark-verdict-match: "#4ade80"
  dark-verdict-unexplained: "#f87171"
  dark-verdict-explained: "#60a5fa"
  dark-verdict-incomplete: "#fbbf24"
  dark-verdict-oracle: "#d4d4d8"
typography:
  title:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.2
  heading:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  count:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.1
  label:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
  record:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0.02em"
rounded:
  panel: "0.25rem"
  pill: "9999px"
spacing:
  control: "2rem"
  control-touch: "2.75rem"
  toolbar: "57px" # 1.x header height; 2.0 uses header
  header: "52px"
  context-column: "22rem"
  mobile: "390px"
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.active-surface}"
    textColor: "{colors.active-text}"
    rounded: "{rounded.panel}"
    height: "{spacing.control}"
    padding: "0 16px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    height: "{spacing.control}"
    padding: "0 16px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    padding: "{spacing.lg}"
---

# Design System: test kit viewer

A change to a rule, a token set or a path in this file is Tier 3. A record of an approved decision is Tier 1 (`docs/vision.md`, Design authority, rule 6). The owner approves the Tier 3 changes (see #151).

Status: design authority for viewer 2.0 (milestone 2.0, roadmap #5, gate 5). The owner accepted variant M of the design canvas "test kit – varianty UI" (test kit: UI variants) as the binding design on 2026-12-06 (#515). The canvas screens named "M" are the reference pictures. This file holds the rules. When a picture and a rule disagree, the rule wins. Since wave 2.0-R (R10.50) `frontend/` holds the 2.0 viewer (R10.20). The specification wins when this file and a requirement disagree (R10.20 to R10.89 hold the 2.0 rules, R10.21 maps every requirement outside section 10 that names a 1.x view to its 2.0 place, and R9.14 holds the viewer part of Record decision).

Kept from 1.x: the token contract, the verdict colors, the type scale, flat surfaces, the touch size (#194), the verdict wording (#186, #188), the scope line and the cell warning line (#287, #290, #329), the allowlist list and action (#331), the target list signals (#474 point 3), the comparison row thumbnail (#474 point 7) and the favicon. Their 1.x text at commit `dfcd55b` stays valid (for example the limit of 5 warning codes, the 19-character fingerprint, the thumbnail sizes, the touch-size details) and moves into the 2.0 components below without a change of meaning. Two changes to that text. First, the owner decided on 2026-12-29 (#673) that the scope line shows only with the result of a finished run (Finished run, and Run review when it shows that result), and that a cell of Tests shows no warning line: it shows on decision cards and on Evidence. Second, the owner decided on 2026-12-09, after the trial of 1.6.0-rc.1, that the thumbnail is no longer cropped from the top left. It is placed at the change of its image that `preview.focus` names (R10.13: the topmost region with at least 10 % of the pixels of the largest region, #563), and at the top left only when that point is unknown.

## Stock look (2.1)

Status: approved by the owner on 2026-12-29 (#698, option 1). The code follows in milestone 2.1 (#706). A screen follows this section from the pull request that moves it to the stock components (#703, #705). Until then the sections below hold for that screen. After that pull request, the rules below on size, type, radius, shadow and neutral colors no longer hold for it. The rules on meaning always hold: verdicts, words, states, gaps and links. The last pull request of 2.1 removes the replaced rules.

**shadcn-vue decides the look.** The viewer uses the style `new-york-v4` with zinc colors. Size, spacing, type, radius and shadow are those of the stock component (R10.96).

- Use a stock component before you write one. Use its variants before you add a class.
- Do not edit a file in `frontend/src/components/ui/`. A part that shadcn-vue does not have lives outside that folder and is built from stock components and theme variables.
- A class on a stock component sets its place and its width. It does not set its color, its radius or its type.

What stays our own:

| Exception | Why |
| --- | --- |
| The four verdict colors, each with a word and a dot | shadcn has no such meaning. Color never carries a verdict alone. |
| A touch area of 44px at 390px | R10.28. The stock button is 36px high. |
| The value of `--ring`, when the stock value has less than 3:1 on its surface | Keyboard focus must be visible. #700 measures it. |
| The system font | The viewer CSP loads no font. |
| The native select element and native scrolling | The stock Select, Combobox, ScrollArea, Resizable and Chart break the viewer CSP (R10.98). |

**Review screen.** The list is at the left, 20rem wide. The evidence takes the rest. The decisions are a bar at the bottom of the evidence. Below 1024px the list and the evidence are two steps. The content is in `docs/viewer-workflow.md`, "Review screen (2.1)". With it, a second page beside Live has a left panel.

## Overview

**Creative North Star: "The Laboratory Notebook, open at the exceptions"**

The viewer is a careful record of measurements. Each entry has a time and a short identifier. The page states what was measured, what was not, and what the person may decide. It adds no decoration. It does not hide a gap behind a color. Of all results, it shows first the few that need a person, and folds the rest to one line with a count.

The system keeps the shared UI token contract of the styleguide (`frontend/ui-contract`): zinc neutrals, the system font, a red focus ring and a `dark` class. The viewer adds verdict colors, a touch size of 2.75rem and a type scale.

**Key characteristics:**
- Exceptions first. A list shows what needs a decision. Matching results are a count with a link, never a long list.
- Time is a first-class element: every record shows a local time. The ISO time stays in a `title`. A duration shows against the median of the earlier runs.
- A verdict is always a word plus a dot. Color never carries the verdict alone.
- Flat surfaces. Borders separate, shadows do not.

## Colors

Neutrals come from the contract. The four verdict colors are the only addition. Each pair passes WCAG AA on its surface (4.5:1 for text). Values are in the front matter.

- **Focus red `#dc2626`:** the focus ring only. Never a verdict.
- **Match (green), unexplained (red), explained (blue):** the class colors. Unexplained red is the only red that signals a problem.
- **Incomplete (amber):** a measurement state (R8.7), shown beside the class, never as a class. "Incomplete is not a verdict."
- **Oracle, unclassified, not set up, cannot run, no instance:** the muted text color with the word. None of them gets a verdict color. "Not set up" and "not selected" (R10.61) also have a diagonal hatch in the border color, so an empty cell never looks like a pass.
- **Evidence marks** on an image (changed areas, the design file outline) use the border and active colors with a dashed or solid line. They carry a legend in words under the image.

Counts: a count above zero uses its verdict color. A count of zero uses the muted text color. A verdict color appears on a dot, a count or a word. It never fills a row, a card or a selected state.

## Typography

One system sans for text. One system mono for records: identifiers, times, paths, hashes and measured values.

- **Title** 1.875rem, 600. One per page.
- **Count** 1.875rem, 600, line height 1.1.
- **Heading** 1.125rem, 600.
- **Body** 0.9375rem, 400. Line length stays under 75 characters.
- **Label** 0.8125rem, 500. Table headers, small captions, the header path.
- **Record** 0.75rem mono. Text smaller than 0.75rem is not used.

## Layout

**Header.** One row, 52px high, on every page: the `tk` mark, the project name when a loaded file holds it (R10.22), the main navigation **Tests · Runs · Live**, the path of the current item (`/ Run 09:40 / Hero · mobile · Visual`), and at the right the run chip and the theme toggle. The path is the way up: each part is a link. The run chip shows a running run as `Run 09:40 · 63 %` and opens the Run review. With no running run it is absent and leaves no space.

**Content.** The page uses the window width. A content page has a main column and, where the page has context, a context column of 22rem at the right: decisions of the item in focus, Collected, still running, fixed since the previous run, slower than usual, run details. Below 1024px the context column moves under the main column. A list page (Tests, Runs) may have a filter row at the top of the main column.

**Live** uses the full width. Its components panel at the left is collapsible (key `[`). It is the only page with a left panel.

**Mobile, 390px.** The navigation moves to a bottom bar (Tests, Runs, Live). The Run review becomes one column of cards. A card shows the thumbnail, the item, the change against the previous run, the class and three buttons: "OK…", "Not OK…" and "Evidence". "OK…" and "Not OK…" open a sheet with the decision group of the card, "Not sure yet" included. Every control keeps its 44px touch area.

Items in a row wrap by the width of their content. Every flex or grid child that holds text has `min-width: 0`. The page never scrolls sideways. Wide tables scroll inside their own box.

## Elevation & Depth

Flat. Depth comes from a 1px border and the toolbar tint. No shadows. A popover, a sheet or a dialog uses a border and the surface color.

## Shapes

Panels, cards and buttons use the contract radius 0.25rem. Pills (segmented control, chips, the run chip) use the full radius. A verdict dot is a circle. No side-stripe borders on cards or rows.

## Components

Every component below is built from the tokens above. A new component that uses only these tokens and follows these rules needs no owner answer (`docs/vision.md`, Design authority, rule 2).

**Navigation and status**
- **Run chip:** described in Layout.
- **Progress block:** the cells done (`42 of 63 cells`), the current step, and the estimate: "about 1 min left, done around 09:48". Under it, in the label style, the basis of the estimate ("estimate from the previous run with the same settings") and the way to stop ("stop with Ctrl+C in the terminal"). With no basis it says "estimate not ready yet", never a number (principle 8).
- **Run sentence:** one sentence for the run, from the state and, once the report exists, the classes. During a run of `after`: "Capturing · 41 of 63 cells · results arrive when the comparison ends"; a command that writes no report says so instead. After: "3 unexplained · 22 behavior tests not measured on 1 component". 2.0 shows no results before the report (R10.24, owner decision of 2026-12-15 on a card in the project thread). "Nothing changed" never shows before the run ends (principle 1). Under it the delta line: "vs 09:12: 2 fixed · 2 new · 1 still open". A delta, "Fixed since" and a change against the previous run show only when both runs have the same kind, targets and viewports, as in R10.13 (#349 item 2). A cell that one run did not measure is "not measured", never "fixed" (principle 1).
- **Folded line:** "238 match cells are not listed. Open Tests to see them by component." Every list that hides results says how many and where they are.

**Decisions**
- **Decision card:** one item to decide: a thumbnail, the component or page, the viewport, the class and evidence type, what changed in one sentence, why (the cause when known), and the change against the previous run (new, still open). Keys j and k move between cards. Decisions work only on the card in focus.
- **Decision group:** three labelled groups, each with its actions and keys:
  - **This is OK:** "Known difference…" (key 1). For a layout difference "Record decision… report-only" takes its place (R9.14, gate 8, 2026-12-15). For an unexplained absolute finding "Allowlist entry…" is added (#331); it takes key 1 when Known difference is absent.
  - **This is not OK:** "Fix" (key 2). For a layout difference also "Record decision… implement", because `implement` never explains a difference (R9.14).
  - **Not sure yet:** "Pass on" (key 3) and "Noise or unstable" (key 4).
  An action with "…" opens the command box. The values the person must give (`--config`, `--cause`, `--reason`, `--owner`, `--output`) stay placeholders in the copied text (`--config`, `--cause` and `--reason`: owner decision of 2026-10-22; `--owner`: #331, 2026-11-06; `--output`: new in 2.0, gate 8, 2026-12-15). The viewer never puts typed text into a command. Under the group: "Each copies a link or a command and adds it to Collected. The viewer stores nothing." An action that cannot apply is absent and its group says why. Which actions apply follows 1.x (R7.3 with R9.12).
- **Command box:** the command text in the record style and a Copy button. One command per viewport: the box says how many lines it copies.
- **Collected tray:** in the context column. It lists what the person copied in this page view, by kind ("1 record-known · 1 link"), with "Copy all". It lives in the memory of the page only. A reload empties it.

**Tests and history**
- **Atlas table:** rows are components (tested in the styleguide) and pages (tested as a whole). Columns are test types. A cell shows the result of the last finished run and the coverage of viewports ("explained 1/4"). Cell states: a class word with its dot, "not selected" (hatch: the run did not select the test; the viewer reads no configuration, so "not set up" stays with the CLI, R10.61), "cannot run" (with the reason in a `title`), and "—" for no instance. A time column shows the time against the median. Filters: Everything, Nothing selected, No design check, With differences, Slower than usual; a viewport segmented control; a search field. Under the table: "Showing 8 of 63".
- **Test list of a component:** type, what it checks, where it runs, last result, a strip of the last 10 runs. The time against the median shows once for each target of the component, because a report holds no time for each test type (R10.64). Sort: type, least stable.
- **What is set up:** facts with no score: "You judge if it is enough." The viewer reads the artifacts, checks and contracts of the reports; the configuration stays with the CLI (R10.64).
- **Run strip:** one mark for each of the last N runs of a cell, oldest on the left, with a sentence: "match × 9, then unexplained in this run (last mark)".
- **Time chart:** the time of a test over the runs, with the run where it changed marked and one sentence that names the step that changed where the screen reads the steps. The test screens read no steps, so their chart names none (R10.62).
- **Slower than usual:** a list of steps and tests with the time and the change against the median of the last 8 runs.

**Evidence**
- **Viewport row:** the four viewports with the class of each (`mobile · unexplained`, `tablet · match`). The selected one uses the active surface.
- **Screenshot comparison:** modes Side by side, Slider, Difference, Blink (mode values of R10.26; Overlay moves to the design overlay). Zoom Fit, 100 %, 200 %. "Mark changed areas" toggle. Sync scroll toggle (default on, key s). The caption names the sides and the size: "A = reference · B = styleguide · 390 × 1180 px". "What changed" lists the areas in words. "Measured" gives the ratio against its limit and the page height change.
- **Step table (behavior, flow):** step, expected, seen, result, time. A step that did not finish says why in words ("A cookie bar covered the button on tablet, so the click hit the bar"). "Incomplete is not a verdict."
- **Where it happens grid:** instances by viewport for one check, with the class of each cell. The failing cells come first.
- **What is different table:** the facts of the failing cells next to the matching cells. Lines that are the same everywhere are hidden.
- **Evidence type tabs:** Visual, Content, Accessibility, HTTP, Speed, HTML, Behavior, Design (a tab shows only when the run has that artifact; the Design tab also shows for a design pair with screenshots and no layout parts, and says that it has no parts, R10.35). A tab shows its class and a short count. "Only the checks set up in the config run. Nothing runs by default."
- **Measure bar (speed):** bar = range of the samples, solid line in the text color = median, dashed line in the muted color = budget from the config, as the report stores it (R10.82). Speed parts (measure bar, time chart, slower than usual) compare only runs of the same environment (R6.10). When the runs differ, the viewer says so instead of drawing a regression. "Measured on this machine."
- **Ratio scale (contrast):** a logarithmic scale 1 to 21 with the limit for the text size. The part below the limit is grey.
- **Near miss list:** results that match, with the margin to the limit.
- **Design overlay:** design file, styleguide, overlay, side by side, "Show parts". "Show parts" is a table of the parts that differ, not a line on the image, because a layout record holds no position (owner decision of 2026-12-26, R10.35). The legend names each line in words.

**States**
- **Empty store:** what is missing and how to start the first run. The viewer reads no configuration (R10.61), so the page shows no value of it. The start command shows with Copy: it is a how-to for a person, not a fact.
- **No data:** the viewer found no `report.json` and no `index.json`. It shows "Open a report" with the source form of R10.10. This is the only place that asks for a file or a URL.
- **Run failed:** where it stopped, how many cells were captured, that no comparison was made, and what to do. The progress file holds no reason, so the page says that the terminal says why.
- **Side not reachable:** which side, the address, and a Retry button. Retry only loads the Live frame again. It runs no command.
- **Loading:** grey rows keep the layout still. No class and no count shows before the data is read.
- **Live without the proxy:** no frame, and the command that starts it.
- **Run seems stalled:** the time without progress, the last step and its usual time, and that the run may still continue. Stop it in the terminal.

**Kept from 1.x** (meaning unchanged): button primary and secondary, link, segmented control, verdict count, verdict wording, comparison row with thumbnail (placed at `preview.focus`, see "Kept from 1.x" above), scope line, cell warning line, allowlist list, target list signals, placeholder frame, favicon, disclosure, the "View" group for assistive technology (#474 point 2), the open order "worst class first" for a list of items (#218), the `[` key that hides a side list (#474 point 4, now the components panel of Live), the tabs component (now the tabs of Component and Page; the evidence types look the same, but each one is a link with its own address, R10.26), the small heading, the page background, the count order and the oracle count color, the footer text "Local evidence only", and the rule "Don't show the same filter twice or with two different words". The target list signals (#474 point 3) keep their words on decision cards. Runs rows have none, because `index.json` holds no such data (R10.13). The state "Explained (standing)" of R9.15 (#474 point 8, option A) keeps its 1.x form: the class word in the explained color, and one note line with the bound, the cause and "review due" when it applies, on a decision card and on Evidence.

**Replaced in 2.0:** the report tabs (Overview, Evidence, Findings, Run info) by Tests, Runs and Evidence; the breadcrumb by the header path; the filter group (#203) by the filters of Tests and Runs; the one-line run summary with "Run details" (#204) by the run sentence and the context column; the evidence type segmented control (#474 point 1) by the evidence type tabs; the findings list by target and viewport (#474 point 6) by decision cards; the latest comparison card, the verdict history strip, the page counter and the settings hash line by the Runs page; the four separate command boxes by one command box; the single 1040px content column with no breakpoint rule by the layout above (one breakpoint at 1024px and the mobile layout at 390px); the text theme toggle by an icon button with an `aria-label` (same states and storage).

## Implementation

Stack: Vue 3, shadcn-vue components copied into `frontend/src/components/ui/`, Reka UI, Tailwind 4, unified with `parisek/styleguide` (owner direction, 2026-11-28). The owner approved the new runtime dependency `reka-ui` at gate 8 (#581, 2026-12-15); it enters in its own Tier 3 pull request (#592, R10.20).

Spike of 2026-12-06 (`main` dfcd55b, reka-ui 2.12.0, measured on one machine):
- ToggleGroup, Select, Dialog as a sheet, Tooltip, Collapsible and Listbox work under the viewer CSP `style-src 'self'`. They set styles through CSSOM only.
- `SelectViewport` and `Splitter` add a `<style>` element, which the CSP refuses. Do not use them. Use a viewport with a class from `style.css`, and a collapsible panel instead of a splitter. Do not add `'unsafe-inline'` or a hash to the CSP.
- The viewer JS grows from 78 KB to about 128 KB gzip with these components, and to about 138 KB with the `cn` helpers (clsx, tailwind-merge, class-variance-authority).

## Do's and Don'ts

**Do**
- Show the exceptions first and fold the rest to a count with a link.
- Show the time of every record in local time and keep the ISO time in a `title`. Show a duration against the median.
- Put the verdict in words first, the numbers second.
- Keep a link for every item, with its view state.
- State what was not measured. Show `null` as "not measured", never as 0.
- Mark an estimate as an estimate and name its basis.

**Don't**
- Don't use red for anything but "unexplained" and the focus ring.
- Don't show a single health score or a sufficiency score.
- Don't show raw JSON or the CLI command for a fact. Show a command only for an action the person takes (a decision, starting a run, starting Live).
- Don't use a side-stripe border, a gradient or a shadow.
- Don't change the active page or item without telling the person.
- Don't show "Nothing changed" or a pass before the run ends.
