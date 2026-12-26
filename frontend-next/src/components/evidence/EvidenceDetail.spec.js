import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHECK_VERSION } from '../../../../src/checks/index.js';
import EvidenceDetail from './EvidenceDetail.vue';

const SOURCE = 'http://localhost:3000/store/reports/rep2/report.json';
const index = (more = {}) => ({ state: 'complete', a: { src: 'runs/a/x.json' }, b: { src: 'https://example.com/x.json' }, diff: { src: 'diff/x.json' }, ...more });
const make = (kind, artifact = index(), report = { rules: {} }) => mount(EvidenceDetail, { props: { report, targetId: 'home', kind, label: kind, artifact, source: SOURCE, sides: { a: 'local (before)', b: 'local (after)' } } });
const answer = (body) => vi.stubGlobal('fetch', vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body))));
const settle = async (wrapper) => { await vi.waitFor(() => expect(wrapper.find('[data-detail-loading]').exists()).toBe(false)); await flushPromises(); };
const result = (state, more = {}) => ({ state, ...more });
const steps = (count, state = 'same') => ({ state: 'complete', changed: state !== 'same', steps: Array.from({ length: count }, (_, i) => ({ id: `menu-${i}`, title: `<b>Menu ${i}</b>`, contract: 'menu', state, resultA: result('complete', { result: 1 }), resultB: result('complete', { result: state === 'same' ? 1 : 2, evidence: { screenshot: `runs/b/menu-${i}.png` } }) })) });

afterEach(() => vi.unstubAllGlobals());

describe('EvidenceDetail (R10.30, R10.32)', () => {
	it('asks only for the comparison file inside the folder of the report, and links only such files (R10.6)', async () => {
		answer({ changed: false, a: { statusCode: 200, finalPath: '/', redirects: [], assets: { requests: 1, failed: 0, httpErrors: 0 } }, b: { statusCode: 200, finalPath: '/', redirects: [], assets: { requests: 2, failed: 0, httpErrors: 0 } } });
		const wrapper = make('status');
		await settle(wrapper);
		expect(String(fetch.mock.calls[0][0])).toBe('http://localhost:3000/store/reports/rep2/diff/x.json');
		expect(wrapper.findAll('[data-file]').map((file) => file.attributes('data-file'))).toEqual(['a', 'diff']);
		expect(wrapper.find('[data-status-sentence]').text()).toBe('Status code, final path and redirect chain are equal.');
		expect(wrapper.find('[data-status-row=requests] td:last-child').text()).toBe('not compared');
		expect(wrapper.find('[data-status-row=statusCode] td:last-child').text()).toBe('same');
		wrapper.unmount();
		answer({});
		const outside = make('status', index({ diff: { src: '../../secret.json' } }));
		await settle(outside);
		expect(fetch).not.toHaveBeenCalled();
		expect(outside.find('[data-detail-error]').exists()).toBe(true);
		outside.unmount();
	});
	it('shows no result for a file that the validator refuses, and says so', async () => {
		for (const body of ['<html>', { changed: true, steps: [] }, { state: 'complete', changed: false, steps: [{ id: '../x' }] }]) {
			answer(body);
			const wrapper = make('behavior');
			await settle(wrapper);
			expect(wrapper.find('[data-detail-error]').text()).toContain('This is not a verdict.');
			expect(wrapper.find('[data-step-table]').exists()).toBe(false);
			wrapper.unmount();
		}
	});
	it('says that the report names no comparison file, with the reason of the report', () => {
		const wrapper = make('html', { state: 'missing', diagnostic: 'The html artifact was not selected.', diff: null });
		expect(wrapper.find('[data-detail-state]').text()).toBe('A part of this evidence is missing. The html artifact was not selected. Incomplete is not a verdict.');
		expect(wrapper.find('[data-detail-none]').exists()).toBe(true);
		wrapper.unmount();
	});
	it('links the raw Lighthouse reports also without a comparison file (R10.34)', () => {
		const wrapper = make('lighthouse', { state: 'failed', diff: null, b: { src: 'runs/b/lh.json', reports: [{ html: { src: 'runs/b/lh-1.html' }, json: { src: '../../lh-1.json' } }] } });
		expect(wrapper.find('[data-detail-none]').exists()).toBe(true);
		expect(wrapper.findAll('[data-speed-reports] a').map((link) => [link.text(), link.attributes('download')])).toEqual([['HTML', 'lighthouse-b-1.html']]);
		expect(wrapper.find('[data-no-reports=a]').exists()).toBe(true);
		wrapper.unmount();
	});
	it('folds the equal steps and shows a long table in parts, each value as text', async () => {
		answer(steps(60));
		const wrapper = make('behavior');
		await settle(wrapper);
		expect(wrapper.find('[data-steps-sentence]').text()).toBe('60 steps: 60 the same on both sides.');
		expect(wrapper.find('[data-step-table]').exists()).toBe(false);
		await wrapper.find('[data-steps-same]').trigger('click');
		expect(wrapper.findAll('[data-step]')).toHaveLength(50);
		await wrapper.find('[data-steps-more]').trigger('click');
		expect(wrapper.findAll('[data-step]')).toHaveLength(60);
		expect(wrapper.find('[data-step=menu-0] th').text()).toContain('<b>Menu 0</b>');
		expect(wrapper.find('[data-step=menu-0] [data-step-image]').attributes('href')).toBe('http://localhost:3000/store/reports/rep2/runs/b/menu-0.png');
		wrapper.unmount();
	});
	it('copies the trace command, and says when the browser refuses', async () => {
		answer({ ...steps(1), traceA: 'runs/a/trace.zip', traceB: null });
		const wrapper = make('behavior');
		await settle(wrapper);
		const writeText = vi.fn(async () => {});
		vi.stubGlobal('navigator', { clipboard: { writeText } });
		await wrapper.find('[data-trace-copy=a]').trigger('click');
		await flushPromises();
		expect(writeText).toHaveBeenCalledWith('npx playwright show-trace runs/a/trace.zip');
		expect(wrapper.find('[data-trace-status]').text()).toBe('Copied the command for A.');
		writeText.mockRejectedValue(new Error('no'));
		await wrapper.find('[data-trace-copy=a]').trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-trace-status]').text()).toContain('refused the copy');
		wrapper.unmount();
	});
	it('shows a step that both sides skipped with its reason', async () => {
		const side = result('skipped', { reason: 'No contract marker on this target.' });
		const data = steps(1);
		answer({ ...data, steps: [...data.steps, { id: 'dialog', title: 'dialog', contract: 'dialog', state: 'same', resultA: side, resultB: side }] });
		const wrapper = make('behavior');
		await settle(wrapper);
		expect(wrapper.find('[data-steps-sentence]').text()).toBe('2 steps: 1 skipped on both sides, 1 the same on both sides.');
		expect(wrapper.find('[data-step=dialog]').text()).toContain('No contract marker on this target.');
		expect(wrapper.find('[data-steps-skipped]').exists()).toBe(true);
		wrapper.unmount();
	});
	it('keeps the keyboard focus when a button goes away', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
		const wrapper = mount(EvidenceDetail, { attachTo: document.body, props: { report: { rules: {} }, targetId: 'home', kind: 'behavior', label: 'Behavior', artifact: index(), source: SOURCE, sides: { a: 'a', b: 'b' } } });
		await settle(wrapper);
		answer(steps(60));
		wrapper.find('[data-detail-retry]').element.focus();
		await wrapper.find('[data-detail-retry]').trigger('click');
		await vi.waitFor(() => expect(wrapper.find('[data-steps-same]').exists()).toBe(true));
		expect(document.activeElement).toBe(wrapper.find('[data-detail]').element);
		await wrapper.find('[data-steps-same]').trigger('click');
		wrapper.find('[data-steps-more]').element.focus();
		await wrapper.find('[data-steps-more]').trigger('click');
		await flushPromises();
		expect(document.activeElement).toBe(wrapper.find('[aria-label="Behavior steps"]').element);
		wrapper.unmount();
	});
	it('shows a selected content check without an outcome as missing (R9.10)', async () => {
		const empty = { schemaVersion: 1, checkVersion: CHECK_VERSION, changed: false, incomplete: false, checks: [], findings: [] };
		const seen = async (artifact) => {
			answer(empty);
			const wrapper = make('content', artifact);
			await settle(wrapper);
			const found = ['data-content-missing', 'data-content-none', 'data-content-unknown'].filter((name) => wrapper.find(`[${name}]`).exists());
			wrapper.unmount();
			return found;
		};
		expect(await seen(index({ scope: { checks: ['lang'] } }))).toEqual(['data-content-missing']);
		expect(await seen(index({ scope: { checks: [] } }))).toEqual(['data-content-none']);
		expect(await seen(index())).toEqual(['data-content-unknown']);
	});
	it('shows the rules that fired and folds the others (R8.6)', async () => {
		const hash = `sha256:${'a'.repeat(64)}`;
		answer({ changed: false, method: 'prefix-suffix-replacement', removedLines: 0, addedLines: 0, displayedLines: 0, omittedLines: 0, lines: [], rawChanged: false, normalization: { policyHash: hash, rawA: hash, rawB: hash, fired: [], scoped: [], diagnostics: [] } });
		const rule = (text) => ({ text, evidence: 'Seen in both responses.', applies: { artifacts: ['html'], targets: ['home'] } });
		const wrapper = make('html', index({ diff: { src: 'diff/x.json', firedRuleIds: ['nonce'] } }), { rules: { build: rule('Build ID'), nonce: rule('Nonce') } });
		await settle(wrapper);
		expect(wrapper.find('[data-html-fired] [data-rule=nonce]').text()).toContain('Seen in both responses.');
		expect(wrapper.find('details[data-html-rules]').findAll('[data-rule]').map((el) => el.attributes('data-rule'))).toEqual(['build']);
		wrapper.unmount();
	});
	it('switches the HTML text between the rules and the raw response', async () => {
		const line = (kind, text) => ({ kind, line: 1, text, truncated: false });
		const window = (changed, lines) => ({ changed, method: 'prefix-suffix-replacement', removedLines: lines.length / 2, addedLines: lines.length / 2, displayedLines: lines.length, omittedLines: 0, lines });
		const hash = `sha256:${'a'.repeat(64)}`;
		answer({ ...window(false, []), rawChanged: true, rawWindow: window(true, [line('removed', '<i>1</i>'), line('added', '<i>2</i>')]), normalization: { policyHash: hash, rawA: hash, rawB: hash, fired: [], scoped: [], diagnostics: [] } });
		const wrapper = make('html');
		await settle(wrapper);
		expect(wrapper.find('[data-html-explained]').exists()).toBe(true);
		expect(wrapper.find('[data-html-empty]').text()).toBe('No changed line.');
		await wrapper.find('[data-html-view=raw]').trigger('click');
		expect(wrapper.find('[data-line=removed] code').text()).toBe('<i>1</i>');
		expect(wrapper.find('[data-html-explained]').exists()).toBe(false);
		wrapper.unmount();
	});
});
