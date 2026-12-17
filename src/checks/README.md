# Checks

Each module exports `id`, `title`, `applies`, and `check` (R7.2).
The built-in registry has no enabled checks. A caller must select each check.
`runContentChecks(snapshot, ids, context)` runs pure checks over stored content.
It rejects unknown and duplicate ids. It does not capture, crawl or read files.
The context supplies targetId, viewportId, expectedLanguage, a prior snapshot (`before`), and explicit stored final HTTP responses (`responses`).
Unknown and incomplete evidence produces an informational finding with `evidence.state`.
The `expect-text` check (R7.8) reads `target.expectText` and the stored DOM body that the caller passes as `html`. It reports each string that the body does not contain.
The machine readability checks (R6.53 to R6.56, #528) are `meta-description`, `canonical`, `robots-noindex`, `json-ld`, `landmarks`, `button-link`, `control-label` and `text-without-js`. The group name `machine-readability` selects all eight; `expandCheckGroups` replaces it with the IDs when the selection is read, so settings and `scope.checks` never hold the name. They read the server HTML of the cell, which the producer passes as `serverHtml` (`{ text }`, or `{ reason }` when the stored `html` artifact cannot be used; `src/content/server-html.js`). `builtin/server-html.js` is their one bounded tokenizer (no DOM). It decodes character references with the table in `builtin/entities.js`, generated from the named character references of the HTML standard. Without usable server HTML each check gives one `incomplete` finding with the reason. A check gives at most 50 findings; the 50th is a summary with `truncated` and `omitted`. An element that a check cannot decide (an end tag of a `hidden` element or of an enclosing `label` is missing) gives a `needsReview` warning, never a guess.
`text-without-js` measured on `example-site` (2026-12-15, `tests/integration/design-demo-site.mjs`, 5 pages, desktop): the server HTML holds every word of the settled page on each page (share 1.000, 35 to 108 words), so no finding. The pages render on the server and add no text by script. The limits (50 words, 50 %) stay chosen values.
The language check compares declared metadata. It does not detect a language.
The alt check accepts deliberate empty alt. It reports a missing attribute, whitespace-only alt, or an empty alt with an explicit img role.
Stored link responses use path and query. Fragment checks are not implemented.
