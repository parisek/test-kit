import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPublishIndex, previewPathOk } from '../../src/export/index-file.js';
import { summarizeReport } from '../../src/query/summary.js';
import { parseIndex } from '../../frontend/src/state/index-list.js';
import { parseIndex as parseIndexNext } from '../../frontend-next/src/state/index-list.js';

const NOW = new Date('2026-10-20T12:00:00.000Z');
const H1 = 'sha256:' + 'a'.repeat(64);
const H2 = 'sha256:' + 'b'.repeat(64);
const run = (id, at, settingsHash = H1) => ({ id, value: { at, settingsHash } });
const report = (id, generated, aRunId, bRunId, extra = {}) => ({
  id,
  value: { meta: { generated }, pair: { kind: 'ab', aRunId, bRunId }, entries: [{}, {}], ...extra },
});
const build = (history, options = {}) => buildPublishIndex(history, { now: NOW, ...options });

test('top level has fixed keys and generatedAt from the clock', () => {
  const index = build({ runs: [], reports: [] });
  assert.deepEqual(Object.keys(index), ['schemaVersion', 'generatedAt', 'reports', 'runs']);
  assert.equal(index.schemaVersion, 1);
  assert.equal(index.generatedAt, '2026-10-20T12:00:00.000Z');
  assert.deepEqual(build({ runs: [], reports: [] }, { now: NOW.getTime() }), index);
  assert.throws(() => buildPublishIndex({}, { now: 'nope' }), /clock/);
  assert.throws(() => buildPublishIndex({}), /clock/);
  assert.throws(() => buildPublishIndex({}, { now: null }), /clock/);
});

test('a readable run and report get all fields and relative paths', () => {
  const index = build({
    runs: [run('run-a', '2026-01-01T00:00:00.000Z'), run('run-b', '2026-01-02T00:00:00.000Z')],
    reports: [report('rep-1', '2026-01-03T00:00:00.000Z', 'run-a', 'run-b')],
  });
  assert.deepEqual(index.runs[1], { id: 'run-a', createdAt: '2026-01-01T00:00:00.000Z', settingsHash: H1, path: 'runs/run-a/run.json', progress: null });
  assert.deepEqual(index.reports, [{ id: 'rep-1', kind: 'ab', createdAt: '2026-01-03T00:00:00.000Z', settingsHash: H1, path: 'reports/rep-1/report.json', targets: 2, viewports: null, summary: null , title: null, preview: null }]);
  assert.deepEqual(Object.keys(index.reports[0]), ['id', 'kind', 'createdAt', 'settingsHash', 'path', 'targets', 'viewports', 'summary', 'title', 'preview']);
  assert.deepEqual(Object.keys(index.runs[0]), ['id', 'createdAt', 'settingsHash', 'path', 'progress']);
});

test('createdAt is null unless it is the exact toISOString form', () => {
  const bad = ['2026-01-01', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00.000+00:00', '2026-02-30T00:00:00.000Z', '2026-01-01T00:00:00.000z', 12345, null, {}];
  const index = build({ runs: bad.map((at, i) => run(`r${i}`, at)), reports: bad.map((g, i) => report(`p${i}`, g, 'r0', 'r0')) });
  for (const entry of [...index.runs, ...index.reports]) assert.equal(entry.createdAt, null, entry.id);
});

test('settingsHash needs the sha256: prefix', () => {
  const index = build({
    runs: [run('r1', '2026-01-01T00:00:00.000Z', 'md5:abc'), run('r2', '2026-01-01T00:00:00.000Z', 42), { id: 'r3', value: { at: '2026-01-01T00:00:00.000Z' } }, run('r4', '2026-01-01T00:00:00.000Z', H2)],
    reports: [report('p1', '2026-01-01T00:00:00.000Z', 'r1', 'r1'), report('p4', '2026-01-01T00:00:00.000Z', 'r4', 'r4')],
  });
  assert.deepEqual(index.runs.map(r => r.settingsHash).sort(), [H2, null, null, null].sort());
  assert.equal(index.reports.find(r => r.id === 'p1').settingsHash, null);
  assert.equal(index.reports.find(r => r.id === 'p4').settingsHash, H2);
});

test('report hash is null when A and B hashes differ or a run is missing or unreadable', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const index = build({
    runs: [run('a', at, H1), run('b', at, H2), { id: 'bad', error: 'Unreadable metadata' }],
    reports: [
      report('differ', at, 'a', 'b'),
      report('same', at, 'a', 'a'),
      report('no-b', at, 'a', 'ghost'),
      report('no-a', at, 'ghost', 'a'),
      report('unreadable-b', at, 'a', 'bad'),
      report('invalid-id', at, 'a', '../a'),
      report('no-ids', at, undefined, undefined),
    ],
  });
  const hash = id => index.reports.find(r => r.id === id).settingsHash;
  assert.equal(hash('same'), H1);
  for (const id of ['differ', 'no-b', 'no-a', 'unreadable-b', 'invalid-id', 'no-ids']) assert.equal(hash(id), null, id);
});

test('a subject report takes the hash of subject.runId and its kind', () => {
  const index = build({
    runs: [run('a', '2026-01-01T00:00:00.000Z', H2)],
    reports: [{ id: 's1', value: { meta: {}, subject: { kind: 'single', runId: 'a' }, entries: [] } }],
  });
  assert.deepEqual(index.reports[0], { id: 's1', kind: 'single', createdAt: null, settingsHash: H2, path: 'reports/s1/report.json', targets: 0, viewports: null, summary: null , title: null, preview: null });
});

test('a legacy v1 report has null kind and hash but keeps its other fields', () => {
  const index = build({
    runs: [run('a', '2026-01-01T00:00:00.000Z')],
    reports: [{ id: 'v1', value: { meta: { generated: '2026-01-05T00:00:00.000Z' }, entries: [1, 2, 3] } }],
  });
  assert.deepEqual(index.reports[0], { id: 'v1', kind: null, createdAt: '2026-01-05T00:00:00.000Z', settingsHash: null, path: 'reports/v1/report.json', targets: 3, viewports: null, summary: null , title: null, preview: null });
});

test('kind is null unless it is a string; targets is null unless entries is an array', () => {
  const index = build({
    runs: [],
    reports: [
      { id: 'k1', value: { pair: { kind: 7 }, entries: 'x' } },
      { id: 'k2', value: { pair: {}, entries: { length: 4 } } },
      { id: 'k3', value: { pair: { kind: 'ab' } } },
    ],
  });
  const by = id => index.reports.find(r => r.id === id);
  assert.equal(by('k1').kind, null);
  assert.equal(by('k1').targets, null);
  assert.equal(by('k2').targets, null);
  assert.equal(by('k3').kind, 'ab');
  assert.equal(by('k3').targets, null);
});

test('an unreadable entry has null fields and a null path', () => {
  const index = build({
    runs: [{ id: 'r-bad', error: 'Unreadable metadata' }],
    reports: [{ id: 'p-bad', error: 'Unreadable metadata' }, { id: 'p-array', value: [] }],
  });
  assert.deepEqual(index.runs, [{ id: 'r-bad', createdAt: null, settingsHash: null, path: null, progress: null }]);
  assert.deepEqual(index.reports.find(r => r.id === 'p-bad'), { id: 'p-bad', kind: null, createdAt: null, settingsHash: null, path: null, targets: null, viewports: null, summary: null , title: null, preview: null });
  assert.equal(index.reports.find(r => r.id === 'p-array').path, null);
});

test('a readable report with unavailable evidence has only path null', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const history = { runs: [run('a', at)], reports: [report('lost', at, 'a', 'a'), report('kept', at, 'a', 'a')] };
  const index = build(history, { unavailableReportIds: new Set(['lost', 'ghost']) });
  const lost = index.reports.find(r => r.id === 'lost');
  const kept = index.reports.find(r => r.id === 'kept');
  assert.equal(lost.path, null);
  assert.deepEqual({ ...lost, path: kept.path, id: kept.id }, kept);
  assert.equal(build(history, { unavailableReportIds: ['lost'] }).reports.find(r => r.id === 'lost').path, null);
  assert.equal(index.runs[0].path, 'runs/a/run.json');
});

test('sort is newest first, null last, ties by id descending with plain comparison', () => {
  const t1 = '2026-01-01T00:00:00.000Z';
  const t2 = '2026-01-02T00:00:00.000Z';
  const index = build({
    runs: [run('b', t1), run('B', t1), run('a', t1), run('c', t2), { id: 'z-bad', error: 'x' }, { id: 'y-bad', error: 'x' }, run('nodate', 'junk')],
    reports: [],
  });
  // Code-unit order puts 'b' > 'a' > 'B'. localeCompare would order 'B' and 'b' differently.
  assert.deepEqual(index.runs.map(r => r.id), ['c', 'b', 'a', 'B', 'z-bad', 'y-bad', 'nodate']);
});

test('reports sort the same way as runs', () => {
  const t1 = '2026-01-01T00:00:00.000Z';
  const t2 = '2026-01-02T00:00:00.000Z';
  const index = build({
    runs: [run('r', t1)],
    reports: [report('b', t1, 'r', 'r'), report('B', t1, 'r', 'r'), report('a', t1, 'r', 'r'), report('c', t2, 'r', 'r'), { id: 'z-bad', error: 'x' }, report('nodate', 'junk', 'r', 'r')],
  });
  assert.deepEqual(index.reports.map(r => r.id), ['c', 'b', 'a', 'B', 'z-bad', 'nodate']);
});

test('ids that scanHistory would not return are dropped, so no path holds ..', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const index = build({ runs: [run('..', at), run('a/b', at), run('ok', at), run('', at)], reports: [report('../x', at, 'ok', 'ok')] });
  assert.deepEqual(index.runs.map(r => r.id), ['ok']);
  assert.deepEqual(index.reports, []);
  assert.ok(!JSON.stringify(index).includes('..'));
});

test('output is deterministic and input is not changed', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const history = { runs: [run('a', at), run('b', '2026-01-02T00:00:00.000Z')], reports: [report('p', at, 'a', 'a'), report('q', '2026-01-03T00:00:00.000Z', 'a', 'b')] };
  const before = JSON.stringify(history);
  const first = JSON.stringify(build(history));
  assert.equal(JSON.stringify(build(history)), first);
  assert.equal(JSON.stringify(history), before);
  const reversed = { runs: [...history.runs].reverse(), reports: [...history.reports].reverse() };
  assert.equal(JSON.stringify(build(reversed)), first);
});

test('missing lists give empty lists', () => {
  assert.deepEqual(build({}).reports, []);
  assert.deepEqual(build(undefined).runs, []);
});

// A valid schema 2 report: one unexplained target, one match, one target with a missing measurement.
const v2 = (extra = {}) => ({
  schemaVersion: 2,
  meta: { generated: '2026-01-03T00:00:00.000Z', matchBelow: 3, viewports: [{ id: 'mobile' }, { id: 'desktop' }] },
  runs: [{ id: 'a' }, { id: 'b' }],
  pair: { kind: 'update', aRunId: 'a', bRunId: 'b' },
  entries: [
    { id: 'diff', viewports: [{ id: 'mobile', ratio: 2, state: 'complete', artifacts: { screenshot: { diff: { ratio: 2 } } } }] },
    { id: 'same', viewports: [{ id: 'mobile', ratio: 0, state: 'complete', artifacts: {} }] },
    { id: 'gap', viewports: [{ id: 'mobile', state: 'missing', artifacts: {} }] },
  ],
  causes: [],
  findings: [{ id: 'f1', targetId: 'diff', viewportId: 'mobile', artifact: 'screenshot' }],
  rules: {},
  ...extra,
});

test('viewports counts meta.viewports and summary counts the target classes (R10.13)', () => {
  const value = v2();
  const entry = build({ runs: [], reports: [{ id: 'r1', value }] }).reports[0];
  assert.equal(entry.viewports, 2);
  assert.deepEqual(entry.summary, { unexplained: 1, explained: 0, match: 1, oracle: 0, unclassified: 1, incomplete: 1 });
  assert.equal(entry.summary.unexplained + entry.summary.explained + entry.summary.match + entry.summary.oracle + entry.summary.unclassified, entry.targets);
});

test('summary agrees with the counts of the summary command (R11.6)', () => {
  const value = v2();
  const { counts } = summarizeReport(value);
  const { summary } = build({ runs: [], reports: [{ id: 'r1', value }] }).reports[0];
  const { total, ...expected } = counts;
  assert.deepEqual(summary, expected);
});

test('summary is null for a report that fails validation or is legacy v1, and viewports is null without an array', () => {
  const bad = v2({ findings: [{ id: 'f', targetId: 'nowhere' }] });
  const legacy = { meta: { generated: '2026-01-05T00:00:00.000Z', viewports: [{ id: 'm' }] }, entries: [{ id: 't', viewports: [] }] };
  const noViewports = v2({ meta: { generated: '2026-01-03T00:00:00.000Z', viewports: 'x' } });
  const index = build({ runs: [], reports: [{ id: 'bad', value: bad }, { id: 'old', value: legacy }, { id: 'nov', value: noViewports }] });
  const by = id => index.reports.find(r => r.id === id);
  assert.equal(by('bad').summary, null);
  assert.equal(by('bad').viewports, 2);
  assert.equal(by('old').summary, null);
  assert.equal(by('old').viewports, 1);
  assert.equal(by('nov').summary, null);
  assert.equal(by('nov').viewports, null);
});

test('a readable report with unavailable evidence keeps its summary', () => {
  const index = build({ runs: [], reports: [{ id: 'r1', value: v2() }] }, { unavailableReportIds: ['r1'] });
  assert.equal(index.reports[0].path, null);
  assert.equal(index.reports[0].summary.unexplained, 1);
});

// #391, owner decision on #474 point 7: a row title and a thumbnail of the worst difference.
const shot = (ratio, src) => ({ screenshot: { diff: { ratio, ...(src === undefined ? {} : { src }) } } });
const cell = (id, ratio, src) => ({ id, ratio, state: 'complete', artifacts: shot(ratio, src) });

test('title is the run labels when a person named both runs, else the sides (R10.13)', () => {
  const entry = runs => build({ runs: [], reports: [{ id: 'r1', value: v2({ runs }) }] }).reports[0].title;
  assert.equal(entry([{ id: 'a', side: 'reference', label: 'before' }, { id: 'b', side: 'styleguide', label: 'after' }]), 'reference → styleguide');
  assert.equal(entry([{ id: 'a', side: 'reference', label: '' }, { id: 'b', side: 'styleguide' }]), 'reference → styleguide');
  assert.equal(entry([{ id: 'a', side: 'live', label: 'Release 4.1' }, { id: 'b', side: 'stage', label: 'Release 4.2' }]), 'Release 4.1 → Release 4.2');
  assert.equal(entry([{ id: 'a', side: 'live', label: 'Release 4.1' }, { id: 'b', side: 'stage', label: 'AFTER' }]), 'live → stage');
  assert.equal(entry([{ id: 'a', side: 'live', label: 'L'.repeat(81) }, { id: 'b', side: 'stage', label: 'Release 4.2' }]), 'live → stage');
  assert.equal(entry([{ id: 'a', side: 'live', label: 'Release\u200b4.1' }, { id: 'b', side: 'stage', label: 'Release 4.2' }]), 'live → stage');
  assert.equal(entry([{ id: 'a', side: 'live' }]), null);
  assert.equal(entry([{ id: 'a', side: 'live' }, { id: 'b', side: 'x\u0007y' }]), null);
  assert.equal(entry([{ id: 'a', side: 'live' }, { id: 'b', side: 'y'.repeat(81) }]), null);
  assert.equal(entry('nope'), null);
  const subject = build({ runs: [], reports: [{ id: 's', value: { meta: {}, subject: { kind: 'single', runId: 'a' }, runs: [{ id: 'a', side: 'styleguide', label: 'run' }] } }] }).reports[0];
  assert.equal(subject.title, 'styleguide');
});

test('the title of a pair of one side is the side and the labels, else the side alone (R10.13, #565)', () => {
  const title = (a, b, side = 'local') => build({ runs: [], reports: [{ id: 'r1', value: v2({ runs: [{ id: 'a', side, label: a }, { id: 'b', side, label: b }] }) }] }).reports[0].title;
  assert.equal(title('before', 'after'), 'local: before → after');
  assert.equal(title(' Release 4.1 ', 'after'), 'local: Release 4.1 → after');
  for (const bad of ['', undefined, 7, 'L'.repeat(81), 'x\u200by']) assert.equal(title('before', bad), 'local', String(bad));
  assert.equal(title('v1', 'v2', 'x\u0007y'), null, 'a side that is no name gives no title');
  // Both viewers accept the longest title.
  const longest = title('a'.repeat(80), 'b'.repeat(80), 's'.repeat(80));
  assert.equal(longest.length, 245);
  const index = build({ runs: [], reports: [{ id: 'r1', value: v2({ runs: [{ id: 'a', side: 's'.repeat(80), label: 'a'.repeat(80) }, { id: 'b', side: 's'.repeat(80), label: 'b'.repeat(80) }] }) }] });
  for (const parse of [parseIndex, parseIndexNext]) assert.equal(parse(index).reports[0].title, longest);
});

test('only the named running run has a progress, never an unreadable one (R10.13, R10.24)', () => {
  const runs = [run('run-a', '2026-01-01T00:00:00.000Z'), run('run-b', '2026-01-02T00:00:00.000Z'), { id: 'run-c', error: 'Unreadable metadata' }];
  const progressOf = runningRunId => Object.fromEntries(buildPublishIndex({ runs, reports: [] }, { now: NOW, runningRunId }).runs.map(row => [row.id, row.progress]));
  assert.deepEqual(progressOf('run-b'), { 'run-a': null, 'run-b': 'runs/run-b/progress.json', 'run-c': null });
  assert.deepEqual(progressOf('run-c'), { 'run-a': null, 'run-b': null, 'run-c': null });
  assert.deepEqual(progressOf(undefined), { 'run-a': null, 'run-b': null, 'run-c': null });
});

test('preview is the difference image of the cell with the largest ratio, first on a tie (R10.13)', () => {
  const value = v2({ entries: [
    { id: 'low', viewports: [cell('mobile', 0.01, 'diff/low/mobile.png')] },
    { id: 'high', viewports: [cell('mobile', 0.2, 'diff/high/mobile.png'), cell('desktop', 0.2, 'diff/high/desktop.png')] },
    { id: 'nosrc', viewports: [cell('mobile', 0.9)] },
    { id: 'bad', viewports: [cell('desktop', 0.7, 'diff/x.svg')] },
  ], findings: [] });
  const entry = build({ runs: [], reports: [{ id: 'r1', value }] }).reports[0];
  assert.deepEqual(entry.preview, { targetId: 'high', viewportId: 'mobile', ratio: 0.2, src: 'diff/high/mobile.png', focus: null });
});

test('preview takes the published name, and is null without a difference, a valid report or the evidence', () => {
  const value = v2({ entries: [{ id: 'home', viewports: [cell('mobile', 0.05, 'diff/home/mobile.png')] }], findings: [] });
  const published = new Map([['r1', new Map([['diff/home/mobile.png', 'evidence/' + 'c'.repeat(64) + '.png']])]]);
  assert.equal(build({ runs: [], reports: [{ id: 'r1', value }] }, { evidencePaths: published }).reports[0].preview.src, 'evidence/' + 'c'.repeat(64) + '.png');
  assert.equal(build({ runs: [], reports: [{ id: 'r1', value }] }, { evidencePaths: new Map() }).reports[0].preview, null);
  assert.equal(build({ runs: [], reports: [{ id: 'r1', value }] }, { unavailableReportIds: ['r1'] }).reports[0].preview, null);
  const same = v2({ entries: [{ id: 'home', viewports: [cell('mobile', 0, 'diff/home/mobile.png')] }], findings: [] });
  assert.equal(build({ runs: [], reports: [{ id: 'r1', value: same }] }).reports[0].preview, null);
  assert.equal(build({ runs: [], reports: [{ id: 'r1', value: { ...value, schemaVersion: 1 } }] }).reports[0].preview, null);
});

test('previewPathOk accepts only a relative PNG path inside the report directory', () => {
  for (const ok of ['diff/home/mobile.png', 'evidence/abc.png', 'a.png']) assert.ok(previewPathOk(ok), ok);
  for (const bad of ['../a.png', 'diff/../a.png', '/diff/a.png', 'diff//a.png', './a.png', 'diff/a.png?x', 'diff\\a.png', 'https://x/a.png', 'diff/a.svg', 'diff/a b.png', '', null, 'a'.repeat(510) + '.png'])
    assert.equal(previewPathOk(bad), false, String(bad));
});

test('preview takes the worst target by class before the largest ratio (R10.13, R11.6)', () => {
  // An unexplained target at 5 % and a target at 40 % that no finding names (match class).
  const value = v2({ entries: [
    { id: 'big', viewports: [cell('mobile', 40, 'diff/big/mobile.png')] },
    { id: 'worst', viewports: [cell('mobile', 5, 'diff/worst/mobile.png'), cell('desktop', 6, 'diff/worst/desktop.png')] },
  ], findings: [{ id: 'f1', targetId: 'worst', viewportId: 'mobile', artifact: 'screenshot' }] });
  const entry = build({ runs: [], reports: [{ id: 'r1', value }] }).reports[0];
  assert.deepEqual(entry.preview, { targetId: 'worst', viewportId: 'desktop', ratio: 6, src: 'diff/worst/desktop.png', focus: null });
  // Without a usable image in the worst class, the next class gives the image.
  const noImage = v2({ entries: [
    { id: 'big', viewports: [cell('mobile', 40, 'diff/big/mobile.png')] },
    { id: 'worst', viewports: [cell('mobile', 5)] },
  ], findings: [{ id: 'f1', targetId: 'worst', viewportId: 'mobile', artifact: 'screenshot' }] });
  assert.equal(build({ runs: [], reports: [{ id: 'r1', value: noImage }] }).reports[0].preview.targetId, 'big');
  // A cell ratio without a screenshot difference ratio is no preview.
  const rowOnly = v2({ entries: [{ id: 'home', viewports: [{ id: 'mobile', ratio: 9, state: 'complete', artifacts: { screenshot: { diff: { src: 'diff/home/mobile.png' } } } }] }], findings: [] });
  assert.equal(build({ runs: [], reports: [{ id: 'r1', value: rowOnly }] }).reports[0].preview, null);
});

test('preview focus is the centre of the topmost region with 10 % of the largest one, in percent of the padded canvas (R10.13)', () => {
  const diff = (extra) => ({ ratio: 1, src: 'diff/home/mobile.png', size: { a: { width: 390, height: 844 }, b: { width: 390, height: 1000 } }, ...extra });
  const focus = (d) => build({ runs: [], reports: [{ id: 'r1', value: v2({ entries: [{ id: 'home', viewports: [{ id: 'mobile', ratio: 1, state: 'complete', artifacts: { screenshot: { diff: d } } }] }], findings: [] }) }] }).reports[0].preview.focus;
  // A small region at the top and a large one in the middle of a page 1000 px tall (the larger height).
  const regions = [{ x: 0, y: 0, width: 10, height: 10, pixels: 50, unit: 'px' }, { x: 95, y: 450, width: 200, height: 100, pixels: 9000, unit: 'px' }];
  assert.deepEqual(focus(diff({ regions })), { x: 50, y: 50 });
  // Inserted content: the shifted rest of the page is the largest region, the change is above it (#563).
  const inserted = (pixels) => [{ x: 0, y: 600, width: 390, height: 400, pixels: 10000 }, { x: 0, y: 200, width: 390, height: 200, pixels }];
  assert.deepEqual(focus(diff({ regions: inserted(1000) })), { x: 50, y: 30 });
  assert.deepEqual(focus(diff({ regions: inserted(999) })), { x: 50, y: 80 });
  // The largest region counts only when it is usable.
  assert.deepEqual(focus(diff({ regions: [{ x: 0, y: 600, width: 390, height: 401, pixels: 10000 }, ...inserted(5).slice(1)] })), { x: 50, y: 30 });
  // The first region wins a tie of the top edge.
  assert.deepEqual(focus(diff({ regions: [{ x: 0, y: 0, width: 39, height: 100, pixels: 5 }, { x: 195, y: 0, width: 39, height: 100, pixels: 9 }] })), { x: 5, y: 5 });
  // No regions, no size, a region outside the canvas or a bad number: no focus.
  assert.equal(focus(diff({ regions: [] })), null);
  assert.equal(focus(diff({ regions: undefined })), null);
  assert.equal(focus({ ratio: 1, src: 'diff/home/mobile.png', regions }), null);
  assert.equal(focus(diff({ regions: [{ x: 300, y: 0, width: 100, height: 10, pixels: 9 }] })), null);
  assert.equal(focus(diff({ regions: [{ x: 0.5, y: 0, width: 10, height: 10, pixels: 9 }, 'x', null] })), null);
});
