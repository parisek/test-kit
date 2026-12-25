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
		// Each cell opens Evidence, also the one that has no evidence of its type.
		expect(view.tests.rows[1].cells[1].href).toBe(`#r-${ID(1)}/evidence/home/mobile`);
		expect(view.checks).toEqual([expect.objectContaining({ message: 'content reports a finding.', check: 'Declared page language (lang)', where: 'desktop', word: 'unexplained', status: 'unexplained', href: `#r-${ID(1)}/evidence/home/desktop/content/home-desktop-lang` })]);
	});
	it('shows the message, the place and the allowlist entries of the check list (R10.30, R9.12)', () => {
		const HASH = `sha256:${'a'.repeat(64)}`;
		const alt = (id, file) => ({ ...finding('home', 'desktop', 'content', 'empty-alt'), id, message: `No alt on ${file}`, location: { selector: `img.${file}` } });
		const value = { ...report({ findings: [{ ...alt('e1', 'logo'), evidenceFingerprint: HASH }, alt('e2', 'hero')], checks: { 'empty-alt': { basis: 'absolute', layer: 'package', title: 'Image alternative text' } } }),
			allowlist: [{ checkId: 'empty-alt', targetId: 'home', fingerprint: HASH, reason: 'Logo.', owner: 'team-a', status: 'active' }] };
		const view = pageView([item(1, value)], 'home');
		expect(view.checks.map((row) => [row.message, row.place, row.word])).toEqual([['No alt on logo', 'img.logo', 'explained · allowlist entry'], ['No alt on hero', 'img.hero', 'unexplained']]);
		expect(view.allowed).toMatchObject([{ checkId: 'empty-alt', reason: 'Logo.', owner: 'team-a' }]);
	});
	it('lists each component of the report and names an incomplete styleguide result (R6.51, R10.61 item 2)', () => {
		const ids = Array.from({ length: 151 }, (_, n) => `c${n}`);
		const failed = { ...card, viewports: [...card.viewports, { id: 'mobile', artifacts: { screenshot: { state: 'failed' } } }] };
		const view = pageView([item(1, report({ entries: [failed, home({ a: { state: 'complete', items: [], omitted: 37 }, b: map([...ids, 'card']) })] }))], 'home');
		const [a, b] = view.structure;
		expect([a.measured, a.items.length, a.omitted]).toEqual([true, 0, 37]);
		expect([b.items.length, b.omitted]).toEqual([152, 0]);
		expect(b.items.at(-1).result.view.incomplete).toBe('failed');
	});
	it('links a page with target-scope evidence only to its Evidence (R10.66)', () => {
		const view = pageView([item(1, report({ entries: [{ ...home(), viewports: [] }] }))], 'home');
		expect(view.tests.rows.map((row) => row.cells.map((cell) => cell.href))).toEqual([[`#r-${ID(1)}/evidence/home`]]);
		expect(view.strip.marks[0].href).toBe(`#r-${ID(1)}/evidence/home`);
	});
	it('shows the history as a run strip with the time against the median (R10.65 item 3)', () => {
		const view = pageView([item(3, report()), { reportId: ID(2), gap: true }, item(1, report({ entries: [card] }))], 'home');
		expect(view.strip.marks.map((mark) => mark.mark)).toEqual(['absent', 'gap', 'class']);
		expect(view.timeText).toBe('2.0 s · no median yet (0 runs)');
	});
});
