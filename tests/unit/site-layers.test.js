import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queryLayer } from '../../src/query/layer.js';
import { READABILITY_CHECKS, LAYER_IDS, TWO_ENVIRONMENTS, siteLayer, readLayerSidecars } from '../../src/report/site-layers.js';
import { MACHINE_READABILITY } from '../../src/checks/index.js';
import { BUILTIN_CONTENT_CHECKS, LAYER_CHECKS, LIGHTHOUSE_CHECKS, SITE_FILES_CHECKS } from '../../src/report/catalog.js';
import { validateReport } from '../../src/report/model.js';
import { performanceSettings, summarizeSamples, comparePerformance, METRICS } from '../../src/perf/model.js';
import { parseCommand, dispatch } from '../../src/cli/run.js';

const FIXTURE = JSON.parse(readFileSync(new URL('../fixtures/reports/v4.json', import.meta.url), 'utf8'));
const HASH = `sha256:${'a'.repeat(64)}`;
const provenance = (src) => ({ src, tool: 'test-kit', version: '1.0.0', settingsHash: HASH });
const pairArtifact = (kind, state = 'complete', extra = {}) => ({ state, a: provenance(`runs/a/${kind}.${kind === 'html' ? 'txt' : 'json'}`), b: provenance(`runs/b/${kind}.${kind === 'html' ? 'txt' : 'json'}`), diff: { ...provenance(`diff/${kind}.json`), changed: false, checks: 1 }, ...extra });
const row = (id, artifacts) => ({ id, state: 'complete', artifacts });
const page = (id, rows, extra = {}) => ({ id, kind: 'page', title: id, path: `/${id}`, viewports: rows, ...extra });
const strip = (table) => Object.fromEntries(Object.entries(table).map(([id, { basis, layer, title }]) => [id, { basis, layer, title }]));
const content = (state, checks = ['canonical', 'landmarks', 'lang']) => pairArtifact('content', state, { scope: { checks } });
const finding = (targetId, viewportId, artifact, checkId, extra = {}) => ({ id: `${targetId}-${viewportId}-${checkId}-${extra.n ?? 0}`, targetId, viewportId, artifact, checkId, layer: 'package', message: 'Sample.', runId: FIXTURE.pair.bRunId, ...extra });

function report(entries, findings = [], checks = {}) {
	const value = { ...structuredClone(FIXTURE), entries, findings, checks: { ...FIXTURE.checks, ...checks } };
	value.meta.viewports = [{ id: 'desktop', width: 1440, height: 900 }, { id: 'mobile', width: 390, height: 844 }];
	delete value.delta;
	delete value.meta.componentsOmitted;
	assert.deepEqual(validateReport(value), []);
	return value;
}
async function written(value, files = {}) {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-layer-'));
	for (const [path, body] of Object.entries(files)) { await mkdir(join(dir, path, '..'), { recursive: true }); await writeFile(join(dir, path), JSON.stringify(body)); }
	await writeFile(join(dir, 'report.json'), JSON.stringify(value));
	return { dir, path: join(dir, 'report.json'), done: () => rm(dir, { recursive: true, force: true }) };
}
const a11y = (src, state = 'complete') => ({ state, evidence: provenance(src), result: { violations: true, checks: 3 } });
const node = (result, ratio, selector, extra = {}) => ({ result, selector, ratio, expected: 4.5, foreground: '#777777', background: '#ffffff', fontSizePx: 16, fontWeight: 'normal', ...extra });
const contrast = (nodes, omitted = 0) => ({ status: 'complete', contrast: { version: 1, nodes, omitted } });
const CONTENT_CHECKS = strip(BUILTIN_CONTENT_CHECKS);

test('R10.83: the readability checks are the group of the content checks', () => {
	assert.deepEqual([...READABILITY_CHECKS], [...MACHINE_READABILITY]);
});

test('R10.80, R10.83, R10.85: readability lists the exceptions of the eight checks only, and an unmeasured cell never folds', async () => {
	const html = pairArtifact('html');
	const value = report([
		page('good', [row('desktop', { content: content(), html })]),
		page('other', [row('desktop', { content: content(), html })]),
		page('one', [row('desktop', { content: content(), html }), row('mobile', { content: content(), html })]),
		page('two', [row('desktop', { content: content(), html })]),
		page('broken', [row('desktop', { content: content('missing'), html })]),
		page('nohtml', [row('desktop', { content: content() })]),
		{ ...page('card', [row('desktop', { content: content(), html })]), kind: 'component' },
	], [finding('other', 'desktop', 'content', 'lang'), finding('one', 'mobile', 'content', 'canonical'), finding('two', 'desktop', 'content', 'canonical'), finding('two', 'desktop', 'content', 'landmarks'),
		finding('broken', 'desktop', 'content', 'canonical'), finding('card', 'desktop', 'content', 'canonical')], CONTENT_CHECKS);
	const { path, done } = await written(value);
	try {
		const answer = await queryLayer(path, { layer: 'readability' });
		assert.equal(answer.state, 'complete');
		assert.deepEqual(answer.byPage.map((item) => [item.targetId, item.viewportId, item.cell]), [
			['two', 'desktop', { class: 'unexplained', state: 'complete', checks: ['canonical', 'landmarks'] }],
			['one', 'mobile', { class: 'unexplained', state: 'complete', checks: ['canonical'] }],
			['broken', 'desktop', { class: null, state: 'missing', checks: [] }],
			['nohtml', 'desktop', { class: null, state: 'missing', checks: [] }],
		]);
		assert.deepEqual(answer.byCause.map((item) => [item.cause, item.pages]), [['canonical', 2], ['landmarks', 1]], 'a check of a cell that is not complete is not counted');
		assert.equal(answer.folded, 2, 'another content check never changes the layer');
		assert.deepEqual(answer.cells.find((cell) => cell.targetId === 'one'), { targetId: 'one', class: 'unexplained', state: 'complete', checks: ['canonical'] });
		assert.equal(answer.cells.some((cell) => cell.targetId === 'card'), false, 'a component is not a page');
		assert.equal(answer.next, 'query REPORT --target two --viewport desktop --artifact content');
	} finally { await done(); }
});

test('R10.80, R10.85: a layer that the run did not select, or whose data is not recorded, says so', () => {
	const html = pairArtifact('html');
	const none = report([page('home', [row('desktop', { html })])]);
	none.checks = {};
	for (const id of LAYER_IDS) assert.equal(siteLayer(none, id).state, 'not-selected', id);
	const other = report([page('home', [row('desktop', { content: content('complete', ['lang']), html })])], [], CONTENT_CHECKS);
	const layer = siteLayer(other, 'readability');
	assert.deepEqual([layer.state, layer.notRecorded, layer.folded], ['not-recorded', 1, 0], 'no selected check is never "no problem"');
	delete other.entries[0].viewports[0].artifacts.content.scope;
	assert.equal(siteLayer(other, 'readability').state, 'not-recorded', 'an artifact without a list of checks makes no claim');
	assert.throws(() => siteLayer(none, 'score'), /Unknown site layer/);
});

test('R10.84: health keeps the artifacts apart, splits consent requests by origin and shows the site files', async () => {
	const layer = (kind, state) => pairArtifact(kind, state);
	const project = (index) => ({ id: '@project', kind: 'project', title: 'Project', path: '/', viewports: [], artifacts: { 'site-files': index } });
	const siteFiles = pairArtifact('site-files', 'complete', { files: { changed: 1, absent: 1 } });
	siteFiles.diff.changed = true;
	const consent = (id, origin, n) => finding(id, 'desktop', 'consent', 'consent-requests', { n, evidence: { origin, resourceType: 'script' } });
	const entries = [page('ok', [row('desktop', { console: layer('console'), consent: layer('consent') })]), page('home', [row('desktop', { console: layer('console'), consent: layer('consent') })]),
		page('shop', [row('desktop', { console: layer('console', 'failed'), consent: layer('consent') })])];
	const findings = [finding('home', 'desktop', 'console', 'console-errors'), consent('home', 'https://cdn.example', 0), consent('home', 'https://ads.example', 1), consent('shop', 'https://cdn.example', 0),
		consent('shop', 'https://x.example/path?token=1', 1), consent('shop', 'https://user:secret@x.example', 2), finding('shop', 'desktop', 'console', 'console-errors')];
	const checks = { ...strip(LAYER_CHECKS), ...strip(SITE_FILES_CHECKS) };
	const { path, done } = await written(report([...entries, project(siteFiles)], findings, checks));
	try {
		const answer = await queryLayer(path, { layer: 'health' });
		assert.deepEqual(answer.byPage.map((item) => [item.targetId, item.cell]), [
			['home', { class: 'unexplained', state: 'complete', checks: ['console-errors', 'consent-requests'] }],
			['shop', { class: 'unexplained', state: 'failed', checks: ['consent-requests'] }],
		]);
		assert.deepEqual(answer.byCause.map((item) => [item.cause, item.origin, item.pages]), [['consent-requests', 'https://cdn.example', 2], ['console-errors', null, 1], ['consent-requests', 'https://ads.example', 1], ['consent-requests', null, 1]], 'an origin with a path is not an origin');
		assert.equal(answer.folded, 1);
		assert.deepEqual(answer.siteFiles, { changed: true, absent: 1 });
		assert.deepEqual(answer.notSelected, ['security', 'aria', 'interaction']);
		assert.equal(answer.next, 'query REPORT --target home --viewport desktop --artifact console');
	} finally { await done(); }
	const subject = { kind: 'single-run', runId: FIXTURE.pair.bRunId };
	const single = { ...report([]), subject, rules: {}, checks: {}, entries: [project({ state: 'complete', evidence: provenance('runs/b/site.json'), result: { violations: false, checks: 1 } })] };
	for (const key of ['pair', 'known_diffs', 'standing', 'decisions']) delete single[key];
	assert.deepEqual(validateReport(single), []);
	assert.deepEqual(siteLayer(single, 'health').siteFiles, { changed: null, absent: null }, 'a single run compares nothing');
	const broken = await written(report([page('home', [row('desktop', { console: layer('console'), security: layer('security', 'failed') })])], [], checks));
	try { assert.equal((await queryLayer(broken.path, { layer: 'health' })).next, 'query REPORT --target home --viewport desktop --artifact security', 'next names the artifact that needs work'); } finally { await broken.done(); }
	const failed = siteLayer(report([project({ ...siteFiles, state: 'failed' })], [], checks), 'health');
	assert.deepEqual([failed.state, failed.siteFiles], ['complete', { changed: null, absent: null }], 'a comparison that did not finish never reads as "no change"');
});

test('R10.81, R10.85: contrast orders by nodes, groups by color pair and never reads an unknown as a pass', async () => {
	const cell = (name, state) => [row('desktop', { a11y: a11y(`runs/b/a11y/${name}.json`, state) })];
	const value = report(['clean', 'few', 'many', 'unknown', 'cut', 'old', 'link', 'bad'].map((name) => page(name, cell(name, name === 'bad' ? 'failed' : 'complete'))));
	const { dir, path, done } = await written(value, {
		'runs/b/a11y/clean.json': contrast([node('pass', 7, '.p')]),
		'runs/b/a11y/few.json': contrast([node('violation', 2, '.a')]),
		'runs/b/a11y/many.json': contrast([node('violation', 2.9, '.a'), node('violation', 2.9, '.b', { expected: 3 }), node('violation', 3.1, '.c', { foreground: '#888888' })]),
		'runs/b/a11y/unknown.json': contrast([node('incomplete', null, '.i'), node('pass', null, '.n')]),
		'runs/b/a11y/cut.json': contrast([node('pass', 7, '.p')], 4),
		'runs/b/a11y/old.json': { status: 'complete' },
	});
	try {
		await symlink(join(dir, 'runs/b/a11y/clean.json'), join(dir, 'runs/b/a11y/link.json'));
		const answer = await queryLayer(path, { layer: 'contrast' });
		assert.deepEqual(answer.byPage.map((item) => [item.targetId, item.cell.violations, item.cell.lowestRatio]), [['many', 3, 2.9], ['few', 1, 2]]);
		assert.deepEqual(answer.byCause, [
			{ cause: { foreground: '#777777', background: '#ffffff' }, pages: 2, nodes: 3, lowestRatio: 2, expected: 4.5, origin: null },
			{ cause: { foreground: '#888888', background: '#ffffff' }, pages: 1, nodes: 1, lowestRatio: 3.1, expected: 4.5, origin: null },
		]);
		assert.deepEqual(answer.uncomputed.map((item) => item.selector), ['.i', '.n']);
		assert.deepEqual([answer.state, answer.folded, answer.notRead, answer.notRecorded], ['partial', 1, 1, 2], 'only the clean page folds; the linked file is not read');
		assert.deepEqual(Object.fromEntries(answer.cells.map((item) => [item.targetId, [item.state, item.violations, item.uncomputed, item.omitted]])), {
			clean: ['complete', 0, 0, 0], few: ['complete', 1, 0, 0], many: ['complete', 3, 0, 0], unknown: ['complete', 0, 2, 0], cut: ['complete', 0, 0, 4], old: ['not-recorded', 0, 0, 0], link: ['not-read', 0, 0, 0], bad: ['not-recorded', 0, 0, 0] });
		const bounded = await queryLayer(path, { layer: 'contrast', maxTargets: 1, maxLines: 1 });
		assert.deepEqual([bounded.byPage.length, bounded.byPageOmitted, bounded.byCauseOmitted, bounded.cellsOmitted, bounded.uncomputedOmitted], [1, 1, 1, 7, 1]);
		const files = await queryLayer(path, { layer: 'contrast', limits: { sidecars: { maxFiles: 2 } } });
		assert.deepEqual([files.state, files.notRead, files.byPage.length], ['partial', 5, 1], 'the files after the bound are not read');
		const small = await queryLayer(path, { layer: 'contrast', limits: { output: 900 } });
		assert.ok(JSON.stringify(small).length <= 900 && small.cellsOmitted > 0, 'R11.2: the answer fits its byte limit and counts the cut');
	} finally { await done(); }
	const many = report(Array.from({ length: 201 }, (_, n) => page(`p${n}`, cell(`p${n}`, 'complete'))));
	let read = 0;
	const layer = siteLayer(many, 'contrast', await readLayerSidecars(many, 'contrast', async (src, { maxBytes, budget }) => { read++; assert.deepEqual([maxBytes, budget.max], [2 * 1024 * 1024, 64 * 1024 * 1024]); return contrast([]); }));
	assert.deepEqual([read, layer.notRead, layer.folded], [200, 1, 200], 'R10.81: at most 200 sidecars of 2 MiB, 64 MiB in all');
	const long = await written(report([page('x'.repeat(300), cell('clean', 'complete'))]));
	try { const [item] = (await queryLayer(long.path, { layer: 'contrast' })).cells; assert.deepEqual([item.targetId.length, item.idTruncated], [200, true]); } finally { await long.done(); }
	const seen = [];
	await readLayerSidecars(value, 'contrast', async (src, { budget }) => { seen.push(src); budget.read += 10; if (seen.length === 3) { budget.over = true; throw new Error('bound'); } return {}; });
	assert.equal(seen.length, 3, 'the reading stops at the byte bound');
});

function speedSidecar(bValue, { environmentB = 'local', facts } = {}) {
	const sample = (value) => Object.fromEntries(Object.keys(METRICS).map((key) => [key, key === 'lcp_ms' ? value : 100]));
	const side = (value) => ({ state: 'captured', settingsHash: HASH, version: '13', browserVersion: '145', metrics: summarizeSamples([value, value, value].map(sample), 3) });
	const a = side(100), b = side(bValue), settings = performanceSettings(), budgets = { lcp_ms: 150 };
	return { ...comparePerformance(a, b, { environmentA: 'local', environmentB, budgets }), budgets, a: { settings, metrics: a.metrics, suspect: false }, b: { settings, metrics: b.metrics, suspect: false }, ...(facts ? { facts } : {}) };
}

test('R10.82: speed names the metric that fails, keeps two environments apart and never folds an unread cell', async () => {
	const lcpElement = { selector: 'main > img', label: 'Hero', samples: 3, agree: true };
	const facts = { a: null, b: { weight: { median: 2000, min: 1900, max: 2100, samples: 3 }, lcpElement } };
	const sidecars = { slow: speedSidecar(200, { facts }), fast: speedSidecar(50), same: speedSidecar(100), two: speedSidecar(200, { environmentB: 'production' }), unread: { nope: true } };
	assert.equal(sidecars.two.reason, TWO_ENVIRONMENTS, 'the reason that the comparison stores');
	const value = report(Object.keys(sidecars).map((name) => page(name, [row('desktop', { lighthouse: pairArtifact('lighthouse', name === 'two' ? 'incompatible' : 'complete', { diff: { ...provenance(`diff/lighthouse/${name}.json`), changed: false } }) })])),
		['slow', 'fast'].flatMap((name) => sidecars[name].findings.map((item, n) => { const checkId = item.cause === 'performance-budget' ? 'lighthouse-budget' : 'lighthouse-change'; const made = { ...item, ...finding(name, 'desktop', 'lighthouse', checkId, { n }), layer: LIGHTHOUSE_CHECKS[checkId].layer }; if (LIGHTHOUSE_CHECKS[checkId].basis === 'relative') delete made.runId; return made; })), strip(LIGHTHOUSE_CHECKS));
	const { path, done } = await written(value, Object.fromEntries(Object.entries(sidecars).map(([name, body]) => [`diff/lighthouse/${name}.json`, body])));
	try {
		const answer = await queryLayer(path, { layer: 'speed' });
		assert.deepEqual(answer.byPage.map((item) => item.targetId), ['slow', 'fast', 'two']);
		const [slow, fast, two] = answer.byPage;
		assert.deepEqual(slow.facts, { environments: 'same', lcpElement, metrics: [{ metric: 'lcp_ms', a: { median: 100, min: 100, max: 100 }, b: { median: 200, min: 200, max: 200 }, budget: 150 },
			{ metric: 'total-byte-weight', a: null, b: { median: 2000, min: 1900, max: 2100 }, budget: null }] });
		assert.deepEqual(fast.cell.checks, ['lighthouse-change']);
		const { budgets, ...older } = sidecars.slow;
		assert.deepEqual(budgets, { lcp_ms: 150 });
		const before = siteLayer(value, 'speed', await readLayerSidecars(value, 'speed', async (src) => (src.includes('slow') ? older : sidecars.same)));
		assert.equal(before.byPage[0].facts.metrics[0].budget, 150, 'a sidecar before 1.8 names a failed budget in its finding');
		assert.equal(two.facts.environments, 'two');
		assert.deepEqual([two.cell.class, two.cell.state, two.facts.metrics.length], [null, 'incompatible', Object.keys(METRICS).length]);
		assert.deepEqual(answer.byCause.map((item) => [item.cause, item.pages]), [['lcp_ms', 1]], 'a faster metric does not fail');
		assert.deepEqual([answer.state, answer.notRead, answer.folded], ['partial', 1, 1]);
		assert.deepEqual(answer.cells.find((cell) => cell.targetId === 'unread'), { targetId: 'unread', class: null, state: 'not-read', checks: [] }, 'R10.85: never a match');
	} finally { await done(); }
});

test('R11.33: the command line takes --layer with its two bounds only', async () => {
	assert.deepEqual(parseCommand(['query', 'r.json', '--layer', 'health', '--max-targets', '5']).options, { layer: 'health', 'max-targets': '5', maxTargets: 5 });
	assert.throws(() => parseCommand(['query', 'r.json', '--layer', 'score']), /--layer must be contrast, speed, readability or health/);
	for (const extra of [['--target', 'home'], ['--artifact', 'a11y'], ['--near'], ['--store', 's']]) assert.throws(() => parseCommand(['query', 'r.json', '--layer', 'health', ...extra]), /takes only/);
	assert.throws(() => parseCommand(['summary', 'r.json', '--layer', 'health']), /layer/);
	const { path, done } = await written(report([page('home', [row('desktop', { html: pairArtifact('html') })])]));
	try {
		const { output, exitCode } = await dispatch(parseCommand(['query', path, '--layer', 'contrast']));
		assert.deepEqual([exitCode, output.state], [0, 'not-selected']);
		assert.match(output.next, /a11y pack/);
	} finally { await done(); }
});
