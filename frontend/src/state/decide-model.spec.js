import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adaptReport } from '../../../src/report/model.js';
import { summarize } from '../../../src/report/classify.js';
import { buildRoute } from './route.js';
import { changeWord, deltaLine, evidenceRoute, fixedSince, placeText, runItems, comparesRuns, runSentenceParts } from './decide-model.js';

const raw = JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8'));
const report = adaptReport(raw);
const time = (iso) => `T(${iso})`;

const runSentence = (items) => runSentenceParts(items).map((part) => part.text).join(' · ');

describe('Finished run model (R10.43)', () => {
	it('sorts the scopes of a report by class, in report order', () => {
		const items = runItems(report);
		expect(items.toDecide.map((item) => [item.targetId, item.viewportId, item.artifact, item.change])).toEqual([
			['home', 'desktop', 'screenshot', 'pixel difference 0.5%'],
			['home', 'desktop', 'content', '1 finding'],
		]);
		expect([items.explained, items.match, items.matchCells]).toEqual([[], 0, 0]);
		// The fixture has no lint result for the target: a scope at target scope that was not measured.
		expect(items.notMeasured).toEqual([expect.objectContaining({ targetId: 'home', viewportId: null, artifact: 'lint', word: 'missing' })]);
		expect(runSentence(items)).toBe('2 unexplained results in 1 item · 1 result not measured in 1 item');
		expect(runSentenceParts(items).map((part) => part.status)).toEqual(['unexplained', 'incomplete']);
	});
	it('lists a scope that is not complete as not measured, never as match (principle 1)', () => {
		const target = { id: 'about', title: 'About', viewports: [{ id: 'desktop', state: 'failed', artifacts: { screenshot: { state: 'failed' } } }] };
		const items = runItems({ ...report, entries: [...report.entries, target] });
		expect(items.notMeasured.slice(1)).toEqual([expect.objectContaining({ targetId: 'about', viewportId: 'desktop', artifact: 'screenshot', word: 'capture failed', cls: null })]);
		expect(runSentence(items)).toBe('2 unexplained results in 1 item · 2 results not measured in 2 items');
	});
	it('reads a legacy row without artifacts as one screenshot scope, never as no result', () => {
		const legacy = { id: 'old', title: 'Old', viewports: [{ id: 'desktop', ratio: 4 }, { id: 'mobile', state: 'failed', artifacts: {} }] };
		const items = runItems({ ...report, findings: [{ id: 'old-desktop', targetId: 'old', viewportId: 'desktop', artifact: 'screenshot' }], entries: [legacy] });
		expect(items.toDecide.map((item) => [item.viewportId, item.artifact, item.change])).toEqual([['desktop', 'screenshot', 'pixel difference 4%']]);
		expect(items.notMeasured.map((item) => [item.viewportId, item.artifact])).toEqual([['mobile', 'screenshot']]);
	});
	it('lists a finding whose artifact the target does not index, and never twice', () => {
		const target = { id: 'about', title: 'About', viewports: [{ id: 'desktop', state: 'complete', artifacts: { a11y: { state: 'complete', result: { checks: 1 } } } }] };
		const finding = (artifact, viewportId) => ({ id: `${artifact}-${viewportId}`, targetId: 'about', viewportId, artifact });
		const run = (findings) => runItems({ ...report, findings, entries: [target] });
		expect(run([finding('layout', 'desktop')]).toDecide).toEqual([expect.objectContaining({ viewportId: 'desktop', artifact: 'layout', cls: 'unexplained', change: '1 finding' })]);
		expect(run([finding('a11y', null)]).toDecide.map((item) => [item.viewportId, item.artifact])).toEqual([['desktop', 'a11y']]);
		// A screenshot finding counts while its cell has a class (`cellClass`); in a failed cell it was not measured (R8.7).
		expect(run([finding('screenshot', 'desktop')]).toDecide.map((item) => item.artifact)).toEqual(['screenshot']);
		target.viewports[0].state = 'failed';
		const failed = run([finding('screenshot', 'desktop')]);
		expect([failed.toDecide.length, failed.notMeasured.map((item) => item.word)]).toEqual([0, ['capture failed', 'missing']]);
	});
	it('lists a measured finding of a scope that is not complete, next to "not measured" (R8.12)', () => {
		const target = (state) => ({ id: 'about', title: 'About', viewports: [{ id: 'desktop', state: 'complete', artifacts: { content: { state, diff: { checks: 2 } } } }] });
		const finding = { id: 'f', targetId: 'about', viewportId: 'desktop', artifact: 'content' };
		const items = runItems({ ...report, findings: [finding], entries: [target('missing')] });
		expect(items.toDecide).toEqual([expect.objectContaining({ artifact: 'content', cls: 'unexplained', change: '1 finding, the other checks are missing' })]);
		expect(items.notMeasured.map((item) => item.artifact)).toEqual(['content']);
		expect(runItems({ ...report, findings: [], entries: [target('missing')] }).toDecide).toEqual([]);
	});
	it('never reads better than the counts of Runs (R8.7, R8.12, R11.6)', () => {
		const checked = [];
		for (const artifact of ['screenshot', 'html', 'status', 'content', 'a11y', 'behavior', 'layout', 'lint', 'site-files']) for (const viewportId of ['desktop', null])
			for (const place of ['row', 'target', 'none']) for (const state of ['complete', 'missing', 'failed', 'incompatible']) for (const checks of [0, 2]) for (const cell of ['complete', 'failed']) {
				const index = { [artifact]: { state, result: { checks } } };
				const target = { id: 'about', title: 'About', ...(place === 'target' ? { artifacts: index } : {}), viewports: [{ id: 'desktop', state: cell, artifacts: { ...(place === 'row' ? index : { screenshot: { state: 'complete' } }) } }] };
				const value = { ...report, findings: [{ id: 'f', targetId: 'about', viewportId, artifact }], entries: [target] };
				for (const report2 of [value, { ...value, findings: [] }]) {
					const { counts } = summarize(report2), items = runItems(report2);
					const name = [artifact, String(viewportId), place, state, checks, cell, report2.findings.length].join(' ');
					// In a failed cell the page may list more: a complete artifact keeps its own class (R11.6).
					if (counts.unexplained > 0 ? !items.toDecide.length : cell === 'complete' && items.toDecide.length) checked.push(`decide: ${name}`);
					if (counts.incomplete > 0 && !items.notMeasured.length) checked.push(`not measured: ${name}`);
					if (runSentence(items).startsWith('Nothing changed') && counts.match !== 1) checked.push(`match: ${name}`);
				}
			}
		// Status evidence has no target scope (R9.9). In that one impossible case the page shows the finding all the same.
		expect(checked).toEqual(['decide: status null target complete 0 complete 1']);
	});
	it('lists a failed cell whose artifacts are complete, and a target without a scope, as not measured (principle 1)', () => {
		const target = { id: 'about', title: 'About', viewports: [{ id: 'desktop', state: 'failed', artifacts: { html: { state: 'complete' } } }] };
		const items = runItems({ ...report, findings: [], entries: [target, { id: 'empty', title: 'Empty', viewports: [] }] });
		expect(items.notMeasured.map((item) => [item.targetId, placeText(item), item.word])).toEqual([['about', 'desktop', 'capture failed'], ['empty', 'whole item', 'missing']]);
		expect(runSentence(items)).toBe('2 results not measured in 2 items');
	});
	it('counts the matching scopes outside a matching cell', () => {
		const target = { id: 'about', title: 'About', artifacts: { lint: { state: 'complete', result: { checks: 3 } } }, viewports: [{ id: 'desktop', state: 'complete', artifacts: { screenshot: { state: 'complete' }, html: { state: 'complete' } } }] };
		const items = runItems({ ...report, findings: [{ id: 'f', targetId: 'about', viewportId: 'desktop', artifact: 'html' }], entries: [target] });
		expect([items.match, items.matchCells, items.matchOther]).toEqual([2, 0, 2]);
	});
	it('counts a scope without a difference in a cell that is not complete, never as a match (principle 1)', () => {
		const target = { id: 'about', title: 'About', viewports: [{ id: 'desktop', state: 'complete', artifacts: { screenshot: { state: 'failed' }, html: { state: 'complete' }, status: { state: 'complete' } } }] };
		const items = runItems({ ...report, findings: [], entries: [target] });
		expect([items.match, items.matchOther, items.matchIncomplete]).toEqual([0, 0, 1]);
	});
	it('says of an incomplete scope with findings that they are listed above', () => {
		const target = { id: 'about', title: 'About', viewports: [{ id: 'desktop', state: 'complete', artifacts: { content: { state: 'missing' }, a11y: { state: 'missing' } } }] };
		const items = runItems({ ...report, findings: [{ id: 'f', targetId: 'about', viewportId: 'desktop', artifact: 'content' }], entries: [target] });
		expect(items.toDecide).toHaveLength(1);
		expect(items.notMeasured.map((item) => item.word)).toEqual(['missing, its findings are listed above', 'missing']);
	});
	it('says "Nothing changed" only when every scope matches', () => {
		expect(runSentence({ toDecide: [], explained: [], notMeasured: [], match: 4, oracle: 0, unclassified: 0 })).toBe('Nothing changed · 4 results match');
		// A report of one run compares nothing (R9.7).
		expect(runSentenceParts({ toDecide: [], explained: [], notMeasured: [], match: 4, oracle: 0, unclassified: 0 }, { compared: false })[0].text).toBe('No finding');
		const pair = (artifacts) => ({ pair: { aRunId: 'a', bRunId: 'b' }, checks: { outline: { basis: 'absolute' }, text: { basis: 'relative' } }, entries: [{ id: 'home', viewports: [{ id: 'desktop', artifacts }] }] });
		expect(comparesRuns(pair({ content: { scope: { checks: ['outline'] } } })), 'an absolute check judges one run').toBe(false);
		expect(comparesRuns(pair({ content: { scope: { checks: ['outline', 'text'] } } }))).toBe(true);
		expect(comparesRuns(pair({ screenshot: {} }))).toBe(true);
		expect(comparesRuns({ ...pair({ screenshot: {} }), pair: null, subject: { runId: 'b' } })).toBe(false);
		// DESIGN.md "Color": each count of the sentence carries its verdict status.
		expect(runSentenceParts({ toDecide: [], explained: [], notMeasured: [], match: 4, oracle: 0, unclassified: 0 }).map((part) => part.status)).toEqual([null, 'match']);
		expect(runSentence({ toDecide: [], explained: [], notMeasured: [], match: 4, oracle: 0, unclassified: 1 })).toBe('1 unclassified result · 4 results match');
		expect(runSentence({ toDecide: [], explained: [], notMeasured: [], match: 0, oracle: 0, unclassified: 0 })).toBe('The report holds no result');
	});
	it('writes the delta line only for a complete delta, with the new baseline next to fixed (R9.22)', () => {
		expect(deltaLine(report.delta, time)).toBe('vs T(2026-12-01T10:05:00.000Z): 1 new');
		const counts = { fixed: 2, new: 0, changed: 1, open: 1, unmeasured: 1, explained: 0, unchanged: 0, added: 0, gone: 0, skipped: 0 };
		expect(deltaLine({ ...report.delta, counts, baselineChanged: true }, time)).toBe('vs T(2026-12-01T10:05:00.000Z): 2 fixed (new baseline) · 1 changed · 1 still open · 1 not measured');
		expect(deltaLine({ ...report.delta, counts: { ...counts, fixed: 0, changed: 0, open: 0, unmeasured: 0 } }, time)).toMatch(/: no change$/);
		// R10.43: the line shows only for a complete delta; an incompatible delta shows no line, never "no change" (R9.20).
		expect(deltaLine({ state: 'incompatible', counts: null, since: { reportId: 'r1', generated: 'x' } }, time)).toBeNull();
		expect(deltaLine({ state: 'incompatible', counts: null, since: { reportId: null, generated: null } }, time)).toBeNull();
		expect(deltaLine({ state: 'incompatible', counts: { fixed: 2 }, since: { reportId: 'r1', generated: 'x' } }, time), 'counts of an incompatible delta never show').toBeNull();
		const others = { ...counts, fixed: 0, changed: 0, open: 0, unmeasured: 0, explained: 2, added: 3, gone: 4, skipped: 1 };
		expect(deltaLine({ ...report.delta, counts: others }, time)).toBe('vs T(2026-12-01T10:05:00.000Z): 2 explained · 3 added · 4 gone · 1 oracle or unclassified');
		expect(deltaLine(undefined, time)).toBeNull();
	});
	it('names the change of a card against the previous run', () => {
		expect(changeWord(report.delta, { targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' })).toBe('new');
		expect(changeWord(report.delta, { targetId: 'home', viewportId: 'desktop', artifact: 'content' })).toBeNull();
		expect(changeWord({ ...report.delta, state: 'incompatible' }, { targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' })).toBeNull();
	});
	it('lists fixed items with the baseline flag and counts the fixed items the report cut', () => {
		// R9.22: a cut drops fixed items first, so the count is counts.fixed minus the fixed items listed, not itemsOmitted.
		const delta = { ...report.delta, baselineChanged: true, itemsOmitted: 7, counts: { ...report.delta.counts, fixed: 4 }, items: [{ status: 'fixed', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' }, { status: 'new', targetId: 'x' }, null, { status: 'fixed', targetId: 7 }] };
		expect(fixedSince(delta)).toEqual({ items: [{ targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', baselineChanged: true }], omitted: 3 });
		expect(fixedSince(null)).toEqual({ items: [], omitted: 0 });
		expect(fixedSince({ ...delta, state: 'incompatible' }).items).toEqual([]);
	});
	it('links the evidence of each item, also of a type without an evidence tab (R10.43, R10.63)', () => {
		const link = (item) => buildRoute(evidenceRoute(item, 'rep2'));
		expect(link({ targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' })).toBe('#r-rep2/evidence/home/desktop/screenshot');
		expect(link({ targetId: 'home', viewportId: 'desktop', artifact: 'console' })).toBe('#r-rep2/evidence/home/desktop');
		expect(link({ targetId: 'home', viewportId: 'desktop', artifact: 'layout' })).toBe('#r-rep2/evidence/home/desktop/layout');
		expect(link({ targetId: 'home', viewportId: null, artifact: 'lint' })).toBe('#r-rep2/evidence/home');
	});
	it('names the place of an item, also at target scope', () => {
		expect(placeText({ viewportId: 'desktop', artifact: 'screenshot' })).toBe('desktop · Visual');
		expect(placeText({ viewportId: null, artifact: 'lint' })).toBe('whole item · Lint');
		expect(placeText({ viewportId: 'desktop', artifact: null })).toBe('desktop');
	});
});
