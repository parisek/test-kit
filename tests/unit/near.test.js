import test from 'node:test';
import { nextCommand } from '../../src/query/exceptions.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queryNear } from '../../src/query/near.js';
import { parseCommand, dispatch } from '../../src/cli/run.js';
import { validateReport } from '../../src/report/model.js';
import { performanceSettings, summarizeSamples, comparePerformance, METRICS } from '../../src/perf/model.js';
import { validatePerformanceComparison } from '../../src/perf/schema.js';
import { validateLayoutComparison } from '../../src/layout/compare.js';
import { normalizeStanding, standingForReport } from '../../src/standing/model.js';

const FIXTURE = JSON.parse(readFileSync(new URL('../fixtures/reports/v4.json', import.meta.url), 'utf8'));
const HASH = (c) => `sha256:${c.repeat(64)}`;
const provenance = (src, tool = 'test-kit') => ({ src, tool, version: '1.0.0', settingsHash: HASH('a') });

// Performance sidecar: run B median and max per metric; budgets as given (undefined: a sidecar written before 1.8).
function speedSidecar(bValues, budgets) {
	const sample = (value) => Object.fromEntries(Object.keys(METRICS).map((key) => [key, value]));
	const side = (values) => ({ state: 'captured', settingsHash: HASH('a'), version: '13', browserVersion: '145', metrics: summarizeSamples(values.map(sample), values.length) });
	const a = side([100, 100, 100]), b = side(bValues);
	const settings = performanceSettings();
	const detail = { ...comparePerformance(a, b, { environmentA: 'local', environmentB: 'local', budgets: budgets ?? {} }), ...(budgets ? { budgets } : {}),
		a: { settings, metrics: a.metrics, suspect: false }, b: { settings, metrics: b.metrics, suspect: false } };
	validatePerformanceComparison(detail);
	return detail;
}

// A layout file with one part `card`.
const layoutFile = (box, lineHeight, size, tokens = {}) => ({ schemaVersion: 1, version: '1.0.0', source: 'computed-style', parts: [{ id: 'card', repeat: false, count: 1, records: [{
	box, layout: { display: 'block', direction: null, wrap: null, justify: null, align: null, gap: null, padding: [0, 0, 0, 0] }, type: { family: 'Inter', size, weight: 400, lineHeight, letterSpacing: 0 },
	paint: { color: '#000000', background: null, borderWidth: 0, borderColor: null, radius: 0 }, tokens }] }] });

function row(id, artifacts, extra = {}) {
	return { id, state: 'complete', artifacts, ...extra };
}
function entry(id, rows) {
	return { id, kind: 'page', title: id, path: `/${id}`, viewports: rows };
}
const screenshot = (ratio, state = 'complete', size = 100) => ({ state, a: provenance('runs/a/s.png', 'playwright'), b: provenance('runs/b/s.png', 'playwright'),
	diff: { ...provenance('diff/s.png', 'pixelmatch'), ratio, changed: ratio > 0, size: { a: { width: 100, height: 100 }, b: { width: size, height: 100 } } } });

function report(entries, extra = {}) {
	const value = { ...structuredClone(FIXTURE), entries, findings: [], ...extra };
	value.meta = { ...value.meta, noiseFloor: 'noiseFloor' in extra ? extra.noiseFloor : 0.5 };
	delete value.noiseFloor;
	delete value.delta;
	delete value.meta.componentsOmitted;
	return value;
}

async function written(value, files = {}) {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-near-'));
	for (const [path, content] of Object.entries(files)) {
		await mkdir(join(dir, path, '..'), { recursive: true });
		await writeFile(join(dir, path), typeof content === 'string' ? content : JSON.stringify(content));
	}
	await writeFile(join(dir, 'report.json'), JSON.stringify(value));
	return { dir, path: join(dir, 'report.json') };
}

test('R9.26, R9.27: pixel near misses use the noise floor; without a floor the kind reports none', async () => {
	const entries = [entry('near', [row('desktop', { screenshot: screenshot(0.46) })]), entry('far', [row('desktop', { screenshot: screenshot(0.3) })]),
		entry('found', [row('desktop', { screenshot: screenshot(0.49) })]), entry('broken', [row('desktop', { screenshot: screenshot(0.4, 'failed') })])];
	const value = report(entries, { findings: [{ id: 'found-desktop', targetId: 'found', viewportId: 'desktop', artifact: 'screenshot', layer: 'package', message: 'Screenshot pixels differ.' }] });
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value);
	try {
		const answer = await queryNear(path, { kind: 'pixel' });
		assert.deepEqual(answer.items, [{ kind: 'pixel', targetId: 'near', viewportId: 'desktop', subject: null, value: 0.46, limit: 0.5, margin: 0.04, share: 0.08 }]);
		assert.deepEqual(answer.kinds, { pixel: { state: 'measured', items: 1 } });
		assert.deepEqual(answer.unmeasured, { pixel: 1 }, 'a cell that is not complete never gives an item');
		assert.equal(answer.next[0], 'Open the target in the viewer with test-kit serve.');
		assert.equal((await queryNear(path, { kind: 'pixel', within: 50 })).items.length, 2, '--within widens the band');
		const noFloor = await written(report(entries.slice(0, 1), { noiseFloor: null }));
		try { assert.deepEqual((await queryNear(noFloor.path, { kind: 'pixel' })).kinds.pixel, { state: 'none', items: 0, reason: 'no measured noise floor' }); }
		finally { await rm(noFloor.dir, { recursive: true, force: true }); }
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.27, R8.7: a cell of a version 1 report is measured when the shared classifier reads it as complete', async () => {
	const { unmeasured, kinds } = await queryNear(new URL('../fixtures/reports/v1.json', import.meta.url).pathname);
	assert.deepEqual([unmeasured.pixel, unmeasured.standing, kinds.pixel.reason, kinds.standing.state], [0, 0, 'no measured noise floor', 'measured']);
});

test('R9.26: speed near misses read the budgets that the comparison sidecar records', async () => {
	const lighthouse = (src) => ({ state: 'complete', a: provenance('runs/a/l.json', 'lighthouse'), b: provenance('runs/b/l.json', 'lighthouse'), diff: { ...provenance(src, 'test-kit-performance-compare'), compatible: true, changed: true } });
	const entries = [entry('fast', [row('desktop', { lighthouse: lighthouse('diff/lighthouse/fast.json') })]), entry('old', [row('desktop', { lighthouse: lighthouse('diff/lighthouse/old.json') })])];
	const value = report(entries);
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value, {
		'diff/lighthouse/fast.json': speedSidecar([180, 190, 205], { lcp_ms: 200, cls: 0 }),
		'diff/lighthouse/old.json': speedSidecar([180, 190, 205]),
	});
	try {
		const answer = await queryNear(path, { kind: 'speed' });
		assert.deepEqual(answer.items, [{ kind: 'speed', targetId: 'fast', viewportId: 'desktop', subject: 'lcp_ms', value: 190, limit: 200, margin: 10, share: 0.05, rangeCrosses: true }], 'a budget of 0 has no share');
		assert.equal(answer.kinds.speed.state, 'measured');
		assert.match(answer.note, /one machine/);
		assert.equal(answer.next[0], 'query REPORT --target fast --viewport desktop --artifact lighthouse');
		assert.equal(nextCommand('x;rm -rf .', 'desktop', 'lighthouse', 'viewer'), 'viewer', 'a report ID with shell text never reaches a command line');
		const old = await queryNear(path, { kind: 'speed', target: 'old' });
		assert.equal(old.kinds.speed.state, 'not-recorded');
		assert.match(old.next.join(' '), /Run diff again/);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.26: layout near misses list a numeric difference inside the tolerance; a shared token is a match', async () => {
	const layout = { kind: 'layout', state: 'complete', scope: { checks: ['layout'] }, a: { ...provenance('runs/a/layout/card.json', 'test-kit-layout'), kind: 'layout' }, b: { ...provenance('runs/b/layout/card.json', 'test-kit-layout'), kind: 'layout' },
		diff: { kind: 'layout', ...provenance('diff/layout/card.json', 'test-kit-layout-compare'), changed: false, checks: 1, counts: { parts: 1, match: 1, differs: 0, missing: 0, count: 0, differences: 0 }, differences: [], differencesOmitted: 0 } };
	const value = report([entry('home', [row('desktop', { layout })])], { checks: { ...FIXTURE.checks, layout: { basis: 'relative', layer: 'package', title: 'Layout record difference' } } });
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value, {
		'runs/a/layout/card.json': layoutFile({ width: 300, height: 200 }, 1.5, 16, { 'type.size': '--text-base' }),
		'runs/b/layout/card.json': layoutFile({ width: 300.9, height: 201 }, 1.505, 16.5, { 'type.size': '--text-base' }),
	});
	try {
		const answer = await queryNear(path, { kind: 'layout', within: 50 });
		assert.deepEqual(answer.items.map((item) => [item.subject, item.value, item.limit, item.margin, item.share]), [['card.box.height', 1, 1, 0, 0], ['card.box.width', 0.9, 1, 0.1, 0.1], ['card.type.lineHeight', 0.005, 0.01, 0.005, 0.5]], 'a difference at the tolerance has margin 0; type.size shares a token');
		assert.equal((await queryNear(path, { kind: 'layout' })).items.length, 2, 'the default band is 10 percent');
		assert.equal(answer.kinds.layout.aliasesUnread, 1, 'a cell with no comparison sidecar, or one without aliases, says so');
		// R6.15: a token pair that the aliases of run B join is a match, also for a near miss.
		const sidecar = { changed: false, parts: [{ id: 'card', state: 'match' }], counts: { parts: 1, match: 1, differs: 0, missing: 0, count: 0, differences: 0 }, differences: [], differencesOmitted: 0 };
		await mkdir(join(dir, 'diff/layout'), { recursive: true });
		await writeFile(join(dir, 'runs/b/layout/card.json'), JSON.stringify(layoutFile({ width: 300.9, height: 201 }, 1.505, 16.5, { 'type.size': '--font-base' })));
		await writeFile(join(dir, 'diff/layout/card.json'), JSON.stringify({ ...sidecar, aliases: { '--text-base': '--font-base' } }));
		const aliased = await queryNear(path, { kind: 'layout', within: 50 });
		assert.equal(aliased.items.length, 3, 'type.size matches by alias');
		assert.equal(Object.hasOwn(aliased.kinds.layout, 'aliasesUnread'), false);
		await writeFile(join(dir, 'diff/layout/card.json'), JSON.stringify(sidecar));
		assert.equal((await queryNear(path, { kind: 'layout', within: 50 })).items.length, 4, 'without recorded aliases the tokens differ');
		assert.throws(() => validateLayoutComparison({ ...sidecar, aliases: { text: '--font-base' } }), /Invalid layout comparison/);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.26: contrast near misses come from pass nodes; a cut key is a lower bound; a linked sidecar is not read', async () => {
	const a11y = (src) => ({ state: 'complete', evidence: provenance(src, 'axe-core'), result: { violations: true, checks: 3 } });
	const node = (result, ratio, expected, selector) => ({ result, selector, ratio, expected, foreground: '#777777', background: '#ffffff', fontSizePx: 16, fontWeight: 'normal' });
	const entries = [entry('home', [row('desktop', { a11y: a11y('runs/b/a11y/home.json') })]), entry('old', [row('desktop', { a11y: a11y('runs/b/a11y/old.json') })]), entry('link', [row('desktop', { a11y: a11y('runs/b/a11y/link.json') })])];
	const value = report(entries);
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value, {
		'runs/b/a11y/home.json': { status: 'complete', contrast: { version: 1, nodes: [node('violation', 3, 4.5, '.a'), node('pass', 4.6, 4.5, '.b'), node('pass', 7, 4.5, '.c')], omitted: 2 } },
		'runs/b/a11y/old.json': { status: 'complete' },
	});
	try {
		await symlink(join(dir, 'runs/b/a11y/home.json'), join(dir, 'runs/b/a11y/link.json'));
		const answer = await queryNear(path, { kind: 'contrast' });
		assert.deepEqual(answer.items, [{ kind: 'contrast', targetId: 'home', viewportId: 'desktop', subject: '.b', value: 4.6, limit: 4.5, margin: 0.1, share: 0.022 }]);
		assert.deepEqual(answer.kinds.contrast, { state: 'measured', items: 1, unread: 1, nodesOmitted: 2, lowerBound: true });
		assert.equal(answer.next[0], 'query REPORT --target home --viewport desktop --artifact a11y');
		const old = await queryNear(path, { kind: 'contrast', target: 'old' });
		assert.equal(old.kinds.contrast.state, 'not-recorded');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.26: a standing item is near by the smaller share of its two limits; a missing maxSizeDelta reads as 0', async () => {
	const standingEntry = (targetId, extra = {}) => ({ id: `${targetId}-desktop`, kind: 'update', sideA: 'local', sideB: 'local', targetId, viewportId: 'desktop', artifact: 'screenshot',
		maxRatio: 0.5, cause: 'own-breakpoints', reason: 'The site uses its own breakpoints.', ref: 'docs/decisions/breakpoints.md', owner: 'example-site team', ...extra });
	const shot = (targetId) => ({ id: `${targetId}-desktop`, targetId, viewportId: 'desktop', artifact: 'screenshot', layer: 'package', message: 'Screenshot pixels differ.' });
	const value = report([entry('ratio', [row('desktop', { screenshot: screenshot(0.48, 'complete', 102) })]), entry('size', [row('desktop', { screenshot: screenshot(0.1, 'complete', 109) })]),
		entry('nosize', [row('desktop', { screenshot: screenshot(0.49, 'complete', 100) })])], { findings: [shot('ratio'), shot('size'), shot('nosize')], noiseFloor: null });
	value.standing = standingForReport(normalizeStanding({ schemaVersion: 1, entries: [standingEntry('ratio', { maxSizeDelta: 10 }), standingEntry('size', { maxSizeDelta: 10 }), standingEntry('nosize')] }).entries, value, new Date('2026-12-16T12:00:00Z')).standing;
	assert.deepEqual(validateReport(value), []);
	assert.deepEqual(value.standing.map((item) => item.status), ['active', 'active', 'active']);
	const { dir, path } = await written(value);
	try {
		const answer = await queryNear(path, { kind: 'standing' });
		assert.deepEqual(answer.items.map((item) => [item.targetId, item.value, item.limit, item.margin, item.share]), [['nosize', 0.49, 0.5, 0.01, 0.02], ['ratio', 0.48, 0.5, 0.02, 0.04], ['size', 9, 10, 1, 0.1]]);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.26: a comparison sidecar keeps budgets only in their shape', () => {
	const detail = speedSidecar([180, 190, 205], { lcp_ms: 200 });
	assert.deepEqual(validatePerformanceComparison(detail).budgets, { lcp_ms: 200 });
	for (const budgets of [{ nope: 1 }, { lcp_ms: -1 }, { lcp_ms: '200' }, []]) assert.throws(() => validatePerformanceComparison({ ...detail, budgets }), JSON.stringify(budgets));
	assert.equal(Object.hasOwn(validatePerformanceComparison(speedSidecar([180, 190, 205])), 'budgets'), false, 'a sidecar before 1.8 has none');
	assert.throws(() => validatePerformanceComparison({ ...speedSidecar([210, 220, 230], { lcp_ms: 200 }), budgets: { lcp_ms: 300 } }), 'a budget finding must name the recorded budget');
});

test('R9.27: the lists and walks are bounded, and the command line takes --near with its flags', async () => {
	const entries = Array.from({ length: 30 }, (_, index) => entry(`t${index}`, [row('desktop', { screenshot: screenshot(0.46 + index / 10000) })]));
	const { dir, path } = await written(report(entries));
	try {
		const answer = await queryNear(path, { maxTargets: 10, maxLines: 3 });
		assert.equal(answer.items.length, 3);
		assert.equal(answer.itemsOmitted, 7);
		assert.equal(answer.cellsOmitted, 40, 'the 20 cells past --max-targets, for pixel and for standing');
		assert.deepEqual(answer.items.map((item) => item.targetId), ['t9', 't8', 't7'], 'smallest share first');
		assert.deepEqual(Object.keys(answer.kinds), ['speed', 'layout', 'contrast', 'pixel', 'standing']);
		assert.deepEqual(answer.kinds.speed, { state: 'none', items: 0, reason: 'the report holds no such artifact' });
		await assert.rejects(queryNear(path, { target: 'nope' }), /Unknown target/);
		assert.deepEqual(parseCommand(['query', 'r.json', '--near', '--kind', 'pixel', '--within', '20']).options, { near: true, kind: 'pixel', within: 20 });
		assert.throws(() => parseCommand(['query', 'r.json', '--near', '--within', '60']), /--within must be 1..50/);
		assert.throws(() => parseCommand(['query', 'r.json', '--near', '--viewport', 'desktop']), /takes only/);
		const result = await dispatch(parseCommand(['query', path, '--near', '--kind', 'pixel', '--target', 't1']));
		assert.equal(result.output.items.length, 1);
	} finally { await rm(dir, { recursive: true, force: true }); }
});
