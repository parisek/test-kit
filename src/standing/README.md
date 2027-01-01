# src/standing

Standing known differences explain a bounded screenshot difference that a project decided on purpose and documents (R9.15, #393).
A known difference of R5.2 binds the exact evidence of both sides (R5.22). A standing entry binds a scope and a bound instead, and stays fail-closed.

| File | Holds | Pure |
| --- | --- | --- |
| `model.js` | The file validator (`normalizeStanding`), the status of each entry (`standingForReport`), the match for the classifier (`standingFor`, `isStanding`), the list for `query` (`standingExplained`), the report validator part and the counts. | yes (R4.4). The viewer bundles it. |
| `file.js` | Reads `test-kit.standing.json` and appends an entry through a temporary file and a rename. | no |
| `record.js` | `recordStanding`, the command `record-known --standing` (R5.3). | no |

## Rules

- The file sits beside the config. There is no config key. `--standing FILE` overrides the path for `diff` and `after`, and `--standing-file FILE` for `record-known --standing`. A missing file is an empty list. The path must name a regular file: the read follows `src/decisions/file.js`. An invalid file fails the command before any report is written. It never falls back to an empty list. `diff` and `after` also refuse an entry whose sides are not configured.
- Scope: pair kind, side A, side B, target, viewport and `screenshot`. No wildcard on any axis. One entry for each scope.
- Bound: the `diff.ratio` of the cell at most `maxRatio` (percent), and the width difference and the height difference of the two screenshots each at most `maxSizeDelta` (default 0). The ratio counts the padding of a smaller image as a match (R8.18), so the size bound keeps a size change from hiding behind a small ratio.
- The producer reads the file and the clock and decides each status once: `active`, `due` (the `reviewBy` day has ended in UTC), `out-of-bound`, `unused` (complete cell, no finding) or `unchecked` (cell not complete, no measured ratio or size, or an oracle target). Only `active` and `due` explain. It copies only entries whose scope matches the pair and whose target and viewport the report holds, at most 100, the explaining ones first.
- The classifier reads only the report. It checks the scope and reads the measured ratio and size of the cell again, so an edited measured value never explains. It trusts the copied `maxRatio` and `maxSizeDelta` inside their ranges (at most 50 % and 2000 px), as R9.15 Binding specifies. The classifier checks a known difference first. The producer still writes `standing` on a finding that an item explains. The class stays `explained`; there is no new class.
- `record-known --standing` starts from one relative screenshot finding of a complete, non-oracle cell whose ratio and size are already inside the bound. It takes the pair kind and the sides from the report and writes `recordedFrom`. It adds an entry and never edits one.
- The viewer classifies with the same code (R11.6). `frontend/src/state/card-model.js` gives an item of the review screen and of Evidence its own word, "explained (standing)", with the cause, the reason, the owner and the record, from the checked entry; a finding that a known difference explains keeps its own state.
