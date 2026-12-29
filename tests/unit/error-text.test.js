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
  for (const value of ['text', null, undefined, 5]) assert.equal(errorText(value), String(value));
});
