import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import IndexView from './IndexView.vue';
import { parseIndex } from '../state/index-list.js';

const hostile = '<img src=x onerror=alert(1)>';
const hash = (c) => 'sha256:' + c.repeat(64);
const summary = (extra = {}) => ({ unexplained: 0, explained: 0, match: 0, oracle: 0, unclassified: 0, incomplete: 0, ...extra });
const report = (id, createdAt, extra = {}) => ({ id, kind: 'update', createdAt, settingsHash: hash('a'), path: `reports/${id}/report.json`, targets: 3, viewports: 2, summary: summary({ match: 3 }), ...extra });
const index = parseIndex({
	schemaVersion: 1,
	reports: [
		report('example-c', '2026-10-03T09:00:00.000Z', { kind: hostile, settingsHash: hash('b'), summary: summary({ match: 2, unexplained: 1, incomplete: 1 }) }),
		report('example-b', '2026-10-02T09:00:00.000Z', { path: null }),
		report('example-a', '2026-10-01T09:00:00.000Z'),
		report('example-old', null, { targets: null, viewports: null, summary: null }),
		{ id: hostile, kind: 'adhoc', path: null },
	],
	runs: [{ id: 'example-run', createdAt: null, settingsHash: null, path: null }],
});

describe('Home focus', () => {
	it('makes the heading focusable by script only and focuses it on request', () => {
		const view = mount(IndexView, { props: { index }, attachTo: document.body });
		const heading = view.find('h1');
		expect(heading.attributes('tabindex')).toBe('-1');
		view.vm.focus();
		expect(document.activeElement).toBe(heading.element);
		view.unmount();
	});
});

describe('Home', () => {
	it('renders hostile strings as text and counts entries with an invalid id', () => {
		const view = mount(IndexView, { props: { index } });
		expect(view.find('img').exists()).toBe(false);
		expect(view.text()).toContain('Not listed because of an invalid id: 1.');
		// The hostile kind is not a pair kind, so the row does not show it at all.
		expect(view.html()).not.toContain('onerror');
	});
	it('opens with the latest comparison: verdict in words, counts, incomplete as a state', async () => {
		const view = mount(IndexView, { props: { index } });
		const card = view.find('.latest-card');
		expect(card.text()).toContain('1 page differs without an explanation. 1 page is incomplete.');
		expect(card.find('time').attributes('title')).toBe('2026-10-03T09:00:00.000Z');
		const counts = card.findAll('.verdict-count').map((item) => [item.attributes('data-verdict'), item.text()]);
		expect(counts).toEqual([['match', '2match'], ['zero', '0explained'], ['unexplained', '1unexplained'], ['incomplete', '1incomplete (state)']]);
		const button = card.find('a.button-primary');
		expect(button.attributes('href')).toBe('#r-example-c');
		await button.trigger('click');
		expect(view.emitted('open')).toEqual([['example-c']]);
	});
	it('shows one dot per comparison, oldest first, and marks an unavailable one', () => {
		const view = mount(IndexView, { props: { index } });
		const dots = view.findAll('.strip-dots li').map((item) => item.text());
		expect(dots).toHaveLength(4);
		expect(dots[0]).toContain('not measured');
		// An unavailable comparison keeps its class word; availability is extra text.
		expect(dots[2]).toContain('match');
		expect(dots[2]).toContain('unavailable');
		expect(dots[3]).toContain('unexplained');
	});
	it('opens a comparison from its history dot, and keeps an unavailable dot as text (#391)', async () => {
		const view = mount(IndexView, { props: { index } });
		const items = view.findAll('.strip-dots li .strip-item');
		expect(items.map((item) => item.element.tagName)).toEqual(['A', 'A', 'SPAN', 'A']);
		expect(items[1].attributes('href')).toBe('#r-example-a');
		expect(items[3].attributes('href')).toBe('#r-example-c');
		expect(items[2].attributes('href')).toBeUndefined();
		// The ISO time is the title of the link itself, so two dots in one minute differ (DESIGN.md: the ISO time stays in a title).
		expect(items[3].attributes('title')).toBe('2026-10-03T09:00:00.000Z');
		await items[3].trigger('click');
		expect(view.emitted('open')).toEqual([['example-c']]);
		// A modified click keeps the browser default (a new tab), so the view emits nothing.
		await items[1].trigger('click', { metaKey: true });
		expect(view.emitted('open')).toEqual([['example-c']]);
	});
	it('groups rows by day and shows the change within one scope, the incomplete state and a new settings hash', () => {
		const view = mount(IndexView, { props: { index } });
		const groups = view.findAll('.home-day');
		expect(groups).toHaveLength(4);
		expect(groups[3].find('h2').text()).toBe('Time unknown');
		const first = groups[0].find('.comparison-row');
		expect(first.element.tagName).toBe('A');
		expect(first.text()).toContain('unexplained');
		expect(first.text()).toContain('1 incomplete');
		expect(first.text()).toContain('3 pages, 2 viewports');
		// example-c has another kind than example-b, so it is another scope and shows no change (#349 item 2).
		expect(first.text()).not.toContain('−1 match');
		expect(first.text()).not.toContain('Same counts');
		// example-b and example-a share kind and counts, so example-b shows its change.
		expect(groups[1].text()).toContain('Same counts as before');
		expect(first.text()).toContain('settings changed: ' + hash('b').slice(0, 19));
		expect(first.find('.row-id').attributes('title')).toBe('example-c');
		// A kind outside the pair kinds of section 3 (here a hostile string) is not shown.
		expect(first.find('.row-id').text()).toBe('example-c');
		expect(groups[1].find('.row-id').text()).toBe('update example-b');
	});
	it('shows an unavailable comparison with its summary, not as a link', async () => {
		const view = mount(IndexView, { props: { index } });
		const row = view.findAll('.home-day')[1].find('.comparison-row');
		expect(row.element.tagName).toBe('DIV');
		expect(row.attributes('aria-disabled')).toBe('true');
		expect(row.text()).toContain('match');
		expect(row.text()).toContain('unavailable');
		await row.trigger('click');
		expect(view.emitted('open')).toBeUndefined();
	});
	it('shows unknown values as unknown, never as 0', () => {
		const view = mount(IndexView, { props: { index } });
		const row = view.findAll('.home-day')[3].find('.comparison-row');
		expect(row.text()).toContain('not measured');
		expect(row.text()).toContain('pages unknown');
		expect(row.text()).not.toContain('0 pages');
	});
	it('lists stored runs in a closed disclosure', () => {
		const view = mount(IndexView, { props: { index } });
		const runs = view.find('details.home-runs');
		expect(runs.attributes('open')).toBeUndefined();
		expect(runs.text()).toContain('Stored runs (1)');
	});
	it('keeps a modified click for the browser, so the report can open in a new tab', async () => {
		const view = mount(IndexView, { props: { index } });
		await view.find('a.button-primary').trigger('click', { ctrlKey: true });
		expect(view.emitted('open')).toBeUndefined();
	});
	it('says so when the latest comparison is unavailable or has no summary', () => {
		const only = (extra) => parseIndex({ schemaVersion: 1, reports: [{ id: 'example-z', kind: null, createdAt: null, settingsHash: null, path: 'reports/example-z/report.json', targets: null, summary: null, ...extra }], runs: [] });
		const missing = mount(IndexView, { props: { index: only({ path: null }) } }).find('.latest-card');
		expect(missing.text()).toContain('Unavailable');
		expect(missing.find('a').exists()).toBe(false);
		const unknown = mount(IndexView, { props: { index: only({}) } }).find('.latest-card');
		expect(unknown.text()).toContain('Not measured');
		expect(unknown.text()).toContain('No counts');
	});
	it('says so when the index lists no comparisons', () => {
		const view = mount(IndexView, { props: { index: parseIndex({ schemaVersion: 1, reports: [], runs: [] }) } });
		expect(view.text()).toContain('The index lists no comparisons.');
	});
});

describe('Home thumbnails and names (#391, #474 point 7)', () => {
	const preview = { targetId: 'home', viewportId: 'mobile', ratio: 0.29, src: 'diff/home/mobile.png' };
	const withPreview = parseIndex({
		schemaVersion: 1,
		reports: [
			report('example-new', '2026-10-03T09:00:00.000Z', { title: 'reference → styleguide', preview, summary: summary({ match: 2, unexplained: 1 }) }),
			report('example-gone', '2026-10-02T09:00:00.000Z', { path: null, title: hostile, preview }),
			report('example-plain', '2026-10-01T09:00:00.000Z'),
		],
		runs: [],
	});
	it('names each row by its title and shows the difference image of its worst cell', () => {
		const view = mount(IndexView, { props: { index: withPreview } });
		const rows = view.findAll('.comparison-row');
		expect(rows[0].find('.row-name').text()).toBe('reference → styleguide');
		const img = rows[0].find('.row-thumb img');
		expect(new URL(img.attributes('src')).pathname).toMatch(/\/reports\/example-new\/diff\/home\/mobile\.png$/);
		expect(img.attributes('alt')).toBe('Difference of home at mobile');
		expect(rows[0].find('.row-thumb').text()).toBe('0.29%');
		// Without a focus point the image starts at the top left.
		expect(img.element.style.objectPosition).toBe('0% 0%');
		// An unavailable report shows its name as text and no image.
		expect(rows[1].find('.row-name').text()).toBe(hostile);
		expect(rows[1].find('img').exists()).toBe(false);
		expect(rows[2].find('.row-name').exists()).toBe(false);
		expect(rows[2].find('img').exists()).toBe(false);
		expect(view.findAll('img').every((node) => node.attributes('onerror') === undefined)).toBe(true);
	});
	it('places the thumbnail on its focus point, the largest change (R10.13)', () => {
		const focused = parseIndex({ schemaVersion: 1, reports: [report('example-new', '2026-10-03T09:00:00.000Z', { preview: { ...preview, focus: { x: 40, y: 72 } }, summary: summary({ unexplained: 1 }) })], runs: [] });
		const view = mount(IndexView, { props: { index: focused } });
		expect(view.find('.row-thumb img').element.style.objectPosition).toBe('40% 72%');
		expect(view.find('.latest-card img').element.style.objectPosition).toBe('40% 72%');
	});
	it('shows the name and thumbnail on the latest card, and drops an image that fails to load', async () => {
		const view = mount(IndexView, { props: { index: withPreview } });
		const card = view.find('.latest-card');
		expect(card.find('.latest-name').text()).toBe('reference → styleguide');
		expect(card.find('figcaption').text()).toBe('home · mobile · 0.29%');
		expect(card.find('img').classes()).not.toContain('loaded');
		await card.find('img').trigger('load');
		expect(view.find('.latest-card img').classes()).toContain('loaded');
		await view.find('.latest-card img').trigger('error');
		expect(view.find('.latest-card img').exists()).toBe(false);
		expect(view.findAll('.comparison-row')[0].find('img').exists()).toBe(false);
	});
});
