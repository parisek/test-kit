# src/server

`serve({reportPath, port, host, live})` starts a read-only loopback report server.
With `live` (a loaded config), it also starts the live proxies of `live.js`, one for each side with an origin (R10.18).
`live-rules.js` holds the pure rules: refusals, forwarded headers, response headers, the script and `/live.json`.
`host.js` holds the Host check of the loopback servers without `--live` (R10.19): `127.0.0.1`, `localhost` or `[::1]` with the bound port, else 400.
It returns `server`, `origin`, and asynchronous `close`. The default port is
assigned by the operating system. The default host is `127.0.0.1`.

Fixed routes serve installed package compiled HTML, JavaScript, and CSS. Shared report logic lives in the bundle.
Report assets require an indexed PNG or response sidecar path and realpath containment. No arbitrary
project files or directory listings are served. See `docs/usage.md`.

Indexed response sidecars have a 2 MiB limit. HTML bytes use text/plain. Status and comparison sidecars use application/json.
No response artifact can become an active HTML document (R10.6).


Normalized HTML sidecars use the same fixed index allowlist and text/plain
response as raw HTML. Combined raw/normalized difference JSON stays within
the 2 MiB sidecar limit. No HTML executes (R9.4).
