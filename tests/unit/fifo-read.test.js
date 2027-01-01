// #727: a FIFO in a report or store that somebody else made must not hang a command. Each reader runs in a child process
// with a time limit, because a blocked open would also keep this process alive.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { lstat, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const source = path => JSON.stringify(pathToFileURL(new URL(`../../src/${path}`, import.meta.url).pathname).href);
const cli = new URL('../../bin/cli.js', import.meta.url).pathname;
const READERS = {
  'readSidecar': [`const { readSidecar } = await import(${source('artifacts/compare.js')}); await readSidecar(dir, 'runs/r1/run.json');`, /size limit/],
  'loadHistoryEvidence': [`const { loadHistoryEvidence } = await import(${source('history/index.js')}); await loadHistoryEvidence(dir, 'runs', 'r1', 'run.json');`, /too large/],
  'boundedRead': [`const { boundedRead } = await import(${source('server/files.js')}); await boundedRead(dir + '/runs/r1/run.json');`, /size limit/],
  'readRun': [`const { readRun } = await import(${source('compare/runs.js')}); await readRun(dir + '/runs', 'r1');`, /size limit/],
  'readProjectFile': [`const { readProjectFile } = await import(${source('design/claude-design.js')}); const { realpath } = await import('node:fs/promises'); await readProjectFile(await realpath(dir), 'runs/r1/run.json', 'page');`, /not a regular file/],
};

test('#727: no reader waits for a FIFO', { skip: process.platform === 'win32' }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'test-kit-fifo-'));
  try {
    await mkdir(join(dir, 'runs/r1'), { recursive: true });
    const fifo = join(dir, 'runs/r1/run.json');
    try { execFileSync('mkfifo', [fifo]); } catch { t.skip('mkfifo is not available'); return; }
    for (const [name, [code, message]] of Object.entries(READERS)) {
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', `const dir = ${JSON.stringify(dir)}; try { ${code} console.log('read'); } catch (error) { console.log(error.message); }`], { encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' });
      assert.equal(result.signal, null, `${name} waits for the FIFO`);
      assert.match(result.stdout, message, name);
    }
    // The files of the store itself: the workflow state and a viewer file behind a valid marker.
    const store = join(dir, 'store');
    await mkdir(join(store, 'runs'), { recursive: true }); await mkdir(join(store, 'reports'));
    const { MARKER_BODY, VIEWER_MARKER } = await import('../../src/export/store-viewer.js');
    await writeFile(join(store, VIEWER_MARKER), MARKER_BODY);
    await writeFile(join(dir, 'test-kit.config.json'), JSON.stringify({ schemaVersion: 1, sides: { local: { origin: 'http://localhost:8080' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'd', width: 200, height: 150 }] }));
    execFileSync('mkfifo', [join(store, 'state.json')]);
    execFileSync('mkfifo', [join(store, 'app.js')]);
    const prune = spawnSync(process.execPath, [cli, 'history', '--prune', '--keep', '1', '--store', 'store'], { cwd: dir, encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' });
    assert.equal(prune.signal, null, 'history --prune waits for the FIFO');
    assert.match(prune.stdout + prune.stderr, /workflow state is not readable/);
    const report = spawnSync(process.execPath, [cli, 'report', '--store', 'store'], { cwd: dir, encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' });
    assert.equal(report.signal, null, 'report waits for the FIFO');
    assert.match(report.stdout + report.stderr, /not a regular file/);
    const viewer = spawnSync(process.execPath, ['--input-type=module', '-e', `const { refreshStoreViewer } = await import(${source('export/store-viewer.js')}); await refreshStoreViewer({ store: ${JSON.stringify(store)} });`], { encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' });
    assert.equal(viewer.signal, null, 'the store viewer waits for the FIFO');
    assert.ok((await lstat(join(store, 'app.js'))).isFile(), 'the viewer file replaces the FIFO');
    const summary = spawnSync(process.execPath, [cli, 'summary', fifo], { encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' });
    assert.equal(summary.signal, null, 'summary waits for the FIFO');
    assert.match(summary.stdout + summary.stderr, /not a regular file/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
