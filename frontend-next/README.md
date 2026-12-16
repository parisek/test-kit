# frontend-next: the 2.0 viewer

The viewer of test-kit 2.0 while it is built (R10.20, roadmap #581). It follows `PRODUCT.md`, `DESIGN.md` and `docs/viewer-workflow.md` (variant M) and the requirements R10.20 to R10.89.

- Stack: Vue 3, Vite, Tailwind 4, `reka-ui` (components in the style of shadcn-vue under `src/components/ui/`). The tokens come from `../frontend/ui-contract/`.
- CSP: the viewer must load under `style-src 'self'`. Do not use `SelectViewport` or `Splitter` of `reka-ui`: they add a `<style>` element. `tests/integration/check-viewer-next.mjs` fails on any CSP violation.
- The build goes to `dist/`. It is not committed and is not in the package files. Wave 2.0-R (R10.50) moves this folder to `frontend/` and rebuilds `viewer/`.

```bash
npm ci --prefix frontend-next
npm run test:viewer-next     # unit tests (Vitest, jsdom)
npm run build:viewer-next    # build to frontend-next/dist
node tests/integration/check-viewer-next.mjs   # browser check, after the build
```

Build size, measured on 2026-12-16 (Claude cloud container, Linux x64, Node 22.23.5, Vite 8.3.8, reka-ui 2.12.0, gzip -9): header frame with one reka-ui Tooltip, 51 KB of JavaScript in all (app 37 KB, tooltip chunks 14 KB). The 1.x `viewer/app.js` is 82 KB gzip, measured the same way.
