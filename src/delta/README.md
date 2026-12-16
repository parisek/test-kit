# src/delta

The delta between two reports (R9.20 to R9.22, R11.40, #522). Opt-in: nothing runs by default (R5.1).

- `compute.js` is pure (R4.4). `computeDelta(a, b, { reportId })` takes two reports that `adaptReport` read. `incompatibility` gives the first failed condition of R9.20, with both values, or `null`. The statuses follow the rules of R9.21 in order, with the classifier of the viewer (`src/report/classify.js`). `noEarlierReport` is the incompatible delta with no report A: `since` and `runs.a` are `null` (R9.22).
- `store.js` reads report files. `readReportFile` takes a regular file inside one of its roots, with no symbolic link from that root to the file and the root itself no link, at most 64 MiB (the limit of `summary`). After the open it checks that the open file is the checked file and that the path is still plain. A walk of `lstat` calls is not atomic: a folder that a writer swaps with a link during both walks can still pass them. On Linux the reader also asks the kernel for the path of the open file (`/proc/self/fd`), which must be inside the real root; this closes that race. Node gives no such path on macOS and Windows, so there the race stays open for a writer of the store during the read. `deltaSincePrevious` walks `<store>/reports/` for `after --delta` and `delta --since previous`: at most the 200 newest folders by report ID, at most 256 MiB read in all. A folder name that is not a capture run ID is skipped before it counts. A file that fails a check is skipped; its bytes still count. The first report of the same group that passes R9.20 is report A.
- `query.js` is the command `delta`. It prints the stored `delta` of the report, or computes it, and writes nothing. The answer has at most 500 items, stays under 60000 bytes (R11.2), cuts the diagnostic at 2000 characters and has a `next` (R11.5).

`compareRuns` takes an optional `delta` function and stores its result as `report.delta` before the validator runs. `diff --since REPORT` reads report A before the comparison, so a bad file fails before any report exists.

## Measurement of the walk (R9.22)

2026-12-15, Intel Xeon 2.10 GHz, 4 cores, Node 22.23.5, Linux container. A store of 200 synthetic reports of another group, so the walk reads every report and finds none. Three runs each (script: a temporary copy, not in the repository).

| Reports | Time |
| --- | --- |
| 200 of about 5 KB (the schema 4 fixture) | 132, 94 and 87 ms |
| 200 of about 1.3 MB (260 MB in all, under the 256 MiB bound) | 737, 839 and 832 ms |
