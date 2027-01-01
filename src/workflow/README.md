# Local workflow

The workflow composes capture, comparison, and the report server (R4.1, R13.1).
Projects provide a configuration file and contracts. They do not copy a runner.

`run` captures one selection. It does not fabricate a comparison.
`before` records a complete baseline for that selection.
`after` compares a new capture with its matching baseline. A partial capture stays on disk and produces an incomplete report.
`report` serves the last comparison or an explicit report ID.

The default store is `test-kit/` beside the configuration file (`.test-kit/` before 1.2.0). A store without a `.gitignore` gets one with `*`. It contains `runs/`, `reports/`, `state.json` and the store viewer (`index.html`, `app.js`, `style.css`, `favicon.svg`, `index.json`). The runtime copy of the configuration (`.runtime-<uuid>.json`) lives in the store for one command. Every workflow command that writes the store refreshes the viewer afterwards (`refreshViewerAfter`, R10.16). `run`, `before`, `after` and `capture` refresh it once more right after the first write of `progress.json` (`startedRefresh`, R10.24), so the index lists the running run. A failed refresh is a warning. `after` with no baseline fails with a message that says to run `before` again. There is no automatic retention policy. An explicit `--store` keeps the old store for `run`, `before`, `after`, `report`, `history` and project `perf` (`--store .test-kit`). An explicit `runsRoot` keeps working for `capture`, `import`, `diff` and plain `perf`. The store holds page captures: exclude it from deploys.

The feedback summary names a behavior finding by the contract name (`contractId`) and by the report key (`checkId`: `behavior.<contract name>`). A stored version 1 snapshot keeps its step id.

`--target`, `--path`, `--viewport`, and `--suite` select a scope.
`--selector` supports the visual suite and one target only.
`--checks` selects content check IDs. `--contracts` selects behavior contract names.
Use `none` to disable checks or contracts for one invocation.

Each baseline binds its selected settings, side, origin, package lock, and behavior source fingerprint. A change requires a new baseline. A failed baseline does not replace a complete baseline. Capture writes a unique temporary configuration beside the source configuration. Relative source paths remain valid. A store lock rejects concurrent writers. After a crashed process, remove the lock only after that process stops.

`--ddev` explicitly discovers the current loopback HTTP origin. It binds the capture to that origin: a top-level redirect or other top-level navigation (a meta refresh, `location.replace`, a `target=_top` link, a popup) that leaves it fails the capture (`DDEV_REDIRECT_LEFT_ORIGIN`, #348, #436). It does not run DDEV commands unless requested. Run the workflow on the host with DDEV already started.
