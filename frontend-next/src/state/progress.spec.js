import { describe, expect, it } from 'vitest';
import { cellText, chipText, estimateText, percentDone, pollDelay, readProgress, reportCandidates, reportNamesOther, reportNamesRun, reportWaitDelay, reportsSince, runningRunId, sinceUpdate, usualCellMs, writesReport, basisText } from './progress.js';

const T0 = Date.parse('2026-12-18T09:40:00.000Z');
const base = () => ({
	schemaVersion: 1, runId: 'run1', command: 'after', side: 'local', state: 'running',
	startedAt: '2026-12-18T09:40:00.000Z', updatedAt: '2026-12-18T09:41:00.000Z',
	cells: { total: 8, done: 5, failed: 1 },
	current: { targetId: 'home', viewportId: 'mobile', step: 'settle', stepStartedAt: '2026-12-18T09:41:00.000Z' },
	estimate: { remainingMs: 30000, basis: 'this-run' },
});
const text = (value) => JSON.stringify(value);

describe('readProgress (R6.46 content checks, R10.24)', () => {
	it('accepts a valid file and keeps the state', () => {
		expect(readProgress(text(base()), 'run1', T0 + 61000)).toMatchObject({ runId: 'run1', view: 'running' });
	});
	it('derives stalled when a running file is more than 30 seconds old', () => {
		expect(readProgress(text(base()), 'run1', T0 + 60000 + 30001).view).toBe('stalled');
		expect(readProgress(text(base()), 'run1', T0 + 60000 + 30000).view).toBe('running');
		expect(readProgress(text({ ...base(), state: 'complete' }), 'run1', T0 + 3600000).view).toBe('complete');
	});
	it('reads as no progress for another run, a bad file or an oversized file', () => {
		const bad = [
			text({ ...base(), runId: 'run2' }),
			text({ ...base(), extra: 1 }),
			text({ ...base(), schemaVersion: 2 }),
			text({ ...base(), command: 'diff' }),
			text({ ...base(), side: '../x' }),
			text({ ...base(), state: 'stalled' }),
			text({ ...base(), startedAt: '2026-12-18T09:40:00Z' }),
			text({ ...base(), cells: { total: 2, done: 3, failed: 0 } }),
			text({ ...base(), current: { ...base().current, step: 'evil' } }),
			text({ ...base(), current: { ...base().current, targetId: '<b>x</b>' } }),
			text({ ...base(), estimate: { remainingMs: 86400001, basis: 'this-run' } }),
			text({ ...base(), estimate: { remainingMs: 5, basis: 'guess' } }),
			'[]', 'null', '{', '',
			text({ ...base(), side: 'a' }).replace('}', `}${' '.repeat(65 * 1024)}`),
		];
		for (const item of bad) expect(readProgress(item, 'run1', T0)).toBeNull();
		expect(readProgress(text(base()), '../run1', T0)).toBeNull();
	});
});

describe('timing of reads (R10.24)', () => {
	it('reads every 2 s while running, every 10 s while stalled, and stops when the state ends', () => {
		expect(pollDelay('running')).toBe(2000);
		expect(pollDelay('stalled')).toBe(10000);
		for (const view of ['complete', 'partial', 'failed', null]) expect(pollDelay(view)).toBeNull();
	});
	it('waits for the report every 5 s for 2 minutes, then every 30 s', () => {
		expect(reportWaitDelay(0)).toBe(5000);
		expect(reportWaitDelay(119999)).toBe(5000);
		expect(reportWaitDelay(120000)).toBe(30000);
	});
	it('expects a report only from after', () => {
		expect(writesReport({ command: 'after' })).toBe(true);
		for (const command of ['run', 'before', 'capture']) expect(writesReport({ command })).toBe(false);
	});
});

describe('the report of a run (R10.24)', () => {
	const reports = [
		{ id: 'r4', available: true, createdAt: '2026-12-18T10:00:00.000Z' },
		{ id: 'r3', available: false, createdAt: '2026-12-18T09:59:00.000Z' },
		{ id: 'r2', available: true, createdAt: '2026-12-18T09:50:00.000Z' },
		{ id: 'r1', available: true, createdAt: '2026-12-18T09:40:00.000Z' },
		{ id: 'r0', available: true, createdAt: null },
	];
	it('takes the available reports newer than the start, newest first', () => {
		expect(reportCandidates(reports, '2026-12-18T09:40:00.000Z').map((row) => row.id)).toEqual(['r4', 'r2']);
		expect(reportsSince(reports, '2026-12-18T09:40:00.000Z').map((row) => row.id), 'with the unavailable one').toEqual(['r4', 'r3', 'r2']);
		expect(reportCandidates(null, 'x')).toEqual([]);
		expect(reportCandidates(reports, '2026-12-18T09:40:00.000Z', new Set(['r4'])).map((row) => row.id)).toEqual(['r2']);
	});
	it('needs pair.bRunId or subject.runId to name the run', () => {
		expect(reportNamesRun({ schemaVersion: 4, pair: { bRunId: 'run1' } }, 'run1')).toBe(true);
		expect(reportNamesRun({ schemaVersion: 4, subject: { runId: 'run1' } }, 'run1')).toBe(true);
		expect(reportNamesRun({ schemaVersion: 4, pair: { aRunId: 'run1', bRunId: 'run0' } }, 'run1')).toBe(false);
		expect(reportNamesRun(null, 'run1')).toBe(false);
	});
	it('never takes a legacy report whose own pair field names the run, because the adapted report names another pair (R9.1)', () => {
		const legacy = { pair: { bRunId: 'run1' }, entries: [] };
		expect(reportNamesRun(legacy, 'run1')).toBe(false);
		expect(reportNamesRun({ ...legacy, schemaVersion: 1 }, 'run1')).toBe(false);
		expect(reportNamesRun({ ...legacy, schemaVersion: 4 }, 'run1')).toBe(true);
		expect(reportNamesRun({ ...legacy, schemaVersion: 99 }, 'run1'), 'a version that this viewer does not know shows its error').toBe(true);
	});
});

describe('texts (R10.24, R10.27)', () => {
	it('builds the run chip with a percent rounded down, and none for zero cells', () => {
		expect(chipText(base(), () => '09:40')).toBe('Run 09:40 · 62 %');
		expect(chipText({ ...base(), cells: { total: 0, done: 0, failed: 0 } }, () => '09:40')).toBe('Run 09:40');
		expect(percentDone({ total: 3, done: 3, failed: 0 })).toBe(100);
	});
	it('labels the estimate and never shows a number without a basis', () => {
		const iso = (value) => value;
		expect(estimateText(base(), iso)).toBe('about 30.0 s left, done around 2026-12-18T09:41:30.000Z');
		expect(basisText(base().estimate)).toBe('estimate from the cells of this run');
		expect(basisText({ remainingMs: 90000, basis: 'previous-run' })).toBe('estimate from the previous run with the same settings');
		expect(estimateText({ ...base(), estimate: { remainingMs: null, basis: 'none' } }, iso)).toBe('estimate not ready yet');
		expect(basisText({ remainingMs: null, basis: 'none' })).toBeNull();
	});
	it('gives the usual time of a cell only with a basis', () => {
		expect(usualCellMs(base())).toBe(10000);
		expect(usualCellMs({ ...base(), estimate: { remainingMs: null, basis: 'none' } })).toBeNull();
		expect(usualCellMs({ ...base(), cells: { total: 8, done: 8, failed: 0 } })).toBeNull();
	});
	it('names the current cell and the time since the last write', () => {
		expect(cellText(base().current)).toBe('settle of home · mobile');
		expect(cellText(null)).toBeNull();
		expect(sinceUpdate(base(), T0 + 60000 + 45000)).toBe('45.0 s');
	});
	it('finds the running run of the index', () => {
		expect(runningRunId({ runs: [{ id: 'a', progress: false }, { id: 'b', progress: true }] })).toBe('b');
		expect(runningRunId({ runs: [] })).toBeNull();
		expect(runningRunId(null)).toBeNull();
	});
});

describe('reportNamesOther (R10.24)', () => {
	it.each([
		['the pair of another run', { schemaVersion: 4, pair: { bRunId: 'run0' } }, true],
		['the single run of another report', { schemaVersion: 4, subject: { runId: 'run0' } }, true],
		['a report of a newer version that names another run', { schemaVersion: 99, pair: { bRunId: 'run0' } }, true],
		['a report of version 1 with an entry', { meta: { title: 'Example site', viewports: [{ id: 'desktop' }] }, entries: [{ id: 'home', title: 'Home', viewports: [{ id: 'desktop', state: 'failed' }] }] }, true],
		['a report of version 1 with an empty list of entries', { meta: { title: 'Example site', viewports: [] }, entries: [] }, true],
		['the run itself', { schemaVersion: 4, pair: { bRunId: 'run1' } }, false],
		['an empty object', {}, false],
		['an object that is no report', { status: 'starting' }, false],
		['a list', [], false],
		['nothing', null, false],
	])('%s', (_, report, other) => expect(reportNamesOther(report, 'run1')).toBe(other));
});
