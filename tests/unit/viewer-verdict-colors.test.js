import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// DESIGN.md names one color for each verdict, in light and dark.
const design = readFileSync(new URL('../../DESIGN.md', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../frontend/src/style.css', import.meta.url), 'utf8');
function token(name) {
  const match = design.match(new RegExp(`^\\s+${name}: "(#[0-9a-f]{6})"`, 'm'));
  assert.ok(match, `DESIGN.md token ${name}`);
  return match[1];
}
test('the verdict variables are the DESIGN.md verdict colors, in light and dark', () => {
  for (const [selector, prefix] of [[':root', 'verdict-'], ['.dark', 'dark-verdict-']]) {
    const rule = css.match(new RegExp(`\\n${selector.replace('.', '\\.')} \\{ (--verdict-[^}]*)\\}`));
    assert.ok(rule, `style.css rule ${selector}`);
    for (const verdict of ['match', 'explained', 'unexplained', 'incomplete']) assert.ok(rule[1].includes(`--verdict-${verdict}: ${token(prefix + verdict)};`), `${selector} ${verdict}`);
  }
});

test('a count takes the color of its verdict; a zero, an oracle and an unclassified count are muted', () => {
  for (const verdict of ['match', 'explained', 'unexplained', 'incomplete']) assert.ok(css.includes(`.tk-count[data-status=${verdict}] { color: var(--verdict-${verdict}); }`), verdict);
  const muted = '.tk-count[data-status=oracle], .tk-count[data-status=unclassified], .tk-count[data-zero] { color: var(--muted-foreground); }';
  assert.ok(css.indexOf(muted) > css.indexOf('.tk-count[data-status=incomplete]'), 'the zero rule comes after the verdict rules');
});
