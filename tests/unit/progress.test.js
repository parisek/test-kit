import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProgressWriter, acceptProgress, derivedState, estimateRemaining, finalEstimate, MIN_WRITE_GAP_MS, HEARTBEAT_MS } from '../../src/capture/progress.js';
import { previousMeanMs } from '../../src/capture/progress-history.js';
import { createCellTimer } from '../../src/capture/timings.js';
import { status, STALLED_GIVE_UP_MS } from '../../src/status/index.js';
import { parseCommand } from '../../src/cli/run.js';

// The progress file of a capture (R6.44 to R6.46, R11.20, #521). All data uses example-site.
const RUN = '2026-12-15T10-00-00-000Z-1-aaaaaa1';

// A fake clock with a timer queue, so the throttle runs without waiting.
function fakeTime(start = Date.parse('2026-12-15T10:00:00.000Z')) {
	let mono = 0;
	const timers = [];
	const tickers = [];
	return {
		wallNow: () => new Date(start + mono), monoNow: () => mono,
		setTimer: (fn, ms) => { const timer = { at: mono + ms, fn }; timers.push(timer); return timer; },
		clearTimer: (timer) => { timers.splice(timers.indexOf(timer), 1); },
		setTicker: (fn, ms) => { const ticker = { every: ms, next: mono + ms, fn }; tickers.push(ticker); return ticker; },
		clearTicker: (ticker) => { tickers.splice(tickers.indexOf(ticker), 1); },
		advance(ms) {
			const end = mono + ms;
			for (;;) {
				const due = [...timers.map((t) => ({ at: t.at, run: () => { timers.splice(timers.indexOf(t), 1); t.fn(); } })), ...tickers.map((t) => ({ at: t.next, run: () => { t.next += t.every; t.fn(); } }))]
					.filter((item) => item.at <= end).sort((x, y) => x.at - y.at)[0];
				if (!due) break;
				mono = due.at;
				due.run();
			}
			mono = end;
		},
	};
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function writer(options = {}) {
	const time = fakeTime();
	const files = [];
	const progress = createProgressWriter({ runId: RUN, command: 'run', side: 'local', total: 4, write: async (text) => { const value = JSON.parse(text); files.push({ at: Date.parse(value.updatedAt) - Date.parse('2026-12-15T10:00:00.000Z'), value }); }, ...time, ...options });
	return { time, files, progress };
}

test('R6.44: the writer writes at the start, defers writes inside 250 ms with the latest values, beats every 5 seconds and writes the end at once', async () => {
	const { time, files, progress } = writer();
	progress.start();
	progress.step('home', 'desktop', 'navigate');
	time.advance(100);
	progress.step('home', 'desktop', 'settle');
	await settle();
	assert.equal(files.length, 1, 'the steps inside the window wait');
	time.advance(MIN_WRITE_GAP_MS);
	await settle();
	assert.equal(files.length, 2);
	assert.equal(files[1].at, MIN_WRITE_GAP_MS, 'the deferred write runs at the end of the window');
	assert.equal(files[1].value.current.step, 'settle', 'and carries the latest values');
	progress.cellEnd({ state: 'captured', timings: { ms: 1000, steps: {} } });
	time.advance(HEARTBEAT_MS * 2);
	await settle();
	assert.ok(files.length >= 4, 'the heartbeat writes while the run is active');
	const gaps = files.slice(1).map((file, index) => file.at - files[index].at);
	assert.ok(gaps.every((gap) => gap >= MIN_WRITE_GAP_MS), JSON.stringify(gaps));
	const running = files.at(-1).value;
	assert.deepEqual([running.state, running.cells, running.current], ['running', { total: 4, done: 1, failed: 0 }, null]);
	assert.deepEqual(running.estimate, { remainingMs: 3000, basis: 'this-run' });
	assert.equal(acceptProgress(running, RUN), running);
	progress.cellEnd({ state: 'failed' });
	await progress.finish('partial');
	const last = files.at(-1).value;
	assert.deepEqual([last.state, last.cells, last.current, last.estimate], ['partial', { total: 4, done: 2, failed: 1 }, null, { remainingMs: 0, basis: 'this-run' }]);
	assert.deepEqual(Object.keys(last), ['schemaVersion', 'runId', 'command', 'side', 'state', 'startedAt', 'updatedAt', 'cells', 'current', 'estimate']);
	const count = files.length;
	time.advance(HEARTBEAT_MS * 3);
	await progress.finish('failed');
	assert.equal(files.length, count, 'nothing is written after the end');
});

test('R6.44: while a run is active, two writes are never more than 5 seconds apart', async () => {
	const { time, files, progress } = writer();
	progress.start();
	// A write just after a heartbeat tick must not make the next beat skip.
	time.advance(1001);
	progress.step('home', 'desktop', 'navigate');
	time.advance(1);
	await settle();
	for (let index = 0; index < 30; index += 1) { time.advance(1000); await settle(); }
	const gaps = files.slice(1).map((file, index) => file.at - files[index].at);
	assert.ok(gaps.length >= 6, JSON.stringify(gaps));
	assert.ok(gaps.every((gap) => gap <= HEARTBEAT_MS && gap >= MIN_WRITE_GAP_MS), JSON.stringify(gaps));
	await progress.finish('complete');
});

test('R6.44: a failed write warns once and changes nothing else', async () => {
	const warnings = [];
	const { time, progress } = writer({ write: async () => { throw new Error('disk full'); }, warn: (line) => warnings.push(line) });
	progress.start();
	time.advance(MIN_WRITE_GAP_MS);
	progress.step('home', 'desktop', 'navigate');
	await progress.finish('complete');
	assert.deepEqual(warnings, ['Warning PROGRESS_WRITE_FAILED: the progress file could not be written. The capture goes on.']);
});

test('R6.40, R6.44: the cell timer tells each step that starts', () => {
	const steps = [];
	const timer = createCellTimer(() => 0, (step) => steps.push(step));
	timer.step('navigate'); timer.step('settle'); timer.timings();
	assert.deepEqual(steps, ['navigate', 'settle']);
});

test('R6.45: the estimate uses this run, then a previous run, else none; the end and the 24-hour bound', () => {
	assert.deepEqual(estimateRemaining({ cellMs: [1000, 3000], remaining: 3 }), { remainingMs: 6000, basis: 'this-run' });
	assert.deepEqual(estimateRemaining({ cellMs: [], remaining: 3, previousMeanMs: 1500.4 }), { remainingMs: 4501, basis: 'previous-run' });
	assert.deepEqual(estimateRemaining({ cellMs: [], remaining: 3 }), { remainingMs: null, basis: 'none' });
	assert.deepEqual(estimateRemaining({ cellMs: [86_400_000], remaining: 2 }), { remainingMs: null, basis: 'none' }, 'above 24 hours');
	assert.deepEqual(finalEstimate([1]), { remainingMs: 0, basis: 'this-run' });
	assert.deepEqual(finalEstimate([]), { remainingMs: null, basis: 'none' });
});

const valid = () => ({ schemaVersion: 1, runId: RUN, command: 'capture', side: 'local', state: 'running', startedAt: '2026-12-15T10:00:00.000Z', updatedAt: '2026-12-15T10:00:05.000Z',
	cells: { total: 4, done: 1, failed: 0 }, current: { targetId: 'home', viewportId: 'desktop', step: 'settle', stepStartedAt: '2026-12-15T10:00:04.000Z' }, estimate: { remainingMs: 3000, basis: 'this-run' } });

test('R6.46: a reader accepts only the exact shape and derives stalled after 30 seconds', () => {
	assert.ok(acceptProgress(valid(), RUN));
	// R4.5 IDs may hold capital letters.
	const capitals = { ...valid(), side: 'Prod', current: { ...valid().current, targetId: 'Home', viewportId: 'Desktop' } };
	assert.equal(acceptProgress(capitals, RUN), capitals);
	const broken = [
		(p) => { p.extra = 1; }, (p) => { p.schemaVersion = 2; }, (p) => { p.runId = 'other'; }, (p) => { p.command = 'diff'; }, (p) => { p.side = 'Bad Side'; },
		(p) => { p.state = 'stalled'; }, (p) => { p.startedAt = '2026-12-15'; }, (p) => { p.cells.done = 5; }, (p) => { p.cells.failed = -1; }, (p) => { p.cells.total = 100_001; },
		(p) => { p.current.step = 'wait'; }, (p) => { p.current.targetId = 'https://example.com'; }, (p) => { p.estimate.remainingMs = 86_400_001; }, (p) => { p.estimate.basis = 'guess'; },
		(p) => { delete p.current.stepStartedAt; },
	];
	for (const [index, breakIt] of broken.entries()) { const value = valid(); breakIt(value); assert.equal(acceptProgress(value, RUN), null, `case ${index}`); }
	assert.equal(derivedState(valid(), Date.parse('2026-12-15T10:00:35.000Z')), 'running');
	assert.equal(derivedState(valid(), Date.parse('2026-12-15T10:00:35.001Z')), 'stalled');
	assert.equal(derivedState({ ...valid(), state: 'complete' }, Date.parse('2026-12-16T10:00:00.000Z')), 'complete');
});

// A runs root with run directories.
async function runsRoot(runs) {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-progress-'));
	const root = join(dir, 'kit', 'runs');
	for (const [id, files] of Object.entries(runs)) {
		await mkdir(join(root, id), { recursive: true });
		for (const [name, value] of Object.entries(files)) await writeFile(join(root, id, name), typeof value === 'string' ? value : JSON.stringify(value));
	}
	return { dir, root };
}
const runJson = (id, { at, side = 'local', hash = `sha256:${'e'.repeat(64)}`, state = 'complete', ms = [1000, 2000] } = {}) => ({ id, side, at, state, settingsHash: hash,
	captures: ms.map((value) => ({ targetId: 'home', viewportId: 'desktop', state: 'captured', ...(value === null ? {} : { timings: { ms: value, steps: {} } }) })) });

test('R6.45: the previous-run basis is the newest matching complete run with timings in every cell, inside the walk bounds', async () => {
	const ids = ['2026-12-10T10-00-00-000Z-1-aaaaaa1', '2026-12-11T10-00-00-000Z-1-aaaaaa2', '2026-12-12T10-00-00-000Z-1-aaaaaa3', '2026-12-13T10-00-00-000Z-1-aaaaaa4', '2026-12-14T10-00-00-000Z-1-aaaaaa5'];
	const { dir, root } = await runsRoot({
		[ids[0]]: { 'run.json': runJson(ids[0], { at: '2026-12-10T10:00:00.000Z', ms: [500, 500] }) },
		[ids[1]]: { 'run.json': runJson(ids[1], { at: '2026-12-11T10:00:00.000Z', ms: [1000, 3000] }) },
		[ids[2]]: { 'run.json': runJson(ids[2], { at: '2026-12-12T10:00:00.000Z', state: 'partial' }) },
		[ids[3]]: { 'run.json': runJson(ids[3], { at: '2026-12-13T10:00:00.000Z', ms: [1000, null] }) },
		[ids[4]]: { 'run.json': runJson(ids[4], { at: '2026-12-14T10:00:00.000Z', side: 'remote' }) },
		'not-a-run': { 'run.json': runJson('not-a-run', { at: '2026-12-15T10:00:00.000Z', ms: [9, 9] }) },
	});
	try {
		const query = { side: 'local', settingsHash: `sha256:${'e'.repeat(64)}`, excludeId: RUN };
		assert.equal(await previousMeanMs(root, query), 2000, 'partial, a cell without timings and another side are skipped');
		assert.equal(await previousMeanMs(root, { ...query, settingsHash: `sha256:${'f'.repeat(64)}` }), null);
		assert.equal(await previousMeanMs(root, { ...query, limits: { runs: 3 } }), null, 'only the 3 newest are read');
		assert.equal(await previousMeanMs(root, { ...query, limits: { bytes: 300 } }), null, 'the byte bound stops the walk');
		// The bound is checked before a file is read; reaching it gives no basis, also after a match (R6.45).
		const size = async (id) => (await stat(join(root, id, 'run.json'))).size;
		const upToMatch = (await size(ids[4])) + (await size(ids[3])) + (await size(ids[2])) + (await size(ids[1]));
		assert.equal(await previousMeanMs(root, { ...query, limits: { bytes: upToMatch + (await size(ids[0])) } }), 2000);
		assert.equal(await previousMeanMs(root, { ...query, limits: { bytes: upToMatch + (await size(ids[0])) - 1 } }), null, 'the walk stops with no basis');
		await rm(join(root, ids[1]), { recursive: true });
		await symlink(join(root, ids[0]), join(root, ids[1]));
		assert.equal(await previousMeanMs(root, query), 500, 'a run directory that is a symbolic link is skipped');
		assert.equal(await previousMeanMs(join(dir, 'missing'), query), null);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R11.20: status prints the newest valid progress with its age and derived state, or state null with next', async () => {
	const older = '2026-12-14T10-00-00-000Z-1-aaaaaa1', newer = '2026-12-15T10-00-00-000Z-1-aaaaaa2';
	const { dir, root } = await runsRoot({
		[older]: { 'progress.json': { ...valid(), runId: older, startedAt: '2026-12-14T10:00:00.000Z' } },
		[newer]: { 'progress.json': '{"broken"' },
	});
	try {
		const now = () => Date.parse('2026-12-15T10:00:45.000Z');
		const shown = await status({ store: 'kit', cwd: dir }, { now });
		assert.equal(shown.exitCode, 0);
		assert.equal(shown.output.runId, older, 'the broken newer file reads as no progress');
		assert.equal(shown.output.state, 'stalled');
		assert.equal(shown.output.ageMs, 40_000);
		const none = await status({ store: 'kit', cwd: dir, run: newer }, { now });
		assert.deepEqual([none.exitCode, none.output.runId, none.output.state], [1, newer, null]);
		assert.match(none.output.next, /run/);
		await assert.rejects(status({ store: 'kit', cwd: dir, run: 'before-1' }), /capture run ID/);
		// A progress file that is a symbolic link reads as no progress.
		await rm(join(root, newer, 'progress.json'));
		await symlink(join(root, older, 'progress.json'), join(root, newer, 'progress.json'));
		assert.equal((await status({ store: 'kit', cwd: dir, run: newer }, { now })).output.state, null);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R11.20: status --watch prints NDJSON on change, stops at the end state, after 5 stalled minutes, or on an interrupt', async () => {
	const { dir, root } = await runsRoot({ [RUN]: { 'progress.json': valid() } });
	try {
		let clock = Date.parse('2026-12-15T10:00:06.000Z');
		const lines = [];
		let reads = 0;
		const sleep = async () => {
			clock += 1000; reads += 1;
			if (reads === 2) await writeFile(join(root, RUN, 'progress.json'), JSON.stringify({ ...valid(), cells: { total: 4, done: 2, failed: 0 }, updatedAt: '2026-12-15T10:00:07.000Z' }));
			if (reads === 4) await writeFile(join(root, RUN, 'progress.json'), JSON.stringify({ ...valid(), state: 'complete', current: null, updatedAt: '2026-12-15T10:00:09.000Z', estimate: { remainingMs: 0, basis: 'this-run' } }));
		};
		const done = await status({ store: 'kit', cwd: dir, run: RUN, watch: true }, { now: () => clock, sleep, write: (text) => lines.push(JSON.parse(text)) });
		assert.deepEqual([done.streamed, done.exitCode], [true, 0]);
		assert.deepEqual(lines.map((item) => [item.state, item.cells.done]), [['running', 1], ['running', 2], ['complete', 1]]);
		// A run that stays stalled for 5 minutes stops the watch with exit 1.
		await writeFile(join(root, RUN, 'progress.json'), JSON.stringify(valid()));
		clock = Date.parse('2026-12-15T11:00:00.000Z');
		const stalled = await status({ store: 'kit', cwd: dir, run: RUN, watch: true }, { now: () => clock, sleep: async () => { clock += 1000; }, write: () => {} });
		assert.equal(stalled.exitCode, 1);
		assert.ok(clock - Date.parse('2026-12-15T11:00:00.000Z') >= STALLED_GIVE_UP_MS);
		const stopped = await status({ store: 'kit', cwd: dir, run: RUN, watch: true }, { now: () => clock, interrupted: () => true, write: () => {} });
		assert.equal(stopped.exitCode, 130);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R11.20: the command line takes status with --run and --watch', () => {
	assert.deepEqual(parseCommand(['status', '--watch', '--run', RUN]).options, { watch: true, run: RUN });
	assert.throws(() => parseCommand(['status', 'extra']), /0 positional/);
});
