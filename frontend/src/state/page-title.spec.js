import { describe, expect, it } from 'vitest';
import { pageTitle } from './page-title.js';

const title = (view, route = {}, more = {}) => pageTitle({ view, route, date: () => 'DATE', ...more });
const report = { meta: { title: 'before → after', generated: '2026-12-01T10:00:00.000Z' } };

describe('pageTitle (#148)', () => {
	it('names the report with its date', () => {
		expect(title('review', { reportId: 'rep1' }, { report })).toBe('before → after · DATE · test kit');
		expect(title('review', { screen: 'exceptions', reportId: 'rep1' }, { report })).toBe('before → after · DATE · test kit');
		expect(title('evidence', { screen: 'evidence', targetId: 'home' }, { report })).toBe('Evidence · home · before → after · DATE · test kit');
		expect(title('review', { screen: 'evidence', targetId: 'home' }, { report })).toBe('home · before → after · DATE · test kit');
		expect(title('review', { reportId: 'rep1' })).toBe('rep1 · test kit');
	});
	it('names every other screen', () => {
		expect([title('runs'), title('tests'), title('live'), title('layer', { id: 'speed' }), title('component', { id: 'card' }), title('page', { id: 'home' })])
			.toEqual(['Runs · test kit', 'Tests · test kit', 'Live · test kit', 'Speed · test kit', 'card · test kit', 'home · test kit']);
		expect([title('run', { runId: 'r1' }), title('run', { runId: 'r1' }, { progress: { startedAt: 'x' } })]).toEqual(['Run r1 · test kit', 'Run DATE · test kit']);
		for (const view of ['loading', 'error', 'no-data', 'empty']) expect(title(view)).toBe('test kit');
	});
	it('takes only text from the report', () => {
		expect(title('review', {}, { report: { meta: { title: { toString: null }, generated: 5 } } })).toBe('Comparison · test kit');
		expect(title('review', {}, { report: {} })).toBe('Comparison · test kit');
		expect(title('review', {}, { report: { meta: { title: 'x'.repeat(900) } } }).length).toBeLessThan(220);
	});
});
