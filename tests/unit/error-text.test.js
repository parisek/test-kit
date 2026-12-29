import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { errorText } from '../../src/report/safe.js';

test('the text of an error for a record names no absolute local path (#677)', async () => {
  const lost = await readFile('/lost/example-site/file.png').catch((error) => error);
  assert.equal(errorText(lost), 'A system error (ENOENT).');
  assert.equal(errorText(Object.assign(new Error("EISDIR: illegal operation on a directory, open '/lost/a.png'"), { code: 'EISDIR' })), 'A system error (EISDIR).');
  let failed; try { execFileSync(process.execPath, ['-e', 'console.error("/lost/a"); process.exit(1)'], { stdio: 'pipe' }); } catch (error) { failed = error; }
  assert.equal(errorText(failed), 'A child process failed.');
  const rejected = await promisify(execFile)(process.execPath, ['-e', 'process.exit(1)', '/lost/a']).catch((error) => error);
  assert.equal(errorText(rejected), 'A child process failed.');
  assert.equal(errorText(Object.assign(new Error('x /lost'), { syscall: 'open', code: '/lost' })), 'A system error (UNKNOWN).');
  for (const code of ['MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED', 'ERR_UNKNOWN_FILE_EXTENSION', 'ERR_UNSUPPORTED_DIR_IMPORT', 'ERR_DLOPEN_FAILED', 'ERR_REQUIRE_ESM', 'ERR_INVALID_PACKAGE_CONFIG', 'ERR_REQUIRE_CYCLE_MODULE', 'ERR_IMPORT_ATTRIBUTE_UNSUPPORTED', 'ERR_UNSUPPORTED_RESOLVE_REQUEST']) {
    assert.equal(errorText(Object.assign(new Error('Broken: /lost/example-site'), { code })), `A module does not load (${code}).`);
  }
  // The messages of the package and of a contract stay.
  assert.equal(errorText(Object.assign(new Error('File exceeds the size limit.'), { code: 'EFBIG' })), 'File exceeds the size limit.');
  for (const own of ['Command failed to open the menu.', 'spawn button is not visible.']) assert.equal(errorText(new Error(own)), own);
  assert.equal(errorText(Object.assign(new Error('EMPTY cart.'), { code: 'EMPTY' })), 'EMPTY cart.');
  assert.equal(errorText(Object.assign(new Error('The login form is required.'), { code: 'ERR_LOGIN_REQUIRED' })), 'The login form is required.');
  assert.equal(errorText(Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' })), 'A system error (ECONNREFUSED).');
  assert.equal(errorText(Object.assign(new Error('Menu closed.'), { code: 'EXPECTED' })), 'Menu closed.');
  assert.equal(errorText(new Error('PNG exceeds the pixel limit.')), 'PNG exceeds the pixel limit.');
  assert.equal(errorText(Object.assign(new Error('No match.'), { code: 'PIN_NO_MATCH' })), 'No match.');
  const module = await import('./lost-example-site.mjs').catch((error) => error);
  assert.equal(errorText(module), 'A module does not load (ERR_MODULE_NOT_FOUND).');
  assert.equal(errorText(Object.create(null)), 'The thrown value has no text.');
  const trap = (keys, rest = {}) => Object.defineProperties({ ...rest }, Object.fromEntries(keys.map((key) => [key, { get() { throw new Error('trap'); } }])));
  assert.equal(errorText(trap(['code', 'syscall'], { message: 'Readable.' })), 'Readable.');
  assert.equal(typeof errorText(trap(['code', 'syscall', 'message'])), 'string');
  assert.throws(() => assert.equal(1, 2, 'Own text.'), (error) => errorText(error).startsWith('Own text.'));
  for (const value of ['text', null, undefined, 5]) assert.equal(errorText(value), String(value));
});
