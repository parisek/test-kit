import { describe, expect, it } from 'vitest';
import { pageView } from './page-model.js';

const ID = (n) => `2026-12-18T10-00-${String(n).padStart(2, '0')}-000Z-1-abcdef0`;
const complete = { state: 'complete' };
const map = (items) => ({ state: 'complete', items: items.map((id) => ({ id, count: 2 })) });
const card = { id: 'card', kind: 'component', title: 'Card', viewports: [{ id: 'desktop', artifacts: { screenshot: complete } }] };
const behavior = { state: 'complete', result: { checks: 1 }, scope: { checks: ['behavior.card'] } };
const home = (components = { a: map(['card']), b: map(['card', 'nav']) }) => ({ id: 'home', kind: 'page', title: 'Home', viewports: [
	{ id: 'desktop', artifacts: { screenshot: complete, behavior }, durations: { a: 1000, b: 1000 }, components },
	{ id: 'mobile', artifacts: { screenshot: complete }, durations: { a: 1000, b: 1000 }, components: { a: { state: 'failed', items: [] }, b: map([]) } },
], artifacts: { lint: { state: 'complete', result: { checks: 1 } } } });
function report({ entries = [card, home()], findings = [], checks = {} } = {}) {
	return {
		schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' },
		runs: [{ id: 'a', side: 'local' }, { id: 'b', side: 'stage' }],
		meta: { generated: '2026-12-18T10:00:00.000Z', viewports: [{ id: 'desktop' }, { id: 'mobile' }] },
		entries, findings, causes: [], checks: { screenshot: { basis: 'relative', layer: 'package', title: 'Screenshot difference' }, ...checks },
	};
}
const finding = (targetId, viewportId, artifact, checkId = artifact) => ({ id: `${targetId}-${viewportId}-${checkId}`, targetId, viewportId, artifact, checkId });
const item = (n, value) => ({ reportId: ID(n), report: value });

describe('Page model (R10.65, R10.66, R10.67)', () => {
	it('returns null without a report and missing for an id that is not a page of the last finished run', () => {
		expect(pageView([{ reportId: ID(1), gap: true }], 'home')).toBeNull();
		expect(pageView([item(1, report())], 'card')).toEqual({ missing: true, reportId: ID(1) });
	});
	it('lists the map for each viewport and side with the styleguide result and the contract (R10.65 item 1)', () => {
		const view = pageView([item(1, report({ findings: [finding('card', 'desktop', 'screenshot')] }))], 'home');
		expect(view.hasMap).toBe(true);
		const desktopB = view.structure.find((side) => side.viewportId === 'desktop' && side.side === 'b');
		expect(desktopB.items.map((entry) => [entry.id, entry.href, entry.result?.view.word ?? null, entry.contract?.word ?? null])).toEqual([
			['card', '#component/card', 'unexplained', 'match'],
			['nav', '#component/nav', null, null],
		]);
		expect(view.structure.find((side) => side.viewportId === 'mobile' && side.side === 'a')).toMatchObject({ measured: false, state: 'failed' });
	});
	it('says that a report has no component map', () => {
		const plain = { ...home(), viewports: home().viewports.map(({ components, ...row }) => row) };
		expect(pageView([item(1, report({ entries: [plain] }))], 'home').hasMap).toBe(false);
	});
	it('gives each test type a cell for each viewport, a target-scope type one cell, and the absolute check list (R10.65 item 2)', () => {
		const view = pageView([item(1, report({ findings: [finding('home', 'desktop', 'content', 'lang')], checks: { lang: { basis: 'absolute', layer: 'package', title: 'Declared page language' } } }))], 'home');
		expect(view.tests.viewports).toEqual(['desktop', 'mobile']);
		expect(view.tests.rows.map((row) => [row.kind, row.cells.length])).toEqual([['screenshot', 2], ['behavior', 2], ['lint', 1]]);
		expect(view.tests.rows[0].cells[0].href).toBe(`#r-${ID(1)}/evidence/home/desktop/screenshot`);
		expect(view.tests.rows[1].cells[1].view.kind).toBe('not-selected');
		expect(view.checks).toEqual([{ key: 'home-desktop-lang-0', check: 'Declared page language', viewportId: 'desktop', view: expect.objectContaining({ word: 'unexplained' }), href: `#r-${ID(1)}/evidence/home/desktop/content/home-desktop-lang` }]);
	});
	it('shows the history as a run strip with the time against the median (R10.65 item 3)', () => {
		const view = pageView([item(3, report()), { reportId: ID(2), gap: true }, item(1, report({ entries: [card] }))], 'home');
		expect(view.strip.marks.map((mark) => mark.mark)).toEqual(['absent', 'gap', 'class']);
		expect(view.timeText).toBe('2.0 s · no median yet (0 runs)');
	});
});
