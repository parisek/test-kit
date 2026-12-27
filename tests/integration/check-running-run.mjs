// Explicit browser integration check (R10.24, R10.13, R10.16, #574): while a command captures, `index.json` of the store
// lists the running run with its progress file. After the command it lists none.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run as cli } from '../../src/cli/run.js';
import { acceptProgress } from '../../src/capture/progress.js';

const directory = await realpath(await mkdtemp(join(tmpdir(), 'test-kit-running-')));
const store = join(directory, 'test-kit');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
let seen = [];
// The page answers only after the check read the index, so the run is running for certain.
const site = createServer(async (request, response) => {
  if (request.url === '/') {
    try {
      const { runs } = await json(join(store, 'index.json'));
      const row = runs.find(item => item.progress !== null) ?? null;
      seen.push({ runs, row, progress: row && acceptProgress(await json(join(store, row.progress)), row.id) });
    } catch (error) { seen.push({ error }); }
  }
  response.setHeader('Content-Type', 'text/html');
  response.end('<!doctype html><title>Example site</title><h1>Example site</h1>');
});
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
try {
  const configPath = join(directory, 'test-kit.config.json');
  await writeFile(configPath, JSON.stringify({ schemaVersion: 1, sides: { local: { origin: `http://127.0.0.1:${site.address().port}` } },
    targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'small', width: 300, height: 200 }] }));
  for (const argv of [['run'], ['before'], ['after'], ['capture', '--side', 'local']]) {
    seen = [];
    const out = [], err = [];
    const code = await cli([...argv, '--config', configPath], { out: { write: value => out.push(value) }, err: { write: value => err.push(value) } }, '0.0.0');
    assert.equal(code, 0, `${argv[0]} succeeds: ${err.join('')}`);
    const { id } = JSON.parse(out.join(''));
    const during = seen[0];
    assert.ifError(during?.error);
    assert.equal(during.row?.id, id, `${argv[0]}: the index lists the running run (R10.24)`);
    assert.equal(during.row.path, `runs/${id}/run.json`);
    assert.equal(during.runs.filter(item => item.progress !== null).length, 1, 'at most one run has a progress (R10.13)');
    assert.deepEqual([during.progress?.command, during.progress?.state], [argv[0], 'running']);
    const after = await json(join(store, 'index.json'));
    assert.ok(after.runs.some(item => item.id === id) && after.runs.every(item => item.progress === null), `${argv[0]}: an ended run has no progress in the index`);
  }
  const { reports } = await json(join(store, 'index.json'));
  assert.deepEqual(reports.map(row => row.title), ['local: before → after'], 'a pair of one side names its runs (#565)');
  console.log('running run: run, before, after and capture list it in index.json while they capture');
} finally {
  site.closeAllConnections();
  await new Promise(resolve => site.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
