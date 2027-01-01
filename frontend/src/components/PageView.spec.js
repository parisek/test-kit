import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import PageView from './PageView.vue';
import { parseRoute } from '../state/route.js';

const ID = '2026-12-18T10-00-02-000Z-1-abcdef0';
const HASH = `sha256:${'a'.repeat(64)}`;
const complete = { state: 'complete' };
const checks = { lang: { basis: 'absolute', layer: 'package', title: 'Declared page language' }, 'text-difference': { basis: 'relative', layer: 'package', title: 'Text' } };
function show({ components = { a: null, b: null }, content, findings = [], allowlist, card = [complete], cardId = 'card', judge, behavior, a11y, overrides, extra = [], durations = [null] } = {}) {
	const reportOf = (ms) => ({
		schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, runs: [{ id: 'a', side: 'local' }, { id: 'b', side: 'stage', settingsHash: HASH }],
		meta: { generated: '2026-12-18T10:00:00.000Z', viewports: [{ id: 'desktop' }, { id: 'mobile' }] },
		entries: [
			{ id: cardId, kind: 'component', title: 'Card', viewports: card.map((screenshot, i) => ({ id: ['desktop', 'mobile'][i], artifacts: { screenshot } })) },
			{ id: 'home', kind: 'page', title: 'Home', ...(judge ? { judge } : {}), viewports: [{ id: 'desktop', ...(ms ? { durations: { a: ms, b: ms } } : {}), artifacts: { screenshot: complete, ...(content ? { content } : {}), ...(behavior ? { behavior } : {}), ...(a11y ? { a11y } : {}) }, components }, ...extra] },
		],
		findings, causes: [], checks, ...(allowlist ? { allowlist } : {}), ...(overrides ? { overrides } : {}),
	});
	const history = durations.map((ms, i) => ({ reportId: ID.replace('10-00-02', `10-00-0${9 - i}`), report: reportOf(ms) }));
	// The App writes the hash and gives the tab back (R10.26).
	const view = mount(PageView, { props: { onQuery: (hash) => { const { tab } = parseRoute(hash); view.setProps({ tab }); }, index: { reports: [{ id: ID, createdAt: '2026-12-18T10:00:02.000Z' }] }, history: { status: 'ready', history, reportsOmitted: 0 }, id: 'home' } });
	return view;
}
const tests = async (options) => {
	const view = show(options);
	await view.find('[data-tab=tests]').trigger('click');
	return view;
};
const notes = (view) => view.findAll('[data-check-note]').map((line) => line.text());
const lang = { id: 'l1', targetId: 'home', viewportId: 'desktop', artifact: 'content', checkId: 'lang', message: 'No lang on html.', location: { selector: 'html' }, evidenceFingerprint: HASH };

describe('Page screen (R10.65)', () => {
	it('never reads a cut list as an empty page (R6.51)', () => {
		const side = show({ components: { a: { state: 'complete', items: [], omitted: 37 }, b: { state: 'complete', items: [] } } });
		expect(side.find('[data-map=desktop-a]').text()).toContain('37 components are not in this report');
		expect(side.find('[data-map=desktop-a]').text()).not.toContain('No component in the server HTML');
		expect(side.find('[data-map=desktop-b]').text()).toContain('No component in the server HTML');
	});
	it('shows "incomplete" beside the class of the styleguide result (R10.61 item 2)', () => {
		const view = show({ components: { a: null, b: { state: 'complete', items: [{ id: 'card', count: 1 }] } }, card: [complete, { state: 'failed' }] });
		expect(view.find('[data-component=card] .tk-incomplete').attributes('title')).toBe('failed');
	});
	it('lists a finding with its message and place, and the allowlist entries (R10.30, R9.12)', async () => {
		const view = await tests({ content: { state: 'complete', scope: { checks: ['lang'] }, diff: { checks: 1 } }, findings: [lang],
			allowlist: [{ checkId: 'lang', targetId: 'home', fingerprint: HASH, reason: 'Old page.', owner: 'team-a', status: 'active' }] });
		expect(view.find('[data-check-finding]').text()).toMatch(/No lang on html\..*Declared page language \(lang\) · desktop · html.*explained · allowlist entry/s);
		expect(view.find('[data-allowlist-entry]').text()).toContain('Old page.');
		expect(notes(view)).toEqual([]);
	});
	it('shows the state of each result, the overrides and the other checks of the catalog (R10.30, R8.2, R8.7)', async () => {
		const a11y = { state: 'failed', diagnostic: 'The page did not load.', scope: { checks: ['axe'] }, result: { checks: 0 } };
		const view = await tests({ content: { state: 'complete', scope: { checks: ['lang'] }, diff: { checks: 1 } }, a11y, overrides: [{ checkId: 'lang', reason: 'One language.', owner: 'web' }] });
		expect(view.find('[data-absolute="a11y desktop"]').text()).toMatch(/Accessibility · desktop.*capture failed.*The page did not load\./s);
		expect(view.find('[data-catalog-check=lang]').text()).toMatch(/switched off.*Reason: One language\. Owner: web\./s);
		expect(view.text()).not.toContain('Not built yet');
	});
	it('lists no relative check among the absolute ones (R10.65 item 2)', async () => {
		const view = await tests({ content: { state: 'complete', scope: { checks: ['lang', 'text-difference'] }, diff: { checks: 2 } }, findings: [{ ...lang, checkId: 'text-difference' }] });
		expect(view.find('[data-catalog-check=text-difference]').exists()).toBe(false);
		expect(view.find('[data-no-finding]').text()).toMatch(/^No absolute check of the catalog has a finding on this page\./);
	});
	it('names a viewport whose capture failed before its checks (R8.7)', async () => {
		const view = await tests({ content: { state: 'complete', scope: { checks: ['lang'] }, diff: { checks: 1 } }, extra: [{ id: 'mobile', state: 'failed', artifacts: {} }] });
		expect(notes(view)).toEqual(['No finding in the absolute checks with a complete result.', 'mobile has no result of Content, and its measurement is failed, so findings can be absent from this list.']);
		expect(view.find('[data-catalog-check=lang]').text()).toContain('no result at mobile · no finding where it ran');
	});
	it('names a complete viewport that lacks a result (R8.7)', async () => {
		const view = await tests({ content: { state: 'complete', scope: { checks: ['lang'] }, diff: { checks: 1 } }, extra: [{ id: 'mobile', state: 'complete', artifacts: {} }] });
		expect(notes(view)).toEqual(['No finding in the absolute checks with a complete result.', 'mobile has no result of Content, so findings can be absent from this list.']);
	});
	it('says "no finding" only for a check that was measured (R8.6, R8.7)', async () => {
		expect(notes(await tests({ content: { state: 'complete', scope: { checks: ['lang'] }, diff: { checks: 1 } } }))).toEqual(['No finding of an absolute check on this page in this run.']);
		expect(notes(await tests({ content: { state: 'complete', scope: { checks: ['lang'] }, diff: { checks: 0 } } })), 'a check that did not run is not "no finding"').toEqual(['Not complete, so findings can be absent from this list: Content desktop without an executed check.']);
		expect(notes(await tests())).toEqual(['This run had no absolute check on this page.']);
		expect(notes(await tests({ content: { state: 'failed', scope: { checks: ['lang'] } } }))).toEqual(['Not complete, so findings can be absent from this list: Content desktop failed.']);
	});
	it('does not deny a finding of a result that is not complete (R8.12, R9.10)', async () => {
		const view = await tests({ content: { state: 'missing', scope: { checks: ['lang'] } }, findings: [lang] });
		expect(view.findAll('[data-check-finding]')).toHaveLength(1);
		expect(notes(view)).toEqual(['Not complete, so findings can be absent from this list: Content desktop missing.']);
	});
	it('names a finding of an oracle page "oracle"', async () => {
		const view = await tests({ content: { state: 'complete', scope: { checks: ['lang'] }, diff: { checks: 1 } }, findings: [lang], judge: 'oracle' });
		expect(view.find('[data-check-finding] .tk-verdict').attributes('data-status')).toBe('oracle');
	});
	it('marks a prefix match and shows the behavior contract of the page (R10.65 item 1)', () => {
		const items = [{ id: 'card', count: 1 }];
		const plain = show({ components: { a: null, b: { state: 'complete', items } } });
		expect(plain.find('[data-component=card]').text()).not.toContain('by prefix');
		expect(plain.find('[data-component=card] td:last-child').text()).toBe('—');
		const view = show({ cardId: 'card--wide', components: { a: null, b: { state: 'complete', items } }, behavior: { state: 'complete', result: { checks: 1 }, scope: { checks: ['behavior.card'] } } });
		expect(view.find('[data-component=card]').text()).toContain('by prefix');
		expect(view.find('[data-component=card] td:last-child').text()).toBe('match');
	});
	it('links the page in Live on each tab (R10.75)', async () => {
		const view = show();
		for (const tab of ['structure', 'tests', 'history']) {
			await view.find(`[data-tab=${tab}]`).trigger('click');
			expect(view.find('[data-open-live]').attributes('href')).toMatch(/^#live\/home\/local\/stage\/desktop/);
		}
	});
	it('says "slower than usual" on the History tab (R10.62)', async () => {
		const view = show({ durations: [5000, 2000, 2000, 2000] });
		await view.find('[data-tab=history]').trigger('click');
		expect(view.find('.tk-slower').text()).toBe('slower than usual');
	});
});

describe('The tabs of Page', () => {
	it('leaves a key with a modifier to the browser', async () => {
		const view = show();
		const press = async (init) => { await view.find('[data-tabs]').trigger('keydown', { key: 'ArrowRight', ...init }); return view.find('[aria-selected=true]').attributes('data-tab'); };
		expect(await press({ altKey: true })).toBe('structure');
		expect(await press({ metaKey: true })).toBe('structure');
		expect(await press({})).toBe('tests');
	});
});
