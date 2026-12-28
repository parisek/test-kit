import { describe, expect, it } from 'vitest';
import { createRunWatch } from './run-watch.js';
import { createViewer } from './viewer.js';

const START = '2026-12-18T09:40:00.000Z';
const progress = (extra = {}) => ({
	schemaVersion: 1, runId: 'run1', command: 'after', side: 'local', state: 'running', startedAt: START, updatedAt: START,
	cells: { total: 4, done: 1, failed: 0 }, current: null, estimate: { remainingMs: null, basis: 'none' }, ...extra,
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function harness({ files = {}, reports = {}, reload = async () => {} } = {}) {
	const { state, dispatch } = createViewer();
	const timers = [];
	let clock = Date.parse(START);
	let shown = true;
	const reads = [];
	const watch = createRunWatch({
		state, dispatch,
		get: async (path) => {
			reads.push(path);
			const body = files[path];
			if (body instanceof Error) throw body;
			return body === undefined ? { status: 404, text: '' } : { status: 200, text: typeof body === 'string' ? body : JSON.stringify(body) };
		},
		readReport: async (id) => { reads.push(`report:${id}`); return reports[id] ?? null; },
		reloadIndex: async () => { reads.push('index'); await reload(); },
		now: () => clock,
		visible: () => shown,
		setTimer: (fn, ms) => { const timer = { fn, ms, done: false }; timers.push(timer); return timer; },
		clearTimer: (timer) => { if (timer) timer.done = true; },
	});
	const next = async () => {
		const timer = timers.find((item) => !item.done);
		if (!timer) return null;
		timer.done = true;
		clock += timer.ms;
		await timer.fn();
		await settle();
		return timer.ms;
	};
	return { state, dispatch, watch, reads, next, files, setShown: (value) => { shown = value; }, pending: () => timers.filter((item) => !item.done) };
}

describe('createRunWatch (R10.24)', () => {
	it('reads every 2 s while running and stops when the state ends', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress({ command: 'run' }) } });
		h.watch.track(['run1']);
		await settle();
		expect(h.state.progress.run1.progress.view).toBe('running');
		h.files['runs/run1/progress.json'] = progress({ command: 'run', updatedAt: '2026-12-18T09:40:02.000Z' });
		expect(await h.next()).toBe(2000);
		h.files['runs/run1/progress.json'] = progress({ command: 'run', state: 'complete', updatedAt: '2026-12-18T09:40:04.000Z' });
		expect(await h.next()).toBe(2000);
		expect(h.state.progress.run1.progress.view).toBe('complete');
		// `run` writes no report: no wait, no read of the index.
		expect(h.pending()).toEqual([]);
		expect(h.reads).not.toContain('index');
	});
	it('reads every 10 s while stalled, so a run that continues leaves the state', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress({ updatedAt: '2026-12-18T09:39:00.000Z' }) } });
		h.watch.track(['run1']);
		await settle();
		expect(h.state.progress.run1.progress.view).toBe('stalled');
		h.files['runs/run1/progress.json'] = progress({ updatedAt: '2026-12-18T09:40:09.000Z' });
		expect(await h.next()).toBe(10000);
		expect(h.state.progress.run1.progress.view).toBe('running');
	});
	it('stops while the page is hidden and starts again when it is visible', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress() } });
		h.watch.track(['run1']);
		await settle();
		h.setShown(false);
		h.watch.visibility();
		expect(h.pending()).toEqual([]);
		h.setShown(true);
		h.watch.visibility();
		await settle();
		expect(h.reads.filter((path) => path.endsWith('progress.json'))).toHaveLength(2);
		expect(h.pending()).toHaveLength(1);
	});
	it('keeps the last progress after a failed read and tries again', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress() } });
		h.watch.track(['run1']);
		await settle();
		h.files['runs/run1/progress.json'] = new Error('network');
		expect(await h.next()).toBe(2000);
		expect(h.state.progress.run1).toMatchObject({ status: 'ready', readError: true });
		expect(h.pending()[0].ms).toBe(10000);
	});
	it('waits for the report of an after run: the newest newer report that names the run', async () => {
		const h = harness({
			files: { 'runs/run1/progress.json': progress({ state: 'complete' }) },
			reports: { rep3: { schemaVersion: 4, pair: { bRunId: 'other' } }, rep2: { schemaVersion: 4, pair: { bRunId: 'run1' } } },
		});
		h.state.index = { reports: [], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(h.state.runReport.run1).toBeUndefined();
		expect(h.pending()[0].ms).toBe(5000);
		h.state.index = { reports: [
			{ id: 'rep3', available: true, createdAt: '2026-12-18T09:45:00.000Z' },
			{ id: 'rep2', available: true, createdAt: '2026-12-18T09:44:00.000Z' },
			{ id: 'rep1', available: true, createdAt: '2026-12-18T09:00:00.000Z' },
		], runs: [] };
		await h.next();
		expect(h.reads).toContain('index');
		expect(h.state.runReport.run1).toBe('rep2');
		expect(h.reads).not.toContain('report:rep1');
		expect(h.pending()).toEqual([]);
	});
	it('takes the newest report of the run when its first read failed, with the next index read', async () => {
		const reports = { rep2: { schemaVersion: 4, pair: { bRunId: 'run1' } }, rep3: null };
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports });
		h.state.index = { reports: [
			{ id: 'rep3', available: true, createdAt: '2026-12-18T09:45:00.000Z' },
			{ id: 'rep2', available: true, createdAt: '2026-12-18T09:44:00.000Z' },
		], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(h.state.runReport.run1).toBe('rep2');
		expect(h.state.runUnread.run1, 'a newer report could not be read').toBe('rep3');
		h.watch.indexRead('run1');
		await settle();
		expect(h.state.runReport.run1, 'still unread, so the found one stays').toBe('rep2');
		expect(h.state.runUnread.run1).toBe('rep3');
		reports.rep3 = { schemaVersion: 4, pair: { bRunId: 'run1' } };
		h.watch.indexRead('run1');
		await settle();
		expect(h.state.runReport.run1).toBe('rep3');
		expect(h.state.runUnread.run1).toBeUndefined();
		expect(h.reads.filter((path) => path === 'report:rep2'), 'the found report is not read again').toHaveLength(1);
		expect(h.pending()).toEqual([]);
	});
	it('names a newer report that the index lists as unavailable, never reads it, and takes it once it is available', async () => {
		const reports = { rep2: { schemaVersion: 4, pair: { bRunId: 'run1' } }, rep3: { schemaVersion: 4, pair: { bRunId: 'run1' } } };
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports });
		const list = (newest) => ({ reports: [
			{ id: 'rep3', available: newest, createdAt: '2026-12-18T09:45:00.000Z' },
			{ id: 'rep2', available: true, createdAt: '2026-12-18T09:44:00.000Z' },
			{ id: 'rep1', available: false, createdAt: '2026-12-18T09:43:00.000Z' },
		], runs: [] });
		h.state.index = list(false);
		h.watch.track(['run1']);
		await settle();
		expect(h.state.runReport.run1).toBe('rep2');
		expect(h.state.runUnread.run1).toBe('rep3');
		expect(h.reads).not.toContain('report:rep3');
		h.state.index = list(true);
		h.watch.indexRead('run1');
		await settle();
		expect(h.state.runReport.run1).toBe('rep3');
		expect(h.state.runUnread.run1, 'an older unavailable report is no gap').toBeUndefined();
	});
	it('names a newer unavailable report that arrives after the report was found', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports: { rep2: { schemaVersion: 4, pair: { bRunId: 'run1' } } } });
		const found = { id: 'rep2', available: true, createdAt: '2026-12-18T09:44:00.000Z' };
		h.state.index = { reports: [found], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(h.state.runUnread.run1).toBeUndefined();
		h.state.index = { reports: [{ id: 'rep3', available: false, createdAt: '2026-12-18T09:45:00.000Z' }, found], runs: [] };
		h.watch.indexRead('run1');
		await settle();
		expect(h.state.runReport.run1).toBe('rep2');
		expect(h.state.runUnread.run1).toBe('rep3');
	});
	it('goes on to the next report when a legacy report names the run only before it is adapted (R10.24, R9.1)', async () => {
		const reports = { rep2: { schemaVersion: 4, pair: { bRunId: 'run1' } }, rep3: { pair: { bRunId: 'run1' }, entries: [] } };
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports });
		h.state.index = { reports: [
			{ id: 'rep3', available: true, createdAt: '2026-12-18T09:45:00.000Z' },
			{ id: 'rep2', available: true, createdAt: '2026-12-18T09:44:00.000Z' },
		], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(h.reads).toContain('report:rep3');
		expect(h.state.runReport.run1).toBe('rep2');
	});
	it('finishes a slow read of a newer report although the index is read again in between', async () => {
		let end = null;
		const reports = { rep2: { schemaVersion: 4, pair: { bRunId: 'run1' } } };
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports });
		const row = (id, minute) => ({ id, available: true, createdAt: `2026-12-18T09:${minute}:00.000Z` });
		h.state.index = { reports: [row('rep2', 44)], runs: [] };
		h.watch.track(['run1']);
		await settle();
		reports.rep3 = new Promise((resolve) => { end = resolve; });
		h.state.index = { reports: [row('rep3', 45), row('rep2', 44)], runs: [] };
		h.watch.indexRead('run1');
		await settle();
		h.watch.indexRead('run1');
		await settle();
		end({ schemaVersion: 4, pair: { bRunId: 'run1' } });
		await settle();
		expect(h.state.runReport.run1).toBe('rep3');
		expect(h.reads.filter((path) => path === 'report:rep3')).toHaveLength(1);
	});
	it('forgets an invalid report that names another run after it is read again', async () => {
		const reports = { rep2: { schemaVersion: 4, pair: { bRunId: 'run1' } } };
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports });
		h.state.index = { reports: [{ id: 'rep2', available: true, createdAt: '2026-12-18T09:44:00.000Z' }], runs: [] };
		h.watch.track(['run1']);
		await settle();
		reports.rep2 = { schemaVersion: 4, pair: { bRunId: 'other' } };
		h.watch.reportInvalid('run1');
		await settle();
		expect(h.state.runReport.run1 ?? null).toBe(null);
		expect(h.pending(), 'it waits for the next report').toHaveLength(1);
	});
	it('forgets the unread report once it was read and names another run, also when the found one cannot be read', async () => {
		const reports = { rep2: { schemaVersion: 4, pair: { bRunId: 'run1' } }, rep3: null };
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports });
		h.state.index = { reports: [
			{ id: 'rep3', available: true, createdAt: '2026-12-18T09:45:00.000Z' },
			{ id: 'rep2', available: true, createdAt: '2026-12-18T09:44:00.000Z' },
		], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(h.state.runUnread.run1).toBe('rep3');
		Object.assign(reports, { rep2: null, rep3: { schemaVersion: 4, pair: { bRunId: 'other' } } });
		h.watch.reportInvalid('run1');
		await settle();
		expect(h.state.runReport.run1).toBe('rep2');
		expect(h.state.runUnread.run1, 'the shown report is not a newer one').toBeUndefined();
	});
	it.each([
		['an older report of the run takes its place', { schemaVersion: 4, pair: { bRunId: 'run1' } }, 'rep1', 'rep2'],
		['an older report cannot be read either', null, 'rep2', undefined],
	])('names only a newer report as unread when the shown one fails and %s', async (_, older, shown, unread) => {
		const reports = { rep2: { schemaVersion: 4, pair: { bRunId: 'run1' } }, rep1: older };
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports });
		h.state.index = { reports: [
			{ id: 'rep2', available: true, createdAt: '2026-12-18T09:45:00.000Z' },
			{ id: 'rep1', available: true, createdAt: '2026-12-18T09:44:00.000Z' },
		], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(h.state.runReport.run1).toBe('rep2');
		reports.rep2 = null;
		h.watch.reportInvalid('run1');
		await settle();
		expect(h.state.runReport.run1).toBe(shown);
		expect(h.state.runUnread.run1).toBe(unread);
	});
	it.each([['an empty object', {}], ['an object that names no run', { schemaVersion: 4 }], ['a list', []]])('reads a newer report again that was %s at first', async (_, broken) => {
		const reports = { rep2: broken, rep1: { schemaVersion: 4, pair: { bRunId: 'run1' } } };
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports });
		h.state.index = { reports: [
			{ id: 'rep2', available: true, createdAt: '2026-12-18T09:45:00.000Z' },
			{ id: 'rep1', available: true, createdAt: '2026-12-18T09:44:00.000Z' },
		], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(h.state.runReport.run1).toBe('rep1');
		expect(h.state.runUnread.run1).toBe('rep2');
		reports.rep2 = { schemaVersion: 4, pair: { bRunId: 'run1' } };
		h.watch.indexRead('run1');
		await settle();
		expect(h.state.runReport.run1).toBe('rep2');
		expect(h.state.runUnread.run1).toBeUndefined();
	});
	it('reaches a matching report behind more than 20 newer reports that cannot be read', async () => {
		const h = harness({
			files: { 'runs/run1/progress.json': progress({ state: 'complete' }) },
			reports: { old: { schemaVersion: 4, pair: { bRunId: 'run1' } } },
		});
		const unread = Array.from({ length: 25 }, (_, i) => ({ id: `u${i}`, available: true, createdAt: `2026-12-18T10:${String(59 - i).padStart(2, '0')}:00.000Z` }));
		h.state.index = { reports: [...unread, { id: 'old', available: true, createdAt: '2026-12-18T09:41:00.000Z' }], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(h.state.runReport.run1).toBe('old');
	});
	it('reads the index every 30 s after 2 minutes of waiting', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'partial' }) } });
		h.state.index = { reports: [], runs: [] };
		h.watch.track(['run1']);
		await settle();
		const delays = [];
		for (let i = 0; i < 26; i++) delays.push(await h.next());
		expect(delays.slice(0, 24).every((ms) => ms === 5000)).toBe(true);
		expect(delays.at(-1)).toBe(30000);
	});
	it('keeps the last cell seen, so a failed run says where it stopped (R10.27)', async () => {
		const cell = { targetId: 'home', viewportId: 'mobile', step: 'settle', stepStartedAt: START };
		const h = harness({ files: { 'runs/run1/progress.json': progress({ current: cell }) } });
		h.watch.track(['run1']);
		await settle();
		h.files['runs/run1/progress.json'] = progress({ state: 'failed', current: null });
		await h.next();
		expect(h.state.progress.run1).toMatchObject({ lastCell: { cell, done: 1 }, progress: { view: 'failed', current: null } });
	});
	it('reads a rejected report only once and reads nothing while hidden', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports: { rep3: { schemaVersion: 4, pair: { bRunId: 'other' } } } });
		h.state.index = { reports: [{ id: 'rep3', available: true, createdAt: '2026-12-18T09:45:00.000Z' }], runs: [] };
		h.watch.track(['run1']);
		await settle();
		await h.next();
		expect(h.reads.filter((path) => path === 'report:rep3')).toHaveLength(1);
		h.setShown(false);
		const before = h.reads.length;
		await h.next();
		expect(h.reads.slice(before).filter((path) => path !== 'index')).toEqual([]);
	});
	it('waits for no report after a failed run', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'failed' }) } });
		h.state.index = { reports: [], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(h.state.progress.run1.progress.view).toBe('failed');
		expect(h.pending()).toEqual([]);
	});
	it('ends the wait when the command fails after its capture (R6.44, R10.24)', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) } });
		h.state.index = { reports: [], runs: [] };
		h.watch.track(['run1']);
		await settle();
		expect(await h.next()).toBe(5000);
		expect(h.state.progress.run1.progress.view).toBe('complete');
		h.files['runs/run1/progress.json'] = progress({ state: 'failed' });
		await h.next();
		expect(h.state.progress.run1.progress.view).toBe('failed');
		expect(h.pending()).toEqual([]);
	});
	it.each([
		['a failed read', () => new Error('offline')],
		['a missing file', () => undefined],
		['an invalid file', () => '{"state":"failed"}'],
		['a file of another run', () => progress({ state: 'failed', runId: 'run2' })],
	])('goes on waiting for the report after %s (R10.24)', async (_, file) => {
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reports: { rep1: { schemaVersion: 4, pair: { bRunId: 'run1' } } } });
		h.state.index = { reports: [], runs: [] };
		h.watch.track(['run1']);
		await settle();
		h.files['runs/run1/progress.json'] = file();
		expect(await h.next()).toBe(5000);
		// The last progress stays, and the wait keeps its pace.
		expect(h.state.progress.run1).toMatchObject({ status: 'ready', readError: false, progress: { view: 'complete' } });
		expect(await h.next()).toBe(5000);
		h.state.index = { reports: [{ id: 'rep1', available: true, createdAt: '2026-12-18T09:50:00.000Z' }], runs: [] };
		await h.next();
		expect(h.state.runReport.run1).toBe('rep1');
		expect(h.pending()).toEqual([]);
	});
	it('leaves a run that opens again during an index read to its new watch', async () => {
		let release = null;
		const h = harness({ files: { 'runs/run1/progress.json': progress({ state: 'complete' }) }, reload: () => new Promise((resolve) => { release = resolve; }) });
		h.state.index = { reports: [], runs: [] };
		h.watch.track(['run1']);
		await settle();
		const old = h.next();
		await settle();
		h.watch.track([]);
		h.watch.track(['run1']);
		const before = h.reads.length;
		release();
		await old;
		// Only the first read of the new watch, which loads the progress and waits with one timer.
		expect(h.reads.slice(before)).toEqual([]);
		expect(h.state.progress.run1).toMatchObject({ status: 'ready', progress: { view: 'complete' } });
		expect(h.pending()).toHaveLength(1);
	});
	it('forgets a run that it no longer follows and ignores an invalid id', async () => {
		const h = harness({ files: { 'runs/run1/progress.json': progress() } });
		h.watch.track(['run1', '../x']);
		await settle();
		h.watch.track([]);
		expect(h.state.progress.run1).toBeUndefined();
		expect(h.pending()).toEqual([]);
		expect(h.reads.every((path) => path === 'runs/run1/progress.json')).toBe(true);
	});
	it('reads a missing file as no progress and stops', async () => {
		const h = harness();
		h.watch.track(['run1']);
		await settle();
		expect(h.state.progress.run1).toMatchObject({ status: 'none', progress: null });
		expect(h.pending()).toEqual([]);
	});
});
