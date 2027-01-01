import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile, symlink, stat, lstat } from 'node:fs/promises';
import { renameSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contrastProblem, refreshStoreViewer, VIEWER_FILES } from '../../src/export/store-viewer.js';
import { ensureStore } from '../../src/workflow/index.js';
import { plainPath, plainPaths } from '../../src/delta/store.js';

const H1 = 'sha256:' + 'a'.repeat(64);
const NOW = new Date('2026-10-20T12:00:00.000Z');

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'test-kit-viewer-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = join(root, 'test-kit');
  await mkdir(store);
  const addRun = async (id, at = '2026-01-01T00:00:00.000Z') => {
    await mkdir(join(store, 'runs', id), { recursive: true });
    await writeFile(join(store, 'runs', id, 'run.json'), JSON.stringify({ at, settingsHash: H1, state: 'complete', settings: { targets: [{ id: 'home' }] } }));
  };
  const addReport = async (id, { evidence = 'shots/a.png' } = {}) => {
    const dir = join(store, 'reports', id);
    await mkdir(join(dir, 'shots'), { recursive: true });
    await writeFile(join(dir, 'report.json'), JSON.stringify({
      schemaVersion: 2, meta: { generated: '2026-01-03T00:00:00.000Z', matchBelow: 3, viewports: [{ id: 'mobile' }] },
      runs: [{ id: 'run-a' }, { id: 'run-b' }], pair: { kind: 'update', aRunId: 'run-a', bRunId: 'run-b' },
      entries: [{ id: 'home', viewports: [{ id: 'mobile', ratio: 0, state: 'complete', artifacts: { screenshot: { a: { src: evidence } } } }] }],
      causes: [], findings: [], rules: {},
    }));
    await writeFile(join(dir, evidence), Buffer.from('png-bytes'));
  };
  const index = async () => JSON.parse(await readFile(join(store, 'index.json'), 'utf8'));
  return { root, store, addRun, addReport, index };
}

test('the refresh writes the viewer files and an index that lists exactly the runs and reports', async t => {
  const f = await fixture(t);
  await f.addRun('run-a'); await f.addRun('run-b', '2026-01-02T00:00:00.000Z'); await f.addReport('rep-1');
  const result = await refreshStoreViewer({ store: f.store, now: NOW });
  for (const name of VIEWER_FILES) assert.ok((await stat(join(f.store, name))).isFile(), name);
  const index = await f.index();
  assert.deepEqual(index.runs.map(row => row.path).sort(), ['runs/run-a/run.json', 'runs/run-b/run.json']);
  assert.deepEqual(index.reports.map(row => row.path), ['reports/rep-1/report.json']);
  assert.deepEqual([result.runCount, result.reportCount], [2, 1]);
  assert.deepEqual((await readdir(f.store)).filter(name => name.endsWith('.tmp')), []);
});

test('an empty store gets a valid empty index', async t => {
  const f = await fixture(t);
  await refreshStoreViewer({ store: f.store, now: NOW });
  const index = await f.index();
  assert.equal(index.schemaVersion, 1);
  assert.deepEqual([index.runs, index.reports], [[], []]);
});

test('a report with raw HTML evidence is listed without a path and warns', async t => {
  const f = await fixture(t);
  await f.addReport('with-html');
  await f.addReport('good');
  const file = join(f.store, 'reports/with-html/report.json');
  const report = JSON.parse(await readFile(file, 'utf8'));
  report.entries[0].viewports[0].artifacts.lighthouse = { state: 'failed', a: { kind: 'lighthouse', reports: [{ json: { kind: 'lighthouse', src: 'lh.json' }, html: { kind: 'lighthouse', src: 'lh.html' } }] } };
  await writeFile(file, JSON.stringify(report));
  await writeFile(join(f.store, 'reports/with-html/lh.json'), '{}');
  await writeFile(join(f.store, 'reports/with-html/lh.html'), '<script>alert(1)</script>');
  const result = await refreshStoreViewer({ store: f.store, now: NOW });
  const rows = Object.fromEntries((await f.index()).reports.map(row => [row.id, row.path]));
  assert.equal(rows.good, 'reports/good/report.json');
  assert.equal(rows['with-html'], null);
  assert.deepEqual(result.unavailable, ['with-html']);
  assert.match(result.warnings[0], /active content/);
});

test('a symlink that leaves the report folder makes the report unavailable', async t => {
  const f = await fixture(t);
  await f.addReport('linked');
  await writeFile(join(f.root, 'outside.png'), 'secret');
  await rm(join(f.store, 'reports/linked/shots/a.png'));
  await symlink(join(f.root, 'outside.png'), join(f.store, 'reports/linked/shots/a.png'));
  const result = await refreshStoreViewer({ store: f.store, now: NOW });
  assert.deepEqual(result.unavailable, ['linked']);
  assert.equal((await f.index()).reports[0].path, null);
  assert.match(result.warnings[0], /linked/);
});

test('an a11y sidecar that fails the file rules makes the report unavailable (R10.81, R6.48)', async t => {
  const f = await fixture(t);
  const sidecar = 'runs/b/a11y/home/mobile.json';
  const make = async (id, body, scope = 'cell') => {
    await f.addReport(id);
    const dir = join(f.store, 'reports', id), file = join(dir, 'report.json');
    const value = JSON.parse(await readFile(file, 'utf8'));
    const artifacts = scope === 'cell' ? value.entries[0].viewports[0].artifacts : (value.entries[0].artifacts = {});
    artifacts.a11y = { state: 'complete', evidence: { src: sidecar, tool: 'test-kit', version: '1.0.0', settingsHash: H1 }, result: { violations: false, checks: 1 } };
    await writeFile(file, JSON.stringify(value));
    await mkdir(join(dir, 'runs/b/a11y/home'), { recursive: true });
    if (body !== null) await writeFile(join(dir, sidecar), body);
    return dir;
  };
  await make('good', '{}');
  await make('limit', ' '.repeat(2 * 1024 * 1024));
  await make('large', ' '.repeat(2 * 1024 * 1024 + 1));
  await make('missing', null);
  await make('target', null, 'target');
  // The link stays inside the folder of the report: the rule refuses it too.
  await writeFile(join(await make('link', null), 'other.json'), '{}');
  await symlink('../../../../other.json', join(f.store, 'reports/link', sidecar));
  const folder = await make('folder', null);
  await rm(join(folder, 'runs/b/a11y/home'), { recursive: true });
  await mkdir(join(folder, 'real'));
  await writeFile(join(folder, 'real/mobile.json'), '{}');
  await symlink('../../../real', join(folder, 'runs/b/a11y/home'));
  const result = await refreshStoreViewer({ store: f.store, now: NOW });
  assert.deepEqual([...result.unavailable].sort(), ['folder', 'large', 'link', 'missing', 'target']);
  assert.match(result.warnings.join('\n'), /report link has missing or oversized evidence, or a symbolic link in its path \(runs\/b\/a11y\/home\/mobile\.json\)/);
  const paths = Object.fromEntries((await f.index()).reports.map(row => [row.id, row.path]));
  assert.deepEqual([paths.good, paths.limit, paths.link], ['reports/good/report.json', 'reports/limit/report.json', null]);
});

test('the index checks every a11y sidecar of a large report (R10.81)', async t => {
  const f = await fixture(t);
  await f.addReport('many');
  const dir = join(f.store, 'reports/many'), file = join(dir, 'report.json');
  const value = JSON.parse(await readFile(file, 'utf8'));
  value.entries = Array.from({ length: 130 }, (_, n) => ({ id: `p${n}`, viewports: [{ id: 'mobile', ratio: 0, state: 'complete', artifacts: { a11y: { state: 'complete', evidence: { src: `a11y/p${n}.json`, tool: 'test-kit', version: '1.0.0', settingsHash: H1 }, result: { violations: false, checks: 1 } } } }] }));
  await writeFile(file, JSON.stringify(value));
  await mkdir(join(dir, 'a11y'));
  for (let n = 0; n < 130; n++) await writeFile(join(dir, `a11y/p${n}.json`), '{}');
  assert.deepEqual((await refreshStoreViewer({ store: f.store, now: NOW })).unavailable, []);
  await rm(join(dir, 'a11y/p129.json'));
  assert.match((await refreshStoreViewer({ store: f.store, now: NOW })).warnings.join('\n'), /\(a11y\/p129\.json\)/);
});

test('a pass over many files checks each file, and a new pass sees a changed folder (R10.16, R10.81, #646)', async t => {
  const f = await fixture(t);
  await mkdir(join(f.store, 'a/b'), { recursive: true });
  for (const name of ['one', 'two', 'three']) await writeFile(join(f.store, 'a/b', name), name);
  await symlink('one', join(f.store, 'a/b/link'));
  const pass = plainPaths(f.store);
  assert.equal((await pass(join(f.store, 'a/b/one'))).size, 3);
  // The folder is known now. Each file still gets its own check.
  await rm(join(f.store, 'a/b/two'));
  await assert.rejects(pass(join(f.store, 'a/b/two')), /does not exist/);
  await assert.rejects(pass(join(f.store, 'a/b/link')), /symbolic link/);
  await assert.rejects(pass(join(f.store, 'a/b')), /not a regular file/);
  await assert.rejects(pass(join(f.store, 'a/b/one/deeper')), /not a regular file/);
  // A path outside the root, and the root itself, never pass.
  await writeFile(join(f.root, 'outside'), 'x');
  await assert.rejects(pass(join(f.store, '../outside')), /not a regular file/);
  await assert.rejects(pass(f.store), /not a regular file/);
  // The folder becomes a link to a folder with the same files: a new pass refuses each file in it.
  await rename(join(f.store, 'a/b'), join(f.store, 'a/real'));
  await symlink('real', join(f.store, 'a/b'));
  assert.equal(await pass.changedFolder(), join(f.store, 'a/b'));
  const next = plainPaths(f.store);
  for (const name of ['one', 'three']) await assert.rejects(next(join(f.store, 'a/b', name)), /symbolic link/);
  await assert.rejects(plainPath(f.store, join(f.store, 'a/b/one')), /symbolic link/);
  // The root itself is checked, also when it is written with a slash at its end.
  assert.equal((await plainPath(f.store + '/', join(f.store, 'a/real/one'))).size, 3);
  await symlink('test-kit', join(f.root, 'alias'));
  await assert.rejects(plainPath(join(f.root, 'alias'), join(f.root, 'alias/a/real/one')), /symbolic link/);
});

test('a pass checks each shared folder twice, and refuses a folder that changes during the pass (R10.81, #646)', async t => {
  const f = await fixture(t);
  await mkdir(join(f.store, 'a11y/home'), { recursive: true });
  // 130 files are three batches of 64, so the last files are checked after the folder is known.
  const names = Array.from({ length: 130 }, (_, n) => `a11y/home/p${n}.json`);
  for (const name of names) await writeFile(join(f.store, name), '{}');
  const report = { entries: names.map(src => ({ viewports: [{ artifacts: { a11y: { evidence: { src } } } }] })) };
  const calls = new Map();
  const count = async path => { calls.set(path, (calls.get(path) ?? 0) + 1); return lstat(path); };
  assert.equal(await contrastProblem(f.store, report, { stat: count }), null);
  // Without the shared answer each folder would be checked 130 times.
  assert.deepEqual(['', 'a11y', 'a11y/home'].map(name => calls.get(join(f.store, name))), [2, 2, 2]);
  assert.ok(names.every(name => calls.get(join(f.store, name)) === 1));
  // The reason names a file of the folder that changed: not the first file, and not a folder with a longer name.
  await mkdir(join(f.store, 'a11y/home-2'));
  await writeFile(join(f.store, 'a11y/home-2/p.json'), '{}');
  report.entries.unshift({ viewports: [{ artifacts: { a11y: { evidence: { src: 'a11y/home-2/p.json' } } } }] });
  // The folder turns into a link to the same files after the first batch, in one step. Every file still looks right.
  let swapped = false;
  const swap = async path => {
    if (!swapped && path === join(f.store, names[64])) {
      swapped = true;
      renameSync(join(f.store, 'a11y/home'), join(f.store, 'real'));
      symlinkSync('../real', join(f.store, 'a11y/home'));
    }
    return lstat(path);
  };
  assert.match(await contrastProblem(f.store, report, { stat: swap }), /symbolic link in its path \(a11y\/home\/p\d+\.json\)/);
  assert.equal(swapped, true);
});

test('a pass runs a bounded number of checks at once, also with one folder for each sidecar (R10.81, #646)', async t => {
  const f = await fixture(t);
  const names = Array.from({ length: 200 }, (_, n) => `a11y/p${n}/mobile.json`);
  await Promise.all(names.map(async name => { await mkdir(join(f.store, name, '..'), { recursive: true }); await writeFile(join(f.store, name), '{}'); }));
  const report = { entries: names.map(src => ({ viewports: [{ artifacts: { a11y: { evidence: { src } } } }] })) };
  let open = 0, most = 0, folderChecks = 0;
  const stat = async path => {
    most = Math.max(most, ++open);
    if (!path.endsWith('.json')) folderChecks++;
    try { return await lstat(path); } finally { open--; }
  };
  assert.equal(await contrastProblem(f.store, report, { stat }), null);
  assert.ok(most <= 64, `at most 64 checks at once, got ${most}`);
  // The root, a11y and the 200 folders, twice each: the last part of the folders is checked again too.
  assert.equal(folderChecks, 2 * 202);
  const last = join(f.store, 'a11y/p199');
  let seen = 0;
  assert.match(await contrastProblem(f.store, report, { stat: path => (path === last && ++seen === 2 ? Promise.reject(new Error('gone')) : lstat(path)) }), /\(a11y\/p199\/mobile\.json\)/);
});

test('the next refresh finds a sidecar folder that became a symbolic link (R10.81, #646)', async t => {
  const f = await fixture(t);
  await f.addReport('rep-1');
  const dir = join(f.store, 'reports/rep-1'), file = join(dir, 'report.json');
  const value = JSON.parse(await readFile(file, 'utf8'));
  value.entries = ['p1', 'p2'].map(id => ({ id, viewports: [{ id: 'mobile', ratio: 0, state: 'complete', artifacts: { a11y: { state: 'complete', evidence: { src: `a11y/${id}.json`, tool: 'test-kit', version: '1.0.0', settingsHash: H1 }, result: { violations: false, checks: 1 } } } }] }));
  await writeFile(file, JSON.stringify(value));
  await mkdir(join(dir, 'a11y'));
  for (const id of ['p1', 'p2']) await writeFile(join(dir, `a11y/${id}.json`), '{}');
  assert.deepEqual((await refreshStoreViewer({ store: f.store, now: NOW })).unavailable, []);
  await rename(join(dir, 'a11y'), join(dir, 'real'));
  await symlink('real', join(dir, 'a11y'));
  assert.deepEqual((await refreshStoreViewer({ store: f.store, now: NOW })).unavailable, ['rep-1']);
});

test('a report.json that is a symbolic link, inside the store, is listed without a path (R10.60, R11.31)', async t => {
  const f = await fixture(t);
  await f.addReport('rep-1');
  await mkdir(join(f.store, 'reports', 'rep-2'), { recursive: true });
  await symlink(join(f.store, 'reports', 'rep-1', 'report.json'), join(f.store, 'reports', 'rep-2', 'report.json'));
  const result = await refreshStoreViewer({ store: f.store, now: NOW });
  const rows = Object.fromEntries((await f.index()).reports.map(row => [row.id, row.path]));
  assert.deepEqual(rows, { 'rep-1': 'reports/rep-1/report.json', 'rep-2': null });
  assert.deepEqual(result.unavailable, ['rep-2']);
  assert.match(result.warnings[0], /rep-2 fails the file checks of R11\.31/);
});

test('a write fault keeps the previous index.json and leaves no temp file', async t => {
  const f = await fixture(t);
  await f.addRun('run-a');
  await refreshStoreViewer({ store: f.store, now: NOW });
  const before = await readFile(join(f.store, 'index.json'), 'utf8');
  await f.addRun('run-b');
  const fs = { rename: async (from, to) => { if (to.endsWith('index.json')) throw new Error('disk full'); return rename(from, to); } };
  await assert.rejects(refreshStoreViewer({ store: f.store, now: NOW, fs }), /disk full/);
  assert.equal(await readFile(join(f.store, 'index.json'), 'utf8'), before);
  assert.deepEqual((await readdir(f.store)).filter(name => name.endsWith('.tmp')), []);
  const failing = { writeFile: async (path, ...rest) => { if (path.includes('.tmp')) throw new Error('no space'); return writeFile(path, ...rest); } };
  await assert.rejects(refreshStoreViewer({ store: f.store, now: NOW, fs: failing }), /no space/);
  assert.equal(await readFile(join(f.store, 'index.json'), 'utf8'), before);
});

test('viewer files are copied only when their bytes differ', async t => {
  const f = await fixture(t);
  await refreshStoreViewer({ store: f.store, now: NOW });
  const first = (await stat(join(f.store, 'app.js'))).mtimeMs;
  await new Promise(done => setTimeout(done, 20));
  await refreshStoreViewer({ store: f.store, now: NOW });
  assert.equal((await stat(join(f.store, 'app.js'))).mtimeMs, first);
  await writeFile(join(f.store, 'app.js'), 'stale');
  await refreshStoreViewer({ store: f.store, now: NOW });
  assert.notEqual(await readFile(join(f.store, 'app.js'), 'utf8'), 'stale');
});

test('two concurrent refreshes with a run added between still list every run', async t => {
  const f = await fixture(t);
  await f.addRun('run-a');
  let added = false;
  const fs = { rename: async (from, to) => { if (to.endsWith('index.json') && !added) { added = true; await f.addRun('run-late'); } return rename(from, to); } };
  await Promise.all([refreshStoreViewer({ store: f.store, now: NOW, fs }), refreshStoreViewer({ store: f.store, now: NOW })]);
  const index = await f.index();
  assert.deepEqual(index.runs.map(row => row.id).sort(), ['run-a', 'run-late']);
});

test('a refresh that renames last with a stale scan does not leave a stale index.json', async t => {
  const f = await fixture(t);
  await f.addRun('run-a');
  let held = false;
  let finishedB;
  const fs = {
    rename: async (from, to) => {
      if (to.endsWith('index.json') && !held) {
        held = true;
        // A has scanned one run. B adds a second run and completes. Then A renames its stale index.
        await f.addRun('run-b');
        finishedB = await refreshStoreViewer({ store: f.store, now: NOW });
      }
      return rename(from, to);
    },
  };
  await refreshStoreViewer({ store: f.store, now: NOW, fs });
  assert.equal(finishedB.runCount, 2);
  assert.deepEqual((await f.index()).runs.map(row => row.id).sort(), ['run-a', 'run-b']);
});

test('a store that changes on every rescan: the last scan is written and a warning says it did not settle', async t => {
  const f = await fixture(t);
  await f.addRun('run-0');
  let count = 0;
  const fs = { rename: async (from, to) => { if (to.endsWith('index.json')) await f.addRun(`run-${++count}`); return rename(from, to); } };
  const result = await refreshStoreViewer({ store: f.store, now: NOW, fs });
  assert.match(result.warnings.join('\n'), /index\.json did not settle after 4 rounds/);
  // The file lists every run the last scan saw: the last write is of the last scan, not of the one before.
  const listed = (await f.index()).runs.map(row => row.id);
  assert.equal(listed.length, result.runCount);
  assert.ok(listed.length >= 5, listed.join());
});

test('deleting the store and running again recreates the viewer, and .gitignore stays', async t => {
  const f = await fixture(t);
  const config = join(f.root, 'test-kit.config.json');
  const store = await ensureStore({ config });
  await refreshStoreViewer({ store, now: NOW });
  assert.equal(await readFile(join(store, '.gitignore'), 'utf8'), '*\n');
  await rm(store, { recursive: true });
  const again = await ensureStore({ config });
  await refreshStoreViewer({ store: again, now: NOW });
  for (const name of [...VIEWER_FILES, 'index.json', '.gitignore']) assert.ok((await stat(join(again, name))).isFile(), name);
});

test('a workflow command refreshes the viewer, and a failed refresh is only a warning', async t => {
  const { runWorkflow } = await import('../../src/workflow/index.js');
  const f = await fixture(t);
  const config = join(f.root, 'test-kit.config.json');
  await writeFile(config, JSON.stringify({ schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 1280, height: 900 }] }));
  const capture = async () => { await f.addRun('run-a'); return { run: { id: 'run-a', state: 'complete' } }; };
  const result = await runWorkflow('run', { config }, { capture, summarizeRunFeedback: async () => ({}) });
  assert.equal(result.exitCode, 0);
  assert.deepEqual((await f.index()).runs.map(row => row.id), ['run-a']);
  const broken = await runWorkflow('run', { config }, { capture, summarizeRunFeedback: async () => ({}), refreshStoreViewer: async () => { throw new Error('boom'); } });
  assert.equal(broken.exitCode, 0);
  assert.match(broken.stderr.join(''), /not refreshed \(boom\)/);
});

test('a report command refreshes the viewer (#312)', async t => {
  const { runWorkflow } = await import('../../src/workflow/index.js');
  const f = await fixture(t);
  const config = join(f.root, 'test-kit.config.json');
  await writeFile(config, JSON.stringify({ schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 1280, height: 900 }] }));
  await f.addRun('run-a'); await f.addReport('rep-1');
  const result = await runWorkflow('report', { config, run: 'rep-1' }, { serve: async () => ({ origin: 'http://127.0.0.1:4567' }) });
  assert.equal(result.exitCode, 0);
  const listing = await f.index();
  assert.deepEqual(listing.runs.map(row => row.id), ['run-a']);
  assert.deepEqual(listing.reports.map(row => row.id), ['rep-1']);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
async function designProject(t, extra = {}) {
  const f = await fixture(t);
  await mkdir(join(f.root, 'design'));
  await writeFile(join(f.root, 'design/home.png'), PNG);
  const config = join(f.root, 'test-kit.config.json');
  await writeFile(config, JSON.stringify({ schemaVersion: 1, sides: { figma: { kind: 'design', provider: 'files', root: 'design' } }, targets: [{ id: 'home', kind: 'page', path: '/', design: { mobile: 'home.png' } }], viewports: [{ id: 'mobile', width: 1, height: 1 }], artifacts: ['screenshot'], checks: [], ...extra }));
  return { ...f, config };
}

test('import with the default runsRoot lists the new run in index.json; an explicit runsRoot writes no viewer files (#312)', async t => {
  const { dispatch } = await import('../../src/cli/run.js');
  const f = await designProject(t);
  const imported = await dispatch({ command: 'import', positions: [], options: { config: f.config, side: 'figma' } });
  assert.equal(imported.exitCode, 0);
  assert.deepEqual((await f.index()).runs.map(row => row.id), [imported.output.id]);
  for (const name of VIEWER_FILES) assert.ok((await stat(join(f.store, name))).isFile(), name);
  const own = await designProject(t, { runsRoot: 'out/runs' });
  await dispatch({ command: 'import', positions: [], options: { config: own.config, side: 'figma' } });
  assert.deepEqual(await readdir(join(own.root, 'out')), ['runs']);
  assert.deepEqual(await readdir(join(own.root, 'test-kit')), []);
});

test('capture and plain perf results refresh the viewer for the default runsRoot only, and a failed refresh is a warning (#312)', async t => {
  const { refreshDefaultStoreViewer } = await import('../../src/workflow/index.js');
  const f = await designProject(t);
  await f.addRun('run-a');
  const result = { output: { id: 'run-a' }, exitCode: 1 };
  const done = await refreshDefaultStoreViewer(result, f.config);
  assert.deepEqual(done.output, result.output);
  assert.equal(done.exitCode, 1);
  assert.deepEqual((await f.index()).runs.map(row => row.id), ['run-a']);
  const own = await designProject(t, { runsRoot: 'out/runs' });
  assert.deepEqual(await refreshDefaultStoreViewer(result, own.config), result);
  await assert.rejects(stat(join(own.root, 'test-kit', 'index.json')));
  const broken = await refreshDefaultStoreViewer(result, f.config, { refreshStoreViewer: async () => { throw new Error('boom'); } });
  assert.equal(broken.exitCode, 1);
  assert.deepEqual(broken.output, result.output);
  assert.match(broken.stderr.join(''), /not refreshed \(boom\)/);
});

test('a store with a foreign viewer file and no marker is left untouched; a store the viewer made keeps refreshing (#312)', async t => {
  const f = await fixture(t);
  await f.addRun('run-a');
  await writeFile(join(f.store, 'index.html'), 'foreign page');
  const result = await refreshStoreViewer({ store: f.store, now: NOW });
  assert.match(result.warnings.join(''), /store .* holds files the viewer did not write; the viewer was not written/);
  assert.equal(await readFile(join(f.store, 'index.html'), 'utf8'), 'foreign page');
  assert.deepEqual((await readdir(f.store)).sort(), ['index.html', 'runs']);
  await rm(join(f.store, 'index.html'));
  const first = await refreshStoreViewer({ store: f.store, now: NOW });
  assert.deepEqual(first.warnings, []);
  assert.deepEqual(JSON.parse(await readFile(join(f.store, '.test-kit-viewer'), 'utf8')), { tool: 'test-kit', kind: 'store-viewer', schemaVersion: 1 });
  await f.addRun('run-b', '2026-01-02T00:00:00.000Z');
  assert.deepEqual((await refreshStoreViewer({ store: f.store, now: NOW })).warnings, []);
  assert.deepEqual((await f.index()).runs.map(row => row.id).sort(), ['run-a', 'run-b']);
});

test('a foreign index.json alone also blocks the viewer, and deleting the store recreates marker and viewer (#312)', async t => {
  const f = await fixture(t);
  await writeFile(join(f.store, 'index.json'), '{"mine":true}');
  const blocked = await refreshStoreViewer({ store: f.store, now: NOW });
  assert.equal(blocked.warnings.length, 1);
  assert.equal(await readFile(join(f.store, 'index.json'), 'utf8'), '{"mine":true}');
  await rm(f.store, { recursive: true });
  await mkdir(f.store);
  await refreshStoreViewer({ store: f.store, now: NOW });
  for (const name of [...VIEWER_FILES, 'index.json', '.test-kit-viewer']) assert.ok((await stat(join(f.store, name))).isFile(), name);
});

test('only an exact, regular marker file proves ownership; any other marker blocks the write (#312)', async t => {
  for (const [label, make] of [
    ['empty', store => writeFile(join(store, '.test-kit-viewer'), '')],
    ['malformed', store => writeFile(join(store, '.test-kit-viewer'), '{not json')],
    ['wrong version', store => writeFile(join(store, '.test-kit-viewer'), JSON.stringify({ tool: 'test-kit', kind: 'store-viewer', schemaVersion: 2 }) + '\n')],
    ['directory', store => mkdir(join(store, '.test-kit-viewer'))],
    ['symlink', async store => { const real = join(store, '..', 'real-marker'); await writeFile(real, JSON.stringify({ tool: 'test-kit', kind: 'store-viewer', schemaVersion: 1 }) + '\n'); await symlink(real, join(store, '.test-kit-viewer')); }],
  ]) {
    const f = await fixture(t);
    await make(f.store);
    await writeFile(join(f.store, 'index.html'), 'project page');
    const result = await refreshStoreViewer({ store: f.store, now: NOW });
    assert.equal(await readFile(join(f.store, 'index.html'), 'utf8'), 'project page', label);
    assert.ok(result.warnings.some(line => /did not write/.test(line)), label);
  }
});

test('a foreign file that appears after the ownership check is never overwritten (#312)', async t => {
  for (const name of ['index.html', 'index.json']) {
    const f = await fixture(t);
    await f.addRun('run-a');
    let injected = false;
    // The claim checks index.json last; the foreign file appears right after that check said "missing".
    const fs = { lstat: async path => {
      const result = await lstat(path).then(info => ({ info }), error => ({ error }));
      if (!injected && path === join(f.store, 'index.json') && result.error?.code === 'ENOENT') { injected = true; await writeFile(join(f.store, name), 'project file'); }
      if (result.error) throw result.error;
      return result.info;
    } };
    const out = await refreshStoreViewer({ store: f.store, now: NOW, fs });
    assert.equal(injected, true, name);
    assert.equal(await readFile(join(f.store, name), 'utf8'), 'project file', name);
    assert.ok(out.warnings.some(line => /did not write/.test(line)), name);
    // The blocked claim withdrew its marker and its files, so the next refresh still sees a foreign store.
    assert.deepEqual((await readdir(f.store)).filter(entry => entry === '.test-kit-viewer' || entry === 'app.js'), [], name);
    const again = await refreshStoreViewer({ store: f.store, now: NOW });
    assert.equal(await readFile(join(f.store, name), 'utf8'), 'project file', name);
    assert.ok(again.warnings.some(line => /did not write/.test(line)), name);
  }
});

test('a symlinked marker is foreign even when its size and target content match (#312)', async t => {
  const f = await fixture(t);
  const body = JSON.stringify({ tool: 'test-kit', kind: 'store-viewer', schemaVersion: 1 }) + '\n';
  // lstat reports a symlink's size as the length of its target path. Make that length equal the marker size.
  await mkdir(join(f.root, 'm'));
  const link = '../m/' + 'x'.repeat(Buffer.byteLength(body) - '../m/'.length);
  assert.equal(Buffer.byteLength(link), Buffer.byteLength(body));
  await writeFile(join(f.store, link), body);
  await symlink(link, join(f.store, '.test-kit-viewer'));
  assert.equal((await lstat(join(f.store, '.test-kit-viewer'))).size, Buffer.byteLength(body));
  await writeFile(join(f.store, 'index.html'), 'project page');
  const out = await refreshStoreViewer({ store: f.store, now: NOW });
  assert.equal(await readFile(join(f.store, 'index.html'), 'utf8'), 'project page');
  assert.ok(out.warnings.some(line => /did not write/.test(line)));
});

test('a withdraw that fails to remove a viewer file still removes the marker first (#312)', async t => {
  const f = await fixture(t);
  let injected = false;
  const fs = {
    lstat: async path => {
      const result = await lstat(path).then(info => ({ info }), error => ({ error }));
      if (!injected && path === join(f.store, 'index.json') && result.error?.code === 'ENOENT') { injected = true; await writeFile(join(f.store, 'style.css'), 'project css'); }
      if (result.error) throw result.error;
      return result.info;
    },
    rm: async (path, options) => { if (path.endsWith('app.js')) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return rm(path, options); },
  };
  await assert.rejects(refreshStoreViewer({ store: f.store, now: NOW, fs }), /busy/);
  assert.equal((await readdir(f.store)).includes('.test-kit-viewer'), false);
  const again = await refreshStoreViewer({ store: f.store, now: NOW });
  assert.equal(await readFile(join(f.store, 'style.css'), 'utf8'), 'project css');
  assert.ok(again.warnings.some(line => /did not write/.test(line)));
});

test('the store index preview keeps the raw difference path, which is in the report directory (R10.13, #391)', async t => {
  const f = await fixture(t);
  await f.addRun('run-a'); await f.addRun('run-b');
  const dir = join(f.store, 'reports', 'rep-d');
  await mkdir(join(dir, 'diff/home'), { recursive: true });
  await writeFile(join(dir, 'report.json'), JSON.stringify({
    schemaVersion: 2, meta: { generated: '2026-01-03T00:00:00.000Z', matchBelow: 3, viewports: [{ id: 'mobile' }] },
    runs: [{ id: 'run-a', side: 'reference' }, { id: 'run-b', side: 'styleguide' }], pair: { kind: 'adhoc', aRunId: 'run-a', bRunId: 'run-b' },
    entries: [{ id: 'home', viewports: [{ id: 'mobile', ratio: 0.04, state: 'complete', artifacts: { screenshot: { diff: { ratio: 0.04, src: 'diff/home/mobile.png' } } } }] }],
    causes: [], findings: [], rules: {},
  }));
  await writeFile(join(dir, 'diff/home/mobile.png'), Buffer.from('png-bytes'));
  await refreshStoreViewer({ store: f.store, now: NOW });
  const entry = (await f.index()).reports.find(row => row.id === 'rep-d');
  assert.equal(entry.title, 'reference → styleguide');
  assert.deepEqual(entry.preview, { targetId: 'home', viewportId: 'mobile', ratio: 0.04, src: 'diff/home/mobile.png', focus: null });
  assert.ok((await stat(join(dir, entry.preview.src))).isFile());
});

// R10.13, R10.24: the running run of the index.
const OLD_RUN = '2026-12-18T09-00-00-000Z-10-abcdef0';
const NEW_RUN = '2026-12-18T10-00-00-000Z-11-abcdef0';
const progressOf = (runId, more = {}) => ({ schemaVersion: 1, runId, command: 'after', side: 'local', state: 'running', startedAt: '2026-12-18T10:00:00.000Z', updatedAt: '2026-12-18T10:00:01.000Z',
  cells: { total: 2, done: 0, failed: 0 }, current: null, estimate: { remainingMs: null, basis: 'none' }, ...more });

test('the index names the progress file of the newest run while it says running (R10.13)', async t => {
  const f = await fixture(t);
  await f.addRun(OLD_RUN); await f.addRun(NEW_RUN); await f.addRun('zz-imported');
  const file = join(f.store, 'runs', NEW_RUN, 'progress.json');
  const listed = async () => { await refreshStoreViewer({ store: f.store, now: NOW }); return Object.fromEntries((await f.index()).runs.map(row => [row.id, row.progress])); };
  const none = { [OLD_RUN]: null, [NEW_RUN]: null, 'zz-imported': null };
  await writeFile(join(f.store, 'runs', OLD_RUN, 'progress.json'), JSON.stringify(progressOf(OLD_RUN)));
  assert.deepEqual(await listed(), none, 'an older run never has a progress');
  await writeFile(file, JSON.stringify(progressOf(NEW_RUN)));
  assert.deepEqual(await listed(), { ...none, [NEW_RUN]: `runs/${NEW_RUN}/progress.json` });
  for (const [name, text] of [['an ended run', JSON.stringify(progressOf(NEW_RUN, { state: 'complete' }))], ['the file of another run', JSON.stringify(progressOf(OLD_RUN))],
    ['an unknown key', JSON.stringify({ ...progressOf(NEW_RUN), more: 1 })], ['no JSON', '{'], ['a file above 64 KiB', JSON.stringify(progressOf(NEW_RUN)) + ' '.repeat(64 * 1024)]]) {
    await writeFile(file, text);
    assert.deepEqual(await listed(), none, name);
  }
  await writeFile(join(f.root, 'elsewhere.json'), JSON.stringify(progressOf(NEW_RUN)));
  await rm(file); await symlink(join(f.root, 'elsewhere.json'), file);
  assert.deepEqual(await listed(), none, 'a symbolic link');
});
