import { describe, expect, it } from 'vitest';
import { changeText, countsOf, durationTrend, filterRows, formatDuration, formatRatio, reportDuration, filtersOf, rowDetail, rowRecord, rowVerdict, shortId, runsRows, sameScope, unexplainedTrend } from './runs-model.js';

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
		const rows = runsRows([row('a'), row('b', { kind: 'deploy' }), row('c', { kind: null }), row('f', { kind: 'single-run' })]);
		expect(filtersOf(rows).map((f) => f.id)).toEqual(['all', 'differences', 'incomplete', 'kind:update', 'kind:deploy', 'kind:single-run']);
		expect(changeText(row('a', { summary: { ...row('a').summary, unclassified: 1, match: 1 } }), row('b'))).toBe('−1 match, +1 unclassified');
	});
	it('gives each kind of the file a filter, also one that this viewer does not know (R10.25)', () => {
		expect(filtersOf([row('a', { kind: 'later-kind' }), row('b'), row('c', { kind: 'All' }), row('d', { kind: null }), row('e', { kind: '' })]).slice(3)).toEqual([
			{ id: 'kind:update', label: 'update' }, { id: 'kind:', label: 'Kind: ""' }, { id: 'kind:All', label: 'Kind: All' }, { id: 'kind:later-kind', label: 'Kind: later-kind' },
		]);
		expect(filtersOf(['empty', '', ' ', '\t', 'a', 'a ', '"a "'].map((kind, i) => row(`r${i}`, { kind }))).slice(3).map((f) => f.label)).toEqual(
			['Kind: ""', 'Kind: "\\t"', 'Kind: " "', 'Kind: "\\"a \\""', 'Kind: a', 'Kind: "a "', 'Kind: empty']);
		const many = Array.from({ length: 13 }, (_, i) => row(`r${i}`, { kind: `k${i}` }));
		expect(filtersOf(many)).toHaveLength(16);
		for (const { id, kind } of many) expect(filterRows(many, `kind:${kind}`).map((item) => item.id)).toEqual([id]);
	});
	it('says how much a report covers', () => {
		expect(rowDetail(row('a'))).toBe('2 targets, 1 viewport');
		expect(rowDetail(row('a', { targets: null, viewports: null }))).toBe('targets unknown');
	});
	it('names a row by its kind and a short identifier (DESIGN.md, Comparison row)', () => {
		expect(rowRecord(row('rep1'))).toBe('update rep1');
		expect(rowRecord(row('rep1', { kind: 'later-kind' }))).toBe('rep1');
		expect(shortId('a'.repeat(20) + 'b'.repeat(20))).toBe(`${'a'.repeat(16)}…${'b'.repeat(15)}`);
	});
	it('reads a report id with the name of an object method as not read yet', () => {
		expect(durationTrend([{ id: 'constructor' }, { id: 'a' }], { a: 1 })).toEqual({ state: 'loading', points: [] });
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
	it('shows every count of the summary, oracle and unclassified above zero (principle 1)', () => {
		const full = { unexplained: 0, explained: 0, match: 0, oracle: 1, unclassified: 1, incomplete: 2 };
		expect(countsOf(full).map((c) => `${c.value} ${c.word}`)).toEqual(['0 match', '0 explained', '0 unexplained', '1 oracle', '1 unclassified', '2 incomplete']);
		expect(countsOf(null)).toEqual([]);
		expect(rowVerdict(full)).toEqual({ name: 'unclassified', word: 'unclassified' });
		expect(rowVerdict({ ...full, unexplained: 1 })).toEqual({ name: 'unexplained', word: 'unexplained' });
		expect(rowVerdict(null)).toBe(null);
	});
	it('reads the run time of the newest run of a report, else a gap (R10.25, R6.41)', () => {
		const pair = { pair: { bRunId: 'b' }, runs: [{ id: 'a', durationMs: 1000 }, { id: 'b', durationMs: 2500 }] };
		expect(reportDuration(pair)).toBe(2500);
		expect(reportDuration({ subject: { runId: 'a' }, runs: [{ id: 'a', durationMs: 7 }] })).toBe(7);
		for (const bad of [null, {}, { pair: { bRunId: 'b' }, runs: [{ id: 'b', durationMs: null }] }, { pair: { bRunId: 'b' }, runs: [{ id: 'b', durationMs: -1 }] }, { pair: { bRunId: 'b' }, runs: [{ id: 'b', durationMs: 1.5 }] }, { pair: { bRunId: 'x' }, runs: pair.runs }]) {
			expect(reportDuration(bad)).toBe(null);
		}
	});
	it('shows the run time over the trend rows, waits for every read, and says when none is recorded', () => {
		const trend = [{ id: 'a' }, { id: 'b' }];
		expect(durationTrend(trend, { a: 1000 })).toEqual({ state: 'loading', points: [] });
		expect(durationTrend(trend, { a: null, b: null })).toEqual({ state: 'none', points: [] });
		expect(durationTrend(trend, { a: null, b: 61500 })).toEqual({ state: 'ready', points: [{ id: 'a', value: null }, { id: 'b', value: 61500 }] });
		expect(formatDuration(1234)).toBe('1.2 s');
		expect(formatDuration(61500)).toBe('1 min 2 s');
		expect(formatDuration(null)).toBe('unknown');
		expect(formatDuration(59960)).toBe('1 min 0 s');
		expect(formatDuration(119600)).toBe('2 min 0 s');
		expect(formatDuration(59940)).toBe('59.9 s');
	});
});

describe('formatRatio (as 1.x)', () => {
	it('never reads 0 above zero or 100 below a full change', () => {
		expect(formatRatio(0.001)).toBe('<0.01%');
		expect(formatRatio(99.999)).toBe('>99.99%');
		expect(formatRatio(1.234)).toBe('1.23%');
		expect(formatRatio(0)).toBe('0%');
		expect(formatRatio(Number.NaN)).toBeNull();
	});
});
