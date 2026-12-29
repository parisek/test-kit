# Configuration

A project keeps one file, `test-kit.config.json`. This page holds the sides, the targets and the settle recipe. [The project seam](seam.md) lists every key and says which are stable.

## Configure

Save `test-kit.config.json` in the theme directory. Use the local project origin.
Runs go to `test-kit/runs/` by default. The store `test-kit/` is the one folder of test-kit output. Deleting it drops all runs, reports and the viewer. The next command recreates the folder and the viewer. Run `before` again before the next `after`. The default store `test-kit/` and any explicit `--store` get a `.gitignore` with `*` when they lack one. A project that already has an unrelated `test-kit/` folder must rename it, or pass `--store`, before it upgrades. Otherwise new files there become ignored by Git. Git-ignored is not deploy-excluded: the store holds page captures, so exclude `test-kit/` from every deploy (for example an rsync exclude). Set `runsRoot` to use another path.

The folder `test-kit/inputs/` is for your own files: crops of screenshots, and the images of a `files` design side (set its `root` to `test-kit/inputs/design`). test-kit never writes, moves or deletes anything there, and the store viewer does not list it. The store `.gitignore` covers it. A `runsRoot`, `--store`, `--export`, `--publish` or `diff --output` path inside it is refused (R12.6).

## Example and target keys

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
navigation to another origin, and on any method other than GET and HEAD, to any origin. Each capture
starts without cookies and credentials. The browser sends back only the cookies that the site sets during that capture. A remote side verifies TLS certificates. A local side ignores certificate errors for self-signed DDEV certificates. `--ddev` refuses a remote side. `perf` may measure one, and a side with `"production": true` needs `--consent` for each measurement (R6.5). Use the same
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
value is part of the capture settings hash, so set the same value on both sides. The template sets `"thirdParty": "drop"` on the side `local` only. Set it on the other side too before you compare the two. A pair with different
values is incompatible, and the diagnostic names `thirdParty`. Each dropped request appears in the
`dropped` record of the capture, on a local and on a remote side.

Other aborted requests are not evidence. A page that needs such a request to render
differs from the same page with it, so read an `unexplained` finding with that in mind.

## Lazy images and reveal

An image with `loading="lazy"` below the first screen stays grey in a full-page capture, because the page never scrolls to it. Set `settle.lazyImages` to `true` on the side (`sides.<id>.settle`) or on one target (`targets[].settle`). The configuration refuses `settle` at its root. The capture then scrolls the page once, loads every lazy image and scrolls back. `settle.reveal` clicks, hovers or focuses named elements before the capture. Both keys are off by default.

Set the same `settle` on both sides. The recipe enters the settings hash. A pair where one side has `lazyImages` and the other has not is `incompatible`, and the other side needs a new capture. The row diagnostic names the setting and both values, for example `settle.lazyImages (A: false, B: true)`. `templates/test-kit.config.json` shows two sides with one `settle` recipe.

```json
"settle": {"waitMs": 0, "selectors": [], "disableMotion": true, "masks": [], "lazyImages": true}
```

Set `lazyImages` only where the page has native lazy images (`loading="lazy"`). A target can set it in `target.settle` (R5.8), so the other targets keep their capture. The sweep scrolls the page vertically. An image that a script loads only when a horizontal strip (a carousel) scrolls stays unloaded. A page that grows during the sweep fails the capture, and the message names both heights, for example `Lazy-image page grows during settlement (3120 px to 3480 px).` A page that loads more content when it scrolls (an infinite list) grows in this way.

Some headers return to their top state on their own time, for example by a debounced scroll listener. The sweep restores the scroll, but the screenshot can then show the scrolled header, in some captures and not in others. Two captures of an unchanged page then differ. In one trial the full-page screenshot also lacked the last 40 px of the page, without a warning, and `settle.afterSweep` avoided both. Set `settle.afterSweep` to a list of at most 20 selectors that name the top state, for example `["header:not(.scrolled)"]`. After the restore, the capture waits until each selector matches a visible element, then for fonts and two animation frames. The key needs `lazyImages: true`. A selector that stays hidden fails the capture and the message names it. The key is off by default (R5.15).

## Masks

`settle.masks` paints a box over each match of each selector before the screenshot. Mask the media element (`#hero video`), not a container that holds the content (`#hero`). A mask on a container hides the text and the buttons too, and the diff is then 0 % for a reason that is not a match. When the masks cover at least 95 % of the captured area, the capture stores the warning `MASK_COVERS_TARGET` and the command prints one stderr line (R5.18). The capture does not change.

`settle.hide` hides each match of each selector in the screenshot only, with `visibility: hidden` (R5.21). Use it for an element that no visitor sees but that an element screenshot paints, for example an element with `position: fixed`, such as a skip link, over a component taller than the viewport. A mask would paint a box there, so the region would still differ. A hidden element keeps its space. A descendant that sets `visibility: visible` itself still paints, so name it too. An inline `visibility: visible !important` also wins over `hide`. A selector must not hold `{`, `}`, `;`, `@`, `/*` or `*/`, must close each bracket, parenthesis and quote, and must not end with a backslash. A selector with no match hides nothing. The key is off by default, and a change of `hide` makes only that target `incompatible`.

## Sticky and fixed headers

The lazy-image sweep scrolls the page, so a header that changes its state on scroll can keep the scrolled state in the screenshot. Use `settle.afterSweep` (above) when the header returns to its top state on its own time, and `settle.pin` when it stays fixed or sticky.

A `position: sticky` or `position: fixed` header can show again, lower in a full-page screenshot, when the page scrolls before the capture. Two captures of one page then differ in a band as tall as the header. Set `settle.pin` to a list of at most 20 selectors, for example `["header.site-header"]`. For the capture only, each match gets `position: static`. The key is off by default and sends no request, so it works on a `remote` side.

A `fixed` header takes no space in the flow, so the content below it moves down by the header height. Set the same `pin` on both sides. A selector with no match fails the capture of that target. A change of `pin` makes only that target `incompatible`.

## Skip a target on one side

A target may set a path of `null` for one side, for example
`"paths": { "local": "/new-page", "production": null }` for a page that does not
exist on production yet. Capture of that side skips the target and records it
as outside its selection. A pair with that side skips the target and counts it
in `meta.skipped`. A target needs a path on at least one browser side.

## Selectors with more than one match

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

## Recipe: the consent bar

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

## The store of version 1.1 and older

Up to 1.1 the default store was `.test-kit/`. A command that finds one beside the configuration prints one line on stderr. Delete it by hand. test-kit never reads, moves or deletes it.

An explicit `--store` keeps the old store for `run`, `before`, `after`, `report`, `history` and project `perf` (`--store .test-kit`). An explicit `runsRoot` keeps working for `capture`, `import`, `diff` and plain `perf`. A project that keeps the old store with `--store .test-kit` must also set `"runsRoot": ".test-kit/runs"` in its configuration. Without it, `capture`, `diff` and plain `perf` use `test-kit/runs` and the stores split. Replace `.test-kit/` with `test-kit/` in the project `.gitignore` and in any deploy or rsync exclude list.

## Install notes

One consumer project saw this once, with npm 11.19 and 11.20. `package-lock.json` held a `git+ssh://git@github.com/...` URL for this dependency. The spec was `git+https`. This is npm behaviour, not a choice of this package. A project whose rules require HTTPS can set the `resolved` scheme to `git+https://github.com/parisek/test-kit.git#<commit>` by hand. Then install with `npm ci`. Verified once on one consumer project on 2026-10-19: `GIT_SSH_COMMAND=false npm ci` in a clean cache installs and leaves the lockfile unchanged, and `npm ls` shows the https URL. `npm ci`, `npm ls` and `npx test-kit --version` leave the scheme alone. `npm install` and `npm install --package-lock-only` write `git+ssh://` back (measured on a copy). A DDEV `post-start` hook that runs `npm install` rewrites it on every `ddev start` (measured on one consumer project on 2026-11-05). The fix is on the project side: run `npm ci` in that hook, or skip the install when `node_modules` already matches the lockfile. Run `git diff package-lock.json` before every commit.
