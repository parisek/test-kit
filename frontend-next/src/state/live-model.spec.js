import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adaptReport } from '../../../src/report/model.js';
import { comparisonGaps, comparisonLine, comparisonOf, componentsPanel } from './live-model.js';

const ID = (n) => `2026-12-18T10-00-${String(n).padStart(2, '0')}-000Z-1-abcdef0`;
const fixture = () => JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8'));
// The v4 fixture: target home at desktop; side a (run side local, `before`) has a missing map, side b (local, `after`)
// lists button, card and header.
const report = (change = () => {}) => { const raw = fixture(); change(raw); return adaptReport(raw); };
const sides = (a, b) => [{ label: 'Side A', id: a }, { label: 'Side B', id: b }];

describe('the comparison report of the Live page (R10.73)', () => {
	it('takes the adjacent report.json when there is one', () => {
		const adjacent = report();
		const found = comparisonOf({ adjacentReport: adjacent, history: [{ reportId: ID(1), report: report() }] }, 'home', 'desktop');
		expect(found.report).toBe(adjacent);
		expect(found.reportId).toBe(null);
		expect(comparisonLine(found, { adjacent: true })).toEqual({ generated: '2026-12-02T10:05:00.000Z', href: '#evidence/home/desktop' });
	});
	it('takes the newest report of the history that loads and holds the target and viewport', () => {
		const without = report((raw) => { raw.entries[0].id = 'about'; raw.findings = []; });
		const history = [{ reportId: ID(4), gap: true }, { reportId: ID(3), report: without }, { reportId: ID(2), report: report() }, { reportId: ID(1), report: report() }];
		const found = comparisonOf({ history }, 'home', 'desktop');
		expect(found.reportId).toBe(ID(2));
		expect(comparisonLine(found)).toEqual({ generated: '2026-12-02T10:05:00.000Z', href: `#r-${ID(2)}/evidence/home/desktop` });
	});
	it('gives no comparison for a cell that no report holds', () => {
		expect(comparisonOf({ history: [{ reportId: ID(1), report: report() }] }, 'home', 'mobile')).toBe(null);
		expect(comparisonOf({ history: [{ reportId: ID(1), gap: true }] }, 'home', 'desktop')).toBe(null);
		expect(comparisonLine(null)).toBe(null);
	});
});

describe('the reports that the comparison line does not know (R10.60, R10.73)', () => {
	const gap = (n) => ({ reportId: ID(n), gap: true });
	const walk = (history, reportsOmitted = 0) => ({ history, reportsOmitted });
	const text = (value) => comparisonGaps(value, comparisonOf(value, 'home', 'desktop'));
	it('counts only the newer gaps when a report holds the cell', () => {
		const held = { reportId: ID(2), report: report() };
		expect(text(walk([held, gap(1)], 3))).toBe(null);
		expect(text(walk([gap(3), held, gap(1)]))).toBe('1 newer report could not be read.');
		expect(text(walk([gap(4), gap(3), held]))).toBe('2 newer reports could not be read.');
	});
	it('counts every gap and every omitted report when no report holds the cell', () => {
		expect(text(walk([]))).toBe(null);
		expect(comparisonGaps(null, null)).toBe(null);
		expect(text(walk([gap(1)]))).toBe('1 report could not be read.');
		expect(text(walk([gap(2), gap(1)], 1))).toBe('2 reports could not be read. 1 older report was not read: the history reads at most 64 MiB of reports.');
		expect(text(walk([], 4))).toBe('4 older reports were not read: the history reads at most 64 MiB of reports.');
	});
});

describe('the components panel of the Live page (R10.72)', () => {
	const at = (value) => comparisonOf({ history: [{ reportId: ID(1), report: value }] }, 'home', 'desktop');
	it('lists the map of the side whose run has the shown side, sorted by ID, with component links', () => {
		// The model checks the sort of a stored map; the panel sorts again, so a row in another order reads the same.
		const found = at(report());
		const row = { ...found.row, components: { ...found.row.components, b: { state: 'complete', items: [{ id: 'header', count: 1 }, { id: 'button', count: 3 }] } } };
		const panel = componentsPanel({ ...found, row }, sides('local', 'production'));
		expect(panel.noMap).toBe(false);
		// Both runs have side local: the later run (side b) gives its map. Production is in no run of the report.
		expect(panel.sides).toEqual([
			{ label: 'Side A', id: 'local', state: 'complete', omitted: 0, items: [{ id: 'button', count: 3, href: '#component/button' }, { id: 'header', count: 1, href: '#component/header' }] },
			{ label: 'Side B', id: 'production', state: 'absent' },
		]);
	});
	it('says "not measured" for a side whose map is not complete', () => {
		const value = report((raw) => { raw.runs[0].side = 'production'; });
		expect(componentsPanel(at(value), sides('local', 'production')).sides.map((side) => side.state)).toEqual(['complete', 'unmeasured']);
		const empty = report((raw) => { raw.runs[0].side = 'production'; raw.entries[0].viewports[0].components.a = null; });
		expect(componentsPanel(at(empty), sides('local', 'production')).sides[1].state).toBe('unmeasured');
	});
	it('says that the report has no map when no row has components (R6.50)', () => {
		const value = report((raw) => { for (const entry of raw.entries) for (const row of entry.viewports) delete row.components; });
		expect(componentsPanel(at(value), sides('local', 'production'))).toEqual({ noMap: true });
		expect(componentsPanel(null, sides('local', 'production'))).toBe(null);
	});
	it('keeps the count of omitted items and drops an item with an ID that the map cannot hold', () => {
		const value = report((raw) => { Object.assign(raw.entries[0].viewports[0].components.b, { omitted: 7 }); });
		const side = componentsPanel(at(value), sides('local', 'production')).sides[0];
		expect(side.omitted).toBe(7);
		const odd = componentsPanel({ ...at(report()), row: { id: 'desktop', components: { b: { state: 'complete', items: [{ id: 'a b', count: 1 }, { id: '__proto__', count: 2 }, { id: 'x', count: 'many' }] } } } }, sides('local', 'x')).sides[0];
		expect(odd.items).toEqual([{ id: '__proto__', count: 2, href: '#component/__proto__' }]);
	});
	it('links the component next to an adjacent report.json too (R10.72, R10.60)', () => {
		const found = comparisonOf({ adjacentReport: report() }, 'home', 'desktop');
		expect(componentsPanel(found, sides('local', 'production')).sides[0].items[0].href).toBe('#component/button');
	});
});
