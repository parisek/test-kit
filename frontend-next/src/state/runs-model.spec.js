import { describe, expect, it } from 'vitest';
import { changeText, countsOf, filterRows, filtersOf, rowVerdict, runsRows, sameScope, unexplainedTrend } from './runs-model.js';

const summary = (unexplained, incomplete = 0) => ({ unexplained, explained: 0, match: 2 - unexplained < 0 ? 0 : 2, oracle: 0, unclassified: 0, incomplete });
const row = (id, fields = {}) => ({ id, kind: 'update', targets: 2, viewports: 1, summary: summary(0), available: true, ...fields });

describe('Runs model (R10.25)', () => {
	it('compares only rows of the same kind, targets and viewports, none null', () => {
		expect(sameScope(row('a'), row('b'))).toBe(true);
		expect(sameScope(row('a'), row('b', { kind: 'deploy' }))).toBe(false);
		expect(sameScope(row('a', { targets: null }), row('b', { targets: null }))).toBe(false);
		expect(changeText(row('a', { summary: summary(2) }), row('b'))).toBe('+2 unexplained');
		expect(changeText(row('a'), row('b'))).toBe('same counts as the previous run');
		expect(changeText(row('a'), row('b', { viewports: 2 }))).toBe(null);
		expect(changeText(row('a', { summary: null }), row('b'))).toBe(null);
	});
	it('keeps the file order and gives each row its change against the next older row', () => {
		const rows = runsRows([row('new', { summary: summary(1) }), row('old')]);
		expect(rows.map((r) => [r.id, r.change])).toEqual([['new', '+1 unexplained'], ['old', null]]);
		expect(runsRows(undefined)).toEqual([]);
	});
	it('offers All, With differences, Incomplete and one filter for each kind', () => {
		const rows = runsRows([row('a'), row('b', { kind: 'deploy' }), row('c', { kind: null }), row('d', { kind: 'x\u202Ey' }), row('e', { kind: 'All' }), row('f', { kind: 'single-run' })]);
		expect(filtersOf(rows).map((f) => f.id)).toEqual(['all', 'differences', 'incomplete', 'kind:update', 'kind:deploy', 'kind:single-run']);
		expect(changeText(row('a', { summary: { ...row('a').summary, unclassified: 1, match: 1 } }), row('b'))).toBe('−1 match, +1 not measured');
	});
	it('never hides a row whose counts are unknown', () => {
		const rows = runsRows([row('diff', { summary: summary(1) }), row('part', { summary: summary(0, 1) }), row('clean'), row('unknown', { summary: null, kind: 'deploy' })]);
		const ids = (filter) => filterRows(rows, filter).map((r) => r.id);
		expect(ids('all')).toEqual(['diff', 'part', 'clean', 'unknown']);
		expect(ids('differences')).toEqual(['diff', 'unknown']);
		expect(ids('incomplete')).toEqual(['part', 'unknown']);
		expect(ids('kind:update')).toEqual(['diff', 'part', 'clean', 'unknown']);
		expect(ids('kind:deploy')).toEqual(['unknown']);
	});
	it('shows the unexplained trend over at most 8 comparable rows, with a gap for unknown counts', () => {
		const rows = runsRows([
			row('r0', { summary: summary(3) }), row('x', { kind: 'deploy', summary: summary(9) }), row('r1', { summary: null }),
			...Array.from({ length: 9 }, (_, i) => row(`o${i}`, { summary: summary(1) })),
		]);
		const trend = unexplainedTrend(rows);
		expect(trend).toHaveLength(8);
		expect(trend.at(-1)).toEqual({ id: 'r0', value: 3 });
		expect(trend.at(-2)).toEqual({ id: 'r1', value: null });
		expect(trend.some((p) => p.id === 'x')).toBe(false);
		expect(unexplainedTrend([])).toEqual([]);
	});
	it('shows every count of the summary, oracle and not measured above zero (principle 1)', () => {
		const full = { unexplained: 0, explained: 0, match: 0, oracle: 1, unclassified: 1, incomplete: 2 };
		expect(countsOf(full).map((c) => `${c.value} ${c.word}`)).toEqual(['0 unexplained', '0 explained', '0 match', '1 oracle', '1 not measured', '2 incomplete']);
		expect(countsOf(null)).toEqual([]);
		expect(rowVerdict(full)).toEqual({ name: 'unclassified', word: 'not measured' });
		expect(rowVerdict({ ...full, unexplained: 1 })).toEqual({ name: 'unexplained', word: 'unexplained' });
		expect(rowVerdict(null)).toBe(null);
	});
});

