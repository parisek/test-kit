import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import PageView from './PageView.vue';

const ID = '2026-12-18T10-00-02-000Z-1-abcdef0';
const HASH = `sha256:${'a'.repeat(64)}`;
const complete = { state: 'complete' };
const checks = { lang: { basis: 'absolute', layer: 'package', title: 'Declared page language' } };
function show({ components = { a: null, b: null }, content, findings = [], allowlist, card = [complete] } = {}) {
	const report = {
		schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, runs: [{ id: 'a', side: 'local' }, { id: 'b', side: 'stage' }],
		meta: { generated: '2026-12-18T10:00:00.000Z', viewports: [{ id: 'desktop' }, { id: 'mobile' }] },
		entries: [
			{ id: 'card', kind: 'component', title: 'Card', viewports: card.map((screenshot, i) => ({ id: ['desktop', 'mobile'][i], artifacts: { screenshot } })) },
			{ id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'desktop', artifacts: { screenshot: complete, ...(content ? { content } : {}) }, components }] },
		],
		findings, causes: [], checks, ...(allowlist ? { allowlist } : {}),
	};
	return mount(PageView, { props: { index: { reports: [{ id: ID, createdAt: '2026-12-18T10:00:02.000Z' }] }, history: { status: 'ready', history: [{ reportId: ID, report }], reportsOmitted: 0 }, id: 'home' } });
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
		const view = await tests({ content: { state: 'complete', scope: { checks: ['lang'] } }, findings: [lang],
			allowlist: [{ checkId: 'lang', targetId: 'home', fingerprint: HASH, reason: 'Old page.', owner: 'team-a', status: 'active' }] });
		expect(view.find('[data-check-finding]').text()).toMatch(/No lang on html\..*Declared page language \(lang\) · desktop · html.*explained · allowlist entry/s);
		expect(view.find('[data-allowlist-entry]').text()).toContain('Old page.');
		expect(notes(view)).toEqual([]);
	});
	it('says "no finding" only for a check that was measured (R8.6, R8.7)', async () => {
		expect(notes(await tests({ content: { state: 'complete', scope: { checks: ['lang'] } } }))).toEqual(['No finding of an absolute check on this page in this run.']);
		expect(notes(await tests())).toEqual(['This run had no absolute check on this page.']);
		expect(notes(await tests({ content: { state: 'failed', scope: { checks: ['lang'] } } }))).toEqual(['Not measured, so the list says nothing about them: Content desktop failed.']);
	});
});
