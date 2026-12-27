import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import LayerView from './LayerView.vue';

const a11y = { state: 'complete', evidence: { src: 'runs/b/a11y/x.json', tool: 'test-kit', version: '1.0.0', settingsHash: `sha256:${'a'.repeat(64)}` }, result: { violations: true, checks: 1 } };
const node = { result: 'incomplete', selector: '<i>b</i>', ratio: null, expected: 4.5, foreground: null, background: null, fontSizePx: 16, fontWeight: 'normal' };

describe('the site layer screen (R10.80, R10.81, R10.86)', () => {
	it('shows a row as text when no route holds its ids', () => {
		// Report data is untrusted: an id that `validId` refuses gives no link.
		const id = 'a b/<c>';
		const report = { meta: { generated: '2026-12-18T10:00:00.000Z' }, checks: {}, findings: [], runs: [], entries: [{ id, kind: 'page', viewports: [{ id: 'desktop', artifacts: { a11y } }] }] };
		const values = new Map([[JSON.stringify([id, 'desktop']), { status: 'complete', contrast: { version: 1, omitted: 0, nodes: [node] } }]]);
		const wrapper = mount(LayerView, { props: { route: { id: 'contrast', page: null }, source: { reportId: 'rep1', report }, history: { status: 'ready', history: [] }, index: { reports: [] }, layers: { reportId: 'rep1', contrast: { status: 'ready', values } } } });
		const row = wrapper.find('[data-uncomputed-row]');
		expect([row.element.tagName, row.text()]).toEqual(['SPAN', `${id} · desktop`]);
		expect(wrapper.find('[data-uncomputed] a').exists()).toBe(false);
		expect(wrapper.find('[data-uncomputed]').text()).toContain('<i>b</i>');
	});
});
