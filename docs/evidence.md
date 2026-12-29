# Evidence: artifacts and checks

An artifact is what a capture stores. A check reads it. The default is the artifact `screenshot` and no check (R5.1). Select more with the key `artifacts` in the configuration, or with `--artifacts` on `capture` and `run`.

| Artifact | Stores | More |
| --- | --- | --- |
| `screenshot` | The image of the page or the component | [Masks and lazy images](configuration.md#lazy-images-and-reveal) |
| `html`, `status` | The server response, the final status and the redirects | [Response evidence](usage.md#response-evidence) |
| `content` | The settled DOM and its texts | [Stored content checks](#stored-content-checks) |
| `behavior` | The steps of your contracts | [Project behavior contracts](#project-behavior-contracts) |
| `layout` | Size, spacing and type of the parts that you name | [Layout records](#layout-records) |
| `site-files` | `robots.txt` and `llms.txt` | [Page and site facts](#page-and-site-facts) |
| `console`, `security`, `aria`, `consent`, `interaction` | Facts of the open page | [Page and site facts](#page-and-site-facts) |

Speed comes from the command `perf` ([local Lighthouse measurements](#local-lighthouse-measurements)). Accessibility rules (axe) come from the pack `a11y`: install `axe-core`, set `"packs": ["a11y"]` and run `capture --packs` on a local side ([packs](../src/packs/README.md)). `capture` does not run the packs `lint` and `swiper` and says so.

## Stored content checks

Add `content` to `artifacts`. Select checks explicitly in `checks`.
Supported IDs: `heading-outline`, `lang`, `empty-alt`, `empty-title`,
`internal-links`, `text-difference`, `expect-text`, and the group `machine-readability`
([target keys](configuration.md#example-and-target-keys)). Set `content.expectedLanguage` for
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

## Page to component map

Set `components.classPrefix` (for example `"component-"`) and add `html` to `artifacts`. `diff` and `after` then list, for each page, the components that its server HTML uses. A component is a class token that starts with the prefix; a BEM element or modifier (`__`, `--`) counts for its component. A component that only script adds after the load is not listed. Nothing is built without the key.

```bash
test-kit query report/report.json --components                    # each component and how many pages use it
test-kit query report/report.json --components --component card   # where the component is used
test-kit query report/report.json --components --target home      # the components of one page
```

## Page and site facts

Each of these artifacts selects its own checks. None changes the screenshot.

| Artifact | Records | Requirement |
| --- | --- | --- |
| `console` | Console errors and warnings, page errors and failed requests | R6.65 |
| `security` | Security headers, cookie flags and mixed content of the page response | R6.68 |
| `aria` | The accessibility tree and the controls without a name | R6.71 |
| `consent` | The requests and cookies before a visitor accepts the cookie bar. The key `cookieBar` names the accept button. | R6.60 |
| `interaction` | Keyboard focus, zoom, reflow and reduced motion | R6.74 |
| `site-files` | `robots.txt` and `llms.txt` of each side, once per run | R11.50 |

```bash
test-kit capture --side local --artifacts screenshot,console,security
test-kit query report/report.json --target home --viewport desktop --artifact console --max-lines 20
test-kit query report/report.json --artifact site-files
test-kit query report/report.json --layer health
```

`consent` on a local side needs `"thirdParty": "drop"`. Without it the configuration fails. Set the key on both sides of a pair, also on a remote side (R6.60).

A run that selects `consent` or `interaction` must not select `behavior`, because each of them changes the page.

## Layout records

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

The viewer shows the parts and their differences on the Design tab (R10.35). The artifact applies to browser sides and to `claude-design` design sides (R6.14, R6.15, #350). A part may set `selectorBySide` when two sides have other markup. A `claude-design` import reads the records in the artboard, `diff --kind drift` compares two imports, and `record-decision` records `implement` or `report-only` per difference, bound to the design value (R3.12, R9.14). See [Design revisions and decisions](usage.md#design-revisions-and-decisions).

## Project behavior contracts

Add `behavior` to `artifacts`. Set `behavior.source` to a project directory.
Each `*.contract.js` exports one contract or several named contracts.
The project owns these files. The package owns the registry and runner.
The source directory contains its local helper imports. A bounded source hash
and the project lockfile bind the exact contract policy.

`behavior.projects` maps viewport IDs to contract project names.
`behavior.emulate` sets media before navigation. Contracts that need other media
record incompatible evidence. Passive artifacts run first. Contract steps run
on the same guarded page. Requests outside the request policy of the side,
submissions and WebSockets remain blocked. Missing contract markers do not prove a pass.

The viewer shows A/B steps, errors, screenshots and event evidence.
With `behavior.trace: true`, traces stay local. The viewer shows the command
to open them. Scoped queries accept `--artifact behavior --max-lines 10`.

## Local Lighthouse measurements

The package needs Node 22.19 or newer. Lighthouse 13.6 needs the same version
and the optional `lighthouse` peer. The development dependency
is pinned to 13.7.0. Measurement accepts page targets on a local or a remote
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
