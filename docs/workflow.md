# Project workflow, store and history

The commands `run`, `before`, `after`, `report` and `history`, the folder that holds their output, and how to share or remove it.

## Scoped project workflow

The package owns command routing, selections, baselines, and local history.
A project keeps configuration, trusted behavior contracts, and command aliases.
These commands are opt-in. Low-level capture and diff remain available.

```sh
test-kit run --target home --suite content --checks heading-outline,empty-alt
test-kit run --path /example --suite visual --viewport mobile
test-kit run --target home --selector '#header' --viewport mobile
test-kit run --target home --suite behavior --contracts navigation
test-kit before --target home --suite visual
test-kit after --target home --suite visual
test-kit report
test-kit history
test-kit perf --side local --ddev --path /example --runs 3
```

Use `--ddev` to discover the current DDEV loopback HTTP origin. With `--ddev` the
origin in the configuration is not used. The loopback origin from `ddev describe`
replaces it. So the side may name an `https://*.ddev.site` origin in the
configuration. A page that redirects away from the discovered origin (for
example a canonical redirect that drops the port) fails with
`DDEV_REDIRECT_LEFT_ORIGIN`, which names the target origin. Capture such pages
without `--ddev`. Run the browser
on the host. Install dependencies and build inside DDEV. Flush Mutagen before
capture when the project uses it. `--side` defaults to `local`.

`--store PATH` selects a stable directory relative to the config file (default `test-kit`). An absolute path or a path with `..` fails.
It holds runs, reports, baseline state and the store viewer. A new store ignores itself in Git.
A selection has its own baseline. A partial capture cannot replace it.
`after` may select a subset of a baseline: fewer targets or fewer viewports.
For example `before --target gallery`, then `after --target gallery --viewport desktop`.
`after` then compares only the selected cells. A cell that the baseline does not hold
stays an error. With `targetSource`, only fewer viewports work: select the same components.
A baseline made before 1.4.0 serves only its own selection: run `before` once more.
A standalone run records one capture. It does not invent a comparison verdict.
`history` without a flag serves a plain list of all stored runs and reports. The screens Runs and Tests need [the store viewer](#the-store-viewer). No automatic
retention or deletion is enabled.

Content checks use `id`, `title`, `applies`, and `check`. They read stored content.
Select them with `checks` in config or `--checks`. Browser behavior contracts
use `name`, `detect`, and `run`. Select them with `behavior.enabled` or
`--contracts`. Omit `behavior.enabled` to retain existing selection. An explicit
empty list selects no behavior contract. Unknown and duplicate names fail.
A skipped contract or empty selection is not evidence of a passed assertion.
Use `--checks none` or `--contracts none` to disable that group for one run.
`run --artifacts LIST` captures that list for one run and leaves the config as
it is, for example `run --target home --artifacts content --checks expect-text`.
It replaces the list of the suite, so do not combine it with `--suite` or
`--selector`. `before` and `after` take no `--artifacts`: a baseline and its
comparison use the same list, from the config or the suite.
Component selector capture supports visual evidence and content. The content
of a selector target is the first match of each selector, so `expectText` and
the content checks read the component, not the whole page.

## Static export

The package writes data to disk. A static viewer reads it. The Node server (`report`, `history` without a flag) is a convenience, not a requirement (ADR 0005).

Export a comparison or the stored history without starting a Node server:

```sh
test-kit report --export test-kit/export/pair-001
test-kit report --run RUN_ID --export test-kit/export/pair-002
test-kit history --export history-001
```

A report export may be inside the store. A history export must be outside it, else the command fails.

Output paths are relative to the project config directory. The destination must
not exist. Exports contain the viewer and only allowed evidence. History uses
relative links to saved report viewers and standalone feedback pages.
A static host can mount the directory at `/` or at a nested URL prefix.
No hosting, authentication, retention, or deletion is configured by this command.
Add an export directory outside the store to `.gitignore`: only the store ignores itself.

An export holds captured pages as images and inert text files. Never deploy it, wherever it is.

Raw page HTML and Lighthouse HTML use generated text filenames. They cannot
execute as HTML under normal static MIME handling. Open a downloaded Lighthouse
report locally if you need its interactive native interface. Exported evidence
links point to the safe text copies. The source evidence stays unchanged.

## The store viewer

The workflow commands `run`, `before`, `after`, `report` and project `perf` refresh a static viewer at the store root. So do `capture`, `import` and plain `perf`, when they write the default store. `diff` does so only when it writes the default store and its `--output` is a folder directly in `reports/` of that store (#566). `run`, `before`, `after` and `capture` refresh it once more at the start, so the index lists the running run (R10.24). No flag is needed (R10.16, #312). The store then holds `index.html`, `app.js`, `style.css`, `favicon.svg` and `index.json` beside `runs/` and `reports/`. Serve the store from any static server and open it:

```sh
cd test-kit && python3 -m http.server --bind 127.0.0.1 8090
```

The viewer reads `runs/<id>/run.json` and `reports/<id>/report.json` in place. It copies nothing. Each file is written as a temp file plus a rename, so there is no folder swap and no lock folder. Deleting the store loses the viewer. The next command writes it again.

Each command writes the viewer of its own version. When an older version runs on the same store, its viewer replaces the new one, and a 1.x viewer does not open a report of version 4. The next command of the new version repairs it. Use one version for one store.

 The first refresh writes a marker `.test-kit-viewer`. A store that holds a viewer file name (`index.html`, `app.js`, `style.css`, `favicon.svg`, `index.json`) and no marker is left untouched, and the refresh prints a warning. The guarantee covers files that exist when a refresh checks the store; the store belongs to test-kit, so do not write your own files into it, except under `inputs/`.

A report whose evidence holds raw HTML (a Lighthouse report) is listed without a path, with a warning. A static server would send that file as active content. Use `history --publish DIR`, which makes inert copies. A failed refresh is a warning and never changes the exit code. The store holds page captures. Keep it out of deploys, and do not expose it on a public server. rsync does not read `.gitignore`, so add the store to the rsync exclude list. When the store is under the web root (for example a theme folder that is the web root), also deny it in the web server. The viewer guards only report links. A run can hold raw HTML (the Lighthouse `<base>.html` from `perf`), and a static server sends it as active content from the viewer's origin. Use the viewer on a local site only. Never deploy the store. The store is web-reachable when the theme folder is under the local document root. It holds page captures and, while a command runs, a 0600 copy of the configuration.

## Remove old runs

`history --prune` removes old runs on request (R12.5, #161). Nothing deletes runs automatically. Without `--yes` the command lists what it would remove and removes nothing.

```sh
test-kit history --prune                 # list: the 20 newest runs of each side stay
test-kit history --prune --keep 5        # list: the 5 newest runs of each side stay
test-kit history --prune --keep 5 --yes  # remove the rest
test-kit history --prune --reports --keep 3        # list: also the 3 newest reports of each pair of sides stay
test-kit history --prune --reports --keep 3 --yes  # remove the old reports, then the runs only they named
```

The command orders runs by the time in their `run.json`, not by file time. A run stays when a report names it (A or B of a pair, a single-run subject, a run in the report run list), when the workflow state holds it as a baseline, or when its time or side is unreadable. The store index does not protect a run. The command does not read a published `index.json`: a published directory holds its own copies. It works only on a store with the `.test-kit-viewer` marker and the folder `reports/`, which the first `after` creates, refuses links in the store path and in `runs/`, and removes only `runs/<id>/` (and, with `--reports`, `reports/<id>/`). It stops at the first failed removal and leaves the later runs. Stdout is one JSON line with `removed`, `failed`, `kept` and `skipped`. After a removal it refreshes the store viewer.

With `--reports` the command first removes old reports (#392). A group is the pair kind with the sides of run A and run B (for example `reference → styleguide`), or the kind and the side of a single-run report. The newest `--keep` reports of each group stay, ordered by the time in `report.json`. A report whose pair has a known difference in the configuration stays, and so does the latest report of the workflow (`test-kit report` opens it). Then the runs that only removed reports named are free for the normal run rules. The JSON line adds `reports` with the same fields.

## Attach a finding to a task

`bundle` writes the evidence of one finding to a new directory, so a person or an agent can attach it to an issue or a task (R11.10, #149). It uploads nothing.

```sh
test-kit bundle test-kit/reports/<run>/report.json                                  # list the findings and their ids
test-kit bundle test-kit/reports/<run>/report.json --finding home-desktop --output bundles   # write one bundle
```

`bundles/home-desktop/` then holds `finding.json` for an agent, `finding.md` as the task text, and for a screenshot `a.png`, `b.png` and `diff.png`, cut around the changed regions. A bundle of a client project is client data: attach it only in a private task tool.

## Attach server facts to a run

`note` attaches facts that do not come from a page to a stored run: versions before and after an update, database updates, the error-log high-water mark, a backup point (R12.7, #381). The facts are one JSON object of at most 256 KiB, with no schema.

```sh
test-kit note 2026-11-17T08-00-00-000Z-4242-abc1234 --file facts.json   # add a note
test-kit note 2026-11-17T08-00-00-000Z-4242-abc1234                     # list the notes of the run
```

The command writes `runs/<id>/notes/001.json`, then `002.json`, and changes no other file of the run. A note never changes a verdict. `history --publish` does not copy notes, and `history --prune` removes them with their run. Do not put credentials in a note. The viewer does not show notes yet.

## Publish a stable directory

`history --publish DIR` refreshes one stable directory in place (R10.12, R10.13, ADR 0005). It is opt-in. `DIR` has no default and no config key. It comes from the flag and is relative to the config directory.

```sh
test-kit history --publish site
```

`DIR` holds a marker `.test-kit-publish`, an `index.json`, one shared viewer copy, `runs/<id>/run.json` and `reports/<id>/` with `report.json` and allowed evidence. The command copies no run artifact. A store entry that is unreadable, or a report whose evidence is missing or too large or that fails validation, appears in `index.json` with `path` `null`. The command prints a warning and exits 0 for the report case. Any other report error (for example a corrupt sidecar, or a sidecar that escapes the report root) stops the refresh and names the report. Fix or remove that report, then run the command again. The history store must exist; a missing `--store` path is refused before any write.

The command refuses these `DIR` values before it writes anything: a missing or non-directory history store, a path in, equal to or above the history store, the root, the home directory, the working directory or a parent of it, a mount point, a symbolic link, a file, a non-empty directory without the marker, and a marked directory with a foreign entry. It cannot combine with `--export` or `--port`.

Beside `DIR` the command makes three siblings: `DIR.test-kit-lock`, `DIR.test-kit-new` and `DIR.test-kit-old`. Add all three to `.gitignore`. After a crash, the next run refuses to start. It prints the paths and the one-line action from the recovery table in R10.12 and deletes nothing. The refresh is not atomic: a reader can see a missing `DIR` for a short time between two renames. Put server rules such as `.htaccess` outside `DIR`.

On success the command writes `test-kit: published to <absolute dir>; the directory contains captured pages.` to stderr. `run.json` holds the run `settings`, so the directory publishes them. The package never uploads or exposes `DIR`. The project decides what its web server does and who can read it.

The viewer in `DIR` reads `index.json` with `fetch`. A browser blocks that on a `file://` URL. Open `DIR` through any static web host, for example `python3 -m http.server --bind 127.0.0.1` in `DIR`. The directory contains captured pages, so keep it local unless the project decides to share it.

See [static export requirements](https://github.com/parisek/test-kit/issues/86).
