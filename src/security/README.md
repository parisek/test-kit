# src/security

The `security` artifact (spec R6.68 to R6.70, #533). Opt-in (R5.1).

- `collect.js`: the record of one cell. Pure. The seven headers of the navigation response (each value cut to 2000
  characters, control characters as spaces, or `null`); `metaCsp`, the `meta http-equiv="Content-Security-Policy"` of the
  settled DOM; `cookies` from `context.cookies()` as `{ name, domain, secure, httpOnly, sameSite }` (no value, no path, at
  most 100, `null` when the list cannot be read); and on an `https:` page `mixed`: the `http:` URLs of the subresource
  attributes of R6.68 and the `http:` requests of the cell, as groups `{ element, origin, count }` (at most 50). A request
  is grouped under the element `request`.
- `layer.js`: the reader, the check `security-headers` (absolute, run B) and the relative lists `diff.headers` and
  `diff.cookies` (evidence only). On an `https:` page the check warns for an absent `Strict-Transport-Security`, a
  first-party cookie (rule of R6.61) without `Secure` and each mixed group; on any page for an absent
  Content-Security-Policy (header and meta) and an `X-Content-Type-Options` that is not `nosniff`. It never judges the
  content of a policy. An `https:` page whose cookies could not be read makes the artifact `missing` (R8.7).
- The browser reads are `src/capture/security.js`.

Measured (Chromium of Playwright 1.65.1, 2026-12-16, `tests/integration/layers/security.mjs`): cookies that the page
response sets through the capture route are in `context.cookies()` with their flags, although the response headers that
Playwright shows hold no `set-cookie`.
