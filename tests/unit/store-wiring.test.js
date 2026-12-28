import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// These tests pin the calls that wire the default store into each command.
// A browser or Lighthouse run is replaced by a stub that fails or returns early.
async function project(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'test-kit-wiring-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const config = join(root, 'test-kit.config.json');
  await writeFile(config, JSON.stringify({ schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 1280, height: 900 }] }));
  return { root, config, store: join(root, 'test-kit') };
}
const ignoreOf = store => readFile(join(store, '.gitignore'), 'utf8');

test('capture gives the default store a .gitignore before it launches the browser', async t => {
  const { capture } = await import('../../src/capture/index.js');
  const f = await project(t);
  const playwright = async () => ({ version: 'stub', chromium: { launch: async () => { throw new Error('no browser'); } } });
  await assert.rejects(capture({ configPath: f.config, side: 'local' }, { playwright }), /Capture stops before completion/);
  assert.equal(await ignoreOf(f.store), '*\n');
});

test('plain perf gives the default store a .gitignore before it measures', async t => {
  const { runPerfCommand } = await import('../../src/cli/perf.js');
  const f = await project(t);
  const runPerformance = async () => { throw new Error('no lighthouse run'); };
  const result = await runPerfCommand({ configPath: f.config, side: 'local', targetIds: ['home'] }, { runPerformance });
  assert.equal(result.exitCode, 1);
  assert.equal(await ignoreOf(f.store), '*\n');
});

test('dispatch refreshes the store viewer after capture and after plain perf', async t => {
  const { dispatch } = await import('../../src/cli/run.js');
  for (const [command, name] of [['capture', 'capture'], ['perf', 'runPerfCommand']]) {
    const f = await project(t);
    await mkdir(join(f.store, 'runs', 'run-a'), { recursive: true });
    await writeFile(join(f.store, 'runs', 'run-a', 'run.json'), JSON.stringify({ at: '2026-01-01T00:00:00.000Z', settingsHash: 'sha256:' + 'a'.repeat(64), state: 'complete', settings: { targets: [{ id: 'home' }] } }));
    const stub = name === 'capture'
      ? { capture: async () => ({ run: { id: 'run-a', state: 'complete' }, manifestPath: 'run.json' }) }
      : { runPerfCommand: async () => ({ output: { id: 'run-a' }, exitCode: 0 }) };
    const options = { config: f.config, side: 'local', targets: 'home' };
    const result = await dispatch({ command, positions: [], options }, stub);
    assert.equal(result.exitCode, 0, command);
    const listing = JSON.parse(await readFile(join(f.store, 'index.json'), 'utf8'));
    assert.deepEqual(listing.runs.map(row => row.id), ['run-a'], command);
  }
});

test('project perf refreshes the viewer of the store it wrote', async t => {
  const { runProjectPerformance } = await import('../../src/workflow/performance.js');
  const f = await project(t);
  const seen = [];
  const dependencies = {
    runPerfCommand: async () => ({ output: { id: 'run-a' }, exitCode: 0 }),
    refreshStoreViewer: async ({ store }) => { seen.push(store); return { warnings: [] }; },
  };
  const result = await runProjectPerformance({ config: f.config, side: 'local', store: 'out-store', targets: 'home' }, {}, dependencies);
  assert.equal(result.exitCode, 0);
  assert.deepEqual(seen, [join(f.root, 'out-store')]);
});

test('project perf works when the config path goes through a symbolic link (#359)', { skip: process.platform === 'win32' }, async t => {
  const { runProjectPerformance } = await import('../../src/workflow/performance.js');
  const { loadConfig } = await import('../../src/config/index.js');
  const { symlink } = await import('node:fs/promises');
  const f = await project(t);
  const linked = join(f.root, 'linked');
  const real = join(f.root, 'real');
  await mkdir(real);
  await writeFile(join(real, 'test-kit.config.json'), await readFile(f.config));
  await symlink(real, linked);
  let runsRoot;
  const dependencies = {
    runPerfCommand: async ({ configPath, baseDir }) => {
      runsRoot = (await loadConfig(configPath)).config.runsRoot;
      assert.equal(baseDir, linked);
      return { output: { id: 'run-a' }, exitCode: 0 };
    },
    refreshStoreViewer: async () => ({ warnings: [] }),
  };
  const result = await runProjectPerformance({ config: join(linked, 'test-kit.config.json'), side: 'local', store: 'test-kit', targets: 'home' }, {}, dependencies);
  assert.equal(result.exitCode, 0);
  assert.equal(runsRoot, 'test-kit/runs');
});

test('diff refreshes the store viewer only when it writes into reports/ of the default store (#566)', async t => {
  const { dispatch } = await import('../../src/cli/run.js');
  const { stat } = await import('node:fs/promises');
  const exists = path => stat(path).then(() => true, () => false);
  for (const [output, refreshed] of [['test-kit/reports/r-1', true], ['elsewhere/r-1', false], ['test-kit/r-1', false]]) {
    const f = await project(t);
    await mkdir(join(f.store, 'runs'), { recursive: true });
    const stub = { compareRuns: async ({ outputDir }) => ({ reportPath: join(outputDir, 'report.json'), exitCode: 0 }) };
    const result = await dispatch({ command: 'diff', positions: ['run-a', 'run-b'], options: { config: f.config, output } }, stub);
    assert.equal(result.exitCode, 0, output);
    assert.equal(await exists(join(f.store, 'index.json')), refreshed, output);
  }
});

// R10.24: one more refresh right after the first write of progress.json.
test('capture and the workflow commands refresh the store viewer at the start of a run', async t => {
  const { capture } = await import('../../src/capture/index.js');
  const { dispatch } = await import('../../src/cli/run.js');
  const { runWorkflow } = await import('../../src/workflow/index.js');
  // The browser stub reads the index: at its launch the run is already listed as running.
  const start = async (f, call) => {
    const at = [];
    const playwright = async () => ({ version: 'stub', chromium: { launch: async () => { at.push(JSON.parse(await readFile(join(f.store, 'index.json'), 'utf8')).runs.map(row => row.progress)); throw new Error('no browser'); } } });
    await assert.rejects(call({ capture: options => capture(options, { playwright }) }), /Capture stops before completion/);
    return at;
  };
  const low = await project(t);
  const [[listed]] = await start(low, stub => dispatch({ command: 'capture', positions: [], options: { config: low.config, side: 'local' } }, stub));
  assert.match(listed, /^runs\/[^/]+\/progress\.json$/);
  const work = await project(t);
  const [[running]] = await start(work, stub => runWorkflow('run', { config: work.config }, stub));
  assert.match(running, /^runs\/[^/]+\/progress\.json$/);
});

test('a refresh that fails at the start of a run is a warning, and an own runsRoot gets none', async t => {
  const { startedRefresh, defaultStartedRefresh } = await import('../../src/workflow/index.js');
  const lines = [];
  await startedRefresh('/store', { warn: line => lines.push(line), refreshStoreViewer: async () => { throw new Error('disk full'); } }).onStarted();
  assert.deepEqual(lines, ['test-kit: warning: the store viewer was not refreshed at the start of the run (disk full).']);
  const f = await project(t);
  assert.equal(typeof (await defaultStartedRefresh(f.config)).onStarted, 'function');
  await writeFile(f.config, JSON.stringify({ ...JSON.parse(await readFile(f.config, 'utf8')), runsRoot: 'own/runs' }));
  assert.equal(await defaultStartedRefresh(f.config), null);
  assert.equal(await defaultStartedRefresh(join(f.root, 'missing.json')), null);
});

test('a command that fails after its start prints the store warnings of the early refresh (R10.16)', async t => {
  const { dispatch } = await import('../../src/cli/run.js');
  const { runWorkflow } = await import('../../src/workflow/index.js');
  const dead = async ({ onStarted }) => { await onStarted(); throw new Error('Capture stops before completion'); };
  for (const call of [(f, more) => dispatch({ command: 'capture', positions: [], options: { config: f.config, side: 'local' } }, more), (f, more) => runWorkflow('run', { config: f.config }, more)]) {
    const f = await project(t);
    await mkdir(join(f.store, 'reports', 'broken'), { recursive: true });
    await writeFile(join(f.store, 'reports', 'broken', 'report.json'), '{"schemaVersion":2}');
    const lines = [];
    await assert.rejects(call(f, { capture: dead, warn: line => lines.push(line) }), /Capture stops/);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /report broken .*listed without a path/);
  }
});

test('after writes the state failed to the progress file when it stops between its capture and its report (R6.44)', async t => {
  const { runWorkflow } = await import('../../src/workflow/index.js');
  const { acceptProgress } = await import('../../src/capture/progress.js');
  const { failEndedProgress } = await import('../../src/capture/progress-file.js');
  const f = await project(t);
  const quiet = { warn: () => {}, refreshStoreViewer: async () => ({ warnings: [] }) };
  const file = id => join(f.store, 'runs', id, 'progress.json');
  const stateOf = async id => acceptProgress(JSON.parse(await readFile(file(id), 'utf8')), id)?.state;
  const captured = (id, command, state = 'complete') => async () => {
    await mkdir(join(f.store, 'runs', id), { recursive: true });
    await writeFile(join(f.store, 'runs', id, 'run.json'), '{}');
    await writeFile(file(id), JSON.stringify({ schemaVersion: 1, runId: id, command, side: 'local', state, startedAt: '2026-12-18T10:00:00.000Z', updatedAt: '2026-12-18T10:00:01.000Z',
      cells: { total: 1, done: 1, failed: 0 }, current: null, estimate: { remainingMs: null, basis: 'none' } }));
    return { run: { id, state, captures: [] } };
  };
  await runWorkflow('before', { config: f.config }, { ...quiet, capture: captured('before-1', 'before') });
  for (const [id, state] of [['after-1', 'complete'], ['after-2', 'partial']]) {
    await assert.rejects(runWorkflow('after', { config: f.config }, { ...quiet, capture: captured(id, 'after', state), compareRuns: async () => { throw new Error('comparison stopped'); } }), /comparison stopped/);
    assert.equal(await stateOf(id), 'failed');
    assert.equal(await readFile(join(f.store, 'runs', id, 'run.json'), 'utf8'), '{}', 'run.json keeps the state of the capture');
  }
  const compareRuns = async input => ({ reportPath: join(input.outputDir, 'report.json') });
  await runWorkflow('after', { config: f.config }, { ...quiet, capture: captured('after-3', 'after'), compareRuns });
  assert.deepEqual([await stateOf('after-3'), await stateOf('before-1')], ['complete', 'complete']);
  // A file that missed its last write still says `running`. The capture is over, so the file ends as `failed` too.
  await captured('after-4', 'after', 'running')();
  const stale = { ...JSON.parse(await readFile(file('after-4'), 'utf8')), current: { targetId: 'home', viewportId: 'desktop', step: 'settle', stepStartedAt: '2026-12-18T10:00:01.000Z' }, estimate: { remainingMs: 500, basis: 'this-run' } };
  await writeFile(file('after-4'), JSON.stringify(stale));
  assert.equal(await failEndedProgress(f.store, 'after-4'), true);
  const ended = JSON.parse(await readFile(file('after-4'), 'utf8'));
  assert.deepEqual([await stateOf('after-4'), ended.current, ended.estimate], ['failed', null, { remainingMs: 0, basis: 'this-run' }]);
  // It changes only a valid file, writes `failed` once, and never throws.
  assert.equal(await failEndedProgress(f.store, 'after-4'), false);
  await writeFile(file('after-4'), '{');
  assert.equal(await failEndedProgress(f.store, 'after-4'), false);
  assert.equal(await failEndedProgress(f.store, 'gone'), false);
  // A write that fails is a warning, and the file keeps its state.
  const lines = [];
  assert.equal(await failEndedProgress(f.store, 'after-3', { warn: line => lines.push(line), move: async () => { throw new Error('disk full'); } }), false);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^Warning PROGRESS_WRITE_FAILED/);
  assert.equal(await stateOf('after-3'), 'complete');
  // The command prints that warning, and its own error stays.
  const printed = [];
  await assert.rejects(runWorkflow('after', { config: f.config }, { ...quiet, warn: line => printed.push(line), capture: captured('after-5', 'after'), compareRuns: async () => { throw new Error('comparison stopped'); }, moveProgress: async () => { throw new Error('disk full'); } }), /comparison stopped/);
  assert.deepEqual(printed, lines);
  for (const id of ['after-1', 'after-3']) assert.deepEqual((await readdir(join(f.store, 'runs', id))).sort(), ['progress.json', 'run.json'], 'no temp file stays');
});

test('after writes the state failed when the capture stops in its cleanup, after its last progress (R6.44)', async t => {
  const { capture } = await import('../../src/capture/index.js');
  const { runWorkflow } = await import('../../src/workflow/index.js');
  const f = await project(t);
  const quiet = { warn: () => {}, refreshStoreViewer: async () => ({ warnings: [] }) };
  // The probe context opens, each cell fails, and the browser does not close.
  let contexts = 0;
  const seen = [];
  const browser = { version: () => 'stub', newContext: async () => { if (contexts++) throw new Error('no page'); return { routeWebSocket() {}, close: async () => {} }; },
    close: async () => { const [id] = await readdir(join(f.store, 'runs')).then(names => names.filter(name => name !== 'before-1' && !name.startsWith('.'))); seen.push(id, JSON.parse(await readFile(join(f.store, 'runs', id, 'progress.json'), 'utf8')).state); throw new Error('browser did not close'); } };
  const before = async () => { await mkdir(join(f.store, 'runs', 'before-1'), { recursive: true }); await writeFile(join(f.store, 'runs', 'before-1', 'run.json'), '{}'); return { run: { id: 'before-1', state: 'complete', captures: [] } }; };
  await runWorkflow('before', { config: f.config }, { ...quiet, capture: before });
  await assert.rejects(runWorkflow('after', { config: f.config }, { ...quiet, capture: options => capture(options, { playwright: async () => ({ version: 'stub', chromium: { launch: async () => browser } }) }), compareRuns: async () => assert.fail('no comparison runs') }), /browser did not close/);
  assert.equal(seen[1], 'partial', 'the capture ended before its cleanup');
  assert.equal(JSON.parse(await readFile(join(f.store, 'runs', seen[0], 'progress.json'), 'utf8')).state, 'failed');
});
