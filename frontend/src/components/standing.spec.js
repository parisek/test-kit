import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { adaptReport, validateReport } from '../../../src/report/model.js';
import { standingView, findingWord } from '../state/standing.js';
import FindingCards from './FindingCards.vue';

// R9.15, #474 point 8 option A: a finding that a standing known difference explains shows its own state.
const HASH = 'sha256:' + 'a'.repeat(64);
const source = 'http://localhost/report.json';
const item = (extra = {}) => ({ id: 'grid-desktop', kind: 'update', sideA: 'reference', sideB: 'local', targetId: 'grid', viewportId: 'desktop', artifact: 'screenshot',
	maxRatio: 4, cause: 'own-breakpoints', reason: 'The site uses its own breakpoints.', ref: '<a href="https://example.com">docs/breakpoints.md</a>', owner: 'example-site team', status: 'active', ratio: 3.1, ...extra });
function report({ ratio = 3.1, standing = [item()] } = {}) {
	return adaptReport({
		schemaVersion: 3, meta: { matchBelow: 3, viewports: [{ id: 'desktop', width: 1280, height: 800 }] },
		runs: [{ id: 'run-a', side: 'reference', label: 'A' }, { id: 'run-b', side: 'local', label: 'B' }],
		pair: { kind: 'update', aRunId: 'run-a', bRunId: 'run-b' },
		checks: {},
		entries: [{ id: 'grid', kind: 'component', title: 'Grid', viewports: [{ id: 'desktop', state: 'complete', artifacts: { screenshot: { state: 'complete', diff: { src: 'diff.png', kind: 'screenshot', ratio, size: { a: { width: 100, height: 200 }, b: { width: 100, height: 200 } } } } } }], artifacts: {} }],
		causes: [{ id: 'screenshot-changed', title: 'Screenshot changed', known: false }], rules: {},
		findings: [{ id: 'grid-desktop', targetId: 'grid', viewportId: 'desktop', artifact: 'screenshot', causeId: 'screenshot-changed', layer: 'package', message: 'Screenshot pixels differ.', evidenceFingerprint: HASH }],
		standing,
	});
}

describe('standing known differences in the viewer (R9.15)', () => {
	it('names the state, the bound, the cause, the reason, the owner and the record as text', () => {
		const input = report();
		expect(validateReport(input)).toEqual([]);
		expect(findingWord(input, input.findings[0])).toBe('explained (standing)');
		const wrapper = mount(FindingCards, { props: { findings: input.findings, report: input, source } });
		const note = wrapper.find('.standing-note');
		expect(note.text()).toContain('Explained (standing) · ratio 3.1 % of max 4 % · own-breakpoints');
		expect(note.text()).toContain('Owner: example-site team');
		expect(note.text()).not.toContain('review due');
		// `ref` is text, never a link.
		expect(note.find('a').exists()).toBe(false);
		expect(note.find('code').text()).toBe('<a href="https://example.com">docs/breakpoints.md</a>');
		expect(wrapper.find('.status-badge.badge-explained').text()).toBe('explained (standing)');
	});
	it('says review due for a due entry', () => {
		const input = report({ standing: [item({ status: 'due', reviewBy: '2026-01-01' })] });
		expect(mount(FindingCards, { props: { findings: input.findings, report: input, source } }).find('.standing-note').text()).toContain('review due');
	});
	it('fails closed: out of bound, a forged ratio or no entry shows unexplained and no note', () => {
		for (const input of [report({ standing: [item({ status: 'out-of-bound', ratio: 5 })], ratio: 5 }), report({ ratio: 20 }), report({ standing: [] })]) {
			expect(standingView(input, input.findings[0])).toBe(null);
			expect(findingWord(input, input.findings[0])).toBe('unexplained');
			const wrapper = mount(FindingCards, { props: { findings: input.findings, report: input, source } });
			expect(wrapper.find('.standing-note').exists()).toBe(false);
			expect(wrapper.find('.status-badge.badge-unexplained').exists()).toBe(true);
		}
	});
});
