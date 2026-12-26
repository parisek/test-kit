import { describe, expect, it } from 'vitest';
import { comparisonDetail } from '../../../src/artifacts/schema.js';
import { boundComparison, compareLayout, differenceMessage } from '../../../src/layout/compare.js';
import { partsView, propertyName } from './design-model.js';
import { designSides } from './evidence-model.js';

const record = (width, more = {}) => ({
	box: { width, height: 40 }, layout: { display: 'flex', direction: 'row', wrap: 'nowrap', justify: 'normal', align: 'center', gap: 8, padding: [0, 16, 0, 16] },
	type: { family: 'Inter', size: 16, weight: 400, lineHeight: 1.5, letterSpacing: 0 }, paint: { color: '#111111', background: '#ffffff', borderWidth: 0, borderColor: null, radius: 4 }, tokens: {}, ...more,
});
const part = (id, records, repeat = false) => ({ id, repeat, count: records.length, records });
// The value that `compareRuns` stores, read back through the validator of the package.
const compared = (a, b) => comparisonDetail('layout', JSON.parse(JSON.stringify(boundComparison(compareLayout({ parts: a }, { parts: b })))));
const wide = record(120);
wide.layout.padding = [0, 24, 0, 16];
wide.paint.borderColor = '#ff0000';
const data = compared([part('nav', [record(100)]), part('hero', [record(100)]), part('card', [record(50), record(50)], true), part('foot', [record(10)])],
	[part('nav', [record(100)]), part('hero', [{ ...wide, tokens: { 'box.width': '--hero' } }]), part('card', [record(50)], true), part('foot', [])]);
const findings = data.differences.map((item, i) => ({ id: `f${i}`, targetId: 'home', viewportId: 'desktop', artifact: 'layout', checkId: 'layout', message: differenceMessage(item), part: item.part, property: item.property }));
const report = { schemaVersion: 4, entries: [{ id: 'home', viewports: [{ id: 'desktop' }] }], causes: [], checks: { layout: { basis: 'relative', layer: 'package', title: 'Layout parts' } }, findings };

describe('Parts of the Design tab (R10.35, R6.15)', () => {
	it('names the parts and the differences of the real comparison in words', () => {
		const view = partsView(data, report, 'home', 'desktop');
		expect(view.sentence).toBe('4 parts: 2 differ, 1 missing, 1 match.');
		expect(view.parts.map((row) => `${row.id} ${row.word}`)).toEqual(['hero differs', 'card differs', 'foot missing', 'nav match']);
		expect(view.rows.map((row) => [row.part, row.property, row.a, row.b, row.word])).toEqual([
			['hero', 'width', '100 px', '120 px (--hero)', 'unexplained'], ['hero', 'padding right', '16 px', '24 px', 'unexplained'], ['hero', 'border color', 'none', '#ff0000', 'unexplained'],
			['card', 'number of elements', '2', '1', 'unexplained'], ['foot', 'part', 'present', 'absent', 'unexplained'],
		]);
	});
	it('names every property of the record, and keeps an unknown one', () => {
		for (const item of compareLayout({ parts: [part('x', [record(1)])] }, { parts: [part('x', [Object.fromEntries(Object.entries(record(1)).map(([group, values]) => [group, group === 'tokens' ? {} : Object.fromEntries(Object.entries(values).map(([name, value]) => [name, Array.isArray(value) ? [90, 91, 92, 93] : typeof value === 'number' ? 900 : 'other']))]))])] }).differences) expect(propertyName(item.property)).not.toMatch(/[.[]/);
		expect(propertyName('paint.shadow')).toBe('paint.shadow');
	});
	it('says when a difference has no finding, and keeps the class of an oracle target (R11.6)', () => {
		expect(partsView(data, { ...report, findings: [] }, 'home', 'desktop').rows[0]).toMatchObject({ status: 'none', word: 'no finding in the report' });
		expect(partsView(data, { ...report, entries: [{ ...report.entries[0], judge: 'oracle' }] }, 'home', 'desktop').rows[0].word).toBe('oracle');
	});
	it('loses no finding, lets the unexplained one decide, and names a decision (R9.14)', () => {
		const [first, second] = findings;
		const loose = { ...first, id: 'loose', part: undefined, property: undefined, message: 'Loose.' };
		const gone = { ...first, id: 'gone', part: 'other', message: 'Gone.', decision: { decision: 'implement', status: 'stale' } };
		const HASH = `sha256:${'a'.repeat(64)}`;
		const decided = { ...first, designFingerprint: HASH, decision: { decision: 'report-only', status: 'active' } };
		const more = { ...report, pair: { aRunId: 'a', bRunId: 'b' }, decisions: [{ targetId: 'home', viewportId: 'desktop', part: first.part, property: first.property, decision: 'report-only', status: 'active', fingerprint: HASH }],
			findings: [decided, { ...second, decision: { decision: 'implement', status: 'active' } }, loose, gone] };
		const view = partsView(data, more, 'home', 'desktop');
		expect(view.rows.slice(0, 3).map((row) => row.word)).toEqual(['explained · decision: report-only', 'unexplained · decision: implement', 'no finding in the report']);
		expect(view.others.map((row) => [row.message, row.word])).toEqual([['Loose.', 'unexplained'], ['Gone.', 'unexplained · stale decision: implement']]);
		expect(partsView(data, { ...more, findings: [decided, { ...first, id: 'twin' }] }, 'home', 'desktop').rows[0].status).toBe('unexplained');
	});
	it('shows the decision of a difference past the limit of the findings, by its whole key (R9.14, R11.9)', () => {
		const many = (width) => [part('z', Array.from({ length: 50 }, () => record(width, { box: { width, height: width } })), true), part('y', Array.from({ length: 50 }, () => record(width)), true)];
		const wideData = compared(many(100), many(120));
		const own = wideData.differences.slice(0, 100).map((item, i) => ({ id: `f${i}`, targetId: 'home', viewportId: 'desktop', artifact: 'layout', checkId: 'layout', message: 'x', part: item.part, property: item.property }));
		const entry = (index, decision, status, more = {}) => ({ targetId: 'home', viewportId: 'desktop', part: `y[${index}]`, property: 'box.width', decision, status, ...more });
		const decisions = [entry(20, 'implement', 'stale'), entry(20, 'report-only', 'active'), entry(21, 'implement', 'stale'), entry(22, 'implement', 'active', { viewportId: 'mobile' }), entry(23, 'implement', 'absent'), null];
		const view = partsView(wideData, { ...report, findings: own, decisions, meta: { decisionsOmitted: 2 } }, 'home', 'desktop');
		const word = (index) => view.rows.find((row) => row.part === `y[${index}]`).word;
		expect([20, 21, 22, 23].map(word)).toEqual(['no finding in the report · decision: report-only', 'no finding in the report · stale decision: implement', 'no finding in the report', 'no finding in the report']);
		expect(view.decisionsOmitted).toBe(2);
	});
	it('reads the design side from the stored run (R8.15), and never from another value', () => {
		const run = (id, side, settings) => ({ id, side, settings });
		const pair = { aRunId: 'a', bRunId: 'b' };
		expect(designSides({ pair, runs: [run('a', 'figma', { sides: { figma: { kind: 'design' } } }), run('b', 'site', { sides: { site: {} } })] })).toEqual({ a: true, b: false });
		for (const settings of [null, undefined, 'x', { sides: null }, { sides: { other: { kind: 'design' } } }]) expect(designSides({ pair, runs: [run('a', 'figma', settings), null] })).toEqual({ a: false, b: false });
		expect(designSides({ runs: [] })).toEqual({ a: false, b: false });
	});
});
