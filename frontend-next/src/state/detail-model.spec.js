import { describe, expect, it } from 'vitest';
import { lineWindow } from '../../../src/artifacts/diff.js';
import { comparisonDetail } from '../../../src/artifacts/schema.js';
import { compareBehavior } from '../../../src/behavior/compare.js';
import { compareContentSnapshots } from '../../../src/content/compare.js';
import { METRICS, comparePerformance, performanceSettings, summarizeSamples } from '../../../src/perf/model.js';
import { contentRows, factRows, failureText, htmlWindow, missingChecks, rawReports, ruleRows, speedView, stateNote, statusView, stepRows, stepTime, traceCommands } from './detail-model.js';

const step = (id, state, more = {}) => ({ id, title: id, contract: 'menu', state, ...more });
const behavior = (a, b, more = {}) => {
	const side = (steps) => ({ settingsHash: 'x', version: '2', state: steps.some((item) => ['failed', 'incompatible'].includes(item.state)) ? 'failed' : 'complete', steps });
	const data = compareBehavior(side(a), side(b));
	return comparisonDetail('behavior', { ...data, changed: data.steps.some((item) => item.state !== 'same'), ...more });
};
const page = (more = {}) => ({ schemaVersion: 1, extractorVersion: '1.1.0', source: 'settled-dom', title: 'Example site', lang: 'en', text: 'Hello', headings: [{ level: 1, text: 'Hello' }], images: [], links: [], omitted: { headings: 0, images: 0, links: 0, text: false }, ...more });

describe('the state of the evidence (R10.27)', () => {
	it('says in words why a comparison is not a verdict', () => {
		expect(stateNote({ state: 'complete' })).toBe(null);
		expect(stateNote({ state: 'failed', diagnostic: 'A file is missing.' })).toBe('This evidence is not complete. A file is missing. Incomplete is not a verdict.');
		expect(stateNote({ state: 'incompatible' })).toBe('A and B cannot be compared. Incomplete is not a verdict.');
		expect(stateNote({ state: 'odd', diagnostic: {} })).toBe('The state of this evidence is unknown. Incomplete is not a verdict.');
	});
});

describe('recorded facts (PRODUCT.md: no raw JSON)', () => {
	it('names each fact and counts the ones it leaves out', () => {
		expect(factRows({ finalPath: '/a', list: [{ src: 'x' }, 2], none: [], empty: '', no: null, ok: false }).rows).toEqual([
			{ name: 'finalPath', value: '/a' }, { name: 'list › item 1 › src', value: 'x' }, { name: 'list › item 2', value: '2' }, { name: 'none', value: 'an empty list' }, { name: 'empty', value: 'an empty text' }, { name: 'no', value: 'no value' }, { name: 'ok', value: 'false' }]);
		expect(factRows(Array.from({ length: 203 }, () => 1))).toMatchObject({ omitted: 3 });
		const deep = JSON.parse(`${'['.repeat(5000)}1${']'.repeat(5000)}`);
		expect(factRows(deep).rows).toEqual([{ name: 'item 1 › item 1 › item 1', value: 'nested too deep to show' }]);
		expect(factRows()).toEqual({ rows: [], omitted: 0 });
		const [row] = contentRows(compareContentSnapshots(page({ lang: 'de' }), page({ lang: 'de' }), { checks: ['lang'], expectedLanguage: 'en' }));
		expect(row.b.findings[0].facts.rows.map((fact) => fact.value)).toEqual(expect.arrayContaining(['de', 'en']));
	});
});

describe('the step table (R10.32)', () => {
	it('shows what was expected and seen, the result and the time, and folds the equal steps', () => {
		const { open, same } = stepRows(behavior(
			[step('menu-1', 'complete', { result: { open: true }, ms: 120 }), step('menu-2', 'complete', { result: 1 })],
			[step('menu-1', 'complete', { result: { open: false }, ms: 1540 }), step('menu-2', 'complete', { result: 1 })],
		), 'complete');
		expect(open).toHaveLength(1);
		expect(open[0]).toMatchObject({ id: 'menu-1', contract: 'menu', word: 'different', a: { word: 'finished', text: 'open: true', ms: 120 }, b: { word: 'finished', text: 'open: false', ms: 1540 } });
		expect(same.map((row) => row.id)).toEqual(['menu-2']);
		expect([stepTime(120), stepTime(1540), stepTime(null), stepTime(0)]).toEqual(['120 ms', '1.5 s', 'not recorded', '0 ms']);
	});
	it('never shows two different values as the same text', () => {
		const pairs = [[[], ['x']], [null, []], [[], {}], ['', null], [{ e: null }, { e: [] }], [{ n: 1 }, { n: '1' }], [{ a: '' }, { a: 'an empty text' }], [true, 'true'], [{}, { a: {} }],
			[{ menuOpen: true }, { menu: { open: true } }], [{ 'a › b': 1 }, { a: { b: 1 } }], [{ a: [1] }, { a: { 'item 1': 1 } }], [{ a: 'x; b: y' }, { a: 'x', b: 'y' }], ['true', 'true (text)']];
		for (const [a, b] of pairs) {
			const row = stepRows(behavior([step('x', 'complete', { result: a })], [step('x', 'complete', { result: b })]), 'complete').open[0];
			expect(row.a.text, JSON.stringify([a, b])).not.toBe(row.b.text);
		}
		expect(stepRows(behavior([step('x', 'complete', { result: [] })], [step('x', 'complete', { result: ['x'] })]), 'complete').open[0].a.text).toBe('an empty list');
		expect(stepRows(behavior([step('x', 'complete', { result: null })], [step('x', 'complete')]), 'complete').same[0].a).toMatchObject({ text: 'No value recorded.', recorded: { rows: [] } });
	});
	it('says why a step did not finish, and keeps the message of the tool', () => {
		const failure = { cause: 'intercepted', covering: '<div class="cookie-bar">' };
		const { open } = stepRows(behavior([step('menu-1', 'complete')], [step('menu-1', 'failed', { failure, error: 'TimeoutError' })]), 'failed');
		expect(open[0].word).toBe('did not finish');
		expect(open[0].a.text).toBe('No value recorded.');
		expect(open[0].b).toMatchObject({ word: 'did not finish', text: 'Another element covered the element of the step: <div class="cookie-bar">.', error: 'TimeoutError' });
		expect(failureText({ cause: 'timeout', target: { top: 'div.bar', inside: false } })).toBe('The time ran out before the action ended. At the centre of the element of the step the page had div.bar.');
		expect(failureText({ cause: 'other' })).toBe(null);
		const plain = stepRows(behavior([step('menu-1', 'skipped', { reason: 'No menu.' })], [step('menu-1', 'failed', { error: 'Boom' })]), 'failed').open[0];
		expect([plain.a.word, plain.a.text, plain.b.text, plain.b.error]).toEqual(['skipped', 'No menu.', 'Boom', null]);
		// Without a known cause the recorded error is the reason, and the sentence about the page follows it (R10.32).
		const other = stepRows(behavior([step('menu-1', 'complete')], [step('menu-1', 'failed', { error: 'Error: 3 items, expected 5', failure: { cause: 'other', target: { box: { x: 0, y: 0, width: 9, height: 9 }, top: 'div.bar', inside: false } } })]), 'failed').open[0];
		expect(other.b).toMatchObject({ text: 'Error: 3 items, expected 5', error: 'At the centre of the element of the step the page had div.bar.' });
		const none = stepRows(behavior([step('menu-1', 'complete')], [step('menu-1', 'failed', { error: '', failure: { cause: 'other', target: { box: { x: 0, y: 0, width: 9, height: 9 }, top: 'div.bar', inside: false } } })]), 'failed').open[0];
		expect(none.b).toMatchObject({ text: 'The run recorded no reason.', error: 'At the centre of the element of the step the page had div.bar.' });
	});
	it('keeps the whole value and the events of a step', () => {
		const long = 'x'.repeat(400);
		const { open } = stepRows(behavior([step('menu-1', 'complete', { result: long })], [step('menu-1', 'complete', { result: 'y', evidence: { console: [{ text: 'Boom' }] } })]), 'complete');
		expect(open[0].a.text).toHaveLength(301);
		expect(open[0].alike).toBe(false);
		expect(stepRows(behavior([step('x', 'complete', { result: `${long}a` })], [step('x', 'complete', { result: `${long}b` })]), 'complete').open[0].alike).toBe(true);
		const [spaces] = stepRows(behavior([step('x', 'complete', { result: 'a  b' })], [step('x', 'complete', { result: 'a b' })]), 'complete').open;
		expect([spaces.a.text, spaces.b.text, spaces.alike, spaces.spaces]).toEqual(['a  b', 'a b', false, true]);
		expect(open[0].a.recorded.rows).toEqual([{ name: 'result', value: long }]);
		expect(open[0].b.recorded.rows).toEqual([{ name: 'result', value: 'y' }, { name: 'console › item 1 › text', value: 'Boom' }]);
	});
	it('never says that a missing step is absent, and names the side', () => {
		const { open } = stepRows(behavior([step('menu-1', 'complete')], []), 'complete');
		expect(open[0]).toMatchObject({ word: 'missing on B', b: { word: 'missing', text: 'Step evidence is missing on this side.' } });
		// The shape of `compare-artifact.js` when the file of A cannot be read.
		const unread = stepRows({ state: 'failed', steps: [{ id: 'menu-1', title: 'menu-1', state: 'failed', resultA: null, resultB: step('menu-1', 'complete') }] }, 'failed').open[0];
		expect([unread.word, unread.b.word]).toEqual(['missing on A', 'finished']);
	});
	it('keeps a step that both sides skipped apart from the equal steps (R7.7)', () => {
		const skip = step('dialog', 'skipped', { reason: 'No contract marker on this target.' });
		const { open, skipped, same } = stepRows(behavior([step('menu-1', 'complete'), skip], [step('menu-1', 'complete'), skip]), 'complete');
		expect([open.length, skipped.map((row) => row.id), same.map((row) => row.id)]).toEqual([0, ['dialog'], ['menu-1']]);
		expect(skipped[0].b.text).toBe('No contract marker on this target.');
		expect(stepRows(behavior([step('x', 'complete')], [step('x', 'skipped', { reason: 'A prior step timed out.' })]), 'failed').open[0].word).toBe('skipped on B');
		expect(stepRows(behavior([step('x', 'incompatible', { reason: 'Old library.' })], [step('x', 'complete')]), 'failed').open[0].word).toBe('cannot run');
	});
	it('compares nothing when the runs are incompatible', () => {
		const data = behavior([step('menu-1', 'complete')], [step('menu-1', 'complete')]);
		const { open, same } = stepRows(data, 'incompatible');
		expect([open.map((row) => row.word), same]).toEqual([['not compared'], []]);
	});
	it('gives a trace command only for a plain relative path', () => {
		expect(traceCommands({ traceA: 'runs/a/trace.zip', traceB: null })).toEqual([{ side: 'a', text: 'npx playwright show-trace runs/a/trace.zip' }]);
		for (const path of ['../trace.zip', '/trace.zip', 'a;rm.zip', '-x.zip', 'a b.zip']) expect(traceCommands({ traceA: path, traceB: undefined })).toEqual([]);
	});
});

describe('content (R7.1)', () => {
	it('puts the checks with a finding on B first and shows the lines of one side', () => {
		const data = compareContentSnapshots(page({ text: 'Old' }), page({ text: 'New\nMore' }), { checks: ['heading-outline', 'text-difference'] });
		const rows = contentRows(comparisonDetail('content', JSON.parse(JSON.stringify(data))));
		expect(rows.map((row) => row.id)).toEqual(['text-difference', 'heading-outline']);
		expect([rows[0].a.word, rows[0].b.word, rows[1].a.word, rows[1].b.word]).toEqual(['the reference', '1 finding', 'no finding', 'no finding']);
		expect(rows[0].b.findings[0].lists).toEqual([{ side: 'A', lines: ['Old'], omitted: 0 }, { side: 'B', lines: ['New', 'More'], omitted: 0 }]);
	});
	it('never reads an incomplete check as a pass', () => {
		const cutText = page({ omitted: { headings: 2, images: 0, links: 0, text: false } });
		const [row] = contentRows(compareContentSnapshots(cutText, cutText, { checks: ['heading-outline'] }));
		expect(row.b).toMatchObject({ word: 'incomplete', incomplete: true });
		expect(row.quiet).toBe(false);
	});
	it('names the state of an artifact that is not complete next to its checks, never "no finding" (R8.6)', () => {
		const data = compareContentSnapshots(page({ text: 'Old' }), page({ text: 'New' }), { checks: ['heading-outline', 'text-difference'] });
		const rows = contentRows(data, 'missing');
		expect(rows.map((row) => [row.id, row.a.word, row.b.word, row.quiet])).toEqual([['text-difference', 'the reference', '1 finding · missing', false], ['heading-outline', 'missing', 'missing', false]]);
		expect(contentRows(data, 'complete').map((row) => row.quiet)).toEqual([false, true]);
	});
});

describe('the selected content checks (R9.10)', () => {
	const data = compareContentSnapshots(page(), page(), { checks: ['heading-outline'] });
	it('names a selected check without an outcome, and claims nothing without a scope', () => {
		const report = { checks: { lang: { title: 'Page language' } } };
		expect(missingChecks(report, { scope: { checks: ['heading-outline', 'lang', 'toString'] } }, data)).toEqual([{ id: 'lang', title: 'Page language' }, { id: 'toString', title: 'toString' }]);
		expect(missingChecks(report, { scope: { checks: ['heading-outline'] } }, data)).toEqual([]);
		expect(missingChecks(report, {}, data)).toBe(null);
	});
});

describe('HTTP (R6.13)', () => {
	const side = (more = {}) => ({ statusCode: 200, finalPath: '/', redirects: [], assets: { requests: 10, failed: 0, httpErrors: 0 }, ...more });
	it('names the facts that differ, and never the request counts', () => {
		const view = statusView({ a: side(), b: side({ statusCode: 404, assets: { requests: 12, failed: 1, httpErrors: 1 } }) });
		expect(view.sentence).toBe('A and B differ in the status code.');
		expect(view.errors).toEqual(['B']);
		expect(view.rows.filter((row) => row.differs).map((row) => row.key)).toEqual(['statusCode']);
		expect(view.counts.map((row) => row.differs)).toEqual([false, false, false]);
		expect(view.rows.map((row) => row.key)).not.toContain('finalOrigin');
	});
	it('shows another final origin of one side', () => {
		const view = statusView({ a: side(), b: side({ finalOrigin: 'https://login.example-site.test', redirects: ['/a', '/b'] }) });
		expect(view.rows.find((row) => row.key === 'finalOrigin')).toMatchObject({ a: ['no'], b: ['https://login.example-site.test'], differs: false });
		expect(view.rows.find((row) => row.key === 'redirects')).toMatchObject({ a: ['no redirect'], b: ['/a', '/b'], differs: true });
	});
});

describe('HTML (R6.2, R8.4)', () => {
	it('gives the window of the normalized and of the raw text', () => {
		const data = { changed: false, ...lineWindow('a', 'a'), rawWindow: { changed: true, ...lineWindow('a\nb', 'a\nc\nd') } };
		expect(htmlWindow(data, false)).toMatchObject({ lines: [], empty: 'No changed line.', omitted: 0 });
		expect(htmlWindow(data, true)).toMatchObject({ summary: 'The changed part has 1 line of A and 2 lines of B' });
		expect(htmlWindow({ ...data, rawWindow: undefined }, true)).toBe(null);
		// Lines that look the same get a note, also when only the line ending differs.
		expect(htmlWindow({ changed: true, ...lineWindow('<a>\r\n<b>', '<a>\n<b>') }, false).spaces).toBe(true);
		expect(htmlWindow(data, true).spaces).toBe(false);
	});
	it('lists the rules in scope, the used ones first', () => {
		const rule = (text, targets) => ({ text, evidence: 'Seen in both responses.', applies: { artifacts: ['html'], targets } });
		const report = { pair: { kind: 'update' }, rules: { build: rule('Build ID', ['home']), nonce: rule('Nonce', ['home']), other: rule('Other', ['about']) } };
		const rows = ruleRows(report, 'home', { diff: { firedRuleIds: ['nonce'] } }, { normalization: { fired: [{ id: 'nonce', occurrences: 2 }] } });
		expect(rows.map(({ id, fired, uses }) => [id, fired, uses])).toEqual([['nonce', true, 2], ['build', false, null]]);
		const refused = ruleRows(report, 'home', null, { normalization: { fired: [], diagnostics: [{ id: 'nonce', reason: 'Counts differ.' }, { id: 'rules', reason: 'Too many.' }] } });
		expect(refused.map(({ id, reason }) => [id, reason])).toEqual([['nonce', 'Counts differ.'], ['build', null], ['rules', 'Too many.']]);
		const long = ruleRows({ ...report, rules: { build: { ...rule('Build ID', ['home']), evidence: 'x'.repeat(900) } } }, 'home', null, null);
		expect(long[0].evidence).toHaveLength(900);
		expect(ruleRows({ rules: null }, 'home', null, null)).toEqual([]);
	});
});

describe('Speed (R10.34, R6.9, R6.10)', () => {
	const settings = performanceSettings();
	const measured = (samples, more = {}) => ({ state: 'captured', settingsHash: `sha256:${'a'.repeat(64)}`, version: '13.6.0', browserVersion: '1', suspect: false, settings, metrics: summarizeSamples(samples.map((value) => Object.fromEntries(Object.keys(METRICS).map((metric) => [metric, value]))), 3), ...more });
	const view = (a, b, options = {}, more = {}) => speedView(comparisonDetail('lighthouse', { ...comparePerformance(a, b, { environmentA: 'local', environmentB: 'local', ...options }), a: { settings: a.settings, metrics: a.metrics, suspect: a.suspect }, b: { settings: b.settings, metrics: b.metrics, suspect: b.suspect }, ...more }));
	const lcp = (value) => value.metrics.find((row) => row.measure.metric === 'lcp_ms');
	it('names a change only when it is larger than the noise', () => {
		const slow = view(measured([1000, 1100, 1200]), measured([2000, 2100, 2200]), { budgets: { lcp_ms: 1500 } });
		expect(slow.apart).toBe(null);
		expect(lcp(slow)).toMatchObject({ word: 'worse on B', over: true, measure: { budget: 1500, a: { median: 1100, min: 1000, max: 1200 } } });
		expect(lcp(slow).change).toMatch(/^\+.+, noise .+/);
		expect(slow.settings[0].text).toBe('3 measured runs · one warm-up run not counted · desktop · simulated throttling');
		expect(lcp(slow).samples).toHaveLength(2);
		expect(lcp(view(measured([2000, 2100, 2200]), measured([1000, 1100, 1200])))).toMatchObject({ word: 'better on B', change: expect.stringMatching(/^−/), over: false });
		expect(lcp(view(measured([1000, 1100, 1200]), measured([1050, 1150, 1250])))).toMatchObject({ word: 'within the noise' });
	});
	it('shows no change between two environments or under load, and says why', () => {
		const [a, b] = [measured([1000, 1100, 1200]), measured([2000, 2100, 2200])];
		const two = view(a, b, { environmentB: 'production' });
		expect(two.apart).toBe('Two environments: no speed comparison.');
		expect(two.metrics.every((row) => row.word === null && row.change === null && !row.over)).toBe(true);
		expect(lcp(two).measure.b.median).toBe(2100);
		const load = view(a, { ...b, suspect: true });
		expect(load.apart).toBe('No speed comparison: Machine load makes the measurement suspect.');
		expect(load.settings[1].text).toContain('the machine was under load');
	});
	it('lists the blocked requests, the weight and the LCP element of a side that has them', () => {
		const [a, b] = [measured([1000, 1100, 1200]), measured([1000, 1100, 1200])];
		const plain = view(a, b);
		expect([plain.blocked, plain.weight, plain.elements]).toEqual([[], null, []]);
		expect(plain.missing).toEqual([expect.stringMatching(/not in this report.*D10/)]);
		const full = view(a, b, {}, {
			b: { settings, metrics: b.metrics, suspect: false, blocked: [{ resourceType: 'script', origin: 'https://cdn.example.com', count: 2 }], blockedOmitted: 4 },
			facts: { a: null, b: { weight: { median: 5000, min: 4000, max: 6000, samples: 1 }, lcpElement: { selector: 'main > img', label: '', samples: 3, agree: true } } },
		});
		expect(full.blocked).toEqual([{ side: 'b', groups: [{ resourceType: 'script', origin: 'https://cdn.example.com', count: 2 }], omitted: 4 }]);
		expect(full.missing).toEqual(['Page weight of A: not measured.', 'LCP element of A: not measured.']);
		expect(full.weight).toMatchObject({ a: null, b: { median: 5000 } });
		expect(full.weightRuns).toEqual(['Weight of B: from 1 of 3 runs.']);
		expect(full.elements).toEqual([expect.objectContaining({ side: 'b', runs: null })]);
	});
	it('links only the raw reports whose link is safe', () => {
		const rows = rawReports({ a: { reports: [{ html: { src: 'x.html' }, json: { src: 'bad' } }, null] }, b: { reports: 'x' } }, (src) => (src === 'x.html' ? '/x.html' : null));
		expect(rows).toEqual([{ key: 'a0', side: 'a', name: 'A run 1', file: 'lighthouse-a-1', html: '/x.html', json: null }]);
	});
});
