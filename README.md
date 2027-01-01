# test-kit

`@parisek/test-kit` compares two states of a site and shows what is different. It answers one question: **what is different between side A and side B, and is each difference explained?**

Use it before and after an update, a deploy, a rebuild or a redesign. A project adds one configuration file with its sides, pages and viewports. The package holds the capture, the comparison, the checks, the viewer and the query commands for an AI agent.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/viewer-run-dark.png">
  <img src="docs/images/viewer-run-light.png" alt="The viewer with one finished comparison: 15 unexplained results in 4 items, 6 explained results, the list of changes to decide, and the changed area before and after with the three decisions.">
</picture>

The picture shows the demo of this repository. Run it with `npm run demo`.

## Why use test-kit

- **A gap never looks like a pass.** A page that failed to load, a missing screenshot or a run with other settings has its own state. It never counts as a match (R8.7).
- **It shows evidence, not a score.** You see both images, the changed lines, the failed step and the measured time. You decide, and test-kit keeps the reason of each accepted difference (R5.3).
- **You and your agent read the same result.** The viewer and the commands use one classification, so both see the same facts (R11.6). The answers of `summary` and `query` are bounded JSON (R11.2).
- **Your pages stay on your machine.** There is no account, no upload and no hosted service. A capture of a deployed site is read-only (R3.3).
- **Nothing runs that you did not choose.** The default is one artifact, the screenshot. You turn on each other artifact and check yourself (R5.1).

## What it can compare

| Kind | What you get |
| --- | --- |
| Visual | Screenshots of pages and components, the changed areas and the pixel difference |
| HTML and HTTP | The changed lines of the server response, the status and the redirects |
| Content | Headings, language, alternative texts, links, expected texts, machine readability |
| Behavior | Your own Playwright contracts, step by step on both sides |
| Design | A page or component against PNG files, Figma or a Claude Design export |
| Speed | Repeated local Lighthouse runs with the median, the spread and your budgets |
| Accessibility | The axe pack, contrast of texts, control names, keyboard and reflow probes |
| Site facts | Console errors, security headers, requests before consent, `robots.txt` and `llms.txt` |

The sides can be a local site, a deployed site, a styleguide or a design. [Evidence](docs/evidence.md) describes the artifacts and checks, and [Usage in detail](docs/usage.md#compare-with-supplied-design-images) the design sides.

## Install

You need Node 22.19 or newer. Install an exact git tag. The package is not in the npm registry. Replace `TAG` with a tag from the [releases](https://github.com/parisek/test-kit/releases).

```sh
npm install -D git+https://github.com/parisek/test-kit.git#TAG
npm install -D @playwright/test
npx playwright install chromium
```

With DDEV, run `ddev npm install` in the theme and run the captures on the host against the DDEV URL. [Install notes](docs/configuration.md#install-notes) cover the lockfile and HTTPS.

## First comparison

1. Save `test-kit.config.json` in the project, for example in the theme folder:

   ```json
   {
     "schemaVersion": 1,
     "sides": { "local": { "origin": "http://localhost:8080" } },
     "targets": [{ "id": "home", "kind": "page", "title": "Home", "path": "/" }],
     "viewports": [
       { "id": "desktop", "width": 1280, "height": 800 },
       { "id": "mobile", "width": 390, "height": 844 }
     ],
     "artifacts": ["screenshot", "html", "status"]
   }
   ```

2. Store the state before the change, make the change, and compare:

   ```sh
   npx test-kit before
   # change the site
   npx test-kit after
   ```

3. Open the report. The command prints a local address:

   ```sh
   npx test-kit report
   ```

The runs, the reports and the viewer are in the folder `test-kit/`. It holds captured pages. It ignores itself in Git, and you must also exclude it from every deploy.

Two deployed or local sites, one page with two paths, lazy images, masks and fixed headers are in [Configuration](docs/configuration.md).

## The viewer

The viewer shows the results that need a decision first. It groups them into changes, and shows the changed area before and after. Decide each change: "This is OK", "Fix it" or "Not sure yet". Then copy one text with all decisions for your AI agent. The viewer itself changes nothing.

![The whole images of one page with the slider between the state before and after the change.](docs/images/viewer-evidence.png)

`report` opens one comparison. To see all runs, the tests by page and component, and the history, serve the folder `test-kit/` with any local static server:

```sh
cd test-kit && python3 -m http.server --bind 127.0.0.1 8090
```

[The viewer](docs/viewer.md) describes the screens, the links and the Live page with two sites next to each other.

## For agents

An agent reads short answers and not the whole report:

```sh
npx test-kit summary test-kit/reports/<id>/report.json --filter unexplained
npx test-kit query test-kit/reports/<id>/report.json --changes
npx test-kit query test-kit/reports/<id>/report.json --target home --viewport desktop --artifact html --max-lines 40
npx test-kit delta test-kit/reports/<id>/report.json --since previous
npx test-kit status
```

The answers of `summary`, `query` and `delta` have a size limit and say how much they left out. `query --changes` lists the same changes as the review screen of the viewer. `summary` and `query` name the next useful step. `npx test-kit --help` lists the commands.

## Documents

| You want to | Read |
| --- | --- |
| Set up sides, pages, masks and lazy images | [Configuration](docs/configuration.md) |
| Use `before` and `after`, share or remove results | [Workflow, store and history](docs/workflow.md) |
| Turn on an artifact or a check | [Evidence](docs/evidence.md) |
| Read a report in the browser | [The viewer](docs/viewer.md) |
| Compare a design, accept a difference, retry a capture | [Usage in detail](docs/usage.md) |
| Upgrade from an older version | [Changelog](CHANGELOG.md) and [older versions](docs/README.md#older-versions) |
| Everything else | [All documents](docs/README.md) |

test-kit covers the Node side: capture, comparison, behavior, checks, speed, and the ESLint and Stylelint rules. A project installs it with npm from a git tag. PHP and Twig lint rules are in a second package, [`lint-kit`](https://github.com/parisek/lint-kit), which a project installs with Composer from Packagist.

## Project status

The package is alpha: an update can need a change in your project. Each [release](https://github.com/parisek/test-kit/releases) says what to do. [The project seam](docs/seam.md) lists which keys, commands and imports are frozen until the next major version, and the exceptions so far. The [roadmap](https://github.com/parisek/test-kit/issues/5) holds the plan.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md). A change to the [specification](docs/specification.md) also updates [the parent issue](https://github.com/portadesign/tailwind-base/issues/873).

The package uses the [MIT licence](LICENSE).
