# Site files

This opt-in artifact implements R11.50 to R11.52 (#537). Select it with `--artifacts screenshot,site-files` or the `artifacts` list of the config.

- `fetch.js` sends one GET for `/robots.txt` and one for `/llms.txt` to the own origin of a side, outside the browser. It follows at most 5 redirects inside the own origin. A redirect that leaves the origin is not followed: the file reads `redirected` with the target origin only. Each file has 10000 ms for the whole exchange. The read stops after 512 KiB (`truncated: true`). A local side ignores certificate errors, a remote side verifies them. A remote side sends its `userAgent` (R3.4). `cf-mitigated` on a remote side stops the run (R3.6); a 403 or 429 does not.
- `capture.js` is the hook of `capture`. `splitSiteFiles` removes the artifact from the cells, so no cell, settings hash or `run.settings` sees it. `runSiteFiles` runs before the first cell and stores `run.siteFiles` and a `tools` entry. The bodies are at `site-files/<name>.txt`.
- `normalize.js` is pure (R4.4). Line endings as `\n`, no trailing whitespace, no empty line. For `robots.txt` also: no comment line, directive names in lower case, and the own origin in a `Sitemap:` line as `<own>`. The comparison counts lines on each side as multisets; the same lines in another order set `reordered`.
- `compare.js` is the hook of `compareRuns`. It adds the project entry `@project` with the index `artifacts['site-files']`, a relative finding of the check `site-files` for each changed file, and an absolute `warning` of the check `robots-blocks-all` for each run whose `User-agent: *` group holds `Disallow: /`. A failed file makes the artifact `failed` (R8.7). Without a stored `siteFiles` in either run nothing is added. A pair with a design run has no site files.
- `schema.js` holds the readers of `run.siteFiles` and of the sidecar `diff/site-files.json`. The viewer bundles it.
- `text.js` is the text rule: no control or format character, a bounded length.

`query REPORT --artifact site-files [--max-lines N]` (`src/query/site-files.js`) needs no target and no viewport. `summary` adds `siteFiles: { changed, absent }` when a file changed or is absent. The viewer shows the findings on the project entry; it shows no sidecar and the server serves no site file.
