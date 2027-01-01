import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import TimeChart from '../components/TimeChart.vue';
import { componentView, evidenceHref, timeChart } from './component-model.js';
import { ADJACENT, timeText } from './tests-model.js';

const ID = (n) => `2026-12-18T10-00-${String(n).padStart(2, '0')}-000Z-1-abcdef0`;
const complete = { state: 'complete' };
const row = (id, artifacts, ms = 1000, components) => ({ id, artifacts, durations: { a: ms, b: ms }, ...(components ? { components } : {}) });
const card = (artifacts = { screenshot: complete }) => ({ id: 'card', kind: 'component', title: 'Card', viewports: [row('desktop', artifacts), row('mobile', artifacts)] });
const wide = { id: 'card--wide', kind: 'component', title: 'Card wide', viewports: [row('desktop', { screenshot: complete })] };
const map = (items) => ({ state: 'complete', items: items.map((id) => ({ id, count: 2 })) });
const home = (components) => ({ id: 'home', kind: 'page', title: 'Home', viewports: [row('desktop', { screenshot: complete }, 1000, components)] });
function report({ entries = [card(), home()], findings = [], checks = {} } = {}) {
	return {
		schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' },
		runs: [{ id: 'a', side: 'local' }, { id: 'b', side: 'stage' }],
		meta: { generated: '2026-12-18T10:00:00.000Z', viewports: [{ id: 'desktop' }, { id: 'mobile' }] },
		entries, findings, causes: [], checks,
	};
}
const finding = (targetId, viewportId, artifact, checkId = artifact) => ({ id: `${targetId}-${viewportId}-${checkId}`, targetId, viewportId, artifact, checkId });
const item = (n, value) => ({ reportId: ID(n), report: value });


describe('an adjacent report (R10.60)', () => {
	it('has no median, and links in the adjacent form', () => {
		expect(timeText({ ms: 1200, median: null, medianOf: 0, change: null }, { adjacent: true })).toMatch(/ · the median needs the store of the project$/);
		expect(evidenceHref(ADJACENT, { id: 'card', viewports: [{ id: 'desktop' }] })).toBe('#evidence/card/desktop');
	});
});

describe('Component model (R10.64, R10.66, R10.67)', () => {
	it('returns null without a report and missing for an id the last finished run does not hold', () => {
		expect(componentView([{ reportId: ID(1), gap: true }], 'card')).toBeNull();
		expect(componentView([item(1, report())], 'nav')).toEqual({ missing: true, reportId: ID(1) });
		// R11.30: an id that is not a safe ID is missing, as `tests --component` refuses it.
		const long = { ...card(), id: 'c'.repeat(70) };
		expect(componentView([item(1, report({ entries: [long] }))], long.id).missing).toBe(true);
	});
	it('opens a component that only the map of the run lists, with no target (R10.64)', () => {
		const view = componentView([item(1, report({ entries: [home({ a: map(['nav']), b: map(['nav']) })] }))], 'nav');
		expect(view.targets).toEqual([]);
		expect(view.where.map((side) => [side.key, side.targets, side.used[0].href])).toEqual([['a', 1, '#page/home'], ['b', 1, '#page/home']]);
	});
	it('gives each target its class, its link, its time and a run strip with links (R10.64 item 1, R10.66)', () => {
		const history = [
			item(4, report({ entries: [card(), wide], findings: [finding('card', 'mobile', 'screenshot')] })),
			{ reportId: ID(3), gap: true },
			item(2, report({ entries: [home()] })),
			item(1, report({ entries: [card(), wide] })),
		];
		const view = componentView(history, 'card');
		expect(view.targets.map((target) => [target.targetId, target.byPrefix, target.view.word, target.href])).toEqual([
			['card', false, 'unexplained', `#r-${ID(4)}/evidence/card/desktop`],
			['card--wide', true, 'match', `#r-${ID(4)}/evidence/card--wide/desktop`],
		]);
		const strip = view.targets[0].strip;
		expect(strip.marks.map((mark) => [mark.mark, mark.href])).toEqual([
			['class', `#r-${ID(1)}/evidence/card/desktop`], ['absent', null], ['gap', null], ['class', `#r-${ID(4)}/evidence/card/desktop`],
		]);
		expect(strip.sentence).toBe('match × 1, then not in this run × 1, then not read × 1, then unexplained in this run (last mark)');
		expect(view.targets[0].timeText).toBe('2.0 s · no median yet (0 runs)');
	});
	it('lists the tests with what they check, where they run, the last result and a strip, and sorts by least stable (R10.64 item 2)', () => {
		const artifacts = { screenshot: complete, content: { state: 'complete', result: { checks: 1 }, scope: { checks: ['lang'] } }, behavior: { state: 'complete', scope: { checks: ['behavior.card'] } } };
		const checks = { lang: { basis: 'absolute', layer: 'package', title: 'Declared page language' }, 'behavior.card': { basis: 'relative', layer: 'component', title: 'Card opens' } };
		const history = [
			item(3, report({ entries: [card(artifacts)], findings: [finding('card', 'desktop', 'content', 'text-difference')], checks })),
			item(2, report({ entries: [card(artifacts)], checks })),
			item(1, report({ entries: [card(artifacts)], findings: [finding('card', 'desktop', 'content', 'text-difference')], checks })),
		];
		const view = componentView(history, 'card');
		expect(view.tests.map((row) => [row.id, row.label, row.checks.join(), row.viewports.join(), row.view.word])).toEqual([
			['screenshot', 'Visual', '', 'desktop,mobile', 'match'],
			['content', 'Content', 'Declared page language', 'desktop,mobile', 'unexplained'],
			['behavior', 'Behavior', '', 'desktop,mobile', 'match'],
			['behavior.card', 'Behavior contract card', 'Card opens', 'desktop,mobile', 'match'],
		]);
		expect(view.tests[1].strip.marks[0].href).toBe(`#r-${ID(1)}/evidence/card/desktop/content`);
		expect(componentView(history, 'card', { sort: 'unstable' }).tests[0].id).toBe('content');
		expect(view.setUp).toMatchObject({ artifacts: ['screenshot', 'content', 'behavior'], checks: ['lang', 'text-difference'], contracts: ['card'], labels: ['Visual', 'Content', 'Behavior'] });
	});
	it('opens a map-only id of the R6.51 form and never says "not used" for an unmeasured side (R6.52)', () => {
		const failed = { state: 'failed', items: [] };
		const view = componentView([item(1, report({ entries: [home({ a: failed, b: map(['_x']) })] }))], '_x');
		expect(view.where.find((side) => side.key === 'a')).toMatchObject({ targets: 0, used: [], unmeasured: [{ targetId: 'home', state: 'failed' }] });
	});
	it('counts only page cells for "at least" and "not measured", and lists every target that is not measured (R10.64 item 3)', () => {
		const failed = { state: 'failed', items: [] };
		const styleguide = { ...card(), viewports: [row('desktop', { screenshot: complete }, 1000, { a: failed, b: failed })] };
		const view = componentView([item(1, report({ entries: [styleguide, home({ a: map(['card']), b: failed })] }))], 'card');
		const [a, b] = view.where;
		expect(a).toMatchObject({ targets: 1, pagesMeasured: 1, pagesUnmeasured: 0, unmeasured: [{ targetId: 'card' }] });
		expect(b).toMatchObject({ targets: 0, pagesMeasured: 0, pagesUnmeasured: 1 });
	});
	it('says that a report has no component map (R10.64 item 3)', () => {
		expect(componentView([item(1, report())], 'card').where).toBeNull();
	});
});

describe('time chart (R10.62, DESIGN.md "Time chart")', () => {
	const at = (reportId, ms, { hash = 'h', id = 'home' } = {}) => ({ reportId, report: { pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, runs: [{ id: 'b', side: 'local', settingsHash: hash }], meta: { viewports: [{ id: 'desktop' }] },
		entries: [{ id, viewports: [{ id: 'desktop', artifacts: {}, durations: { a: 1, b: ms } }] }] } });
	const texts = (chart) => mount(TimeChart, { props: { chart, timeOf: (id) => id } });
	it('marks the run where the row became slower than usual, oldest at the left', () => {
		const chart = timeChart([at('r6', 4000), at('r5', 4000), at('r4', 1000), at('r3', 1000), at('r2', 1000)], 0, 'home');
		expect(chart.points.map((p) => [p.reportId, p.share, p.changed])).toEqual([['r2', 25, false], ['r3', 25, false], ['r4', 25, false], ['r5', 100, true], ['r6', 100, false]]);
		const wrapper = texts(chart);
		expect(wrapper.find('[data-chart-sentence]').text()).toBe('Run r5 took 4.0 s against a median of 1.0 s, slower than usual (marked). The steps are not in the report.');
		expect(wrapper.findAll('[data-changed]')).toHaveLength(1);
		expect(wrapper.find('[data-changed]').text()).toBe('Run r5: 4.0 s, slower than usual from this run');
		expect(wrapper.find('[data-chart-scale]').text()).toBe('Time of the last 5 runs, oldest first. The first time is 1.0 s, the last 4.0 s, the tallest bar 4.0 s.');
	});
	it('shows a gap for each run without a time that compares, never 0 (principle 1, R6.10)', () => {
		const chart = timeChart([at('r5', 1000), at('r4', 900, { hash: 'other' }), at('r3', null), { reportId: 'r2', gap: true }, at('r1', 1000, { id: 'about' })], 0, 'home');
		expect(chart.points.map((p) => p.state)).toEqual(['absent', 'gap', 'unmeasured', 'other', 'time']);
		expect(chart.points.slice(0, 4).every((p) => p.ms === null)).toBe(true);
		const wrapper = texts(chart);
		expect(wrapper.find('[data-chart-sentence]').text()).toBe('No run has a median yet, so no change is marked. The steps are not in the report.');
		expect(wrapper.find('[data-chart-scale]').text()).toContain('A dashed place is a run without a time');
		expect(texts(timeChart([at('r1', null)], 0, 'home')).text()).toBe('No run of the history has a time for it. The steps are not in the report.');
	});
	it('says that no run became slower', () => {
		expect(texts(timeChart(['r4', 'r3', 'r2', 'r1'].map((id) => at(id, 1000)), 0, 'home')).find('[data-chart-sentence]').text()).toBe('No run became slower than usual. The steps are not in the report.');
	});
});
