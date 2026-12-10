# Report fixtures

Synthetic `report.json` files of each schema version (R9.29). They hold `example-site` data only.

| File | Holds |
| --- | --- |
| `v1.json` | Version 1: no `schemaVersion`, the legacy screenshot shape. |
| `v2.json` | Version 2: no checks catalog, a content finding without a run. |
| `v3.json` | Version 3: the checks catalog, `scope.checks`, an absolute finding with its run. |
| `v4.json` | Version 4 with every key that version 4 adds (R9.28), `binding` at row and at target scope. |
