import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cellView, historyItems, historyKey, readHistory, runningHistory, testsView, timeText, unreadNewer } from './tests-model.js';

const ID = (n) => `2026-12-18T10-00-${String(n).padStart(2, '0')}-000Z-1-abcdef0`;
const HASH = 'sha256:' + 'a'.repeat(64);
const complete = { state: 'complete' };
const row = (id, artifacts, ms = 1000) => ({ id, artifacts, durations: { a: ms, b: ms } });
const card = (ms = 1000, artifacts = { screenshot: complete }) => ({ id: 'card', kind: 'component', title: 'Card', viewports: [row('desktop', artifacts, ms), row('mobile', artifacts, ms)] });
const home = { id: 'home', kind: 'page', title: 'Home page', viewports: [row('desktop', { screenshot: complete, html: complete })] };
function report({ entries = [card(), home], findings = [], noFixture } = {}) {
	return {
		schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' },
		runs: [{ id: 'a', side: 'local', settingsHash: HASH }, { id: 'b', side: 'stage', settingsHash: HASH, ...(noFixture ? { noFixture } : {}) }],
		meta: { generated: '2026-12-18T10:00:00.000Z', viewports: [{ id: 'desktop' }, { id: 'mobile' }] },
		entries, findings, causes: [], checks: {},
	};
}
const finding = (targetId, viewportId, artifact) => ({ id: `${targetId}-${viewportId}-${artifact}`, targetId, viewportId, artifact, checkId: artifact });
const item = (n, value) => ({ reportId: ID(n), report: value });

describe('Tests atlas model (R10.60 to R10.63)', () => {
	it('lists the index rows for the walk, an unavailable row as a gap', () => {
		expect(historyItems({ reports: [{ id: ID(2), available: true }, { id: ID(1), available: false }] })).toEqual([
			{ id: ID(2), path: `reports/${ID(2)}/report.json` }, { id: ID(1), path: null },
		]);
	});
	it('shows a running walk with the reports of the last walk that this walk still reads (R10.60, R10.73)', () => {
		const rows = (from, to) => { const list = []; for (let n = from; n >= to; n--) list.push({ id: ID(n), available: n !== 9 }); return { reports: list }; };
		const running = (index, history, before) => runningHistory({ key: historyKey(index), history, last: before });
		const last = { history: Array.from({ length: 10 }, (_, at) => item(11 - at, report())) };
		const idsOf = (value) => value?.history.map((one) => one.reportId) ?? null;
		// Report 12 is new, so report 2 left the 10 newest. Report 9 has no file now. The walk found report 11 to be a gap.
		const part = [item(12, report()), { reportId: ID(11), gap: true }];
		const shown = running(rows(12, 1), part, last);
		expect(idsOf(shown)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map(ID));
		expect(shown.history.filter((one) => one.gap).map((one) => one.reportId)).toEqual([ID(11), ID(9)]);
		expect(shown.history[2].report).toBe(last.history[1].report);
		expect(idsOf(running(rows(12, 1), [], last))).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3].map(ID));
		expect(running(rows(12, 1), [], null).history).toEqual([{ reportId: ID(9), gap: true }]);
		expect(running(rows(8, 1), [], null)).toBe(null);
		expect(running(rows(30, 21), [], last)).toBe(null);
		// A report that the last walk could not read stays a gap. A report that had no file then, and has one now, waits.
		const gaps = { key: historyKey(rows(9, 8)), history: [{ reportId: ID(9), gap: true }, { reportId: ID(8), gap: true }] };
		expect(idsOf(running({ reports: [{ id: ID(9), available: true }, { id: ID(8), available: true }] }, [], gaps))).toEqual([ID(8)]);
	});
	it('stops a running walk at the known bytes, as the walk does (R10.60, R10.73)', () => {
		const sized = (n, bytes) => ({ ...item(n, report()), bytes });
		const ids = [6, 5, 4, 3, 2, 1];
		const key = historyKey({ reports: ids.map((n) => ({ id: ID(n), available: true })) });
		const last = { key, history: [sized(4, 20), sized(3, 1), { reportId: ID(2), gap: true, bytes: 9 }, sized(1, 1)] };
		const idsOf = (part, before = last) => runningHistory({ key, history: part, last: before }, { maxBytes: 64 })?.history.map((one) => one.reportId);
		// Report 5 is not read yet, so its size is not known.
		expect(idsOf([sized(6, 30)])).toEqual([6, 4, 3, 2, 1].map(ID));
		// 30 + 20 + 1 + 9 + 5 passes the bound at the last report. With 45 the comparison report 4 does not fit, and the walk ends there.
		expect(idsOf([sized(6, 30)], { ...last, history: [...last.history.slice(0, 3), sized(1, 5)] })).toEqual([6, 4, 3, 2].map(ID));
		expect(idsOf([sized(6, 45)])).toEqual([ID(6)]);
		expect(idsOf([{ reportId: ID(6), gap: true, bytes: 45 }])).toEqual([ID(6)]);
	});
	it('keeps the size of each report and gap of the walk (R10.60)', async () => {
		const good = JSON.stringify({ schemaVersion: 1 });
		const index = { reports: [ID(2), ID(1)].map((id) => ({ id, available: true })) };
		const result = await readHistory(index, async (path) => (path.includes(ID(2)) ? { status: 200, text: '{' } : { status: 404, text: good }));
		expect(result.history).toEqual([{ reportId: ID(2), gap: true, bytes: 1 }, { reportId: ID(1), gap: true, bytes: good.length }]);
	});
	it('reads the history through fetch, keeps a gap in place and caches each report', async () => {
		const files = { [`reports/${ID(3)}/report.json`]: JSON.stringify({ schemaVersion: 4 }), [`reports/${ID(2)}/report.json`]: '{' };
		const calls = [];
		const get = async (path) => { calls.push(path); return files[path] ? { status: 200, text: files[path] } : { status: 404, text: '' }; };
		const index = { reports: [ID(3), ID(2), ID(1)].map((id) => ({ id, available: true, createdAt: null })) };
		const result = await readHistory(index, get);
		// The first file does not adapt (no entries): every row is a gap, and none counts as a match.
		expect(result.history.map((entry) => entry.gap)).toEqual([true, true, true]);
		expect(calls.length).toBe(3);
	});
	it('reads a report once with one cache and keeps only the reports of the walk', async () => {
		const valid = readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8');
		const calls = [];
		const get = async (path) => { calls.push(path); return { status: 200, text: valid }; };
		const cache = new Map([['old-id', { report: {}, bytes: 1 }]]);
		const index = { reports: [{ id: ID(2), available: true }] };
		const first = await readHistory(index, get, cache);
		expect(first.history[0].report).toBeTruthy();
		await readHistory(index, get, cache);
		expect(calls).toEqual([`reports/${ID(2)}/report.json`]);
		expect([...cache.keys()]).toEqual([ID(2)]);
	});
	it('links a cell of a type without a hash value with an empty artifact segment (R10.63)', () => {
		const quiet = { id: 'home', kind: 'page', title: 'Home', viewports: [row('desktop', { console: { state: 'complete', result: { checks: 1 } } })] };
		const view = testsView([item(1, report({ entries: [quiet] }))]);
		expect(view.rows[0].cells[0].href).toBe(`#r-${ID(1)}/evidence/home/desktop`);
	});
	it('names the newer reports that could not be read (R10.60)', () => {
		const history = [{ reportId: ID(3), gap: true }, item(2, report()), { reportId: ID(1), gap: true }];
		expect(unreadNewer({ reports: [{ id: ID(3), createdAt: '2026-12-18T09:40:00.000Z' }] }, history)).toEqual([{ id: ID(3), createdAt: '2026-12-18T09:40:00.000Z' }]);
	});
	it('gives the cell words of R10.61', () => {
		expect(cellView({ state: 'not-selected' })).toEqual({ kind: 'not-selected', word: 'not selected' });
		expect(cellView({ state: 'no-instance' })).toEqual({ kind: 'no-instance', word: '—' });
		expect(cellView({ class: 'explained', state: 'complete', coverage: { count: 1, of: 4 } })).toMatchObject({ word: 'explained', coverage: '1/4', incomplete: null });
		expect(cellView({ class: null, state: 'failed', coverage: { count: 1, of: 1 } })).toMatchObject({ word: 'unclassified', incomplete: 'failed', coverage: null });
	});
	it('writes the time against the median (R10.62)', () => {
		expect(timeText({ ms: 3100, median: 2600, medianOf: 3, change: 19.2 })).toBe('3.1 s · median 2.6 s · +19.2 %');
		expect(timeText({ ms: 3100, median: null, medianOf: 2, change: null })).toBe('3.1 s · no median yet (2 runs)');
		expect(timeText({ ms: null })).toBe('not measured');
		expect(timeText({ ms: 100, median: 0, medianOf: 3, change: null })).toBe('0.1 s · median 0.0 s');
	});
	it('builds rows, links, filters and the fold line (R10.63)', () => {
		const newest = report({ findings: [finding('card', 'mobile', 'screenshot')], noFixture: ['hero'] });
		const history = [item(9, newest), item(8, report({ entries: [card(), home] })), item(7, report()), item(6, report())];
		const view = testsView(history);
		expect(view.columns.map((column) => column.label)).toEqual(['Visual', 'HTML']);
		expect(view.rows.map((r) => [r.targetId, r.href])).toEqual([['card', '#component/card'], ['home', '#page/home']]);
		const visual = view.rows[0].cells[0];
		expect(visual.view).toMatchObject({ word: 'unexplained', coverage: '1/2' });
		expect(visual.href).toBe(`#r-${ID(9)}/evidence/card/mobile/screenshot`);
		expect(view.rows[0].cells[1].view.kind).toBe('not-selected');
		expect(view.cannotRun).toEqual([{ targetId: 'hero', kind: 'component' }]);
		expect(view.total).toBe(3);
		expect(view.notSelected).toContain('Speed');
		expect(testsView(history, { filter: 'differences' }).rows.map((r) => r.targetId)).toEqual(['card']);
		// A search of a typed link can hold spaces at its ends.
		expect(testsView(history, { q: ' CARD ' }).rows.map((r) => r.targetId)).toEqual(['card']);
		expect(testsView(history, { filter: 'not-selected' }).rows.map((r) => r.targetId)).toEqual(['card']);
		expect(testsView(history, { filter: 'no-design' }).rows.map((r) => r.targetId)).toEqual(['card']);
		for (const filter of ['not-selected', 'differences', 'slower']) expect(testsView(history, { filter }).cannotRun).toEqual([]);
		// #673: a component that cannot run has no design check either, unless an older report has its layout record.
		expect(testsView(history, { filter: 'no-design' }).body.map((line) => line.row?.targetId ?? line.item.targetId)).toEqual(['card', 'hero']);
		expect(testsView(history, { filter: 'no-design', q: 'card' }).cannotRun).toEqual([]);
		const pages = [item(9, report({ noFixture: ['page--home', 'hero'] })), item(8, report({ entries: [{ ...card(), id: 'hero', artifacts: { layout: {} } }] }))];
		expect(testsView(pages, { filter: 'no-design' }).cannotRun).toEqual([]);
		expect(testsView(history, { q: 'HOME PAGE' }).rows.map((r) => r.targetId)).toEqual(['home']);
		const mobile = testsView(history, { viewport: 'mobile' });
		expect(mobile.rows[1].cells[0].view.kind).toBe('no-instance');
		expect(testsView(history, { viewport: 'watch' }).viewportUnknown).toBe(true);
	});
	it('puts a component cannot run row after the component rows and a page row after the page rows (R10.61 item 4)', () => {
		const view = testsView([item(9, report({ noFixture: ['page--about', 'hero'] }))]);
		expect(view.body.map((line) => (line.row ?? line.item).targetId)).toEqual(['card', 'hero', 'home', 'page--about']);
		expect(view.body.map((line) => line.type)).toEqual(['row', 'cannot-run', 'row', 'cannot-run']);
	});
	it('counts the older gaps of the history (R10.60)', () => {
		const view = testsView([{ reportId: ID(9), gap: true }, item(8, report()), { reportId: ID(7), gap: true }, item(6, report())]);
		expect(view.reportId).toBe(ID(8));
		expect(view.olderGaps).toBe(1);
	});
	it('marks a row slower than usual against the median of comparable reports (R10.62)', () => {
		const history = [item(9, report({ entries: [card(2000), home] })), item(8, report()), item(7, report()), item(6, report())];
		const view = testsView(history, { filter: 'slower' });
		expect(view.rows.map((r) => r.targetId)).toEqual(['card']);
		expect(view.rows[0].timeText).toBe('4.0 s · median 2.0 s · +100 %');
	});
	it('returns null when no report of the history loads', () => {
		expect(testsView([{ reportId: ID(1), gap: true }])).toBe(null);
	});
});
