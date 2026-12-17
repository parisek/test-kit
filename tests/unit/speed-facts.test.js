// Speed facts of a lighthouse comparison (R6.57, R6.58, #529). Pure logic, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lcpElementOf, weightOf, speedFacts, readSpeedFacts, MAX_SELECTOR, MAX_LABEL } from '../../src/perf/facts.js';
import { performanceSettings, summarizeSamples, comparePerformance, METRICS } from '../../src/perf/model.js';
import { validatePerformanceComparison } from '../../src/perf/schema.js';

const fixture = JSON.parse(await readFile(new URL('../fixtures/lighthouse/lcp-13.6.0.json', import.meta.url), 'utf8'));
const lhr = (selector, weight, label = 'Label') => ({ audits: {
	...(selector === undefined ? {} : { 'lcp-breakdown-insight': { details: { type: 'list', items: [{ type: 'table', items: [] }, { type: 'node', selector, nodeLabel: label, snippet: '<h1 class="secret">' }] } } }),
	...(weight === undefined ? {} : { 'total-byte-weight': { numericValue: weight } }) } });

test('R6.57: a raw report of Lighthouse 13.6.0 gives the LCP node of lcp-breakdown-insight and the page weight', () => {
	assert.equal(fixture.lighthouseVersion, '13.6.0');
	assert.deepEqual(lcpElementOf(fixture), { selector: 'main > section.hero > div > h1', label: 'Make space\nfor good ideas.' });
	assert.equal(weightOf(fixture), 5663);
	assert.equal(JSON.stringify(speedFacts([fixture])).includes('<h1>'), false, 'no snippet');
});

test('R6.57: values outside their range or a missing audit give no value for that audit', () => {
	assert.equal(lcpElementOf({}), null);
	assert.equal(lcpElementOf(lhr('  ', 1)), null);
	assert.equal(lcpElementOf({ audits: { 'lcp-breakdown-insight': { details: { items: [{ type: 'table' }] } } } }), null);
	for (const bad of [-1, 1.5, 10_000_000_001, '5', NaN]) assert.equal(weightOf(lhr(undefined, bad)), null, String(bad));
	assert.equal(weightOf(lhr(undefined, 0)), 0);
	const long = lcpElementOf(lhr('x'.repeat(400), 1, 'y'.repeat(200)));
	assert.equal(long.selector.length, MAX_SELECTOR); assert.equal(long.label.length, MAX_LABEL);
	// R6.57: a side whose audits give neither value is null (Codex review of 6a900b6).
	assert.equal(speedFacts([{}, {}]), null);
	assert.equal(speedFacts([]), null);
	assert.deepEqual(speedFacts([lhr(undefined, 5)]), { weight: { median: 5, min: 5, max: 5, samples: 1 }, lcpElement: null });
});

test('R6.57: the side facts take the median weight and the selector that most audits name', () => {
	assert.deepEqual(speedFacts([lhr('h1', 100), lhr('img', 301), lhr('img', 200)]), {
		weight: { median: 200, min: 100, max: 301, samples: 3 }, lcpElement: { selector: 'img', label: 'Label', samples: 3, agree: false } });
	// Even count: the median rounds to the nearest byte. A tie takes the selector of the first audit.
	assert.deepEqual(speedFacts([lhr('h1', 100), lhr('img', 201), lhr(undefined, undefined)]), {
		weight: { median: 151, min: 100, max: 201, samples: 2 }, lcpElement: { selector: 'h1', label: 'Label', samples: 2, agree: false } });
	assert.equal(speedFacts([lhr('h1', 1), lhr('h1', 1)]).lcpElement.agree, true);
});

test('R6.58: the reader keeps valid facts, reads a failed side as null and a malformed value as absent', () => {
	const good = { a: speedFacts([fixture]), b: { weight: null, lcpElement: null } };
	assert.deepEqual(readSpeedFacts(good), good);
	assert.equal(readSpeedFacts(undefined), undefined);
	assert.equal(readSpeedFacts([]), undefined);
	assert.equal(readSpeedFacts({ a: null }), undefined);
	assert.equal(readSpeedFacts({ ...good, c: 1 }), undefined);
	const side = (change) => { const value = structuredClone(good); change(value.a); return readSpeedFacts(value); };
	for (const change of [(a) => { a.weight.min = 6000; }, (a) => { a.weight.samples = 6; }, (a) => { a.weight.median = 1.5; }, (a) => { a.lcpElement.selector = ''; },
		(a) => { a.lcpElement.label = 'x'.repeat(121); }, (a) => { a.lcpElement.agree = 'yes'; }, (a) => { a.extra = 1; }, (a) => { a.lcpElement.snippet = '<h1>'; }]) {
		const read = side(change);
		assert.equal(read.a, null, String(change));
		assert.deepEqual(read.b, good.b);
	}
	assert.deepEqual(side((a) => { a.lcpElement.label = ''; }).a.lcpElement.label, '');
});

test('R6.58: the comparison validator keeps facts beside the metrics and they change no finding', () => {
	const settings = performanceSettings();
	const sample = (value) => Object.fromEntries(Object.keys(METRICS).map((key) => [key, value]));
	const captured = (values) => ({ state: 'captured', settingsHash: `sha256:${'a'.repeat(64)}`, version: '13', browserVersion: '145', metrics: summarizeSamples(values.map(sample), values.length) });
	const a = captured([100, 110, 120]), b = captured([100, 110, 120]);
	const detail = { ...comparePerformance(a, b, { environmentA: 'local', environmentB: 'local' }), a: { settings, metrics: a.metrics, suspect: false }, b: { settings, metrics: b.metrics, suspect: false } };
	assert.equal(Object.hasOwn(validatePerformanceComparison(detail), 'facts'), false);
	const facts = { a: speedFacts([lhr('h1', 100)]), b: speedFacts([lhr('h1', 9_000_000)]) };
	const validated = validatePerformanceComparison({ ...detail, facts });
	assert.deepEqual(validated.facts, facts);
	assert.deepEqual(validated.findings, []);
	assert.equal(Object.hasOwn(validatePerformanceComparison({ ...detail, facts: 'x' }), 'facts'), false);
});

test('R6.58: query --artifact lighthouse returns facts, or null with a next step for an old sidecar', async () => {
	const { queryArtifact } = await import('../../src/query/artifact.js');
	const settings = performanceSettings();
	const sample = (value) => Object.fromEntries(Object.keys(METRICS).map((key) => [key, value]));
	const metrics = summarizeSamples([sample(100), sample(110), sample(120)], 3);
	const snapshot = { state: 'captured', settingsHash: `sha256:${'a'.repeat(64)}`, version: '13', browserVersion: '145', metrics };
	const detail = { ...comparePerformance(snapshot, snapshot, { environmentA: 'local', environmentB: 'local' }), a: { settings, metrics, suspect: false }, b: { settings, metrics, suspect: false } };
	const root = await mkdtemp(join(tmpdir(), 'tk-speed-facts-'));
	try {
		const write = async (name, value) => {
			const dir = join(root, name);
			await mkdir(join(dir, 'diff/lighthouse/home'), { recursive: true });
			await writeFile(join(dir, 'diff/lighthouse/home/desktop.json'), JSON.stringify(value));
			const base = JSON.parse(await readFile(new URL('../fixtures/reports/v4.json', import.meta.url), 'utf8'));
			const row = base.entries[0].viewports[0];
			// The query reads the sidecar of a lighthouse artifact in any state; an incompatible index needs no provenance.
			row.artifacts.lighthouse = { kind: 'lighthouse', state: 'incompatible', diagnostic: 'Different environments.', a: null, b: null, diff: { kind: 'lighthouse', src: 'diff/lighthouse/home/desktop.json', tool: 'test-kit-performance-compare', version: '1', settingsHash: `sha256:${'b'.repeat(64)}`, compatible: true, changed: false, bytes: 1 } };
			await writeFile(join(dir, 'report.json'), JSON.stringify(base));
			return { path: join(dir, 'report.json'), target: base.entries[0].id, viewport: row.id };
		};
		const fresh = await write('fresh', { ...detail, facts: { a: speedFacts([fixture]), b: speedFacts([fixture]) } });
		const answer = await queryArtifact(fresh.path, { target: fresh.target, viewport: fresh.viewport, artifact: 'lighthouse' });
		assert.equal(answer.diff.facts.b.lcpElement.selector, 'main > section.hero > div > h1');
		assert.ok(answer.diff.metrics.lcp_ms);
		const old = await write('old', detail);
		const before = await queryArtifact(old.path, { target: old.target, viewport: old.viewport, artifact: 'lighthouse' });
		assert.equal(before.diff.facts, null);
		assert.match(before.next, /diff/);
	} finally { await rm(root, { recursive: true, force: true }); }
});
