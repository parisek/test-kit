import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adaptReport } from '../../../src/report/model.js';
import { LAYER_CHECKS, BUILTIN_CONTENT_CHECKS, LIGHTHOUSE_CHECKS } from '../../../src/report/catalog.js';
import { METRICS, comparePerformance, performanceSettings, summarizeSamples } from '../../../src/perf/model.js';
import { testsView } from './tests-model.js';
import { formatMeasure, layerCellView, layerColumns, layerView, measureScale, ratioAt } from './layer-model.js';

const V4 = JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8'));
const HASH = `sha256:${'a'.repeat(64)}`;
const provenance = (src) => ({ src, tool: 'test-kit', version: '1.0.0', settingsHash: HASH });
const pairOf = (kind, state = 'complete', extra = {}) => ({ state, a: provenance(`runs/a/${kind}.${kind === 'html' ? 'txt' : 'json'}`), b: provenance(`runs/b/${kind}.${kind === 'html' ? 'txt' : 'json'}`), diff: { ...provenance(`diff/${kind}.json`), changed: false, checks: 1 }, ...extra });
const a11y = (name) => ({ state: 'complete', evidence: provenance(`runs/b/a11y/${name}.json`), result: { violations: true, checks: 3 } });
const row = (id, artifacts) => ({ id, state: 'complete', artifacts });
const page = (id, viewports) => ({ id, kind: 'page', title: id, path: `/${id}`, viewports });
const strip = (table) => Object.fromEntries(Object.entries(table).map(([id, { basis, layer, title }]) => [id, { basis, layer, title }]));
const finding = (targetId, viewportId, artifact, checkId, extra = {}) => ({ id: `${targetId}-${viewportId}-${checkId}`, targetId, viewportId, artifact, checkId, layer: 'package', message: 'Sample.', runId: V4.pair.bRunId, ...extra });
function reportOf(entries, findings = [], checks = {}) {
	const value = { ...structuredClone(V4), entries, findings, checks: { ...V4.checks, ...checks } };
	value.meta.viewports = [{ id: 'desktop', width: 1440, height: 900 }, { id: 'mobile', width: 390, height: 844 }];
	delete value.delta;
	return adaptReport(value);
}
const node = (result, ratio, selector, extra = {}) => ({ result, selector, ratio, expected: 4.5, foreground: '#777777', background: '#ffffff', fontSizePx: 16, fontWeight: 'normal', ...extra });
const contrast = (nodes, omitted = 0) => ({ status: 'complete', contrast: { version: 1, nodes, omitted } });
const sidecarsOf = (values) => new Map(Object.entries(values).map(([key, value]) => [JSON.stringify(key.split(' ')), value]));
const link = { reportId: 'rep1', adjacent: false };

const CONTRAST = reportOf([
	page('home', [row('desktop', { a11y: a11y('home') }), row('mobile', { a11y: a11y('home-m') })]), page('shop', [row('desktop', { a11y: a11y('shop') })]), page('ok', [row('desktop', { a11y: a11y('ok') })]),
	{ ...page('card', [row('desktop', { a11y: a11y('card') })]), kind: 'component' },
]);
const VALUES = sidecarsOf({ 'home desktop': contrast([node('violation', 2, '.a'), node('violation', 3, '.b')]), 'home mobile': contrast([node('violation', 2.5, '.a')], 7), 'shop desktop': contrast([node('incomplete', null, '.i')]), 'ok desktop': contrast([node('pass', 9, '.p')]) });

describe('layerView: contrast (R10.80, R10.81)', () => {
	it('lists cells worst first with their Evidence link, the color pair and the nodes without a ratio', () => {
		const view = layerView(CONTRAST, { id: 'contrast', sidecars: VALUES, link });
		expect(view.byPage.map((item) => [item.targetId, item.viewportId, item.text, item.notes, item.href])).toEqual([
			['home', 'desktop', '2 nodes below the limit, lowest ratio 2:1', [], '#r-rep1/evidence/home/desktop/a11y'],
			['home', 'mobile', 'at least 1 node below the limit, lowest ratio 2.5:1', ['7 nodes not read'], '#r-rep1/evidence/home/mobile/a11y'],
		]);
		expect(view.byCause.map((item) => [item.title, item.nodes, item.pages, item.lowestRatio, item.expected])).toEqual([['#777777 on #ffffff', 3, 1, 2, 4.5]]);
		expect(view.uncomputed.map((item) => [item.selector, item.href])).toEqual([['.i', '#r-rep1/evidence/shop/desktop/a11y']]);
		expect([view.folded, view.atLeast, view.notRead, view.notServed]).toEqual(['1 page has no contrast problem in the stored nodes.', true, null, false]);
		expect(view.omitted).toContain('7 nodes not read: past the bound of the capture (500 nodes and 2 MiB for each cell) or not valid');
	});
	it('names a color that axe did not store as unknown', () => {
		const values = sidecarsOf({ 'home desktop': contrast([node('violation', 2, '.a', { background: null })]) });
		const view = layerView(CONTRAST, { id: 'contrast', sidecars: values, link });
		expect(view.byCause.map((item) => item.title)).toEqual(['#777777 on unknown']);
	});
	it('says that the data is not served when no sidecar can be read, and never "no problem"', () => {
		const view = layerView(CONTRAST, { id: 'contrast', link: { reportId: '', adjacent: true } });
		expect([view.state, view.notServed, view.notRead, view.folded, view.noPage, view.byPage]).toEqual(['partial', true, null, null, false, []]);
		// With an index.json the page can be the store viewer itself, so the count stays and both reasons show.
		const store = layerView(CONTRAST, { id: 'contrast', link });
		expect([store.notServed, store.notRead]).toEqual([false, expect.stringMatching(/^4 contrast sidecars not read: .+ The store viewer does\.$/)]);
	});
	it('counts the sidecars that it did not read and calls each count a lower bound', () => {
		const some = new Map([...VALUES].slice(0, 1));
		const view = layerView(CONTRAST, { id: 'contrast', sidecars: some, link });
		expect(view.notRead).toMatch(/^3 contrast sidecars not read: .+ Each count is a lower bound\.$/);
		expect([view.atLeast, view.notServed]).toEqual([true, false]);
	});
	it('filters to one page, and shows the whole layer for an unknown page (R10.85)', () => {
		const view = layerView(CONTRAST, { id: 'contrast', page: 'shop', sidecars: VALUES, link });
		expect([view.pageId, view.pageUnknown, view.byPage.length, view.uncomputed.length, view.folded]).toEqual(['shop', false, 0, 1, null]);
		// A component id is not a page of the layer.
		for (const id of ['card', 'nope']) {
			const whole = layerView(CONTRAST, { id: 'contrast', page: id, sidecars: VALUES, link });
			expect([whole.pageId, whole.pageUnknown, whole.byPage.length], id).toEqual([null, true, 2]);
		}
	});
	it('says that no page was measured when only a component has the data', () => {
		const view = layerView(reportOf([{ ...page('card', [row('desktop', { a11y: a11y('card') })]), kind: 'component' }]), { id: 'contrast', link });
		expect([view.noPage, view.folded, view.message]).toEqual([true, null, null]);
	});
	it('says "not recorded" for a11y data without contrast, and what turns on a layer that is not selected', () => {
		const old = layerView(reportOf([page('home', [row('desktop', { a11y: a11y('home') })])]), { id: 'contrast', sidecars: sidecarsOf({ 'home desktop': { status: 'complete' } }), link });
		expect([old.state, old.message]).toEqual(['not-recorded', expect.stringMatching(/^Not recorded in this report\./)]);
		const none = layerView(CONTRAST, { id: 'speed', link });
		expect([none.state, none.message, none.noPage]).toEqual(['not-selected', 'Not selected in this run: perf. Run perf for both sides, then diff.', false]);
	});
	it('says that a page without data has no data, not that the run did not select the layer', () => {
		const view = layerView(reportOf([page('home', [row('desktop', { a11y: a11y('home') })]), page('bare', [row('desktop', { html: pairOf('html') })])]), { id: 'contrast', page: 'bare', sidecars: sidecarsOf({ 'home desktop': contrast([]) }), link });
		expect([view.state, view.noPage, view.message, view.pageId]).toEqual(['complete', true, null, 'bare']);
		const other = reportOf([page('home', [row('desktop', { a11y: a11y('home') })]), page('old', [row('desktop', { a11y: a11y('old') })])]);
		const old = layerView(other, { id: 'contrast', page: 'old', sidecars: sidecarsOf({ 'home desktop': contrast([]), 'old desktop': { status: 'complete' } }), link });
		expect(old.message).toBe('This page has no recorded data of this layer.');
	});
	it('reads "not selected" from the whole run, also with a page filter', () => {
		const report = reportOf([page('home', [row('desktop', { console: pairOf('console') })]), page('shop', [row('desktop', { consent: pairOf('consent') })])], [], strip(LAYER_CHECKS));
		expect(layerView(report, { id: 'health', page: 'shop', link }).notSelected).toEqual(['security', 'aria', 'interaction', 'site-files']);
	});
});

describe('layerView: readability, health and speed (R10.82 to R10.84)', () => {
	it('names the check by its catalog title and shows the note of robots-noindex', () => {
		const content = () => pairOf('content', 'complete', { scope: { checks: ['canonical', 'robots-noindex'] } });
		const report = reportOf([page('home', [row('desktop', { content: content(), html: pairOf('html') })]), page('ok', [row('desktop', { content: content(), html: pairOf('html') })])], [finding('home', 'desktop', 'content', 'canonical')], strip(BUILTIN_CONTENT_CHECKS));
		const view = layerView(report, { id: 'readability', link });
		expect(view.byPage[0].checks).toEqual([{ id: 'canonical', title: 'Canonical link in the server HTML' }]);
		expect(view.byPage[0].href).toBe('#r-rep1/evidence/home/desktop/content');
		expect(view.byPage[0].view).toMatchObject({ word: 'unexplained', incomplete: null });
		expect(view.byCause[0]).toMatchObject({ title: 'Canonical link in the server HTML', checkId: 'canonical', pages: 1, nodes: null });
		expect([view.indexNote, view.folded]).toEqual([true, '1 page has no finding of these checks.']);
	});
	it('keeps the origin of a consent request apart and names what the run did not select', () => {
		const report = reportOf([page('home', [row('desktop', { consent: pairOf('consent') })])], [finding('home', 'desktop', 'consent', 'consent-requests', { evidence: { origin: 'https://cdn.example', resourceType: 'script' } })], strip(LAYER_CHECKS));
		const view = layerView(report, { id: 'health', link: { reportId: '', adjacent: true } });
		expect(view.byCause.map((item) => [item.title, item.origin])).toEqual([['Third-party requests before consent', 'https://cdn.example']]);
		expect(view.byPage[0].href).toBe('#evidence/home/desktop');
		expect(view.notSelected).toEqual(['console', 'security', 'aria', 'interaction', 'site-files']);
		expect(view.siteFiles).toBe(null);
	});
	it('shows the console and the consent counts of summary apart, also for one page (R10.84)', () => {
		const diff = (counts) => ({ diff: { ...pairOf('console').diff, counts } });
		const cellOf = (errors, origins) => row('desktop', { console: pairOf('console', 'complete', diff({ errors })), consent: pairOf('consent', 'complete', diff({ thirdParty: origins.length, thirdPartyOrigins: origins })) });
		const report = { meta: {}, checks: {}, findings: [], runs: [], entries: [page('home', [cellOf(3, ['https://cdn.example'])]), page('shop', [cellOf(1, [])]), page('ok', [cellOf(0, [])])] };
		const texts = (value) => layerView(report, { id: 'health', page: value, link }).counts.map((line) => `${line.label}: ${line.text}`);
		expect(texts(null)).toEqual(['Console: 4 errors in 2 cells', 'Before consent: 1 third-party origin in 1 cell']);
		expect(texts('shop')).toEqual(['Console: 1 error in 1 cell']);
		expect(texts('ok')).toEqual([]);
		expect(layerView(report, { id: 'readability', link }).counts).toEqual([]);
	});
	it('lists the pages of the folded line next to an adjacent report, which has no Tests (R10.80, R10.23)', () => {
		const report = reportOf([page('home', [row('desktop', { html: pairOf('html') }), row('mobile', { console: pairOf('console') })])], [], strip(LAYER_CHECKS));
		// The link opens the first viewport that has data of the layer.
		expect(layerView(report, { id: 'health', link: { reportId: '', adjacent: true } }).foldedPages).toEqual([{ targetId: 'home', href: '#evidence/home/mobile' }]);
		expect(layerView(report, { id: 'health', link }).foldedPages).toEqual([]);
	});
	it('shows the metric that fails with its LCP element, and two environments apart', () => {
		const sample = (value) => Object.fromEntries(Object.keys(METRICS).map((key) => [key, key === 'lcp_ms' ? value : 100]));
		const side = (value) => ({ state: 'captured', settingsHash: HASH, version: '13', browserVersion: '145', metrics: summarizeSamples([value, value, value].map(sample), 3) });
		const sidecar = (environmentB, selector = 'main > img', from = 100, to = 200) => {
			const a = side(from), b = side(to), settings = performanceSettings(), budgets = { lcp_ms: 150 };
			return { ...comparePerformance(a, b, { environmentA: 'local', environmentB, budgets }), budgets, a: { settings, metrics: a.metrics, suspect: false }, b: { settings, metrics: b.metrics, suspect: false },
				facts: { a: null, b: { weight: null, lcpElement: { selector, label: 'Hero', samples: 3, agree: true } } } };
		};
		const speed = (name, state) => pairOf('lighthouse', state, { diff: { ...provenance(`diff/lighthouse/${name}.json`), changed: false } });
		const slow = sidecar('local');
		const fast = sidecar('local', '.fast', 140, 50);
		const findings = slow.findings.filter((item) => item.cause === 'performance-budget').map((item) => ({ ...item, ...finding('slow', 'desktop', 'lighthouse', 'lighthouse-budget'), layer: 'project' }));
		for (const item of fast.findings) { const made = { ...item, ...finding('fast', 'desktop', 'lighthouse', 'lighthouse-change') }; delete made.runId; findings.push(made); }
		expect(fast.findings.map((item) => [item.metric, item.state])).toEqual([['lcp_ms', 'improvement']]);
		const report = reportOf([page('slow', [row('desktop', { lighthouse: speed('slow') })]), page('fast', [row('desktop', { lighthouse: speed('fast') })]), page('two', [row('desktop', { lighthouse: speed('two', 'incompatible') })])], findings, strip(LIGHTHOUSE_CHECKS));
		// R6.9: a pair with other settings does not compare either, in one environment too.
		const other = { ...sidecar('production', '.two'), reason: 'Performance settings or tool versions differ.' };
		// The findings are in the report, so a sidecar that was not read makes no page count of a cause a lower bound. It does for the folded pages (R10.80).
		const unread = layerView(report, { id: 'speed', link });
		expect([unread.atLeast, unread.notRead]).toEqual([false, expect.stringMatching(/^3 speed sidecars not read: .+ Their values and LCP elements do not show\. The number of LCP elements and of pages without a speed finding is a lower bound\.$/)]);
		const mixed = layerView(report, { id: 'speed', sidecars: sidecarsOf({ 'slow desktop': slow, 'fast desktop': fast, 'two desktop': other }), link });
		expect(mixed.byPage.map((item) => item.apart)).toEqual([null, null, expect.stringMatching(/^The two sides do not compare: /)]);
		const view = layerView(report, { id: 'speed', sidecars: sidecarsOf({ 'slow desktop': slow, 'fast desktop': fast, 'two desktop': sidecar('production', '.two') }), link });
		expect(view.byPage.map((item) => [item.targetId, item.href, item.facts.environments])).toEqual([['slow', '#r-rep1/evidence/slow/desktop/lighthouse', 'same'], ['fast', '#r-rep1/evidence/fast/desktop/lighthouse', 'same'], ['two', '#r-rep1/evidence/two/desktop/lighthouse', 'two']]);
		expect(view.byPage[2].apart).toMatch(/^Two environments: no speed comparison\./);
		expect(view.byPage[2].view).toMatchObject({ word: 'unclassified', incomplete: 'incompatible' });
		expect(view.byCause.map((item) => [item.title, item.pages, item.elements])).toEqual([['Largest Contentful Paint (LCP)', 1, [{ selector: 'main > img', label: 'Hero' }]]]);
	});
});

describe('layer columns of the atlas (R10.85)', () => {
	it('says "not read yet" before the sidecars are read, and aggregates the viewports of a page after', () => {
		const before = layerColumns(CONTRAST);
		expect(before.columns.map((column) => [column.id, column.label, column.href, column.reading])).toEqual([['contrast', 'Contrast layer', '#layer/contrast', null]]);
		expect(before.cellsOf({ kind: 'page', targetId: 'home' })[0].view.word).toBe('not read yet');
		expect(before.notSelected).toEqual(['Speed layer', 'Machine readability layer', 'Site health layer']);
		const after = layerColumns(CONTRAST, { sidecars: { contrast: { status: 'ready', values: VALUES } } });
		const word = (targetId, kind = 'page') => after.cellsOf({ kind, targetId })[0];
		expect(word('home')).toEqual({ id: 'contrast', view: { kind: 'words', word: 'at least 3 below the limit' }, href: '#layer/contrast?page=home' });
		expect(word('shop').view.word).toBe('not computed (1 node)');
		expect(word('ok').view.word).toBe('0 below the limit');
		expect(word('card', 'component')).toMatchObject({ view: { word: '—' }, href: null });
		const mobile = layerColumns(CONTRAST, { viewportId: 'mobile', sidecars: { contrast: { status: 'ready', values: VALUES } } });
		expect(mobile.cellsOf({ kind: 'page', targetId: 'home' })[0].view.word).toBe('at least 1 below the limit');
		expect(mobile.cellsOf({ kind: 'page', targetId: 'shop' })[0].view.word).toBe('—');
	});
	it('uses the sidecars of the report that shows only', () => {
		const history = [{ reportId: 'rep1', report: CONTRAST }];
		const layers = (reportId) => ({ reportId, contrast: { status: 'ready', values: VALUES } });
		const word = (value) => testsView(history, {}, value).rows.find((item) => item.targetId === 'ok').layers[0].view.word;
		expect([word(null), word(layers('rep0')), word(layers('rep1'))]).toEqual(['not read yet', 'not read yet', '0 below the limit']);
		expect(testsView(history).notSelected).toContain('Speed layer');
	});
	it('says "not read" also when a worse state of the page hides it (R10.85)', () => {
		const speed = (state) => pairOf('lighthouse', state, { diff: { ...provenance(`diff/lighthouse/${state}.json`), changed: false } });
		const failed = { ...pairOf('lighthouse', 'failed'), diff: undefined };
		const report = { meta: {}, checks: {}, findings: [], runs: [], entries: [page('home', [row('desktop', { lighthouse: speed('complete') }), row('mobile', { lighthouse: failed })])] };
		const cell = layerColumns(report, { sidecars: { speed: { status: 'ready', values: new Map() } } }).cellsOf({ kind: 'page', targetId: 'home' })[0].view;
		expect(cell).toMatchObject({ kind: 'class', word: 'unclassified', incomplete: 'failed', note: 'not read' });
		expect(layerColumns(report).cellsOf({ kind: 'page', targetId: 'home' })[0].view.note).toBe('not read yet');
	});
	it('never shows an unread or an unknown result as good', () => {
		const cell = (extra) => ({ state: 'complete', violations: 0, lowestRatio: null, uncomputed: 0, omitted: 0, ...extra });
		const word = (extra, reading) => { const view = layerCellView('contrast', cell(extra), reading); return [view.word, view.note ?? null]; };
		expect(word({ omitted: 4 })).toEqual(['0 below the limit in the read nodes, 4 not read', null]);
		expect(word({ omitted: 4, uncomputed: 2 })).toEqual(['not computed (2 nodes), 4 not read', null]);
		expect(word({ state: 'not-read', violations: 3 })).toEqual(['not read', 'at least 3 below the limit']);
		expect(word({ state: 'not-read' }, 'loading')).toEqual(['reading', null]);
		expect(word({ state: 'not-recorded' })).toEqual(['not recorded', null]);
		expect(layerCellView('speed', { class: null, state: 'not-read', checks: [] })).toEqual({ kind: 'words', word: 'not read' });
		expect(layerCellView('speed', { class: 'unexplained', state: 'not-read', checks: [] }, null)).toMatchObject({ word: 'unexplained', incomplete: null, note: 'not read yet' });
		expect(layerCellView('health', { class: null, state: 'failed', checks: [] })).toMatchObject({ word: 'unclassified', incomplete: 'failed' });
	});
});

describe('scales (DESIGN.md, Measure bar and Ratio scale)', () => {
	it('places the range, the median and the budget on one line from 0', () => {
		expect(measureScale([{ min: 50, median: 75, max: 100 }, null], 200)).toEqual({ bars: [{ from: 25, width: 25, median: 37.5 }, null], budget: 100 });
		expect(measureScale([{ min: 0, median: 0, max: 0 }], null)).toEqual({ bars: [{ from: 0, width: 0, median: 0 }], budget: null });
	});
	it('places a ratio on a logarithmic line from 1 to 21', () => {
		expect([ratioAt(1), ratioAt(21), ratioAt(4.5), ratioAt(0.5)]).toEqual([0, 100, 49.4, 0]);
	});
	it('writes a value with the unit of its metric', () => {
		expect([formatMeasure('lcp_ms', 850.4), formatMeasure('lcp_ms', 999.6), formatMeasure('lcp_ms', 2410), formatMeasure('cls', 0.1), formatMeasure('total-byte-weight', 2048), formatMeasure('total-byte-weight', 3 * 1024 * 1024), formatMeasure('lcp_ms', null)])
			.toEqual(['850 ms', '1.00 s', '2.41 s', '0.100', '2.0 KiB', '3.00 MiB', 'unknown']);
	});
});
