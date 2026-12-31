import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// DESIGN.md: state colors come from the verdict tokens. A verdict color never fills a row or a panel.
const root = new URL('../../frontend/src/', import.meta.url).pathname;
function sources(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(vue|js|css)$/.test(entry.name) && !entry.name.endsWith('.spec.js') ? [path] : [];
  });
}

test('no viewer source uses a Tailwind green or amber palette class for a state', () => {
  for (const path of sources(root)) {
    assert.doesNotMatch(readFileSync(path, 'utf8'), /\b(?:text|bg|border)-(?:emerald|green|amber|yellow)-\d/, path);
  }
});

test('a verdict dot takes the token of its verdict, and every other state is muted', () => {
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  for (const verdict of ['match', 'explained', 'unexplained']) assert.ok(css.includes(`.tk-verdict[data-status=${verdict}] .tk-dot { background: var(--verdict-${verdict}); }`), verdict);
  assert.match(css, /\n\.tk-dot \{[^}]*background: var\(--muted-foreground\);/);
});

test('a verdict color never fills a row or a panel', () => {
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  for (const [, selector] of css.matchAll(/([^{}\n]+)\{[^{}]*background(?:-color)?:[^;{}]*--verdict-[^{}]*\}/g)) assert.match(selector, /\.tk-dot|\.tk-strip-mark/, selector);
});

test('a fixed verdict dot stands next to the word of its verdict (DESIGN.md: a verdict color appears only on a verdict)', () => {
  for (const path of sources(root)) {
    for (const [, status, word] of readFileSync(path, 'utf8').matchAll(/class="tk-verdict" data-status="(match|explained|unexplained)"><span class="tk-dot" aria-hidden="true"><\/span>([^<]*)</g)) {
      assert.ok(word === status || word === `{{ ${status}Word(item) }}`, `${path}: ${status} next to ${word}`);
    }
  }
});

test('no viewer source holds a merge conflict marker', () => {
  for (const path of sources(root)) {
    assert.doesNotMatch(readFileSync(path, 'utf8'), /^(?:<{7}|\|{7}|={7}|>{7})(?: |$)/m, path);
  }
});
