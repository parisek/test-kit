---
name: test kit viewer
description: A calm laboratory notebook for measured differences between two sides of a site.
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
  toolbar: "57px"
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

Decisions D1 to D15 of #153 are recorded below. The owner accepted the recommended option of each on 2026-10-20, as the choice sheet showed it (the option text and its preview are the decision).

Status: design authority for the viewer redesign (issue #148). The specification (R10.3 to R10.5, R10.10, R10.13 to R10.15) adopts it. It is not yet the state of `frontend/`: the viewer work follows in #148. The specification wins when this file and a requirement disagree. The badges and the summary counts use the verdict colors below (#186, #188).

## Overview

**Creative North Star: "The Laboratory Notebook"**

The viewer is a careful record of measurements. Each entry has a time and a short identifier. The page states what was measured, what was not, and what the person may decide. It adds no decoration. It does not hide a gap behind a color.

The system keeps the shared UI token contract of the styleguide (`frontend/ui-contract`, version 0.1.0): zinc neutrals, the system font, a red focus ring and a `dark` class. The viewer adds to the contract: verdict colors, a touch size of 2.75rem and a type scale. In dark, the active surface is `#f4f4f5` and the active text `#18181b`, as the contract defines.

**Key characteristics:**
- Medium density. A row holds one finding or one comparison.
- Time is a first-class element: every record shows a local time. The ISO time stays in a `title`.
- A verdict is always a word plus a dot. Color never carries the verdict alone.
- Flat surfaces. Borders separate, shadows do not.

## Colors

Neutrals come from the contract, so the viewer matches the other tools. The four verdict colors are the only addition. Each pair passes WCAG AA on its surface (4.5:1 for text).

- **Surface, toolbar, text, muted, border:** the contract values, light and dark.
- **Focus red `#dc2626`:** the focus ring only. Never use it for a verdict.
- **Verdict match (green):** `#15803d`. Light surface. In dark, `#4ade80`.
- **Verdict unexplained (red):** `#b91c1c`. In dark, `#f87171`. This is the only red that signals a problem.
- **Verdict explained (blue):** `#1d4ed8`. In dark, `#60a5fa`.
- **Verdict incomplete (amber):** `#b45309`. In dark, `#fbbf24`. Incomplete is a measurement state (R8.12), shown beside the class, never as a class.
- **Oracle and unclassified (neutral):** the muted text color with the word. An oracle target (R8.12) is not a pass or a fail. An unclassified target has no class because evidence is missing. Neither gets a verdict color.

Counts: a count above zero uses its verdict color (an oracle count uses the muted text color). A count of zero uses the muted text color. The classes show first (match, explained, unexplained, and oracle only when above zero). A rule separates the measurement state. Incomplete is a separate count beside it, labelled as a state, never as a class.

Rule: a verdict color appears on a dot, a count or a word. It never fills a whole row or a selected state. A selected row uses the neutral active surface.

## Typography

One system sans for text. One system mono for records: identifiers, times, paths and hashes.

- **Title** 1.875rem, 600. One per page.
- **Count** 1.875rem, 600, line height 1.1. The number of a verdict count. A page shows several.
- **Heading** 1.125rem, 600.
- **Body** 0.9375rem, 400. Line length stays under 75 characters.
- **Label** 0.8125rem, 500. Table headers and small captions.
- **Record** 0.75rem mono. Text smaller than 0.75rem is not used.

## Layout

A single content column, 1040px maximum, centered. The home and the report use the same header and the same column. There is no permanent side panel on the home. The Live page (R10.17) is the one exception to the column: its frames use the full window width. On a report, the page offers four views as tabs. The target list is a panel inside the Evidence view only.

On the Evidence view the run summary is one line: the verdict sentence and the counts as text. A "Run details" disclosure opens the run cards, the counts and the warnings. The Overview keeps the full summary. The owner set this rule on 2026-10-24 (#204).

When the Evidence view opens without a target, it selects the first target of the worst class: unexplained, then explained, oracle, unclassified, match. Inside a class the list order holds. The active filter limits the candidates. When the filter shows no target, the selection stays. A deep link that names a target wins. A deep link without a target keeps the first target (R10.14). The owner set this rule on 2026-10-24 (#218).

Items in a row wrap by the width of their content. There is no breakpoint rule. Every flex or grid child that holds text has `min-width: 0`. The page never scrolls sideways. Wide tables scroll inside their own box.

## Elevation & Depth

Flat. Depth comes from a 1px border and a toolbar tint. No shadows. An overlay or a drawer uses a border and the surface color.

## Shapes

Panels use the contract radius 0.25rem. Pills (segmented control, chips) use the full radius. A verdict dot is a circle. No side-stripe borders on cards or rows.

## Components

- **Button primary:** active surface fill, active text, height 2rem, radius panel. On a coarse pointer the hit area is 2.75rem (44px). The visible size stays.
- **Touch size:** on a coarse pointer every control takes a 2.75rem (44px) tap area on both axes (`control-touch`). A button, a tab, a summary and a link keep their visible size and take a transparent hit area. A form field (select, text input, range) is at least 2.75rem tall, because a field cannot take a transparent hit area. The owner set this rule on 2026-10-23 (#194).
- **Button secondary:** surface fill, a 1px control border, text color, the same height and radius as primary. Use it for an action next to a primary one.
- **Link:** the text color with an underline on hover. In running text it is always underlined. A text action (such as "More filters") is an underlined link.
- **Segmented control:** the selected segment uses the active surface.
- **View state and filters:** viewport, evidence type and mode are view state. Show them in one group named "View" for assistive technology, with no visible "View" eyebrow: the label of each control names it (owner decision on #474, point 2, 2026-11-27). A filter narrows the list (All, Unexplained, Match, and "More filters"). Show it in a group labelled "Filter". A view has one filter set. The control for the artifact is labelled "Evidence type". It is a segmented control, like Viewport and Mode (owner decision on #474, point 1). The deep link keeps the part name `artifact`. Modes are Side by side, Overlay and Difference.
- **Filter group:** a segmented control holds All, Unexplained and Match. "More filters" is an underlined link that opens Measurement, Cause and a second segmented row with Explained, Oracle and Unclassified. The two rows are one class filter. Each class shows once. The owner set this rule on 2026-10-24 (#203).
- **Verdict count:** a number, a word and a color. Counts stay visible under every filter.
- **Verdict wording:** a run has a sentence derived from the classes ("Nothing changed", "1 page differs"). A row, a cell and a finding use the class word (match, unexplained).
- **Comparison row:** a verdict dot, a local time, a verdict word, a short detail, the change against the previous row, and a short identifier in mono, after the word "update" when the kind is shown. A whole row is a link. On hover it takes the toolbar tint. In dark, it also lightens its border from `#27272a` to the dark control border `#3f3f46` (the contract value). It does not underline and changes no opacity. A row whose report has a difference image starts with a thumbnail: the difference image of the cell with the largest ratio, 64 × 40 px, cropped from the top left, with the ratio in the record style. The local time is followed by the name of the comparison: the labels of the runs when a person gave both, else the sides (`reference → styleguide`). A row without a name or an image shows nothing in its place (owner decision on #474, point 7).
- **Latest comparison card:** the first element of the Home. It shows the verdict sentence, the time, the verdict counts and an "Open comparison" button. Under the caption it shows the name of the comparison and the same thumbnail at 160 × 100 px, with the target, the viewport and the ratio as its caption (owner decision on #474, point 7).
- **Verdict history strip:** one dot for each comparison, oldest on the left, each with a time and a class word under it. Each dot of an available comparison is a link to it. On hover it takes the surface color and a 1px border, because the strip sits on the page background (#391).
- **Small heading:** the label style (0.8125rem, 500, muted). It carries a caption such as "Latest comparison". Identifiers inside it use the record style.
- **Page counter:** "n of N" in the record style, between the older and newer links.
- **Scope line:** shown when the report has `meta.scope`, `noFixture` or capture warnings. One line under the report time, in the label style (0.8125rem, 500, muted), on every report view: "Scope: 2 of 63 targets, 1 of 4 viewports. 250 cells skipped." It wraps and has no fixed width. A report with no `meta.scope`, no `noFixture` and no valid capture warning shows no line and leaves no space. The full lists (compared targets and viewports, the selection of each run, the filter) sit in "Run details", as a definition list in the record style. On the views where "Run details" is not a disclosure, the same lists sit in their own disclosure "Scope details", closed by default, so those views show only the line. A skipped cell is not a target, so the target list never shows it. The line is the one place for "not compared, and why": a later reason joins it as another sentence with its own list in "Run details" (owner decision of 2026-11-05, #287, option C). The first later reason is the components a `targetSource: styleguide` run skipped as no fixture (`runs[].noFixture`): one sentence in the same line, "Not compared: 3 components have no fixture.", after the scope sentence, with the list "Components without a fixture" in "Run details" or in the closed "Scope details" disclosure. A report without `noFixture` shows nothing new. The count equals the `noFixture.count` of `summary` (owner decision of 2026-11-05, #290). Capture warnings (R5.11) join the same line as a last sentence, which is not a "not compared" reason: "Capture warnings: LAZY_IMAGES_NOT_SWEPT in 3 cells (12 in all)." It names each code with the `cells` and `count` of `summary` (`captureWarnings`), joined by semicolons, at most 5 codes and then "and N more codes". It has no color and no icon. A report without a valid warning shows nothing new (owner decision of 2026-11-06, #329).
- **Cell warning line:** one line in the record style (0.75rem mono, muted) under the class and the ratio of a cell in the Overview matrix, and under the measurement line of the Evidence view. It names the capture warnings of the two sides: "A: LAZY_IMAGES_NOT_SWEPT (7) · B: none". A side with several codes lists them with commas. A cell with no valid warning on either side shows no line and leaves no space. It wraps and never sets a width. It is a measurement note, not a class: it adds no badge, no verdict color and no filter, and the verdict does not change (owner decision of 2026-11-06, #329).
- **Allowlist list:** a group named "Allowlist" inside the Checks list (R9.12), under the checks and their overrides. One item for each entry of the target: the check title and its id in the record style, the status as a word (`active`, `stale`, `expired`, `unchecked`, `wrong-basis`) in the neutral text color, the reason, the owner, the expiry when set, the diagnostic when set, and the first 19 characters of the fingerprint in the record style, the full value in a `title`. An entry has no verdict color: only the finding it explains changes class, and the class comes from the report. The group wraps and sets no width. A target with no entry shows no group and leaves no space (owner decision of 2026-11-06, #331).
- **Allowlist entry action:** the fifth decision action, shown only on an unexplained absolute finding, after "Known difference". It uses the secondary button and the command box of the other actions (owner decision of 2026-11-06, #331).
- **Target list signals:** a target row names an availability problem in words, "HTTP error" or "Capture error", and a size change of a screenshot pair as "size" after the ratio. Each has a `title` with the full text (owner decision on #474, point 3).
- **Target list footer:** "Local evidence only", then the hint "Hide" and the key `[` that collapses the list (owner decision on #474, point 4).
- **Findings list:** inside a cause, one heading for each target and viewport. Each finding under it has its own link to its evidence, so every finding keeps a deep link (owner decision on #474, point 6).
- **Settings hash line:** shown on a row only when the hash differs from the previous row.
- **Placeholder frame:** a dashed 1px border for an image that is not loaded.
- **Page background:** the toolbar color.
- **Favicon:** the header mark "tk" as a same-origin SVG file, `favicon.svg`, next to `index.html`. It uses fixed colors that read on a light and on a dark browser tab. The server policy allows no inline icon. The owner asked for it on 2026-10-25.
- **Theme toggle:** a text button at the right of the header: "Dark theme" or "Light theme".
- **Breadcrumb:** the way back is always the first element in the content column.
- **Tabs:** for the report views only. Real buttons with `role="tab"`. The selected tab has a 3px bottom border in the active surface color and bold text. The tab never changes by itself. If the app opens a tab for the person, it says why.
- **Disclosure:** for measurement context, capture details and help. Closed by default. The A and B run cards stay open.

## Do's and Don'ts

**Do**
- Show the time of every record in local time and keep the ISO time in a `title`.
- Put the verdict in words first, the numbers second.
- Keep a deep link for every finding, with its view state.
- State what was not measured. Show `null` as "not measured", never as 0.

**Don't**
- Don't use red for anything but "unexplained" and the focus ring.
- Don't show the same filter twice or with two different words.
- Don't ask for a file name or a URL when the app already knows the report.
- Don't use a side-stripe border, a gradient or a shadow.
- Don't change the active tab without telling the person.
