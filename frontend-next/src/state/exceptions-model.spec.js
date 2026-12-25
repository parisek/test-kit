import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exceptionFacts, readSteps } from '../../../src/report/exceptions.js';
import { adaptReport } from '../../../src/report/model.js';
import { nearMisses } from '../../../src/report/near.js';
import { changeText, countParts, exceptionRows, factsView, limitFiles, nearView, newnessNote, placeView } from './exceptions-model.js';

const V4 = JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8'));
// A page cloned from the fixture: one desktop row with a screenshot and a content artifact.
function page(id, { content = 'complete', path = `/${id}` } = {}) {
	const entry = structuredClone(V4.entries[0]);
	Object.assign(entry, { id, title: `Page ${id}`, path });
	entry.viewports[0].artifacts.content.state = content;
	return entry;
}
const outline = (targetId, extra = {}) => ({ id: `outline-${targetId}`, targetId, viewportId: 'desktop', artifact: 'content', checkId: 'heading-outline', runId: V4.pair.bRunId, layer: 'package', severity: 'warning', message: `No h1 on ${targetId}.`, ...extra });
const pixels = (targetId, extra = {}) => ({ id: `pixels-${targetId}`, targetId, viewportId: 'desktop', artifact: 'screenshot', layer: 'package', message: 'Screenshot pixels differ.', ...extra });
function report(entries, findings, extra = {}) {
	const value = { ...structuredClone(V4), entries, findings, ...extra };
	if (!extra.delta) delete value.delta;
	delete value.meta.componentsOmitted;
	return adaptReport(value);
}
const delta = (items, extra = {}) => ({ ...structuredClone(V4.delta), state: 'complete', items, itemsOmitted: 0, ...extra });
const change = (status, targetId, artifact) => ({ status, targetId, viewportId: 'desktop', artifact, stateA: 'complete', stateB: 'complete', classA: status === 'new' ? 'match' : 'unexplained', classB: 'unexplained', ...(artifact === 'screenshot' ? { ratio: { a: 0, b: 1 } } : {}) });
const names = (model) => model.rows.map((row) => row.check);

describe('Exceptions model (R10.44)', () => {
	const pages = (list) => list.map((id) => page(id));
	it('has one row for each check with an unexplained result, the narrowest first (rules 1 and 4)', () => {
		const model = exceptionRows(report(pages(['a', 'b', 'c', 'd']), [pixels('a'), pixels('b'), outline('c')]));
		expect(names(model)).toEqual(['heading-outline', 'screenshot']);
		expect(model.rows[0].counts).toEqual({ failing: 1, explained: 0, matching: 3, unmeasured: 0 });
		expect(model.rows.map((row) => row.sentence)).toEqual(['Fails in 1 of 4 cells that fail or match', 'Fails in 2 of 4 cells that fail or match']);
		expect(model.rows[1].places.map((place) => [place.item.targetId, place.item.artifact, place.outside])).toEqual([['a', 'screenshot', false], ['b', 'screenshot', false]]);
	});
	it('puts a check with nothing to compare last and says so', () => {
		const model = exceptionRows(report(pages(['a', 'b']), [pixels('a'), pixels('b'), outline('a')]));
		expect(names(model)).toEqual(['heading-outline', 'screenshot']);
		expect(model.rows[1].comparable).toBe(false);
		expect(model.rows[1].sentence).toBe('Fails in 2 cells. Nothing to compare: no cell matches');
	});
	it('orders equal shares by new, then changed, then by the checks of the report (rule 4)', () => {
		const findings = [pixels('a'), outline('b')];
		expect(names(exceptionRows(report(pages(['a', 'b']), findings)))).toEqual(['screenshot', 'heading-outline']);
		const model = exceptionRows(report(pages(['a', 'b']), findings, { delta: delta([change('new', 'b', 'content'), change('changed', 'a', 'screenshot')]) }));
		expect(names(model)).toEqual(['heading-outline', 'screenshot']);
		expect(model.rows.map((row) => [row.new, row.changed, row.unknown])).toEqual([[1, 0, 0], [0, 1, 0]]);
	});
	it('counts a failing cell without a known change, and does not call it open (rule 5)', () => {
		const value = report(pages(['a', 'b']), [pixels('a'), outline('b')], { delta: delta([change('open', 'a', 'screenshot')]) });
		const [screenshot, content] = exceptionRows(value).rows;
		expect(changeText(value.delta, screenshot)).toBe('still open: no cell is new or changed');
		expect(changeText(value.delta, content)).toBe('1 with no known change');
		expect(changeText(undefined, screenshot)).toBe(null);
		expect(newnessNote(undefined)).toEqual({ state: 'none', text: null });
		expect(newnessNote({ state: 'incompatible', diagnostic: 'The group differs.' })).toEqual({ state: 'incompatible', text: 'The group differs.' });
	});
	it('gives a row to an unexplained finding of an incomplete artifact, outside the cells (rule 2)', () => {
		const value = report([page('a', { content: 'failed' }), page('b')], [outline('a')]);
		const model = exceptionRows(value);
		expect(names(model)).toEqual(['heading-outline']);
		const [row] = model.rows;
		expect([row.counts.failing, row.counts.unmeasured, row.outside]).toEqual([0, 1, 1]);
		expect(row.sentence).toBe('Nothing to compare: no measured cell fails');
		expect(countParts(row).map((part) => [part.status, part.value, part.text])).toEqual([['unexplained', 0, '0 failing'], ['explained', 0, '0 explained'], ['match', 1, '1 matching'],
			['incomplete', 1, '1 unmeasured'], ['unexplained', 1, '1 unexplained outside the measured cells']]);
		expect(placeView(value, row, row.places[0]).note).toBe('outside the measured cells: capture failed');
		expect(model.notMeasured).toBeGreaterThan(0);
	});
	it('keeps the item of a viewport that was not measured when its finding names no viewport (rule 2)', () => {
		const wide = page('a');
		const mobile = structuredClone(wide.viewports[0]);
		mobile.id = 'mobile';
		mobile.artifacts = { content: { ...mobile.artifacts.content, state: 'failed' } };
		wide.viewports.push(mobile);
		const value = { ...report(pages(['b']), []), findings: [outline('a', { viewportId: null })] };
		value.entries = [wide, ...value.entries];
		const model = exceptionRows(value);
		expect(model.toDecide).toBe(2);
		expect(model.rows[0].places.map((place) => [place.item.viewportId, place.outside])).toEqual([['desktop', false], ['mobile', true]]);
		expect(model.rows[0].outside).toBe(1);
	});
	it('puts the check with more failing cells first when share and change are equal (rule 4)', () => {
		const value = report(pages(['a', 'b', 'c', 'd']), [pixels('a'), outline('b'), outline('c')]);
		// The screenshot of two pages was not measured, so both checks fail in half of their cells.
		for (const entry of value.entries.slice(2)) entry.viewports[0].artifacts.screenshot.state = 'failed';
		const model = exceptionRows(value);
		expect(model.rows.map((row) => [row.check, row.counts.failing, row.counts.matching])).toEqual([['heading-outline', 2, 2], ['screenshot', 1, 1]]);
	});
	it('puts each item to decide in at least one row, also a finding without a check of the catalog', () => {
		const value = { ...report(pages(['a']), []), findings: [{ id: 'x', targetId: 'a', viewportId: 'desktop', artifact: 'layout', message: 'A part differs.' }] };
		const model = exceptionRows(value);
		expect([model.toDecide, names(model)]).toEqual([1, ['layout']]);
	});
	it('folds an explained check and says no exception only when nothing is to decide (rule 3)', () => {
		const known = V4.causes.find((cause) => cause.known === true) ?? { id: 'known', title: 'Known', known: true };
		const causes = [...V4.causes.filter((cause) => cause.id !== known.id), known];
		const model = exceptionRows({ ...report(pages(['a', 'b']), []), causes, findings: [pixels('a', { causeId: known.id })] });
		expect([model.rows, model.toDecide, model.folded]).toEqual([[], 0, 1]);
	});
	it('counts an explained check of an item that is still to decide, complete or not (rule 3)', () => {
		const cause = { id: 'known', title: 'Known', known: true };
		for (const content of ['complete', 'failed']) {
			const base = report([page('a', { content }), page('b')], [outline('a')]);
			const model = exceptionRows({ ...base, causes: [...base.causes, cause], findings: [outline('a'), { ...outline('a'), id: 'text-a', checkId: 'text-difference', causeId: 'known' }] });
			expect([content, names(model), model.toDecide, model.folded]).toEqual([content, ['heading-outline'], 1, 1]);
		}
	});
	it('shows the first three different messages of a place and counts the rest', () => {
		const texts = ['One', 'Two', 'One', ' ', 'Three', 'Four', 'Five'];
		const value = report(pages(['a', 'b']), texts.map((message, i) => outline('a', { id: `f${i}`, message })));
		const [row] = exceptionRows(value).rows;
		expect(placeView(value, row, row.places[0])).toMatchObject({ findings: '7 findings', messages: ['One', 'Two', 'Three'], more: '2 more messages of this check that the row does not show.' });
	});
	it('names the explained findings of the same check at a place (rule 6)', () => {
		const cause = { id: 'known', title: 'Known', known: true };
		const base = report(pages(['a', 'b']), [outline('a')]);
		const known = ['x', 'y'].map((id) => ({ ...outline('a'), id, checkId: 'text-difference', causeId: 'known' }));
		const value = { ...base, causes: [...base.causes, cause], findings: [{ ...outline('a'), id: 'open', checkId: 'text-difference' }, ...known] };
		const [row] = exceptionRows(value).rows;
		expect(placeView(value, row, row.places[0])).toMatchObject({ findings: '1 unexplained and 2 explained findings of this check', others: null });
		expect(row.cells.find((cell) => cell.group === 'failing').findings, 'the count of query --exceptions').toBe(3);
	});
	it('says how many layout differences have no finding (R9.13)', () => {
		const value = { ...report(pages(['a', 'b']), []), findings: [{ id: 'l', targetId: 'a', viewportId: 'desktop', artifact: 'layout', message: 'A part differs.' }] };
		value.entries[0].viewports[0].artifacts.layout = { state: 'complete', scope: { checks: ['layout'] }, diff: { kind: 'layout', findingsOmitted: 150 } };
		const [row] = exceptionRows(value).rows;
		expect(placeView(value, row, row.places[0]).findings).toBe('1 finding, 150 more differences have no finding in this report');
		expect(row.places[0].item.change).toBe('1 finding, 150 more differences have no finding in this report');
	});
	it('says when the item holds findings of other checks (rule 6)', () => {
		const other = { ...outline('a'), id: 'text-a', checkId: 'text-difference' };
		const base = report(pages(['a', 'b']), [outline('a')]);
		const value = { ...base, findings: [outline('a'), other] };
		const [row] = exceptionRows(value).rows;
		expect(placeView(value, row, row.places[0])).toMatchObject({ messages: ['No h1 on a.'], more: null, findings: '1 finding', others: 'This item also holds findings of other checks: 1 unexplained. The decision is for the whole item. A record action that covers only a part of its unexplained findings says so.' });
		const cause = { id: 'known', title: 'Known', known: true };
		const explained = { ...base, causes: [...base.causes, cause], findings: [outline('a'), { ...other, causeId: 'known' }] };
		const [only] = exceptionRows(explained).rows;
		expect(placeView(explained, only, only.places[0]).others).toContain('other checks: 1 explained.');
	});
	it('names a fact that a cell does not hold as not recorded, and the facts that are the same', () => {
		const value = report([page('a', { path: '/blog/a' }), page('b', { path: '/shop/b' })], [outline('a')]);
		const [row] = exceptionRows(value).rows;
		const view = factsView(exceptionFacts(value, row.cells), row.counts);
		const both = (failing, matching) => [{ status: 'unexplained', value: failing, text: `${failing} of 1 failing` }, { status: 'match', value: matching, text: `${matching} of 1 matching` }];
		expect(view.facts.map((fact) => fact.label)).toEqual(['Path']);
		expect(view.facts[0].values).toEqual([{ text: '/blog', recorded: true, counts: both(1, 0) }, { text: '/shop', recorded: true, counts: both(0, 1) }]);
		expect(view.same).toContain('Viewport');
		expect(factsView({ facts: [{ name: 'components', values: [{ value: null, failing: 1, matching: 0 }], valuesOmitted: 2 }], hidden: [], empty: [] }, row.counts)).toEqual({
			facts: [{ name: 'components', label: 'Component on the page', values: [{ text: 'not recorded', recorded: false, counts: both(1, 0) }], omitted: '2 more values are not listed.' }], same: null, empty: null });
		expect(factsView({ facts: [], hidden: ['kind', 'steps'], empty: ['steps'] }, row.counts), 'a fact without a value is not "the same"').toEqual({ facts: [], same: 'Kind', empty: 'Behavior step' });
	});
	it('says "not read" for the steps of a file that nobody read (rule 8)', () => {
		const result = { facts: [{ name: 'steps', values: [{ value: null, failing: 1, matching: 0 }, { value: 'open', failing: 0, matching: 1 }] }], hidden: [], empty: [] };
		expect(factsView(result, { failing: 1, matching: 1 }, { stepsUnread: 1 }).facts[0].values.map((value) => value.text)).toEqual(['not read', 'open']);
		expect(factsView({ facts: [], hidden: ['steps'], empty: ['steps', 'group'] }, { failing: 1, matching: 1 }, { stepsUnread: 2 })).toMatchObject({ same: null, empty: 'Group' });
	});
	it('never lists a fact both as a difference and as "nothing to say"', () => {
		const value = report(pages(['a', 'b']), [outline('a')]);
		value.entries[1].viewports[0].components = { a: { state: 'complete', items: [], omitted: 0 }, b: { state: 'complete', items: [], omitted: 0 } };
		delete value.entries[0].viewports[0].components;
		const [row] = exceptionRows(value).rows;
		const view = factsView(exceptionFacts(value, row.cells), row.counts);
		expect(view.facts.map((fact) => fact.name)).toContain('components');
		expect(view.empty ?? '').not.toContain('Component');
	});
	it('stops at the file limit and counts the rest as not read (rule 8)', async () => {
		let asked = 0;
		const read = limitFiles(async () => { asked += 1; return { state: 'complete', changed: false, steps: [] }; }, 2);
		const cells = ['a', 'b', 'c', 'd'].map((id) => ({ group: 'failing', row: { artifacts: { behavior: { diff: { src: `${id}.json` } } } } }));
		const result = await readSteps(cells, 'behavior.menu', read);
		expect([asked, result.values.size, result.unread]).toEqual([2, 2, 2]);
	});
	it('names each kind of near miss with its reason, and what the view does not serve (rule 7)', async () => {
		const value = report(pages(['a']), []);
		value.meta = { ...value.meta, noiseFloor: 0.05 };
		value.entries[0].viewports[0].artifacts.screenshot.diff.ratio = 0.048;
		value.entries[0].viewports[0].artifacts.a11y = { state: 'complete', evidence: { src: 'a11y/a.json' } };
		const result = await nearMisses(value, async () => { throw new Error('not served'); });
		const view = nearView(value, result, { served: false });
		expect(view.items).toEqual([expect.objectContaining({ title: 'Page a', kind: 'Noise floor', artifact: 'screenshot', text: 'pixel difference 0.05%, limit 0.05%, margin 4% of the limit' })]);
		const text = Object.fromEntries(view.kinds.map((kind) => [kind.kind, kind.text]));
		expect(text.speed).toBe('none: the report holds no such artifact');
		expect(text.contrast).toBe('the contrast data is not served in this view; open the store viewer');
		expect(nearView(value, result).kinds.find((kind) => kind.kind === 'contrast').text).toBe('none: no complete artifact was read · 1 cell not read · a published history does not serve the contrast data; open the store viewer');
		const part = { ...result, states: { ...result.states, contrast: { state: 'measured', items: 0, unread: 1 } } };
		expect(nearView(value, part).kinds.find((kind) => kind.kind === 'contrast').text, 'some of the data was served').toBe('none near · 1 cell not read');
	});
	it('lists at most the 50 near misses of `query --near` and counts the rest (rule 7, R9.27)', () => {
		const states = Object.fromEntries(['speed', 'layout', 'contrast', 'pixel', 'standing'].map((kind) => [kind, { state: 'measured', items: 0, unread: 0 }]));
		const items = Array.from({ length: 52 }, (_, i) => ({ kind: 'contrast', targetId: 'a', viewportId: 'desktop', subject: `p.n${i}`, value: 4.6, limit: 4.5, margin: 0.1, share: 0.022 }));
		const view = (length) => nearView(report(pages(['a']), []), { items: items.slice(0, length), states, unmeasured: {}, cellsOmitted: 0 });
		expect([view(50).items.length, view(50).itemsOmitted]).toEqual([50, null]);
		expect(view(52).items.map((item) => item.subject)).toEqual(items.slice(0, 50).map((item) => item.subject));
		expect(view(52).itemsOmitted).toMatch(/^2 more near misses are not listed: the list holds the 50 with the smallest margin/);
	});
	it('writes each near miss with the unit of its kind', () => {
		const item = (kind, extra) => ({ kind, targetId: 'a', viewportId: 'desktop', subject: null, value: 0.6, limit: 1, margin: 0.4, share: 0.04, ...extra });
		const states = Object.fromEntries(['speed', 'layout', 'contrast', 'pixel', 'standing'].map((kind) => [kind, { state: 'measured', items: 1, unread: kind === 'layout' ? 1 : 0, aliasesUnread: kind === 'layout' ? 1 : 0 }]));
		const view = nearView(report(pages(['a']), []), { items: [
			item('speed', { subject: 'lcp_ms', value: 2450, limit: 2500, rangeCrosses: true }), item('layout', { subject: 'hero[2].layout.padding[0]' }), item('layout', { subject: 'hero.type.lineHeight', value: 0.0097, limit: 0.01 }),
			item('contrast', { subject: 'p.note', value: 4.6, limit: 4.5 }), item('standing', { measure: 'size', value: 9.7, limit: 10 }), item('standing', { measure: 'ratio', value: 1.95, limit: 2 }),
		], states, unmeasured: { speed: 2, layout: 0, contrast: 0, pixel: 0, standing: 0 }, cellsOmitted: 3 });
		expect(view.items.map((entry) => entry.text)).toEqual([
			'median 2.45 s, limit 2.50 s, margin 4% of the limit. The largest sample is over the limit',
			'difference 0.6 px, limit 1 px, margin 4% of the limit', 'difference 0.01, limit 0.01, margin 4% of the limit',
			'ratio 4.6:1, limit 4.5:1, margin 4% of the limit', 'size difference 9.7 px, limit 10 px, margin 4% of the limit', 'pixel difference 1.95%, limit 2%, margin 4% of the limit',
		]);
		expect(view.kinds[0].text).toBe('1 near · 2 cells not measured');
		expect(view.kinds[1].text).toBe('1 near · 1 cell not read · 1 cell without token aliases, so a match by alias can be listed');
		expect(view.cellsOmitted).toMatch(/^The list can be short: .* counted once for each kind: 3\.$/);
	});
});
