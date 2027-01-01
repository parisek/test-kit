import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import App from './App.vue';
import ReviewView from './components/ReviewView.vue';
import { compareContentSnapshots } from '../../src/content/compare.js';
import { adaptReport } from '../../src/report/model.js';

const V4 = JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8'));
const SNAPSHOT = (text) => ({ schemaVersion: 1, extractorVersion: '1.1.0', source: 'settled-dom', title: 'Example site', lang: 'en', text, headings: [], images: [], links: [], omitted: { headings: 0, images: 0, links: 0, text: false } });

const summary = { unexplained: 1, explained: 0, match: 1, oracle: 0, unclassified: 0, incomplete: 0 };
const INDEX = {
	schemaVersion: 1,
	reports: [
		{ id: 'rep2', path: 'reports/rep2/report.json', createdAt: '2026-12-16T10:00:00.000Z', kind: 'update', targets: 2, viewports: 1, summary, title: 'local: <b>main</b> → feature' },
		{ id: 'rep1', path: null, createdAt: '2026-12-15T10:00:00.000Z', kind: 'update', targets: 2, viewports: 1, summary: { ...summary, unexplained: 0, match: 2 } },
	],
	runs: [],
};
function serve(files) {
	vi.stubGlobal('fetch', vi.fn(async (path) => {
		const body = files[path];
		return body === undefined ? { status: 404, text: async () => '' } : { status: 200, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
	}));
}
async function open(hash = '') {
	window.location.hash = hash;
	const wrapper = mount(App, { attachTo: document.body });
	// A failed test never leaves its page and its key handlers to the next one.
	const close = wrapper.unmount.bind(wrapper);
	mounted = wrapper.unmount = () => { mounted = wrapper.unmount = () => {}; close(); };
	await flushPromises();
	return wrapper;
}
let mounted = () => {};
afterEach(() => {
	mounted();
	vi.unstubAllGlobals();
	window.location.hash = '';
	// A failed test never leaves the single-key shortcuts off for the next one.
	window.localStorage.removeItem('test-kit-shortcuts');
});

describe('App frame (R10.22, R10.28)', () => {
	it('opens the Live page with "Live" as its path, also with no report data (R10.70)', async () => {
		serve({});
		const wrapper = await open('#live');
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Live');
		expect(wrapper.findAll('[data-path] a').map((a) => a.text())).toEqual(['Live']);
		// No /live.json: the state "Live without the proxy" and its command (R10.27, R10.17 item 7).
		expect(wrapper.find('[data-state=live-off]').text()).toContain('test-kit serve REPORT --live');
		expect(wrapper.find('[data-state=no-data]').exists()).toBe(false);
		// R10.26: the navigation leaves the Live page; its hash is not written back over #runs.
		window.location.hash = '#runs';
		await new Promise((done) => setTimeout(done, 0));
		await flushPromises();
		expect(window.location.hash).toBe('#runs');
		expect(wrapper.find('[data-state=live-off]').exists()).toBe(false);
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Runs');
		wrapper.unmount();
	});
	const LIVE = { sides: [{ id: 'local', origin: 'http://127.0.0.1:4101' }, { id: 'production', origin: 'http://127.0.0.1:4102' }],
		targets: [{ id: 'home', paths: { local: '/', production: '/' } }], viewports: [{ id: 'desktop', width: 1440, height: 900 }] };
	// `live.json` is fetched by its URL and read as JSON; the other files are read as text.
	function serveLive(files, live) {
		serve(files);
		const base = fetch;
		vi.stubGlobal('fetch', vi.fn(async (path, options) => (String(path).endsWith('/live.json')
			? { ok: live !== undefined, headers: { get: () => 'application/json' }, json: async () => live } : base(path, options))));
	}
	const asked = () => fetch.mock.calls.map(([path]) => String(path)).filter((path) => path.startsWith('reports/'));
	it('reads the history for Live only with a usable /live.json, and says that it reads (R10.60, R10.73, R10.27)', async () => {
		const id = '2026-12-16T10-00-00-000Z-1-abcdef0';
		const files = { 'index.json': { ...INDEX, reports: [{ ...INDEX.reports[0], id, path: `reports/${id}/report.json` }] }, [`reports/${id}/report.json`]: V4 };
		serveLive(files);
		const off = await open('#live');
		expect(off.find('[data-state=live-off]').exists()).toBe(true);
		expect(asked()).toEqual([]);
		off.unmount();
		serveLive(files, LIVE);
		const base = fetch;
		let answer;
		vi.stubGlobal('fetch', vi.fn((path, options) => (String(path).startsWith('reports/') ? new Promise((done) => { answer = () => done(base(path, options)); }) : base(path, options))));
		const wrapper = await open('#live');
		expect(asked()).toEqual([`reports/${id}/report.json`]);
		expect(wrapper.find('[data-live-comparison]').text()).toBe('Reading the reports.');
		answer();
		await flushPromises();
		expect(wrapper.find('[data-live-comparison] a').attributes('href')).toContain(`#r-${id}`);
		wrapper.unmount();
	});
	it('keeps the panel, the comparison and the focus of Live while a new report is read (R10.73)', async () => {
		const id = '2026-12-16T10-00-00-000Z-1-abcdef0', next = '2026-12-16T11-00-00-000Z-1-abcdef0';
		const listed = (name) => ({ ...INDEX.reports[0], id: name, path: `reports/${name}/report.json` });
		const files = { 'index.json': { ...INDEX, reports: [listed(id)] }, [`reports/${id}/report.json`]: V4, [`reports/${next}/report.json`]: V4 };
		serveLive(files, LIVE);
		const base = fetch;
		let answer;
		vi.stubGlobal('fetch', vi.fn((path, options) => (String(path).includes(next) ? new Promise((done) => { answer = () => done(base(path, options)); }) : base(path, options))));
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#live');
		const link = wrapper.find('[data-live-panel] a.tk-record').element;
		link.focus();
		files['index.json'] = { ...INDEX, reports: [listed(next), listed(id)] };
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await flushPromises();
		expect(answer).toBeTypeOf('function');
		// A cell without a comparison in the last walk says that the page reads, never "no comparison" (R10.27).
		const live = wrapper.findComponent({ name: 'LiveView' });
		expect(live.props()).toMatchObject({ loading: true, history: { status: 'ready' } });
		expect(wrapper.find('[data-live-comparison] a').attributes('href')).toContain(`#r-${id}`);
		expect(document.activeElement).toBe(link);
		answer();
		await flushPromises();
		expect(wrapper.find('[data-live-comparison] a').attributes('href')).toContain(`#r-${next}`);
		expect(document.activeElement).toBe(link);
		timers.mockRestore();
		wrapper.unmount();
	});
	it('names the comparison before the walk of the older reports ends, and the newer report that it could not read (R10.60, R10.73)', async () => {
		const [broken, id, old] = ['12', '11', '10'].map((hour) => `2026-12-16T${hour}-00-00-000Z-1-abcdef0`);
		const files = { 'index.json': { ...INDEX, reports: [broken, id, old].map((name) => ({ ...INDEX.reports[0], id: name, path: `reports/${name}/report.json` })) }, [`reports/${id}/report.json`]: V4, [`reports/${old}/report.json`]: V4 };
		serveLive(files, LIVE);
		const base = fetch;
		let answer;
		vi.stubGlobal('fetch', vi.fn((path, options) => (String(path).includes(old) ? new Promise((done) => { answer = () => done(base(path, options)); }) : base(path, options))));
		const wrapper = await open('#live');
		expect(answer).toBeTypeOf('function');
		const seen = () => [wrapper.find('[data-live-comparison] a').attributes('href'), wrapper.find('[data-live-gaps]').text()];
		expect(seen()).toEqual([expect.stringContaining(`#r-${id}`), '1 newer report could not be read.']);
		answer();
		await flushPromises();
		expect(seen()).toEqual([expect.stringContaining(`#r-${id}`), '1 newer report could not be read.']);
		wrapper.unmount();
	});
	it('names no report that left the ten newest while a new report is read (R10.60, R10.73)', async () => {
		const ids = Array.from({ length: 11 }, (_, at) => `2026-12-16T${20 - at}-00-00-000Z-1-abcdef0`);
		const [next, ...old] = ids;
		const listed = (names) => ({ ...INDEX, reports: names.map((name) => ({ ...INDEX.reports[0], id: name, path: `reports/${name}/report.json` })) });
		// Only the oldest report can be read.
		const files = { 'index.json': listed(old), [`reports/${old.at(-1)}/report.json`]: V4 };
		serveLive(files, LIVE);
		const base = fetch;
		let answer;
		vi.stubGlobal('fetch', vi.fn((path, options) => (String(path).includes(next) ? new Promise((done) => { answer = () => done(base(path, options)); }) : base(path, options))));
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#live');
		expect(wrapper.find('[data-live-comparison] a').attributes('href')).toContain(`#r-${old.at(-1)}`);
		files['index.json'] = listed(ids);
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await flushPromises();
		expect(answer).toBeTypeOf('function');
		expect(wrapper.find('[data-live-comparison]').text()).toBe('Reading the reports.');
		answer();
		await flushPromises();
		expect(wrapper.find('[data-live-comparison]').text()).toBe('no comparison of this page yet');
		expect(wrapper.find('[data-live-gaps]').text()).toBe('10 reports could not be read.');
		timers.mockRestore();
		wrapper.unmount();
	});
	it('keeps the comparison of a walk that did not end when a newer report comes (R10.60, R10.73)', async () => {
		const [third, second, first] = ['13', '12', '11'].map((hour) => `2026-12-16T${hour}-00-00-000Z-1-abcdef0`);
		const listed = (...names) => ({ ...INDEX, reports: names.map((name) => ({ ...INDEX.reports[0], id: name, path: `reports/${name}/report.json` })) });
		const old = '2026-12-16T10-00-00-000Z-1-abcdef0', broken = '2026-12-16T11-30-00-000Z-1-abcdef0';
		const files = { 'index.json': listed(first), ...Object.fromEntries([third, second, first, old].map((name) => [`reports/${name}/report.json`, V4])) };
		serveLive(files, LIVE);
		const base = fetch;
		const held = {};
		vi.stubGlobal('fetch', vi.fn((path, options) => {
			const name = [third, old].find((id) => String(path).includes(id));
			return name ? new Promise((done) => { held[name] = () => done(base(path, options)); }) : base(path, options);
		}));
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#live');
		const check = async (...names) => { files['index.json'] = listed(...names); await timers.mock.calls.find(([, ms]) => ms === 30000)[0](); await flushPromises(); };
		const link = () => wrapper.find('[data-live-comparison] a').attributes('href');
		expect(link()).toContain(`#r-${first}`);
		// The walk has read the second report and a gap, and waits for the oldest one.
		await check(second, broken, first, old);
		expect(held[old]).toBeTypeOf('function');
		expect(link()).toContain(`#r-${second}`);
		await check(third, second, broken, first, old);
		expect(held[third]).toBeTypeOf('function');
		expect(link()).toContain(`#r-${second}`);
		// The end of the replaced walk changes nothing.
		held[old]();
		await flushPromises();
		expect(link()).toContain(`#r-${second}`);
		held[third]();
		await flushPromises();
		expect(link()).toContain(`#r-${third}`);
		timers.mockRestore();
		wrapper.unmount();
	});
	it('drops the late steps and the end of a replaced walk with the same reports (R10.60, R10.73)', async () => {
		const [third, second, first] = ['13', '12', '11'].map((hour) => `2026-12-16T${hour}-00-00-000Z-1-abcdef0`);
		const listed = (...names) => ({ ...INDEX, reports: names.map((name) => ({ ...INDEX.reports[0], id: name, path: `reports/${name}/report.json` })) });
		const files = { 'index.json': listed(third, second, first), ...Object.fromEntries([second, first].map((name) => [`reports/${name}/report.json`, V4])) };
		serveLive(files, LIVE);
		const base = fetch;
		const held = [];
		vi.stubGlobal('fetch', vi.fn((path, options) => (String(path).includes(second) ? new Promise((done) => { held.push(() => done(base(path, options))); }) : base(path, options))));
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#live');
		const check = async (...names) => { files['index.json'] = listed(...names); await timers.mock.calls.find(([, ms]) => ms === 30000)[0](); await flushPromises(); };
		// The first walk cannot read the third report, and waits for the second one. The third one goes away and comes back.
		await check(second, first);
		files[`reports/${third}/report.json`] = V4;
		await check(third, second, first);
		const seen = () => [wrapper.find('[data-live-comparison] a').attributes('href').includes(third), wrapper.find('[data-live-gaps]').exists()];
		expect(seen()).toEqual([true, false]);
		expect(held.length).toBeGreaterThan(1);
		for (const answer of held.reverse()) { answer(); await flushPromises(); expect(seen()).toEqual([true, false]); }
		timers.mockRestore();
		wrapper.unmount();
	});
	it('reads no history on the next visit of Live before /live.json answers again (R10.60)', async () => {
		const [id, next] = ['10', '11'].map((hour) => `2026-12-16T${hour}-00-00-000Z-1-abcdef0`);
		const listed = (name) => ({ ...INDEX.reports[0], id: name, path: `reports/${name}/report.json` });
		const files = { 'index.json': { ...INDEX, reports: [listed(id)] }, [`reports/${id}/report.json`]: V4, [`reports/${next}/report.json`]: V4 };
		serveLive(files, LIVE);
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#live');
		expect(asked()).toHaveLength(1);
		const go = async (hash) => { window.history.replaceState(null, '', hash); window.dispatchEvent(new HashChangeEvent('hashchange')); await flushPromises(); };
		await go('#nothing');
		files['index.json'] = { ...INDEX, reports: [listed(next), listed(id)] };
		const base = fetch;
		vi.stubGlobal('fetch', vi.fn((path, options) => (String(path).endsWith('/live.json') ? new Promise(() => {}) : base(path, options))));
		await go('#live');
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await flushPromises();
		expect(asked().filter((path) => path.includes(next))).toEqual([]);
		timers.mockRestore();
		wrapper.unmount();
	});
	it('takes the adjacent report.json as the comparison of Live (R10.73)', async () => {
		serveLive({ 'report.json': V4 }, LIVE);
		const wrapper = await open('#live');
		expect(wrapper.find('[data-live-comparison]').text()).toContain('Last comparison:');
		expect(wrapper.find('[data-live-panel]').text()).toContain('card');
		expect(wrapper.find('[data-live-panel] a.tk-record').attributes('href')).toBe('#component/button');
		wrapper.unmount();
	});
	it('writes a change on Live through the action list: one history entry for a change, none for a swap (R10.7, R10.17 item 5)', async () => {
		const live = { sides: [{ id: 'local', origin: 'http://127.0.0.1:4101' }, { id: 'production', origin: 'http://127.0.0.1:4102' }], targets: [{ id: 'home', paths: { local: '/', production: '/' } }], viewports: [{ id: 'desktop', width: 1440, height: 900 }] };
		vi.stubGlobal('fetch', vi.fn(async (path) => (String(path).endsWith('live.json')
			? { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => live } : { status: 404, text: async () => '' })));
		const wrapper = await open('#live');
		await flushPromises();
		const length = window.history.length;
		await wrapper.find('.tk-live-pickers label:nth-of-type(6) select').setValue('window');
		expect(window.location.hash).toContain('height=window');
		expect(window.history.length).toBe(length + 1);
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		await flushPromises();
		expect(window.location.hash).toContain('show=b');
		expect(window.history.length).toBe(length + 1);
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Live');
		wrapper.unmount();
	});
	it('shows the navigation Tests, Runs, Live and the theme toggle', async () => {
		serve({});
		const wrapper = await open();
		expect(wrapper.findAll('nav a').map((a) => a.text())).toEqual(['Tests', 'Runs', 'Live']);
		expect(wrapper.find('[data-theme-toggle]').attributes('aria-label')).toBe('Dark theme');
		wrapper.unmount();
	});
	it('shows a notice for an unknown hash and marks the nearest navigation item (R10.26)', async () => {
		window.location.hash = '#bogus';
		const wrapper = mount(App, { attachTo: document.body });
		expect(wrapper.find('[data-notice]').text()).toMatch(/Runs opens instead/);
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Runs');
		window.location.hash = '#component/card';
		window.dispatchEvent(new HashChangeEvent('hashchange'));
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-notice]').exists()).toBe(false);
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Tests');
		wrapper.unmount();
		window.location.hash = '';
	});
	it('switches the theme', async () => {
		serve({});
		const wrapper = await open();
		await wrapper.find('[data-theme-toggle]').trigger('click');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
		expect(wrapper.find('[data-theme-toggle]').attributes('aria-label')).toBe('Light theme');
		await wrapper.find('[data-theme-toggle]').trigger('click');
		wrapper.unmount();
	});
	it('shows a notice for an unknown hash and marks the nearest navigation item (R10.26)', async () => {
		serve({ 'index.json': INDEX });
		const wrapper = await open('#bogus');
		expect(wrapper.find('[data-notice]').text()).toMatch(/Runs opens instead/);
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Runs');
		window.location.hash = '#layer/contrast';
		window.dispatchEvent(new HashChangeEvent('hashchange'));
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-notice]').exists()).toBe(false);
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Tests');
		expect(wrapper.find('[data-screen=layer]').exists()).toBe(true);
		wrapper.unmount();
	});
});

describe('sources and states (R10.23, R10.27)', () => {
	it('shows grey rows and no count while loading', () => {
		vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
		const wrapper = mount(App, { attachTo: document.body });
		expect(wrapper.find('[data-state=loading]').exists()).toBe(true);
		expect(wrapper.text()).not.toMatch(/\d/);
		wrapper.unmount();
	});
	it('shows No data when report.json and index.json are both missing', async () => {
		serve({ 'index.json': '<!doctype html><p>front controller</p>' });
		const wrapper = await open();
		expect(wrapper.find('[data-state=no-data]').text()).toMatch(/Open a report/);
		expect(wrapper.find('[data-source-form] label').text()).toBe('Report path');
		wrapper.unmount();
	});
	it('opens the report that the form names, below its own folder, and keeps the hash (R10.10)', async () => {
		const at = (path) => new URL(path, window.location.href).href;
		serve({ [at('kept/one/report.json')]: V4 });
		const wrapper = await open('#exceptions');
		await wrapper.find('[data-source-form] input').setValue(' kept/one/report.json ');
		await wrapper.find('[data-source-form]').trigger('submit');
		await flushPromises();
		expect(wrapper.find('[data-screen=review]').exists()).toBe(true);
		expect(document.activeElement).toBe(wrapper.find('main').element);
		expect(fetch).toHaveBeenLastCalledWith(at('kept/one/report.json'), expect.objectContaining({ redirect: 'error' }));
		window.location.hash = '#overview';
		window.dispatchEvent(new HashChangeEvent('hashchange'));
		await flushPromises();
		expect(wrapper.find('[data-screen=review]').exists()).toBe(true);
		expect(wrapper.findComponent({ name: 'ReviewView' }).props('source')).toBe(at('kept/one/report.json'));
		expect(wrapper.find('[data-source-form]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('keeps the form with a message when the path of the form gives no report (R10.10, R10.6)', async () => {
		const at = (path) => new URL(path, window.location.href).href;
		serve({ [at('page.json')]: '<!doctype html>', [at('bad.json')]: '{', [at('other.json')]: { schemaVersion: 99 }, [at('store/index.json')]: INDEX, [at('progress.json')]: { schemaVersion: 1, runId: 'run-1', cells: [] }, [at('live.json')]: { sides: [] }, [at('list.json')]: { schemaVersion: 1, entries: [{ id: 'x', reason: 'y' }] } });
		const wrapper = await open();
		const message = async (path) => {
			await wrapper.find('[data-source-form] input').setValue(path);
			await wrapper.find('[data-source-form]').trigger('submit');
			await flushPromises();
			expect(wrapper.find('[data-source-form]').exists()).toBe(true);
			return wrapper.find('[data-source-message]').text();
		};
		const calls = fetch.mock.calls.length;
		expect(await message('')).toMatch(/Enter the path/);
		for (const path of ['https://example.invalid/report.json', '//example.invalid/report.json', 'javascript:alert(1)', 'data:application/json,{}', 'a%2fb.json']) expect(await message(path)).toMatch(/origin/);
		expect(fetch.mock.calls.length).toBe(calls);
		for (const path of ['page.json', 'gone.json']) expect(await message(path)).toBe('There is no report at this path.');
		expect(await message('bad.json')).toMatch(/not valid JSON/);
		expect(await message('other.json')).not.toBe('');
		// An index and a progress file have schemaVersion 1. They must not open as an empty version 1 report.
		expect(await message('store/index.json')).toMatch(/an index, not a report/);
		for (const path of ['progress.json', 'live.json', 'list.json']) expect(await message(path)).toMatch(/^This file is not a report/);
		expect(await message('my report/report.json')).toMatch(/%20/);
		wrapper.unmount();
	});
	it('shows no form when a source loads or fails for another reason than missing (R10.10)', async () => {
		for (const files of [{ 'index.json': INDEX }, { 'report.json': '{' }, { 'report.json': V4 }]) {
			serve(files);
			const wrapper = await open();
			expect(wrapper.find('[data-source-form]').exists()).toBe(false);
			wrapper.unmount();
		}
	});
	it('opens the change of the finding that a 1.x link of Findings names (R10.26, R10.50)', async () => {
		const finding = V4.findings.at(-1);
		serve({ 'index.json': INDEX, 'reports/rep2/report.json': V4 });
		const direct = await open(`#r-rep2/evidence////${encodeURIComponent(finding.id)}`);
		await flushPromises();
		const text = direct.find('main').text();
		direct.unmount();
		const wrapper = await open(`#r-rep2/findings////${encodeURIComponent(finding.id)}`);
		await flushPromises();
		expect(wrapper.find('[data-screen=review]').exists()).toBe(true);
		expect(wrapper.find('main').text()).toBe(text);
		wrapper.unmount();
	});
	it('names the screen and the report in the title of the page (#148)', async () => {
		serve({ 'index.json': INDEX, 'reports/rep2/report.json': V4 });
		const wrapper = await open('#runs');
		expect(document.title).toBe('Runs · test kit');
		window.location.hash = '#r-rep2/exceptions';
		window.dispatchEvent(new HashChangeEvent('hashchange'));
		await flushPromises();
		expect(document.title).toMatch(/^.+ · .*2026.* · test kit$/);
		expect(document.title).toContain(V4.meta.title);
		// The finding of a link wins over its item, so the title names the item that opened.
		const finding = V4.findings.at(-1);
		window.location.hash = `#r-rep2/evidence/nope///${encodeURIComponent(finding.id)}`;
		window.dispatchEvent(new HashChangeEvent('hashchange'));
		await flushPromises();
		expect(document.title.startsWith(`${finding.targetId} · `)).toBe(true);
		wrapper.unmount();
	});
	it('reads a report whose id is the name of an object property (R10.13, R10.26)', async () => {
		const row = { ...INDEX.reports[0], id: 'constructor', path: 'reports/constructor/report.json' };
		for (const hash of ['#r-constructor', '#r-constructor/evidence', '#r-constructor/exceptions']) {
			serve({ 'index.json': { ...INDEX, reports: [row] }, 'reports/constructor/report.json': V4 });
			const wrapper = await open(hash);
			await flushPromises();
			expect(fetch.mock.calls.map(([path]) => path)).toContain('reports/constructor/report.json');
			expect(wrapper.find('[data-state=error]').exists()).toBe(false);
			expect(wrapper.find('main h1').exists()).toBe(true);
			wrapper.unmount();
		}
	});
	it('shows the footer text of the viewer (DESIGN.md "Kept from 1.x")', async () => {
		serve({ 'index.json': INDEX });
		const wrapper = await open();
		expect(wrapper.find('footer').text()).toBe('Local evidence only');
		wrapper.unmount();
	});
	it('shows the empty store with the start command', async () => {
		serve({ 'index.json': { schemaVersion: 1, reports: [], runs: [] } });
		const wrapper = await open();
		expect(wrapper.find('[data-state=empty]').text()).toMatch(/npx test-kit run/);
		expect(wrapper.find('[data-state=empty]').text()).toMatch(/test-kit\.config\.json, holds what a run captures/);
		const writeText = vi.fn(async () => {});
		vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } });
		const button = wrapper.find('[data-start-copy]');
		expect(button.text()).toBe('Copy command');
		await button.trigger('click');
		await flushPromises();
		expect(writeText).toHaveBeenCalledWith('npx test-kit run');
		expect(wrapper.find('[data-start-status]').text()).toBe('Copied the command.');
		writeText.mockRejectedValueOnce(new Error('denied'));
		await button.trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-start-status]').text()).toMatch(/refused/);
		wrapper.unmount();
	});
	it('shows the message of a corrupt source', async () => {
		serve({ 'report.json': '{', 'index.json': INDEX });
		const wrapper = await open();
		expect(wrapper.find('[data-state=error]').text()).toMatch(/report\.json: The file is not valid JSON/);
		wrapper.unmount();
	});
	it('opens the report of an adjacent report.json without the navigation', async () => {
		serve({ 'report.json': { schemaVersion: 4 }, 'index.json': INDEX });
		const wrapper = await open();
		expect(wrapper.findAll('nav[aria-label=Main] a').map((a) => a.text())).toEqual(['Live']);
		// The header path starts at that run (docs/viewer-workflow.md); report.json holds no valid time here.
		expect(wrapper.findAll('[data-path] a').map((a) => a.text())).toEqual(['Run']);
		// The report fails validation: the review screen says so (R10.27).
		expect(wrapper.find('[data-screen=review] [data-state=error]').exists()).toBe(true);
		wrapper.unmount();
	});
});

describe('Review screen (R10.90 to R10.95)', () => {
	const HASH = `sha256:${'a'.repeat(64)}`;
	const files = (report = V4) => ({ 'index.json': INDEX, 'reports/rep2/report.json': report });
	const NEWEST = '2026-12-16T10-00-00-000Z-1-abcdef0';
	const newestFiles = (report) => ({ 'index.json': { ...INDEX, reports: [INDEX.reports[0], { ...INDEX.reports[0], id: NEWEST, path: `reports/${NEWEST}/report.json` }] }, [`reports/${NEWEST}/report.json`]: report });
	const press = async (key, target = document.activeElement ?? document.body) => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); await flushPromises(); };
	const rows = (wrapper) => wrapper.findAll('[data-change]');
	const titleOf = (wrapper) => wrapper.find('[data-change-title]').text();
	const badges = (wrapper) => rows(wrapper).map((row) => row.find('[data-decision-badge]').exists() ? row.find('[data-decision-badge]').text() : null);
	const clipboard = (write) => { const writes = []; vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: write ?? (async (text) => { writes.push(text); }) } }); return writes; };
	const fingerprinted = () => { const report = structuredClone(V4); for (const finding of report.findings) finding.evidenceFingerprint = HASH; return report; };
	async function about(wrapper) { await wrapper.find('[data-open-about]').trigger('click'); await flushPromises(); return wrapper.find('[data-about-run]'); }

	it('lists the changes, shows the evidence of the first one, and keeps the counts above the list', async () => {
		serve(files());
		const wrapper = await open('#r-rep2');
		expect(wrapper.find('[data-screen=review] h1').text()).toBe(V4.meta.title);
		expect(wrapper.find('[data-left]').text()).toBe('2 to decide');
		expect(wrapper.find('[data-run-sentence]').text()).toBe('2 unexplained results in 1 item · 1 result not measured in 1 item');
		expect(rows(wrapper).map((row) => row.text())).toEqual([expect.stringMatching(/^Home looks different.*Home · desktop.*Visual · 1 finding$/), expect.stringMatching(/Home · desktop.*Content · 1 finding$/)]);
		expect(wrapper.find('[data-position]').text()).toBe('1 of 2 to decide: Home looks different');
		expect(titleOf(wrapper)).toBe('Home looks different');
		expect(wrapper.find('[data-against]').text()).toBe('Against the previous run: new');
		expect(wrapper.find('[data-scope-line]').exists(), 'the fixture has no scope, noFixture or warning').toBe(false);
		expect(wrapper.find('[data-copy-agent]').exists(), 'there is no text before the first decision').toBe(false);
		wrapper.unmount();
	});
	it('opens a change with a click, and its address opens the same place again', async () => {
		serve(files());
		const wrapper = await open('#r-rep2');
		await rows(wrapper)[1].trigger('click');
		await flushPromises();
		expect(window.location.hash).toMatch(/^#r-rep2\/evidence\/home\/desktop\/content/);
		expect(rows(wrapper)[1].attributes('aria-current')).toBe('true');
		expect(document.activeElement).toBe(wrapper.find('[data-change-title]').element);
		const title = titleOf(wrapper), { hash } = window.location;
		wrapper.unmount();
		const again = await open(hash);
		expect(titleOf(again)).toBe(title);
		again.unmount();
	});
	it('moves over the changes with j and k and the buttons, and never from a form control', async () => {
		serve(files());
		const wrapper = await open('#r-rep2');
		await press('j', document.body);
		expect(wrapper.find('[data-position]').text()).toMatch(/^2 of 2/);
		await press('j');
		expect(wrapper.find('[data-position]').text(), 'j stops at the last change').toMatch(/^2 of 2/);
		await press('K');
		expect(wrapper.find('[data-position]').text(), 'Caps Lock K').toMatch(/^1 of 2/);
		await wrapper.find('[data-step=next]').trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-position]').text()).toMatch(/^2 of 2/);
		const input = document.createElement('input');
		document.body.append(input);
		input.focus();
		await press('k', input);
		await press('1', input);
		input.remove();
		expect([wrapper.find('[data-position]').text().slice(0, 6), badges(wrapper)]).toEqual(['2 of 2', [null, null]]);
		wrapper.unmount();
	});
	it('marks a change with keys 1 to 3, opens the next open one, and shows the text when none is open (R10.92, R10.93)', async () => {
		const writes = clipboard();
		serve(files(fingerprinted()));
		const wrapper = await open('#r-rep2');
		await press('1', document.body);
		expect(badges(wrapper)).toEqual(['OK', null]);
		expect(wrapper.find('[data-left]').text()).toBe('1 of 2 left to decide');
		expect(document.activeElement).toBe(wrapper.find('[data-change-title]').element);
		expect(wrapper.find('[data-position]').text()).toMatch(/^2 of 2/);
		await press('4');
		expect(badges(wrapper), 'the key 4 is free').toEqual(['OK', null]);
		await press('2');
		expect(badges(wrapper)).toEqual(['OK', 'Fix']);
		expect(wrapper.find('[data-left]').text()).toBe('All changes are decided');
		const text = wrapper.find('[data-summary] [data-agent-text]').text();
		expect(text).toContain('test-kit record-known reports/rep2/report.json --config FILE --target home --viewport desktop --artifact screenshot --cause ID --reason TEXT');
		await wrapper.find('[data-copy-agent]').trigger('click');
		await flushPromises();
		expect(writes.map((value) => value.trim())).toEqual([text]);
		expect(wrapper.find('[data-copy-status]').text()).toBe('Copied. Paste it to your agent.');
		wrapper.unmount();
	});
	it('takes no decision from a key while the focus is on another row (R10.29, R10.92)', async () => {
		serve(files(fingerprinted()));
		const wrapper = await open('#r-rep2');
		rows(wrapper)[1].element.focus();
		await press('2');
		expect(badges(wrapper), 'the focus is on the second change, the first one is open').toEqual([null, null]);
		(await about(wrapper)).find('a, button, summary').element.focus();
		await press('2');
		expect(badges(wrapper), 'the focus is on a result of "About this run"').toEqual([null, null]);
		// A click on the text of the evidence puts the focus on <main>. A button outside the items keeps the shortcut too.
		for (const [name, target] of [['main', wrapper.find('main')], ['a button', wrapper.find('[data-open-about]')], ['its own row', rows(wrapper)[0]]]) {
			target.element.focus();
			expect(document.activeElement, name).toBe(target.element);
			await press('2');
			expect(badges(wrapper), name).toEqual(['Fix', null]);
			await rows(wrapper)[0].trigger('click');
			await flushPromises();
			await press('2');
			expect(badges(wrapper), 'the mark goes away').toEqual([null, null]);
		}
		wrapper.unmount();
	});
	it('names each finding that "This is OK" leaves open, before the decision (R10.92)', async () => {
		const report = fingerprinted();
		report.findings.push({ ...report.findings[0], id: 'shot-2', evidenceFingerprint: `sha256:${'b'.repeat(64)}`, message: 'Another area.' });
		serve(files(report));
		const wrapper = await open('#r-rep2');
		expect(wrapper.find('[data-some-ok]').text()).toContain('covers 1 of 2 findings.');
		expect(wrapper.findAll('[data-stays-open]').map((row) => row.text())).toEqual([expect.stringMatching(/^Home · desktop · Visual · .*Another area\.$/)]);
		wrapper.unmount();
	});
	it('reaches each split and each count of a long list (R10.91)', async () => {
		const report = structuredClone(V4), [entry] = report.entries, [desktop] = entry.viewports;
		entry.viewports = [desktop, { ...structuredClone(desktop), id: 'mobile' }];
		report.meta.viewports = [{ id: 'desktop', width: 1280, height: 900 }, { id: 'mobile', width: 390, height: 800 }];
		report.entries = Array.from({ length: 51 }, (_, i) => ({ ...structuredClone(entry), id: `page${i}`, title: `Page ${i}` }));
		for (const each of report.entries.slice(0, 7)) each.viewports[0].artifacts.layout = { ...structuredClone(each.viewports[0].artifacts.content), diff: { ...each.viewports[0].artifacts.content.diff, findingsOmitted: 3 }, scope: undefined };
		report.findings = report.entries.flatMap((each) => ['desktop', 'mobile'].map((viewportId) => ({ id: `${each.id}-${viewportId}`, targetId: each.id, viewportId, artifact: 'content', checkId: 'heading-outline', message: 'No h1.', runId: V4.pair.bRunId, severity: 'warning', layer: 'package' })));
		delete report.delta;
		serve(files(report));
		const wrapper = await open('#r-rep2');
		expect(wrapper.findAll('[data-omitted] li')).toHaveLength(5);
		await wrapper.find('[data-all=omitted]').trigger('click');
		expect(wrapper.findAll('[data-omitted] li').map((row) => row.text()).at(-1)).toBe('3 more design differences have no finding: Page 6 · desktop');
		await wrapper.findAll('button').find((button) => button.text() === 'Decide a part of it alone').trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-split-by=viewport]').exists()).toBe(false);
		await wrapper.find('[data-all=options]').trigger('click');
		expect([wrapper.findAll('[data-split-by=target]').length, wrapper.findAll('[data-split-by=viewport]').length]).toEqual([51, 2]);
		await wrapper.findAll('[data-split-by=viewport]')[1].trigger('click');
		await flushPromises();
		expect(rows(wrapper)).toHaveLength(2);
		wrapper.unmount();
	});
	it('takes a mark away with the same decision, and stays on the change', async () => {
		serve(files(fingerprinted()));
		const wrapper = await open('#r-rep2');
		await press('3', document.body);
		await rows(wrapper)[0].trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-decision-bar] [aria-pressed=true]').text()).toContain('Not sure yet');
		await press('3');
		expect(badges(wrapper)).toEqual([null, null]);
		expect(wrapper.find('[data-position]').text()).toMatch(/^1 of 2/);
		wrapper.unmount();
	});
	it('has no "This is OK" when no record can explain the change, and says why (R10.92)', async () => {
		serve(files());
		const wrapper = await open('#r-rep2');
		expect(wrapper.find('[data-decision-bar]').text()).not.toContain('This is OK1');
		expect(wrapper.find('[data-no-ok]').text()).toMatch(/not possible here: the finding has no evidence fingerprint/);
		await press('1', document.body);
		expect(badges(wrapper)).toEqual([null, null]);
		wrapper.unmount();
	});
	it('asks before the page closes only while a decision is not copied (R10.93)', async () => {
		clipboard();
		serve(files());
		const wrapper = await open('#r-rep2');
		const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
		expect(leaves()).toBe(true);
		await press('2', document.body);
		expect(leaves()).toBe(false);
		await wrapper.find('[data-copy-agent]').trigger('click');
		await flushPromises();
		expect(leaves()).toBe(true);
		await press('3');
		expect(leaves(), 'a new decision is not in the copied text').toBe(false);
		wrapper.unmount();
		expect(leaves()).toBe(true);
	});
	it('does not count a decision made while the browser copies as copied (R10.93)', async () => {
		let copied = null;
		clipboard(() => new Promise((done) => { copied = done; }));
		serve(files());
		const wrapper = await open('#r-rep2');
		await press('2', document.body);
		await wrapper.find('[data-copy-agent]').trigger('click');
		await press('3');
		copied();
		await flushPromises();
		expect(badges(wrapper)).toEqual(['Fix', 'Not sure']);
		expect(wrapper.find('[data-copy-status]').text()).toMatch(/^The decisions are only in this page/);
		expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
		wrapper.unmount();
	});
	// The same report on three viewports: the change is on desktop and mobile, tablet matches, and the item has no wide cell.
	const viewports = () => {
		const report = structuredClone(V4);
		const [entry] = report.entries;
		const [desktop] = entry.viewports;
		entry.viewports = [desktop, { ...structuredClone(desktop), id: 'tablet' }, { ...structuredClone(desktop), id: 'mobile' }];
		for (const id of ['tablet', 'mobile']) entry.viewports.find((row) => row.id === id).artifacts = { screenshot: structuredClone(desktop.artifacts.screenshot) };
		report.meta.viewports = ['desktop', 'tablet', 'mobile', 'wide'].map((id) => ({ id, width: 1000, height: 800 }));
		report.findings.push({ ...report.findings[0], id: 'home-mobile', viewportId: 'mobile' });
		return report;
	};
	it('shows each viewport of the item with its class and its evidence (R10.30, R10.90)', async () => {
		serve(files(viewports()));
		const wrapper = await open('#r-rep2');
		const row = () => wrapper.findAll('[data-viewports] [data-viewport]').map((each) => [each.text(), each.attributes('href') ?? null, each.attributes('aria-current') ?? null]);
		expect(row()).toEqual([
			['desktop · unexplained', null, 'true'],
			['tablet · match', '#r-rep2/evidence/home/tablet/screenshot', null],
			['mobile · unexplained', '#r-rep2/evidence/home/mobile/screenshot/home-mobile', null],
			['wide · missing', null, null],
		]);
		wrapper.unmount();
	});
	it('opens a change at its first place with a changed area, and a link keeps its own place (R10.90)', async () => {
		const report = viewports();
		Object.assign(report.entries[0].viewports[2].artifacts.screenshot.diff, { size: { a: { width: 400, height: 400 }, b: { width: 400, height: 400 } }, regions: [{ x: 10, y: 10, width: 40, height: 40 }] });
		serve(files(report));
		const at = (page) => page.find('[data-viewports] [aria-current=true]').attributes('data-viewport');
		const wrapper = await open('#r-rep2');
		expect(at(wrapper)).toBe('mobile');
		await rows(wrapper)[0].trigger('click');
		await flushPromises();
		expect(window.location.hash).toBe('#r-rep2/evidence/home/mobile/screenshot/home-mobile');
		// R10.94: the change has the link of its first finding, also when it opens at another place.
		expect(wrapper.find('[data-change-link]').attributes('href')).toBe('#r-rep2/evidence/home/desktop/screenshot/home-desktop');
		wrapper.unmount();
		const linked = await open('#r-rep2/evidence/home/desktop/screenshot/home-desktop');
		expect(at(linked)).toBe('desktop');
		expect([linked.find('[data-change-link]').exists(), linked.find('[data-place-link]').attributes('href')], 'one link is enough at the first finding').toEqual([false, '#r-rep2/evidence/home/desktop/screenshot/home-desktop']);
		linked.unmount();
	});
	it('links the first finding of a change also from a later finding of the same place (R10.94)', async () => {
		const report = structuredClone(V4);
		const first = report.findings.find((finding) => finding.artifact === 'content' && finding.viewportId === 'desktop');
		report.findings.splice(report.findings.indexOf(first) + 1, 0, { ...structuredClone(first), id: 'content-second' });
		serve(files(report));
		const links = (page) => ['[data-place-link]', '[data-change-link]'].map((name) => (page.find(name).exists() ? page.find(name).attributes('href') : null));
		const at = (id) => `#r-rep2/evidence/home/desktop/content/${id}`;
		const later = await open(at('content-second'));
		expect(links(later)).toEqual([at('content-second'), at(first.id)]);
		later.unmount();
		const own = await open(at(first.id));
		expect(links(own)).toEqual([at(first.id), null]);
		own.unmount();
	});
	it('keeps the side-by-side comparison of the whole images in the address (R10.94)', async () => {
		const report = viewports();
		Object.assign(report.entries[0].viewports[0].artifacts.screenshot.diff, { size: { a: { width: 400, height: 400 }, b: { width: 400, height: 400 } }, regions: [{ x: 10, y: 10, width: 40, height: 40 }] });
		serve(files(report));
		const wrapper = await open('#r-rep2/evidence/home/desktop/screenshot/home-desktop');
		await wrapper.find('[data-whole]').trigger('click');
		await flushPromises();
		const hash = '#r-rep2/evidence/home/desktop/screenshot/home-desktop?mode=side-by-side';
		expect(document.activeElement.hasAttribute('data-to-area'), 'the pressed button left the page').toBe(true);
		expect([window.location.hash, wrapper.find('[data-mode-link=side-by-side]').attributes('href'), wrapper.find('[data-place-link]').attributes('href')]).toEqual([hash, hash, hash]);
		wrapper.unmount();
		const again = await open(hash);
		expect([again.find('[data-evidence=screenshot]').attributes('data-view'), again.find('[data-changed-area]').exists()]).toEqual(['side-by-side', false]);
		expect(document.activeElement.closest('[data-review-evidence]'), 'a link moves no focus').toBeNull();
		await again.find('[data-to-area]').trigger('click');
		await flushPromises();
		expect(document.activeElement.hasAttribute('data-whole')).toBe(true);
		expect([window.location.hash, again.find('[data-changed-area]').exists()]).toEqual(['#r-rep2/evidence/home/desktop/screenshot/home-desktop', true]);
		again.unmount();
	});
	it('opens Evidence for a type without a finding to decide, with the way to the other type (R10.94)', async () => {
		const report = structuredClone(V4);
		delete report.entries[0].viewports[0].artifacts.html;
		report.findings = report.findings.filter((finding) => finding.artifact !== 'html');
		serve(files(report));
		const wrapper = await open('#r-rep2/evidence/home/desktop/html');
		const decision = wrapper.find('[data-screen=evidence] [data-no-decision]');
		expect(decision.text()).toContain('A finding of this result needs a decision.');
		expect(decision.text()).not.toContain('is explained');
		await wrapper.find('[data-to-decide]').trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-screen=review]').exists() || wrapper.find('[data-review]').exists()).toBe(true);
		wrapper.unmount();
	});
	it('names the other finding of a result when the link names an explained one (R10.94)', async () => {
		const report = structuredClone(V4);
		report.causes = [{ id: 'known', title: 'Known', known: true }];
		report.findings.push({ ...report.findings[0], id: 'known-1', message: 'Known.', causeId: 'known' });
		serve(files(report));
		const wrapper = await open('#r-rep2/evidence/home/desktop/screenshot/known-1');
		expect(wrapper.find('[data-screen=evidence] [data-no-decision]').text()).toContain('Another finding of the same result needs a decision.');
		const link = wrapper.find('[data-to-decide]');
		expect(link.attributes('href')).toBe('#r-rep2/evidence/home/desktop/screenshot/home-desktop');
		await link.trigger('click');
		await flushPromises();
		expect([wrapper.find('[data-screen=review]').exists(), titleOf(wrapper)]).toEqual([true, 'Home looks different']);
		wrapper.unmount();
	});
	it('starts "Where it fails" with the check of the open change, also for two checks of one cell (R10.44, R10.94)', async () => {
		const report = structuredClone(V4);
		report.findings.push({ ...report.findings[0], artifact: 'content', id: 'text-1', checkId: 'text-difference', message: 'The text differs.' });
		serve(files(report));
		const wrapper = await open('#r-rep2');
		const where = async (id) => {
			window.location.hash = `#r-rep2/evidence/home/desktop/content/${id}`;
			window.dispatchEvent(new HashChangeEvent('hashchange'));
			await flushPromises();
			if (!wrapper.find('[data-where]').exists()) await wrapper.findAll('button').find((button) => button.text().startsWith('The checks of this place')).trigger('click');
			await flushPromises();
			return [wrapper.find('[data-where-check][aria-pressed=true]').attributes('data-where-check'), wrapper.find('[data-where-cell=unexplained]').attributes('href')];
		};
		expect(await where('text-1')).toEqual(['text-difference', '#r-rep2/evidence/home/desktop/content/text-1']);
		expect(await where('content-home-desktop-heading-outline-0')).toEqual(['heading-outline', '#r-rep2/evidence/home/desktop/content/content-home-desktop-heading-outline-0']);
		wrapper.unmount();
	});
	it('shows the text when the browser refuses the copy, and says so', async () => {
		clipboard(async () => { throw new Error('denied'); });
		serve(files());
		const wrapper = await open('#r-rep2');
		await press('2', document.body);
		await wrapper.find('[data-copy-agent]').trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-copy-status]').text()).toMatch(/^The browser refused the copy/);
		expect(wrapper.find('[data-agent-text]').text()).toContain('FIX: ');
		expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
		wrapper.unmount();
	});
	it('splits a part off, decides it alone, and puts it back (R10.91)', async () => {
		const report = structuredClone(V4);
		const cell = report.entries[0].viewports[0].artifacts;
		cell.html = structuredClone(cell.content);
		delete cell.html.scope;
		for (const side of ['a', 'b']) cell.html[side].src = cell.html[side].src.replace('.json', '.txt');
		report.findings.push({ ...report.findings[0], id: 'html-1', artifact: 'html', message: 'HTML differs.' });
		serve(files(report));
		const wrapper = await open('#r-rep2');
		expect(wrapper.findAll('[data-part]').map((part) => part.attributes('data-part'))).toEqual(['screenshot', 'html']);
		await wrapper.findAll('button').find((button) => button.text() === 'Decide a part of it alone').trigger('click');
		await flushPromises();
		await wrapper.findAll('[data-split-by=part]')[1].trigger('click');
		await flushPromises();
		expect(rows(wrapper)).toHaveLength(3);
		expect(titleOf(wrapper)).toBe('The HTML of Home is different');
		await press('2');
		expect(badges(wrapper)).toEqual([null, 'Fix', null]);
		await rows(wrapper)[1].trigger('click');
		await flushPromises();
		if (!wrapper.find('[data-join]').exists()) await wrapper.findAll('button').find((button) => button.text() === 'Decide a part of it alone').trigger('click');
		await flushPromises();
		await wrapper.find('[data-join]').trigger('click');
		await flushPromises();
		expect([rows(wrapper).length, badges(wrapper)]).toEqual([2, [null, null]]);
		wrapper.unmount();
	});
	it('takes the decision away from each row whose findings change when a split ends (R10.92)', async () => {
		const report = structuredClone(V4);
		const [entry] = report.entries;
		const [desktop] = entry.viewports;
		entry.viewports = [desktop, { ...structuredClone(desktop), id: 'mobile' }];
		report.entries = [entry, { ...structuredClone(entry), id: 'about', title: 'About' }];
		report.meta.viewports = [{ id: 'desktop', width: 1280, height: 900 }, { id: 'mobile', width: 390, height: 800 }];
		const heading = (id, targetId, viewportId) => ({ id, targetId, viewportId, artifact: 'content', checkId: 'heading-outline', message: 'No h1.', runId: V4.pair.bRunId, severity: 'warning', layer: 'package' });
		report.findings = [heading('o1', 'home', 'desktop'), heading('o2', 'home', 'mobile'), heading('o3', 'about', 'desktop'), heading('o4', 'about', 'mobile')];
		delete report.delta;
		serve(files(report));
		const wrapper = await open('#r-rep2');
		const names = () => rows(wrapper).map((row) => row.text());
		const before = names().length;
		const split = async (by, at) => {
			if (!wrapper.find(`[data-split-by=${by}]`).exists()) await wrapper.findAll('button').find((button) => button.text() === 'Decide a part of it alone').trigger('click');
			await flushPromises();
			await wrapper.findAll(`[data-split-by=${by}]`)[at].trigger('click');
			await flushPromises();
		};
		const openRow = async (at) => { await rows(wrapper)[at].trigger('click'); await flushPromises(); };
		const whole = names().findIndex((name) => name.includes('No h1.'));
		await openRow(whole);
		await split('target', 1);
		await openRow(whole);
		await split('viewport', 1);
		await press('2');
		expect(badges(wrapper).filter(Boolean)).toEqual(['Fix']);
		// The target goes back into its change, so the row of the viewport holds one more finding.
		await openRow(rows(wrapper).length - 1);
		if (!wrapper.find('[data-join]').exists()) await wrapper.findAll('button').find((button) => button.text() === 'Decide a part of it alone').trigger('click');
		await flushPromises();
		await wrapper.find('[data-join]').trigger('click');
		await flushPromises();
		expect(rows(wrapper)).toHaveLength(before + 1);
		expect(badges(wrapper).filter(Boolean)).toEqual([]);
		wrapper.unmount();
	});
	it('goes back in the history to the change that was open before, and to the list (R10.26)', async () => {
		serve(files());
		const wrapper = await open('#r-rep2');
		await rows(wrapper)[1].trigger('click');
		await flushPromises();
		const state = window.history.state, { hash } = window.location;
		await rows(wrapper)[0].trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-position]').text()).toMatch(/^1 of 2/);
		window.history.replaceState(state, '', hash);
		window.dispatchEvent(new PopStateEvent('popstate', { state }));
		await flushPromises();
		expect(wrapper.find('[data-position]').text()).toMatch(/^2 of 2/);
		wrapper.unmount();
	});
	it('opens from the 1.x and 2.0 links of Exceptions, and from a link with a finding to decide (R10.94)', async () => {
		serve(files());
		for (const hash of ['#r-rep2/exceptions', '#r-rep2/evidence/home/desktop/screenshot', '#r-rep2/evidence/home']) {
			const wrapper = await open(hash);
			expect(wrapper.find('[data-screen=review]').exists(), hash).toBe(true);
			wrapper.unmount();
		}
		serve({ 'report.json': V4 });
		const adjacent = await open('#exceptions');
		expect(adjacent.find('[data-screen=review] [data-left]').text()).toBe('2 to decide');
		adjacent.unmount();
	});
	it('opens Evidence for a scope without a finding to decide (R10.94)', async () => {
		const report = structuredClone(V4);
		report.findings = [];
		serve(files(report));
		const wrapper = await open('#r-rep2/evidence/home/desktop/screenshot');
		expect(wrapper.find('[data-screen=evidence]').exists()).toBe(true);
		expect(wrapper.find('[data-decision-bar]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('says "No change to decide" beside each count that is not a match (principle 1)', async () => {
		const report = structuredClone(V4);
		report.findings = [];
		serve(files(report));
		const wrapper = await open('#r-rep2');
		expect(wrapper.find('[data-none]').text()).toBe('No change to decide · 1 not measured');
		expect(wrapper.find('[data-changes]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('shows the list and the evidence as two steps at the mobile width (R10.95)', async () => {
		serve(files());
		vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
		const wrapper = await open('#r-rep2');
		const steps = () => [wrapper.find('[data-list-step]').classes('max-lg:hidden'), wrapper.find('[data-evidence-step]').classes('max-lg:hidden')];
		expect(steps()).toEqual([false, true]);
		await press('2', document.body);
		expect(badges(wrapper), 'a key decides nothing that the person does not see').toEqual([null, null]);
		await rows(wrapper)[1].trigger('click');
		await flushPromises();
		expect(steps()).toEqual([true, false]);
		await wrapper.find('[data-to-list]').trigger('click');
		await flushPromises();
		expect(steps()).toEqual([false, true]);
		expect(document.activeElement).toBe(rows(wrapper)[1].element);
		wrapper.unmount();
	});
	it('keeps the lists that need no decision in "About this run", closed at first (R10.90 item 4)', async () => {
		serve(files());
		const wrapper = await open('#r-rep2');
		expect(wrapper.find('[data-about-run]').exists()).toBe(false);
		const box = await about(wrapper);
		expect(box.find('[data-delta]').text()).toMatch(/^vs .+: 1 new$/);
		expect(box.find('[data-fixed-none]').text()).toBe('Fixed since: nothing.');
		expect(box.find('[data-about-list=not-measured]').text()).toContain('whole item · Lint');
		expect(box.findAll('[data-run-facts] [data-run-id]').map((run) => run.text())).toEqual([V4.pair.aRunId, V4.pair.bRunId]);
		await about(wrapper);
		expect(wrapper.find('[data-about-run]').exists(), 'the button opens it, and never closes it').toBe(true);
		wrapper.unmount();
	});
	it('names fixed items, the matches and the scope line, and links Tests only from the report that Tests shows (R10.60)', async () => {
		const report = structuredClone(V4);
		report.delta.baselineChanged = true;
		report.delta.counts.fixed = 1;
		report.delta.items.push({ status: 'fixed', targetId: 'home', viewportId: 'desktop', artifact: 'html', stateA: 'complete', stateB: 'complete', classA: 'unexplained', classB: 'match' });
		report.findings = [];
		report.runs[1].noFixture = ['card', 'hero'];
		serve({ ...newestFiles(report), 'reports/rep2/report.json': report });
		const wrapper = await open(`#r-${NEWEST}`);
		expect(wrapper.find('[data-scope-line]').text()).toBe('Not compared: 2 components have no fixture.');
		const box = await about(wrapper);
		expect(box.find('[data-fixed]').text()).toContain('the baseline changed: run A is new');
		expect(box.find('[data-fixed] [data-fixed-evidence]').attributes('href')).toBe(`#r-${NEWEST}/evidence/home/desktop/html`);
		expect(box.find('[data-folded]').text()).toMatch(/^2 results match\./);
		expect(box.find('[data-folded-tests]').attributes('href')).toBe('#tests');
		wrapper.unmount();
		const other = await open('#r-rep2');
		expect((await about(other)).find('[data-folded-tests]').exists()).toBe(false);
		other.unmount();
	});
	it('says that a report without a delta does not hold the change, and that an incompatible one is not known (R10.21, R10.43)', async () => {
		const report = structuredClone(V4);
		delete report.delta;
		serve(files(report));
		let wrapper = await open('#r-rep2');
		expect((await about(wrapper)).find('[data-no-delta]').text()).toMatch(/^Not in this report\. after --delta or diff --since adds/);
		expect(wrapper.find('[data-against]').exists()).toBe(false);
		wrapper.unmount();
		const odd = structuredClone(V4);
		odd.delta = { ...odd.delta, state: 'incompatible', counts: null, items: [], itemsOmitted: 0, diagnostic: 'the settings hash differs' };
		serve(files(odd));
		wrapper = await open('#r-rep2');
		const box = await about(wrapper);
		expect(box.find('[data-newness=incompatible]').text()).toContain('the settings hash differs');
		expect([box.find('[data-delta]').exists(), box.find('[data-fixed-none]').exists()]).toEqual([false, false]);
		expect(wrapper.text()).not.toMatch(/nothing changed/i);
		wrapper.unmount();
	});
	it('reads the near misses only when a person opens them, and names each kind (R10.44, rule 7)', async () => {
		serve(files());
		const wrapper = await open('#r-rep2');
		const near = (await about(wrapper)).find('[data-near]');
		const before = fetch.mock.calls.length;
		expect(near.find('[data-near-kinds]').exists()).toBe(false);
		near.element.open = true;
		await near.trigger('toggle');
		await flushPromises();
		expect(near.findAll('[data-near-kind]').length).toBeGreaterThan(1);
		expect(fetch.mock.calls.slice(before).every(([path]) => /^reports\/rep2\//.test(String(path)) || String(path).includes('/reports/rep2/'))).toBe(true);
		wrapper.unmount();
	});
	it('lists the items slower than usual from the history, and says that a report outside it has no median (R10.62)', async () => {
		const id = (n) => `2026-12-18T10-00-0${n}-000Z-1-abcdef0`;
		const timed = (ms) => {
			const report = structuredClone(V4);
			for (const run of report.runs) run.settingsHash = HASH;
			for (const row of report.entries[0].viewports) {
				row.durations = { a: ms, b: ms };
				for (const artifact of Object.values(row.artifacts)) artifact.state = 'complete';
			}
			return report;
		};
		const list = [4, 3, 2, 1].map((n) => ({ ...INDEX.reports[0], id: id(n), path: `reports/${id(n)}/report.json` }));
		const served = { 'index.json': { ...INDEX, reports: [...list, INDEX.reports[0]] }, 'reports/rep2/report.json': V4 };
		for (const n of [4, 3, 2, 1]) served[`reports/${id(n)}/report.json`] = timed(n === 4 ? 4000 : 2000);
		serve(served);
		const wrapper = await open(`#r-${id(4)}`);
		expect((await about(wrapper)).find('[data-slower-list]').text()).toBe('Home4.0 s · median 2.0 s · +100 %');
		wrapper.unmount();
		serve(served);
		const other = await open('#r-rep2');
		expect((await about(other)).find('[data-slower-note]').text()).toBe('no median: not in the last 10 reports');
		other.unmount();
	});
	it('reads the history for the run strip of each link that opens the screen, also of an older report (R10.66, R10.90)', async () => {
		const id = (n) => `2026-12-18T10-00-${String(n).padStart(2, '0')}-000Z-1-abcdef0`;
		const newer = Array.from({ length: 11 }, (_, n) => ({ ...INDEX.reports[0], id: id(30 - n), path: `reports/${id(30 - n)}/report.json` }));
		const served = { 'index.json': { ...INDEX, reports: [...newer, INDEX.reports[0]] }, 'reports/rep2/report.json': V4 };
		for (const row of newer) served[row.path] = V4;
		for (const hash of ['#r-rep2', '#r-rep2/exceptions', `#r-${id(30)}/exceptions`]) {
			serve(served);
			const wrapper = await open(hash);
			await wrapper.findAll('button').find((button) => button.text().startsWith('The checks of this place')).trigger('click');
			await vi.waitFor(() => expect(wrapper.find('[data-cell-history] [data-strip]').exists(), hash).toBe(true));
			expect(wrapper.find('[data-history-loading]').exists(), hash).toBe(false);
			wrapper.unmount();
		}
	});
	it('names a standing record of an explained result (R9.15), and shows report text as text', async () => {
		const standing = structuredClone(V4);
		const cell = standing.entries[0].viewports[0].artifacts.screenshot;
		cell.diff.size = { a: { width: 100, height: 100 }, b: { width: 100, height: 100 } };
		const side = (id) => standing.runs.find((run) => run.id === id).side;
		standing.standing = [{ id: 's1', kind: standing.pair.kind, sideA: side(standing.pair.aRunId), sideB: side(standing.pair.bRunId), targetId: 'home', viewportId: 'desktop', artifact: 'screenshot',
			maxRatio: 4, cause: 'fluid-type', reason: 'Decided on purpose', ref: 'ADR 7', owner: 'team', status: 'active', ratio: cell.diff.ratio }];
		standing.findings.find((finding) => finding.artifact === 'content').message = 'No <b>h1</b>.';
		serve(files(standing));
		const wrapper = await open('#r-rep2');
		expect(titleOf(wrapper)).toBe('No <b>h1</b>.');
		const row = (await about(wrapper)).find('[data-about-list=explained]');
		expect(row.find('[data-status=explained]').text()).toBe('explained (standing)');
		expect(row.find('[data-standing-reason]').text()).toBe('Decided on purpose · Owner: team · Record: ADR 7');
		wrapper.unmount();
	});
	it('says that the decisions are gone when the content of the report changes, and only then (R10.92)', async () => {
		const entry = { status: 'ready', report: adaptReport(structuredClone(V4)) };
		const wrapper = mount(ReviewView, { props: { route: { screen: 'report', reportId: 'rep2' }, entry, source: 'http://localhost/report.json' } });
		expect(wrapper.find('[data-review-notice]').exists(), 'no decision was lost').toBe(false);
		await wrapper.setProps({ lost: true });
		expect(wrapper.find('[data-review-notice]').text()).toBe('The page shows another content of this report now. The decisions on the earlier content are gone.');
		wrapper.unmount();
	});
	it('turns the single-key shortcuts off in the key help, and keeps the choice (WCAG 2.1.4)', async () => {
		serve(files());
		const wrapper = await open('#r-rep2');
		await wrapper.find('[data-key-help-open]').trigger('click');
		await flushPromises();
		const help = document.querySelector('[data-key-help]');
		expect([...help.querySelectorAll('dt kbd')].map((kbd) => kbd.textContent)).toEqual(['j', 'k', '1', '2', '3', 's', 'Space', '[']);
		const box = help.querySelector('[data-shortcuts] input');
		box.checked = false;
		box.dispatchEvent(new Event('change'));
		await flushPromises();
		expect(window.localStorage.getItem('test-kit-shortcuts')).toBe('off');
		document.querySelector('[data-key-help] [data-slot=dialog-close]').click();
		await flushPromises();
		expect(wrapper.find('[data-decision-bar] kbd').exists(), 'no button names a key that does nothing').toBe(false);
		await press('j', document.body);
		await press('2', document.body);
		expect([wrapper.find('[data-position]').text().slice(0, 6), badges(wrapper)]).toEqual(['1 of 2', [null, null]]);
		window.localStorage.removeItem('test-kit-shortcuts');
		wrapper.unmount();
		const again = await open('#r-rep2');
		await press('j', document.body);
		expect(again.find('[data-position]').text()).toMatch(/^2 of 2/);
		again.unmount();
	});
});

describe('a report with titles that are not text (R9.1 does not check them)', () => {
	// The history walk of Tests reads only an id with the form of a capture run ID (R10.60).
	const ID = '2026-12-18T10-00-09-000Z-1-abcdef0';
	it.each([`#r-${ID}`, `#r-${ID}/exceptions`, `#r-${ID}/evidence`, '#tests', '#page'])('shows the ID in place of the title on %s', async (hash) => {
		const report = JSON.parse(JSON.stringify(V4));
		for (const row of [...report.entries, ...report.causes, ...report.findings]) row.title = { toString: null };
		serve({ 'index.json': { ...INDEX, reports: [{ ...INDEX.reports[0], id: ID, path: `reports/${ID}/report.json` }] }, [`reports/${ID}/report.json`]: report });
		const failed = vi.spyOn(console, 'error');
		const wrapper = await open(hash === '#page' ? `#page/${report.entries[0].id}` : hash);
		await flushPromises();
		if (hash === `#r-${ID}/evidence`) {
			window.location.hash = `#r-${ID}/evidence/${report.entries[0].id}/${report.entries[0].viewports[0].id}/screenshot`;
			window.dispatchEvent(new Event('hashchange'));
			await flushPromises();
		}
		expect(wrapper.find('main').text()).not.toMatch(/toString|\[object/);
		expect(wrapper.find('main').text()).toContain(report.entries[0].id);
		expect(failed).not.toHaveBeenCalled();
		failed.mockRestore();
		wrapper.unmount();
	});
});

describe('Runs (R10.25)', () => {
	it('shows the thumbnail of a row at its focus, and none for an unsafe path', async () => {
		const preview = { targetId: 'hero', viewportId: 'mobile', ratio: 1.234, src: 'diffs/hero.png', focus: { x: 40, y: 10 } };
		const rows = [{ ...INDEX.reports[0], preview }, { ...INDEX.reports[0], id: 'rep3', preview: { ...preview, src: '../x.png' } }];
		serve({ 'index.json': { ...INDEX, reports: rows } });
		const wrapper = await open('#runs');
		const images = wrapper.findAll('[data-thumb] img');
		expect(images).toHaveLength(1);
		expect(images[0].attributes('src')).toMatch(/\/reports\/rep2\/diffs\/hero\.png$/);
		expect(images[0].element.style.objectPosition).toBe('40% 10%');
		expect(images[0].attributes('alt')).toBe('Difference of hero at mobile');
		expect(wrapper.find('[data-thumb]').text()).toBe('1.23%');
		expect(wrapper.find('.tk-row-head').element.firstElementChild.hasAttribute('data-thumb')).toBe(true);
		await images[0].trigger('error');
		expect(wrapper.findAll('[data-thumb]')).toHaveLength(0);
		wrapper.unmount();
	});
	it('lists the reports newest first as text, with counts, change and filters', async () => {
		serve({ 'index.json': INDEX });
		const wrapper = await open();
		const rows = wrapper.findAll('[data-row]');
		expect(rows.map((r) => r.attributes('data-row'))).toEqual(['rep2', 'rep1']);
		expect(rows[0].find('a').attributes('href')).toBe('#r-rep2');
		expect(rows[0].find('.tk-row-title').text()).toBe('local: <b>main</b> → feature');
		// DESIGN.md "Comparison row": the whole row is one link, and the short identifier follows the kind.
		expect(rows[0].findAll('a')).toHaveLength(1);
		expect(rows[0].find('a [data-counts]').exists()).toBe(true);
		expect(rows[0].find('a [data-row-id]').text()).toBe('update rep2');
		expect(rows[0].find('b').exists()).toBe(false);
		expect(rows[0].find('[data-change]').text()).toBe('+1 unexplained, −1 match');
		expect(rows[1].find('a').exists()).toBe(false);
		expect(rows[1].text()).toMatch(/unavailable/);
		expect(wrapper.find('[data-trend]').text()).toMatch(/0 · 1/);
		// rep1 is unavailable and rep2 has no report.json here: no duration at all.
		expect(wrapper.find('[data-run-time]').text()).toBe('Run time: no durations recorded.');
		expect(rows[0].find('[data-counts]').text()).toBe('1 match · 0 explained · 1 unexplained');
		expect(rows[0].find('.tk-verdict').text()).toBe('unexplained');
		await wrapper.find('[data-filter=differences]').trigger('click');
		expect(wrapper.findAll('[data-row]').map((r) => r.attributes('data-row'))).toEqual(['rep2']);
		wrapper.unmount();
	});
	it('names skipped entries and never calls a store with skipped entries empty (R10.13)', async () => {
		serve({ 'index.json': { schemaVersion: 1, reports: [{ id: '../x', path: 'x' }], runs: [] } });
		const wrapper = await open();
		expect(wrapper.find('[data-state=empty]').exists()).toBe(false);
		expect(wrapper.find('[data-skipped]').text()).toMatch(/invalid id: 1/);
		expect(wrapper.find('[data-no-rows]').text()).toMatch(/No report yet/);
		wrapper.unmount();
	});
	it('reads index.json again every 30 seconds and keeps the list when a read fails (R10.25)', async () => {
		vi.useFakeTimers();
		serve({ 'index.json': INDEX });
		const wrapper = await open();
		vi.stubGlobal('fetch', vi.fn(async (path) => (path === 'index.json' ? { status: 503, text: async () => '' } : { status: 404, text: async () => '' })));
		await vi.advanceTimersByTimeAsync(30000);
		await flushPromises();
		expect(wrapper.findAll('[data-row]')).toHaveLength(2);
		expect(wrapper.find('[data-refresh-error]').text()).toMatch(/HTTP 503/);
		serve({ 'index.json': { ...INDEX, reports: INDEX.reports.slice(0, 1) } });
		await vi.advanceTimersByTimeAsync(30000);
		await flushPromises();
		expect(wrapper.findAll('[data-row]')).toHaveLength(1);
		expect(wrapper.find('[data-refresh-error]').exists()).toBe(false);
		wrapper.unmount();
		vi.useRealTimers();
	});
	it('reads a store again whose first read failed', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('fetch', vi.fn(async (path) => (path === 'index.json' ? { status: 503, text: async () => '' } : { status: 404, text: async () => '' })));
		const wrapper = await open();
		expect(wrapper.find('[data-state=error]').exists()).toBe(true);
		serve({ 'index.json': INDEX });
		await vi.advanceTimersByTimeAsync(30000);
		await flushPromises();
		expect(wrapper.findAll('[data-row]')).toHaveLength(2);
		wrapper.unmount();
		vi.useRealTimers();
	});
	it('reads the run time of the trend rows from their report.json (R10.25)', async () => {
		const ready = { ...INDEX, reports: INDEX.reports.map((r) => ({ ...r, path: `reports/${r.id}/report.json` })) };
		serve({
			'index.json': ready,
			'reports/rep2/report.json': { pair: { bRunId: 'b' }, runs: [{ id: 'b', durationMs: 61500 }] },
			'reports/rep1/report.json': { pair: { bRunId: 'b' }, runs: [{ id: 'b', durationMs: null }] },
		});
		const wrapper = await open();
		await flushPromises();
		expect(wrapper.find('[data-run-time]').text()).toMatch(/oldest first, measured on the machine of each run: not measured · 1 min 2 s/);
		wrapper.unmount();
	});
});


describe('running run (R10.24, R10.27)', () => {
	// Each test takes its own time: a run whose file is older than 30 seconds reads as stalled.
	let now;
	let index;
	const progress = (extra = {}) => ({
		schemaVersion: 1, runId: 'run9', command: 'after', side: 'local', state: 'running', startedAt: now, updatedAt: now,
		cells: { total: 8, done: 5, failed: 0 }, current: { targetId: 'home', viewportId: 'mobile', step: 'settle', stepStartedAt: now },
		estimate: { remainingMs: null, basis: 'none' }, ...extra,
	});
	beforeEach(() => {
		now = new Date().toISOString();
		index = { ...INDEX, runs: [{ id: 'run9', createdAt: now, path: 'runs/run9/run.json', progress: 'runs/run9/progress.json' }] };
	});
	it('shows the run chip and the running row above the reports', async () => {
		serve({ 'index.json': index, 'runs/run9/progress.json': progress() });
		const wrapper = await open('#runs');
		const chip = wrapper.find('[data-run-chip]');
		expect(chip.text()).toMatch(/^Run .+ · 62 %$/);
		expect(chip.attributes('href')).toBe('#run/run9');
		const row = wrapper.find('[data-running]');
		expect(row.find('a').attributes('href')).toBe('#run/run9');
		expect(row.text()).toContain('5 of 8 cells done');
		expect(row.find('[data-running-estimate]').text()).toBe('estimate not ready yet');
		wrapper.unmount();
	});
	it('names the basis of the estimate in the running row (PRODUCT.md)', async () => {
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ estimate: { remainingMs: 60000, basis: 'this-run' } }) });
		const wrapper = await open('#runs');
		expect(wrapper.find('[data-running-estimate]').text()).toMatch(/^about 1 min 0 s left, done around .+ \(estimate from the cells of this run\)$/);
		wrapper.unmount();
	});
	it('shows the progress block with the estimate not ready yet', async () => {
		serve({ 'index.json': index, 'runs/run9/progress.json': progress() });
		const wrapper = await open('#run/run9');
		expect(wrapper.find('[data-progress-current]').text()).toBe('settle of home · mobile');
		expect(wrapper.find('[data-progress-estimate]').text()).toBe('estimate not ready yet');
		expect(wrapper.find('[data-report-wait]').text()).toBe('Results arrive when the comparison ends.');
		wrapper.unmount();
	});
	it('shows run failed with the cells captured and no wait for a report', async () => {
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ state: 'failed', current: null, cells: { total: 8, done: 5, failed: 2 } }) });
		const wrapper = await open('#run/run9');
		const text = wrapper.find('[data-state="run-failed"]').text();
		expect(text).toContain('Captured: 3 of 8 cells, 2 failed');
		// The writer clears `current` at its last write: the page says that the last cell is not recorded.
		expect(text).toContain('stopped after 5 of 8 cells. The progress file does not record the last cell.');
		expect(wrapper.find('[data-report-wait]').exists()).toBe(false);
		expect(wrapper.find('[data-run-chip]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('says that every cell ended when the command failed after its capture (R6.44)', async () => {
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ state: 'failed', current: null, cells: { total: 8, done: 8, failed: 0 } }) });
		const wrapper = await open('#run/run9');
		const text = wrapper.find('[data-state="run-failed"]').text();
		expect(text).toContain('Every cell ended. The command stopped after the last cell.');
		expect(text).toContain('No comparison was made.');
		expect(text).not.toContain('does not record');
		wrapper.unmount();
	});
	it('shows run seems stalled with the stop hint', async () => {
		const old = new Date(Date.now() - 120000).toISOString();
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ updatedAt: old }) });
		const wrapper = await open('#run/run9');
		const text = wrapper.find('[data-state="stalled"]').text();
		expect(text).toContain('Last step: settle of home · mobile.');
		expect(text).toContain('Ctrl+C');
		wrapper.unmount();
	});
	it('keeps the run chip while the run seems stalled', async () => {
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ updatedAt: new Date(Date.now() - 120000).toISOString() }) });
		const wrapper = await open('#runs');
		expect(wrapper.find('[data-run-chip]').exists()).toBe(true);
		expect(wrapper.find('[data-running] [data-run-state]').text()).toBe('seems stalled');
		wrapper.unmount();
	});
	it('names no cell for a failed run when a cell ended after the last cell seen', async () => {
		const cell = { targetId: 'home', viewportId: 'mobile', step: 'settle', stepStartedAt: now };
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ current: cell, cells: { total: 8, done: 5, failed: 0 } }) });
		const wrapper = await open('#run/run9');
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ state: 'failed', current: null, cells: { total: 8, done: 6, failed: 1 } }) });
		await new Promise((resolve) => setTimeout(resolve, 2100));
		await flushPromises();
		expect(wrapper.find('[data-state="run-failed"]').text()).toContain('does not record the last cell');
		wrapper.unmount();
	}, 5000);
	it('says where a failed run stopped when no cell ended after the last cell seen', async () => {
		const cell = { targetId: 'home', viewportId: 'mobile', step: 'settle', stepStartedAt: now };
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ current: cell, cells: { total: 8, done: 5, failed: 0 } }) });
		const wrapper = await open('#run/run9');
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ state: 'failed', current: null, cells: { total: 8, done: 5, failed: 0 } }) });
		await new Promise((resolve) => setTimeout(resolve, 2100));
		await flushPromises();
		expect(wrapper.find('[data-state="run-failed"]').text()).toContain('The run stopped at settle of home · mobile.');
		wrapper.unmount();
	}, 5000);
	it('says that run, before and capture write no report', async () => {
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ command: 'before', state: 'complete', current: null }) });
		const wrapper = await open('#run/run9');
		expect(wrapper.find('[data-report-wait]').text()).toBe('This command writes no report.');
		wrapper.unmount();
	});
	it('links the report of a finished after run once it is listed', async () => {
		const done = { ...index, reports: [{ ...INDEX.reports[0], id: 'rep9', path: 'reports/rep9/report.json', createdAt: new Date(Date.now() + 1000).toISOString() }] };
		serve({ 'index.json': done, 'runs/run9/progress.json': progress({ state: 'complete', current: null }), 'reports/rep9/report.json': { schemaVersion: 4, pair: { bRunId: 'run9' } } });
		const wrapper = await open('#run/run9');
		expect(wrapper.find('[data-report-wait="found"] a').attributes('href')).toBe('#r-rep9');
		wrapper.unmount();
	});
	it('shows the review screen on Run review once the report is listed (R10.24, R10.90)', async () => {
		const done = { ...index, reports: [{ ...INDEX.reports[0], id: 'rep9', path: 'reports/rep9/report.json', createdAt: new Date(Date.now() + 1000).toISOString() }] };
		const report = JSON.parse(JSON.stringify(V4).replaceAll(`"${V4.pair.bRunId}"`, '"run9"'));
		serve({ 'index.json': done, 'runs/run9/progress.json': progress({ state: 'complete', current: null }), 'reports/rep9/report.json': report });
		const wrapper = await open('#run/run9');
		await vi.waitFor(() => expect(wrapper.findAll('[data-screen=run] [data-change]')).toHaveLength(2));
		expect(wrapper.findAll('h1')).toHaveLength(1);
		await wrapper.findAll('[data-change]')[1].trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-position]').text()).toMatch(/^2 of 2/);
		expect(window.location.hash, 'the person stays on the screen').toBe('#run/run9');
		wrapper.unmount();
	});
	// The history walk of "Slower than usual" reads only an id with the form of a capture run ID (R10.60).
	it.each(['rep9', '2026-12-18T10-00-09-000Z-1-abcdef0'])('shows the report content that the run watch checked, also when the file changes after the check, in %s (R10.24)', async (id) => {
		const row = { ...INDEX.reports[0], id, path: `reports/${id}/report.json`, createdAt: new Date(Date.now() + 1000).toISOString() };
		const named = (runId, title) => ({ ...JSON.parse(JSON.stringify(V4).replaceAll(`"${V4.pair.bRunId}"`, `"${runId}"`)), meta: { ...V4.meta, title } });
		const served = { 'index.json': { ...index, reports: [row] }, 'runs/run9/progress.json': progress({ state: 'complete', current: null }), [`reports/${id}/report.json`]: named('run9', 'The run') };
		serve(served);
		const read = globalThis.fetch;
		vi.stubGlobal('fetch', vi.fn(async (path, ...rest) => {
			const response = await read(path, ...rest);
			const text = await response.text();
			if (path === `reports/${id}/report.json`) served[path] = { ...named('run8', 'Another run'), entries: [], findings: [] };
			return { status: response.status, text: async () => text };
		}));
		const wrapper = await open('#run/run9');
		await vi.waitFor(() => expect(wrapper.find('[data-screen=run] [data-review-title]').text()).toBe('The run'));
		await flushPromises();
		expect(wrapper.find('[data-screen=run] [data-review-title]').text()).toBe('The run');
		await wrapper.find('[data-open-about]').trigger('click');
		await vi.waitFor(() => expect(wrapper.find('[data-slower] [aria-busy]').exists()).toBe(false));
		expect(wrapper.find('[data-slower]').text(), 'the times come from the shown report').not.toContain('No component or page');
		if (id === 'rep9') expect(fetch.mock.calls.filter(([path]) => path === 'reports/rep9/report.json'), 'one read, the checked one').toHaveLength(1);
		else expect(wrapper.find('[data-slower-rest]').text()).toMatch(/not measured|no median yet/);
		wrapper.unmount();
	});
	const shownId = (wrapper) => wrapper.findComponent({ name: 'ReviewView' }).props('route').reportId;
	const reviewed = (wrapper) => wrapper.findComponent({ name: 'ReviewView' }).props('entry').report.pair.bRunId;
	it.each([
		['names another run', (text) => ({ status: 200, text: async () => text })],
		['fails', () => ({ status: 500, text: async () => '' })],
	])('drops an earlier read that ends after the check of the run watch and %s (R10.24)', async (_, late) => {
		const row = { ...INDEX.reports[0], id: 'rep9', path: 'reports/rep9/report.json', createdAt: new Date(Date.now() + 1000).toISOString() };
		const named = (runId, title) => ({ ...JSON.parse(JSON.stringify(V4).replaceAll(`"${V4.pair.bRunId}"`, `"${runId}"`)), meta: { ...V4.meta, title } });
		serve({ 'index.json': { ...index, runs: [], reports: [row] }, 'runs/run9/progress.json': progress({ state: 'complete', current: null }), 'reports/rep9/report.json': named('run9', 'The run') });
		const read = globalThis.fetch;
		let endFirst = null;
		vi.stubGlobal('fetch', vi.fn((path, ...rest) => (path === 'reports/rep9/report.json' && !endFirst ? new Promise((resolve) => { endFirst = resolve; }) : read(path, ...rest))));
		const wrapper = await open('#r-rep9');
		await vi.waitFor(() => expect(endFirst).not.toBeNull());
		window.location.hash = '#run/run9';
		window.dispatchEvent(new Event('hashchange'));
		await vi.waitFor(() => expect(wrapper.find('[data-screen=run] [data-review-title]').exists()).toBe(true));
		endFirst(late(JSON.stringify(named('run8', 'Another run'))));
		await flushPromises();
		expect(wrapper.find('[data-screen=run] [data-review-title]').text()).toBe('The run');
		expect(wrapper.find('[data-screen=run] [data-state=error]').exists()).toBe(false);
		expect(reviewed(wrapper)).toBe('run9');
		wrapper.unmount();
	});
	it.each(['ready', 'late'])('opens the report link with the content that Run review shows, with a %s read of another run under the same report id (R10.24)', async (first) => {
		const row = { ...INDEX.reports[0], id: 'rep9', path: 'reports/rep9/report.json', createdAt: new Date(Date.now() + 1000).toISOString() };
		const named = (runId) => JSON.parse(JSON.stringify(V4).replaceAll(`"${V4.pair.bRunId}"`, `"${runId}"`));
		const served = { 'index.json': { ...index, runs: [], reports: [row] }, 'runs/run9/progress.json': progress({ state: 'complete', current: null }), 'reports/rep9/report.json': named('run8') };
		serve(served);
		const read = globalThis.fetch;
		let endFirst = null;
		if (first === 'late') vi.stubGlobal('fetch', vi.fn((path, ...rest) => (path === 'reports/rep9/report.json' && !endFirst ? new Promise((resolve) => { endFirst = resolve; }) : read(path, ...rest))));
		const wrapper = await open('#r-rep9');
		if (first === 'ready') await vi.waitFor(() => expect(wrapper.find('[data-change]').exists()).toBe(true));
		else await vi.waitFor(() => expect(endFirst).not.toBeNull());
		served['reports/rep9/report.json'] = named('run9');
		window.location.hash = '#run/run9';
		window.dispatchEvent(new Event('hashchange'));
		await vi.waitFor(() => expect(wrapper.find('[data-screen=run] [data-change]').exists()).toBe(true));
		window.location.hash = wrapper.find('[data-report-wait="found"] a').attributes('href');
		window.dispatchEvent(new Event('hashchange'));
		await vi.waitFor(() => expect(wrapper.find('[data-screen=run]').exists()).toBe(false));
		endFirst?.({ status: 200, text: async () => JSON.stringify(named('run8')) });
		await flushPromises();
		expect(wrapper.findAll('[data-change]')).toHaveLength(2);
		expect(reviewed(wrapper)).toBe('run9');
		wrapper.unmount();
	});
	it('opens no changes of another run from the link of a report that cannot be read (R10.24)', async () => {
		const row = { ...INDEX.reports[0], id: 'rep9', path: 'reports/rep9/report.json', createdAt: new Date(Date.now() + 1000).toISOString() };
		const served = { 'index.json': { ...index, runs: [], reports: [row] }, 'runs/run9/progress.json': progress({ state: 'complete', current: null }), 'reports/rep9/report.json': JSON.parse(JSON.stringify(V4).replaceAll(`"${V4.pair.bRunId}"`, '"run8"')) };
		serve(served);
		const wrapper = await open('#r-rep9');
		await vi.waitFor(() => expect(wrapper.find('[data-change]').exists()).toBe(true));
		served['reports/rep9/report.json'] = { schemaVersion: 4, pair: { bRunId: 'run9' } };
		window.location.hash = '#run/run9';
		window.dispatchEvent(new Event('hashchange'));
		await vi.waitFor(() => expect(wrapper.find('[data-report-wait] a').exists()).toBe(true));
		window.location.hash = wrapper.find('[data-report-wait] a').attributes('href');
		window.dispatchEvent(new Event('hashchange'));
		await vi.waitFor(() => expect(wrapper.find('[data-screen=review] [data-state=error]').exists()).toBe(true));
		expect(wrapper.find('[data-change]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('reads an invalid report of the run again with the next index read (R10.24)', async () => {
		const row = { ...INDEX.reports[0], id: 'rep9', path: 'reports/rep9/report.json', createdAt: new Date(Date.now() + 1000).toISOString() };
		const served = { 'index.json': { ...index, reports: [row] }, 'runs/run9/progress.json': progress({ state: 'complete', current: null }), 'reports/rep9/report.json': { schemaVersion: 4, pair: { bRunId: 'run9' } } };
		serve(served);
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#run/run9');
		await vi.waitFor(() => expect(wrapper.find('[data-screen=run] [data-state=error]').exists()).toBe(true));
		expect(wrapper.find('[data-report-wait]').text()).toContain('cannot be read');
		// The new check changes nothing on the page while the report stays invalid: the live region stays quiet.
		const line = wrapper.find('[data-report-wait]').element;
		served['index.json'] = { ...served['index.json'] };
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await flushPromises();
		expect(wrapper.find('[data-report-wait]').element).toBe(line);
		served['reports/rep9/report.json'] = JSON.parse(JSON.stringify(V4).replaceAll(`"${V4.pair.bRunId}"`, '"run9"'));
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await vi.waitFor(() => expect(wrapper.find('[data-screen=run] [data-change]').exists()).toBe(true));
		expect(wrapper.find('[data-place-link]').attributes('href'), 'a place in Run review has its own link (R10.94)').toBe('#r-rep9/evidence/home/desktop/screenshot/home-desktop');
		timers.mockRestore();
		wrapper.unmount();
	});
	it.each([
		['the index no longer lists', (first) => ({ ...first, path: null })],
		['has no time any more', (first) => ({ ...first, createdAt: null })],
		['is not later than the start of the run', (first) => ({ ...first, createdAt: '2026-01-01T00:00:00.000Z' })],
	])('leaves a report that %s and shows the next report of the run (R10.24)', async (_, gone) => {
		const row = (id, seconds) => ({ ...INDEX.reports[0], id, path: `reports/${id}/report.json`, createdAt: new Date(Date.now() + seconds * 1000).toISOString() });
		const report = JSON.parse(JSON.stringify(V4).replaceAll(`"${V4.pair.bRunId}"`, '"run9"'));
		const [first, next] = [row('rep9', 1), row('rep10', 2)];
		const served = { 'index.json': { ...index, reports: [first] }, 'runs/run9/progress.json': progress({ state: 'complete', current: null }), 'reports/rep9/report.json': report, 'reports/rep10/report.json': report };
		serve(served);
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#run/run9');
		const refresh = timers.mock.calls.find(([, ms]) => ms === 30000)[0];
		await vi.waitFor(() => expect(shownId(wrapper)).toBe('rep9'));
		// Without another report the page waits again, and shows no result of the report that is gone.
		served['index.json'] = { ...index, reports: [gone(first)] };
		await refresh();
		await flushPromises();
		expect(wrapper.find('[data-report-wait="waiting"]').exists()).toBe(true);
		expect(wrapper.find('[data-change]').exists()).toBe(false);
		expect(wrapper.find('[data-screen=run]').exists()).toBe(true);
		served['index.json'] = { ...index, reports: [next, gone(first)] };
		await refresh();
		document.dispatchEvent(new Event('visibilitychange'));
		await vi.waitFor(() => expect(shownId(wrapper)).toBe('rep10'));
		timers.mockRestore();
		wrapper.unmount();
	});
	// docs/viewer-workflow.md, "Rules for every path": the page never changes the active item without saying why.
	async function replaceReport(change, act, first = (report) => report) {
		const row = (id, seconds) => ({ ...INDEX.reports[0], id, path: `reports/${id}/report.json`, createdAt: new Date(Date.now() + seconds * 1000).toISOString() });
		const report = first(JSON.parse(JSON.stringify(V4).replaceAll(`"${V4.pair.bRunId}"`, '"run9"')));
		const served = { 'index.json': { ...index, reports: [row('rep9', 1)] }, 'runs/run9/progress.json': progress({ state: 'complete', current: null }), 'reports/rep9/report.json': report };
		serve(served);
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#run/run9');
		const refresh = timers.mock.calls.find(([, ms]) => ms === 30000)[0];
		timers.mockRestore();
		await vi.waitFor(() => expect(wrapper.findAll('[data-change]')).toHaveLength(2));
		const names = wrapper.findAll('[data-change]').map((row) => row.attributes('data-change'));
		await act(wrapper);
		served['reports/rep10/report.json'] = change(structuredClone(report));
		served['index.json'] = { ...index, reports: [row('rep10', 2), row('rep9', 1)] };
		await refresh();
		await vi.waitFor(() => expect(wrapper.find('[data-report-wait="found"]').text()).toContain('rep10'));
		await flushPromises();
		return { wrapper, names, served, refresh };
	}
	const withoutFirst = (report) => ({ ...report, findings: report.findings.filter((finding) => finding.artifact !== 'screenshot'), entries: report.entries.map((entry, i) => (i ? entry : { ...entry, viewports: entry.viewports.map((viewport) => ({ ...viewport, artifacts: { ...viewport.artifacts, screenshot: { ...viewport.artifacts.screenshot, class: 'match' } } })) })) });
	it('says that another report of the run shows, and where the decisions on the earlier one are (R10.92)', async () => {
		const { wrapper, names, served, refresh } = await replaceReport(withoutFirst, async (page) => {
			document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
			await flushPromises();
			expect(page.find('[data-left]').text()).toBe('1 of 2 left to decide');
		});
		expect(wrapper.findAll('[data-change]').map((row) => row.attributes('data-change'))).toEqual([names[1]]);
		expect(wrapper.find('[data-left]').text()).toBe('1 to decide');
		expect(wrapper.find('[data-decision-badge]').exists()).toBe(false);
		expect(wrapper.find('[data-report-changed]').text()).toBe('This run has another report now, and the page shows it.');
		expect(wrapper.find('[data-earlier-decisions]').text()).toBe('You decided on an earlier report of this run, and the decisions are not copied: rep9');
		expect(wrapper.find('[data-earlier-decisions] a').attributes('href')).toBe('#r-rep9');
		expect(wrapper.find('[data-review-notice]').exists(), 'the page says it once').toBe(false);
		// The live region is on the page before the text comes, and an earlier notice goes away with its report.
		const region = wrapper.find('[data-report-changed]').element.parentElement;
		expect(region.getAttribute('role')).toBe('status');
		served['index.json'] = { ...index, reports: [] };
		await refresh();
		await vi.waitFor(() => expect(wrapper.find('[data-report-changed]').exists()).toBe(false));
		expect(region.isConnected).toBe(true);
		wrapper.unmount();
	});
	it('shows the first area and reads the near misses again when another report of the run replaces an open one', async () => {
		const region = (x) => ({ x, y: 10, width: 40, height: 40 });
		const areas = (report, regions) => { Object.assign(report.entries[0].viewports[0].artifacts.screenshot.diff, { size: { a: { width: 400, height: 400 }, b: { width: 400, height: 400 } }, regions }); return report; };
		let near = null;
		const { wrapper } = await replaceReport((report) => areas(report, [region(10)]), async (page) => {
			await page.findAll('[data-change]')[0].trigger('click');
			await flushPromises();
			await page.find('[data-open-about]').trigger('click');
			await flushPromises();
			near = page.find('[data-near]');
			near.element.open = true;
			await near.trigger('toggle');
			await flushPromises();
			expect(page.find('[data-near-kinds]').exists()).toBe(true);
			await page.find('[data-area=next]').trigger('click');
			page.find('[data-area=previous]').element.focus();
			expect(page.find('[data-area-count]').text()).toBe('Area 2 of 2');
		}, (report) => areas(report, [region(10), region(200)]));
		expect(wrapper.find('[data-area-count]').text()).toBe('Area 1 of 1');
		expect(wrapper.find('[data-near-kinds]').exists(), 'the near misses of the earlier report are gone').toBe(false);
		expect(document.activeElement, 'the focus goes to the open change').toBe(wrapper.find('[data-change-title]').element);
		wrapper.unmount();
	});
	it('keeps the open change when another report of the run moves it', async () => {
		const { wrapper, names } = await replaceReport(withoutFirst, async (page) => {
			await page.findAll('[data-change]')[1].trigger('click');
			await flushPromises();
			expect(page.find('[data-position]').text()).toMatch(/^2 of 2/);
		});
		expect(wrapper.find('[data-position]').text()).toMatch(/^1 of 1/);
		expect(wrapper.find('[data-change][aria-current=true]').attributes('data-change')).toBe(names[1]);
		expect(wrapper.find('[data-report-changed]').text()).toBe('This run has another report now, and the page shows it.');
		expect(document.activeElement, 'the focus never falls to the page').not.toBe(document.body);
		wrapper.unmount();
	});
	it('names the open place that another report of the run no longer holds, and still asks about its decisions (R10.92, R10.93)', async () => {
		const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
		const { wrapper, names } = await replaceReport(withoutFirst, async (page) => {
			await page.findAll('[data-change]')[0].trigger('click');
			await flushPromises();
			document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
			await flushPromises();
			expect(leaves()).toBe(false);
			await page.findAll('[data-change]')[0].trigger('click');
			await flushPromises();
		});
		expect(wrapper.find('[data-change][aria-current=true]').attributes('data-change')).toBe(names[1]);
		expect(wrapper.find('[data-review-notice]').text()).toBe('The place that was open has no finding to decide now: Home · desktop · Visual.');
		expect(leaves(), 'the earlier report still holds the decision').toBe(false);
		wrapper.unmount();
	});
	it('names the lost place also when the run has no report for a moment', async () => {
		const { wrapper, served, refresh } = await replaceReport((report) => report, async (page) => {
			await page.findAll('[data-change]')[0].trigger('click');
			await flushPromises();
			document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
			await flushPromises();
			await page.findAll('[data-change]')[0].trigger('click');
			await flushPromises();
		});
		expect(wrapper.find('[data-decision-badge]').exists(), 'another report with the same content keeps the decision').toBe(true);
		expect(wrapper.find('[data-report-changed]').text()).toBe('This run has another report now, and the page shows it.');
		const { reports } = served['index.json'];
		served['index.json'] = { ...served['index.json'], reports: [] };
		await refresh();
		await vi.waitFor(() => expect(wrapper.find('[data-report-wait="waiting"]').exists()).toBe(true));
		expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true })), 'no screen can show the decision').toBe(true);
		served['reports/rep11/report.json'] = withoutFirst(served['reports/rep10/report.json']);
		served['index.json'] = { ...served['index.json'], reports: [{ ...reports[0], id: 'rep11', path: 'reports/rep11/report.json', createdAt: new Date(Date.now() + 4000).toISOString() }] };
		await refresh();
		// A page that is visible again looks for the report at once.
		document.dispatchEvent(new Event('visibilitychange'));
		await vi.waitFor(() => expect(wrapper.find('[data-review-notice]').text()).toBe('The place that was open has no finding to decide now: Home · desktop · Visual.'));
		expect(wrapper.find('[data-decision-badge]').exists()).toBe(false);
		expect(wrapper.find('[data-earlier-decisions]').text()).toBe('The decisions on the earlier report rep9 are gone: the store no longer lists it.');
		expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
		wrapper.unmount();
	});
	it('keeps the decisions of Run review when the person leaves it and comes back (R10.92, R10.93)', async () => {
		const go = async (hash) => { window.history.replaceState(null, '', hash); window.dispatchEvent(new HashChangeEvent('hashchange')); await flushPromises(); };
		const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
		const { wrapper, served, refresh } = await replaceReport((report) => report, async (page) => {
			document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
			await flushPromises();
			expect(page.findAll('[data-decision-badge]')).toHaveLength(1);
		});
		// Without a running run in the list, the page forgets the run when the person leaves it.
		served['index.json'] = { ...served['index.json'], runs: [] };
		await refresh();
		await go('#runs');
		expect(wrapper.find('[data-screen=run]').exists()).toBe(false);
		expect(leaves()).toBe(false);
		await go('#run/run9');
		await vi.waitFor(() => expect(wrapper.findAll('[data-change]')).toHaveLength(2));
		expect(wrapper.findAll('[data-decision-badge]')).toHaveLength(1);
		expect(wrapper.find('[data-left]').text()).toBe('1 of 2 left to decide');
		wrapper.unmount();
	});
	it.each([['a newer report', 'rep10'], ['another content of its report', 'rep9']])('names the decisions when the person comes back to a run that has %s', async (_, id) => {
		const go = async (hash) => { window.history.replaceState(null, '', hash); window.dispatchEvent(new HashChangeEvent('hashchange')); await flushPromises(); };
		const { wrapper, served, refresh } = await replaceReport((report) => report, async () => {});
		const only = (row) => { served['index.json'] = { ...served['index.json'], runs: [], reports: [row] }; };
		// The list has no running run, so the page forgets the run when the person leaves it.
		const [newer, older] = served['index.json'].reports;
		await go('#runs');
		only(older);
		await refresh();
		await go('#run/run9');
		await vi.waitFor(() => expect(wrapper.find('[data-report-wait="found"]').text()).toContain('rep9'));
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
		await flushPromises();
		expect(wrapper.findAll('[data-decision-badge]')).toHaveLength(1);
		await go('#runs');
		served[`reports/${id}/report.json`] = withoutFirst(served['reports/rep9/report.json']);
		if (id === 'rep10') served['index.json'] = { ...served['index.json'], reports: [newer, older] };
		await refresh();
		await go('#run/run9');
		await vi.waitFor(() => expect(wrapper.find('[data-report-wait="found"]').text()).toContain(id));
		await flushPromises();
		expect(wrapper.find('[data-decision-badge]').exists()).toBe(false);
		const leaves = window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
		if (id === 'rep9') {
			expect(wrapper.find('[data-review-notice]').text()).toMatch(/^The page shows another content of this report now\. The decisions on the earlier content are gone\./);
			expect(leaves).toBe(true);
		} else {
			expect(wrapper.find('[data-earlier-decisions] a').attributes('href')).toBe('#r-rep9');
			expect(leaves).toBe(false);
			await go('#r-rep9');
			await vi.waitFor(() => expect(wrapper.findAll('[data-decision-badge]')).toHaveLength(1));
		}
		wrapper.unmount();
	});
	it('says that a newer report of the run cannot be read while an older one shows (R10.24)', async () => {
		const { wrapper, served, refresh } = await replaceReport((report) => report, async () => {});
		expect(wrapper.find('[data-report-unread]').exists()).toBe(false);
		served['index.json'] = { ...served['index.json'], reports: [{ ...served['index.json'].reports[0], id: 'rep11', path: 'reports/rep11/report.json', createdAt: new Date(Date.now() + 3000).toISOString() }, ...served['index.json'].reports] };
		await refresh();
		await vi.waitFor(() => expect(wrapper.find('[data-report-unread]').text()).toContain('rep11'));
		expect(wrapper.find('[data-report-wait="found"]').text()).toContain('rep10');
		served['reports/rep11/report.json'] = served['reports/rep10/report.json'];
		served['index.json'] = { ...served['index.json'] };
		await refresh();
		await vi.waitFor(() => expect(wrapper.find('[data-report-wait="found"]').text()).toContain('rep11'));
		expect(wrapper.find('[data-report-unread]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('moves the focus from the report link to the run when the report is gone', async () => {
		const { wrapper, served, refresh } = await replaceReport((report) => report, async () => {});
		wrapper.find('[data-report-wait="found"] a').element.focus();
		served['index.json'] = { ...index, reports: [] };
		await refresh();
		await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.find('[data-screen=run] h1').element));
		wrapper.unmount();
	});
	it('keeps the key help open, and the focus in it, when the report changes under it', async () => {
		const { wrapper } = await replaceReport((report) => ({ ...report, findings: [], entries: [] }), async (page) => {
			await page.find('[data-key-help-open]').trigger('click');
			await vi.waitFor(() => expect(document.activeElement?.closest('[data-key-help]')).not.toBeNull());
		});
		expect(document.activeElement.closest('[data-key-help]')).not.toBeNull();
		document.querySelector('[data-key-help] [data-slot=dialog-close]').click();
		await vi.waitFor(() => expect(document.querySelector('[data-key-help]')).toBeNull());
		await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.find('[data-key-help-open]').element));
		wrapper.unmount();
	});
	it('says that the report shown before is gone, and moves the focus to the run', async () => {
		const { wrapper, served, refresh } = await replaceReport((report) => ({ ...report, findings: [], entries: [] }), async (page) => {
			await page.findAll('[data-change]')[0].trigger('click');
			await flushPromises();
		});
		expect(wrapper.find('[data-none]').text()).toMatch(/^No change to decide/);
		served['index.json'] = { ...index, reports: [] };
		await refresh();
		await vi.waitFor(() => expect(wrapper.find('[data-report-wait="waiting"]').text()).toMatch(/^The report shown before is no longer available for this run\. Waiting/));
		await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.find('[data-screen=run] h1').element));
		wrapper.unmount();
	});
	it('opens Runs with a notice when the run has no readable progress (R10.26)', async () => {
		for (const file of ['{"bad": true}', undefined]) {
			serve(file === undefined ? { 'index.json': index } : { 'index.json': index, 'runs/run9/progress.json': file });
			const wrapper = await open('#run/run9');
			expect(wrapper.find('[data-screen="runs"]').exists()).toBe(true);
			expect(wrapper.find('[data-notice]').text()).toContain('No progress of the run of the link can be read');
			expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Runs');
			wrapper.unmount();
		}
	});
	it('shows the header path of Run review as a link to the run (R10.22)', async () => {
		serve({ 'index.json': index, 'runs/run9/progress.json': progress() });
		const wrapper = await open('#run/run9');
		const part = wrapper.find('[data-path] a');
		expect(part.text()).toMatch(/^Run .+/);
		expect(part.attributes('href')).toBe('#run/run9');
		expect(part.attributes('aria-current')).toBe('location');
		wrapper.unmount();
	});
	it('shows the basis of the estimate and the way to stop under the block', async () => {
		serve({ 'index.json': index, 'runs/run9/progress.json': progress({ estimate: { remainingMs: 60000, basis: 'previous-run' } }) });
		const wrapper = await open('#run/run9');
		expect(wrapper.find('[data-progress-estimate]').text()).toMatch(/^about 1 min 0 s left, done around .+/);
		expect(wrapper.find('[data-progress-basis]').text()).toBe('estimate from the previous run with the same settings');
		expect(wrapper.find('[data-progress-stop]').text()).toBe('Stop with Ctrl+C in the terminal.');
		expect(wrapper.find('h1 span').attributes('title')).toBe(now);
		wrapper.unmount();
	});
});

describe('Evidence (R10.30, R10.31, R10.94)', () => {
	// The Evidence screen shows a place without a finding to decide: here a cause or an allowlist entry explains each finding.
	const print = `sha256:${'e'.repeat(64)}`;
	const explain = (report) => {
		report.causes = [{ id: 'known', title: 'Known', known: true }];
		const absolute = report.findings.filter((finding) => report.checks[finding.checkId]?.basis === 'absolute');
		for (const finding of report.findings) Object.assign(finding, absolute.includes(finding) ? { evidenceFingerprint: print } : { causeId: 'known' });
		report.allowlist = [...(report.allowlist ?? []), ...absolute.map((finding) => ({ checkId: finding.checkId, targetId: finding.targetId, fingerprint: print, reason: 'Known.', owner: 'team-a', status: 'active' }))];
		return report;
	};
	const seenFiles = (change = () => {}) => { const report = structuredClone(V4); change(report); return { 'index.json': INDEX, 'reports/rep2/report.json': explain(report) }; };
	it('shows the item with its viewport row, its tabs and the screenshots of the report folder', async () => {
		serve(seenFiles());
		const wrapper = await open('#r-rep2/evidence/home/desktop/screenshot');
		expect(wrapper.find('[data-screen=evidence] h1').text()).toBe('Home');
		expect(wrapper.find('[data-viewport=desktop]').text()).toBe('desktop · explained');
		expect(wrapper.findAll('[data-tab]').map((tab) => tab.text().replace(/\u00a0/g, ' '))).toEqual(['Visual · explained 1', expect.stringMatching(/^Content/)]);
		expect(wrapper.find('[data-tab=screenshot] .tk-dot').exists()).toBe(true);
		expect(wrapper.find('[data-checks-note]').text()).toBe('Only the checks set up in the config run. Nothing runs by default.');
		expect(wrapper.find('[data-caption]').text()).toMatch(/^A = local \(before\) · B = local \(after\) · /);
		expect(wrapper.find('[data-tab=content]').attributes('href')).toBe('#r-rep2/evidence/home/desktop/content');
		const images = wrapper.findAll('[data-evidence=screenshot] img');
		expect(images).toHaveLength(2);
		expect(images[0].attributes('src')).toMatch(/\/reports\/rep2\/runs\/.+\/screenshots\/home\/desktop\.png$/);
		expect(wrapper.find('[data-measured]').text()).toMatch(/^Measured: pixel difference 0\.5% \(display hint: match below 3%\) · page height /);
		expect(wrapper.findAll('[data-path] a').map((a) => a.text())).toEqual([expect.stringMatching(/^Run /), 'home · desktop · Visual']);
		wrapper.unmount();
	});
	it('shows an absent viewport, the cell facts and the check list as text (R10.27, R10.30)', async () => {
		const report = structuredClone(V4);
		report.meta.viewports.push({ id: 'mobile', width: 390, height: 800 });
		const cell = report.entries.find((entry) => entry.id === 'home').viewports[0];
		cell.availability = { a: 'ok', b: 'http-error' };
		cell.diagnostic = '<b>B answers 500.</b>';
		// A content tab with no executed check has no class (classify.js): it reads "unclassified", never a blank.
		cell.artifacts.content.diff = { ...cell.artifacts.content.diff, checks: 0 };
		// R10.30: a finding of an absolute check outside the evidence types (here a11y) shows in the check list, as text.
		report.findings.push({ id: 'home-a11y', targetId: 'home', viewportId: 'desktop', artifact: 'a11y', checkId: 'heading-outline', runId: report.runs[1].id, layer: 'package', severity: 'warning', message: '<i>No label</i>', location: { selector: 'input#q' } });
		// R9.12: the allowlist entries of the item list in Checks, with the check id in the record style. Text only.
		// The cell stays open for a look: only the finding of the screenshot is in a change, and a cause explains it.
		explain(report).allowlist = [{ checkId: 'heading-outline', targetId: 'home', fingerprint: print, reason: '<b>Legacy page.</b>', owner: 'team-a', status: 'active' }];
		delete report.findings.at(-1).evidenceFingerprint;
		serve({ 'index.json': INDEX, 'reports/rep2/report.json': report });
		const wrapper = await open('#r-rep2/evidence/home/desktop/screenshot');
		const absent = wrapper.find('[data-absent]');
		expect(absent.text()).toBe('mobile · missing');
		expect(absent.element.tagName).toBe('SPAN');
		expect(wrapper.find('[data-availability]').text()).toBe('B: http-error');
		expect(wrapper.find('[data-tab=content]').text().replace(/\u00a0/g, ' ')).toBe('Content · unclassified 1 finding');
		expect(wrapper.find('[data-cell-error]').text()).toBe('<b>B answers 500.</b>');
		expect(wrapper.find('[data-cell-error] b').exists()).toBe(false);
		const listed = wrapper.findAll('[data-check-list] [data-check-finding]').map((row) => row.findAll(':scope > span').map((part) => part.text()));
		expect(listed).toEqual([['<i>No label</i>', 'Heading outline (heading-outline) · desktop · input#q', 'unexplained']]);
		const entry = wrapper.find('[data-allowlist] [data-allowlist-entry]');
		expect(entry.exists(), 'the allowlist group renders').toBe(true);
		expect(entry.find('.tk-record').text()).toBe('heading-outline');
		expect(entry.text()).toContain('Reason: <b>Legacy page.</b> Owner: team-a.');
		expect(entry.find('b').exists()).toBe(false);
		expect(wrapper.find('[data-check-list] i').exists()).toBe(false);
		wrapper.unmount();
	});
	it('opens the worst item of the report for an evidence link without an item (R10.14)', async () => {
		serve(seenFiles());
		const wrapper = await open('#r-rep2/evidence');
		expect(wrapper.find('[data-screen=evidence] h1').text()).toBe('Home');
		expect(wrapper.find('[data-notice]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('opens the mode of the link and keeps it in the mode links (R10.31, R10.26)', async () => {
		serve(seenFiles());
		const wrapper = await open('#r-rep2/evidence/home/desktop/screenshot?mode=difference');
		expect(wrapper.find('[data-evidence=screenshot]').attributes('data-view')).toBe('difference');
		expect(wrapper.findAll('[data-mode-link]').map((a) => [a.text(), a.attributes('href')])).toEqual([
			['Side by side', '#r-rep2/evidence/home/desktop/screenshot'],
			['Slider', '#r-rep2/evidence/home/desktop/screenshot?mode=slider'],
			['Difference', '#r-rep2/evidence/home/desktop/screenshot?mode=difference'],
			['Blink', '#r-rep2/evidence/home/desktop/screenshot?mode=blink'],
		]);
		expect(wrapper.find('[data-mode-link=difference]').attributes('aria-current')).toBe('true');
		expect(wrapper.find('[data-side=diff] img').attributes('src')).toMatch(/\/reports\/rep2\/diff\/home\/desktop\.png$/);
		expect(wrapper.find('[data-what-changed]').text()).toContain('This report does not record the changed areas.');
		wrapper.unmount();
	});
	it('shows Side by side and says why when Slider has no recorded size (R10.31, R8.18)', async () => {
		serve(seenFiles());
		const wrapper = await open('#r-rep2/evidence/home/desktop/screenshot?mode=slider');
		expect(wrapper.find('[data-evidence=screenshot]').attributes('data-view')).toBe('side-by-side');
		expect(wrapper.find('[data-mode-fallback]').text()).toBe('Slider needs the size of both images, and this report does not record it. Side by side shows them.');
		expect(wrapper.find('[data-mode-link=side-by-side]').attributes('aria-current')).toBe('true');
		expect(wrapper.find('[data-mode-link=slider]').attributes('aria-current')).toBeUndefined();
		wrapper.unmount();
	});
	it('names in the header path the type that opened, not the missing type of the link', async () => {
		serve(seenFiles());
		const wrapper = await open('#r-rep2/evidence/home/desktop/html');
		expect(wrapper.findAll('[data-path] a').at(-1).text()).toBe('home · desktop · Visual');
		wrapper.unmount();
	});
	it('names an unknown finding of a link and opens the item without it (R10.14)', async () => {
		serve(seenFiles());
		const wrapper = await open('#r-rep2/evidence/home/desktop/screenshot/nofinding');
		expect(wrapper.find('[data-notice]').text()).toBe('The report has no finding of this link. The item opens without it.');
		wrapper.unmount();
	});
	it('shows the size signal of R8.18 when A and B differ in size', async () => {
		const report = structuredClone(V4);
		report.entries[0].viewports[0].artifacts.screenshot.diff.size = { a: { width: 1280, height: 2000 }, b: { width: 1280, height: 1340 } };
		serve({ 'index.json': INDEX, 'reports/rep2/report.json': report });
		const wrapper = await open('#r-rep2/evidence/home/desktop');
		expect(wrapper.find('[data-size-signal]').text()).toBe('Size: A 1280×2000 px · B 1280×1340 px · height 33.0 %');
		expect(wrapper.find('[data-measured]').text()).toContain('page height −660 px');
		expect(wrapper.find('[data-caption]').text()).toContain('A 1280 × 2000 px, B 1280 × 1340 px');
		wrapper.unmount();
	});
	it('shows a design pair in the Design tab: side by side, overlay and the parts in words (R10.35)', async () => {
		const src = 'diff/layout/home/desktop.json';
		const report = structuredClone(V4);
		const cell = report.entries[0].viewports[0];
		const provenance = (path) => ({ src: path, tool: 'test-kit-layout', version: '1', settingsHash: `sha256:${'a'.repeat(64)}` });
		cell.artifacts.layout = { state: 'complete', scope: { checks: ['layout'] }, a: provenance('runs/a/l.json'), b: provenance('runs/b/l.json'), diff: { ...provenance(src), changed: true, checks: 1 } };
		cell.artifacts.screenshot.diff.size = { a: { width: 800, height: 600 }, b: { width: 800, height: 900 } };
		const run = report.runs.find((item) => item.id === report.pair.aRunId);
		run.settings = { ...run.settings, sides: { [run.side]: { kind: 'design', provider: 'claude-design' } } };
		report.checks.layout = { basis: 'relative', layer: 'package', title: 'Layout parts' };
		report.findings.push({ id: 'part-1', targetId: 'home', viewportId: 'desktop', artifact: 'layout', checkId: 'layout', message: 'Layout part hero box.width: A 10, B 20.', part: 'hero', property: 'box.width' });
		const stored = JSON.stringify({ changed: true, counts: { parts: 2, match: 1, differs: 1, missing: 0, count: 0, differences: 1 }, parts: [{ id: 'nav', state: 'match' }, { id: 'hero', state: 'differs' }], differences: [{ part: 'hero', property: 'box.width', kind: 'differs', a: 10, b: 20 }], differencesOmitted: 0 });
		let broken = false;
		serve({ 'index.json': INDEX, 'reports/rep2/report.json': report });
		const plain = globalThis.fetch;
		vi.stubGlobal('fetch', vi.fn(async (path, options) => (String(path).endsWith(src) ? (broken ? new Response('', { status: 404 }) : new Response(stored)) : plain(path, options))));
		let wrapper = await open('#r-rep2/evidence/home/desktop//part-1');
		await vi.waitFor(() => expect(wrapper.find('[data-difference]').exists()).toBe(true));
		expect(wrapper.find('[data-screen=review] [data-artifact=layout]').exists(), 'a finding to decide opens the review screen').toBe(true);
		expect(wrapper.findAll('[data-difference] > *').map((part) => part.text())).toEqual(['hero', 'width', '10 px', '20 px', 'unexplained']);
		expect(wrapper.find('[data-parts-sentence]').text()).toBe('2 parts: 1 differs, 1 match.');
		const named = () => wrapper.findAll('[data-parts] li').map((part) => part.attributes('data-part'));
		expect(named(), 'a part that matches is a count').toEqual(['hero']);
		await wrapper.find('[data-parts-match]').trigger('click');
		expect(named()).toEqual(['hero', 'nav']);
		expect(wrapper.find('[data-findings]').exists(), 'the evidence shows it once').toBe(false);
		expect(wrapper.find('[data-modes]').exists(), 'the view of this tab is not a mode link').toBe(false);
		await wrapper.find('[data-design-view=overlay]').trigger('click');
		expect(wrapper.find('[data-overlay-legend]').text()).toContain('(design file)');
		expect(wrapper.findAll('[data-side=overlay] img')).toHaveLength(2);
		await wrapper.find('[data-overlay-strength] input').setValue(80);
		expect(wrapper.findAll('[data-side=overlay] img')[1].element.style.opacity).toBe('0.8');
		await wrapper.find('[data-show-parts]').setValue(false);
		expect(wrapper.find('[data-difference]').exists()).toBe(false);
		wrapper.unmount();
		broken = true;
		cell.artifacts.layout.diff.findingsOmitted = 50;
		wrapper = await open('#r-rep2/evidence/home/desktop/layout');
		await vi.waitFor(() => expect(wrapper.find('[data-detail-error]').exists()).toBe(true));
		expect(wrapper.find('[data-detail-findings]').text(), 'the findings show without the file').toContain('Layout part hero');
		expect(wrapper.find('[data-findings-omitted]').text()).toBe('50 more differences have no finding in this report.');
		wrapper.unmount();
		// A design side of files or Figma has images only (R8.15): the tab shows them and says that there are no parts.
		delete cell.artifacts.layout;
		report.findings.pop();
		report.entries[0].artifacts = { ...report.entries[0].artifacts, lint: { state: 'missing', diagnostic: 'No lint result for this target.' } };
		explain(report);
		wrapper = await open('#r-rep2/evidence/home/desktop/layout');
		expect(wrapper.find('[data-tab=layout]').text()).toBe('Design');
		expect(wrapper.find('[data-result][aria-current=true]').attributes('href'), 'the result in view keeps this tab').toBe('#r-rep2/evidence/home/desktop/layout');
		expect(wrapper.find('[data-design-no-parts]').exists()).toBe(true);
		expect(wrapper.findAll('[data-path] a').at(-1).text()).toBe('home · desktop · Design');
		expect(wrapper.findAll('[data-design] img')).toHaveLength(2);
		await wrapper.findAll('[data-design] img')[1].trigger('error');
		await wrapper.find('[data-design-view=overlay]').trigger('click');
		expect(wrapper.find('[data-mode-fallback]').text()).toContain('Overlay needs both images');
		expect(wrapper.find('[data-design-view=side-by-side]').attributes('aria-pressed'), 'the switch marks the view on the page').toBe('true');
		wrapper.unmount();
		// A layout finding without a layout result has no parts to show, and its message stays.
		report.findings.push({ id: 'part-1', targetId: 'home', viewportId: 'desktop', artifact: 'layout', checkId: 'layout', message: 'Layout part hero box.width: A 10, B 20.', part: 'hero', property: 'box.width' });
		wrapper = await open('#r-rep2/evidence/home/desktop/layout');
		expect(wrapper.find('[data-screen=review] [data-artifact=layout]').text()).toContain('Layout part hero box.width');
		wrapper.unmount();
	});
	it('shows the accessibility findings and the contrast texts in their own tab (R10.30, R6.48)', async () => {
		const src = 'runs/b/a11y/home/desktop.json';
		const report = structuredClone(V4);
		report.entries[0].viewports[0].artifacts.a11y = { state: 'complete', evidence: { src, tool: 'axe-core', version: '4.12.1', settingsHash: `sha256:${'a'.repeat(64)}` }, result: { violations: true, checks: 1 } };
		report.checks['a11y-axe'] = { basis: 'absolute', layer: 'package', title: 'Axe' };
		report.findings.push({ id: 'axe-1', targetId: 'home', viewportId: 'desktop', artifact: 'a11y', checkId: 'a11y-axe', runId: report.pair.bRunId, message: 'color-contrast: <b>Low</b>', evidence: { ruleId: 'color-contrast', impact: 'serious', selector: 'p.note', html: '<p class="note">', nodeCount: 1 } });
		const node = (result, ratio, selector) => ({ result, selector, ratio, expected: 4.5, foreground: '#777777', background: '#ffffff', fontSizePx: 16, fontWeight: 'normal' });
		const stored = JSON.stringify({ status: 'complete', contrast: { version: 1, omitted: 2, nodes: [node('violation', 2.1, 'p.note'), node('incomplete', null, 'p.image'), node('pass', 7, 'p.ok')] } });
		serve({ 'index.json': INDEX, 'reports/rep2/report.json': report });
		const plain = globalThis.fetch;
		vi.stubGlobal('fetch', vi.fn(async (path, options) => (String(path).endsWith(src) ? new Response(stored) : plain(path, options))));
		const wrapper = await open('#r-rep2/evidence/home/desktop//axe-1');
		await vi.waitFor(() => expect(wrapper.find('[data-contrast-sentence]').exists()).toBe(true));
		expect(wrapper.find('[data-screen=review] [data-artifact=a11y]').exists()).toBe(true);
		expect(wrapper.find('[data-a11y-rule]').text()).toContain('color-contrast: <b>Low</b>');
		expect(wrapper.find('[data-findings]').exists(), 'the evidence shows it once').toBe(false);
		expect(wrapper.find('[data-contrast-sentence]').text()).toBe('1 text below the limit, 1 undecided or without a ratio, 1 at or above the limit.');
		expect(wrapper.find('[data-contrast-list=below]').text()).toContain('ratio 2.1:1 · limit 4.5:1 · #777777 on #ffffff · 16 px normal');
		expect(wrapper.find('[data-contrast-omitted]').text()).toContain('2 more texts are');
		wrapper.unmount();
		serve({ 'report.json': report });
		const adjacent = await open('#evidence/home/desktop/a11y');
		expect(adjacent.find('[data-contrast-not-served]').exists(), 'only the store viewer checks this file (R10.81)').toBe(true);
		expect(fetch.mock.calls.some(([path]) => String(path).includes(src))).toBe(false);
		adjacent.unmount();
		serve({ 'index.json': INDEX, 'reports/rep2/report.json': explain(report) });
		const seen = await open('#r-rep2/evidence/home/desktop/a11y');
		expect(seen.find('[data-tab=a11y]').attributes('aria-current')).toBe('true');
		expect(seen.find('[data-check-finding]').exists(), 'the tab shows it, so Checks does not repeat it').toBe(false);
		seen.unmount();
	});
	it('shows the results of the absolute checks and the checks without a finding (R9.9, R8.7)', async () => {
		const report = structuredClone(V4);
		report.entries[0].artifacts = { ...report.entries[0].artifacts, lint: { state: 'complete', evidence: { src: 'runs/b/lint.json', tool: 'test-kit', version: '1', settingsHash: `sha256:${'a'.repeat(64)}` }, scope: { checks: ['no-alert'] }, result: { checks: 1, violations: false } } };
		report.checks['no-alert'] = { basis: 'absolute', layer: 'package', title: '<b>No alert</b>' };
		serve({ 'index.json': INDEX, 'reports/rep2/report.json': explain(report) });
		const wrapper = await open('#r-rep2/evidence/home/desktop');
		expect(wrapper.find('[data-absolute]').text()).toContain('1 check ran · no violation found');
		expect(wrapper.find('[data-catalog=other] [data-catalog-check=no-alert]').text()).toMatch(/^<b>No alert<\/b> no-alert.*no finding$/);
		wrapper.unmount();
	});
	it('reads the comparison file of the type in view, and says when it cannot (R10.30)', async () => {
		const data = compareContentSnapshots(SNAPSHOT('Old price'), SNAPSHOT('New price'), { checks: ['text-difference', 'lang'], expectedLanguage: 'en' });
		serve(seenFiles());
		const before = fetch;
		let detail = new Response('', { status: 404 });
		vi.stubGlobal('fetch', vi.fn(async (path, options) => (String(path).endsWith('/diff/content/home/desktop.json') ? detail : before(path, options))));
		const wrapper = await open('#r-rep2/evidence/home/desktop/content');
		await vi.waitFor(() => expect(wrapper.find('[data-detail-error]').exists()).toBe(true));
		detail = new Response(JSON.stringify(data));
		await wrapper.find('[data-detail-retry]').trigger('click');
		await vi.waitFor(() => expect(wrapper.find('[data-content-check=text-difference]').exists()).toBe(true));
		expect(wrapper.find('[data-only-in=A] li').text()).toBe('Old price');
		expect(wrapper.find('[data-only-in=B] li').text()).toBe('New price');
		expect(wrapper.find('details[data-content-quiet]').element.open, 'a check without a finding folds (R8.6)').toBe(false);
		expect(wrapper.find('[data-content-quiet] summary').text()).toBe('1 check without a finding');
		expect(wrapper.find('[data-content-quiet] [data-content-check=lang]').exists()).toBe(true);
		expect(wrapper.find('[data-content-quiet] [data-content-check=text-difference]').exists()).toBe(false);
		wrapper.unmount();
	});
	const RUN = (n) => `2026-12-18T10-00-0${n}-000Z-1-abcdef0`;
	const store = (count, change = () => {}, seen = true) => {
		const rows = Array.from({ length: count }, (_, i) => RUN(count - i));
		const report = structuredClone(V4);
		change(report);
		if (seen) explain(report);
		return { 'index.json': { ...INDEX, reports: rows.map((id) => ({ ...INDEX.reports[0], id, path: `reports/${id}/report.json` })) }, ...Object.fromEntries(rows.map((id) => [`reports/${id}/report.json`, report])) };
	};
	it('keeps the focus in the page when the link that acted goes away (R10.29)', async () => {
		serve(store(2));
		const wrapper = await open(`#r-${RUN(1)}/evidence/home/desktop/screenshot`);
		// The mark of a report that is not read yet.
		const mark = wrapper.findAll('[data-cell-history] a[data-mark]').find((row) => row.attributes('href')?.startsWith(`#r-${RUN(2)}/`)).element;
		mark.focus();
		mark.click();
		await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.find('[data-screen=evidence] h1').element));
		expect(window.location.hash).toContain(RUN(2));
		wrapper.unmount();
	});
	it('puts the focus on the title of a report that cannot be read (R10.29)', async () => {
		const timers = vi.spyOn(window, 'setInterval');
		const files = store(2);
		serve({ ...files, [`reports/${RUN(2)}/report.json`]: '{' });
		const wrapper = await open(`#r-${RUN(1)}/evidence/home/desktop/screenshot`);
		await vi.waitFor(() => expect(wrapper.findComponent({ name: 'RunStrip' }).exists()).toBe(true));
		// The history gives no link to a report that it cannot read, so a mark of the strip gets one here.
		wrapper.findComponent({ name: 'RunStrip' }).vm.$emit('follow', { href: `#r-${RUN(2)}/evidence/home/desktop/screenshot` }, new MouseEvent('click', { cancelable: true }));
		await vi.waitFor(() => expect(wrapper.find('[data-state=error] h1').exists()).toBe(true));
		await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.find('[data-state=error] h1').element));
		// The next index read reads the report again, and the title goes away with the focus.
		serve(files);
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.find('[data-screen=evidence] h1').element));
		expect(wrapper.find('h1').text()).toBe('Home');
		wrapper.unmount();
	});
	it('waits with the run strip until the walk of the history ends (R10.66)', async () => {
		serve(store(2));
		const base = fetch, held = [];
		vi.stubGlobal('fetch', vi.fn((path, options) => (String(path).includes(RUN(2)) ? new Promise((done) => { held.push(() => done(base(path, options))); }) : base(path, options))));
		const wrapper = await open(`#r-${RUN(1)}/evidence/home/desktop/screenshot`);
		await vi.waitFor(() => { expect(held.length).toBeGreaterThan(0); expect(wrapper.find('[data-cell-history]').exists()).toBe(true); });
		await flushPromises();
		expect(wrapper.find('[data-history-loading]').exists()).toBe(true);
		expect(wrapper.find('[data-cell-history] [data-mark]').exists()).toBe(false);
		for (const answer of held) answer();
		await vi.waitFor(() => expect(wrapper.findAll('[data-cell-history] [data-mark]')).toHaveLength(2));
		wrapper.unmount();
	});
	it('waits with the run strip of a report that only the running walk holds (R10.66)', async () => {
		const timers = vi.spyOn(window, 'setInterval');
		const all = store(3), index = all['index.json'];
		serve({ ...all, 'index.json': { ...index, reports: index.reports.filter((row) => row.id !== RUN(3)) } });
		const wrapper = await open(`#r-${RUN(1)}/evidence/home/desktop/screenshot`);
		const marks = () => wrapper.findAll('[data-cell-history] [data-mark]').length;
		await vi.waitFor(() => expect(marks()).toBe(2));
		serve(all);
		const base = fetch, held = [];
		vi.stubGlobal('fetch', vi.fn((path, options) => (String(path).includes(RUN(3)) && !held.length ? new Promise((done) => { held.push(() => done(base(path, options))); }) : base(path, options))));
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await vi.waitFor(() => expect(held).toHaveLength(1));
		expect(marks(), 'the strip of a report of the last walk stays').toBe(2);
		window.location.hash = `#r-${RUN(3)}/evidence/home/desktop/screenshot`;
		window.dispatchEvent(new Event('hashchange'));
		await vi.waitFor(() => expect(wrapper.find('[data-history-loading]').exists()).toBe(true));
		expect(marks()).toBe(0);
		held[0]();
		await vi.waitFor(() => expect(marks()).toBe(3));
		wrapper.unmount();
	});
	it('shows the last runs, the checks and where the check fails below the evidence of a change (R10.33, R10.66, R10.90)', async () => {
		serve(store(2, () => {}, false));
		const wrapper = await open(`#r-${RUN(1)}/evidence/home/desktop/screenshot`);
		await wrapper.findAll('button').find((button) => button.text().startsWith('The checks of this place')).trigger('click');
		await vi.waitFor(() => expect(wrapper.findAll('[data-cell-history] [data-mark]').map((mark) => mark.attributes('data-current'))).toEqual(['true', undefined]));
		expect(wrapper.find('[data-strip-note]').text()).toBe('This report is mark 1 of 2.');
		expect(wrapper.find('[data-where-row=home]').attributes('aria-current')).toBe('true');
		expect(wrapper.find('[data-where-counts]').text()).toBe('1 failing · 0 explained · 0 matching · 0 unmeasured');
		expect(wrapper.find('[data-where] [data-nothing-to-compare]').text()).toMatch(/^Not in this report:/);
		wrapper.unmount();
	});
	it('keeps the capture warnings of the cell when a result of the whole item is in focus (R5.11)', async () => {
		serve(store(1, (report) => {
			const home = report.entries.find((entry) => entry.id === 'home');
			home.kind = 'component';
			home.viewports[0].warnings = { a: [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 7 }], b: [] };
			report.checks = { ...report.checks, tidy: { basis: 'absolute', layer: 'package', title: 'Tidy' } };
			report.findings = [{ id: 'home-lint', targetId: 'home', artifact: 'lint', checkId: 'tidy', runId: report.runs[1].id, layer: 'package', severity: 'warning', message: 'No label', location: { file: 'a.js', line: 1 } }];
		}));
		const wrapper = await open(`#r-${RUN(1)}/evidence/home/desktop`);
		await wrapper.find('[data-result=lint]').trigger('click');
		await flushPromises();
		expect(wrapper.find('[data-cell-history] h2').exists()).toBe(true);
		expect(wrapper.find('[data-cell-warnings]').text()).toContain('LAZY_IMAGES_NOT_SWEPT (7)');
		wrapper.unmount();
	});
	it('puts a result without a tab in focus, and starts again at another cell (R10.30)', async () => {
		serve(store(1, (report) => {
			// The content result has no finding here, so it needs no decision.
			report.findings = report.findings.filter((finding) => finding.artifact !== 'content');
			report.findings.push({ id: 'home-console', targetId: 'home', viewportId: 'desktop', artifact: 'console', checkId: 'heading-outline', runId: report.runs[1].id, layer: 'package', severity: 'warning', message: 'No label' });
		}));
		const wrapper = await open(`#r-${RUN(1)}/evidence/home/desktop/screenshot`);
		expect(wrapper.findAll('[data-result][aria-current=true]').map((el) => el.attributes('data-result'))).toEqual(['screenshot']);
		expect(wrapper.findAll('[data-results] .tk-dot').length).toBe(wrapper.findAll('[data-result]').length);
		const focus = () => wrapper.find('[data-result][aria-current=true]').attributes('data-result');
		// The hash names the result, so the same link opens in a new window (R10.26).
		window.location.hash = wrapper.find('[data-result=console]').attributes('href');
		await new Promise((done) => setTimeout(done, 0));
		await flushPromises();
		expect(window.location.hash).toBe(`#r-${RUN(1)}/evidence/home/desktop//home-console`);
		expect(focus()).toBe('console');
		expect(wrapper.find('[data-no-tab-note]').exists()).toBe(true);
		const go = async (hash) => {
			window.location.hash = hash;
			await new Promise((done) => setTimeout(done, 0));
			await flushPromises();
		};
		// Another image mode of the same place never moves the decision to another result (R10.29).
		const mode = wrapper.findAll('[data-modes] a, [data-mode]').map((el) => el.attributes('href')).find((href) => href?.endsWith('?mode=difference'));
		expect(mode).toBe(`#r-${RUN(1)}/evidence/home/desktop//home-console?mode=difference`);
		await go(mode);
		expect(focus()).toBe('console');
		await go(`#r-${RUN(1)}/evidence/home/desktop//home-console`);
		expect(focus()).toBe('console');
		expect(wrapper.find('[data-notice]').exists()).toBe(false);
		await go(`#r-${RUN(1)}/evidence/home/desktop/screenshot?mode=slider`);
		// The other result keeps the mode, and here the page needs no word on the evidence that opens.
		expect(wrapper.findAll('[data-result]')[1].attributes('href')).toMatch(/\?mode=slider$/);
		expect(wrapper.find('[data-results-note]').text()).not.toContain('opens its item');
		// This link names Visual, so Visual opens, as in a new window.
		expect(focus()).toBe('screenshot');
		await go(`#r-${RUN(1)}/evidence/home/desktop/screenshot`);
		expect(focus()).toBe('screenshot');
		window.location.hash = `#r-${RUN(1)}/evidence/home/desktop/content`;
		await new Promise((done) => setTimeout(done, 0));
		await flushPromises();
		expect(wrapper.find('[data-result=content]').attributes('aria-current')).toBe('true');
		expect(wrapper.find('[data-no-decision]').text()).toContain('Only an unexplained result needs a decision.');
		expect(wrapper.find('[data-results-note]').text()).toContain('opens its item with the Visual evidence.');
		wrapper.unmount();
	});
	it('keeps a result that no link can name in focus from a run mark, and in the history (R10.66, R10.26)', async () => {
		const files = store(2);
		const lint = { state: 'complete', scope: { checks: ['heading-outline'] }, evidence: { src: 'runs/b/lint.json', tool: 'test-kit', version: '1', settingsHash: `sha256:${'a'.repeat(64)}` }, result: { violations: false, checks: 1 } };
		const matching = structuredClone(files[`reports/${RUN(1)}/report.json`]);
		matching.entries[0].kind = 'component';
		matching.entries[0].artifacts = { ...matching.entries[0].artifacts, lint };
		const failing = structuredClone(matching);
		failing.entries[0].artifacts.lint.result.violations = true;
		failing.findings.push({ id: 'home-lint', targetId: 'home', artifact: 'lint', checkId: 'heading-outline', runId: failing.runs[1].id, layer: 'package', severity: 'warning', message: 'No label', location: { file: 'a.js', line: 1 } });
		explain(failing);
		serve({ ...files, [`reports/${RUN(1)}/report.json`]: matching, [`reports/${RUN(2)}/report.json`]: failing });
		const wrapper = await open(`#r-${RUN(2)}/evidence/home/desktop//home-lint`);
		const settle = async () => { await new Promise((done) => setTimeout(done, 20)); await flushPromises(); };
		await settle();
		const focus = () => wrapper.findAll('[data-result]').filter((el) => [el.attributes('aria-current'), el.attributes('aria-pressed')].includes('true')).map((el) => el.attributes('data-result'));
		expect(focus()).toEqual(['lint']);
		wrapper.find('[data-cell-history] [data-strip] a').element.click();
		await settle();
		expect(window.location.hash).toBe(`#r-${RUN(1)}/evidence/home`);
		expect(focus(), 'the mark opens its own scope').toEqual(['lint']);
		await wrapper.find('[data-result=screenshot]').trigger('click');
		await settle();
		expect(focus()).toEqual(['screenshot']);
		await wrapper.find('[data-result=lint]').trigger('click');
		expect(focus()).toEqual(['lint']);
		window.history.back();
		await settle();
		expect(focus()).toEqual(['screenshot']);
		window.history.forward();
		await settle();
		expect(focus()).toEqual(['lint']);
		// The link of the type in view is the link of the page: the click takes over, but not for a new window.
		const click = async (selector, more = {}) => { const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...more }); wrapper.find(selector).element.dispatchEvent(event); await settle(); return event; };
		window.location.hash = `#r-${RUN(1)}/evidence/home/desktop/screenshot`;
		await settle();
		await wrapper.find('[data-result=lint]').trigger('click');
		await click('[data-mode-link=difference]');
		expect(focus(), 'an image mode keeps the result').toEqual(['lint']);
		await click('[data-mode-link=side-by-side]');
		await click('[data-tab=screenshot]', { ctrlKey: true });
		expect(focus(), 'a new window leaves this page alone').toEqual(['lint']);
		expect((await click('[data-tab=screenshot]')).defaultPrevented).toBe(true);
		expect(focus()).toEqual(['screenshot']);
		// The viewport and the header path also have the link of the page.
		for (const own of ['[data-viewport=desktop]', '[data-path] a[aria-current]']) {
			await wrapper.find('[data-result=lint]').trigger('click');
			await click(own, { metaKey: true });
			expect(focus(), own).toEqual(['lint']);
			await click(own);
			expect(focus(), own).toEqual(['screenshot']);
		}
		// A second link in the same instant wins, and the result of the first one does not follow it.
		window.location.hash = `#r-${RUN(2)}/evidence/home/desktop/screenshot`;
		await settle();
		wrapper.find('a[data-result=lint]').element.click();
		const other = wrapper.find('[data-tab]:not([aria-current])');
		const { tab, href } = { tab: other.attributes('data-tab'), href: other.attributes('href') };
		other.element.click();
		await vi.waitFor(() => expect([window.location.hash, focus()]).toEqual([href, [tab]]));
		// Two clicks on one link in the same instant add one history entry.
		window.location.hash = `#r-${RUN(2)}/evidence/home/desktop/screenshot`;
		await settle();
		const twice = wrapper.find('a[data-result=lint]').element;
		twice.click();
		twice.click();
		await settle();
		expect(focus()).toEqual(['lint']);
		window.history.back();
		await settle();
		expect([window.location.hash, focus()]).toEqual([`#r-${RUN(2)}/evidence/home/desktop/screenshot`, ['screenshot']]);
		// The same for each result of the list.
		window.location.hash = `#r-${RUN(1)}/evidence/home/desktop/screenshot`;
		await settle();
		await wrapper.find('button[data-result=lint]').trigger('click');
		expect(focus()).toEqual(['lint']);
		expect((await click('a[data-result=screenshot]')).defaultPrevented).toBe(true);
		expect(focus()).toEqual(['screenshot']);
		wrapper.unmount();
	});
	it('says that the run strip needs the store next to an adjacent report.json (R10.60)', async () => {
		serve({ 'report.json': explain(structuredClone(V4)) });
		const wrapper = await open('#evidence/home/desktop');
		expect(wrapper.find('[data-needs-store]').exists()).toBe(true);
		wrapper.unmount();
	});
	it('names a viewport the item does not have and opens its first viewport', async () => {
		serve(seenFiles());
		const wrapper = await open('#r-rep2/evidence/home/mobile');
		expect(wrapper.find('[data-notice]').text()).toContain('no viewport of this link');
		expect(wrapper.find('[data-viewport=desktop]').attributes('aria-current')).toBe('true');
		wrapper.unmount();
	});
	it('opens the run with a notice for an item the report does not hold (R10.26)', async () => {
		serve(seenFiles());
		const wrapper = await open('#r-rep2/evidence/ghost/desktop');
		expect(wrapper.find('[data-notice]').text()).toContain('no item of this link');
		expect(wrapper.find('[data-screen=evidence]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('opens Runs with a notice for a report the index does not list as available', async () => {
		serve(seenFiles());
		const wrapper = await open('#r-rep1/evidence/home/desktop');
		expect(wrapper.find('[data-screen=runs]').exists()).toBe(true);
		expect(wrapper.find('[data-notice]').text()).toContain('no valid report');
		wrapper.unmount();
	});
	it('says when the report cannot be read', async () => {
		serve({ 'index.json': INDEX, 'reports/rep2/report.json': { schemaVersion: 99 } });
		const wrapper = await open('#r-rep2/evidence/home/desktop');
		expect(wrapper.find('[data-screen=evidence] [data-state=error]').text()).toContain('cannot be read');
		wrapper.unmount();
	});
	it('opens the evidence next to an adjacent report.json', async () => {
		serve({ 'report.json': explain(structuredClone(V4)) });
		const wrapper = await open('#evidence/home/desktop');
		expect(wrapper.find('[data-screen=evidence] h1').text()).toBe('Home');
		expect(wrapper.find('[data-tab=screenshot]').attributes('href')).toBe('#evidence/home/desktop/screenshot');
		wrapper.unmount();
	});
});

describe('Component (R10.64, R10.67)', () => {
	const ONE = '2026-12-18T10-00-02-000Z-1-abcdef0';
	const index = { schemaVersion: 1, reports: [
		{ id: ONE, path: `reports/${ONE}/report.json`, createdAt: '2026-12-18T10:00:02.000Z', kind: 'update', targets: 1, viewports: 1, summary: null },
	], runs: [] };
	it('opens a component of the map and shows where it is used', async () => {
		serve({ 'index.json': index, [`reports/${ONE}/report.json`]: V4 });
		const wrapper = await open('#component/card');
		expect(wrapper.find('[data-screen=component]').exists()).toBe(true);
		expect(wrapper.find('[data-no-target]').exists()).toBe(true);
		await wrapper.find('[data-tabs]').trigger('keydown', { key: 'End' });
		expect(wrapper.find('[data-tab=where]').attributes('aria-selected')).toBe('true');
		expect(wrapper.find('[role=tabpanel]').attributes('aria-labelledby')).toBe('component-tab-where');
		expect(wrapper.find('[data-side=b] a').attributes('href')).toBe('#page/home');
		expect(wrapper.find('[data-side=a] [data-unmeasured]').text()).toContain('missing');
		expect(wrapper.find('[data-side=a] h2').text()).toBe('Side A: not measured');
		expect(wrapper.find('[data-side=a] [data-none-used]').text()).toContain('No measured page');
		wrapper.unmount();
	});
	it('keeps the tab and the sort in the link, for a component and a page (R10.64, R10.65, #646)', async () => {
		const report = structuredClone(V4);
		report.entries.push({ ...structuredClone(report.entries[0]), id: 'card', kind: 'component' });
		serve({ 'index.json': index, [`reports/${ONE}/report.json`]: report });
		const wrapper = await open('#component/card?tab=tests&sort=unstable');
		expect(wrapper.find('[data-tab=tests]').attributes('aria-selected')).toBe('true');
		expect(wrapper.find('[data-sort=unstable]').attributes('aria-pressed')).toBe('true');
		const entries = window.history.length;
		await wrapper.find('[data-sort=type]').trigger('click');
		expect(window.location.hash).toBe('#component/card?tab=tests');
		expect(wrapper.find('[data-sort=type]').attributes('aria-pressed')).toBe('true');
		await wrapper.find('[data-sort=unstable]').trigger('click');
		await wrapper.find('[data-tab=where]').trigger('click');
		expect(window.location.hash).toBe('#component/card?tab=where&sort=unstable');
		await wrapper.find('[data-tabs]').trigger('keydown', { key: 'Home' });
		expect(window.location.hash).toBe('#component/card?sort=unstable');
		expect(wrapper.find('[data-tab=overview]').attributes('aria-selected')).toBe('true');
		expect(window.history.length).toBe(entries);
		wrapper.unmount();
		const page = await open('#page/home?tab=history');
		expect(page.find('[data-tab=history]').attributes('aria-selected')).toBe('true');
		const before = window.history.length;
		await page.find('[data-tab=tests]').trigger('click');
		expect(window.location.hash).toBe('#page/home?tab=tests');
		expect(window.history.length).toBe(before);
		page.unmount();
		// An unknown value opens the default with a notice, and the next change removes both.
		const wrong = await open('#page/home?tab=where');
		expect(wrong.find('[data-notice]').text()).toBe('The link names an unknown tab. It is not used.');
		expect(wrong.find('[data-tab=structure]').attributes('aria-selected')).toBe('true');
		await wrong.find('[data-tab=tests]').trigger('click');
		expect(wrong.find('[data-notice]').exists()).toBe(false);
		wrong.unmount();
	});
	it('names a newer report that it could not read (R10.60)', async () => {
		const NEWER = '2026-12-18T10-00-03-000Z-1-abcdef0';
		const rows = [{ id: NEWER, path: null, createdAt: '2026-12-18T10:00:03.000Z', kind: 'update', targets: 1, viewports: 1, summary: null }, ...index.reports];
		serve({ 'index.json': { ...index, reports: rows }, [`reports/${ONE}/report.json`]: V4 });
		const wrapper = await open('#component/card');
		expect(wrapper.findAll('[data-unread]').length).toBe(1);
		wrapper.unmount();
		// Page shows its result in the first line, so the notice stands above it.
		const page = await open('#page/home');
		const order = page.findAll('[data-unread], [data-last-finished]').map((el) => (el.attributes('data-unread') === undefined ? 'result' : 'unread'));
		expect(order).toEqual(['unread', 'result']);
		page.unmount();
	});
	it('opens Tests with a notice that names an unknown id', async () => {
		serve({ 'index.json': index, [`reports/${ONE}/report.json`]: V4 });
		const wrapper = await open('#component/nav');
		await new Promise((resolve) => setTimeout(resolve, 0));
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-screen=tests]').exists()).toBe(true);
		expect(wrapper.find('[data-notice]').text()).toBe('The last finished run has no component “nav”. Tests opens instead.');
		wrapper.unmount();
	});
});

describe('Page (R10.65, R10.67)', () => {
	const ONE = '2026-12-18T10-00-02-000Z-1-abcdef0';
	const index = { schemaVersion: 1, reports: [
		{ id: ONE, path: `reports/${ONE}/report.json`, createdAt: '2026-12-18T10:00:02.000Z', kind: 'update', targets: 1, viewports: 1, summary: null },
	], runs: [] };
	it('opens a page with its structure, tests and history', async () => {
		serve({ 'index.json': index, [`reports/${ONE}/report.json`]: V4 });
		const wrapper = await open('#page/home');
		expect(wrapper.findAll('[data-path] a').map((a) => [a.text(), a.attributes('href')])).toEqual([['Tests', '#tests'], ['home', '#page/home']]);
		expect(wrapper.find('[data-screen=page]').exists()).toBe(true);
		expect(wrapper.find('[data-map="desktop-b"] [data-component=card] a').attributes('href')).toBe('#component/card');
		expect(wrapper.find('[data-map="desktop-a"] [data-not-measured]').text()).toBe('Not measured: missing.');
		await wrapper.find('[data-tab=tests]').trigger('click');
		expect(wrapper.find('[data-test=screenshot] a').attributes('href')).toBe(`#r-${ONE}/evidence/home/desktop/screenshot`);
		await wrapper.find('[data-tab=history]').trigger('click');
		expect(wrapper.find('[data-strip] a').attributes('href')).toBe(`#r-${ONE}/evidence/home/desktop`);
		wrapper.unmount();
	});
	it('opens Tests with a notice that names an unknown page', async () => {
		serve({ 'index.json': index, [`reports/${ONE}/report.json`]: V4 });
		const wrapper = await open('#page/about');
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-screen=tests]').exists()).toBe(true);
		expect(wrapper.find('[data-notice]').text()).toBe('The last finished run has no page “about”. Tests opens instead.');
		wrapper.unmount();
	});
});

describe('Component and Page next to an adjacent report.json (R10.60)', () => {
	it('opens a component without history and links the evidence of the report', async () => {
		serve({ 'report.json': V4 });
		const wrapper = await open('#component/card');
		expect(wrapper.find('[data-last-finished]').text()).toContain('Results of this report');
		await wrapper.find('[data-tab=where]').trigger('click');
		expect(wrapper.find('[data-side=b] a').attributes('href')).toBe('#page/home');
		expect(wrapper.findAll('[data-path] a').map((a) => a.attributes('href'))).toEqual(['#', '#component/card']);
		wrapper.unmount();
	});
	it('opens a page from its item and says what needs the store', async () => {
		serve({ 'report.json': V4 });
		const evidence = await open('#evidence/home/desktop');
		expect(evidence.find('[data-item-link]').attributes('href')).toBe('#page/home');
		evidence.unmount();
		const wrapper = await open('#page/home');
		expect(wrapper.find('[data-map="desktop-b"] [data-component=card] a').attributes('href')).toBe('#component/card');
		await wrapper.find('[data-tab=tests]').trigger('click');
		expect(wrapper.find('[data-test=screenshot] a').attributes('href')).toBe('#evidence/home/desktop/screenshot');
		await wrapper.find('[data-tab=history]').trigger('click');
		expect(wrapper.find('[data-needs-store]').text()).toBe('The run strip and the time chart need the store of the project.');
		expect(wrapper.find('[data-strip]').exists()).toBe(false);
		expect(wrapper.find('[data-time-chart]').exists()).toBe(false);
		expect(wrapper.find('[data-time]').text()).toContain('the median needs the store of the project');
		expect(wrapper.findAll('[data-path] a').map((a) => a.attributes('href'))).toEqual(['#', '#page/home']);
		wrapper.unmount();
	});
	it('opens the Finished run with a notice that names an unknown id (R10.67)', async () => {
		serve({ 'report.json': V4 });
		const wrapper = await open('#page/about');
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-notice]').text()).toBe('The report has no page “about”. The report opens instead.');
		expect(wrapper.find('[data-screen=page]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('says why a report that the viewer refuses has no page', async () => {
		serve({ 'report.json': { schemaVersion: 99 } });
		const wrapper = await open('#page/home');
		expect(wrapper.find('[data-state=error]').exists()).toBe(true);
		wrapper.unmount();
	});
});

describe('Tests atlas (R10.60, R10.63)', () => {
	const NEW = '2026-12-18T10-00-02-000Z-1-abcdef0';
	const OLD = '2026-12-18T10-00-01-000Z-1-abcdef0';
	const index = { schemaVersion: 1, reports: [
		{ id: NEW, path: `reports/${NEW}/report.json`, createdAt: '2026-12-18T10:00:02.000Z', kind: 'update', targets: 1, viewports: 1, summary: null },
		{ id: OLD, path: `reports/${OLD}/report.json`, createdAt: '2026-12-18T10:00:01.000Z', kind: 'update', targets: 1, viewports: 1, summary: null },
	], runs: [] };
	it('shows the rows of the last finished run and says which newer report could not be read', async () => {
		serve({ 'index.json': index, [`reports/${OLD}/report.json`]: V4 });
		const wrapper = await open('#tests');
		expect(wrapper.find('[data-screen=tests]').exists()).toBe(true);
		expect(wrapper.findAll('[data-unread]').length).toBe(1);
		expect(wrapper.find('[data-row=home] th a').attributes('href')).toBe('#page/home');
		expect(wrapper.find('[data-row=home] [data-cell=screenshot] a').attributes('href')).toBe(`#r-${OLD}/evidence/home/desktop/screenshot`);
		expect(wrapper.find('[data-showing]').text()).toBe('Showing 1 of 1');
		expect(wrapper.find('[data-not-selected]').text()).toContain('Speed');
		wrapper.unmount();
	});
	it('keeps the filter in the hash and replaces the history entry', async () => {
		serve({ 'index.json': index, [`reports/${NEW}/report.json`]: V4, [`reports/${OLD}/report.json`]: V4 });
		const wrapper = await open('#tests');
		const replace = vi.spyOn(window.history, 'replaceState');
		await wrapper.find('[data-filter=differences]').trigger('click');
		expect(replace).toHaveBeenCalledWith(null, '', '#tests?filter=differences');
		expect(wrapper.find('[data-filter=differences]').attributes('aria-current')).toBe('true');
		wrapper.unmount();
	});
	it('names an unknown viewport as text and leaves it out of the next link, and trims the search (R10.63, R10.67)', async () => {
		serve({ 'index.json': index, [`reports/${NEW}/report.json`]: V4 });
		const wrapper = await open('#tests?viewport=ghost');
		expect(wrapper.find('[data-viewport-unknown]').text()).toContain('no viewport ghost.');
		expect(wrapper.find('[data-filter=differences]').attributes('href')).toBe('#tests?filter=differences');
		await wrapper.find('[data-search]').setValue(' a:b');
		await wrapper.find('form.tk-search').trigger('submit');
		expect(wrapper.find('[data-search-dropped]').exists()).toBe(true);
		expect(wrapper.find('[data-search]').element.value).toBe('');
		// A click from the field fires `change` first, so the first click keeps the notice of that search.
		await wrapper.find('[data-filter=all]').trigger('click');
		expect(wrapper.find('[data-search-dropped]').exists()).toBe(true);
		await wrapper.find('[data-filter=all]').trigger('click');
		expect(wrapper.find('[data-search-dropped]').exists()).toBe(false);
		await wrapper.find('[data-search]').setValue(' home ');
		await wrapper.find('form.tk-search').trigger('submit');
		expect(window.location.hash).toBe('#tests?q=home');
		expect(wrapper.find('[data-row=home]').exists()).toBe(true);
		// Enter fires `change` and then `submit`: the notice stays also when an earlier search was in use.
		await wrapper.find('[data-search]').setValue('a:b');
		await wrapper.find('[data-search]').trigger('change');
		await wrapper.find('form.tk-search').trigger('submit');
		expect(window.location.hash).toBe('#tests');
		expect(wrapper.find('[data-search-dropped]').exists()).toBe(true);
		wrapper.unmount();
	});
	it('drops a typed search with a colon and keeps the filter and the viewport (R10.14, R10.63)', async () => {
		serve({ 'index.json': index, [`reports/${NEW}/report.json`]: V4 });
		const wrapper = await open('#tests?filter=differences');
		const replace = vi.spyOn(window.history, 'replaceState');
		await wrapper.find('[data-search]').setValue('10:30');
		await wrapper.find('form.tk-search').trigger('submit');
		expect(replace).toHaveBeenLastCalledWith(null, '', '#tests?filter=differences');
		expect(wrapper.find('[data-search-dropped]').text()).toContain('colon');
		await wrapper.find('[data-search]').setValue('home');
		await wrapper.find('form.tk-search').trigger('submit');
		expect(replace).toHaveBeenLastCalledWith(null, '', '#tests?filter=differences&q=home');
		expect(wrapper.find('[data-search-dropped]').exists()).toBe(false);
		wrapper.unmount();
	});
	it('says that a run is running and keeps the last finished run (R10.60)', async () => {
		const now = new Date().toISOString();
		const progress = { schemaVersion: 1, runId: 'run9', command: 'after', side: 'local', state: 'running', startedAt: now, updatedAt: now,
			cells: { total: 8, done: 5, failed: 0 }, current: { targetId: 'home', viewportId: 'mobile', step: 'settle', stepStartedAt: now },
			estimate: { remainingMs: null, basis: 'none' } };
		const running = { ...index, runs: [{ id: 'run9', createdAt: now, path: 'runs/run9/run.json', progress: 'runs/run9/progress.json' }] };
		serve({ 'index.json': running, 'runs/run9/progress.json': progress, [`reports/${NEW}/report.json`]: V4 });
		const wrapper = await open('#tests');
		expect(wrapper.find('[data-last-finished]').text()).toContain('A run is running now');
		expect(wrapper.find('[data-row=home]').exists()).toBe(true);
		wrapper.unmount();
	});
	it('shows the empty state when no report loads', async () => {
		serve({ 'index.json': index });
		const wrapper = await open('#tests');
		expect(wrapper.find('[data-screen=tests] [data-state=empty] h2').text()).toBe('No report could be read');
		expect(wrapper.find('[data-screen=tests] [data-state=empty] pre').text()).toBe('npx test-kit before --side SIDE\nnpx test-kit after --side SIDE');
		wrapper.unmount();
	});
	it('never says that a report with a name of its own does not load (R10.16, R10.60)', async () => {
		serve({ 'index.json': { ...index, reports: [{ ...index.reports[0], id: 'review-1', path: 'reports/review-1/report.json' }] } });
		const wrapper = await open('#tests');
		const text = wrapper.find('[data-state=empty]').text();
		expect(text).toContain('The store lists 1 report with a name of its own.');
		expect(text).not.toContain('not load');
		wrapper.unmount();
	});
	it.each(['#tests', '#component/card', '#page/home', '#layer/contrast'])('shows the state "empty store" at %s for a store without a report (R10.67)', async (hash) => {
		serve({ 'index.json': { ...index, reports: [] } });
		const wrapper = await open(hash);
		const state = wrapper.find('[data-state=empty]');
		expect(state.find('h2').text()).toBe(index.runs.length ? 'No report yet' : 'No run yet');
		expect(state.find('[data-start-copy]').exists()).toBe(true);
		wrapper.unmount();
	});
});

describe('Site layers (R10.80 to R10.86)', () => {
	const ONE = '2026-12-18T10-00-02-000Z-1-abcdef0';
	const index = { schemaVersion: 1, reports: [
		{ id: ONE, path: `reports/${ONE}/report.json`, createdAt: '2026-12-18T10:00:02.000Z', kind: 'update', targets: 1, viewports: 1, summary: null },
	], runs: [] };
	const SRC = 'runs/b/a11y/home/desktop.json';
	const node = (result, ratio, selector) => ({ result, selector, ratio, expected: 4.5, foreground: '#777777', background: '#ffffff', fontSizePx: 16, fontWeight: 'normal' });
	const sidecar = { status: 'complete', contrast: { version: 1, omitted: 0, nodes: [node('violation', 2.1, '<b>a</b>'), node('incomplete', null, '<i>b</i>')] } };
	const withContrast = () => {
		const report = structuredClone(V4);
		report.entries.find((entry) => entry.id === 'home').viewports[0].artifacts.a11y = { state: 'complete', evidence: { src: SRC, tool: 'test-kit', version: '1.0.0', settingsHash: `sha256:${'a'.repeat(64)}` }, result: { violations: true, checks: 1 } };
		return report;
	};
	// The sidecars go through a stream, so this mock answers with a real Response (R10.81).
	const serveAll = (files, sidecars = {}) => {
		const calls = [];
		vi.stubGlobal('fetch', vi.fn(async (path) => {
			calls.push(path);
			const key = Object.keys(sidecars).find((name) => String(path).endsWith(name));
			const body = key ? sidecars[key] : files[path];
			return body === undefined ? new Response('', { status: 404 }) : new Response(JSON.stringify(body));
		}));
		return calls;
	};
	const settle = async (wrapper) => { for (let i = 0; i < 5; i++) { await new Promise((ok) => setTimeout(ok, 0)); await wrapper.vm.$nextTick(); } };
	it('shows the contrast layer by page and by cause, as text', async () => {
		serveAll({ 'index.json': index, [`reports/${ONE}/report.json`]: withContrast() }, { [SRC]: sidecar });
		const wrapper = await open('#layer/contrast');
		await settle(wrapper);
		expect(wrapper.find('[data-screen=layer] h1').text()).toBe('Contrast');
		expect(wrapper.find('[data-page-row=home]').attributes('href')).toBe(`#r-${ONE}/evidence/home/desktop/a11y`);
		expect(wrapper.find('[data-by-page]').text()).toContain('1 node below the limit, lowest ratio 2.1:1');
		expect(wrapper.find('[data-by-cause] [data-cause]').text()).toBe('#777777 on #ffffff');
		expect(wrapper.find('[data-ratio]').text()).toBe('lowest ratio 2.1:1, limit 4.5:1');
		expect(wrapper.find('[data-uncomputed]').text()).toContain('<i>b</i>');
		expect(wrapper.find('[data-uncomputed] i').exists()).toBe(false);
		expect(wrapper.find('a[data-uncomputed-row]').attributes('href')).toBe(`#r-${ONE}/evidence/home/desktop/a11y`);
		expect(wrapper.find('[data-folded]').exists()).toBe(false);
		expect(wrapper.findAll('[data-path] a').map((part) => part.text())).toEqual(['Tests', 'Contrast']);
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Tests');
		wrapper.unmount();
	});
	it('reads the sidecars of a layer column only when the person asks (R10.81, R10.85)', async () => {
		const calls = serveAll({ 'index.json': index, [`reports/${ONE}/report.json`]: withContrast() }, { [SRC]: sidecar });
		const wrapper = await open('#tests');
		await settle(wrapper);
		const cell = () => wrapper.find('[data-row=home] [data-layer-cell=contrast]');
		expect(wrapper.find('[data-layer-column=contrast] a').attributes('href')).toBe('#layer/contrast');
		expect(cell().text()).toBe('not read yet');
		expect(calls.some((path) => String(path).endsWith(SRC))).toBe(false);
		const button = wrapper.find('[data-read-layer=contrast]');
		button.element.focus();
		await button.trigger('click');
		await settle(wrapper);
		expect(cell().text()).toBe('1 below the limit');
		expect(cell().find('a').attributes('href')).toBe('#layer/contrast?page=home');
		expect(wrapper.find('[data-read-layer]').exists()).toBe(false);
		expect(wrapper.find('[data-read-status]').text()).toBe('The Contrast layer is read.');
		expect(document.activeElement).toBe(wrapper.find('[data-layer-column=contrast] a').element);
		expect(calls.filter((path) => String(path).endsWith(SRC))).toHaveLength(1);
		wrapper.unmount();
	});
	it('opens next to an adjacent report, and says when the contrast data is not served (R10.60, R10.81)', async () => {
		// The sidecar is there, but no store viewer index checked it: the page asks for none (R10.81).
		const calls = serveAll({ 'report.json': withContrast() }, { [SRC]: sidecar });
		const wrapper = await open('#layer/contrast');
		await settle(wrapper);
		expect(calls.filter((path) => String(path).endsWith(SRC))).toEqual([]);
		expect(wrapper.find('[data-not-served]').text()).toBe('The contrast data is not served in this view. Open the store viewer.');
		expect(wrapper.find('[data-folded]').exists()).toBe(false);
		expect(wrapper.findAll('[data-path] a').map((part) => part.text())).toEqual([expect.stringMatching(/^Run /), 'Contrast']);
		wrapper.unmount();
	});
	it('opens from "About this run" of an adjacent report, which has no Tests (R10.60)', async () => {
		serveAll({ 'report.json': withContrast() });
		const wrapper = await open('');
		await wrapper.find('[data-open-about]').trigger('click');
		await flushPromises();
		expect(wrapper.findAll('[data-run-layer]').map((link) => [link.text(), link.attributes('href')])).toEqual(expect.arrayContaining([['Contrast', '#layer/contrast']]));
		expect(wrapper.find('[data-run-layer=health]').exists()).toBe(false);
		wrapper.unmount();
		serveAll({ 'index.json': index, [`reports/${ONE}/report.json`]: withContrast() });
		const store = await open(`#r-${ONE}`);
		await store.find('[data-open-about]').trigger('click');
		await flushPromises();
		expect(store.find('[data-about-run]').exists()).toBe(true);
		expect(store.find('[data-run-layers]').exists()).toBe(false);
		store.unmount();
	});
	it('reads a sidecar that failed again when the person opens the layer again (R10.81)', async () => {
		const sidecars = { [SRC]: sidecar };
		const timers = vi.spyOn(window, 'setInterval');
		const calls = serveAll({ 'index.json': index, [`reports/${ONE}/report.json`]: withContrast() }, sidecars);
		const base = fetch;
		let offline = true;
		vi.stubGlobal('fetch', vi.fn((path, options) => {
			if (!offline || !String(path).endsWith(SRC)) return base(path, options);
			calls.push(path);
			return Promise.reject(new TypeError('offline'));
		}));
		const wrapper = await open('#layer/contrast');
		const go = async (hash) => { window.location.hash = hash; await new Promise((ok) => setTimeout(ok, 20)); await settle(wrapper); };
		const reads = () => calls.filter((path) => String(path).endsWith(SRC)).length;
		await settle(wrapper);
		expect(wrapper.find('[data-not-read]').text()).toContain('1 contrast sidecar not read');
		// A check of the index is no opening of the layer, also when the list of reports changes.
		index.reports.unshift({ ...index.reports[0], id: '2026-12-31T10-00-00-000Z-1-abcdef0', path: 'reports/2026-12-31T10-00-00-000Z-1-abcdef0/report.json' });
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await settle(wrapper);
		index.reports.shift();
		timers.mockRestore();
		expect(reads()).toBe(1);
		offline = false;
		await go('#tests');
		expect(reads()).toBe(1);
		await go('#layer/contrast');
		expect(wrapper.find('[data-not-read]').exists()).toBe(false);
		expect(wrapper.find('[data-by-page]').text()).toContain('1 node below the limit');
		await go('#tests');
		await go('#layer/contrast');
		expect(reads(), 'a sidecar that was read stays in the memory').toBe(2);
		wrapper.unmount();
	});
	it('reads a failed sidecar again also when the history is read again as the layer opens (R10.60, R10.81)', async () => {
		const listed = { ...index, reports: [...index.reports] };
		const calls = serveAll({ 'index.json': listed, [`reports/${ONE}/report.json`]: withContrast() }, { [SRC]: sidecar });
		const base = fetch;
		let offline = true;
		vi.stubGlobal('fetch', vi.fn((path, options) => (offline && String(path).endsWith(SRC) ? Promise.reject(new TypeError('offline')) : base(path, options))));
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#layer/contrast');
		const go = async (hash) => { window.location.hash = hash; await new Promise((ok) => setTimeout(ok, 20)); await settle(wrapper); };
		await settle(wrapper);
		await go('#runs');
		// A newer report that cannot be read: the walk runs again when the layer opens, and the last finished run stays.
		const broken = '2026-12-31T10-00-00-000Z-1-abcdef0';
		listed.reports.unshift({ ...index.reports[0], id: broken, path: `reports/${broken}/report.json` });
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await settle(wrapper);
		offline = false;
		await go('#layer/contrast');
		expect(calls.filter((path) => String(path).endsWith(SRC))).toHaveLength(1);
		expect(wrapper.find('[data-not-read]').exists()).toBe(false);
		timers.mockRestore();
		wrapper.unmount();
	});
	it('reads the sidecars of a new report, never those of the old one with the same path (R10.81)', async () => {
		const NEXT = '2026-12-31T10-00-00-000Z-1-abcdef0';
		const listed = { ...index, reports: [...index.reports] };
		const clean = { status: 'complete', contrast: { version: 1, omitted: 0, nodes: [node('violation', 3.3, '<b>new</b>')] } };
		serveAll({ 'index.json': listed, [`reports/${ONE}/report.json`]: withContrast(), [`reports/${NEXT}/report.json`]: withContrast() }, { [`${NEXT}/${SRC}`]: clean, [`${ONE}/${SRC}`]: sidecar });
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#layer/contrast');
		await settle(wrapper);
		expect(wrapper.find('[data-by-page]').text()).toContain('lowest ratio 2.1:1');
		listed.reports.unshift({ ...index.reports[0], id: NEXT, path: `reports/${NEXT}/report.json` });
		await timers.mock.calls.find(([, ms]) => ms === 30000)[0]();
		await settle(wrapper);
		expect(wrapper.find('[data-by-page]').text()).toContain('lowest ratio 3.3:1');
		timers.mockRestore();
		wrapper.unmount();
	});
	it('drops a late read of a layer that a newer read replaced (R10.81)', async () => {
		const NEXT = '2026-12-31T10-00-00-000Z-1-abcdef0';
		const listed = { ...index, reports: [...index.reports] };
		serveAll({ 'index.json': listed, [`reports/${ONE}/report.json`]: withContrast(), [`reports/${NEXT}/report.json`]: withContrast() }, { [SRC]: sidecar });
		const base = fetch;
		let fail = null;
		vi.stubGlobal('fetch', vi.fn((path, options) => (fail === null && String(path).endsWith(SRC) ? new Promise((_, reject) => { fail = () => reject(new TypeError('offline')); }) : base(path, options))));
		const timers = vi.spyOn(window, 'setInterval');
		const wrapper = await open('#layer/contrast');
		const check = async () => { await timers.mock.calls.find(([, ms]) => ms === 30000)[0](); await settle(wrapper); };
		await settle(wrapper);
		expect(fail).toBeTypeOf('function');
		listed.reports.unshift({ ...index.reports[0], id: NEXT, path: `reports/${NEXT}/report.json` });
		await check();
		listed.reports.shift();
		await check();
		expect(wrapper.find('[data-by-page]').text()).toContain('1 node below the limit');
		fail();
		await settle(wrapper);
		expect(wrapper.find('[data-not-read]').exists()).toBe(false);
		expect(wrapper.find('[data-by-page]').text()).toContain('1 node below the limit');
		timers.mockRestore();
		wrapper.unmount();
	});
	it('reads only the failed sidecar again, also after a visit to another layer (R10.81)', async () => {
		const FAILED = 'runs/b/a11y/home/tablet.json';
		const report = withContrast();
		const [first] = report.entries.find((entry) => entry.id === 'home').viewports;
		const second = structuredClone(first);
		second.id = 'tablet';
		second.artifacts = { a11y: { ...second.artifacts.a11y, evidence: { ...second.artifacts.a11y.evidence, src: FAILED } } };
		report.entries.find((entry) => entry.id === 'home').viewports.push(second);
		report.meta.viewports.push({ ...report.meta.viewports[0], id: 'tablet' });
		const calls = serveAll({ 'index.json': index, [`reports/${ONE}/report.json`]: report }, { [SRC]: sidecar, [FAILED]: sidecar });
		const base = fetch;
		let offline = true;
		vi.stubGlobal('fetch', vi.fn((path, options) => (offline && String(path).endsWith(FAILED) ? Promise.reject(new TypeError('offline')) : base(path, options))));
		const wrapper = await open('#layer/contrast');
		const go = async (hash) => { window.location.hash = hash; await new Promise((ok) => setTimeout(ok, 20)); await settle(wrapper); };
		const reads = (src) => calls.filter((path) => String(path).endsWith(src)).length;
		await settle(wrapper);
		expect(wrapper.find('[data-not-read]').text()).toContain('1 contrast sidecar not read');
		await go('#layer/speed');
		offline = false;
		await go('#layer/contrast');
		expect(wrapper.find('[data-not-read]').exists()).toBe(false);
		expect([reads(SRC), reads(FAILED)]).toEqual([1, 1]);
		wrapper.unmount();
	});
	it('says what turns on a layer that the run did not select, and names an unknown page', async () => {
		serveAll({ 'index.json': index, [`reports/${ONE}/report.json`]: withContrast() }, { [SRC]: sidecar });
		const wrapper = await open('#layer/health');
		await settle(wrapper);
		expect(wrapper.find('[data-message=not-selected]').text()).toContain('Not selected in this run: --artifacts console');
		window.location.hash = '#layer/contrast?page=%3Cb%3Enope';
		await new Promise((ok) => setTimeout(ok, 20));
		await settle(wrapper);
		expect(wrapper.find('[data-page-unknown]').text()).toBe('The report has no page of that name. The whole layer shows instead.');
		expect(wrapper.find('[data-page-row=home]').exists()).toBe(true);
		wrapper.unmount();
	});
});
