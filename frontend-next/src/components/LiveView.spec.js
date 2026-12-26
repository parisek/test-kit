import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { adaptReport } from '../../../src/report/model.js';
import { h, ref } from 'vue';
import LiveView from './LiveView.vue';
import { createViewer } from '../state/viewer.js';

// The v4 fixture: target home at desktop, both runs on side local; side b lists button, card and header.
const v4 = () => adaptReport(JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8')));
const RID = '2026-12-18T10-00-01-000Z-1-abcdef0';

const index = {
	sides: [{ id: 'local', origin: 'http://127.0.0.1:4101' }, { id: 'production', origin: 'http://127.0.0.1:4102' }],
	targets: [{ id: 'home', paths: { local: '/', production: '/start' } }],
	viewports: [{ id: 'desktop', width: 1440, height: 900 }],
};
// The App writes the address of the page (R10.7); here the test does it.
const navigate = vi.fn((hash, { replace }) => history[replace ? 'replaceState' : 'pushState'](null, '', hash));
const mountLive = ({ props = {}, ...options }) => mount(LiveView, { ...options, props: { ...props, onNavigate: navigate } });
function respond(body, ok = true) {
	return vi.fn(async () => ({ ok, headers: { get: () => 'application/json' }, json: async () => body }));
}
// A page of a side in its frame: `start` sends the first message of the scroll script, and from then on the page answers
// each load that the viewer asks about, as src/server/live-rules.js does. `silent` is a page without the script.
function sidePage(frame, port) {
	const source = frame.element.contentWindow;
	const say = (data) => window.dispatchEvent(new MessageEvent('message', { origin: `http://127.0.0.1:${port}`, source, data }));
	let runs = false;
	vi.spyOn(source, 'postMessage').mockImplementation((data) => { if (runs && data.type === 'test-kit/live-load') say({ type: 'test-kit/live-ready', load: data.load }); });
	return { say, start() { runs = true; say({ type: 'test-kit/live-ready' }); }, silent() { runs = false; } };
}
// The page with the panel setting of the store, as the App gives it.
function mountStored(props, options) {
	const { state, dispatch } = createViewer({ storage: window.localStorage, hash: '#live', ...options });
	return mount({ render: () => h(LiveView, { ...props, sidebar: state.sidebar, onSidebar: () => dispatch('sidebar') }) }, { attachTo: document.body });
}

describe('the Live page (R10.17, R10.70, R10.71, R10.76)', () => {
	beforeEach(() => { history.replaceState(null, '', '/#live'); });
	afterEach(() => { vi.unstubAllGlobals(); });

	it('shows two sandboxed frames from the proxy origins and no verdict', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const frames = wrapper.findAll('iframe');
		expect(frames.map((frame) => frame.attributes('src'))).toEqual(['http://127.0.0.1:4101/', 'http://127.0.0.1:4102/start']);
		for (const frame of frames) expect(frame.attributes('sandbox')).toBe('allow-scripts allow-same-origin allow-popups');
		expect(location.hash).toBe('#live/home/local/production/desktop?layout=swap&zoom=fit&show=a&sync=on&height=viewport');
		// R10.71: no class and no verdict; the only use of the word is the sentence that says there is none.
		expect(wrapper.text().replace('no verdict here', '')).not.toMatch(/unexplained|explained|match|verdict/i);
		expect(wrapper.text()).toContain('desktop · 1440 px at');
		// R10.71: the sentence under the pickers.
		expect(wrapper.find('[data-live-sentence]').text()).toBe('live pages, not evidence · no verdict here');
		wrapper.unmount();
	});

	it('swaps with the space bar, replaces the history entry, and ignores the key in a form control', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const length = history.length;
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		await flushPromises();
		expect(location.hash).toContain('show=b');
		expect(history.length).toBe(length);
		wrapper.find('select').element.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		await flushPromises();
		expect(location.hash).toContain('show=b');
		wrapper.unmount();
	});

	it('writes no Live hash when the person left before /live.json answered (R10.26, V2)', async () => {
		let answer;
		vi.stubGlobal('fetch', vi.fn(() => new Promise((done) => { answer = done; })));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		expect(wrapper.find('[data-state=loading] .tk-skeleton').exists()).toBe(true);
		history.pushState(null, '', '/#runs');
		wrapper.unmount();
		answer({ ok: true, headers: { get: () => 'application/json' }, json: async () => index });
		await flushPromises();
		expect(location.hash).toBe('#runs');
	});

	it('leaves the address alone when it names another screen and the page still stands (R10.26, V2)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		for (const event of ['hashchange', 'popstate']) {
			history.replaceState(null, '', '/#runs');
			window.dispatchEvent(new Event(event));
			await flushPromises();
			expect(location.hash).toBe('#runs');
		}
		wrapper.unmount();
		// The same when /live.json answers after the address changed.
		history.replaceState(null, '', '/#live');
		let answer;
		vi.stubGlobal('fetch', vi.fn(() => new Promise((done) => { answer = done; })));
		const waiting = mountLive({ attachTo: document.body });
		await flushPromises();
		history.replaceState(null, '', '/#runs');
		answer({ ok: true, headers: { get: () => 'application/json' }, json: async () => index });
		await flushPromises();
		expect(location.hash).toBe('#runs');
		expect(waiting.find('iframe').exists()).toBe(false);
		waiting.unmount();
	});
	it('swaps once for a held space bar', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		const held = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true, repeat: true });
		document.body.dispatchEvent(held);
		await flushPromises();
		expect(held.defaultPrevented).toBe(true);
		expect(location.hash).toContain('show=b');
		wrapper.unmount();
	});

	it('reads no key while the single-key shortcuts are off, and keeps the button (R10.29, WCAG 2.1.4)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body, global: { provide: { shortcuts: ref(false) } } });
		await flushPromises();
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
		await flushPromises();
		expect(location.hash).toContain('show=a');
		expect(wrapper.find('[data-live-panel-toggle]').attributes('aria-expanded')).toBe('true');
		expect(wrapper.find('[data-live-panel-toggle]').attributes('aria-keyshortcuts')).toBeUndefined();
		expect(wrapper.findAll('kbd')).toHaveLength(0);
		expect(wrapper.find('[data-key-help-open]').exists()).toBe(true);
		await wrapper.findAll('.tk-live-bar button').find((button) => button.text() === 'Swap sides').trigger('click');
		await flushPromises();
		expect(location.hash).toContain('show=b');
		wrapper.unmount();
	});

	it('writes a Live hash that arrives by a link back in its resolved form (V2)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const length = history.length;
		location.hash = '#live/nope/local/production/desktop?layout=grid';
		await new Promise((done) => setTimeout(done, 0));
		await flushPromises();
		expect(location.hash).toBe('#live/home/local/production/desktop?layout=swap&zoom=fit&show=a&sync=on&height=viewport');
		expect(wrapper.find('[data-live-notice]').exists()).toBe(true);
		location.hash = '#live';
		await new Promise((done) => setTimeout(done, 0));
		await flushPromises();
		expect(location.hash).toBe('#live/home/local/production/desktop?layout=swap&zoom=fit&show=a&sync=on&height=viewport');
		expect(history.length).toBe(length + 2);
		wrapper.unmount();
	});

	it('leaves the hash of another screen alone, also on Back (R10.26)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		location.hash = '#runs';
		await new Promise((done) => setTimeout(done, 0));
		expect(location.hash).toBe('#runs');
		history.back();
		await new Promise((done) => setTimeout(done, 20));
		expect(location.hash).toMatch(/^#live\/home\//);
		history.forward();
		await new Promise((done) => setTimeout(done, 20));
		expect(location.hash).toBe('#runs');
		wrapper.unmount();
	});

	it('keeps the Live link and ignores the space bar without the proxy (V2)', async () => {
		vi.stubGlobal('fetch', respond({}, false));
		history.replaceState(null, '', '/#live/home/local/production/desktop?layout=side-by-side');
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
		document.body.dispatchEvent(event);
		await flushPromises();
		expect(event.defaultPrevented).toBe(false);
		expect(location.hash).toBe('#live/home/local/production/desktop?layout=side-by-side');
		// A Live link that arrives later, and Back, keep their hash too.
		location.hash = '#live/card/local/staging/mobile?layout=swap';
		await new Promise((done) => setTimeout(done, 0));
		expect(location.hash).toBe('#live/card/local/staging/mobile?layout=swap');
		history.back();
		await new Promise((done) => setTimeout(done, 20));
		expect(location.hash).toBe('#live/home/local/production/desktop?layout=side-by-side');
		wrapper.unmount();
	});

	it('keeps a Live link that arrives while /live.json still loads (V2)', async () => {
		let answer;
		vi.stubGlobal('fetch', vi.fn(() => new Promise((done) => { answer = done; })));
		const wrapper = mountLive({ attachTo: document.body });
		location.hash = '#live/card/local/staging/mobile?layout=swap';
		await new Promise((done) => setTimeout(done, 0));
		expect(location.hash).toBe('#live/card/local/staging/mobile?layout=swap');
		answer({ ok: false, headers: { get: () => 'text/plain' } });
		await flushPromises();
		wrapper.unmount();
	});

	it('shows the components panel and the last comparison from the report, and hides the panel with [ (R10.72, R10.73)', async () => {
		vi.stubGlobal('fetch', respond(index));
		window.localStorage.removeItem('test-kit-sidebar');
		const history = { status: 'ready', history: [{ reportId: RID, report: v4() }] };
		const wrapper = mountStored({ history });
		await flushPromises();
		const line = wrapper.find('[data-live-comparison] a');
		expect(line.attributes('href')).toBe(`#r-${RID}/evidence/home/desktop`);
		expect(line.attributes('title')).toBe('2026-12-02T10:05:00.000Z');
		const panel = wrapper.find('[data-live-panel]');
		expect(panel.attributes('tabindex'), 'the keyboard reaches the scroll box').toBe('0');
		expect(panel.text()).toContain('in the server HTML');
		expect(panel.find('[data-panel-side="Side A"]').findAll('a').map((link) => [link.text(), link.attributes('href')])).toEqual([['button', '#component/button'], ['card', '#component/card'], ['header', '#component/header']]);
		expect(panel.find('[data-panel-side="Side B"]').text()).toContain('not in the last run');
		// No class and no verdict in the panel or the line (R10.71).
		expect(panel.text()).not.toMatch(/unexplained|explained|match|verdict/i);
		// `[` outside a form control hides the panel and stores the choice; inside a select it does nothing.
		const toggle = wrapper.find('[data-live-panel-toggle]');
		expect(toggle.attributes('aria-expanded')).toBe('true');
		expect(toggle.attributes('aria-controls')).toBe('live-panel');
		wrapper.find('select').element.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
		await flushPromises();
		expect(wrapper.find('[data-live-panel]').isVisible()).toBe(true);
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
		await flushPromises();
		expect(wrapper.find('[data-live-panel]').isVisible()).toBe(false);
		expect(toggle.attributes('aria-expanded')).toBe('false');
		expect(window.localStorage.getItem('test-kit-sidebar')).toBe('hidden');
		// `[` with the focus on a link inside the panel gives the focus to the toggle.
		await toggle.trigger('click');
		panel.find('a').element.focus();
		document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
		await flushPromises();
		expect(wrapper.find('[data-live-panel]').isVisible()).toBe(false);
		expect(document.activeElement).toBe(toggle.element);
		// The toggle stays in place, so the focus stays on it after a click.
		toggle.element.focus();
		await toggle.trigger('click');
		expect(wrapper.find('[data-live-panel]').isVisible()).toBe(true);
		expect(document.activeElement).toBe(toggle.element);
		expect(window.localStorage.getItem('test-kit-sidebar')).toBe('visible');
		wrapper.unmount();
	});

	it('states no comparison while the data is still read (R10.27)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mount(LiveView, { props: { history: null, loading: true }, attachTo: document.body });
		await flushPromises();
		expect(wrapper.find('[data-live-comparison]').text()).toBe('Reading the reports.');
		// R10.27: grey rows keep the layout still.
		expect(wrapper.findAll('[data-live-comparison] .tk-skeleton')).toHaveLength(1);
		expect(wrapper.findAll('[data-live-panel] .tk-skeleton')).toHaveLength(4);
		expect(wrapper.find('[data-live-panel]').text()).not.toContain('no comparison');
		// An older walk without this cell says nothing about the report that is still read.
		await wrapper.setProps({ history: { status: 'ready', history: [{ reportId: RID, gap: true }] } });
		expect(wrapper.find('[data-live-comparison]').text()).toBe('Reading the reports.');
		wrapper.unmount();
	});

	it('says "no comparison of this page yet" when no report holds the cell (R10.73)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mount(LiveView, { props: { history: { status: 'ready', history: [{ reportId: RID, gap: true }] } }, attachTo: document.body });
		await flushPromises();
		expect(wrapper.find('[data-live-comparison]').text()).toBe('no comparison of this page yet');
		expect(wrapper.find('[data-live-gaps]').text()).toBe('1 report could not be read.');
		expect(wrapper.find('[data-live-comparison] a').exists()).toBe(false);
		wrapper.unmount();
	});

	it('accepts a scroll message only from the origin and the window of its frame', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const [a, b] = wrapper.findAll('iframe').map((frame) => frame.element);
		const posted = vi.spyOn(b.contentWindow, 'postMessage');
		const button = () => wrapper.find('.tk-live-bar button');
		const send = (origin, source, ratio) => window.dispatchEvent(new MessageEvent('message', { origin, source, data: { type: 'test-kit/live-scroll', ratio } }));
		const swapToB = async () => { await button().trigger('click'); const last = posted.mock.lastCall; await button().trigger('click'); return last; };
		// A wrong origin from the window of frame A, and the origin of A from the window of frame B: both are ignored.
		send('http://127.0.0.1:4102', a.contentWindow, 0.9);
		send('http://127.0.0.1:4101', b.contentWindow, 0.8);
		expect(await swapToB()).toEqual([{ type: 'test-kit/live-scroll-to', ratio: 0 }, 'http://127.0.0.1:4102']);
		// A ratio outside 0 to 1 is ignored too.
		send('http://127.0.0.1:4101', a.contentWindow, 7);
		expect(await swapToB()).toEqual([{ type: 'test-kit/live-scroll-to', ratio: 0 }, 'http://127.0.0.1:4102']);
		send('http://127.0.0.1:4101', a.contentWindow, 0.4);
		expect(await swapToB()).toEqual([{ type: 'test-kit/live-scroll-to', ratio: 0.4 }, 'http://127.0.0.1:4102']);
		wrapper.unmount();
	});

	it('syncs the scroll side by side by ratio, ignores the echo, and stops with sync off (#468)', async () => {
		history.replaceState(null, '', '/#live/home/local/production/desktop?layout=side-by-side&zoom=fit&show=a');
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		expect(location.hash).toContain('sync=on');
		expect(wrapper.findAll('.tk-live-pickers select')).toHaveLength(8);
		const [a, b] = wrapper.findAll('iframe').map((frame) => frame.element);
		const toA = vi.spyOn(a.contentWindow, 'postMessage');
		const toB = vi.spyOn(b.contentWindow, 'postMessage');
		const send = (origin, source, ratio) => window.dispatchEvent(new MessageEvent('message', { origin, source, data: { type: 'test-kit/live-scroll', ratio } }));
		send('http://127.0.0.1:4101', a.contentWindow, 0.3);
		expect(toB).toHaveBeenLastCalledWith({ type: 'test-kit/live-scroll-to', ratio: 0.3 }, 'http://127.0.0.1:4102');
		// The echo of frame B does not scroll frame A back.
		send('http://127.0.0.1:4102', b.contentWindow, 0.3);
		expect(toA).not.toHaveBeenCalled();
		// A message from the wrong window does not sync.
		send('http://127.0.0.1:4101', b.contentWindow, 0.8);
		expect(toB).toHaveBeenCalledTimes(1);
		await wrapper.findAll('.tk-live-pickers select')[5].setValue('off');
		await flushPromises();
		expect(location.hash).toContain('sync=off');
		send('http://127.0.0.1:4101', a.contentWindow, 0.6);
		expect(toB).toHaveBeenCalledTimes(1);
		wrapper.unmount();
	});

	it('shows "Side did not answer" 10 s after load without a ready message, keeps the frame and retries (R10.74)', async () => {
		vi.useFakeTimers();
		history.replaceState(null, '', '/#live/home/local/production/desktop?layout=side-by-side&zoom=fit&show=a');
		vi.stubGlobal('fetch', respond({ ...index, sides: [...index.sides, { id: 'staging', origin: 'http://127.0.0.1:4103' }], targets: [{ id: 'home', paths: { local: '/', production: '/start', staging: '/' } }] }));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const [frameA, frameB] = wrapper.findAll('iframe');
		// Side A runs the script: it answers its load.
		sidePage(frameA, 4101).start();
		await frameA.trigger('load');
		await frameB.trigger('load');
		vi.advanceTimersByTime(9900);
		await flushPromises();
		expect(wrapper.find('[data-live-unreachable]').exists()).toBe(false);
		vi.advanceTimersByTime(200);
		await flushPromises();
		expect(wrapper.find('[data-live-unreachable=a]').exists()).toBe(false);
		const state = wrapper.find('[data-live-unreachable=b]');
		expect(state.text()).toContain('Side did not answer');
		expect(state.text()).toContain('production · http://127.0.0.1:4102');
		expect(state.text()).toContain('The side did not answer, or its page blocks the scroll script (a policy, a compressed body or a page that is not HTML).');
		// The state says what is lost (R10.18 item 6). It takes the place of the notice of R10.17.
		expect(state.find('[data-live-scroll-lost]').text()).toBe('The scroll does not sync.');
		// The frame stays visible beside the state.
		expect(wrapper.findAll('iframe')).toHaveLength(2);
		expect(wrapper.text().match(/does not sync/g)).toHaveLength(1);
		// Retry loads that frame again with the same src: a new frame element, no other request.
		const calls = fetch.mock.calls.length;
		await state.find('button').trigger('click');
		const again = wrapper.findAll('iframe')[1];
		// The button is gone: the focus is on the pane of that side.
		expect(document.activeElement).toBe(wrapper.findAll('figure')[1].element);
		expect(again.element).not.toBe(frameB.element);
		expect(again.attributes('src')).toBe('http://127.0.0.1:4102/start');
		expect(fetch.mock.calls.length).toBe(calls);
		expect(wrapper.find('[data-live-unreachable=b]').exists()).toBe(false);
		// A later ready message of that frame removes the state.
		await again.trigger('load');
		vi.advanceTimersByTime(10100);
		await flushPromises();
		expect(wrapper.find('[data-live-unreachable=b]').exists()).toBe(true);
		sidePage(again, 4102).start();
		await flushPromises();
		expect(wrapper.find('[data-live-unreachable=b]').exists()).toBe(false);
		// A change of side B keeps the ready state of the frame of side A, which stays (a new frame of B starts again).
		// Side A loads again (a navigation inside its frame) and answers; then side B changes.
		await frameA.trigger('load');
		await wrapper.findAll('.tk-live-pickers select')[2].setValue('staging');
		await flushPromises();
		vi.advanceTimersByTime(10100);
		await flushPromises();
		expect(wrapper.find('[data-live-unreachable=a]').exists()).toBe(false);
		wrapper.unmount();
		vi.useRealTimers();
	});

	it('asks each load of a frame for its own ready message, and keeps the state of a side that stays (R10.74)', async () => {
		vi.useFakeTimers();
		history.replaceState(null, '', '/#live/home/local/production/desktop?layout=side-by-side&zoom=fit&show=a');
		vi.stubGlobal('fetch', respond({ ...index, sides: [...index.sides, { id: 'staging', origin: 'http://127.0.0.1:4103' }], targets: [{ id: 'home', paths: { local: '/', production: '/start', staging: '/' } }] }));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const [frameA, frameB] = wrapper.findAll('iframe');
		const pageA = sidePage(frameA, 4101), pageB = sidePage(frameB, 4102);
		const note = async (ms) => { vi.advanceTimersByTime(ms); await flushPromises(); return wrapper.find('[data-live-unreachable]').exists(); };
		// The first message comes before the load (side A) or just after it (side B).
		pageA.start();
		await frameA.trigger('load');
		await frameB.trigger('load');
		vi.advanceTimersByTime(50);
		pageB.start();
		expect(await note(15000)).toBe(false);
		// The person opens a page inside frame A, and that page does not answer.
		pageA.silent();
		await frameA.trigger('load');
		expect(await note(15000)).toBe(true);
		// A new side B says nothing about side A, whose frame stays.
		await wrapper.findAll('.tk-live-pickers select')[2].setValue('staging');
		await flushPromises();
		sidePage(wrapper.findAll('iframe')[1], 4103).start();
		await wrapper.findAll('iframe')[1].trigger('load');
		expect(await note(15000)).toBe(true);
		// The next page of frame A starts: the note goes away and stays away.
		pageA.start();
		expect(await note(100)).toBe(false);
		await frameA.trigger('load');
		expect(await note(15000)).toBe(false);
		wrapper.unmount();
		vi.useRealTimers();
	});

	it('names the side that did not answer when the swap layout hides it (R10.74)', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		await wrapper.findAll('iframe')[1].trigger('load');
		vi.advanceTimersByTime(10100);
		await flushPromises();
		expect(wrapper.find('[data-live-other-unreachable]').text()).toBe('Side B did not answer. Swap sides to see its state.');
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		await flushPromises();
		expect(wrapper.find('[data-live-other-unreachable]').exists()).toBe(false);
		expect(wrapper.find('[data-live-unreachable=b]').isVisible()).toBe(true);
		expect(wrapper.find('[data-live-unreachable=b] [data-live-scroll-lost]').text()).toBe('A swap does not carry the scroll position.');
		// Retry puts the focus on the pane; a swap takes it to the other pane, not to the page.
		await wrapper.find('[data-live-unreachable=b] button').trigger('click');
		expect(document.activeElement).toBe(wrapper.findAll('figure')[1].element);
		document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		await flushPromises();
		expect(document.activeElement).toBe(wrapper.findAll('figure')[0].element);
		wrapper.unmount();
		vi.useRealTimers();
	});

	it('counts an answer only for the load that asked (R10.74, R10.18 item 6)', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const frame = wrapper.findAll('iframe')[0];
		const page = sidePage(frame, 4101);
		const blockedAfter = async (ms) => { vi.advanceTimersByTime(ms); await flushPromises(); return wrapper.find('[data-live-unreachable=a]').exists(); };
		// A page without the script sends the person on within 10 s: the next page answers, so no state shows.
		await frame.trigger('load');
		expect(await blockedAfter(3000)).toBe(false);
		page.start();
		expect(await blockedAfter(50)).toBe(false);
		await frame.trigger('load');
		expect(await blockedAfter(15000)).toBe(false);
		// The next page is silent. A late answer or a late first message of the page before it does not count for its load.
		page.silent();
		await frame.trigger('load');
		page.say({ type: 'test-kit/live-ready', load: 2 });
		expect(await blockedAfter(9900)).toBe(false);
		expect(await blockedAfter(200)).toBe(true);
		// The focus on Retry moves to the pane when the state goes away.
		wrapper.find('[data-live-unreachable=a] button').element.focus();
		page.say({ type: 'test-kit/live-ready', load: 3 });
		expect(await blockedAfter(0)).toBe(false);
		expect(document.activeElement).toBe(wrapper.findAll('figure')[0].element);
		page.say({ type: 'test-kit/live-ready' });
		await frame.trigger('load');
		expect(await blockedAfter(10100)).toBe(true);
		wrapper.unmount();
		vi.useRealTimers();
	});

	it('swaps to the top of a page that the person opened in a frame (R10.17 item 2)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const [a, b] = wrapper.findAll('iframe').map((frame) => frame.element);
		const toB = vi.spyOn(b.contentWindow, 'postMessage').mockImplementation(() => {});
		const toA = vi.spyOn(a.contentWindow, 'postMessage').mockImplementation(() => {});
		const say = (data) => window.dispatchEvent(new MessageEvent('message', { origin: 'http://127.0.0.1:4101', source: a.contentWindow, data }));
		const swap = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		say({ type: 'test-kit/live-scroll', ratio: 0.9 });
		say({ type: 'test-kit/live-ready' });
		swap();
		expect(toB).toHaveBeenLastCalledWith({ type: 'test-kit/live-scroll-to', ratio: 0 }, 'http://127.0.0.1:4102');
		swap();
		say({ type: 'test-kit/live-scroll', ratio: 0.9 });
		// The next page has no scroll script: only its load tells.
		await wrapper.findAll('iframe')[0].trigger('load');
		await wrapper.findAll('iframe')[0].trigger('load');
		swap();
		expect(toB).toHaveBeenLastCalledWith({ type: 'test-kit/live-scroll-to', ratio: 0 }, 'http://127.0.0.1:4102');
		expect(toA).toHaveBeenCalled();
		swap();
		// The first message of a page can come just after its load. It does not stand for the next page.
		const load = () => toA.mock.calls.map(([data]) => data).findLast((data) => data.type === 'test-kit/live-load').load;
		await wrapper.findAll('iframe')[0].trigger('load');
		say({ type: 'test-kit/live-ready' });
		say({ type: 'test-kit/live-ready', load: load() });
		say({ type: 'test-kit/live-scroll', ratio: 0.9 });
		await wrapper.findAll('iframe')[0].trigger('load');
		swap();
		expect(toB).toHaveBeenLastCalledWith({ type: 'test-kit/live-scroll-to', ratio: 0 }, 'http://127.0.0.1:4102');
		wrapper.unmount();
	});

	it('opens with the panel as the person left it, and hidden in a narrow window (R10.72, R10.28)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const shown = async (stored, options) => {
			window.localStorage.removeItem('test-kit-sidebar');
			if (stored) window.localStorage.setItem('test-kit-sidebar', stored);
			const wrapper = mountStored({}, options);
			await flushPromises();
			const result = [wrapper.find('[data-live-panel]').isVisible(), wrapper.find('[data-live-panel-toggle]').attributes('aria-expanded')];
			wrapper.unmount();
			return result;
		};
		expect(await shown('hidden')).toEqual([false, 'false']);
		expect(await shown(null)).toEqual([true, 'true']);
		expect(await shown(null, { narrow: true })).toEqual([false, 'false']);
		expect(await shown('visible', { narrow: true })).toEqual([true, 'true']);
		window.localStorage.removeItem('test-kit-sidebar');
	});

	it('sends the position again when the other page has loaded (R10.17 item 2)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const [a, b] = wrapper.findAll('iframe').map((frame) => frame.element);
		const to = { a: vi.spyOn(a.contentWindow, 'postMessage').mockImplementation(() => {}), b: vi.spyOn(b.contentWindow, 'postMessage').mockImplementation(() => {}) };
		const origin = { a: 'http://127.0.0.1:4101', b: 'http://127.0.0.1:4102' };
		const say = (side, data) => window.dispatchEvent(new MessageEvent('message', { origin: origin[side], source: { a, b }[side].contentWindow, data }));
		const load = (side) => wrapper.findAll('iframe')[side === 'a' ? 0 : 1].trigger('load');
		const swap = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
		const ratios = (side) => to[side].mock.calls.map(([data]) => data).filter((data) => data.type === 'test-kit/live-scroll-to').map((data) => data.ratio);
		const answer = (side) => say(side, { type: 'test-kit/live-ready', load: to[side].mock.calls.map(([data]) => data).findLast((data) => data.type === 'test-kit/live-load').load });
		const arrive = async (side) => { say(side, { type: 'test-kit/live-ready' }); await load(side); answer(side); };
		await arrive('a');
		say('a', { type: 'test-kit/live-scroll', ratio: 0.6 });
		// Side B has no listener yet, so the first message can be lost. Its answer to the load brings the ratio again, once.
		swap();
		expect(ratios('b')).toEqual([0.6]);
		// A swap back before that keeps the position of side A.
		swap();
		expect(ratios('a')).toEqual([0.6]);
		swap();
		await arrive('b');
		expect(ratios('b')).toEqual([0.6, 0.6, 0.6]);
		say('b', { type: 'test-kit/live-scroll', ratio: 0.6 });
		await arrive('b');
		expect(ratios('b')).toHaveLength(3);
		// The person scrolls side B while its next page loads: the load does not move it.
		say('b', { type: 'test-kit/live-ready' });
		swap(); swap();
		say('b', { type: 'test-kit/live-scroll', ratio: 0.2 });
		const before = ratios('b').length;
		await load('b');
		answer('b');
		expect(ratios('b')).toHaveLength(before);
		wrapper.unmount();
	});

	it('syncs a side that still loads when its page is there, without an echo (#468)', async () => {
		history.replaceState(null, '', '/#live/home/local/production/desktop?layout=side-by-side&zoom=fit&show=a');
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const [a, b] = wrapper.findAll('iframe').map((frame) => frame.element);
		const toA = vi.spyOn(a.contentWindow, 'postMessage').mockImplementation(() => {});
		const toB = vi.spyOn(b.contentWindow, 'postMessage').mockImplementation(() => {});
		const ratios = (spy) => spy.mock.calls.map(([data]) => data).filter((data) => data.type === 'test-kit/live-scroll-to').map((data) => data.ratio);
		const say = (origin, source, data) => window.dispatchEvent(new MessageEvent('message', { origin, source, data }));
		say('http://127.0.0.1:4101', a.contentWindow, { type: 'test-kit/live-scroll', ratio: 0.3 });
		say('http://127.0.0.1:4102', b.contentWindow, { type: 'test-kit/live-ready' });
		await wrapper.findAll('iframe')[1].trigger('load');
		say('http://127.0.0.1:4102', b.contentWindow, { type: 'test-kit/live-ready', load: 1 });
		expect(ratios(toB)).toEqual([0.3, 0.3]);
		say('http://127.0.0.1:4102', b.contentWindow, { type: 'test-kit/live-scroll', ratio: 0.3 });
		expect(ratios(toA)).toEqual([]);
		wrapper.unmount();
	});

	it('copies the measure command and names its effect (R10.17 item 8)', async () => {
		vi.stubGlobal('fetch', respond(index));
		const writeText = vi.fn(async () => {});
		vi.stubGlobal('navigator', { clipboard: { writeText } });
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		expect(wrapper.find('.tk-live-measure').text()).toContain('before replaces the stored baseline of this selection');
		await wrapper.find('.tk-live-measure button').trigger('click');
		await flushPromises();
		expect(writeText).toHaveBeenCalledWith('test-kit before --config FILE --side local --target home --viewport desktop && test-kit after --config FILE --side production --target home --viewport desktop');
		expect(wrapper.find('.tk-live-measure').text()).toContain('Copied.');
		// Another command is not the one that was copied.
		await wrapper.findAll('.tk-live-pickers select')[1].setValue('production');
		await flushPromises();
		expect(wrapper.find('.tk-live-measure').text()).not.toContain('Copied.');
		wrapper.unmount();
	});

	it('shows the serve command and no frame without the proxy (R10.17 item 7)', async () => {
		vi.stubGlobal('fetch', respond({}, false));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		expect(wrapper.find('iframe').exists()).toBe(false);
		expect(wrapper.text()).toContain('test-kit serve REPORT --live');
		wrapper.unmount();
	});

	it('drops a frame source that is not a loopback proxy origin', async () => {
		const link = '#live/home/local/production/desktop?layout=side-by-side&zoom=50';
		history.replaceState(null, '', `/${link}`);
		vi.stubGlobal('fetch', respond({ ...index, sides: [index.sides[0], { id: 'production', origin: 'https://evil.example' }] }));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		expect(wrapper.find('iframe').exists()).toBe(false);
		expect(wrapper.text()).toContain('fewer than two usable sides');
		expect(wrapper.text()).toContain('only with --live-remote');
		expect(location.hash, 'the link stays for a reload after a correct start (V2)').toBe(link);
		wrapper.unmount();
	});

	it('says which target a change of a side replaced, and keeps the picked sides without a common target (R10.17 items 1 and 5)', async () => {
		const three = { ...index, sides: [...index.sides, { id: 'stage', origin: 'http://127.0.0.1:4103' }, { id: 'old', origin: 'http://127.0.0.1:4104' }], targets: [...index.targets, { id: 'shop', paths: { local: '/shop', stage: '/shop' } }] };
		vi.stubGlobal('fetch', respond(three));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const side = (n) => wrapper.find(`.tk-live-pickers label:nth-of-type(${n}) select`);
		await side(3).setValue('stage');
		expect(wrapper.find('[data-live-notice]').text()).toBe('The target “home” has no path on both picked sides. The first target that has one shows instead: “shop”.');
		await wrapper.find('.tk-live-pickers label:nth-of-type(7) select').setValue('75');
		expect(wrapper.find('[data-live-notice]').exists()).toBe(false);
		await side(3).setValue('old');
		expect(wrapper.find('[data-live-notice]').text()).toBe('The target “shop” has no path on both picked sides.');
		expect(location.hash).toBe('#live//local/old/desktop?layout=swap&zoom=75&show=a&sync=on&height=viewport');
		wrapper.unmount();
		// A reload opens the same view.
		const again = mountLive({ attachTo: document.body });
		await flushPromises();
		expect(again.find('.tk-live-pickers label:nth-of-type(3) select').element.value).toBe('old');
		expect(again.text()).toContain('No target has a path on both picked sides.');
		expect(again.find('[data-live-notice]').exists()).toBe(false);
		expect(location.hash).toContain('#live//local/old/desktop?layout=swap&zoom=75');
		again.unmount();
	});

	it('makes the frame as tall as the window with height window, and says what it changes (#469)', async () => {
		history.replaceState(null, '', '/#live/home/local/production/desktop?layout=swap&zoom=50&show=a&height=window');
		vi.stubGlobal('innerHeight', 1048);
		vi.stubGlobal('fetch', respond(index));
		const wrapper = mountLive({ attachTo: document.body });
		await flushPromises();
		const frame = wrapper.find('iframe').element;
		expect(frame.style.height).toBe('2000px');
		expect(frame.style.width).toBe('1440px');
		expect(frame.parentElement.style.height).toBe('1000px');
		expect(wrapper.text()).toContain('desktop · 1440 × 2000 px at 50 %');
		expect(wrapper.text()).toContain('Elements sized by the viewport height');
		expect(wrapper.text()).toContain('A measurement uses the viewport height of the config');
		await wrapper.find('.tk-live-pickers label:nth-of-type(6) select').setValue('viewport');
		expect(frame.style.height).toBe('900px');
		expect(location.hash).toContain('height=viewport');
		expect(wrapper.text()).toContain('desktop · 1440 px at 50 %');
		expect(wrapper.text()).not.toContain('Elements sized by the viewport height');
		wrapper.unmount();
	});
});
