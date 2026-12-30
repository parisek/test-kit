import { describe, expect, it } from 'vitest';
import { cellResults, cellStrip, openChecks, tabWord, whereView } from './cell-model.js';
import { evidenceHref, runItems } from './decide-model.js';
import { itemKey } from './exceptions-model.js';
import { typeCell } from '../../../src/report/atlas.js';
import { evidenceHref as componentHref } from './component-model.js';
import { parseRoute } from './route.js';
import { cellHref } from './tests-model.js';
import { checkRow, checksElsewhere, resolveItem } from './evidence-model.js';

const shot = (state = 'complete') => ({ state, scope: { checks: [] }, diff: {} });
const a11y = (state = 'complete') => ({ state, scope: { checks: ['heading'] }, result: { checks: 1 } });
const cell = (id, artifacts, more = {}) => ({ id, state: 'complete', artifacts, ...more });
const page = (id, viewports, more = {}) => ({ id, kind: 'page', title: id.toUpperCase(), path: `/${id}`, viewports, ...more });
const finding = (id, targetId, viewportId, artifact, checkId) => ({ id, targetId, ...(viewportId ? { viewportId } : {}), artifact, ...(checkId ? { checkId } : {}) });
const reportOf = (entries, findings) => ({
	meta: { viewports: [{ id: 'desktop', width: 1440 }, { id: 'mobile', width: 390 }] }, causes: [], runs: [], entries, findings,
	checks: { heading: { basis: 'absolute', layer: 'package', title: 'Heading outline' } },
});
const place = (report, route) => resolveItem(report, route);

describe('Results of a cell (R10.30, R10.40)', () => {
	const report = reportOf([page('home', [cell('desktop', { screenshot: shot(), html: shot(), console: a11y() }), cell('mobile', { screenshot: shot(), console: a11y() })], { artifacts: { lint: { state: 'complete', scope: { checks: ['tidy'] }, result: { checks: 1 } } } })], [
		finding('s1', 'home', 'desktop', 'screenshot'), finding('h1', 'home', 'desktop', 'html'), finding('a1', 'home', 'desktop', 'console', 'heading'), finding('l1', 'home', null, 'lint', 'tidy'),
	]);
	const items = runItems(report);
	const rows = (route) => {
		const result = cellResults(report, place(report, route), items, route);
		return [result.rows.map((row) => `${row.label} ${row.word} ${row.decide}`), result.start];
	};
	it('holds the type in view and each result to decide that has no tab', () => {
		expect(rows({ targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' })).toEqual([['Visual unexplained true', 'Console unexplained true', 'Lint · whole item unexplained true'], 0]);
		expect(rows({ targetId: 'home', viewportId: 'desktop', artifact: 'html' })[0][0]).toBe('HTML unexplained true');
	});
	it('opens the scope of the linked finding, and a result to decide when the link names no type', () => {
		expect(rows({ targetId: 'home', viewportId: 'desktop', findingId: 'a1' })[1]).toBe(1);
		expect(rows({ targetId: 'home', viewportId: 'mobile' })).toEqual([['Visual match false', 'Lint · whole item unexplained true', 'Console match false'], 1]);
		expect(rows({ targetId: 'home', viewportId: 'mobile', artifact: 'screenshot' })[1], 'a link that names the type opens it').toBe(0);
	});
	it('names the state of a type that is not complete, and holds no result for a cell without evidence', () => {
		const failed = reportOf([page('home', [cell('desktop', { screenshot: shot('failed') }), cell('mobile', {})])], []);
		const at = (viewportId) => cellResults(failed, place(failed, { targetId: 'home', viewportId }), runItems(failed)).rows;
		expect(at('desktop')).toMatchObject([{ word: 'capture failed', decide: false }]);
		expect(at('mobile')).toEqual([]);
		// R8.12: a finding of a result that is not complete gives it no class, and still needs a decision.
		const missing = reportOf([page('home', [cell('desktop', { screenshot: shot() })], { artifacts: { lint: { state: 'missing', diagnostic: 'No lint.' } } })], [{ id: 'l1', targetId: 'home', artifact: 'lint', checkId: 'tidy', severity: 'warning', message: 'No label' }]);
		expect(cellResults(missing, place(missing, { targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' }), runItems(missing)).rows[1]).toMatchObject({ artifact: 'lint', cls: null, word: 'missing · 1 finding to decide', decide: true });
		// Only an unexplained finding waits for a decision.
		const HASH = `sha256:${'b'.repeat(64)}`;
		const mixed = { ...missing, checks: { tidy: { basis: 'absolute', layer: 'package', title: 'Tidy' } }, findings: [...missing.findings, { ...missing.findings[0], id: 'l2', evidenceFingerprint: HASH }], allowlist: [{ checkId: 'tidy', targetId: 'home', fingerprint: HASH, reason: 'Known.', owner: 'team', status: 'active' }] };
		expect(cellResults(mixed, place(mixed, { targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' }), runItems(mixed)).rows[1].word).toBe('missing · 1 finding to decide, 1 explained');
		// The strip names the state of a scope that holds only findings, never "not in this run".
		expect(cellStrip([{ reportId: 'r1', report: { ...missing, entries: [{ ...missing.entries[0], artifacts: {} }] } }], 'r1', { ...missing, entries: [{ ...missing.entries[0], artifacts: {} }] }, { targetId: 'home', viewportId: null, artifact: 'lint', decide: true }).marks[0]).toMatchObject({ mark: 'class', word: 'missing' });
	});
	it('opens the result that a link names: each item to decide opens itself (R10.26, R10.40)', () => {
		// The html finding has no index in the cell, and its type has a value in the hash.
		const loose = reportOf([page('home', [cell('desktop', { screenshot: shot(), console: a11y() })], { artifacts: { lint: { state: 'complete', scope: { checks: ['tidy'] }, result: { checks: 1 } } } })], [
			finding('a1', 'home', 'desktop', 'console', 'heading'), finding('h1', 'home', 'desktop', 'html'), finding('l1', 'home', null, 'lint', 'tidy')]);
		for (const each of [report, loose]) {
			const all = runItems(each);
			for (const item of all.toDecide) {
				const link = parseRoute(evidenceHref(item, 'r1', { report: each }));
				const { rows: list, start } = cellResults(each, place(each, link), all, link);
				expect(list[start].key).toBe(itemKey(item));
			}
		}
	});
	it('lists a finding at a viewport without a cell (R10.40), and names only a finding that its link selects (R10.14)', () => {
		const odd = reportOf([page('home', [cell('desktop', { screenshot: shot(), console: a11y() }), cell('mobile', { console: a11y() })])], [
			finding('dup', 'home', 'desktop', 'screenshot'), finding('dup', 'home', 'desktop', 'console', 'heading'), finding('dup', 'home', 'mobile', 'console', 'heading'),
			finding('t1', 'home', 'tablet', 'content'), finding('t2', 'home', 'tablet', 'console', 'heading')]);
		const all = runItems(odd);
		expect(all.toDecide).toHaveLength(5);
		for (const item of all.toDecide) {
			const link = parseRoute(evidenceHref(item, 'r1', { report: odd }));
			const at = place(odd, link);
			if (item.artifact === 'console' && item.viewportId !== 'tablet') {
				// The first finding with the ID is the screenshot: the link stays at the viewport of the item.
				expect([link.findingId ?? null, at.viewportId, at.notices]).toEqual([null, item.viewportId, []]);
				continue;
			}
			const { rows: list, start } = cellResults(odd, at, all, link);
			expect(list[start].key).toBe(itemKey(item));
		}
		expect(place(odd, { targetId: 'home', viewportId: 'mobile', findingId: 'dup' }), 'the first finding wins, with a notice').toMatchObject({ viewportId: 'desktop', notices: ['findingPlace'] });
	});
	it('says "explained (standing)" on the tab only when a standing record explains the whole result (R9.15)', () => {
		const entry = { id: 's1', kind: 'update', sideA: 'local', sideB: 'stage', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', maxRatio: 4, cause: 'fluid-type', reason: 'Decided', ref: 'ADR 7', owner: 'team', status: 'active', ratio: 3.1 };
		const word = (standing) => {
			const found = { ...reportOf([page('home', [cell('desktop', { screenshot: { state: 'complete', diff: { ratio: 3.1, changed: true, size: { a: { width: 100, height: 200 }, b: { width: 100, height: 200 } } } } })])], [finding('s1', 'home', 'desktop', 'screenshot')]),
				schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, runs: [{ id: 'a', side: 'local' }, { id: 'b', side: 'stage' }], standing };
			return tabWord(found, { explained: [{ targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', findings: found.findings }] }, { target: { id: 'home' }, viewportId: 'desktop' }, { id: 'screenshot', cls: 'explained', word: 'explained' });
		};
		expect(word([entry])).toEqual({ word: 'explained (standing)', count: '1' });
		expect(word([])).toEqual({ word: 'explained', count: null });
	});
	it('counts on a tab the findings that give its class (DESIGN.md)', () => {
		const at = { target: { id: 'home' }, viewportId: 'desktop' };
		const two = { ...report, findings: [finding('x1', 'home', 'desktop', 'html'), finding('x2', 'home', 'desktop', 'html'), finding('x3', 'home', 'mobile', 'html')] };
		const word = (cls, name = cls) => tabWord(two, { explained: [] }, at, { id: 'html', cls, word: name });
		expect(word('unexplained')).toEqual({ word: 'unexplained', count: '2' });
		expect(word(null, 'capture failed')).toEqual({ word: 'capture failed', count: '2 findings' });
		expect(tabWord({ ...two, findings: [] }, { explained: [] }, at, { id: 'html', cls: 'match', word: 'match' })).toEqual({ word: 'match', count: null });
	});

	it('puts the accessibility result in focus from each screen that links it (R10.26, R10.63)', () => {
		const both = reportOf([page('home', [cell('desktop', { screenshot: shot(), a11y: a11y() })])], [finding('a1', 'home', 'desktop', 'a11y', 'heading')]);
		const all = runItems(both);
		const links = [
			evidenceHref(all.toDecide[0], 'r1', { report: both }),
			cellHref('r1', both, both.entries[0], 'a11y', typeCell(both, both.entries[0], 'a11y')),
			componentHref('r1', both.entries[0], 'a11y'),
			'#r-r1/evidence/home/desktop//a1',
		];
		for (const href of links) {
			const link = parseRoute(href);
			const { rows, start } = cellResults(both, place(both, link), all, link);
			expect([href, rows[start].label, rows[start].decide]).toEqual([href, 'Accessibility', true]);
		}
	});
	it('puts the screenshot in focus on the Design tab of a design pair without parts, and keeps a layout finding listed (R10.35)', () => {
		const pair = { ...reportOf([page('home', [cell('desktop', { html: shot(), screenshot: shot() })])], [finding('p1', 'home', 'desktop', 'layout')]),
			pair: { aRunId: 'a', bRunId: 'b' }, runs: [{ id: 'a', side: 'figma', settings: { sides: { figma: { kind: 'design' } } } }, { id: 'b', side: 'site', settings: { sides: { site: {} } } }] };
		const link = parseRoute('#r-r1/evidence/home/desktop/layout');
		const at = place(pair, link);
		expect([at.artifact, at.notices]).toEqual(['layout', []]);
		const { rows } = cellResults(pair, at, runItems(pair), link);
		expect(rows.map((row) => row.artifact)).toEqual(['screenshot', 'layout']);
		expect(checksElsewhere(pair, 'home', 'mobile')).toMatchObject({ count: 1 });
	});
	it('names at most 10 other viewports', () => {
		const many = { findings: Array.from({ length: 12 }, (_, i) => finding(`f${i}`, 'home', `v${i}`, 'console')) };
		expect(checksElsewhere(many, 'home', 'desktop')).toMatchObject({ count: 12, omitted: 2 });
	});
	it('names the findings of the check list at other viewports', () => {
		const more = { ...report, findings: [...report.findings, finding('a2', 'home', 'mobile', 'console', 'heading')] };
		expect(checksElsewhere(more, 'home', 'desktop')).toEqual({ count: 1, viewports: ['mobile'], omitted: 0 });
		expect(checksElsewhere(report, 'home', 'desktop')).toBeNull();
	});
	it('calls a finding of an oracle target "oracle" (R11.6)', () => {
		const oracle = { ...report, entries: [{ ...report.entries[0], judge: 'oracle' }] };
		expect(checkRow(oracle, oracle.findings[2], 0)).toMatchObject({ word: 'oracle', status: 'oracle' });
		expect(checkRow(report, report.findings[2], 0)).toMatchObject({ word: 'unexplained', status: 'unexplained' });
	});
});

describe('Run strip of a result (R10.66)', () => {
	const make = (state, findings = []) => reportOf([page('home', [cell('desktop', { screenshot: shot(state) })])], findings);
	const open = [finding('s1', 'home', 'desktop', 'screenshot')];
	const item = { targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' };
	const history = [{ reportId: 'r4', report: make('complete', open) }, { reportId: 'r3', gap: true }, { reportId: 'r2', report: make('failed') }, { reportId: 'r1', report: reportOf([], []) }];
	it('marks each report, oldest at the left, and names a state instead of a class', () => {
		const strip = cellStrip(history, 'r4', history[0].report, item);
		expect(strip.marks.map((mark) => [mark.mark, mark.word, mark.current])).toEqual([['absent', 'not in this run', false], ['class', 'capture failed', false], ['gap', 'not read', false], ['class', 'unexplained', true]]);
		expect(strip.marks.map((mark) => mark.href)).toEqual([null, '#r-r2/evidence/home/desktop/screenshot', null, '#r-r4/evidence/home/desktop/screenshot']);
		expect(strip.sentence).toBe('not in this run × 1, then capture failed × 1, then not read × 1, then unexplained in this run (last mark)');
		expect(strip.note).toBeNull();
	});
	it('names the state of an artifact that is not complete, never a class of its findings (R8.12), and links that result', () => {
		const scan = { targetId: 'home', viewportId: 'desktop', artifact: 'console' };
		const found = [finding('a1', 'home', 'desktop', 'console', 'heading')];
		const failed = reportOf([page('home', [cell('desktop', { console: a11y('failed') })])], found);
		const loose = reportOf([page('home', [cell('desktop', { screenshot: shot() })])], found);
		const strip = cellStrip([{ reportId: 'r2', report: loose }, { reportId: 'r1', report: failed }], 'r2', loose, scan);
		expect(strip.marks.map((mark) => mark.word)).toEqual(['capture failed', 'missing']);
		expect(strip.marks[0].href).toMatch(/\/a1$/);
		// R10.66: a report that the history did not read is a gap, also the shown one.
		expect(cellStrip([{ reportId: 'r1', report: null }], 'r1', failed, { ...scan, decide: true })).toMatchObject({ marks: [{ mark: 'gap', word: 'not read', href: null, current: true }], note: null });
		expect(cellStrip([{ reportId: 'r1', report: failed }], 'r1', failed, { ...scan, decide: true }).note).toMatch(/not complete, so its mark names no class/);
		expect(cellStrip([{ reportId: 'r1', report: failed }], 'r1', failed, { ...scan, decide: false }).note, 'nothing to decide').toBeNull();
		expect(cellStrip([{ reportId: 'r1', report: failed }], 'old', failed, { ...scan, decide: true }).note).toBe('This report is not one of these runs.');
	});
	it('reads the shown report from the page and places it when it is not the newest', () => {
		const strip = cellStrip(history, 'r2', make('complete'), item);
		expect(strip.marks[1]).toMatchObject({ word: 'match', current: true });
		expect(strip.sentence).toMatch(/unexplained in the newest run \(last mark\)$/);
		expect(strip.note).toBe('This report is mark 2 of 4.');
		expect(cellStrip(history, 'old', make('complete'), item).note).toBe('This report is not one of these runs.');
	});
});

describe('Where a check fails (R10.33)', () => {
	const report = reportOf([
		page('about', [cell('desktop', { console: a11y() }), cell('mobile', { console: a11y('failed') })]),
		page('blog', [cell('desktop', { console: a11y() }), cell('mobile', { console: a11y() })]),
		page('home', [cell('desktop', { console: a11y() })]),
		page('judged', [cell('desktop', { console: a11y() })], { judge: 'oracle' }),
	], [finding('b1', 'blog', 'desktop', 'console', 'heading'), finding('b2', 'blog', 'mobile', 'console', 'heading'), finding('h1', 'home', 'desktop', 'console', 'heading'), finding('h2', 'home', 'desktop', 'console', 'heading')]);
	it('lists each open check of a result once', () => {
		expect(openChecks(report, { findings: report.findings.slice(2) })).toEqual([{ check: 'heading', name: 'Heading outline', findings: 2 }]);
	});
	it('gives the shown item first, then the items with the most failing cells, with a word for each cell', () => {
		const view = whereView(report, 'heading', { targetId: 'home', reportId: 'r1' });
		expect(view.columns).toEqual(['desktop', 'mobile']);
		expect(view.rows.map((row) => [row.targetId, row.current, row.cells.map((at) => at?.word ?? null)])).toEqual([
			['home', true, ['unexplained', null]], ['blog', false, ['unexplained', 'unexplained']], ['about', false, ['match', 'capture failed']], ['judged', false, ['oracle', null]],
		]);
		expect(view.rows[1].cells[1].href).toBe('#r-r1/evidence/blog/mobile//b2');
		expect(view.counts).toEqual({ failing: 3, explained: 0, matching: 1, unmeasured: 2 });
		expect(view.sentence).toBe('Fails in 3 of 4 cells that fail or match');
	});
	it('puts the shown item first only while one of its cells fails', () => {
		const order = (targetId) => whereView(report, 'heading', { targetId, reportId: 'r1' }).rows.map((row) => row.targetId);
		expect(order('about')).toEqual(['blog', 'home', 'about', 'judged']);
		expect(order('elsewhere')).toEqual(['blog', 'home', 'about', 'judged']);
	});
	it('counts a failure outside the measured cells, as Exceptions does (R10.44 rule 2)', () => {
		const failed = reportOf([page('home', [cell('desktop', { console: a11y('failed') })])], [finding('a1', 'home', 'desktop', 'console', 'heading')]);
		expect(whereView(failed, 'heading', { targetId: 'home', reportId: 'r1', toDecide: runItems(failed).toDecide }).outside).toBe(1);
		expect(whereView(report, 'heading', { targetId: 'home', reportId: 'r1', toDecide: runItems(report).toDecide }).outside).toBe(0);
	});
	it('lists each finding outside the measured cells with its place, state and link (R10.44 rule 6)', () => {
		const failed = reportOf([page('home', [cell('desktop', { console: a11y('failed') }), cell('mobile', { console: a11y() })])], [finding('a1', 'home', 'desktop', 'console', 'heading'), finding('a2', 'home', 'desktop', 'console', 'heading'), finding('a3', 'home', 'mobile', 'console', 'heading')]);
		failed.findings[0].message = 'No h1.';
		const view = whereView(failed, 'heading', { targetId: 'home', reportId: 'r1', toDecide: runItems(failed).toDecide });
		expect(view.counts).toMatchObject({ failing: 1, unmeasured: 1 });
		expect(view.loose.map((row) => [row.place, row.state, row.href])).toEqual([['desktop · Console', 'capture failed', '#r-r1/evidence/home/desktop//a1'], ['desktop · Console', 'capture failed', '#r-r1/evidence/home/desktop//a2']]);
		expect(view.loose.map((row) => row.message)).toEqual(['No h1.', null]);
	});
	it('counts the failing cells that are new, changed, or without a known change (R10.44 rule 5)', () => {
		const item = (status, targetId, viewportId) => ({ status, targetId, viewportId, artifact: 'console' });
		const change = (delta) => whereView({ ...report, delta }, 'heading', { targetId: 'home', reportId: 'r1' }).change;
		expect(change(undefined)).toBeNull();
		expect(change({ state: 'incompatible' })).toBeNull();
		expect(change({ state: 'complete', items: [item('new', 'home', 'desktop'), item('changed', 'blog', 'desktop')] })).toBe('1 new · 1 changed · 1 with no known change');
		expect(change({ state: 'complete', items: [item('open', 'home', 'desktop'), item('open', 'blog', 'desktop'), item('unmeasured', 'blog', 'mobile')] })).toBe('1 with no known change');
		expect(change({ state: 'complete', items: [item('open', 'home', 'desktop'), item('open', 'blog', 'desktop'), item('open', 'blog', 'mobile')] })).toBe('still open: no cell is new or changed');
	});
	it('calls an oracle cell that ran no check "unclassified" (R11.6)', () => {
		const none = reportOf([page('home', [cell('desktop', { console: { ...a11y(), result: { checks: 0 } } })], { judge: 'oracle' })], []);
		expect(whereView(none, 'heading', { targetId: 'home', reportId: 'r1' }).rows[0].cells[0].word).toBe('unclassified');
	});
	it('holds one column for a check of the whole item', () => {
		const lint = reportOf([{ id: '@project', viewports: [], artifacts: { lint: { state: 'complete', scope: { checks: ['tidy'] }, result: { checks: 1 } } } }], [finding('l1', '@project', null, 'lint', 'tidy')]);
		const view = whereView(lint, 'tidy', { targetId: '@project', reportId: 'r1' });
		expect(view.columns).toEqual([null]);
		expect(view.comparable).toBe(false);
		expect(view.rows[0].cells[0].word).toBe('unexplained');
	});
});
