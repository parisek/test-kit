import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adaptReport } from '../../../src/report/model.js';
import { evidenceTabs, heightChange, resolveItem, sideNames, targetOf, viewportRow } from './evidence-model.js';

const report = adaptReport(JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8')));
const home = targetOf(report, 'home');

describe('Evidence model (R10.30)', () => {
	it('lists the viewports of the item in report order with their class', () => {
		expect(viewportRow(report, home)).toEqual([{ id: 'desktop', cls: 'unexplained', word: 'unexplained' }]);
		expect(viewportRow(report, null)).toEqual([]);
	});
	it('shows a tab only for an evidence type the report indexes', () => {
		expect(evidenceTabs(home, 'desktop').map((tab) => tab.label)).toEqual(['Visual', 'Content']);
		expect(evidenceTabs(home, 'mobile')).toEqual([]);
	});
	it('resolves a link against the report and names the part it does not hold (R10.26)', () => {
		expect(resolveItem(report, { targetId: 'home', viewportId: 'desktop', artifact: 'content' })).toMatchObject({ viewportId: 'desktop', artifact: 'content', notice: null });
		expect(resolveItem(report, { targetId: 'home', viewportId: 'mobile', artifact: null })).toMatchObject({ viewportId: 'desktop', artifact: 'screenshot', notice: 'viewport' });
		expect(resolveItem(report, { targetId: 'home', viewportId: 'desktop', artifact: 'html' })).toMatchObject({ artifact: 'screenshot', notice: 'artifact' });
		expect(resolveItem(report, { targetId: 'ghost' })).toMatchObject({ missing: true, notice: 'item' });
	});
});

describe('caption parts (R10.31)', () => {
	it('names the sides, with the run label when both sides are the same', () => {
		expect(sideNames(report)).toEqual({ a: 'local (before)', b: 'local (after)' });
		const runs = [{ id: 'a1', side: 'reference', label: 'x' }, { id: 'b1', side: 'styleguide', label: 'y' }];
		expect(sideNames({ runs, pair: { aRunId: 'a1', bRunId: 'b1' } })).toEqual({ a: 'reference', b: 'styleguide' });
		expect(sideNames({ runs: [], subject: { runId: 'r' } })).toEqual({ a: 'side not recorded', b: 'side not recorded' });
	});
	it('gives the page height change only when both sizes are known', () => {
		expect(heightChange({ height: 1000 }, { height: 1180 })).toBe('page height +180 px');
		expect(heightChange({ height: 1000 }, { height: 900 })).toBe('page height −100 px');
		expect(heightChange({ height: 10 }, { height: 10 })).toBe('page height ±0 px');
		expect(heightChange(null, { height: 1 })).toBe('page height not measured');
	});
});
