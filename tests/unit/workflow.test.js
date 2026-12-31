import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, rm, mkdir, symlink, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { loadConfig } from '../../src/config/index.js';
import { publishHistory } from '../../src/export/publish.js';
import { runWorkflow, selectConfig, loopbackOrigin, resolveStore, ensureStore, parseDdevDescription, pairKind } from '../../src/workflow/index.js';
const config = { schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }, { id: 'contact', kind: 'page', path: '/contact' }], viewports: [{ id: 'desktop', width: 1280, height: 900 }, { id: 'mobile', width: 390, height: 844 }], artifacts: ['screenshot'], checks: [] };
async function fixture(t) {
 const dir = await mkdtemp(join(tmpdir(), 'test-kit-workflow-'));
 t.after(() => rm(dir, { recursive: true, force: true }));
 const file = join(dir, 'test-kit.config.json'); await writeFile(file, JSON.stringify(config));
 return { dir, options: { config: file } };
}
test('selection retains paths and isolates a component viewport', () => {
 const selected = selectConfig(config, { target: 'home', selector: '#header', viewport: 'mobile' });
 assert.equal(selected.targets[0].selector, '#header'); assert.equal(selected.viewports.length, 1); assert.equal(config.targets[0].kind, 'page');
 assert.throws(() => selectConfig(config, { path: '//remote.test' }));
 assert.throws(() => selectConfig(config, { target: 'missing' }));
 assert.throws(() => selectConfig(config, { selector: '#header', suite: 'content', target: 'home' }));
});
test('suite all uses the normalized default artifacts when the config has no artifacts key', () => {
 const { artifacts, ...bare } = config;
 assert.equal(selectConfig(bare, {}).artifacts.join(), 'screenshot');
 assert.equal(selectConfig(bare, { suite: 'all' }).artifacts.join(), 'screenshot');
 assert.equal(selectConfig({ ...bare, artifacts: ['screenshot', 'status'] }, {}).artifacts.join(), 'screenshot,status');
 assert.throws(() => selectConfig(bare, { suite: 'nope' }), /Unknown suite/);
});
test('--artifacts replaces the artifact list of the suite for one run (R5.20, #443)', () => {
 assert.equal(selectConfig(config, { artifacts: 'content,status' }).artifacts.join(), 'content,status');
 assert.equal(selectConfig(config, { artifacts: 'content', checks: 'expect-text' }).checks.join(), 'expect-text');
 assert.equal(config.artifacts.join(), 'screenshot');
 assert.throws(() => selectConfig(config, { artifacts: 'screenshot', checks: 'expect-text' }), /content artifact/);
 assert.throws(() => selectConfig(config, { artifacts: 'content', suite: 'visual' }), /without --suite and --selector/);
 assert.throws(() => selectConfig(config, { artifacts: 'content', target: 'home', selector: '#header' }), /without --suite and --selector/);
 assert.throws(() => selectConfig(config, { artifacts: 'content,content' }), /Invalid artifact selection/);
 assert.throws(() => selectConfig(config, { artifacts: 'behavior' }), /Configure behavior/);
});
test('run captures the --artifacts list, and before and after refuse it (R5.20)', async t => {
 const { options } = await fixture(t); let captured;
 const result = await runWorkflow('run', { ...options, artifacts: 'content,status' }, { capture: async input => { captured = JSON.parse(await readFile(input.configPath)).artifacts; return { run: { id: 'run-1', state: 'complete' }, manifestPath: 'evidence' }; }, summarizeRunFeedback: async () => ({ state: 'match' }) });
 assert.equal(result.exitCode, 0); assert.deepEqual(captured, ['content', 'status']);
 assert.equal(JSON.parse(await readFile(options.config)).artifacts.join(), 'screenshot');
 for (const command of ['before', 'after']) await assert.rejects(runWorkflow(command, { ...options, artifacts: 'content' }, { capture: () => assert.fail('No capture') }), /Only run takes --artifacts/);
});
test('DDEV rejects remote origins and store rejects traversal', () => {
 assert.equal(loopbackOrigin({ raw: { services: { web: { host_http_url: 'http://127.0.0.1:1234' } } } }), 'http://127.0.0.1:1234');
 assert.throws(() => loopbackOrigin({ raw: { services: { web: { host_http_url: 'https://example.test' } } } }));
 for (const store of ['../outside', '/tmp/store', 'a/../b']) assert.throws(() => resolveStore({ store }));
});
test('run retains partial evidence without making a comparison', async t => {
 const { dir, options } = await fixture(t); let runtime;
 const result = await runWorkflow('run', options, { capture: async input => { runtime = input.configPath; assert.equal(join(dir, 'test-kit', 'runs'), join(dir, JSON.parse(await readFile(runtime)).runsRoot)); return { run: { id: 'partial-1', state: 'partial' }, manifestPath: 'evidence' }; }, summarizeRunFeedback: async () => ({ state: 'incomplete' }), compareRuns: () => assert.fail('No fabricated pair') });
 assert.equal(result.exitCode, 1); assert.equal(result.output.id, 'partial-1'); assert.equal((await readdir(dir)).some(name => name.includes('runtime')), false);
});
test('run, before and after print the lazy-image warning line on stderr and keep stdout clean (R5.11)', async t => {
 const { dir, options } = await fixture(t);
 const captures = [{ warnings: [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 3 }] }];
 const feedback = async () => ({ state: 'complete' });
 const ran = await runWorkflow('run', options, { capture: async () => ({ run: { id: 'run-1', state: 'complete', captures }, manifestPath: 'evidence' }), summarizeRunFeedback: feedback });
 assert.equal(ran.stderr.length, 1); assert.match(ran.stderr[0], /^Warning LAZY_IMAGES_NOT_SWEPT: 1 capture holds .*\(3 in all\)/);
 assert.equal(JSON.stringify(ran.output).includes('Warning'), false);
 const quiet = await runWorkflow('run', options, { capture: async () => ({ run: { id: 'run-2', state: 'complete', captures: [{}] } }), summarizeRunFeedback: feedback });
 assert.equal((quiet.stderr ?? []).some(line => line.startsWith('Warning ')), false);
 const before = await runWorkflow('before', options, { capture: async () => { await mkdir(join(dir, 'test-kit/runs/before-1'), { recursive: true }); await writeFile(join(dir, 'test-kit/runs/before-1/run.json'), '{}'); return { run: { id: 'before-1', state: 'complete', captures } }; } });
 assert.match(before.stderr[0], /^Warning LAZY_IMAGES_NOT_SWEPT:/);
 const after = await runWorkflow('after', options, { capture: async () => ({ run: { id: 'after-1', state: 'complete', captures } }), compareRuns: async input => ({ reportPath: join(input.outputDir, 'report.json') }) });
 assert.match(after.stderr[0], /^Warning LAZY_IMAGES_NOT_SWEPT:/);
});
test('run, before and after print one stderr line for each failed cell and keep stdout clean (R5.16)', async t => {
 const { dir, options } = await fixture(t);
 const captures = [{ targetId: 'home', viewportId: 'desktop', state: 'captured', artifacts: {} }, { targetId: 'contact', viewportId: 'mobile', state: 'failed', statusCode: 404, finalPath: '/contact', error: { code: 'CAPTURE_NAVIGATION_FAILED' } }];
 const line = 'test-kit: failed contact at mobile: CAPTURE_NAVIGATION_FAILED (status 404, final path /contact)';
 const ran = await runWorkflow('run', options, { capture: async () => ({ run: { id: 'run-1', state: 'partial', captures }, manifestPath: 'evidence' }), summarizeRunFeedback: async () => ({ state: 'incomplete' }) });
 assert.equal(ran.exitCode, 1); assert.deepEqual(ran.stderr, [line]); assert.equal(JSON.stringify(ran.output).includes('test-kit: failed'), false);
 const before = await runWorkflow('before', options, { capture: async () => ({ run: { id: 'before-1', state: 'partial', captures } }) });
 assert.equal(before.output.baselineUpdated, false); assert.deepEqual(before.stderr, [line]);
 const lazy = [{ ...captures[1], warnings: [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 2 }] }];
 const both = await runWorkflow('run', options, { capture: async () => ({ run: { id: 'run-2', state: 'partial', captures: lazy } }), summarizeRunFeedback: async () => ({ state: 'incomplete' }) });
 assert.match(both.stderr[0], /^Warning LAZY_IMAGES_NOT_SWEPT:/); assert.equal(both.stderr[1], line);
 const ok = await runWorkflow('before', options, { capture: async () => { await mkdir(join(dir, 'test-kit/runs/before-2'), { recursive: true }); await writeFile(join(dir, 'test-kit/runs/before-2/run.json'), '{}'); return { run: { id: 'before-2', state: 'complete', captures: [captures[0]] } }; } });
 assert.equal((ok.stderr ?? []).some(text => text.startsWith('test-kit: failed')), false);
 const after = await runWorkflow('after', options, { capture: async () => ({ run: { id: 'after-1', state: 'partial', captures } }), compareRuns: async input => ({ reportPath: join(input.outputDir, 'report.json') }) });
 assert.equal(after.exitCode, 1); assert.deepEqual(after.stderr, [line]);
});
test('baseline scopes and lockfile policy prevent an unrelated after run', async t => {
 const { dir, options } = await fixture(t);
 const capture = async () => ({ run: { id: 'before-1', state: 'complete' }, manifestPath: 'evidence' });
 await runWorkflow('before', { ...options, target: 'home' }, { capture });
 await assert.rejects(runWorkflow('after', { ...options, target: 'contact' }, { capture }), /Run before/);
 await writeFile(join(dir, 'package-lock.json'), '{}');
 await assert.rejects(runWorkflow('after', { ...options, target: 'home' }, { capture }), /Run before/);
});
test('partial baseline keeps the old baseline and partial after retains report', async t => {
 const { dir, options } = await fixture(t);
 // The stub stores the run like the real capture does: `after` checks the baseline run.json first.
 await runWorkflow('before', options, { capture: async () => { await mkdir(join(dir, 'test-kit/runs/before-1'), { recursive: true }); await writeFile(join(dir, 'test-kit/runs/before-1/run.json'), '{}'); return { run: { id: 'before-1', state: 'complete' } }; } });
 await runWorkflow('before', options, { capture: async () => ({ run: { id: 'failed-1', state: 'partial' } }) });
 let a;
 const result = await runWorkflow('after', options, { capture: async () => ({ run: { id: 'after-1', state: 'partial' } }), compareRuns: async input => { a = input.runA; return { reportPath: join(input.outputDir, 'report.json') }; } });
 assert.equal(a, 'before-1'); assert.equal(result.exitCode, 1);
 const state = JSON.parse(await readFile(join(dir, 'test-kit/state.json'))); assert.equal(state.report, 'reports/after-1/report.json');
});
test('after reads the allowlist beside the config before it captures, and a bad file stops it (R9.12)', async t => {
 const { dir, options } = await fixture(t);
 const before = async () => { await mkdir(join(dir, 'test-kit/runs/before-1'), { recursive: true }); await writeFile(join(dir, 'test-kit/runs/before-1/run.json'), '{}'); return { run: { id: 'before-1', state: 'complete' } }; };
 await runWorkflow('before', options, { capture: before });
 const compare = async input => { entries = input.allowlistEntries; return { reportPath: join(input.outputDir, 'report.json') }; };
 let entries;
 await runWorkflow('after', options, { capture: async () => ({ run: { id: 'after-1', state: 'complete' } }), compareRuns: compare });
 assert.deepEqual(entries, [], 'A missing file is an empty allowlist.');
 const entry = { checkId: 'empty-title', targetId: 'home', fingerprint: `sha256:${'a'.repeat(64)}`, reason: 'Accepted.', owner: 'example-team' };
 await writeFile(join(dir, 'test-kit.allowlist.json'), JSON.stringify({ schemaVersion: 1, entries: [entry] }));
 await runWorkflow('after', options, { capture: async () => ({ run: { id: 'after-2', state: 'complete' } }), compareRuns: compare });
 assert.deepEqual(entries, [entry]);
 await writeFile(join(dir, 'other.json'), JSON.stringify({ schemaVersion: 1, entries: [] }));
 await runWorkflow('after', { ...options, allowlist: join(dir, 'other.json') }, { capture: async () => ({ run: { id: 'after-3', state: 'complete' } }), compareRuns: compare });
 assert.deepEqual(entries, [], '--allowlist overrides the path.');
 await writeFile(join(dir, 'test-kit.allowlist.json'), '{"schemaVersion":1,"entries":[{"checkId":"empty-title"}]}');
 await assert.rejects(runWorkflow('after', options, { capture: () => assert.fail('no capture'), compareRuns: () => assert.fail('no compare') }), /Invalid allowlist/);
 assert.equal((await readdir(join(dir, 'test-kit'))).includes('lock'), false, 'The lock is released.');
});
test('store lock rejects another writer and is preserved', async t => {
 const { dir, options } = await fixture(t); await mkdir(join(dir, 'test-kit/lock'), { recursive: true });
 await assert.rejects(runWorkflow('run', options), /already owns/);
 assert.ok((await readdir(join(dir, 'test-kit'))).includes('lock'));
});
test('DDEV is opt-in and runtime preserves relative source paths', async t => {
 const { dir, options } = await fixture(t);
 const input = { ...config, artifacts: ['behavior'], behavior: { source: 'tests/contracts', projects: { mobile: 'mobile-390', desktop: 'desktop-1280' } } };
 await writeFile(options.config, JSON.stringify(input)); let discovered = 0;
 const dependencies = { summarizeRunFeedback: async () => ({ state: 'complete' }), describe: async () => { discovered++; return { raw: { services: { web: { host_http_url: 'http://127.0.0.1:4567' } } } }; }, loadBehaviorSource: async input => { assert.equal(input.projectRoot, dir); assert.equal(input.directory, 'tests/contracts'); assert.deepEqual(input.enabled, ['menu']); return { fingerprint: 'source-1' }; }, capture: async ({ configPath, baseDir, originBound }) => { assert.equal(dirname(configPath), join(dir, 'test-kit')); assert.equal(baseDir, dir); assert.equal(originBound, true, '#348: --ddev binds the capture to the discovered origin'); const loaded = JSON.parse(await readFile(configPath)); assert.equal(loaded.sides.local.origin, 'http://127.0.0.1:4567'); assert.equal(loaded.behavior.source, 'tests/contracts'); return { run: { id: 'single-1', state: 'complete' } }; } };
 await runWorkflow('run', { ...options, ddev: true, contracts: 'menu' }, dependencies);
 assert.equal(discovered, 1);
 // Without --ddev the capture is not bound: R3.10 still allows a loopback redirect to another port.
 await writeFile(options.config, JSON.stringify(config));
 await runWorkflow('run', options, { summarizeRunFeedback: async () => ({ state: 'complete' }), capture: async ({ originBound }) => { assert.equal(originBound, undefined); return { run: { id: 'single-2', state: 'complete' } }; } });
});
test('--ddev inside the DDEV container explains where to run it (#238)', { skip: process.platform === 'win32' }, async t => {
 assert.throws(() => parseDdevDescription("You executed 'ddev describe' inside the container."), /Run --ddev on the host, not inside the DDEV container/);
 const { dir, options } = await fixture(t);
 const bin = join(dir, 'bin'); await mkdir(bin);
 await writeFile(join(bin, 'ddev'), "#!/bin/sh\necho \"You executed 'ddev $*' inside the container. This is not possible.\"\n"); await chmod(join(bin, 'ddev'), 0o755);
 const path = process.env.PATH; process.env.PATH = `${bin}${delimiter}${path}`; t.after(() => { process.env.PATH = path; });
 await assert.rejects(runWorkflow('before', { ...options, ddev: true }, { capture: () => assert.fail('No capture without an origin') }), error => /Run --ddev on the host/.test(error.message) && !/Unexpected token/.test(error.message));
});
test('report does not start capture and rejects a path as a report ID', async t => {
 const { dir, options } = await fixture(t);
 await mkdir(join(dir, 'test-kit/reports/run-1'), { recursive: true });
 await writeFile(join(dir, 'test-kit/reports/run-1/report.json'), '{}');
 let path;
 const result = await runWorkflow('report', { ...options, run: 'run-1' }, { serve: async input => { path = input.reportPath; return { origin: 'http://127.0.0.1:4567' }; } });
 assert.equal(path, join(dir, 'test-kit/reports/run-1/report.json')); assert.equal(result.exitCode, 0);
 await assert.rejects(runWorkflow('report', { ...options, run: '../outside' }), /Invalid report ID/);
});

test('history store and report reject symlink escapes', async t => {
 const { dir, options } = await fixture(t);
 const outside = await mkdtemp(join(tmpdir(), 'test-kit-outside-'));
 t.after(() => rm(outside, { recursive: true, force: true }));
 await symlink(outside, join(dir, 'linked'));
 await assert.rejects(ensureStore({ ...options, store: 'linked/data' }), /symbolic links/);
 await mkdir(join(dir, 'test-kit/reports'), { recursive: true });
 await writeFile(join(outside, 'report.json'), '{}');
 await symlink(outside, join(dir, 'test-kit/reports/run-1'));
 await assert.rejects(runWorkflow('report', { ...options, run: 'run-1' }), /escapes/);
});

test('report export calls the exporter without starting a server', async t => {
 const { dir, options } = await fixture(t);
 await mkdir(join(dir, 'test-kit/reports/run-1'), { recursive: true });
 await writeFile(join(dir, 'test-kit/reports/run-1/report.json'), '{}');
 let exported;
 const result = await runWorkflow('report', { ...options, run: 'run-1', export: 'test-kit-export' }, {
   serve: async () => { throw new Error('A server must not start.'); },
   exportReport: async input => { exported = input; return { outputPath: input.outputDir, files: ['index.html'] }; },
 });
 assert.equal(exported.outputDir, join(dir, 'test-kit-export'));
 assert.equal(exported.reportPath, join(dir, 'test-kit/reports/run-1/report.json'));
 assert.equal(result.exitCode, 0);
 assert.equal(result.output.url, undefined);
});

test('the runtime copy sits inside the store and relative paths still resolve from the project root (#312)', async t => {
 const { dir, options } = await fixture(t);
 const input = { ...config, artifacts: ['behavior'], behavior: { source: 'tests/contracts', projects: { mobile: 'mobile-390', desktop: 'desktop-1280' } } };
 await writeFile(options.config, JSON.stringify(input));
 let seen;
 await runWorkflow('run', { ...options, contracts: 'menu' }, {
  summarizeRunFeedback: async () => ({ state: 'complete' }),
  loadBehaviorSource: async () => ({ fingerprint: 'source-1' }),
  capture: async ({ configPath, baseDir }) => {
   const loaded = await loadConfig(configPath, { baseDir });
   seen = { runtimeDir: dirname(configPath), configDir: loaded.configDir, runsRoot: loaded.runsRoot, source: loaded.config.behavior.source };
   return { run: { id: 'single-1', state: 'complete' } };
  },
 });
 assert.equal(seen.runtimeDir, join(dir, 'test-kit'));
 assert.equal(seen.configDir, dir);
 assert.equal(seen.runsRoot, join(dir, 'test-kit', 'runs'));
 assert.equal(seen.source, 'tests/contracts');
 assert.equal((await readdir(dir)).filter(name => name.includes('runtime')).length, 0);
 assert.equal((await readdir(join(dir, 'test-kit'))).filter(name => name.includes('runtime')).length, 0);
});
test('without baseDir a config copy in the store would resolve from the store (why the option exists)', async t => {
 const { dir, options } = await fixture(t);
 await mkdir(join(dir, 'test-kit'));
 const copy = join(dir, 'test-kit', 'copy.json');
 await writeFile(copy, JSON.stringify(config));
 assert.equal((await loadConfig(copy)).configDir, join(dir, 'test-kit'));
 assert.equal((await loadConfig(copy, { baseDir: dir })).configDir, dir);
 assert.equal((await loadConfig(copy, { baseDir: dir })).runsRoot, join(dir, 'test-kit', 'runs'));
});
test('after with a deleted store or a deleted baseline says to run before again (#312)', async t => {
 const { dir, options } = await fixture(t);
 await assert.rejects(runWorkflow('after', options, { capture: () => assert.fail('no capture') }), /run before again/i);
 assert.equal((await readdir(dir)).includes('test-kit'), false);
 await mkdir(join(dir, 'test-kit'));
 await writeFile(join(dir, 'test-kit', 'state.json'), JSON.stringify({ schemaVersion: 1, profiles: {} }));
 await assert.rejects(runWorkflow('after', options, { capture: () => assert.fail('no capture') }), /run before again/i);
 const ok = { summarizeRunFeedback: async () => ({}), capture: async () => ({ run: { id: 'b1', state: 'complete' } }) };
 await mkdir(join(dir, 'test-kit', 'runs', 'b1'), { recursive: true });
 await writeFile(join(dir, 'test-kit', 'runs', 'b1', 'run.json'), '{}');
 await runWorkflow('before', options, ok);
 await rm(join(dir, 'test-kit', 'runs'), { recursive: true });
 await assert.rejects(runWorkflow('after', options, { capture: async () => ({ run: { id: 'a1', state: 'complete' } }) }), /run before again/i);
});
test('after: a deleted baseline run.json gives the baseline message before any capture (#312)', async t => {
 const { dir, options } = await fixture(t);
 const ok = { summarizeRunFeedback: async () => ({}), capture: async () => ({ run: { id: 'b1', state: 'complete' } }) };
 await mkdir(join(dir, 'test-kit', 'runs', 'b1'), { recursive: true });
 await writeFile(join(dir, 'test-kit', 'runs', 'b1', 'run.json'), '{}');
 await runWorkflow('before', options, ok);
 await rm(join(dir, 'test-kit', 'runs', 'b1', 'run.json'));
 await assert.rejects(runWorkflow('after', options, { capture: () => assert.fail('no capture'), compareRuns: () => assert.fail('no compare') }), /The baseline run b1 is gone from the store\. Run before again, then run after\./);
 assert.equal((await readdir(join(dir, 'test-kit'))).some(name => name.startsWith('.runtime-') || name === 'lock'), false);
});
test('after: another ENOENT from compare is not turned into the baseline message (#312)', async t => {
 const { dir, options } = await fixture(t);
 const ok = { summarizeRunFeedback: async () => ({}), capture: async () => ({ run: { id: 'b1', state: 'complete' } }) };
 await mkdir(join(dir, 'test-kit', 'runs', 'b1'), { recursive: true });
 await writeFile(join(dir, 'test-kit', 'runs', 'b1', 'run.json'), '{}');
 await runWorkflow('before', options, ok);
 const missing = Object.assign(new Error("ENOENT: no such file or directory, open 'runs/a1/sidecar.json'"), { code: 'ENOENT' });
 await assert.rejects(
  runWorkflow('after', options, { capture: async () => ({ run: { id: 'a1', state: 'complete' } }), compareRuns: async () => { throw missing; } }),
  error => error === missing && !/baseline run/.test(error.message));
});

test('after reports a permission error on the baseline as itself, not as a missing baseline (#312)', { skip: process.getuid?.() === 0 ? 'root ignores file modes' : false }, async t => {
 const { dir, options } = await fixture(t);
 const ok = { summarizeRunFeedback: async () => ({}), capture: async () => ({ run: { id: 'b1', state: 'complete' } }) };
 await mkdir(join(dir, 'test-kit', 'runs', 'b1'), { recursive: true });
 await writeFile(join(dir, 'test-kit', 'runs', 'b1', 'run.json'), '{}');
 await runWorkflow('before', options, ok);
 const runDir = join(dir, 'test-kit', 'runs', 'b1');
 await chmod(runDir, 0o000);
 try {
  await assert.rejects(runWorkflow('after', options, { capture: () => assert.fail('no capture') }), error => error.code === 'EACCES' && !/before again/i.test(error.message));
 } finally { await chmod(runDir, 0o755); }
});

// #240, R3.11: `before` and `after` take two sides, and the pair of sides decides the report kind.
const pairConfig = { ...config, sides: { local: { origin: 'http://127.0.0.1:8000' }, production: { origin: 'https://www.example-site.com', remote: true }, staging: { origin: 'https://staging.example-site.com', remote: true }, other: { origin: 'http://127.0.0.1:8001' } } };
async function pairFixture(t) {
 const { dir, options } = await fixture(t);
 await writeFile(options.config, JSON.stringify(pairConfig));
 const kinds = [];
 const sides = [];
 const dependencies = {
  summarizeRunFeedback: async () => ({}),
  capture: async input => {
   const id = `${input.side}-${sides.length}`; sides.push(input.side);
   await mkdir(join(dir, 'test-kit/runs', id), { recursive: true });
   await writeFile(join(dir, 'test-kit/runs', id, 'run.json'), JSON.stringify({ at: '2026-01-01T00:00:00.000Z', settingsHash: 'sha256:' + 'a'.repeat(64), state: 'complete', settings: { targets: [{ id: 'home' }] } }));
   return { run: { id, state: 'complete' }, manifestPath: join(dir, 'test-kit/runs', id, 'run.json') };
  },
  compareRuns: async input => {
   kinds.push(input.kind);
   await mkdir(input.outputDir, { recursive: true });
   const report = { schemaVersion: 2, meta: { generated: '2026-01-03T00:00:00.000Z', matchBelow: 3, viewports: [{ id: 'mobile' }] }, runs: [{ id: input.runA }, { id: input.runB }], pair: { kind: input.kind, aRunId: input.runA, bRunId: input.runB }, entries: [{ id: 'home', viewports: [{ id: 'mobile', ratio: 0, state: 'complete', artifacts: {} }] }], causes: [], findings: [], rules: {} };
   await writeFile(join(input.outputDir, 'report.json'), JSON.stringify(report));
   return { reportPath: join(input.outputDir, 'report.json') };
  },
 };
 return { dir, options, kinds, sides, dependencies };
}
test('before on a remote side and after on a local side give a migration report that history lists (#240)', async t => {
 const { dir, options, kinds, sides, dependencies } = await pairFixture(t);
 await runWorkflow('before', { ...options, side: 'production' }, dependencies);
 const result = await runWorkflow('after', { ...options, side: 'local' }, dependencies);
 assert.equal(result.exitCode, 0); assert.deepEqual(sides, ['production', 'local']); assert.deepEqual(kinds, ['migration']);
 const published = await publishHistory({ local: join(dir, 'test-kit'), dir: join(dir, 'site'), cwd: dir, home: join(dir, 'home'), now: new Date('2026-10-20T12:00:00.000Z') });
 assert.equal(published.reportCount, 1);
 const index = JSON.parse(await readFile(join(dir, 'site/index.json')));
 assert.deepEqual(index.reports.map(report => report.kind), ['migration']);
});
test('the same local side for before and after keeps the update kind (#324)', async t => {
 const { options, kinds, dependencies } = await pairFixture(t);
 await runWorkflow('before', options, dependencies); await runWorkflow('after', options, dependencies);
 assert.deepEqual(kinds, ['update']);
});
test('the same remote side for before and after gives the deploy kind (#324)', async t => {
 const { options, kinds, dependencies } = await pairFixture(t);
 await runWorkflow('before', { ...options, side: 'production' }, dependencies); await runWorkflow('after', { ...options, side: 'production' }, dependencies);
 assert.deepEqual(kinds, ['deploy']);
});
test('a pair of different sides that section 3 does not name gives the adhoc kind, and history lists it (#324)', async t => {
 const { dir, options, kinds, sides, dependencies } = await pairFixture(t);
 await runWorkflow('before', { ...options, side: 'production' }, dependencies); await runWorkflow('after', { ...options, side: 'staging' }, dependencies);
 await runWorkflow('before', { ...options, side: 'local' }, dependencies); await runWorkflow('after', { ...options, side: 'production' }, dependencies);
 await runWorkflow('before', { ...options, side: 'local' }, dependencies); await runWorkflow('after', { ...options, side: 'other' }, dependencies);
 assert.deepEqual(kinds, ['adhoc', 'adhoc', 'adhoc']); assert.equal(sides.length, 6);
 await publishHistory({ local: join(dir, 'test-kit'), dir: join(dir, 'site'), cwd: dir, home: join(dir, 'home'), now: new Date('2026-10-20T12:00:00.000Z') });
 const index = JSON.parse(await readFile(join(dir, 'site/index.json')));
 assert.deepEqual(index.reports.map(report => report.kind), ['adhoc', 'adhoc', 'adhoc']);
});
test('the same side with a changed configuration stops after before any capture (#324)', async t => {
 const { dir, options, dependencies } = await pairFixture(t);
 await runWorkflow('before', { ...options, side: 'production' }, dependencies);
 await writeFile(options.config, JSON.stringify({ ...pairConfig, sides: { ...pairConfig.sides, production: { ...pairConfig.sides.production, origin: 'https://other.example-site.com' } } }));
 await assert.rejects(runWorkflow('after', { ...options, side: 'production' }, { ...dependencies, capture: () => assert.fail('no capture') }), /Run before/);
});
test('a second before with another side replaces the first baseline (#324, R3.11)', async t => {
 const { options, kinds, dependencies } = await pairFixture(t);
 await runWorkflow('before', { ...options, side: 'production' }, dependencies);
 await runWorkflow('before', { ...options, side: 'staging' }, dependencies);
 await runWorkflow('after', { ...options, side: 'staging' }, dependencies);
 assert.deepEqual(kinds, ['deploy']);
});
test('a baseline stored with the side in its scope hash never matches (#240)', async t => {
 const { dir, options, dependencies } = await pairFixture(t);
 await runWorkflow('before', { ...options, side: 'production' }, dependencies);
 const path = join(dir, 'test-kit/state.json'); const state = JSON.parse(await readFile(path));
 state.profiles = { ['0'.repeat(64)]: Object.values(state.profiles)[0] }; await writeFile(path, JSON.stringify(state));
 await assert.rejects(runWorkflow('after', { ...options, side: 'local' }, { ...dependencies, capture: () => assert.fail('no capture') }), /Run before/);
});

// #386, R13.13: `after` on a subset of the cells of a baseline.
async function subsetFixture(t) {
 const { dir, options } = await fixture(t);
 const captures = [];
 const compares = [];
 const dependencies = {
  capture: async input => {
   const id = `run-${captures.length}`;
   captures.push({ ...input, config: JSON.parse(await readFile(input.configPath)) });
   await mkdir(join(dir, 'test-kit/runs', id), { recursive: true });
   await writeFile(join(dir, 'test-kit/runs', id, 'run.json'), '{}');
   return { run: { id, state: 'complete' }, manifestPath: 'evidence' };
  },
  compareRuns: async input => { compares.push(input); return { reportPath: join(input.outputDir, 'report.json') }; },
 };
 return { dir, options, captures, compares, dependencies };
}
test('after on one viewport of a baseline captures the baseline configuration with a selection (#386)', async t => {
 const { options, captures, compares, dependencies } = await subsetFixture(t);
 const before = await runWorkflow('before', { ...options, target: 'home' }, dependencies);
 const after = await runWorkflow('after', { ...options, target: 'home', viewport: 'desktop' }, dependencies);
 assert.equal(after.exitCode, 0);
 assert.equal(after.output.scope, before.output.scope);
 assert.deepEqual(after.output.subset, { viewports: ['desktop'] });
 assert.deepEqual(captures[1].viewports, ['desktop']); assert.equal(captures[1].targets, undefined);
 // The capture gets the configuration of the baseline, so every settings hash equals the baseline hash (R4.5).
 assert.deepEqual(captures[1].config, captures[0].config);
 assert.equal(compares[0].runA, 'run-0'); assert.equal(compares[0].runB, 'run-1'); assert.equal(compares[0].kind, 'update');
});
test('after on fewer targets and viewports of a full baseline selects both axes (#386)', async t => {
 const { options, captures, dependencies } = await subsetFixture(t);
 await runWorkflow('before', options, dependencies);
 const after = await runWorkflow('after', { ...options, target: 'contact', viewport: 'mobile' }, dependencies);
 assert.deepEqual(after.output.subset, { targets: ['contact'], viewports: ['mobile'] });
 assert.deepEqual(captures[1].targets, ['contact']); assert.deepEqual(captures[1].viewports, ['mobile']);
});
test('a cell outside the baseline stays an error and nothing is captured (#386)', async t => {
 const { options, captures, dependencies } = await subsetFixture(t);
 await runWorkflow('before', { ...options, target: 'home', viewport: 'desktop' }, dependencies);
 await assert.rejects(runWorkflow('after', { ...options, target: 'home' }, dependencies), /Run before/);
 await assert.rejects(runWorkflow('after', { ...options, target: 'contact', viewport: 'desktop' }, dependencies), /Run before/);
 assert.equal(captures.length, 1);
});
test('a subset after leaves the baseline in place (#386, a partial capture cannot replace it)', async t => {
 const { dir, options, compares, dependencies } = await subsetFixture(t);
 await runWorkflow('before', options, dependencies);
 const stateBefore = JSON.parse(await readFile(join(dir, 'test-kit/state.json')));
 await runWorkflow('after', { ...options, viewport: 'desktop' }, dependencies);
 await runWorkflow('after', { ...options, viewport: 'mobile' }, dependencies);
 const state = JSON.parse(await readFile(join(dir, 'test-kit/state.json')));
 assert.deepEqual(state.profiles, stateBefore.profiles);
 assert.deepEqual(compares.map(input => input.runA), ['run-0', 'run-0']);
});
test('a changed target configuration voids the baseline for a subset too (#386)', async t => {
 const { options, dependencies } = await subsetFixture(t);
 await runWorkflow('before', options, dependencies);
 await writeFile(options.config, JSON.stringify({ ...config, targets: [{ id: 'home', kind: 'page', path: '/start' }, config.targets[1]] }));
 await assert.rejects(runWorkflow('after', { ...options, target: 'contact' }, dependencies), /Run before/);
});
test('a changed lockfile voids the baseline for a subset too (#386)', async t => {
 const { dir, options, dependencies } = await subsetFixture(t);
 await runWorkflow('before', options, dependencies);
 await writeFile(join(dir, 'package-lock.json'), '{}');
 await assert.rejects(runWorkflow('after', { ...options, viewport: 'desktop' }, dependencies), /Run before/);
});
test('a baseline stored before 1.4 has no selection record and serves only its own selection (#386)', async t => {
 const { dir, options, dependencies } = await subsetFixture(t);
 await runWorkflow('before', options, dependencies);
 const path = join(dir, 'test-kit/state.json');
 const state = JSON.parse(await readFile(path));
 for (const profile of Object.values(state.profiles)) delete profile.selection;
 await writeFile(path, JSON.stringify(state));
 await assert.rejects(runWorkflow('after', { ...options, viewport: 'desktop' }, dependencies), /Run before/);
 assert.equal((await runWorkflow('after', options, dependencies)).exitCode, 0);
});
test('the smallest baseline that holds the cells wins (#386)', async t => {
 const { options, compares, dependencies } = await subsetFixture(t);
 // The smaller baseline comes first, so a last-match rule would pick the full baseline instead.
 await runWorkflow('before', { ...options, target: 'home' }, dependencies);
 await runWorkflow('before', options, dependencies);
 await runWorkflow('after', { ...options, target: 'home', viewport: 'mobile' }, dependencies);
 assert.equal(compares[0].runA, 'run-0');
});
test('a subset after with two sides keeps the pair kind of the baseline side (#386, R3.11)', async t => {
 const { options, compares, dependencies } = await subsetFixture(t);
 await writeFile(options.config, JSON.stringify({ ...config, sides: { local: { origin: 'http://127.0.0.1:8000' }, reference: { origin: 'http://127.0.0.1:8001' } } }));
 await runWorkflow('before', { ...options, side: 'reference', target: 'home' }, dependencies);
 await runWorkflow('after', { ...options, side: 'local', target: 'home', viewport: 'desktop' }, dependencies);
 assert.equal(compares[0].kind, 'adhoc');
});
test('a catalogue baseline serves fewer viewports of the same components, not fewer components (#386, R13.52)', async t => {
 const { options, captures, dependencies } = await subsetFixture(t);
 const { targets, ...rest } = config;
 await writeFile(options.config, JSON.stringify({ ...rest, targetSource: { source: 'styleguide', side: 'local', variants: true } }));
 await runWorkflow('before', { ...options, target: 'button,card' }, dependencies);
 const after = await runWorkflow('after', { ...options, target: 'button,card', viewport: 'mobile' }, dependencies);
 assert.deepEqual(after.output.subset, { viewports: ['mobile'] });
 assert.equal(captures[1].targets, undefined);
 assert.deepEqual(captures[1].config.targetSource.include, ['button', 'card']);
 // A component ID also selects its variants, which the workflow cannot know before capture. Fewer components stay an error.
 await assert.rejects(runWorkflow('after', { ...options, target: 'card', viewport: 'mobile' }, dependencies), /Run before/);
 await assert.rejects(runWorkflow('after', { ...options, target: 'card,menu' }, dependencies), /Run before/);
 assert.equal(captures.length, 2);
});

// #387, R3.11: a side with `role: "reference"` against a local side gives `convergence` (owner decision, 2026-11-13).
test('a reference side against a local side gives the convergence kind (#387)', async t => {
 const { options, kinds, dependencies } = await pairFixture(t);
 await writeFile(options.config, JSON.stringify({ ...pairConfig, sides: { ...pairConfig.sides, reference: { origin: 'http://127.0.0.1:8002', role: 'reference' } } }));
 await runWorkflow('before', { ...options, side: 'reference' }, dependencies); await runWorkflow('after', { ...options, side: 'local' }, dependencies);
 await runWorkflow('before', { ...options, side: 'reference' }, dependencies); await runWorkflow('after', { ...options, side: 'production' }, dependencies);
 await runWorkflow('before', { ...options, side: 'local' }, dependencies); await runWorkflow('after', { ...options, side: 'reference' }, dependencies);
 await runWorkflow('before', { ...options, side: 'reference' }, dependencies); await runWorkflow('after', { ...options, side: 'reference' }, dependencies);
 assert.deepEqual(kinds, ['convergence', 'adhoc', 'adhoc', 'update']);
});
test('pairKind: role reference gives convergence only against a local side without the role (#387)', () => {
 const side = (id, extra = {}) => ({ id, origin: 'http://127.0.0.1:8000', digest: id, ...extra });
 assert.equal(pairKind({ before: side('a', { role: 'reference' }), after: side('b') }), 'convergence');
 assert.equal(pairKind({ before: side('a', { role: 'reference' }), after: side('b', { role: 'reference' }) }), 'adhoc');
 assert.equal(pairKind({ before: side('a', { role: 'reference' }), after: side('b', { remote: true }) }), 'adhoc');
 assert.equal(pairKind({ before: side('a', { role: 'reference', remote: true }), after: side('b') }), 'convergence');
 assert.equal(pairKind({ before: side('a', { remote: true }), after: side('b') }), 'migration');
 assert.equal(pairKind({ before: side('a'), after: side('b', { role: 'reference' }) }), 'adhoc');
 assert.equal(pairKind({ before: side('a'), after: side('b') }), 'adhoc');
});
test('config accepts role "reference" on a browser side, refuses any other value, and keeps the capture settings (#387)', async () => {
 const { normalizeConfig } = await import('../../src/config/normalize.js');
 const { captureSettings } = await import('../../src/config/settings.js');
 const plain = normalizeConfig(config);
 const referenced = normalizeConfig({ ...config, sides: { local: { origin: 'http://127.0.0.1:8000', role: 'reference' } } });
 assert.equal(referenced.sides.local.role, 'reference'); assert.equal(plain.sides.local.role, undefined);
 assert.deepEqual(captureSettings(referenced, 'local'), captureSettings(plain, 'local'));
 for (const role of ['source', 'target', '']) assert.throws(() => normalizeConfig({ ...config, sides: { local: { origin: 'http://127.0.0.1:8000', role } } }), /role must be "reference"/);
});

// R6.16, #383: `perfBlockPaths` changes no capture, so the side digest and the pair kind stay.
test('adding sides.<id>.perfBlockPaths keeps the baseline and the pair kind (#383)', async t => {
 const { options, kinds, dependencies } = await pairFixture(t);
 await runWorkflow('before', { ...options, side: 'local' }, dependencies);
 await runWorkflow('after', { ...options, side: 'local' }, dependencies);
 const sides = Object.fromEntries(Object.entries(pairConfig.sides).map(([id, side]) => [id, { ...side, perfBlockPaths: ['/analytics/*'] }]));
 await writeFile(options.config, JSON.stringify({ ...pairConfig, sides }));
 await runWorkflow('after', { ...options, side: 'local' }, dependencies);
 assert.equal(kinds.length, 2);
 assert.equal(kinds[1], kinds[0]);
});

// R7.8, #378: `target.expectText` enters no digest, so a baseline still serves after the key is added.
test('adding target.expectText keeps the baseline (#378)', async t => {
 const { options, kinds, dependencies } = await pairFixture(t);
 await runWorkflow('before', { ...options, side: 'local' }, dependencies);
 await writeFile(options.config, JSON.stringify({ ...pairConfig, targets: pairConfig.targets.map(target => ({ ...target, expectText: ['component-page-header-home'] })) }));
 await runWorkflow('after', { ...options, side: 'local' }, dependencies);
 assert.deepEqual(kinds, ['update']);
});

// R8.17, #349 item 4: `target.expectStatus` enters no digest, so a baseline still serves after the key is added.
test('adding target.expectStatus keeps the baseline (#349)', async t => {
 const { options, kinds, dependencies } = await pairFixture(t);
 await runWorkflow('before', { ...options, side: 'local' }, dependencies);
 await writeFile(options.config, JSON.stringify({ ...pairConfig, targets: pairConfig.targets.map(target => ({ ...target, expectStatus: 404 })) }));
 await runWorkflow('after', { ...options, side: 'local' }, dependencies);
 assert.deepEqual(kinds, ['update']);
 await writeFile(options.config, JSON.stringify({ ...pairConfig, targets: pairConfig.targets.map(target => ({ ...target, path: '/changed' })) }));
 await assert.rejects(runWorkflow('after', { ...options, side: 'local' }, { ...dependencies, capture: () => assert.fail('no capture') }), /Run before/);
});
test('R9.22: after passes a delta function to the comparison only with --delta; only after takes --delta', async t => {
 const { dir, options } = await fixture(t);
 await runWorkflow('before', options, { capture: async () => { await mkdir(join(dir, 'test-kit/runs/before-1'), { recursive: true }); await writeFile(join(dir, 'test-kit/runs/before-1/run.json'), '{}'); return { run: { id: 'before-1', state: 'complete', captures: [] } }; } });
 const seen = [];
 const compareRuns = async input => { seen.push(input.delta); return { reportPath: join(input.outputDir, 'report.json') }; };
 await runWorkflow('after', options, { capture: async () => ({ run: { id: 'after-1', state: 'complete', captures: [] } }), compareRuns });
 await runWorkflow('after', { ...options, delta: true }, { capture: async () => ({ run: { id: 'after-2', state: 'complete', captures: [] } }), compareRuns });
 assert.equal(seen[0], undefined, 'without the flag the report has no delta (R5.1)');
 assert.equal(typeof seen[1], 'function');
 await assert.rejects(runWorkflow('run', { ...options, delta: true }, {}), /Only after takes --delta/);
});
test('components.classPrefix stays out of the baseline scope and after passes it to compareRuns (R6.50)', async t => {
 const { dir, options } = await fixture(t);
 await runWorkflow('before', options, { capture: async () => { await mkdir(join(dir, 'test-kit/runs/before-1'), { recursive: true }); await writeFile(join(dir, 'test-kit/runs/before-1/run.json'), '{}'); return { run: { id: 'before-1', state: 'complete' }, manifestPath: 'evidence' }; } });
 await writeFile(options.config, JSON.stringify({ ...config, components: { classPrefix: 'component-' } }));
 let prefix;
 const after = await runWorkflow('after', options, { capture: async () => ({ run: { id: 'after-1', state: 'complete' } }), compareRuns: async input => { prefix = input.componentClassPrefix; return { reportPath: join(input.outputDir, 'report.json') }; } });
 assert.equal(after.exitCode, 0);
 assert.equal(prefix, 'component-');
});

// R5.2, #722: `record-known` writes the record between two `after` runs, so it must not void the baseline.
const knownRecords = { [`sha256:${'1'.repeat(64)}`]: [{ target: 'home', viewport: 'mobile', artifact: 'screenshot', cause: 'new-heading', reason: 'The person accepts the new heading.',
 fingerprint: `sha256:${'2'.repeat(64)}`, evidence: { rawA: `sha256:${'3'.repeat(64)}`, rawB: `sha256:${'4'.repeat(64)}`, bindingHash: `sha256:${'5'.repeat(64)}`, policyHash: `sha256:${'6'.repeat(64)}` } }] };
test('a known_diffs record keeps the baseline, and after passes the record to the comparison (R5.2, #722)', async t => {
 const { options, compares, dependencies } = await subsetFixture(t);
 const before = await runWorkflow('before', options, dependencies);
 const written = JSON.parse(await readFile(options.config));
 await writeFile(options.config, JSON.stringify({ ...written, known_diffs: knownRecords }));
 const after = await runWorkflow('after', options, dependencies);
 assert.equal(after.output.scope, before.output.scope);
 assert.deepEqual(compares[0].known_diffs, knownRecords);
 const subset = await runWorkflow('after', { ...options, viewport: 'mobile' }, dependencies);
 assert.ok(subset.output.subset, 'the subset comes from the full baseline');
 assert.equal(compares[1].runA, 'run-0');
 assert.deepEqual(compares[1].known_diffs, knownRecords);
});
test('a baseline made with a known_diffs record serves after without the record (R5.2, #722)', async t => {
 const { options, compares, dependencies } = await subsetFixture(t);
 const written = JSON.parse(await readFile(options.config));
 await writeFile(options.config, JSON.stringify({ ...written, known_diffs: knownRecords }));
 await runWorkflow('before', options, dependencies);
 await writeFile(options.config, JSON.stringify(written));
 await runWorkflow('after', options, dependencies);
 assert.equal(compares[0].runA, 'run-0');
 assert.deepEqual(compares[0].known_diffs, {});
});
test('a changed target still voids the baseline beside a known_diffs record (R5.2, #722)', async t => {
 const { options, dependencies } = await subsetFixture(t);
 await runWorkflow('before', options, dependencies);
 const written = JSON.parse(await readFile(options.config));
 await writeFile(options.config, JSON.stringify({ ...written, known_diffs: knownRecords, targets: written.targets.map(target => ({ ...target, path: '/changed' })) }));
 await assert.rejects(runWorkflow('after', options, { ...dependencies, capture: () => assert.fail('no capture') }), /Run before/);
});
