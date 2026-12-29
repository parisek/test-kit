# src/layers

The shared parts of the capture artifacts of 1.9 (spec section 6, "New layers"; milestone 1.9, #507). Each layer is
opt-in (R5.1): a run selects it with `--artifacts` or the configuration key `artifacts`, and selecting it selects its
checks (layer `package`).

| File | Holds |
| --- | --- |
| `index.js` | The registry: each kind and its module. A new layer is one entry here and one kind in `LAYER_ARTIFACTS` of `src/report/catalog.js`. |
| `text.js` | Pure rules for untrusted text: control characters become spaces, each value is cut to its bound, a URL keeps its origin only (R12.4). |
| `shape.js` | Reader helpers and `LayerShapeError`, the refusal of a whole file. |
| `store.js` | Capture side: writes `<kind>/<target>/<viewport>.json` (at most 2 MiB) and the entry `{ kind, tool: "test-kit-<kind>", version, browserVersion, settingsHash, state, path, bytes, sha256 }` (R6.4). A failure gives `state: "failed"` with `<KIND>_CAPTURE_FAILED` for that artifact only. |
| `compare.js` | Report side: `compareLayerArtifact` reads the two files (path, `sha256`, top-level shape), writes `diff/<kind>/<target>/<viewport>.json` and returns the index with `a`, `b`, `diff` and `scope.checks` and the findings. An absolute finding names run B and gets its fingerprint from its evidence (R9.8). |

A layer module has `kind`, `version`, `checks`, `settings(config, side, { playwrightVersion })` (what its settings hash binds besides the
version), `read(value)` (the reader: refuses the top level, counts a malformed item as omitted), `compare(a, b, origins)`
(`{ changed, detail, findings, counts }`), `answer(a, b, origins, maxLines)` (the facts of `query --artifact <kind>`) and
`lists(answer)` (the lists that the byte bound of R11.2 may halve).

The settings hash of a layer enters no other capture hash: a run that adds a layer stays comparable for its other
artifacts. `--keep-existing` never copies a cell that selects a layer (R5.13). `import` and `perf` do not record one.

Older readers: a report validator of 1.8 or earlier refuses a report that holds a layer kind ("Unknown artifact kind").
So `query`, `summary` and the viewer of an older installed version name such a report invalid and read nothing from it.

Built: `console` (#532), `security` (#533), `aria` (#534). Specified, not built: `consent` (#531), `interaction` (#535).
