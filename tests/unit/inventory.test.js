import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm, symlink, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configuredInventory, componentMatch, testInventory } from '../../src/query/inventory.js';
import { normalizeConfig } from '../../src/config/index.js';
import { parseCommand } from '../../src/cli/run.js';

const config = { schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, artifacts: ['screenshot', 'content'], checks: ['expect-text'], packs: ['a11y'],
	targets: [
		{ id: 'card', kind: 'component', path: '/styleguide/card', selector: '.card', expectText: ['Title', 'Body'], layout: { parts: [{ id: 'title', selector: '.card h2' }] } },
		{ id: 'card--wide', kind: 'component', path: '/styleguide/card-wide' },
		{ id: 'cardboard', kind: 'component', path: '/styleguide/cardboard' },
		{ id: 'card--page', kind: 'page', path: '/card' },
	], viewports: [{ id: 'desktop', width: 1280, height: 800 }] };

test('componentMatch takes the ID and its variants, and marks a prefix match (R11.30)', () => {
	assert.deepEqual(componentMatch('card', 'card'), {});
	assert.deepEqual(componentMatch('card--wide', 'card'), { byPrefix: true });
	assert.equal(componentMatch('cardboard', 'card'), null);
	assert.equal(componentMatch('card-x', 'card'), null);
});

test('configuredInventory lists the component targets of the configuration (R11.30)', () => {
	const result = configuredInventory(normalizeConfig(config), 'card');
	assert.deepEqual(result.targets, [
		{ targetId: 'card', paths: '/styleguide/card', selector: true, layoutParts: ['title'], expectText: 2 },
		{ targetId: 'card--wide', byPrefix: true, paths: '/styleguide/card-wide', selector: false, layoutParts: [], expectText: 0 },
	]);
	assert.deepEqual([result.artifacts, result.checks, result.packs], [['screenshot', 'content'], ['expect-text'], ['a11y']]);
	assert.equal(result.targetsOmitted, 0);
});

test('tests --component parses its flags (R11.30)', () => {
	assert.equal(parseCommand(['tests', '--component', 'card', '--last', '3']).options.last, 3);
	assert.throws(() => parseCommand(['tests']), /requires one of --component ID, --page ID or --atlas/);
	assert.throws(() => parseCommand(['tests', '--component', 'card', '--last', '21']), /--last/);
	assert.throws(() => parseCommand(['tests', '--component', 'card', '--viewport', 'desktop']), /Unknown option/);
});

// The reports come from compareRuns, which loads pngjs and pixelmatch. The plain unit job skips this.
const hasImageTools = await Promise.all([import('pngjs'), import('pixelmatch')]).then(() => true, () => false);
const RUN_ID = (index) => `2026-12-15T10-00-${String(index).padStart(2, '0')}-000Z-1-abcdef0`;

async function store(t) {
	const { compareRuns } = await import('../../src/compare/runs.js');
	const dir = await mkdtemp(join(tmpdir(), 'tk-inventory-'));
	t.after(() => rm(dir, { recursive: true, force: true }));
	await writeFile(join(dir, 'test-kit.config.json'), JSON.stringify(config));
	const runs = join(dir, 'test-kit', 'runs');
	const targets = [{ id: 'card', kind: 'component', title: 'card', path: '/a' }, { id: 'card--wide', kind: 'component', title: 'w', path: '/b' }, { id: 'home', kind: 'page', title: 'home', path: '/' }];
	for (const id of ['run-a', 'run-b']) {
		await mkdir(join(runs, id), { recursive: true });
		await writeFile(join(runs, id, 'run.json'), JSON.stringify({ schemaVersion: 2, id, side: id === 'run-a' ? 'local' : 'stage', label: id, state: 'complete', settingsHash: 'sha256:' + 'a'.repeat(64),
			settings: { artifacts: ['status'], targets, viewports: [{ id: 'desktop', width: 10, height: 10, deviceScaleFactor: 1 }], sides: { [id === 'run-a' ? 'local' : 'stage']: { origin: 'http://127.0.0.1:8000', settle: {} } } },
			tools: [{ name: 'playwright', version: '1', settingsHash: 'sha256:' + 'a'.repeat(64) }],
			captures: targets.map((target) => ({ targetId: target.id, viewportId: 'desktop', state: 'captured', statusCode: 200, finalPath: target.path, timings: { ms: 120, steps: {} }, artifacts: {} })) }));
	}
	const write = async (index) => compareRuns({ runsRoot: runs, runA: 'run-a', runB: 'run-b', outputDir: join(dir, 'test-kit', 'reports', RUN_ID(index)), now: new Date(Date.UTC(2026, 11, 15, 10, 0, index)) });
	return { dir, write };
}

test('tests --component reads the newest reports and skips a bad one (R11.30, R11.31)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async (t) => {
	const { dir, write } = await store(t);
	for (const index of [1, 2, 3]) await write(index);
	// The newest folder holds a broken report, and a link to another report: both are skipped.
	await mkdir(join(dir, 'test-kit', 'reports', RUN_ID(9)));
	await writeFile(join(dir, 'test-kit', 'reports', RUN_ID(9), 'report.json'), '{');
	await mkdir(join(dir, 'test-kit', 'reports', RUN_ID(8)));
	await symlink(join(dir, 'test-kit', 'reports', RUN_ID(1), 'report.json'), join(dir, 'test-kit', 'reports', RUN_ID(8), 'report.json'));
	const answer = await testInventory({ component: 'card', cwd: dir, last: 2 });
	assert.deepEqual(answer.results.map((item) => item.reportId), [RUN_ID(3), RUN_ID(2)]);
	assert.equal(answer.reportsSkipped, 2);
	assert.equal(answer.reportsOmitted, 0);
	const first = answer.results[0];
	assert.deepEqual([first.kind, first.sides], ['update', ['local', 'stage']]);
	assert.deepEqual(first.targets.map((item) => [item.targetId, item.byPrefix ?? false]), [['card', false], ['card--wide', true]]);
	assert.deepEqual(first.targets[0].viewports, [{ viewportId: 'desktop', class: null, state: 'missing', durations: { a: 120, b: 120 } }]);
	assert.deepEqual(first.targets[0].artifacts, [{ artifact: 'status', viewportId: 'desktop', state: 'missing' }]);
	assert.deepEqual(first.targets[0].contracts, []);
	assert.equal(answer.configured.targets.length, 2);
	assert.match(answer.next, /query REPORT --components --component card/);
	// The byte budget of the walk stops it and counts the rest.
	const bounded = await testInventory({ component: 'card', cwd: dir, last: 5, limits: { bytes: 1 } });
	assert.equal(bounded.results.length, 0);
	assert.ok(bounded.reportsOmitted > 0);
	// A file above the limit of one report is skipped and counted, and the walk goes on (R11.31).
	const large = await testInventory({ component: 'card', cwd: dir, last: 5, limits: { report: 10 } });
	assert.deepEqual([large.results.length, large.reportsSkipped, large.reportsOmitted], [0, 5, 0]);
	// The same with equal limits, as in production (64 MiB each): a large newest report does not stop the walk.
	const size = (await readFile(join(dir, 'test-kit', 'reports', RUN_ID(3), 'report.json'))).length;
	await mkdir(join(dir, 'test-kit', 'reports', RUN_ID(7)));
	await writeFile(join(dir, 'test-kit', 'reports', RUN_ID(7), 'report.json'), ' '.repeat(size * 3));
	const equal = await testInventory({ component: 'card', cwd: dir, last: 5, limits: { report: size * 2 + 1000, bytes: size * 2 + 1000 } });
	assert.equal(equal.reportsSkipped, 3);
	assert.deepEqual(equal.results.map((item) => item.reportId), [RUN_ID(3), RUN_ID(2)]);
	assert.equal(equal.reportsOmitted, 1);
	// A component that no source holds exits 1 with a message.
	await assert.rejects(testInventory({ component: 'hero', cwd: dir }), /No target of component hero/);
	await assert.rejects(testInventory({ component: '-bad', cwd: dir }), /safe ID/);
});

test('tests --component works without a configuration file and with an empty store (R11.31)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async (t) => {
	const { dir, write } = await store(t);
	await write(1);
	await rm(join(dir, 'test-kit.config.json'));
	const answer = await testInventory({ component: 'card', cwd: dir });
	assert.equal(answer.configured, null);
	assert.equal(answer.results.length, 1);
	await assert.rejects(testInventory({ component: 'card', cwd: dir, config: 'missing.json' }), /ENOENT|no such file/);
});

test('tests --atlas and --page read the history walk with gaps in place (R11.32, R10.60)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async (t) => {
	const { atlasInventory, pageInventory } = await import('../../src/query/atlas.js');
	const { dir, write } = await store(t);
	await assert.rejects(atlasInventory({ cwd: dir }), /No report of the store could be read/);
	for (const index of [1, 2, 3, 4]) await write(index);
	// The newest folder holds a broken report: it is a gap in place, not a skip.
	await mkdir(join(dir, 'test-kit', 'reports', RUN_ID(9)));
	await writeFile(join(dir, 'test-kit', 'reports', RUN_ID(9), 'report.json'), '{');
	const atlas = await atlasInventory({ cwd: dir });
	assert.equal(atlas.lastFinished, RUN_ID(4));
	assert.deepEqual(atlas.history, [{ reportId: RUN_ID(9), gap: true }, ...[4, 3, 2, 1].map((index) => ({ reportId: RUN_ID(index) }))]);
	assert.deepEqual(atlas.rows.map((row) => [row.targetId, row.kind]), [['card', 'component'], ['card--wide', 'component'], ['home', 'page']]);
	assert.deepEqual(atlas.columns, ['status']);
	assert.deepEqual(atlas.rows[0].cells.status, { class: null, state: 'missing', coverage: { count: 1, of: 1 } });
	// The time of a row with an incomplete artifact is null, never 0 (R10.62).
	assert.equal(atlas.rows[0].time.length, 5);
	assert.equal(atlas.rows[0].time[0].ms, null);
	assert.equal(atlas.rows[0].time[0].medianOf, 0);
	assert.equal(atlas.rows[0].time[1].ms, null);
	assert.deepEqual(atlas.rows[0].types[0], { reportId: RUN_ID(9), gap: true });
	assert.ok(atlas.notSelected.includes('screenshot'));
	// A small byte budget stops the walk and counts the rest (R10.60).
	// Here the bound leaves no report that is not a gap, so the command exits 1.
	await assert.rejects(atlasInventory({ cwd: dir, limits: { history: 10 } }), /No report of the store could be read/);
	const size = (await readFile(join(dir, 'test-kit', 'reports', RUN_ID(4), 'report.json'))).length;
	const bounded = await atlasInventory({ cwd: dir, limits: { history: size + 10 } });
	assert.deepEqual([bounded.history.length, bounded.reportsOmitted], [2, 3]);
	const page = await pageInventory({ page: 'home', cwd: dir, last: 2 });
	assert.deepEqual(page.results.map((item) => item.reportId), [RUN_ID(4), RUN_ID(3)]);
	assert.deepEqual(page.results[0].sides, ['local', 'stage']);
	assert.equal(page.results[0].targets[0].targetId, 'home');
	assert.deepEqual(page.configured.targets, []);
	assert.deepEqual(page.components, [{ viewportId: 'desktop', side: 'a', state: 'not-recorded' }, { viewportId: 'desktop', side: 'b', state: 'not-recorded' }]);
	assert.equal(page.types.length, 5);
	// The page ID is exact: no prefix match, and a component is not a page.
	await assert.rejects(pageInventory({ page: 'hom', cwd: dir }), /holds no page hom/);
	await assert.rejects(pageInventory({ page: 'card', cwd: dir }), /holds no page card/);
	const component = await testInventory({ component: 'card', cwd: dir, last: 1 });
	assert.deepEqual(component.historyTargets.map((item) => [item.targetId, item.byPrefix ?? false, item.types.length]), [['card', false, 5], ['card--wide', true, 5]]);
	assert.equal(component.history.length, 5);
});

test('tests parses --page and --atlas (R11.32)', () => {
	assert.equal(parseCommand(['tests', '--atlas']).options.atlas, true);
	assert.equal(parseCommand(['tests', '--page', 'home', '--last', '2']).options.page, 'home');
	assert.throws(() => parseCommand(['tests', '--atlas', '--page', 'home']), /one of/);
	assert.throws(() => parseCommand(['tests', '--atlas', '--last', '2']), /takes no --last/);
});

test('tests: a report whose evidence fails the store viewer check is a gap, as in the viewer (R10.60)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async (t) => {
	const { atlasInventory } = await import('../../src/query/atlas.js');
	const { dir, write } = await store(t);
	await write(1);
	// A version 2 report that indexes a screenshot file. Without the file the store viewer lists it with path null.
	const folder = join(dir, 'test-kit', 'reports', RUN_ID(5));
	await mkdir(join(folder, 'shots'), { recursive: true });
	await writeFile(join(folder, 'report.json'), JSON.stringify({
		schemaVersion: 2, meta: { generated: '2026-12-15T10:00:05.000Z', matchBelow: 3, viewports: [{ id: 'desktop' }] },
		runs: [{ id: 'run-a' }, { id: 'run-b' }], pair: { kind: 'update', aRunId: 'run-a', bRunId: 'run-b' },
		entries: [{ id: 'home', viewports: [{ id: 'desktop', ratio: 0, state: 'complete', artifacts: { screenshot: { a: { src: 'shots/a.png' } } } }] }],
		causes: [], findings: [], rules: {},
	}));
	const missing = await atlasInventory({ cwd: dir });
	assert.deepEqual(missing.history[0], { reportId: RUN_ID(5), gap: true });
	assert.equal(missing.lastFinished, RUN_ID(1));
	// The gap costs no bytes of the budget, as in the viewer, which does not read a report without a path.
	const size = (await readFile(join(dir, 'test-kit', 'reports', RUN_ID(1), 'report.json'))).length;
	const tight = await atlasInventory({ cwd: dir, limits: { history: size } });
	assert.deepEqual([tight.lastFinished, tight.reportsOmitted], [RUN_ID(1), 0]);
	await writeFile(join(folder, 'shots', 'a.png'), 'png-bytes');
	assert.equal((await atlasInventory({ cwd: dir })).lastFinished, RUN_ID(5));
});

test('tests: the byte cuts of R11.32 count what they remove', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async (t) => {
	const { atlasInventory, pageInventory } = await import('../../src/query/atlas.js');
	const { dir, write } = await store(t);
	for (const index of [1, 2, 3]) await write(index);
	const full = await atlasInventory({ cwd: dir });
	const atlas = await atlasInventory({ cwd: dir, limits: { output: JSON.stringify(full).length - 10 } });
	assert.equal(atlas.rows.length + atlas.rowsOmitted, 3);
	assert.ok(atlas.rowsOmitted >= 1);
	const page = await pageInventory({ page: 'home', cwd: dir, last: 3 });
	const cut = await pageInventory({ page: 'home', cwd: dir, last: 3, limits: { output: JSON.stringify(page).length - 10 } });
	assert.equal(cut.historyOmitted, 1);
	assert.deepEqual([cut.history.length, cut.types.length, cut.time.length, cut.results.length], [2, 2, 2, 3]);
	const component = await testInventory({ component: 'card', cwd: dir, last: 3 });
	const small = await testInventory({ component: 'card', cwd: dir, last: 3, limits: { output: JSON.stringify(component).length - 10 } });
	assert.equal(small.historyOmitted, 1);
	assert.ok(small.historyTargets.every((item) => item.types.length === 2 && item.time.length === 2));
});

test('tests --atlas reads a store folder that is a symbolic link, as the store viewer index does (R11.32)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async (t) => {
	const { atlasInventory } = await import('../../src/query/atlas.js');
	const { refreshStoreViewer } = await import('../../src/export/store-viewer.js');
	const { dir, write } = await store(t);
	await write(1);
	await rename(join(dir, 'test-kit'), join(dir, 'real-store'));
	await symlink(join(dir, 'real-store'), join(dir, 'test-kit'));
	assert.equal((await atlasInventory({ cwd: dir })).lastFinished, RUN_ID(1));
	const { pageInventory } = await import('../../src/query/atlas.js');
	const page = await pageInventory({ page: 'home', cwd: dir });
	assert.deepEqual([page.results.length, page.reportsSkipped, page.history.length], [1, 0, 1]);
	assert.equal((await testInventory({ component: 'card', cwd: dir })).results.length, 1);
	await refreshStoreViewer({ store: join(dir, 'test-kit'), now: new Date('2026-12-18T12:00:00.000Z') });
	const index = JSON.parse(await readFile(join(dir, 'real-store', 'index.json'), 'utf8'));
	assert.equal(index.reports[0].path, `reports/${RUN_ID(1)}/report.json`);
	// A report.json that is a link to a large file is a gap, not the end of the walk.
	await mkdir(join(dir, 'real-store', 'reports', RUN_ID(9)));
	await writeFile(join(dir, 'big.json'), ' '.repeat(5000));
	await symlink(join(dir, 'big.json'), join(dir, 'real-store', 'reports', RUN_ID(9), 'report.json'));
	const answer = await atlasInventory({ cwd: dir, limits: { history: 4000 } });
	assert.deepEqual(answer.history[0], { reportId: RUN_ID(9), gap: true });
});

test('tests: a report above the 20 MiB of the store viewer index is a gap in the history (R10.60)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async (t) => {
	const { atlasInventory } = await import('../../src/query/atlas.js');
	const { MAX_INDEX_FILE_BYTES } = await import('../../src/history/index.js');
	const { dir, write } = await store(t);
	await write(1);
	await write(2);
	// A valid report padded above the index limit: the index lists it without a path, so the CLI reads it as a gap.
	const path = join(dir, 'test-kit', 'reports', RUN_ID(2), 'report.json');
	await writeFile(path, (await readFile(path, 'utf8')) + ' '.repeat(MAX_INDEX_FILE_BYTES));
	const answer = await atlasInventory({ cwd: dir });
	assert.deepEqual(answer.history[0], { reportId: RUN_ID(2), gap: true });
	assert.equal(answer.lastFinished, RUN_ID(1));
});

test('tests: a reports folder that is a symbolic link gives gaps, as the index lists it (R11.32)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async (t) => {
	const { atlasInventory } = await import('../../src/query/atlas.js');
	const { readHistory } = await import('../../src/query/inventory.js');
	const { dir, write } = await store(t);
	await write(1);
	await rename(join(dir, 'test-kit', 'reports'), join(dir, 'other-reports'));
	await symlink(join(dir, 'other-reports'), join(dir, 'test-kit', 'reports'));
	const { history } = await readHistory(join(dir, 'test-kit'));
	assert.deepEqual(history, [{ reportId: RUN_ID(1), gap: true }]);
	await assert.rejects(atlasInventory({ cwd: dir }), /No report of the store could be read/);
});

test('tests: a report whose meta.generated has no milliseconds is read, as the viewer reads it (R10.60)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async (t) => {
	const { atlasInventory } = await import('../../src/query/atlas.js');
	const { dir, write } = await store(t);
	await write(1);
	await write(2);
	const path = join(dir, 'test-kit', 'reports', RUN_ID(2), 'report.json');
	const value = JSON.parse(await readFile(path, 'utf8'));
	value.meta.generated = '2026-12-15T10:00:02Z';
	await writeFile(path, JSON.stringify(value));
	const answer = await atlasInventory({ cwd: dir });
	assert.deepEqual([answer.lastFinished, answer.generated], [RUN_ID(2), '2026-12-15T10:00:02Z']);
	// Any other text in meta.generated reads as null, so it cannot fill the answer (R11.2).
	value.meta.generated = 'x'.repeat(70000);
	await writeFile(path, JSON.stringify(value));
	assert.equal((await atlasInventory({ cwd: dir })).generated, null);
});
