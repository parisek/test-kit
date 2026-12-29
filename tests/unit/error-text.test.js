import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorText } from '../../src/report/safe.js';

test('the text of an error for a record names no absolute local path (#677)', async () => {
  const lost = await readFile('/lost/example-site/file.png').catch((error) => error);
  assert.equal(errorText(lost), 'A file system or process error (ENOENT).');
  assert.equal(errorText(Object.assign(new Error("EISDIR: open '/lost/a.png'"), { code: 'EISDIR' })), 'A file system or process error (EISDIR).');
  let failed; try { execFileSync(process.execPath, ['-e', 'console.error("/lost/a"); process.exit(1)'], { stdio: 'pipe' }); } catch (error) { failed = error; }
  assert.equal(errorText(failed), 'A child process failed.');
  assert.equal(errorText(Object.assign(new Error('x /lost'), { syscall: 'open', code: '/lost' })), 'A file system or process error (UNKNOWN).');
  // The messages of the package and of a contract stay.
  assert.equal(errorText(new Error('PNG exceeds the pixel limit.')), 'PNG exceeds the pixel limit.');
  assert.equal(errorText(Object.assign(new Error('No match.'), { code: 'PIN_NO_MATCH' })), 'No match.');
  const module = await import('./lost-example-site.mjs').catch((error) => error);
  assert.equal(errorText(module), 'A file system or process error (ERR_MODULE_NOT_FOUND).');
  assert.equal(errorText(Object.create(null)), 'The thrown value has no text.');
  const trap = (keys, rest = {}) => Object.defineProperties({ ...rest }, Object.fromEntries(keys.map((key) => [key, { get() { throw new Error('trap'); } }])));
  assert.equal(errorText(trap(['code', 'syscall'], { message: 'Readable.' })), 'Readable.');
  assert.equal(typeof errorText(trap(['code', 'syscall', 'message'])), 'string');
  assert.throws(() => assert.equal(1, 2, 'Own text.'), (error) => errorText(error).startsWith('Own text.'));
  for (const value of ['text', null, undefined, 5]) assert.equal(errorText(value), String(value));
});
