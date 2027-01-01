import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// R10.6: report data goes into the page as text nodes.
const root = new URL('../../frontend/src/', import.meta.url).pathname;

test('no viewer source writes markup from a string', () => {
  const files = readdirSync(root, { recursive: true }).filter((name) => /\.(vue|js)$/.test(name) && !name.endsWith('.spec.js'));
  assert.ok(files.length > 50);
  for (const name of files) {
    assert.doesNotMatch(readFileSync(join(root, name), 'utf8'), /v-html|innerHTML|outerHTML|insertAdjacentHTML|document\.write/, name);
  }
});
