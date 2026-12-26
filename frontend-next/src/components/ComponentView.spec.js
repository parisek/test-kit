import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import ComponentView from './ComponentView.vue';
import { parseRoute } from '../state/route.js';

const ID = '2026-12-18T10-00-02-000Z-1-abcdef0';
const complete = { state: 'complete' };
const map = (...ids) => ({ state: 'complete', items: ids.map((id) => ({ id, count: 1 })) });
const failed = { state: 'failed', items: [] };
const entry = (id, kind, components) => ({ id, kind, title: id, viewports: [{ id: 'desktop', artifacts: { screenshot: complete }, ...(components ? { components } : {}) }] });
function show(entries) {
	const report = {
		schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, runs: [{ id: 'a', side: 'local' }, { id: 'b', side: 'stage' }],
		meta: { generated: '2026-12-18T10:00:00.000Z', viewports: [{ id: 'desktop' }] }, entries, findings: [], causes: [], checks: {},
	};
	// The App writes the hash and gives the tab and the sort back (R10.26).
	const view = mount(ComponentView, { props: { onQuery: (hash) => { const { tab, sort } = parseRoute(hash); view.setProps({ tab, sort }); }, index: { reports: [] }, history: { status: 'ready', history: [{ reportId: ID, report }], reportsOmitted: 0 }, id: 'card' } });
	return view;
}
const headings = async (entries) => {
	const view = show(entries);
	await view.find('[data-tab=where]').trigger('click');
	return view.findAll('[data-side] h2').map((title) => title.text().replace(/^.*?: /, ''));
};

describe('Component screen (R10.64)', () => {
	it('counts only pages in the headings of "Where used"', async () => {
		// A component target without a map makes no page count a lower bound.
		expect(await headings([entry('card', 'component', { a: failed, b: failed }), entry('home', 'page', { a: map('card'), b: map() })])).toEqual(['1 page', '0 pages']);
		expect(await headings([entry('card', 'component'), entry('home', 'page', { a: map('card'), b: map() }), entry('news', 'page', { a: failed, b: failed })])).toEqual(['at least 1 page', 'at least 0 pages']);
		expect(await headings([entry('card', 'component'), entry('home', 'page', { a: failed, b: failed })])).toEqual(['not measured', 'not measured']);
		// Only component targets have a map: no page is there, so none is "not measured".
		expect(await headings([entry('card', 'component', { a: map(), b: map() })])).toEqual(['0 pages', '0 pages']);
	});
	it('names the prefix of a match, and leaves a tab key with a modifier to the browser', async () => {
		const view = show([entry('card--wide', 'component')]);
		expect(view.find('[data-target="card--wide"] [title^="matched by"]').attributes('title')).toContain('the prefix card--;');
		await view.find('[data-tabs]').trigger('keydown', { key: 'ArrowRight', altKey: true });
		expect(view.find('[aria-selected=true]').attributes('data-tab')).toBe('overview');
		await view.find('[data-tabs]').trigger('keydown', { key: 'ArrowRight' });
		expect(view.find('[aria-selected=true]').attributes('data-tab')).toBe('tests');
	});
});
