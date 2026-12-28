# src/status

`status [--config FILE] [--store PATH] [--run ID] [--watch]` (R11.20, #521) prints the progress of a run (R6.44).

- The runs root follows R6.41: `<store>/runs` with `--store`, else the `runsRoot` of the configuration, else `test-kit/runs`. No component from the working directory (or the configuration directory) to the runs root may be a symbolic link.
- `--run` must be a capture run ID. Without it the command reads the `progress.json` of at most the 20 newest run directories and takes the valid file with the newest `startedAt`.
- A file is read only by the rules of R6.46 (`acceptProgress` in `src/capture/progress.js`): a regular file, no symbolic link, at most 64 KiB, the exact shape. Any other file reads as "no progress": the answer is `{ runId, state: null, next }` with exit 1.
- The answer is the accepted file with `state` replaced by `stalled` when R6.46 says so, and `ageMs`.
- `--watch` prints NDJSON: a line at the start and a line when the file or the derived state changes, at most one each second. It stops after a state other than `running` or `stalled` (exit 0 for `complete`, else 1), after 5 minutes of `stalled` (exit 1), or on an interrupt (exit 130). `complete` means that the capture ended. The comparison of `after` runs after it and can still fail (R6.44); the exit code of `after` itself tells whether the command succeeded.

The command writes nothing, takes no lock, refreshes no viewer and sends no request.
