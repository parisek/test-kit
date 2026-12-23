import { mount } from '@vue/test-utils';
import { ref } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ScreenshotComparison from './ScreenshotComparison.vue';

const SOURCE = 'http://localhost:3000/store/reports/rep2/report.json';
const MODES = ['side-by-side', 'slider', 'difference', 'blink'].map((id) => ({ id, label: id, href: `#x?mode=${id}` }));
const size = { a: { width: 400, height: 1000 }, b: { width: 400, height: 1000 } };
const shot = (diff = {}) => ({ a: { src: 'a.png' }, b: { src: 'b.png' }, diff: { src: 'diff.png', ratio: 0.5, size, regions: [{ x: 40, y: 100, width: 80, height: 50, pixels: 300 }, { x: 0, y: 0, width: 10, height: 10, unit: 'css' }], ...diff } });
const make = (props = {}) => mount(ScreenshotComparison, { props: { screenshot: shot(), source: SOURCE, item: 'Home', viewportId: 'desktop', sides: { a: 'local (before)', b: 'local (after)' }, modes: MODES, ...props } });
const motion = (reduce) => vi.stubGlobal('matchMedia', () => ({ matches: reduce, addEventListener() {}, removeEventListener() {} }));

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('ScreenshotComparison (R10.31)', () => {
	it('lays B over A in Slider, clipped at the split', async () => {
		const wrapper = make({ mode: 'slider' });
		expect(wrapper.attributes('data-view')).toBe('slider');
		const over = wrapper.find('img.tk-over');
		expect(over.attributes('src')).toBe('http://localhost:3000/store/reports/rep2/b.png');
		expect(over.element.style.clipPath).toBe('inset(0 50% 0 0)');
		await wrapper.find('[data-slider] input').setValue('70');
		expect(over.element.style.clipPath).toBe('inset(0 30% 0 0)');
		expect(wrapper.find('[data-split]').element.style.left).toBe('70%');
		expect(wrapper.find('[data-slider] input').attributes('aria-valuetext')).toBe('B 70 %, A 30 %');
		expect(wrapper.find('[data-slider] label').attributes('for')).toBe(wrapper.find('[data-slider] input').attributes('id'));
		expect(wrapper.find('[data-sync]').exists()).toBe(false);
	});
	it('falls back to Side by side when the sizes differ', () => {
		const wrapper = make({ mode: 'blink', screenshot: shot({ size: { a: size.a, b: { width: 400, height: 900 } } }) });
		expect(wrapper.attributes('data-view')).toBe('side-by-side');
		expect(wrapper.find('[data-mode-fallback]').text()).toBe('Blink needs two images of the same size: A 400 × 1000 px, B 400 × 900 px. Side by side shows them.');
	});
	it('switches Blink at most twice per second and stops on request', async () => {
		motion(false);
		vi.useFakeTimers();
		const wrapper = make({ mode: 'blink' });
		expect(wrapper.find('[data-blink-side]').text()).toBe('Showing A · local (before)');
		vi.advanceTimersByTime(499);
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-blink-side]').text()).toBe('Showing A · local (before)');
		vi.advanceTimersByTime(1);
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-blink-side]').text()).toBe('Showing B · local (after)');
		await wrapper.find('[data-blink-run]').trigger('click');
		vi.advanceTimersByTime(2000);
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-blink-side]').text()).toBe('Showing B · local (after)');
		expect(wrapper.find('[data-blink-run]').text()).toBe('Start blinking');
		wrapper.unmount();
	});
	it('never blinks when the browser asks for reduced motion; a button switches once', async () => {
		motion(true);
		vi.useFakeTimers();
		const wrapper = make({ mode: 'blink' });
		await wrapper.vm.$nextTick();
		vi.advanceTimersByTime(3000);
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-blink-side]').text()).toBe('Showing A · local (before)');
		expect(wrapper.find('[data-blink-run]').exists()).toBe(false);
		expect(wrapper.find('[data-reduced]').exists()).toBe(true);
		await wrapper.find('[data-blink-switch]').trigger('click');
		expect(wrapper.find('[data-blink-side]').text()).toBe('Showing B · local (after)');
		wrapper.unmount();
	});
	it('marks the changed areas in percent of the canvas and lists them in words', async () => {
		const wrapper = make({ mode: 'difference' });
		expect(wrapper.findAll('[data-mark-box]')).toHaveLength(0);
		await wrapper.find('[data-mark] input').setValue(true);
		const marks = wrapper.findAll('[data-mark-box]');
		expect(marks).toHaveLength(1);
		expect(marks[0].element.style.left).toBe('10%');
		expect(marks[0].element.style.top).toBe('10%');
		expect(marks[0].element.style.width).toBe('20%');
		expect(marks[0].element.style.height).toBe('5%');
		expect(wrapper.find('[data-unmarked]').text()).toContain('No mark for area 2');
		expect(wrapper.findAll('[data-what-changed] li').map((li) => li.text())).toEqual([
			'Area 1: from the left 40 px, from the top 100 px, 80 × 50 px, 300 changed pixels',
			'Area 2: from the left 0 css, from the top 0 css, 10 × 10 css',
		]);
	});
	it('says how many areas the list leaves out (principle 9)', () => {
		const wrapper = make({ screenshot: shot({ regions: [{ x: 1, y: 1, width: 1, height: 1 }, { x: -1 }] }) });
		expect(wrapper.find('[data-left-out]').text()).toBe('1 more area is in the report but not listed: past the limit of 50 or not readable.');
	});
	it('tells an empty list of areas from a list the report does not record (principle 1)', () => {
		expect(make({ screenshot: shot({ regions: [] }) }).find('[data-what-changed]').text()).toContain('The report records no changed areas for this screenshot.');
		expect(make({ screenshot: shot({ regions: undefined }) }).find('[data-no-regions]').text()).toBe('This report does not record the changed areas.');
	});
	it('marks A and B only when both have the size of the canvas', async () => {
		const wrapper = make({ screenshot: shot({ size: { a: size.a, b: { width: 400, height: 900 } } }) });
		await wrapper.find('[data-mark] input').setValue(true);
		expect(wrapper.findAll('[data-mark-box]')).toHaveLength(0);
		expect(wrapper.find('[data-marks-diff-only]').exists()).toBe(true);
	});
	it('sizes the images by zoom level', async () => {
		const wrapper = make();
		const stage = () => wrapper.find('[data-side=a] .tk-stage').element.style.width;
		expect(stage()).toBe('100%');
		await wrapper.find('[data-zoom-level="200"]').trigger('click');
		expect(stage()).toBe('800px');
		expect(wrapper.find('[data-zoom-level="200"]').attributes('aria-pressed')).toBe('true');
	});
	it('keeps Fit and says why when the report records no size', async () => {
		const wrapper = make({ screenshot: shot({ size: undefined }) });
		expect(wrapper.find('[data-zoom-level="200"]').attributes('disabled')).toBeDefined();
		expect(wrapper.find('[data-zoom-level=fit]').attributes('aria-pressed')).toBe('true');
		expect(wrapper.find('[data-zoom-note]').text()).toBe('Zoom 100 % and 200 % need the image size, and this report does not record it. Fit shows the images.');
		expect(wrapper.find('[data-side=a] .tk-stage').element.style.width).toBe('100%');
	});
	it('scrolls the other side to the same ratio while sync scroll is on', async () => {
		const wrapper = make();
		const frame = (side) => wrapper.find(`[data-side=${side}] .tk-frame`).element;
		for (const side of ['a', 'b']) {
			Object.defineProperties(frame(side), { scrollHeight: { value: side === 'a' ? 1100 : 2100 }, clientHeight: { value: 100 }, scrollWidth: { value: 100 }, clientWidth: { value: 100 } });
		}
		frame('a').scrollTop = 500;
		await wrapper.find('[data-side=a] .tk-frame').trigger('scroll');
		expect(frame('b').scrollTop).toBe(1000);
		await wrapper.find('[data-sync] input').setValue(false);
		frame('a').scrollTop = 0;
		await wrapper.find('[data-side=a] .tk-frame').trigger('scroll');
		expect(frame('b').scrollTop).toBe(1000);
	});
	it('toggles sync scroll with the key s while the focus is in the comparison (R10.31)', async () => {
		const wrapper = make();
		const box = () => wrapper.find('[data-sync] input').element.checked;
		expect(box()).toBe(true);
		await wrapper.find('[data-side=a] .tk-frame').trigger('keydown', { key: 's' });
		expect(box()).toBe(false);
		await wrapper.find('[data-sync] input').trigger('keydown', { key: 's' });
		expect(box()).toBe(false);
		await wrapper.find('[data-side=a] .tk-frame').trigger('keydown', { key: 's', ctrlKey: true });
		expect(box()).toBe(false);
		await wrapper.find('[data-side=b] .tk-frame').trigger('keydown', { key: 's' });
		expect(box()).toBe(true);
	});
	it('ignores the key s when the single-key shortcuts are off (WCAG 2.1.4)', async () => {
		const wrapper = mount(ScreenshotComparison, { props: { screenshot: shot(), source: SOURCE, item: 'Home', viewportId: 'desktop', sides: { a: 'A', b: 'B' }, modes: MODES }, global: { provide: { shortcuts: ref(false) } } });
		await wrapper.find('[data-side=a] .tk-frame').trigger('keydown', { key: 's' });
		expect(wrapper.find('[data-sync] input').element.checked).toBe(true);
		expect(wrapper.find('[data-sync] kbd').exists()).toBe(false);
		expect(wrapper.find('[data-sync] input').attributes('aria-keyshortcuts')).toBeUndefined();
	});
	it('never loads an image from another origin or outside the report folder (R10.6)', () => {
		const wrapper = make({ mode: 'difference', screenshot: { a: { src: 'https://example.com/a.png' }, b: { src: '../b.png' }, diff: { src: 'javascript:alert(1)' } } });
		expect(wrapper.findAll('img')).toHaveLength(0);
		expect(wrapper.text()).toContain('No image in this report.');
	});
});
