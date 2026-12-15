import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCellTimer, readTimings, durationOf, elapsedMs, TIMING_STEPS, MAX_DURATION_MS } from '../../src/capture/timings.js';
import { queryDurations, durationsRunsRoot, runsRootProblem, CAPTURE_RUN_ID, DURATIONS_NOTE } from '../../src/query/durations.js';
import { parseCommand } from '../../src/cli/run.js';

// Durations of a capture (R6.40 to R6.42, #520). All data uses example-site.
const fakeClock = (start = 1000) => { let now = start; return { now: () => now, tick: (ms) => { now += ms; } }; };

test('R6.40: the cell timer stores whole milliseconds, one key for each step that ran, and adds a repeated step', () => {
	const clock = fakeClock();
	const timer = createCellTimer(clock.now);
	timer.step('navigate'); clock.tick(120.4);
	timer.step('html'); clock.tick(3.6);
	timer.step('status'); clock.tick(1.2);
	timer.step('settle'); clock.tick(500);
	timer.step('screenshot'); clock.tick(80);
	timer.step('packs'); clock.tick(10);
	timer.step('packs'); clock.tick(15);
	const timings = timer.timings();
	assert.deepEqual(timings, { ms: 730, steps: { navigate: 120, settle: 500, screenshot: 80, html: 4, status: 1, packs: 25 } });
	assert.equal(Object.hasOwn(timings.steps, 'content'), false, 'a step that did not run has no key, never 0');
	assert.throws(() => timer.step('unknown'), /Unknown timing step/);
	assert.throws(() => createCellTimer(), /needs a clock/);
	assert.deepEqual(TIMING_STEPS, ['navigate', 'settle', 'screenshot', 'html', 'status', 'content', 'layout', 'behavior', 'packs']);
});

test('R6.40: a failed cell records the steps before the failure and the failed step up to the failure', () => {
	const clock = fakeClock();
	const timer = createCellTimer(clock.now);
	timer.step('navigate'); clock.tick(40);
	timer.step('settle'); clock.tick(7);
	// The settle step fails here: the catch path reads the timings while the step still runs.
	assert.deepEqual(timer.timings(), { ms: 47, steps: { navigate: 40, settle: 7 } });
	assert.equal(elapsedMs(clock.now, 900), 147);
});

test('R6.42: a reader accepts only plain timings with durations from 0 to 24 hours, else null as a whole', () => {
	assert.deepEqual(readTimings({ ms: 12 }), { ms: 12 });
	assert.deepEqual(readTimings({ ms: 12, steps: { navigate: 3, settle: 9 } }, { cell: true }), { ms: 12, steps: { navigate: 3, settle: 9 } });
	assert.deepEqual(readTimings({ ms: 0, steps: {} }, { cell: true }), { ms: 0, steps: {} });
	assert.deepEqual(readTimings({ ms: MAX_DURATION_MS, steps: { packs: MAX_DURATION_MS } }, { cell: true }), { ms: MAX_DURATION_MS, steps: { packs: MAX_DURATION_MS } });
	const bad = [null, [], 5, 'x', {}, { ms: -1 }, { ms: 1.5 }, { ms: '10' }, { ms: MAX_DURATION_MS + 1 }, { ms: Number.NaN }];
	for (const value of bad) assert.equal(readTimings(value), null, JSON.stringify(value));
	const badCells = [{ ms: 5 }, { ms: 5, steps: [] }, { ms: 5, steps: null }, { ms: 5, steps: { navigate: -1 } }, { ms: 5, steps: { unknown: 1 } },
		{ ms: 5, steps: { navigate: 1.5 } }, { ms: 5, steps: { navigate: MAX_DURATION_MS + 1 } }, { ms: 5, steps: JSON.parse('{"__proto__":1}') }];
	for (const value of badCells) assert.equal(readTimings(value, { cell: true }), null, JSON.stringify(value));
	assert.equal(durationOf({ ms: 70 }), 70);
	assert.equal(durationOf(undefined), null, 'an unmeasured duration is null, never 0');
	assert.equal(durationOf({ ms: 70, steps: { navigate: 'x' } }, { cell: true }), null);
});

test('R6.41: the CLI takes query --durations with --target, and refuses an artifact or the store options without it', () => {
	const parsed = parseCommand(['query', 'report.json', '--target', 'home', '--durations', '--store', 'test-kit']);
	assert.equal(parsed.options.durations, true);
	assert.equal(parsed.options.store, 'test-kit');
	assert.throws(() => parseCommand(['query', 'report.json', '--durations']), /requires --target/);
	assert.throws(() => parseCommand(['query', 'report.json', '--target', 'home', '--durations', '--artifact', 'html']), /takes no --artifact/);
	assert.throws(() => parseCommand(['query', 'report.json', '--target', 'home', '--viewport', 'desktop', '--artifact', 'html', '--store', 'x']), /need --durations/);
	assert.equal(parseCommand(['query', 'report.json', '--target', 'home', '--viewport', 'desktop', '--artifact', 'html']).options.artifact, 'html', 'the artifact query stays as it was');
});

const RUN_A = '2026-12-01T10-00-00-000Z-1-aaaaaa1';
const RUN_B = '2026-12-01T11-00-00-000Z-1-bbbbbb1';
const report = (aRunId = RUN_A, bRunId = RUN_B) => ({
	schemaVersion: 4, meta: { matchBelow: 3, viewports: [{ id: 'desktop' }, { id: 'mobile' }] },
	runs: [{ id: aRunId }, { id: bRunId }], pair: { kind: 'update', aRunId, bRunId }, checks: {},
	entries: [{ id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'desktop', state: 'missing', artifacts: {} }, { id: 'mobile', state: 'missing', artifacts: {} }], artifacts: {} }],
	causes: [], findings: [], rules: {},
});
const runJson = (id, captures) => JSON.stringify({ schemaVersion: 2, id, captures, timings: { ms: 9000 } });
const cell = (viewportId, timings) => ({ targetId: 'home', viewportId, state: 'captured', ...(timings ? { timings } : {}) });

test('R6.41: query --durations reads each side from run.json under the runs root and never fails on a bad run', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-durations-'));
	try {
		const runs = join(dir, 'store', 'runs');
		await mkdir(join(runs, RUN_A), { recursive: true });
		await mkdir(join(runs, RUN_B), { recursive: true });
		await writeFile(join(runs, RUN_A, 'run.json'), runJson(RUN_A, [cell('desktop', { ms: 1200, steps: { navigate: 300, screenshot: 900 } }), cell('mobile', { ms: -5, steps: {} })]));
		await writeFile(join(runs, RUN_B, 'run.json'), runJson(RUN_B, [cell('desktop', { ms: 1500, steps: { navigate: 400, screenshot: 1100 } }), cell('mobile')]));
		await writeFile(join(dir, 'report.json'), JSON.stringify(report()));
		const answer = await queryDurations('report.json', { target: 'home', store: 'store', cwd: dir });
		assert.equal(answer.note, DURATIONS_NOTE);
		assert.deepEqual(answer.durations[0], { viewportId: 'desktop', a: { ms: 1200, steps: { navigate: 300, screenshot: 900 } }, b: { ms: 1500, steps: { navigate: 400, screenshot: 1100 } } });
		assert.deepEqual(answer.durations[1], { viewportId: 'mobile', a: null, b: null, diagnostic: 'A: the cell has no valid durations. B: the cell has no valid durations.' });
		const one = await queryDurations(join(dir, 'report.json'), { target: 'home', viewport: 'mobile', store: join(dir, 'store'), cwd: dir });
		assert.deepEqual(one.durations.map((row) => row.viewportId), ['mobile']);
		await assert.rejects(queryDurations('report.json', { target: 'other', store: 'store', cwd: dir }), /Unknown target/);
		await assert.rejects(queryDurations('report.json', { target: 'home', viewport: 'tablet', store: 'store', cwd: dir }), /Unknown target viewport/);

		// A run that is not found, a run ID of another form and a symbolic link give null and a diagnostic.
		const missing = '2026-12-01T12-00-00-000Z-1-ccccccc';
		await writeFile(join(dir, 'missing.json'), JSON.stringify(report(missing, '../outside')));
		const gone = await queryDurations('missing.json', { target: 'home', viewport: 'desktop', store: 'store', cwd: dir });
		assert.deepEqual(gone.durations[0], { viewportId: 'desktop', a: null, b: null, diagnostic: 'A: run not found. B: the run ID is not a capture run ID.' });
		const linked = '2026-12-01T13-00-00-000Z-1-ddddddd';
		await symlink(join(runs, RUN_B), join(runs, linked));
		const linkedRun = '2026-12-01T14-00-00-000Z-1-eeeeeee';
		await mkdir(join(runs, linkedRun));
		await symlink(join(runs, RUN_B, 'run.json'), join(runs, linkedRun, 'run.json'));
		await writeFile(join(dir, 'linked.json'), JSON.stringify(report(linked, linkedRun)));
		const refused = await queryDurations('linked.json', { target: 'home', viewport: 'desktop', store: 'store', cwd: dir });
		assert.deepEqual(refused.durations[0], { viewportId: 'desktop', a: null, b: null, diagnostic: 'A: symbolic link in the run path. B: symbolic link in the run path.' });
		// A run.json that is not JSON gives null for that side only.
		const broken = '2026-12-01T15-00-00-000Z-1-fffffff';
		await mkdir(join(runs, broken));
		await writeFile(join(runs, broken, 'run.json'), '{');
		await writeFile(join(dir, 'broken.json'), JSON.stringify(report(RUN_A, broken)));
		const half = await queryDurations('broken.json', { target: 'home', viewport: 'desktop', store: 'store', cwd: dir });
		assert.deepEqual(half.durations[0].a, { ms: 1200, steps: { navigate: 300, screenshot: 900 } });
		assert.equal(half.durations[0].b, null);
		assert.equal(half.durations[0].diagnostic, 'B: run.json is not JSON.');
		// A run.json that is a directory is no regular file.
		const folder = '2026-12-01T16-00-00-000Z-1-0aaaaaa';
		await mkdir(join(runs, folder, 'run.json'), { recursive: true });
		await writeFile(join(dir, 'folder.json'), JSON.stringify(report(RUN_A, folder)));
		assert.equal((await queryDurations('folder.json', { target: 'home', viewport: 'desktop', store: 'store', cwd: dir })).durations[0].diagnostic, 'B: run.json is not a regular file.');
		// R6.41: no symbolic link anywhere from the working directory to the runs root. A linked store or a linked
		// runs folder gives null for both sides; the query does not fail.
		await symlink(join(dir, 'store'), join(dir, 'linked-store'));
		await mkdir(join(dir, 'other'));
		await symlink(runs, join(dir, 'other', 'runs'));
		for (const store of ['linked-store', 'other']) {
			const viaLink = await queryDurations('report.json', { target: 'home', viewport: 'desktop', store, cwd: dir });
			assert.deepEqual(viaLink.durations[0], { viewportId: 'desktop', a: null, b: null, diagnostic: 'A: symbolic link in the run path. B: symbolic link in the run path.' }, store);
		}
		// A store outside the working directory: the store itself must not be a link either; a plain one is read.
		await mkdir(join(dir, 'sub'));
		for (const store of ['../linked-store', join(dir, 'linked-store')]) {
			const outside = await queryDurations(join(dir, 'report.json'), { target: 'home', viewport: 'desktop', store, cwd: join(dir, 'sub') });
			assert.equal(outside.durations[0].diagnostic, 'A: symbolic link in the run path. B: symbolic link in the run path.', store);
		}
		const plain = await queryDurations(join(dir, 'report.json'), { target: 'home', viewport: 'desktop', store: '../store', cwd: join(dir, 'sub') });
		assert.equal(plain.durations[0].diagnostic, undefined);
		assert.notEqual(plain.durations[0].a, null);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R6.41: the runs root is <store>/runs, else the runsRoot of the configuration, else test-kit/runs', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-durations-root-'));
	try {
		assert.equal(await durationsRunsRoot({ store: 'kit', cwd: dir }), join(dir, 'kit', 'runs'));
		assert.equal(await durationsRunsRoot({ cwd: dir }), join(dir, 'test-kit', 'runs'), 'no default configuration: the default store');
		await writeFile(join(dir, 'test-kit.config.json'), JSON.stringify({ schemaVersion: 1, sides: { local: { origin: 'http://localhost:8080' } },
			targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 800, height: 600 }], runsRoot: 'evidence/runs' }));
		assert.equal(await durationsRunsRoot({ cwd: dir }), join(dir, 'evidence', 'runs'));
		await assert.rejects(durationsRunsRoot({ config: 'other.json', cwd: dir }), /ENOENT/, 'a named configuration must load');
		assert.match('2026-12-11T12-09-43-328Z-14354-0000000', CAPTURE_RUN_ID);
		// A root outside the base is checked from the root down: a linked root is refused, a plain one passes.
		await mkdir(join(dir, 'outside', 'runs'), { recursive: true });
		await symlink(join(dir, 'outside', 'runs'), join(dir, 'outside', 'linked'));
		assert.equal(await runsRootProblem(join(dir, 'outside', 'runs'), join(dir, 'project')), null);
		assert.equal(await runsRootProblem(join(dir, 'outside', 'linked'), join(dir, 'project')), 'symbolic link in the run path');
		assert.equal(await runsRootProblem(join(dir, 'kit', 'runs'), dir), 'run not found', 'no store yet');
		await writeFile(join(dir, 'file'), '');
		assert.equal(await runsRootProblem(join(dir, 'file'), dir), 'the runs root is not a directory');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

// compareRuns loads pngjs and pixelmatch. The plain unit job installs no dependency, so it skips this test.
const tools = await Promise.all([import('pngjs'), import('pixelmatch'), import('../../src/compare/runs.js'), import('../../src/config/index.js'), import('../../src/config/settings.js')]).catch(() => null);
test('R6.41: compareRuns copies the duration of each run and each cell into the report, or null', { skip: !tools && 'pngjs or pixelmatch is not installed' }, async () => {
	const [{ PNG }, , { compareRuns }, { normalizeConfig, settingsHash }, { screenshotScope, settleRecipe }] = tools;
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-durations-report-'));
	try {
		const config = normalizeConfig({ schemaVersion: 1, sides: { local: { origin: 'http://localhost:8080' } },
			targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 20, height: 10 }], runsRoot: 'runs' });
		const png = () => { const image = new PNG({ width: 20, height: 10 }); image.data.fill(255); return PNG.sync.write(image); };
		const target = config.targets[0];
		const fake = async (id, runTimings, cellTimings) => {
			const runDir = join(dir, 'runs', id);
			const path = 'screenshots/home/desktop.png';
			await mkdir(join(runDir, 'screenshots', 'home'), { recursive: true });
			await writeFile(join(runDir, path), png());
			const capture = { targetId: 'home', viewportId: 'desktop', settleHash: settingsHash(settleRecipe(config, 'local', target)), scopeHash: settingsHash(screenshotScope(target, 'local')),
				state: 'captured', path, statusCode: 200, finalPath: '/', width: 20, height: 10, deviceScaleFactor: 1, artifacts: {}, ...(cellTimings !== undefined ? { timings: cellTimings } : {}) };
			await writeFile(join(runDir, 'run.json'), JSON.stringify({ schemaVersion: 2, id, side: 'local', label: id, at: '2026-12-01T10:00:00.000Z', state: 'complete', settings: config,
				settingsHash: `sha256:${'e'.repeat(64)}`, captureSettings: {}, tools: [{ name: 'playwright', version: '1.0.0', settingsHash: `sha256:${'a'.repeat(64)}` }], captures: [capture],
				...(runTimings !== undefined ? { timings: runTimings } : {}) }));
		};
		await fake(RUN_A, { ms: 5000 }, { ms: 2100, steps: { navigate: 100, screenshot: 2000 } });
		await fake(RUN_B, { ms: -1 }, { ms: 2200, steps: { unknown: 1 } });
		const { report: written, reportPath } = await compareRuns({ runsRoot: join(dir, 'runs'), runA: RUN_A, runB: RUN_B, outputDir: join(dir, 'out') });
		assert.deepEqual(written.runs.map((run) => run.durationMs), [5000, null], 'a value that fails R6.42 reads as null');
		assert.deepEqual(written.entries[0].viewports[0].durations, { a: 2100, b: null });
		// A duration is never a finding and changes no class.
		assert.equal(written.findings.length, 0);
		const stored = JSON.parse(await readFile(reportPath, 'utf8'));
		assert.equal(stored.schemaVersion, 4);
		assert.equal(JSON.stringify(stored).includes('"steps"'), false, 'the steps stay in run.json');
		await rm(join(dir, 'out'), { recursive: true });
		await fake(RUN_B, undefined, undefined);
		const unmeasured = (await compareRuns({ runsRoot: join(dir, 'runs'), runA: RUN_A, runB: RUN_B, outputDir: join(dir, 'out') })).report;
		assert.deepEqual(unmeasured.entries[0].viewports[0].durations, { a: 2100, b: null }, 'a run made before R6.40 has unmeasured durations');
		assert.equal(unmeasured.runs[1].durationMs, null);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R6.42: a behavior step ms outside the bounds is dropped as a whole when a snapshot or a comparison is read', async () => {
	const { createHash } = await import('node:crypto');
	const { validateBehaviorSnapshot } = await import('../../src/behavior/snapshot.js');
	const { validateBehaviorComparison } = await import('../../src/behavior/compare.js');
	const settings = { contracts: [{ name: 'menu', origin: 'project' }] };
	const step = (id, ms) => ({ id, title: id, contract: 'menu', state: 'complete', result: null, evidence: {}, ...(ms !== undefined ? { ms } : {}) });
	const snapshot = validateBehaviorSnapshot({ tool: 'test-kit-behavior', version: '2', settings, settingsHash: createHash('sha256').update(JSON.stringify(settings)).digest('hex'), state: 'complete',
		steps: [step('menu-1', 12), step('menu-2', -5), step('menu-3', 1e20), step('menu-4', '9'), step('menu-5', { n: 1 })] });
	assert.deepEqual(snapshot.steps.map((item) => item.ms), [12, undefined, undefined, undefined, undefined]);
	const comparison = validateBehaviorComparison({ state: 'complete', changed: false, steps: [{ id: 'menu-1', title: 'menu-1', contract: 'menu', state: 'same',
		resultA: { state: 'complete', result: null, ms: 1.5 }, resultB: { state: 'complete', result: null, ms: 40 } }] });
	assert.equal(Object.hasOwn(comparison.steps[0].resultA, 'ms'), false);
	assert.equal(comparison.steps[0].resultB.ms, 40);
});

test('R11.2: query --durations stays under the byte limit and counts the viewports it leaves out', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-durations-bound-'));
	try {
		const big = report();
		big.meta.viewports = Array.from({ length: 3000 }, (_, i) => ({ id: `viewport-${i}` }));
		big.entries[0].viewports = big.meta.viewports.map(({ id }) => ({ id, state: 'missing', artifacts: {} }));
		await writeFile(join(dir, 'report.json'), JSON.stringify(big));
		const answer = await queryDurations('report.json', { target: 'home', store: 'store', cwd: dir });
		assert.ok(Buffer.byteLength(JSON.stringify(answer)) <= 60000);
		assert.equal(answer.durations.length + answer.durationsOmitted, 3000);
		assert.equal(answer.durations[0].viewportId, 'viewport-0', 'the cut keeps report order');
	} finally { await rm(dir, { recursive: true, force: true }); }
});
