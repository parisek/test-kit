import test from 'node:test';
import assert from 'node:assert/strict';
import { pageMap, MAX_MAP_ITEMS } from '../../src/query/atlas.js';
import { TEST_TYPES, historyIds, walkHistory, lastFinished, typeCell, atlasModel, selectedKinds, rowTime, comparable, median, timeFacts, historyTypes, historyTimes } from '../../src/report/atlas.js';

const ID = (second) => `2026-12-18T10-00-${String(second).padStart(2, '0')}-000Z-1-abcdef0`;
const HASH = 'sha256:' + 'a'.repeat(64);
const complete = { state: 'complete' };

// A small report of version 4 in memory. The pure functions read only these keys.
function report({ entries, findings = [], hash = HASH, side = 'stage', kind = 'update', noFixture, viewports = ['desktop', 'mobile'] } = {}) {
	return {
		schemaVersion: 4, pair: { kind, aRunId: 'a', bRunId: 'b' },
		runs: [{ id: 'a', side: 'local', settingsHash: hash }, { id: 'b', side, settingsHash: hash, ...(noFixture ? { noFixture } : {}) }],
		meta: { generated: '2026-12-18T10:00:00.000Z', viewports: viewports.map((id) => ({ id })) },
		entries, findings, causes: [], checks: {},
	};
}
const row = (id, artifacts, ms = 1000) => ({ id, artifacts, durations: { a: ms, b: ms } });
const card = (ms = 1000) => ({ id: 'card', kind: 'component', title: 'Card', viewports: [row('desktop', { screenshot: complete, html: complete }, ms), row('mobile', { screenshot: complete, html: complete }, ms)] });
const home = { id: 'home', kind: 'page', title: 'Home', viewports: [row('desktop', { screenshot: complete, html: { state: 'failed' } })] };
const project = { id: '@project', kind: 'project', viewports: [], artifacts: { lint: { state: 'complete', result: { checks: 1 } }, 'site-files': { state: 'complete', result: { checks: 1 } } } };
const finding = (targetId, viewportId, artifact) => ({ id: `${targetId}-${viewportId}-${artifact}`, targetId, viewportId, artifact, checkId: artifact });

test('the test types follow R10.61 and name each kind as the tabs do', () => {
	assert.deepEqual(TEST_TYPES.slice(0, 8).map((type) => type.label), ['Visual', 'HTML', 'HTTP', 'Content', 'Accessibility', 'Speed', 'Behavior', 'Design']);
	assert.ok(TEST_TYPES.some((type) => type.kind === 'site-files'));
});

test('historyIds keeps the 10 newest capture run IDs, newest first, and marks a row with path null as a gap (R10.60)', () => {
	const ids = Array.from({ length: 12 }, (_, index) => ID(index));
	const result = historyIds([...ids, 'not-an-id', ID(3), { id: ID(20), path: null }]);
	assert.deepEqual(historyIds([{ id: ID(1), path: `reports/${ID(1)}/report.json` }, { id: ID(2), path: 'reports/other/report.json' }]), [{ id: ID(2), gap: true }, { id: ID(1), gap: false }]);
	assert.equal(result.length, 10);
	assert.deepEqual(result[0], { id: ID(20), gap: true });
	assert.deepEqual(result[1], { id: ID(11), gap: false });
	assert.equal(result.at(-1).id, ID(3));
});

test('walkHistory keeps gaps in place, counts bytes and stops at the bound (R10.60)', async () => {
	const files = { [ID(3)]: 40, [ID(2)]: 'bad', [ID(1)]: 40, [ID(0)]: 40 };
	const read = async (id, left) => {
		const size = files[id];
		if (size === 'bad') throw Object.assign(new Error('not JSON'), { bytes: 5 });
		if (size > left) throw Object.assign(new Error('over'), { overBudget: true });
		return { report: { id }, bytes: size };
	};
	const all = await walkHistory(Object.keys(files), read, { maxBytes: 1000 });
	assert.deepEqual(all.history.map((item) => (item.gap ? 'gap' : item.report.id)), [ID(3), 'gap', ID(1), ID(0)]);
	assert.equal(all.bytes, 125);
	assert.equal(lastFinished(all.history), 0);
	const bounded = await walkHistory(Object.keys(files), read, { maxBytes: 90 });
	assert.deepEqual(bounded.history.map((item) => item.reportId), [ID(3), ID(2), ID(1)]);
	assert.equal(bounded.reportsOmitted, 1);
	// A reader that claims fewer bytes than its result cannot pass the bound.
	const lying = await walkHistory([ID(1)], async () => ({ report: {}, bytes: 2000 }), { maxBytes: 1000 });
	assert.equal(lying.reportsOmitted, 1);
	assert.equal(lastFinished([{ reportId: ID(1), gap: true }]), -1);
});

test('typeCell gives the worst class, the coverage and the state over the viewports (R10.61)', () => {
	const value = report({ entries: [card(), home, project], findings: [finding('card', 'mobile', 'screenshot')] });
	assert.deepEqual(typeCell(value, value.entries[0], 'screenshot'), { class: 'unexplained', state: 'complete', coverage: { count: 1, of: 2 } });
	assert.deepEqual(typeCell(value, value.entries[0], 'html'), { class: 'match', state: 'complete', coverage: { count: 2, of: 2 } });
	assert.deepEqual(typeCell(value, value.entries[1], 'html'), { class: null, state: 'failed', coverage: { count: 1, of: 1 } });
	assert.deepEqual(typeCell(value, value.entries[0], 'a11y'), { state: 'not-selected' });
	assert.deepEqual(typeCell(value, value.entries[1], 'screenshot', 'mobile'), { state: 'no-instance' });
	assert.deepEqual(typeCell(value, value.entries[0], 'screenshot', 'desktop'), { class: 'match', state: 'complete', coverage: { count: 1, of: 1 } });
	assert.equal(typeCell(value, value.entries[2], 'lint').state, 'complete');
});

test('atlasModel builds rows, the project line, cannot run rows and the fold line (R10.63, R11.32)', () => {
	const value = report({ entries: [home, card(), project], noFixture: ['hero', 'page--about', 'card'] });
	const model = atlasModel(value);
	assert.deepEqual(model.rows.map((item) => item.targetId), ['card', 'home']);
	assert.deepEqual(model.columns, ['screenshot', 'html']);
	assert.deepEqual(Object.keys(model.project), ['lint', 'site-files']);
	assert.deepEqual(model.cannotRun, [{ targetId: 'hero', kind: 'component' }, { targetId: 'page--about', kind: 'page' }]);
	assert.ok(model.notSelected.includes('lighthouse') && !model.notSelected.includes('lint'));
	assert.deepEqual(selectedKinds(value), ['screenshot', 'html', 'lint', 'site-files']);
	assert.equal(atlasModel(value, { viewportId: 'mobile' }).rows[1].cells.screenshot.state, 'no-instance');
});

test('rowTime sums durations.b and gives null for a gap or an incomplete artifact (R10.62)', () => {
	assert.equal(rowTime(card(1200)), 2400);
	assert.equal(rowTime(home), null);
	assert.equal(rowTime({ viewports: [{ id: 'x', artifacts: {}, durations: { a: 1, b: null } }] }), null);
	assert.equal(rowTime({ viewports: [{ id: 'x', artifacts: {} }] }), null);
	assert.equal(rowTime({ viewports: [] }), null);
});

test('comparable needs the same kind, counts, side and settingsHash (R10.62)', () => {
	const base = report({ entries: [card()] });
	assert.equal(comparable(base, report({ entries: [card()] })), true);
	assert.equal(comparable(base, report({ entries: [card()], kind: 'deploy' })), false);
	assert.equal(comparable(base, report({ entries: [card(), home] })), false);
	assert.equal(comparable(base, report({ entries: [card()], viewports: ['desktop'] })), false);
	assert.equal(comparable(base, report({ entries: [card()], side: 'prod' })), false);
	assert.equal(comparable(base, report({ entries: [card()], hash: 'sha256:' + 'b'.repeat(64) })), false);
	assert.equal(comparable(report({ entries: [card()], hash: null }), report({ entries: [card()], hash: null })), false);
});

test('timeFacts gives the median of at most 8 older comparable reports and the slower rule (R10.62)', () => {
	assert.equal(median([3, 1, 2]), 2);
	assert.equal(median([4, 1, 2, 3]), 2.5);
	const item = (second, ms, options = {}) => ({ reportId: ID(second), report: report({ entries: [card(ms)], ...options }) });
	// Newest first. The newest takes 1500 ms on each viewport (3000 ms in all).
	const history = [item(9, 1500), item(8, 1000), { reportId: ID(7), gap: true }, item(6, 1000, { side: 'prod' }), item(5, 1100), item(4, 1000)];
	const facts = timeFacts(history, 0, 'card');
	assert.deepEqual(facts, { ms: 3000, median: 2000, medianOf: 3, change: 50, slower: true, note: 'measured on the machine of each run' });
	// Fewer than 3 times: no median.
	assert.deepEqual(timeFacts(history, 1, 'card'), { ms: 2000, median: null, medianOf: 2, change: null, slower: null, note: 'measured on the machine of each run' });
	// Above by 20 % but by 500 ms or less: not slower.
	const small = [item(9, 300), item(8, 200), item(7, 200), item(6, 200)];
	assert.equal(timeFacts(small, 0, 'card').slower, false);
	// At most 8 values.
	const long = [item(20, 1000), ...Array.from({ length: 9 }, (_, index) => item(19 - index, 1000))];
	assert.equal(timeFacts(long, 0, 'card').medianOf, 8);
	// A comparable report without a time counts toward the 8: the 9th older report is not read.
	const withNull = [item(20, 1000), { reportId: ID(19), report: report({ entries: [home] }) }, ...Array.from({ length: 8 }, (_, index) => item(18 - index, 1000))];
	withNull[1].report.entries = [{ ...card(), viewports: [row('desktop', {}, 1000), { id: 'mobile', artifacts: {} }] }];
	assert.equal(timeFacts(withNull, 0, 'card').medianOf, 7);
	assert.deepEqual(historyTimes(history, 'card')[2], { ms: null, median: null, medianOf: 0, change: null, slower: null, note: 'measured on the machine of each run' });
});

test('historyTypes keeps gaps and absent targets in place (R10.66, R11.32)', () => {
	const history = [
		{ reportId: ID(3), report: report({ entries: [card()], findings: [finding('card', 'desktop', 'html')] }) },
		{ reportId: ID(2), gap: true },
		{ reportId: ID(1), report: report({ entries: [home] }) },
	];
	assert.deepEqual(historyTypes(history, 'card'), [
		{ reportId: ID(3), types: { screenshot: { class: 'match', state: 'complete' }, html: { class: 'unexplained', state: 'complete' } }, ms: 2000 },
		{ reportId: ID(2), gap: true },
		{ reportId: ID(1), absent: true },
	]);
});

test('pageMap keeps at most 100 items for each viewport and side and counts the rest (R11.32)', () => {
	const items = Array.from({ length: 120 }, (_, index) => ({ id: `c${String(index).padStart(3, '0')}`, count: 1 }));
	const entry = { id: 'home', viewports: [{ id: 'desktop', components: { a: null, b: { state: 'complete', items, omitted: 5 } } }, { id: 'mobile' }] };
	const map = pageMap(report({ entries: [entry] }), entry);
	assert.deepEqual(map[0], { viewportId: 'desktop', side: 'a', state: 'missing', items: [], omitted: 0 });
	assert.equal(map[1].items.length, MAX_MAP_ITEMS);
	assert.equal(map[1].omitted, 25);
	assert.deepEqual(map[2], { viewportId: 'mobile', side: 'a', state: 'not-recorded' });
});
