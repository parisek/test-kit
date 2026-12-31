import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { reportChanges } from '../../../src/report/changes.js';
import { adaptReport } from '../../../src/report/model.js';
import { runItems } from '../../../src/report/run-items.js';
import { changeOfFinding, changeText, decideResult, nextOpen, placeHref, placeResult, placesOf, resultPlace, reviewPlace, sameRows, splitChanges, splitKey, splitOptions, withoutSplit } from './review-model.js';
import { parseRoute } from './route.js';

const V4 = JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8'));
function page(id) {
	const entry = structuredClone(V4.entries[0]);
	Object.assign(entry, { id, title: `Page ${id}`, path: `/${id}` });
	const [desktop] = entry.viewports;
	desktop.artifacts.html = structuredClone(desktop.artifacts.content);
	delete desktop.artifacts.html.scope;
	for (const side of ['a', 'b']) desktop.artifacts.html[side].src = desktop.artifacts.html[side].src.replace('.json', '.txt');
	entry.viewports = [desktop, { ...structuredClone(desktop), id: 'mobile' }];
	return entry;
}
const at = (id, targetId, viewportId, artifact, more = {}) => ({ id, targetId, ...(viewportId ? { viewportId } : {}), artifact, layer: 'package', message: `${artifact} differs.`, ...more });
const outline = (id, targetId, viewportId) => at(id, targetId, viewportId, 'content', { checkId: 'heading-outline', message: 'No h1.', runId: V4.pair.bRunId, severity: 'warning' });
function reportOf(findings, more = {}) {
	const value = { ...structuredClone(V4), entries: [page('home'), page('about')], findings, ...more };
	delete value.delta;
	value.meta.viewports.push({ id: 'mobile', width: 390, height: 800 });
	return adaptReport(value);
}
const FINDINGS = [at('s1', 'home', 'desktop', 'screenshot'), at('s2', 'home', 'mobile', 'screenshot'), at('h1', 'home', 'desktop', 'html'), outline('o1', 'home', 'desktop'), outline('o2', 'about', 'desktop'), outline('o3', 'about', 'mobile')];
const report = reportOf(FINDINGS);
const items = runItems(report);
const changes = reportChanges(report, items);
const ids = (rows) => rows.map((row) => row.parts.flatMap((part) => part.findings.map((finding) => finding.id)));

describe('Changes of the review screen (R10.90, R10.91)', () => {
	it('says what changed, on which targets and viewports, and names each part with its count', () => {
		expect(changes.map((change) => changeText(report, change))).toEqual([
			{ title: 'Page home looks different', check: null, where: 'Page home · desktop, mobile', parts: [{ artifact: 'screenshot', label: 'Visual', count: 2, text: 'Visual · 2 findings' }, { artifact: 'html', label: 'HTML', count: 1, text: 'HTML · 1 finding' }], properties: null },
			{ title: 'No h1.', check: 'Heading outline', where: 'Page home, Page about · desktop, mobile', parts: [{ artifact: 'content', label: 'Content', count: 3, text: 'Content · 3 findings' }], properties: null },
		]);
	});
	it('splits a part, a target or a viewport off, and keeps each finding in exactly one row', () => {
		const key = changes[1].key;
		for (const split of [{ key: changes[0].key, by: 'part', value: 'html' }, { key, by: 'target', value: 'about' }, { key, by: 'viewport', value: 'mobile' }]) {
			const rows = splitChanges(changes, [split]);
			expect(rows).toHaveLength(3);
			expect(rows.find((row) => row.split)).toMatchObject({ key: splitKey(split), from: split.key });
			expect(ids(rows).flat().sort()).toEqual(FINDINGS.map((finding) => finding.id).sort());
			expect(rows.reduce((sum, row) => sum + row.count, 0)).toBe(FINDINGS.length);
		}
		expect(ids(splitChanges(changes, [{ key, by: 'target', value: 'about' }]))).toEqual([['s1', 's2', 'h1'], ['o1'], ['o2', 'o3']]);
	});
	it('ignores a split that leaves a row empty, that names no row, or that is unknown', () => {
		for (const split of [{ key: changes[1].key, by: 'part', value: 'content' }, { key: 'x', by: 'part', value: 'html' }, { key: changes[1].key, by: 'message', value: 'x' }]) expect(splitChanges(changes, [split])).toEqual(changes);
	});
	it('puts a split back with the splits of the row that it made', () => {
		const first = { key: changes[1].key, by: 'target', value: 'about' }, second = { key: splitKey(first), by: 'viewport', value: 'mobile' };
		expect(ids(splitChanges(changes, [first, second]))).toEqual([['s1', 's2', 'h1'], ['o1'], ['o2'], ['o3']]);
		expect(withoutSplit([first, second], first)).toEqual([]);
		expect(withoutSplit([first, second], second)).toEqual([first]);
	});
	it('offers a split only of a kind that the change holds twice', () => {
		expect(splitOptions(report, changes[0]).map(({ by, value, count }) => [by, value, count])).toEqual([['part', 'screenshot', 2], ['part', 'html', 1], ['viewport', 'desktop', 2], ['viewport', 'mobile', 1]]);
	});
	it('opens the next open change around the end of the list', () => {
		const rows = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
		expect([nextOpen(rows, { b: 'ok' }, 0), nextOpen(rows, { b: 'ok', c: 'ok' }, 2), nextOpen(rows, { a: 'ok', b: 'ok', c: 'fix' }, 0)]).toEqual([rows[2], rows[0], null]);
	});
});

describe('Links of the review screen (R10.94)', () => {
	const open = (hash, of = report) => { const place = reviewPlace(of, runItems(of), parseRoute(hash)); return place && [place.finding.id, place.viewportId, place.artifact]; };
	it('opens the named finding, else the first finding to decide of the scope', () => {
		expect(open('#r-rep1/evidence/home/desktop/html/h1')).toEqual(['h1', 'desktop', 'html']);
		expect(open('#r-rep1/evidence/home/mobile/screenshot')).toEqual(['s2', 'mobile', 'screenshot']);
		expect(open('#r-rep1/evidence/about/mobile')).toEqual(['o3', 'mobile', 'content']);
		expect(open('#r-rep1/evidence/about')).toEqual(['o2', 'desktop', 'content']);
		expect(open('#r-rep1/evidence/home/desktop//o1'), 'the artifact of the finding').toEqual(['o1', 'desktop', 'content']);
	});
	it('takes the type of the link as the scope, also when the cell does not index it', () => {
		const raw = { ...structuredClone(V4), findings: structuredClone(V4.findings) };
		delete raw.entries[0].viewports[0].artifacts.content;
		delete raw.delta;
		const bare = adaptReport(raw);
		const place = reviewPlace(bare, runItems(bare), parseRoute('#r-rep1/evidence/home/desktop/content'));
		expect([place.artifact, place.finding.checkId, place.notices]).toEqual(['content', 'heading-outline', []]);
		const named = reviewPlace(bare, runItems(bare), parseRoute(`#r-rep1/evidence/home/desktop/content/${place.finding.id}`));
		expect([named.finding.id, named.notices], 'a link that names the finding says nothing more').toEqual([place.finding.id, []]);
		expect(reviewPlace(bare, runItems(bare), parseRoute(`#r-rep1/evidence/home/desktop//${place.finding.id}`)).notices, 'also without a type').toEqual([]);
		expect(reviewPlace(bare, runItems(bare), parseRoute('#r-rep1/evidence/home/desktop/html')), 'no other type takes the place of a type without a finding').toBeNull();
	});
	it('leaves a scope without a finding to decide, and an explained finding, to Evidence', () => {
		expect(open('#r-rep1/evidence/home/mobile/html')).toBeNull();
		const explained = reportOf([...FINDINGS, at('k1', 'about', 'desktop', 'screenshot', { causeId: 'known' })], { causes: [{ id: 'known', title: 'Known', known: true }] });
		expect(runItems(explained).explained.map((item) => item.findings.map((finding) => finding.id)), 'the finding is explained').toEqual([['k1']]);
		expect(open('#r-rep1/evidence/about/desktop/screenshot/k1', explained)).toBeNull();
		expect(open('#r-rep1/evidence/about/desktop/screenshot/k1', reportOf([...FINDINGS, at('k1', 'about', 'desktop', 'screenshot')])), 'without the cause it opens').toEqual(['k1', 'desktop', 'screenshot']);
	});
	it('gives each place a link that opens the same place, or none', () => {
		for (const place of changes.flatMap(placesOf)) expect(open(placeHref(report, items, place, { reportId: 'rep1' }))).toEqual([place.finding.id, place.viewportId, place.artifact]);
		const twice = reportOf([at('same', 'home', 'desktop', 'screenshot'), at('same', 'home', 'mobile', 'screenshot'), { ...at('a:b', 'home', 'desktop', 'screenshot'), message: 'x' }]);
		const own = runItems(twice);
		for (const place of reportChanges(twice, own).flatMap(placesOf)) {
			const href = placeHref(twice, own, place, { reportId: 'rep1' });
			if (href) expect(open(href, twice)[1]).toBe(place.viewportId);
		}
	});
	it('keeps the place in the history entry, and refuses any other value', () => {
		const [place] = placesOf(changes[1]);
		expect(resultPlace(report, items, placeResult(report, place))).toMatchObject({ finding: place.finding, viewportId: place.viewportId });
		for (const value of [null, 'x', 'review:', 'review:{}', 'review:[99,"desktop","content"]', 'review:[0,"tablet","screenshot"]']) expect(resultPlace(report, items, value)).toBeNull();
		expect(resultPlace(report, items, decideResult(report, { ...items.toDecide[0], decide: true })).finding.id).toBe('s1');
		expect(decideResult(report, { ...items.toDecide[0], decide: false })).toBeNull();
	});
	it('finds the same place in another content of the report, and never another one (R10.92)', () => {
		const later = (findings) => { const next = reportOf(findings); return (place) => resultPlace(next, runItems(next), placeResult(report, place))?.finding.id ?? null; };
		const [shot, , html] = placesOf(changes[0]);
		const [heading] = placesOf(changes[1]);
		const moved = later([FINDINGS[4], { ...FINDINGS[2], message: 'HTML differs in 2 lines.' }, FINDINGS[3]]);
		expect([moved(shot), moved(html), moved(heading)]).toEqual([null, 'h1', 'o1']);
		// Another finding of the same check at the same place is another thing to decide.
		expect(later([{ ...FINDINGS[3], message: 'Two h1.' }])(heading)).toBeNull();
	});
	it('names the rows that keep their findings when a split ends (R10.92)', () => {
		const target = { key: changes[1].key, by: 'target', value: 'about' }, viewport = { key: changes[1].key, by: 'viewport', value: 'desktop' };
		const more = [...FINDINGS, outline('o4', 'home', 'mobile')];
		const next = reportOf(more), list = reportChanges(next, runItems(next));
		const before = splitChanges(list, [target, viewport]), after = splitChanges(list, withoutSplit([target, viewport], target));
		expect(ids(before)).toEqual([['s1', 's2', 'h1'], ['o4'], ['o1'], ['o2', 'o3']]);
		expect(ids(after)).toEqual([['s1', 's2', 'h1'], ['o4', 'o3'].sort().reverse(), ['o1', 'o2']].map((row) => expect.arrayContaining(row)));
		expect(sameRows(before, after)).toEqual([changes[0].key]);
	});
	it('finds the change of a finding', () => expect([changeOfFinding(changes, report.findings[4]), changeOfFinding(changes, {})]).toEqual([changes[1], null]));
});
