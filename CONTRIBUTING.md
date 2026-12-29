# Contributing to test-kit

## Run the tests

```bash
npm ci
npm test
```

The suite needs Node 22.19 or newer. It needs no browser and no network. CI runs it on Node 22.19 and 24.

## See the viewer with demo data

```sh
npm ci
npx playwright install chromium
npm run demo -- --port 4183
```

The demo captures five anonymous local targets (three pages and two components) at two widths and opens the report. It has an unexplained change, a small size change, an accepted price change, an unchanged page and an HTTP 503. Its data stays in `.test-kit/demo/`. `npm run demo:perf` makes real local Lighthouse measurements. The pictures of the README come from this demo.

## Work on the viewer

The package commits the built viewer, so an installation needs no build step. CI compares the build with its source.

```sh
npm ci --prefix frontend
npm run test:viewer
npm run build:viewer
npm run check:viewer
```

[Documents](docs/README.md) lists the specification, the vision and the process.

## Add a test

Put a pure-logic test in `tests/unit/`. Name the file after the module. Use `node:test` and `node:assert/strict`. A browser check belongs in `tests/integration/` and runs explicitly.
Vue component tests use `*.spec.js` in `frontend/src/`. See [the viewer guide](frontend/README.md).

## Add an artifact or a check

Both are files that follow a contract (specification sections 6 and 7). Read the README of `src/compare/` or `src/checks/` first. Do not edit the core to make room for a new one. If the contract is too narrow, change the contract in a separate pull request.

## Open a pull request

1. Branch from `main`.
2. Make one logical change. Keep commits small and focused.
3. Open a draft pull request assigned to `parisek`. Use a Conventional Commit as the title.
4. Wait for CI. Fix a failure or explain it.
5. The owner reviews and merges.

## Public repository

Anything you write here is public. Do not put a client name, a client URL, a screenshot of a client site or a real report in code, tests, issues or pull requests. Use sample data.
