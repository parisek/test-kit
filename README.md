# test-kit

`@parisek/test-kit` compares two runs of a local or remote side. A project supplies its
sides, target paths, viewports, and settle settings. Capture records evidence.
Compare reads stored runs. The viewer and JSON summary use the same classifier.

Version 0.2 supports screenshots and opt-in HTML, HTTP status, stored content
checks, project behavior contracts and local Lighthouse measurements.
No content checks run by default. Legacy command and lint migration remain open.
The Node engine belongs here. PHP and Twig lint belong to
[`lint-kit`](https://github.com/parisek/lint-kit).

## Install

Use Node 22.19 or later. Install from an exact git tag, not the npm registry.
Run installation in the project theme directory. DDEV projects may use
`ddev npm install` there. Run Chromium capture on the host against the DDEV URL.

```sh
npm install -D git+https://github.com/parisek/test-kit.git#v0.3.0
npm install -D @playwright/test
npx playwright install chromium
```

One consumer project saw this once, with npm 11.19 and 11.20. `package-lock.json` held a `git+ssh://git@github.com/...` URL for this dependency. The spec was `git+https`. This is npm behaviour, not a choice of this package. A project whose rules require HTTPS can set the `resolved` scheme to `git+https://github.com/parisek/test-kit.git#<commit>` by hand. Then install with `npm ci`. Verified once on one consumer project on 2026-10-19: `GIT_SSH_COMMAND=false npm ci` in a clean cache installs and leaves the lockfile unchanged, and `npm ls` shows the https URL. `npm ci`, `npm ls` and `npx test-kit --version` leave the scheme alone. `npm install` and `npm install --package-lock-only` write `git+ssh://` back (measured on a copy). A DDEV `post-start` hook that runs `npm install` rewrites it on every `ddev start` (measured on one consumer project on 2026-11-05). The fix is on the project side: run `npm ci` in that hook, or skip the install when `node_modules` already matches the lockfile. Run `git diff package-lock.json` before every commit.

## Configure

Save `test-kit.config.json` in the theme directory. Use the local project origin.
Runs go to `test-kit/runs/` by default. The store `test-kit/` is the one folder of test-kit output. Deleting it drops all runs, reports and the viewer. The next command recreates the folder and the viewer. Run `before` again before the next `after`. The default store `test-kit/` and any explicit `--store` get a `.gitignore` with `*` when they lack one. A project that already has an unrelated `test-kit/` folder must rename it, or pass `--store`, before it upgrades. Otherwise new files there become ignored by Git. Git-ignored is not deploy-excluded: the store holds page captures, so exclude `test-kit/` from every deploy (for example an rsync exclude). Set `runsRoot` to use another path.

The folder `test-kit/inputs/` is for your own files: crops of screenshots, and the images of a `files` design side (set its `root` to `test-kit/inputs/design`). test-kit never writes, moves or deletes anything there, and the store viewer does not list it. The store `.gitignore` covers it. A `runsRoot`, `--store`, `--export`, `--publish` or `diff --output` path inside it is refused (R12.6).

Up to 1.1 the default store was `.test-kit/`. A command that finds one beside the configuration prints one line on stderr. Delete it by hand. test-kit never reads, moves or deletes it.

An explicit `--store` keeps the old store for `run`, `before`, `after`, `report`, `history` and project `perf` (`--store .test-kit`). An explicit `runsRoot` keeps working for `capture`, `import`, `diff` and plain `perf`. A project that keeps the old store with `--store .test-kit` must also set `"runsRoot": ".test-kit/runs"` in its configuration. Without it, `capture`, `diff` and plain `perf` use `test-kit/runs` and the stores split. Replace `.test-kit/` with `test-kit/` in the project `.gitignore` and in any deploy or rsync exclude list.

```json
{
  "schemaVersion": 1,
  "sides": {
    "local": {
      "origin": "http://localhost:8080",
      "settle": {"waitMs": 0, "selectors": [], "disableMotion": true, "masks": []}
    }
  },
  "targets": [{"id": "home", "kind": "page", "title": "Home", "path": "/"}],
  "viewports": [{"id": "desktop", "width": 1280, "height": 800}],
  "artifacts": ["screenshot"],
  "checks": []
}
```

A target that answers an error on purpose, for example a missing page, may set `"expectStatus": 404`. That status then reads `ok`, so the report verdict is not `availability-problems`. Any other error status still reads `http-error`. The key enters no hash, so a baseline stays valid (R8.17).

A target may also name text that its page must contain: `"expectText": ["component-page-header-home"]`. Select the check `expect-text` (it needs the `content` artifact). It reports each string that the stored DOM of the page lacks, so a cached error page or a language fallback that answers 200 shows. The match is exact and case-sensitive, and it may name markup, for example `id="wpforms-form-125"`. The key enters no hash (R7.8). `checks` applies to every target, so a target without `expectText` gets an `unknown` finding, and the run or report reads `incomplete`. Give each target its own `expectText`, or select the check in a separate configuration for the targets that have one. `run` checks the strings too.

Machine readability (R6.53 to R6.56): `"checks": ["machine-readability"]` (or `--checks machine-readability`) selects eight checks that read the server response, what a crawler or a client without JavaScript gets: `meta-description`, `canonical`, `robots-noindex`, `json-ld`, `landmarks`, `button-link`, `control-label` and `text-without-js`. They need the `html` artifact as well as `content`. An error page or a body that is not HTML makes them incomplete, never passed. `robots-noindex` reads the HTML only; it cannot see the header `X-Robots-Tag`.

Recipe: a tag manager. The Google Tag Manager snippet inserts a script element with the address `https://www.googletagmanager.com/gtm.js?id=GTM-…` into the page. The element stays in the stored DOM also when a remote capture drops the request (R3.3). So `"expectText": ["gtm.js?id=GTM-EXAMPLE"]` proves that the page holds the container ID and tries to load the tag manager. Do not include the rest of the query: the browser writes `&` as `&amp;` in the stored DOM. The check cannot prove that the tag manager loaded, because a remote capture never sends the request. On a local side, set `"thirdParty": "drop"` (R3.10). Without it, the request to the tag manager fails the capture, and the check has no stored DOM to read. A setup that inserts the snippet only after consent shows no element before consent (#379).

## Compare

Capture before and after a change. The capture command prints each run ID.
Use those IDs in the comparison command. Use an empty output directory.

```sh
npx test-kit capture --config test-kit.config.json --side local --label before
npx test-kit capture --config test-kit.config.json --side local --label after
npx test-kit diff <run-a> <run-b> --output tests/visual/report
npx test-kit summary tests/visual/report/report.json --filter all --max-targets 20
npx test-kit serve tests/visual/report/report.json
```

`<run-a>` and `<run-b>` are run IDs: the directory names under `runsRoot`, for example `2026-11-25T10-15-00-000Z-4242-1a2b3c4`. `capture` prints the ID of its run as `id` on stdout. A path in place of an ID fails with a message that says so.

The server prints its loopback URL. Stop it after review. A failed capture is
incomplete evidence. An HTTP error remains visible even when screenshots match.
An unknown noise floor is explicit. A pixel ratio is a compass, not a verdict.
Client captures and project configuration stay local.


## Compare two paths of one site

`targets[].paths` gives a target a different path on each side. `path` holds
for every side. `paths` overrides `path` for the sides that it names. A side that
`paths` does not name uses `path`. Use `paths` to compare a
source with its output, for example a styleguide page with the CMS page built
from it, or an old URL with a new one. Two sides may share one origin.

```json
{
  "sides": {
    "styleguide": {"origin": "https://example-site.ddev.site", "role": "reference"},
    "cms": {"origin": "https://example-site.ddev.site"}
  },
  "targets": [{"id": "home", "kind": "page", "paths": {"styleguide": "/styleguide/render/page/home?canvas", "cms": "/"}}]
}
```

```sh
npx test-kit before --side styleguide
npx test-kit after --side cms
```

One configuration holds both sides. The side with `"role": "reference"` first and
the local side second give the pair kind `convergence`. Here the styleguide is
side A, the reference that the CMS must reach. The pair kinds of the
specification (section 3) show the styleguide as side B, after a reference site.
In both cases side A is the reference. Without `role`, two
different local sides give `adhoc`. A path of `null` skips the target on that
side (see "Skip a target on one side").

## Compare a deployed site

A side may be a deployed site. Set `remote: true` on it. Its origin may be any
HTTP or HTTPS origin without credentials or a path. The default stays local.

```json
{
  "sides": {
    "local": {"origin": "http://localhost:8080"},
    "production": {"origin": "https://www.example.com", "remote": true}
  }
}
```

```sh
npx test-kit capture --config test-kit.config.json --side production --label before
npx test-kit capture --config test-kit.config.json --side local --label after
npx test-kit diff <production-run> <local-run> --kind migration --output tests/visual/report
```

The scoped workflow does the same with one baseline and one change:

```sh
npx test-kit before --side production
npx test-kit after --side local
```

The report has kind `migration`. A remote side first and a local side second give
`migration`. The same local side twice gives `update`. The same remote side twice
gives `deploy`. A side with `"role": "reference"` first and a local side second
give `convergence`, for example a static reference served locally against the styleguide.
Any other pair of different sides gives `adhoc`. A second `before`
with another side replaces the first baseline. A baseline made before 1.2 needs
`before` again.

A remote capture is read-only. It sends GET and HEAD requests to its own origin.
It aborts frames and subresources of other origins, such as a tag manager, and
keeps the capture. It fails the capture on a redirect, popup or top-level
navigation to another origin, and on any method other than GET and HEAD, to any origin. It does not send
cookies or credentials. A remote side verifies TLS certificates. A local side ignores certificate errors for self-signed DDEV certificates. `perf` and `--ddev` refuse a remote side. Use the same
`settle` recipe on both sides, or the comparison reports incompatible settings.

A site firewall can block the default User-Agent of headless Chromium, which
contains `HeadlessChrome`. The capture then records a 403. A remote side may set
`userAgent` to an honest name, for example a browser User-Agent that ends in
`test-kit/1.0`. Do not use it to hide the tool. Every request of that side sends
it. A local side refuses the key. The run settings record the value, but it does
not enter the capture settings hash, so the pair stays comparable. A site can
serve different markup for a different User-Agent. A migration pair then
compares two User-Agents, so read a finding with that in mind.

```json
"production": {"origin": "https://www.example.com", "remote": true,
  "userAgent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36 test-kit/1.0"}
```

A CDN can run JavaScript bot detection on every page. Cloudflare sends a `POST`
to `/cdn-cgi/challenge-platform/` on the site origin, and the capture fails on it.
A remote side may set `"challenge": "cloudflare"`. The capture then lets that
`POST` through, and only that kind: a fetch, XHR or beacon to a path below it with plain
characters, never a navigation or a form. Set the key only for a site behind
Cloudflare. The CDN edge answers it, not the site. Every
other non-read request still fails the capture, and so does a redirect of the allowed `POST`. An interstitial challenge page,
a 403 with `cf-mitigated: challenge`, still fails. A local side refuses the key.

A remote run stops at the first sign that the edge challenges or limits it: a
`cf-mitigated` header on any response of the origin, or a 403 or 429 on the page.
That capture fails with `REMOTE_EDGE_STOP`. The rest of the run fails with
`RUN_STOPPED` and sends no request, so a challenge does not grow into a ban.

A remote side aborts a request to another origin (a local side blocks it). A web font from a font host is such a
request, and the page then renders in the fallback font. `run.json` records the aborted
requests per resource type and origin (no path or query), and `summary` and the viewer
warn when a `font` or `stylesheet` request was aborted. To load the font, name its origin:

```json
"production": {"origin": "https://www.example.com", "remote": true,
  "allowOrigins": [{"origin": "https://use.example-site.net", "types": ["stylesheet", "font"]}]}
```

The capture then reads that exact HTTPS origin with GET and HEAD for the named types
(`stylesheet`, `font`). Name a font host that loads CSS from one origin and fonts from another
with one entry for each origin. It never uses the list for a navigation, and a redirect from
an allowed origin to an origin that is not named fails the capture. The capture verifies the
certificate of a named origin. A local side may set the same key, so a local side can load a
web font from a named third-party origin. A failed request to a named origin, or an HTTP error answer such as a 404 for a font file, fails the capture. A request to a named origin sends its URL and headers, including the `Referer` of the page, to that origin. The list is part of the capture settings hash. A pair
with a list on one side only is incompatible, and the diagnostic names `allowOrigins`.

A page can embed content from another origin, for example a video frame. A local side fails the capture
on such a request, and a remote side aborts it and keeps the capture. To give both sides the same rule,
set `thirdParty` on both sides (R3.10):

```json
"production": {"origin": "https://www.example.com", "remote": true, "thirdParty": "drop"},
"local": {"origin": "http://localhost:8080", "thirdParty": "drop"}
```

`"drop"` aborts a GET or HEAD request for a frame or subresource of another origin and keeps the capture.
A local side sends nothing to that origin, unless `allowOrigins` names it. On a local side the key applies to a non-local origin only: a request to another loopback or DDEV host (`localhost`, `127.x.x.x`, `*.ddev.site`) stays allowed, with any port. `"block"` fails the capture, with the error that names the
request. Without the key, a local side blocks and a remote side drops. A top-level navigation to another
origin, a redirect that leaves the permitted origins and every other method still fail the capture. The
value is part of the capture settings hash, so set the same value on both sides. The template sets `"thirdParty": "drop"` on its one side. A project that adds a second side sets the same value there. A pair with different
values is incompatible, and the diagnostic names `thirdParty`. Each dropped request appears in the
`dropped` record of the capture, on a local and on a remote side.

Other aborted requests are not evidence. A page that needs such a request to render
differs from the same page with it, so read an `unexplained` finding with that in mind.

## Lazy images and reveal

An image with `loading="lazy"` below the first screen stays grey in a full-page capture, because the page never scrolls to it. Set `settle.lazyImages` to `true`. The capture then scrolls the page once, loads every lazy image and scrolls back. `settle.reveal` clicks, hovers or focuses named elements before the capture. Both keys are off by default.

Set the same `settle` on both sides. The recipe enters the settings hash. A pair where one side has `lazyImages` and the other has not is `incompatible`, and the other side needs a new capture. The row diagnostic names the setting and both values, for example `settle.lazyImages (A: false, B: true)`. `templates/test-kit.config.json` shows two sides with one `settle` recipe.

```json
"settle": {"waitMs": 0, "selectors": [], "disableMotion": true, "masks": [], "lazyImages": true}
```

Set `lazyImages` only where the page has native lazy images (`loading="lazy"`). A target can set it in `target.settle` (R5.8), so the other targets keep their capture. The sweep scrolls the page vertically. An image that a script loads only when a horizontal strip (a carousel) scrolls stays unloaded. A page that grows during the sweep fails the capture, and the message names both heights, for example `Lazy-image page grows during settlement (3120 px to 3480 px).` A page that loads more content when it scrolls (an infinite list) grows in this way.

Some headers return to their top state on their own time, for example by a debounced scroll listener. The sweep restores the scroll, but the screenshot then shows the scrolled header. Set `settle.afterSweep` to a list of at most 20 selectors that name the top state, for example `["header:not(.scrolled)"]`. After the restore, the capture waits until each selector matches a visible element, then for fonts and two animation frames. The key needs `lazyImages: true`. A selector that stays hidden fails the capture and the message names it. The key is off by default (R5.15).

## Masks

`settle.masks` paints a box over each match of each selector before the screenshot. Mask the media element (`#hero video`), not a container that holds the content (`#hero`). A mask on a container hides the text and the buttons too, and the diff is then 0 % for a reason that is not a match. When the masks cover at least 95 % of the captured area, the capture stores the warning `MASK_COVERS_TARGET` and the command prints one stderr line (R5.18). The capture does not change.

`settle.hide` hides each match of each selector in the screenshot only, with `visibility: hidden` (R5.21). Use it for an element that no visitor sees but that an element screenshot paints, for example an element with `position: fixed`, such as a skip link, over a component taller than the viewport. A mask would paint a box there, so the region would still differ. A hidden element keeps its space. A descendant that sets `visibility: visible` itself still paints, so name it too. An inline `visibility: visible !important` also wins over `hide`. A selector must not hold `{`, `}`, `;`, `@`, `/*` or `*/`, must close each bracket, parenthesis and quote, and must not end with a backslash. A selector with no match hides nothing. The key is off by default, and a change of `hide` makes only that target `incompatible`.

## Sticky and fixed headers

The lazy-image sweep scrolls the page, so a header that changes its state on scroll can keep the scrolled state in the screenshot. Use `settle.afterSweep` (above) when the header returns to its top state on its own time, and `settle.pin` when it stays fixed or sticky.

A `position: sticky` or `position: fixed` header can show again, lower in a full-page screenshot, when the page scrolls before the capture. Two captures of one page then differ in a band as tall as the header. Set `settle.pin` to a list of at most 20 selectors, for example `["header.site-header"]`. For the capture only, each match gets `position: static`. The key is off by default and sends no request, so it works on a `remote` side.

A `fixed` header takes no space in the flow, so the content below it moves down by the header height. Set the same `pin` on both sides. A selector with no match fails the capture of that target. A change of `pin` makes only that target `incompatible`.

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

`--store PATH` selects a stable directory relative to the config file (default `test-kit`).
It holds runs, reports, baseline state and the store viewer. A new store ignores itself in Git.
A selection has its own baseline. A partial capture cannot replace it.
`after` may select a subset of a baseline: fewer targets or fewer viewports.
For example `before --target gallery`, then `after --target gallery --viewport desktop`.
`after` then compares only the selected cells. A cell that the baseline does not hold
stays an error. With `targetSource`, only fewer viewports work: select the same components.
A baseline made before 1.4.0 serves only its own selection: run `before` once more.
A standalone run records one capture. It does not invent a comparison verdict.
History lists all stored evidence and opens existing A/B reports. No automatic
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

### Skip a target on one side

A target may set a path of `null` for one side, for example
`"paths": { "local": "/new-page", "production": null }` for a page that does not
exist on production yet. Capture of that side skips the target and records it
as outside its selection. A pair with that side skips the target and counts it
in `meta.skipped`. A target needs a path on at least one browser side.

### Selectors with more than one match

A `selector` target captures the first match of each selector in document
order. When a selector matches more than one element, the capture stores the
warning `SELECTOR_MULTIPLE_MATCHES` with the highest match count, and the
command prints one stderr line (R5.17). The capture does not change. To pick
another match, write it in the selector so that it matches one element.
`.cards > .card:nth-child(3)` (the third child of one `.cards` element) works
in the capture and in the `layout` artifact. `:nth-child()` counts siblings,
not matches, so check that the selector now matches one element: the warning
goes away. `.card >> nth=2` (Playwright) takes the third match in the whole
document, counted from 0. It works only in the capture, because the `layout`
artifact reads plain CSS.

A CSS selector list (`".a, .b"`) is one selector. It matches the elements of
both parts, and the capture takes the first of them in document order. So a
list pairs elements with other markup on two sides only when each side holds
one of the parts. When one side holds both parts, the capture takes the part
that comes first, and the warning shows it.

### Recipe: the consent bar

`templates/contracts/consent-bar.contract.js` is a sample project contract
(#380). Copy it into the behavior `source` directory and select
`consent-bar`. It checks that the bar renders (its element has a visible
box) and that the first layer offers refusal: a reject control, a refusal
sentence or a refusal control in the description. With
`createConsentBar({ clickRefusal: true })` it also clicks the refusal and
checks that the choice cookie holds the necessary categories and no other. Use the
click on a local side only. The defaults fit the markup of CookieConsent v3
(`#cc-main .cm`). test-kit did not verify them against a release of that
library, so check them against your page. Two traps: a selector without a
box of its own (`#cc-main` instead of `#cc-main .cm`) reads as not visible,
and a bar library that hides from bots shows no bar to an automated browser.
When the page has no bar element and the browser reports
`navigator.webdriver`, the failure message names it. It does not hide the tool.
Keep one instance for each page. The contracts run in turn on the same
page, so an instance that clicks the refusal hides the bar from the next
one. `clickRefusal: true` also checks the render and the refusal, so it
replaces the plain instance on a local side. Contract names in a project
are unique: an instance needs its own `name` when the source folder holds
more than one.
The copy always exports the plain `consentBar`. When a second file in the
source folder imports `createConsentBar` from it, list only the wanted
instance in `behavior.enabled`. Without that list, every contract runs.
The contract runs only for the contract projects `desktop-1280` and
`mobile-390`. Map the viewport IDs of the project to them with
`behavior.projects`, or pass `projects` to `createConsentBar`. Otherwise the
contract is skipped.
The sample is a copy that the project owns (R13.41). It is not the
versioned `cookieconsent` pack of R13.42 and detects no library version.

## Static export

Static export requires v0.4.0 or newer.

The package writes data to disk. A static viewer reads it. The Node server (`report`, `history` without a flag) is a convenience, not a requirement (ADR 0005).

Export a comparison or the stored history without starting a Node server:

```sh
test-kit report --export test-kit/export/pair-001
test-kit report --run RUN_ID --export test-kit/export/pair-002
test-kit history --export test-kit/export/history-001
```

Output paths are relative to the project config directory. The destination must
not exist. Exports contain the viewer and only allowed evidence. History uses
relative links to saved report viewers and standalone feedback pages.
A static host can mount the directory at `/` or at a nested URL prefix.
No hosting, authentication, retention, or deletion is configured by this command.
Ignore the export directory in the consuming project.

The exports under `test-kit/export/` hold HTML evidence. A local static server serves it as active content. Open the exports only on a local site. Never deploy the folder.

Raw page HTML and Lighthouse HTML use generated text filenames. They cannot
execute as HTML under normal static MIME handling. Open a downloaded Lighthouse
report locally if you need its interactive native interface. Exported evidence
links point to the safe text copies. The source evidence stays unchanged.

### The store viewer

The workflow commands `run`, `before`, `after`, `report` and project `perf` refresh a static viewer at the store root. So do `capture`, `import` and plain `perf`, when they write the default store. `diff` does so only when it writes the default store and its `--output` is a folder directly in `reports/` of that store (#566). `run`, `before`, `after` and `capture` refresh it once more at the start, so the index lists the running run (R10.24). No flag is needed (R10.16, #312). The store then holds `index.html`, `app.js`, `style.css`, `favicon.svg` and `index.json` beside `runs/` and `reports/`. Serve the store from any static server and open it:

```sh
cd test-kit && python3 -m http.server --bind 127.0.0.1 8080
```

The viewer reads `runs/<id>/run.json` and `reports/<id>/report.json` in place. It copies nothing. Each file is written as a temp file plus a rename, so there is no folder swap and no lock folder. Deleting the store loses the viewer. The next command writes it again. The first refresh writes a marker `.test-kit-viewer`. A store that holds a viewer file name (`index.html`, `app.js`, `style.css`, `favicon.svg`, `index.json`) and no marker is left untouched, and the refresh prints a warning. The guarantee covers files that exist when a refresh checks the store; the store belongs to test-kit, so do not write your own files into it, except under `inputs/`.

A report whose evidence holds raw HTML (a Lighthouse report) is listed without a path, with a warning. A static server would send that file as active content. Use `history --publish DIR`, which makes inert copies. A failed refresh is a warning and never changes the exit code. The store holds page captures. Keep it out of deploys, and do not expose it on a public server. rsync does not read `.gitignore`, so add the store to the rsync exclude list. When the store is under the web root (for example a theme folder that is the web root), also deny it in the web server. The viewer guards only report links. A run can hold raw HTML (the Lighthouse `<base>.html` from `perf`), and a static server sends it as active content from the viewer's origin. Use the viewer on a local site only. Never deploy the store. The store is web-reachable when the theme folder is under the local document root. It holds page captures and, while a command runs, a 0600 copy of the configuration.

### Remove old runs

`history --prune` removes old runs on request (R12.5, #161). Nothing deletes runs automatically. Without `--yes` the command lists what it would remove and removes nothing.

```sh
test-kit history --prune                 # list: the 20 newest runs of each side stay
test-kit history --prune --keep 5        # list: the 5 newest runs of each side stay
test-kit history --prune --keep 5 --yes  # remove the rest
test-kit history --prune --reports --keep 3        # list: also the 3 newest reports of each pair of sides stay
test-kit history --prune --reports --keep 3 --yes  # remove the old reports, then the runs only they named
```

The command orders runs by the time in their `run.json`, not by file time. A run stays when a report names it (A or B of a pair, a single-run subject, a run in the report run list), when the workflow state holds it as a baseline, or when its time or side is unreadable. The store index does not protect a run. The command does not read a published `index.json`: a published directory holds its own copies. It works only on a store with the `.test-kit-viewer` marker, refuses links in the store path and in `runs/`, and removes only `runs/<id>/` (and, with `--reports`, `reports/<id>/`). It stops at the first failed removal and leaves the later runs. Stdout is one JSON line with `removed`, `failed`, `kept` and `skipped`. After a removal it refreshes the store viewer.

With `--reports` the command first removes old reports (#392). A group is the pair kind with the sides of run A and run B (for example `reference → styleguide`), or the kind and the side of a single-run report. The newest `--keep` reports of each group stay, ordered by the time in `report.json`. A report whose pair has a known difference in the configuration stays, and so does the latest report of the workflow (`test-kit report` opens it). Then the runs that only removed reports named are free for the normal run rules. The JSON line adds `reports` with the same fields.

### Attach a finding to a task

`bundle` writes the evidence of one finding to a new directory, so a person or an agent can attach it to an issue or a task (R11.10, #149). It uploads nothing.

```sh
test-kit bundle test-kit/reports/<run>/report.json                                  # list the findings and their ids
test-kit bundle test-kit/reports/<run>/report.json --finding home-desktop --output bundles   # write one bundle
```

`bundles/home-desktop/` then holds `finding.json` for an agent, `finding.md` as the task text, and for a screenshot `a.png`, `b.png` and `diff.png`, cut around the changed regions. A bundle of a client project is client data: attach it only in a private task tool.

### Attach server facts to a run

`note` attaches facts that do not come from a page to a stored run: versions before and after an update, database updates, the error-log high-water mark, a backup point (R12.7, #381). The facts are one JSON object of at most 256 KiB, with no schema.

```sh
test-kit note 2026-11-17T08-00-00-000Z-4242-abc1234 --file facts.json   # add a note
test-kit note 2026-11-17T08-00-00-000Z-4242-abc1234                     # list the notes of the run
```

The command writes `runs/<id>/notes/001.json`, then `002.json`, and changes no other file of the run. A note never changes a verdict. `history --publish` does not copy notes, and `history --prune` removes them with their run. Do not put credentials in a note. The viewer does not show notes yet.

### Publish a stable directory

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

## Development

```sh
npm ci
npm test
npm ci --prefix frontend
npm run test:viewer
npm run build:viewer
npm run check:viewer
node bin/cli.js --help
```

- [Specification](docs/specification.md), synchronized with
  [the parent issue](https://github.com/portadesign/tailwind-base/issues/873).
- [Screenshot contracts](docs/contracts.md).
- [Local workflow](docs/usage.md).
- [Release procedure](RELEASING.md).
- [The project seam](docs/seam.md): what the 1.0 release candidate freezes.
- [Upgrade from v0.5.0](docs/upgrade-from-0.5.md).
- [Migration guide for a project that pins an old version](docs/migration-guide-tailwind-base.md).
- [Roadmap](https://github.com/parisek/test-kit/issues/5).
- [Scoped workflow and history](https://github.com/parisek/test-kit/issues/84).

The package uses the MIT licence. Installation needs no build step.
Viewer development uses Node 22.18 or later. See [the frontend guide](frontend/README.md).
The package commits the Vue and Tailwind build. CI verifies it against its source.

HTML and HTTP status are opt-in response artifacts in v0.2.0. Use

```sh
test-kit capture --side local --artifacts screenshot,html,status
test-kit query report.json --target home --viewport desktop --artifact html --max-lines 40
```

The default remains screenshots only. See [response contracts](docs/contracts.md#opt-in-response-artifacts-after-v01).

Try the visual workspace with anonymous local fixtures:

```sh
npx playwright install chromium
npm run demo -- --port 4183
```

Open the printed local URL. The demo captures five targets at desktop and mobile widths.
It includes an unexplained page change, a small component size change, an accepted price change,
an unchanged catalogue, and an HTTP 503 response. The viewer shows originals, overlay,
pixel differences, HTML line changes, and HTTP evidence. All demo data stays in `.test-kit/demo/`.
Stop the server with Ctrl+C. This command is opt-in and does not change a project configuration.
The layout uses the [visual reference](https://claude.ai/artifact/9ahvV58EoBk3ZGr9634w2N)
and the copied company UI contract. It does not copy reference sample data.

The behavior tab runs a local disclosure contract and retains a failed step.
The content tab uses real stored DOM snapshots and enabled checks.
These measured artifacts enter findings, classifications and agent queries.
The basic demo also has simulated Lighthouse prototype panels. Those panels do
not enter measured findings or agent queries. Run `npm run demo:perf` for real
local Lighthouse measurements and original audit reports.

### Stored content checks

Add `content` to `artifacts`. Select checks explicitly in `checks`.
Supported IDs: `heading-outline`, `lang`, `empty-alt`, `empty-title`,
`internal-links`, and `text-difference`. Set `content.expectedLanguage` for
the language check. There are no default checks.

Capture stores bounded, gzip-compressed extracted fields and the settled DOM body locally.
Comparison reads the snapshot. It performs no crawl. Internal links use only
HTTP responses already measured for targets in the same viewport. An unmeasured
link remains unknown. A target with a `selector` stores the content of the
first match of each selector: the DOM body is the `outerHTML` of the matches,
and text, headings, images and links come from the matches. Title and language
stay those of the page. The heading outline of a component needs no `h1` and
starts at its highest heading. A selector without a match records failed evidence.

To rerun checks over stored runs:

```bash
test-kit diff RUN_A RUN_B --output report-title --checks empty-title
test-kit query report-title/report.json --target home --viewport desktop --artifact content --max-lines 10
```

The original run manifests and snapshots stay unchanged (R7.1, R9.6, R12.3).
Nothing removes snapshots automatically (specification section 17, item 4).

### Page to component map

Set `components.classPrefix` (for example `"component-"`) and add `html` to `artifacts`. `diff` and `after` then list, for each page, the components that its server HTML uses. A component is a class token that starts with the prefix; a BEM element or modifier (`__`, `--`) counts for its component. A component that only script adds after the load is not listed. Nothing is built without the key.

```bash
test-kit query report/report.json --components                    # each component and how many pages use it
test-kit query report/report.json --components --component card   # where the component is used
test-kit query report/report.json --components --target home      # the components of one page
```

### Layout records

Add `layout` to `artifacts`, for example `--artifacts screenshot,layout`. It is off by default (R5.1). Declare the parts on a target:

```json
{ "id": "home", "kind": "page", "path": "/", "layout": { "parts": [
  { "id": "title", "selector": "h1" },
  { "id": "card", "selector": ".card", "repeat": true }
] } }
```

After the screenshot, capture reads one record for each part, or for each of the first 50 matches of a `repeat` part: box size, flex and grid layout, padding, type, paint, and the `:root` token of each value when its name fits the property (`--spacing-*` for a gap, `--text-*` for a font size). It stores `layout/<target>/<viewport>.json`. A target without `layout` stores nothing.

`diff` compares the records part by part: 1 px for a length, 0.01 for a line-height ratio, exact for keywords, colours and font families. The same token on both sides is a match. When the two sides name a token differently, map the name of side A to the name of side B in `"layout": { "aliases": { "--space-4": "--spacing-4" } }`. A repeat with another count gives one `count` difference. Each difference is an unexplained finding with the check `layout`.

```bash
test-kit summary report/report.json
test-kit query report/report.json --target home --viewport desktop --artifact layout --max-lines 20
```

The viewer has no layout view yet: the findings show in its findings list. The artifact applies to browser sides and to `claude-design` design sides (R6.14, R6.15, #350). A part may set `selectorBySide` when two sides have other markup. A `claude-design` import reads the records in the artboard, `diff --kind drift` compares two imports, and `record-decision` records `implement` or `report-only` per difference, bound to the design value (R3.12, R9.14). See `docs/usage.md`, "Design revisions and decisions".

### Project behavior contracts

Add `behavior` to `artifacts`. Set `behavior.source` to a project directory.
Each `*.contract.js` exports one contract or several named contracts.
The project owns these files. The package owns the registry and runner.
The source directory contains its local helper imports. A bounded source hash
and the project lockfile bind the exact contract policy.

`behavior.projects` maps viewport IDs to contract project names.
`behavior.emulate` sets media before navigation. Contracts that need other media
record incompatible evidence. Passive artifacts run first. Contract steps run
on the same guarded local page. Remote requests, submissions and WebSockets
remain blocked. Missing contract markers do not prove a pass.

The viewer shows A/B steps, errors, screenshots and event evidence.
With `behavior.trace: true`, traces stay local. The viewer shows the command
to open them. Scoped queries accept `--artifact behavior --max-lines 10`.
The legacy reporter, coverage and old command migration remain separate work
under #25 and #45.

### Local Lighthouse measurements

The package needs Node 22.19 or newer. Lighthouse 13.6 needs the same version
and the optional `lighthouse` peer. The development dependency
is pinned to 13.6.0. Measurement accepts page targets on a local or a remote
side, over HTTP or HTTPS. Component targets fail explicitly.

Speed isolates its requests with host rules (R6.16). Chrome resolves only the
own host and the hosts of `allowOrigins`. Every other host does not resolve.
A loopback proxy that refuses every connection takes each `https` URL outside
the own https origin and `allowOrigins`, so WebRTC TURN over TCP reaches no
other port (R6.18).
A local side must resolve to loopback. A local HTTPS side with a self-signed or
mkcert certificate works: Chrome accepts that one certificate and verifies all
others. A blocked request does not fail the measurement. The run lists it as
`blocked` (resource type, origin, count) in `run.json`, and the viewer shows it
under "Blocked requests" (R6.17). A write method
(POST, PUT, ...) that leaves the browser, a WebSocket or a page that leaves its
origin fails the target. A blocked write does not.
Chrome sends a request before test-kit can read it, so a page that writes on load
reaches the site, or an `allowOrigins` host, once, in the discarded warmup. Block such a path of the own
origin with `perfBlockPaths`:

```json
"production": { "origin": "https://example.com", "remote": true, "production": true,
  "perfBlockPaths": ["/wp-admin/admin-ajax.php", "/analytics/*"] }
```

The policy (`allowOrigins`, `perfBlockPaths`) enters the speed settings hash.
Speed runs of 1.3 used a proxy policy, so they do not compare with new runs.
On a remote side, one failed target stops the run.

```bash
test-kit perf --side local --targets home --label before --runs 3
test-kit perf --side local --targets home --label after --runs 3 --budget lcp_ms=2500,cls=0.1
test-kit diff RUN_A RUN_B --output speed-report
test-kit query speed-report/report.json --target home --viewport desktop --artifact lighthouse --max-lines 10
```

The fixed desktop preset uses 1280 × 900. It retains a configured matching
`desktop` viewport ID; otherwise the ID is `performance`. Mobile uses 390 × 844.
Each set has one discarded warmup and three to five measured audits. Reports
show medians, samples and full observed spread. Significant improvements and
regressions become findings. The default command exit does not judge them.

More than three targets requires `--consent` after the command states its cost.
A side with `"production": true` in its configuration is a production side.
There `perf` requires `--consent` for any number of targets, one included.
The side id does not mark production.
High machine load refuses capture. `--allow-high-load` marks such measurements
suspect. They cannot produce a speed regression comparison. `--fail-on-budget`
is the only budget option that changes exit status. It works on measurement
and comparison commands. Budgets stay explicit in the saved run.

Speed environment identity uses the stored side and canonical origin. A side
that changes origin does not prove a regression. This restriction applies to
speed only. Screenshot and content compatibility retain their existing rules.

Raw Lighthouse JSON and HTML stay under local runs. HTML links download the
original report. Open it locally for the native Lighthouse interface. To build a real anonymous speed demo, run `npm run demo:perf`.
It measures one page twice and opens a separate local report on port 4185.
It does not run as part of the normal visual demo.
