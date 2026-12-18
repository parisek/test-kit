import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adaptReport } from '../../../src/report/model.js';
import { evidenceTabs, resolveItem, targetOf, viewportRow } from './evidence-model.js';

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
