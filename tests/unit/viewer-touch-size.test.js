import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// DESIGN.md: the touch size is 2.75rem. On a coarse pointer every control gets that hit area.
const css = readFileSync(new URL('../../frontend/src/style.css', import.meta.url), 'utf8');

test('a coarse pointer gives the links, buttons, tabs, switches, fields and summaries a 2.75rem hit area', () => {
  const blocks = [];
  for (const { index, 0: head } of css.matchAll(/@media \(pointer: coarse\) \{/g)) {
    let depth = 1, at = index + head.length;
    while (depth > 0 && at < css.length) { if (css[at] === '{') depth += 1; if (css[at] === '}') depth -= 1; at += 1; }
    blocks.push(css.slice(index + head.length, at - 1));
  }
  const coarse = blocks.join('\n');
  const area = coarse.match(/([^{}\n]+)\{ content: ""; position: absolute; left: 50%; top: 50%; width: max\(100%, 2\.75rem\); height: max\(100%, 2\.75rem\); transform: translate\(-50%, -50%\); \}/);
  assert.ok(area, 'the hit area rule');
  for (const selector of ['.tk-nav a', '.tk-path a', '.tk-tab', '.tk-toggle']) assert.ok(area[1].split(',').map(part => part.trim()).includes(`${selector}::after`), selector);
  // The stock button gets the size itself.
  assert.match(coarse, /\[data-slot=button\][^{]*\{ min-width: 2\.75rem; min-height: 2\.75rem; \}/);
  // The whole row of Runs is the link (DESIGN.md, Comparison row).
  for (const rule of [/a\.tk-row \{ min-height: 2\.75rem; \}/, /\.tk-slider input\[type=range\] \{ height: 2\.75rem; \}/, /\.tk-search input[^{]*\{ min-height: 2\.75rem; \}/, /\.tk-live-pickers select \{ min-height: 2\.75rem; \}/, /\.tk-folded summary \{ min-height: 2\.75rem;/]) assert.match(coarse, rule);
});
