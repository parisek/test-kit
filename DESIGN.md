---
name: test kit viewer
description: A calm laboratory notebook that shows only the differences that need a person.
# Neutral colors, radius and focus ring: frontend/ui-contract/shadcn.css (R10.97). Components: frontend/src/components/ui/ (R10.96).
colors:
  verdict-match: "#15803d"
  verdict-unexplained: "#b91c1c"
  verdict-explained: "#1d4ed8"
  verdict-incomplete: "#b45309"
  dark-verdict-match: "#4ade80"
  dark-verdict-unexplained: "#f87171"
  dark-verdict-explained: "#60a5fa"
  dark-verdict-incomplete: "#fbbf24"
typography:
  title:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: "-0.025em"
  heading:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  label:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
  record:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0.02em"
spacing:
  control-touch: "2.75rem"
  header: "52px"
  context-column: "22rem"
  mobile: "390px"
---

# Design System: test kit viewer

A change to a rule, a token set or a path in this file is Tier 3. A record of an approved decision is Tier 1 (`docs/vision.md`, Design authority, rule 6). The owner approves the Tier 3 changes (see #151).

Status: design authority for viewer 2.0 (milestone 2.0, roadmap #5, gate 5). The owner accepted variant M of the design canvas "test kit – varianty UI" (test kit: UI variants) as the binding design on 2026-12-06 (#515). The canvas screens named "M" are the reference pictures. This file holds the rules. When a picture and a rule disagree, the rule wins. Since wave 2.0-R (R10.50) `frontend/` holds the 2.0 viewer (R10.20). The specification wins when this file and a requirement disagree (R10.20 to R10.98 hold the viewer rules, R10.21 maps every requirement outside section 10 that names a 1.x view to its 2.0 place, and R9.14 holds the viewer part of Record decision).

Kept from 1.x: the token contract, the verdict colors, the touch size (#194), the verdict wording (#186, #188), the scope line and the cell warning line (#287, #290, #329), the allowlist list and action (#331), the target list signals (#474 point 3), the comparison row thumbnail (#474 point 7) and the favicon. Their 1.x text at commit `dfcd55b` stays valid (for example the limit of 5 warning codes, the 19-character fingerprint, the thumbnail sizes, the touch-size details) and moves into the 2.0 components below without a change of meaning. Two changes to that text. First, the owner decided on 2026-12-29 (#673) that the scope line shows only with the result of a finished run (now the review screen), and that a cell of Tests shows no warning line: it shows on the review screen and on Evidence. Second, the owner decided on 2026-12-09, after the trial of 1.6.0-rc.1, that the thumbnail is no longer cropped from the top left. It is placed at the change of its image that `preview.focus` names (R10.13: the topmost region with at least 10 % of the pixels of the largest region, #563), and at the top left only when that point is unknown.

## Stock look (2.1)

Status: approved by the owner on 2026-12-29 (#698, option 1). The review screen, the buttons (also those of the header), the notices and the key help use the stock components (#703, #705). The stock look decides size, type, radius, shadow and neutral colors on every screen. The rules on meaning always hold: verdicts, words, states, gaps and links.

**shadcn-vue decides the look.** The viewer uses the style `new-york-v4` with zinc colors. Size, spacing, type, radius and shadow are those of the stock component (R10.96).

- Use a stock component before you write one. Use its variants before you add a class.
- Do not edit a file in `frontend/src/components/ui/`. A part that shadcn-vue does not have lives outside that folder and is built from stock components and theme variables.
- A class on a stock component sets its place and its width. It does not set its color, its radius or its type.

What stays our own:

| Exception | Why |
| --- | --- |
| The four verdict colors, each with a word and a dot | shadcn has no such meaning. Color never carries a verdict alone. |
| A touch area of 44px at 390px | R10.28. The stock button is 36px high. |
| The value of `--ring` (zinc 900 in light, zinc 300 in dark) | Keyboard focus must be visible. A stock control draws the ring at half opacity. The stock value then has 1.55:1 on white and 1.84:1 on zinc 950, and the limit is 3:1 (parisek/styleguide#361). |
| The light value of `--muted-foreground` (lightness 0.54, not 0.552) | The stock value has 4.39:1 on `--muted`, and the limit for text is 4.5:1 (owner decision of 2026-12-30, parisek/styleguide#361). |
| The line of the selected state (Colors, "Selected state") | The fill of the stock secondary button has 1.1:1 on white, and a state needs 3:1 (owner decision of 2026-12-30, #705). The open page in the navigation has the same fill, so it has the same line. |
| The system font | The viewer CSP loads no font. |
| The native select element and native scrolling | The stock Select, Combobox, ScrollArea, Resizable and Chart break the viewer CSP (R10.98). |

**Review screen.** The list is at the left, 20rem wide. The evidence takes the rest. The decisions are a bar at the bottom of the evidence. Below 1024px the list and the evidence are two steps. The content is in `docs/viewer-workflow.md`, "Review screen". Beside Live it is the only page with a left panel.

## Overview

**Creative North Star: "The Laboratory Notebook, open at the exceptions"**

The viewer is a careful record of measurements. Each entry has a time and a short identifier. The page states what was measured, what was not, and what the person may decide. It adds no decoration. It does not hide a gap behind a color. Of all results, it shows first the few that need a person, and folds the rest to one line with a count.

The system keeps the shared UI token contract of the styleguide (`frontend/ui-contract`): the shadcn theme with zinc neutrals and a `dark` class. The viewer adds the verdict colors and a touch size of 2.75rem.

**Key characteristics:**
- Exceptions first. A list shows what needs a decision. Matching results are a count with a link, never a long list.
- Time is a first-class element: every record shows a local time. The ISO time stays in a `title`. A duration shows against the median of the earlier runs.
- A verdict is always a word plus a dot. Color never carries the verdict alone.
- Borders separate. Only a stock component, and the native select of the review screen, has a shadow.

## Colors

Neutrals come from the contract. The four verdict colors are the only addition. Each pair passes WCAG AA on its surface (4.5:1 for text). Their values are in the front matter. The neutral values are in `frontend/ui-contract/shadcn.css`.

- **Focus ring:** the neutral `--ring`. Never a verdict color.
- **Match (green), unexplained (red), explained (blue):** the class colors. Unexplained red is the only red that signals a problem.
- **Incomplete (amber):** a measurement state (R8.7), shown beside the class, never as a class. "Incomplete is not a verdict."
- **Oracle, unclassified, not set up, cannot run, no instance:** the muted text color with the word. None of them gets a verdict color. "Not set up" and "not selected" (R10.61) also have a diagonal hatch in the border color, so an empty cell never looks like a pass.
- **Evidence marks** on an image (changed areas, the design file outline) use the border and primary colors with a dashed or solid line. A dashed mark also has a line in a surface color, under it or around it, so it shows on each image. They carry a legend in words under the image.

Counts: a count above zero uses its verdict color. A count of zero uses the muted text color. A verdict color appears on a dot, a count or a word. It never fills a row, a card or a selected state.

**Selected state.** The selected button of a group (a change, a part, a place, a filter, a viewport, a mode) and the open page in the navigation have the fill of the stock secondary button and a line of 2px in the text color at its bottom edge. The fill alone has a contrast of 1.1:1 on the light page, so it cannot carry the state (R10.96, exceptions of "Stock look (2.1)").

## Typography

One system sans for text. One system mono for records: identifiers, times, paths, hashes and measured values.

The sizes are steps of the stock scale (R10.96). A stock component keeps its own size. Text outside a component uses these:

- **Title** 1.5rem, 600. One per page. On the review screen the number of changes left has this size, because it is what the person looks for first. The title of the report there is 1.125rem.
- **Heading** 1.125rem, 600. On the review screen the title of the open change is 1.25rem (also "All changes are decided"), and a second-level heading inside its closed part ("Checks", "Runs of this result", "Where it fails") or inside "About this run" is 1rem. "What changed" of a screenshot is 1.125rem. The headings of the accessibility evidence and "Parts" of the design evidence have the size and the weight of the body there, and the heading style on Evidence. A third-level or fourth-level heading has the body size and the weight 600 or 500. The line "No change to decide" is 1rem, 500.
- **Body** 0.875rem, 400. Line length stays under 75 characters.
- **Label** 0.875rem, 500. Table headers, small captions, the header path.
- **Caption** 0.75rem, 400, in the muted text color. Only on the review screen: the place and the parts of a change in the list, the scope line, the design differences without a finding, the copy status, the place count and what a decision covers.
- **Record** 0.75rem mono. Text smaller than 0.75rem is not used.

## Layout

**Header.** One row, 52px high, on every page: the `tk` mark, the project name when a loaded file holds it (R10.22), the main navigation **Tests · Runs · Live**, the path of the current item (`/ Run 09:40 / Hero · mobile · Visual`), and at the right the run chip and the theme toggle. The path is the way up: each part is a link. The run chip shows a running run as `Run 09:40 · 63 %` and opens the Run review. With no running run it is absent and leaves no space.

**Content.** The page uses the window width. A content page has a main column and, where the page has context, a context column of 22rem at the right. On Evidence it says why the item has nothing to decide, and it holds the key help. Below 1024px the context column moves under the main column. A list page (Tests, Runs) may have a filter row at the top of the main column.

**Live** uses the full width. Its components panel at the left is collapsible (key `[`).

**Mobile, 390px.** The navigation moves to a bottom bar (Tests, Runs, Live). The list and the evidence of the review screen are two steps, with the three decisions at the bottom (R10.95). Every control keeps its 44px touch area.

Items in a row wrap by the width of their content. Every flex or grid child that holds text has `min-width: 0`. The page never scrolls sideways. Wide tables scroll inside their own box.

## Elevation & Depth

Depth comes from a 1px border. A stock component keeps the shadow that it has. The native select of the review screen stands beside stock buttons and has the same one. No other native control has a shadow.

## Shapes

The radius is `--radius` of the theme (0.625rem) and the stock steps of it. A verdict dot is a circle. A mark of the run strip is narrow and has 2px. No side-stripe borders on cards or rows.

## Components

Every component below is built from the tokens above. A new component that uses only these tokens and follows these rules needs no owner answer (`docs/vision.md`, Design authority, rule 2).

**Navigation and status**
- **Run chip:** described in Layout.
- **Progress block:** the cells done (`42 of 63 cells`), the current step, and the estimate: "about 1 min left, done around 09:48". Under it, in the label style, the basis of the estimate ("estimate from the previous run with the same settings") and the way to stop ("stop with Ctrl+C in the terminal"). With no basis it says "estimate not ready yet", never a number (principle 8).
- **Run sentence:** one sentence for the run, from the state and, once the report exists, the classes. During a run the progress block stands in its place, with the line "Results arrive when the comparison ends."; a command that writes no report says so instead. After: "3 unexplained · 22 behavior tests not measured on 1 component". 2.0 shows no results before the report (R10.24, owner decision of 2026-12-15 on a card in the project thread). "Nothing changed" never shows before the run ends (principle 1). "About this run" holds the delta line (R10.90): "vs 09:12: 2 fixed · 2 new · 1 still open". A delta, "Fixed since" and a change against the previous run show only when both runs have the same kind, targets and viewports, as in R10.13 (#349 item 2). A cell that one run did not measure is "not measured", never "fixed" (principle 1).
- **Folded line:** "238 match cells are not listed. Open Tests to see them by component." Every list that hides results says how many and where they are.

**Decisions**
- **Change row:** what changed, on which targets and in which viewports, and its parts with their number of findings. A decided row shows its decision in words (R10.90).
- **Decision bar:** "This is OK" (key 1), "Fix it" (key 2), "Not sure yet" (key 3), always in view at the bottom of the evidence. A decision that cannot apply is absent and the bar says why (R10.92). Keys j and k move between the changes.
- **Copy for the agent:** one button and one text with all decisions (R10.93). The values that the report does not hold stay placeholders in the copied text: `--cause`, `--reason` and `--owner` come from the person, `--config` is the config file of the project, and `--output` is a folder for the evidence files. The viewer never puts typed text into a command and stores nothing.
- **Command box:** the command text in the record style and a Copy button, for a command that starts something (a first run, Live, a trace).

**Tests and history**
- **Atlas table:** rows are components (tested in the styleguide) and pages (tested as a whole). Columns are test types. A cell shows the result of the last finished run and the coverage of viewports ("explained 1/4"). Cell states: a class word with its dot, "not selected" (hatch: the run did not select the test; the viewer reads no configuration, so "not set up" stays with the CLI, R10.61), "cannot run" (with the reason in a `title`), and "—" for no instance. A time column shows the time against the median. Filters: Everything, Nothing selected, No design check, With differences, Slower than usual; a viewport segmented control; a search field. Under the table: "Showing 8 of 63".
- **Test list of a component:** type, what it checks, where it runs, last result, a strip of the last 10 runs. The time against the median shows once for each target of the component, because a report holds no time for each test type (R10.64). Sort: type, least stable.
- **What is set up:** facts with no score: "You judge if it is enough." The viewer reads the artifacts, checks and contracts of the reports; the configuration stays with the CLI (R10.64).
- **Run strip:** one mark for each of the last N runs of a cell, oldest on the left, with a sentence: "match × 9, then unexplained in this run (last mark)".
- **Time chart:** the time of a test over the runs, with the run where it changed marked and one sentence that names the step that changed where the screen reads the steps. The test screens read no steps, so their chart names none (R10.62).
- **Slower than usual:** a list of components and pages with the time and the change against the median of the last 8 runs.

**Evidence**
- **Viewport row:** the four viewports with the class of each (`mobile · unexplained`, `tablet · match`). On Evidence the selected one is the secondary variant of the stock button. The review screen shows the row under the evidence: the shown viewport is text, each other one is a link. A viewport that the item has no cell for is text with the word "missing".
- **Screenshot comparison:** modes Side by side, Slider, Difference, Blink (mode values of R10.26; Overlay moves to the design overlay). Zoom Fit, 100 %, 200 %. "Mark changed areas" toggle. Sync scroll toggle (default on, key s). The caption names the sides and the size: "A = reference · B = styleguide · 390 × 1180 px". "What changed" lists the areas in words. "Measured" gives the ratio against its limit and the page height change.
- **Step table (behavior, flow):** step, expected, seen, result, time. A step that did not finish says why in words ("A cookie bar covered the button on tablet, so the click hit the bar"). "Incomplete is not a verdict."
- **Where it happens grid:** instances by viewport for one check, with the class of each cell. The failing cells come first. Each unexplained finding outside the measured cells has a line of its own under the grid (R10.44).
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

**Kept from 1.x** (meaning unchanged): button primary and secondary, link, segmented control, verdict count, verdict wording, comparison row with thumbnail (placed at `preview.focus`, see "Kept from 1.x" above), scope line, cell warning line, allowlist list, target list signals, placeholder frame, favicon, disclosure, the "View" group for assistive technology (#474 point 2), the open order "worst class first" for a list of items (#218), the `[` key that hides a side list (#474 point 4, now the components panel of Live), the tabs component (now the tabs of Component and Page; the evidence types look the same, but each one is a link with its own address, R10.26), the small heading, the page background, the count order and the oracle count color, the footer text "Local evidence only", and the rule "Don't show the same filter twice or with two different words". The target list signals (#474 point 3) keep their words on the review screen. Evidence says the same facts in its own line for each side. Runs rows have none, because `index.json` holds no such data (R10.13). The state "Explained (standing)" of R9.15 (#474 point 8, option A) keeps its 1.x form: the class word in the explained color, and one note line with the bound, the cause and "review due" when it applies, on the review screen and on Evidence.

**Replaced in 2.0:** the report tabs (Overview, Evidence, Findings, Run info) by Tests, Runs and Evidence; the breadcrumb by the header path; the filter group (#203) by the filters of Tests and Runs; the one-line run summary with "Run details" (#204) by the run sentence and "About this run"; the evidence type segmented control (#474 point 1) by the evidence type tabs; the findings list by target and viewport (#474 point 6) by the changes of the review screen; the latest comparison card, the verdict history strip, the page counter and the settings hash line by the Runs page; the four separate command boxes by one text for the agent; the single 1040px content column with no breakpoint rule by the layout above (one breakpoint at 1024px and the mobile layout at 390px); the text theme toggle by an icon button with an `aria-label` (same states and storage).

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
- Don't use red for anything but "unexplained".
- Don't show a single health score or a sufficiency score.
- Don't show raw JSON or the CLI command for a fact. Show a command only for an action the person takes (a decision, starting a run, starting Live).
- Don't use a side-stripe border, a gradient or a shadow of your own.
- Don't change the active page or item without telling the person.
- Don't show "Nothing changed" or a pass before the run ends.
