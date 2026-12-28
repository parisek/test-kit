import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adaptReport } from '../../../src/report/model.js';
import { availabilityText, cellFacts, compositionLines, evidenceTabs, allowlistRows, checkList, heightChange, reportSizes, resolveItem, sideNames, sizeText, targetOf, viewportRow } from './evidence-model.js';
import { cellResults } from './cell-model.js';
import { runItems } from './decide-model.js';

const report = adaptReport(JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8')));
const home = targetOf(report, 'home');

describe('Evidence model (R10.30)', () => {
	it('lists the viewports of the item in report order with their class', () => {
		expect(viewportRow(report, home)).toEqual([{ id: 'desktop', cls: 'unexplained', word: 'unexplained', present: true }]);
		expect(viewportRow(report, null)).toEqual([]);
	});
	it('shows a viewport of the report that the item lacks as an absent cell (R10.27)', () => {
		const wide = { ...report, meta: { ...report.meta, viewports: [...report.meta.viewports, { id: 'mobile' }] } };
		expect(viewportRow(wide, home).at(-1)).toEqual({ id: 'mobile', cls: null, word: 'missing', present: false });
		expect(viewportRow(wide, { id: '@project', viewports: [] }), 'an entry without viewport rows').toEqual([]);
		expect(resolveItem(wide, { targetId: 'home', viewportId: 'mobile' })).toMatchObject({ viewportId: 'desktop', notice: 'viewport' });
	});
	it('says what an item is composed of and where it is used (R9.5)', () => {
		const value = { entries: [{ id: 'home', title: 'Home', composedOf: ['card', { id: 'hero' }, 'card', 7, null] }, { id: 'card', title: 'Card' }, { id: 'about', composedOf: 'card' }] };
		expect(compositionLines(value, value.entries[0])).toEqual({ composedOf: 'Card, hero', usedOn: null });
		expect(compositionLines(value, value.entries[1])).toEqual({ composedOf: null, usedOn: 'Home' });
		expect(compositionLines(value, null)).toEqual({ composedOf: null, usedOn: null });
		const many = { id: 'x', composedOf: Array.from({ length: 23 }, (_, i) => `c${i}`) };
		expect(compositionLines({ entries: [many] }, many).composedOf).toMatch(/, c19 and 3 more$/);
	});
	it('reads the diagnostic and the availability of a cell as short text (R10.27)', () => {
		const target = { viewports: [
			{ id: 'a', error: 'x'.repeat(3000), availability: { a: 'served', b: 7 } },
			{ id: 'b', error: { message: 'Timeout' } },
			{ id: 'c', error: true },
			{ id: 'd' },
			{ id: 'e', state: 'failed', diagnostic: 'Capture fails.', availability: { a: 'capture-error', b: 'ok' } },
		] };
		expect(cellFacts(target, 'a')).toEqual({ error: 'x'.repeat(2000), availability: { a: 'served', b: 'unknown' } });
		expect(cellFacts(target, 'b')).toEqual({ error: 'Timeout', availability: { a: 'unknown', b: 'unknown' } });
		expect(availabilityText(cellFacts(target, 'b').availability, false), 'no availability object reads as 1.x does').toBe('Availability not measured');
		expect(cellFacts(target, 'c').error).toMatch(/no message/);
		expect(cellFacts(target, 'd')).toEqual({ error: null, availability: { a: 'unknown', b: 'unknown' } });
		expect(cellFacts(target, 'e')).toEqual({ error: 'Capture fails.', availability: { a: 'capture-error', b: 'ok' } });
		expect(cellFacts(target, 'zz')).toEqual({ error: null, availability: null });
	});
	it('names only the sides that are not ok, and two unmeasured sides as one phrase', () => {
		expect(availabilityText({ a: 'ok', b: 'http-error' }, false)).toBe('B: http-error');
		expect(availabilityText({ a: 'capture-error', b: 'unknown' }, false)).toBe('A: capture-error · B: unknown');
		expect(availabilityText({ a: 'unknown' }, false)).toBe('Availability not measured');
		expect(availabilityText({ a: 'ok', b: 'ok' }, false)).toBeNull();
		expect(availabilityText({ a: 'http-error', b: 'ok' }, true)).toBeNull();
		expect(availabilityText(null, false)).toBeNull();
	});
	it('reads a complete cell with no class as unclassified (DESIGN.md)', () => {
		const target = { id: 'status-only', viewports: [{ id: 'desktop', state: 'complete', artifacts: { status: { state: 'complete' } } }] };
		const plain = { ...report, findings: [], entries: [target] };
		expect(viewportRow(plain, target)).toEqual([{ id: 'desktop', cls: null, word: 'unclassified', present: true }]);
	});
	it('shows the finding notice and the place notice of one link together (principle 9)', () => {
		const result = resolveItem(report, { targetId: 'home', viewportId: 'mobile', findingId: 'gone' });
		expect(result.notices).toEqual(['finding', 'viewport']);
		expect(result.notice).toBe('finding');
		expect(resolveItem(report, { targetId: 'ghost' }).notices).toEqual(['item']);
	});
	it('lists the findings of an absolute check outside the evidence types in the check list (R10.30, R9.12)', () => {
		const checks = { lint: { basis: 'absolute', layer: 'package', title: 'Lint' }, shot: { basis: 'relative', layer: 'package', title: 'Pixels' } };
		const findings = [
			{ id: 'l1', targetId: 'home', artifact: 'lint', checkId: 'lint', message: 'x'.repeat(600), location: { file: 'a.js', line: 3, column: 2 } },
			{ id: 'l2', targetId: 'home', viewportId: 'desktop', artifact: 'lint', checkId: 'lint', location: { selector: 'h2' } },
			{ id: 'l3', targetId: 'home', viewportId: 'mobile', artifact: 'lint', checkId: 'lint' },
			{ id: 's1', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', checkId: 'shot' },
			{ id: 'o1', targetId: 'other', artifact: 'lint', checkId: 'lint' },
			null,
		];
		const list = checkList({ findings, checks, causes: [] }, 'home', 'desktop');
		expect(list.map((item) => item.key)).toEqual(['l1\u00000', 'l2\u00001']);
		expect(list[0].message).toHaveLength(501);
		expect(list[0]).toMatchObject({ check: 'Lint (lint)', where: 'whole item', place: 'a.js:3:2', explained: false, word: 'unexplained' });
		expect(list[1]).toMatchObject({ where: 'desktop', place: 'h2', message: 'lint reports a finding.' });
		expect(checkList(null, 'home')).toEqual([]);
		// A finding outside the evidence types that is not absolute lists too: no finding disappears (principle 1).
		const relative = checkList({ findings: [{ id: 'r1', targetId: 'home', artifact: 'lint' }], causes: [] }, 'home', 'desktop');
		expect(relative).toMatchObject([{ key: 'r1\u00000', word: 'unexplained', check: null }]);
	});
	it('says "explained · allowlist entry" for an allowlisted absolute finding, and lists the allowlist entries (R9.12)', () => {
		const HASH = `sha256:${'a'.repeat(64)}`;
		const report = {
			checks: { lint: { basis: 'absolute', layer: 'package', title: 'Lint' } },
			entries: [{ id: 'home' }], causes: [],
			findings: [{ id: 'l1', targetId: 'home', artifact: 'lint', checkId: 'lint', message: 'Unused rule.', evidenceFingerprint: HASH }],
			allowlist: [{ checkId: 'lint', targetId: 'home', fingerprint: HASH, reason: '<b>Legacy file.</b>', owner: 'team-a', status: 'active', expires: '2027-06-30' }],
		};
		expect(checkList(report, 'home', 'desktop')[0]).toMatchObject({ explained: true, word: 'explained · allowlist entry' });
		expect(allowlistRows(report, 'home')).toEqual([expect.objectContaining({ title: 'Lint', checkId: 'lint', status: 'active', reason: '<b>Legacy file.</b>', owner: 'team-a', expires: '2027-06-30', print: HASH.slice(0, 19) })]);
		expect(allowlistRows(report, 'other')).toEqual([]);
		expect(checkList({ ...report, allowlist: [] }, 'home', 'desktop')[0].word).toBe('unexplained');
	});
	it('shows a tab only for an evidence type the report indexes', () => {
		expect(evidenceTabs(report, home, 'desktop').map((tab) => tab.label)).toEqual(['Visual', 'Content']);
		expect(evidenceTabs(report, home, 'mobile')).toEqual([]);
	});
	it('resolves a link against the report and names the part it does not hold (R10.26)', () => {
		expect(resolveItem(report, { targetId: 'home', viewportId: 'desktop', artifact: 'content' })).toMatchObject({ viewportId: 'desktop', artifact: 'content', notice: null });
		expect(resolveItem(report, { targetId: 'home', viewportId: 'mobile', artifact: null })).toMatchObject({ viewportId: 'desktop', artifact: 'screenshot', notice: 'viewport' });
		expect(resolveItem(report, { targetId: 'home', viewportId: 'desktop', artifact: 'html' })).toMatchObject({ artifact: 'screenshot', notice: 'artifact' });
		expect(resolveItem(report, { targetId: 'ghost' })).toMatchObject({ missing: true, notice: 'item' });
		const finding = report.findings.find((item) => item.targetId === 'home');
		expect(finding).toBeTruthy();
		expect(resolveItem(report, { targetId: 'home', viewportId: 'desktop', artifact: null, findingId: finding.id })).toMatchObject({ target: { id: 'home' }, notice: null });
		expect(resolveItem(report, { targetId: 'home', viewportId: 'desktop', findingId: 'none' })).toMatchObject({ notice: 'finding' });
		expect(resolveItem(report, { targetId: 'home', viewportId: 'desktop', artifact: 'content', findingId: 'home-desktop' })).toMatchObject({ artifact: 'screenshot', notice: 'findingPlace' });
		const withCheck = { ...report, findings: [...report.findings, { id: 'a11y-1', targetId: 'home', viewportId: 'desktop', artifact: 'a11y' }] };
		expect(resolveItem(withCheck, { targetId: 'home', viewportId: 'desktop', artifact: null, findingId: 'a11y-1' })).toMatchObject({ artifact: 'screenshot', notice: null });
		expect(resolveItem(withCheck, { targetId: 'home', viewportId: 'desktop', artifact: 'content', findingId: 'a11y-1' })).toMatchObject({ artifact: 'content', notice: 'findingCheck' });
		// The type of the link is the type of the finding, so nothing needs a notice.
		const whole = { ...withCheck, findings: withCheck.findings.map((row) => (row.id === 'a11y-1' ? { ...row, viewportId: undefined } : row)) };
		expect(resolveItem(whole, { targetId: 'home', viewportId: 'desktop', artifact: 'a11y', findingId: 'a11y-1' }).notices).not.toContain('findingCheck');
		// R10.26: the finding opens its tab when the cell has one, from the old link without a type too.
		const tabbed = structuredClone(withCheck);
		tabbed.entries[0].viewports.find((row) => row.id === 'desktop').artifacts.a11y = { state: 'complete' };
		expect(resolveItem(tabbed, { targetId: 'home', viewportId: 'desktop', artifact: null, findingId: 'a11y-1' })).toMatchObject({ artifact: 'a11y', notice: null });
		const both = { ...tabbed, findings: whole.findings };
		for (const viewportId of ['desktop', null]) expect(resolveItem(both, { targetId: 'home', viewportId, artifact: null, findingId: 'a11y-1' }), 'a finding of the whole item too').toMatchObject({ viewportId: 'desktop', artifact: 'a11y', notice: null });
		const second = structuredClone(both);
		second.meta.viewports.push({ ...second.meta.viewports[0], id: 'mobile' });
		const [first] = second.entries[0].viewports;
		second.entries[0].viewports.push({ ...first, id: 'mobile', artifacts: { a11y: first.artifacts.a11y } });
		delete first.artifacts.a11y;
		expect(resolveItem(second, { targetId: 'home', viewportId: null, artifact: null, findingId: 'a11y-1' })).toMatchObject({ viewportId: 'mobile', artifact: 'a11y', notice: null });
		const opened = { targetId: 'home', viewportId: 'desktop', artifact: null, findingId: 'a11y-1' };
		const { rows, start } = cellResults(both, resolveItem(both, opened), runItems(both), opened);
		expect(rows[start]).toMatchObject({ artifact: 'a11y', decide: true });
		expect([checkList(withCheck, 'home', 'desktop').length, checkList(tabbed, 'home', 'desktop').length], 'a finding shows in its tab, else under Checks').toEqual([1, 0]);
		// R10.14: an omitted item takes the first valid value, the worst item first.
		expect(resolveItem(report, { targetId: null })).toMatchObject({ missing: false, target: { id: 'home' }, notice: null });
	});
});

describe('caption parts (R10.31)', () => {
	it('names the sides, with the run label when both sides are the same', () => {
		expect(sideNames(report)).toEqual({ a: 'local (before)', b: 'local (after)' });
		const runs = [{ id: 'a1', side: 'reference', label: 'x' }, { id: 'b1', side: 'styleguide', label: 'y' }];
		expect(sideNames({ runs, pair: { aRunId: 'a1', bRunId: 'b1' } })).toEqual({ a: 'reference', b: 'styleguide' });
		expect(sideNames({ runs: [], subject: { runId: 'r' } })).toEqual({ a: 'side not recorded', b: 'side not recorded' });
	});
	it('takes the sizes from diff.size with the checks of R8.18', () => {
		const sizes = reportSizes({ a: { width: 390, height: 1000 }, b: { width: 390, height: 1180 } });
		expect(heightChange(sizes)).toBe('page height +180 px');
		expect(sizeText(sizes)).toBe('A 390 × 1000 px, B 390 × 1180 px');
		expect(heightChange(reportSizes({ a: { width: 1, height: 900 }, b: { width: 1, height: 800 } }))).toBe('page height −100 px');
		expect(sizeText(reportSizes({ a: { width: 2, height: 3 }, b: { width: 2, height: 3 } }))).toBe('2 × 3 px');
		expect(reportSizes({ a: { width: -1, height: 3 }, b: { width: 2, height: 3 } })).toBeNull();
		expect(heightChange(null)).toBe('page height not recorded');
		expect(sizeText(null)).toBe('size not recorded');
	});
});
