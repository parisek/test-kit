# Viewer development

Requirements: R10.1, R10.7, R13.5, R13.28.

Use Node 22.18 or later. The engine needs Node 22.19 or later.

```sh
npm ci --prefix frontend
npm run test:viewer
npm run build:viewer
npm run check:viewer
```

Commit source and the `viewer/` build together. Do not edit the build by hand. Unit tests for the engine stay browser-free.

`ui-contract/` copies the application chrome tokens from `parisek/styleguide`. `provenance.json` pins their commit, version, and SHA-256 hashes. The MIT licence stays with the copy. To sync, copy the declared files from a reviewed upstream commit, update the provenance, run the checks, and review light and dark themes. Record local deviations in `localChanges`. There are none in this version. `tokens.css` holds the `--ui-*` names, `shadcn.css` the theme of the stock components (R10.97).

`src/components/ui/` holds stock components of shadcn-vue, style `new-york-v4` (R10.96). Do not edit them. `provenance.json` in that folder names the source commit and the hash of each file, and `tests/unit/stock-components.test.js` compares them. To add or update components, run `node scripts/update-stock-components.mjs CLONE COMMIT [component...]` with a local clone of `unovue/shadcn-vue`. Name all components of the folder, not only the new one. The viewer CSP allows no Select, Combobox, ScrollArea, Resizable and Chart (R10.98). An own component lies outside that folder.

The token contract covers application chrome. Evidence states and finding classes belong to test-kit. Neither package imports the other.
