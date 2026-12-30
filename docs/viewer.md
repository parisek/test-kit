# The viewer

The viewer reads the files that the commands write. It stores nothing and changes nothing. [Viewer workflow](viewer-workflow.md) holds the rules behind it.

## Open it

| You want | Do this |
| --- | --- |
| One comparison | `test-kit report`, or `test-kit serve REPORT` |
| All runs, Tests and the history | Serve the store folder with a local static server ([the store viewer](workflow.md#the-store-viewer)) |
| A stable folder to share inside the team | `test-kit history --publish DIR` ([publish](workflow.md#publish-a-stable-directory)) |
| Two sites as live pages | `test-kit serve REPORT --live` |

`test-kit history` without a flag shows a plain list of runs and reports. It does not have the screens Runs and Tests.

## Screens

| Screen | Shows |
| --- | --- |
| Runs | The running run with its progress, and the finished runs, newest first |
| Review | The changes to decide, the evidence of the selected one, and the three decisions. "About this run" holds the explained and matching results, what is fixed since the previous run, and the results close to their limit |
| Evidence | One item: both images, the changed lines, the steps, the measured times |
| Tests | Components and pages against the kinds of test, with the last result and the time |
| Component, Page | The tests, the history and the parts of one item |
| Site layers | Contrast, speed, machine readability or health over all pages |
| Live | One page on two sides, next to each other or in turn |

A viewer that opens one report has no Runs and no Tests. These need the store.

A part without data says why, for example "not selected in this run". It never shows an empty result as a match.

## Decide

One change holds the findings that belong together, for example the image and the HTML of one page in two viewports. Each change has the choices "This is OK" (key `1`), "Fix it" (key `2`) and "Not sure yet" (key `3`). The keys `j` and `k` move between the changes. You can also decide one part, one page or one viewport of a change alone.

"Copy for the agent" copies one text with all your decisions, the links and the commands that record them. Give it to your AI agent, or run the commands yourself. The reason and the owner come from you. The decisions live in the open page only, and a reload empties it.

## Links

The address of each screen is a link that you can send, for example `#r-<report id>/evidence/home/desktop/screenshot?mode=slider`. The finding links of 1.x still open the finding.

## Which run is the last one

Tests, Component and Page show the last finished run. They read the newest 10 reports whose folder has a run ID as its name, for example `reports/2026-11-25T10-15-00-000Z-4242-1a2b3c4/`, in the order of that ID (R10.60). `after` names its report so. A report that `diff --output` wrote under your own name, for example `reports/my-check`, is in Runs but not in Tests, and Tests goes on to show an older report.

## Live

`serve REPORT --live` starts one local proxy for each local side. Read the known risks in [Live proxy](usage.md#live-proxy) first. The trial of `2.0.0-rc.1` on one local site showed two effects:

- The browser console showed two `postMessage` warnings on each load. The frames and the scroll worked. The cause is not known, and the example site of this repository does not show the warnings.
- With synchronous scroll, the two pages can stand at different places until their images load. The viewer sends the position as a share of the page height, and the height grows with each image.
