import { describe, expect, it } from 'vitest';
import { SORTS } from './component-model.js';
import { COMPONENT_SORTS, ITEM_TABS, NAV_OF, NOTICES, buildRoute, parseRoute } from './route.js';

const pick = (r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null));

describe('parseRoute: store viewer (R10.26)', () => {
	it('opens Runs for the empty hash and #runs', () => {
		expect(pick(parseRoute(''))).toEqual({ screen: 'runs' });
		expect(pick(parseRoute('#'))).toEqual({ screen: 'runs' });
		expect(pick(parseRoute('#runs'))).toEqual({ screen: 'runs' });
		expect(pick(parseRoute(undefined))).toEqual({ screen: 'runs' });
	});
	it('parses the new forms', () => {
		expect(pick(parseRoute('#run/run-2026_01'))).toEqual({ screen: 'run', runId: 'run-2026_01' });
		expect(pick(parseRoute('#tests'))).toEqual({ screen: 'tests' });
		expect(parseRoute('#tests/x')).toMatchObject({ screen: 'tests', notice: NOTICES.testsPart });
		expect(pick(parseRoute('#component/card'))).toEqual({ screen: 'component', id: 'card' });
		expect(pick(parseRoute('#page/%40project'))).toEqual({ screen: 'page', id: '@project' });
		expect(pick(parseRoute('#layer/contrast'))).toEqual({ screen: 'layer', id: 'contrast' });
		expect(pick(parseRoute('#layer/speed?page=home%20page'))).toEqual({ screen: 'layer', id: 'speed', page: 'home page' });
		expect(pick(parseRoute('#live'))).toEqual({ screen: 'live' });
		expect(pick(parseRoute('#live/home/a/b/desktop?layout=swap'))).toEqual({ screen: 'live' });
	});
	it('keeps the 1.x finding link', () => {
		expect(pick(parseRoute('#r-rep1'))).toEqual({ screen: 'report', reportId: 'rep1', view: 'overview' });
		expect(pick(parseRoute('#r-rep1/info'))).toEqual({ screen: 'report', reportId: 'rep1', view: 'info' });
		expect(pick(parseRoute('#r-rep1/findings'))).toEqual({ screen: 'report', reportId: 'rep1', view: 'findings' });
		expect(pick(parseRoute('#r-rep1/evidence/home/desktop/screenshot/f1?mode=slider'))).toEqual({
			screen: 'evidence', reportId: 'rep1', view: 'evidence', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', findingId: 'f1', mode: 'slider',
		});
		expect(pick(parseRoute('#r-rep1/evidence/home//html'))).toEqual({ screen: 'evidence', reportId: 'rep1', view: 'evidence', targetId: 'home', artifact: 'html' });
		// A mode applies only to a screenshot.
		expect(parseRoute('#r-rep1/evidence/home/desktop/html?mode=blink').mode).toBe(null);
	});
	it('opens Side by side with a notice for the 1.x overlay mode and an unknown mode', () => {
		expect(parseRoute('#r-rep1/evidence/home?mode=overlay')).toMatchObject({ screen: 'evidence', mode: 'side-by-side', notice: NOTICES.overlay });
		expect(parseRoute('#r-rep1/evidence/home?mode=x')).toMatchObject({ screen: 'evidence', mode: 'side-by-side', notice: NOTICES.mode });
	});
	it('opens the nearest valid level with a notice', () => {
		expect(parseRoute('#bogus')).toMatchObject({ screen: 'runs', notice: NOTICES.unknown });
		expect(parseRoute('#runs/x')).toMatchObject({ screen: 'runs', notice: NOTICES.unknown });
		expect(parseRoute('#r-bad.id')).toMatchObject({ screen: 'runs', notice: NOTICES.report });
		expect(parseRoute('#r-%E0%A4%A')).toMatchObject({ screen: 'runs', notice: NOTICES.report });
		expect(parseRoute('#run/../x')).toMatchObject({ screen: 'runs', notice: NOTICES.run });
		expect(parseRoute('#run')).toMatchObject({ screen: 'runs', notice: NOTICES.run });
		expect(parseRoute('#r-rep1/nope')).toMatchObject({ screen: 'report', reportId: 'rep1', view: 'overview', notice: NOTICES.view });
		expect(parseRoute('#r-rep1/evidence/a/b/screenshot/f/extra')).toMatchObject({ screen: 'evidence', targetId: 'a', viewportId: 'b', artifact: 'screenshot', findingId: 'f', notice: NOTICES.itemParts });
		expect(parseRoute('#r-rep1/findings/a/b/screenshot//extra')).toMatchObject({ screen: 'report', notice: NOTICES.parts });
		expect(parseRoute('#r-rep1/evidence/a/b/%ZZ')).toMatchObject({ screen: 'evidence', targetId: 'a', viewportId: 'b', artifact: null, notice: NOTICES.unreadable });
		expect(parseRoute('#r-rep1/evidence/a/b/screenshot/x%ZZ')).toMatchObject({ screen: 'evidence', artifact: 'screenshot', findingId: null, notice: NOTICES.unreadable });
		expect(parseRoute('#r-rep1/evidence/a/b/screenshot?mode=%ZZ')).toMatchObject({ screen: 'evidence', artifact: 'screenshot', mode: null, notice: NOTICES.unreadable });
		expect(parseRoute('#r-rep1/evidence/a/https%3A%2F%2Fx')).toMatchObject({ screen: 'evidence', targetId: 'a', viewportId: null, notice: NOTICES.url });
		// The item is the nearest valid level of a link that names one.
		expect(parseRoute('#r-rep1/evidence/a/b/video')).toMatchObject({ screen: 'evidence', targetId: 'a', viewportId: 'b', artifact: null, notice: NOTICES.evidenceType });
		expect(parseRoute('#r-rep1/evidence///video')).toMatchObject({ screen: 'report', notice: NOTICES.artifact });
		expect(parseRoute('#r-rep1/findings/a/b/video')).toMatchObject({ screen: 'report', notice: NOTICES.artifact });
		expect(parseRoute('#r-rep1/evidence/%E0%A4%A')).toMatchObject({ screen: 'report', notice: NOTICES.unreadable });
		// A bad query keeps the screen that the path names.
		expect(parseRoute('#r-rep1/exceptions?a=%ZZ')).toMatchObject({ screen: 'exceptions', notice: NOTICES.unreadable });
		expect(parseRoute('#r-rep1/evidence?mode=%ZZ')).toMatchObject({ screen: 'evidence', targetId: null, mode: null, notice: NOTICES.unreadable });
		expect(parseRoute('#r-rep1/info?a=https%3A%2F%2Fx')).toMatchObject({ screen: 'report', view: 'info', notice: NOTICES.url });
		expect(parseRoute('#component/')).toMatchObject({ screen: 'tests', notice: NOTICES.item });
		expect(parseRoute('#page/a/b')).toMatchObject({ screen: 'tests', notice: NOTICES.item });
	});
	it('decodes each part before use (R10.14)', () => {
		expect(pick(parseRoute('#%72uns'))).toEqual({ screen: 'runs' });
		expect(pick(parseRoute('#%74ests'))).toEqual({ screen: 'tests' });
		expect(parseRoute('#%E0%A4%A')).toMatchObject({ screen: 'runs', notice: NOTICES.unreadable });
	});
	it('checks the query of the new forms too (R10.26)', () => {
		expect(parseRoute('#tests?u=https://evil.example')).toMatchObject({ screen: 'tests', notice: NOTICES.url });
		expect(parseRoute('#runs?x=javascript:alert(1)')).toMatchObject({ screen: 'runs', notice: NOTICES.url });
		expect(parseRoute('#run/run-1?x=a:b')).toMatchObject({ screen: 'run', runId: 'run-1', notice: NOTICES.url });
		expect(parseRoute('#tests?%E0%A4%A')).toMatchObject({ screen: 'tests', notice: NOTICES.unreadable });
		expect(parseRoute('#page/home?x=1')).toMatchObject({ screen: 'page', id: 'home', notice: NOTICES.query });
	});
	it('never takes a URL from the hash', () => {
		expect(parseRoute('#javascript:alert(1)')).toMatchObject({ screen: 'runs', notice: NOTICES.unknown });
		expect(parseRoute('#r-rep1/evidence/https%3A%2F%2Fexample.com')).toMatchObject({ screen: 'report', notice: NOTICES.url });
		expect(parseRoute('#r-rep1/evidence/a?mode=java%0Ascript%3Ax')).toMatchObject({ screen: 'evidence', targetId: 'a', mode: null, notice: NOTICES.url });
		expect(parseRoute('#component/http%3A%2F%2Fexample.com')).toMatchObject({ screen: 'tests', notice: NOTICES.item });
		expect(parseRoute('#page/a%5Cb')).toMatchObject({ screen: 'tests', notice: NOTICES.item });
	});
	it('maps each screen to its navigation item', () => {
		for (const screen of ['runs', 'run', 'report', 'evidence']) expect(NAV_OF[screen]).toBe('runs');
		for (const screen of ['tests', 'component', 'page', 'layer']) expect(NAV_OF[screen]).toBe('tests');
		expect(NAV_OF.live).toBe('live');
	});
});

describe('parseRoute: adjacent report.json (R10.23)', () => {
	const adjacent = { adjacent: true };
	it('opens the report and keeps the 1.x form without the report part', () => {
		expect(pick(parseRoute('', adjacent))).toEqual({ screen: 'report', view: 'overview' });
		expect(pick(parseRoute('#evidence/home/desktop', adjacent))).toEqual({ screen: 'evidence', view: 'evidence', targetId: 'home', viewportId: 'desktop' });
		expect(pick(parseRoute('#info', adjacent))).toEqual({ screen: 'report', view: 'info' });
	});
	it('gives a notice for a store form', () => {
		for (const hash of ['#runs', '#run/x', '#tests', '#r-rep1']) {
			expect(parseRoute(hash, adjacent)).toMatchObject({ screen: 'report', view: 'overview', notice: NOTICES.adjacent });
		}
		expect(parseRoute('#bogus', adjacent)).toMatchObject({ screen: 'report', notice: NOTICES.unknownReport });
		expect(parseRoute('#?x=1', adjacent)).toMatchObject({ screen: 'report', notice: NOTICES.unknownReport });
	});
	it('opens a component and a page of the report (R10.60)', () => {
		expect(pick(parseRoute('#component/card', adjacent))).toEqual({ screen: 'component', id: 'card' });
		expect(pick(parseRoute('#page/home', adjacent))).toEqual({ screen: 'page', id: 'home' });
		expect(buildRoute({ screen: 'component', id: 'card' }, adjacent)).toBe('#component/card');
		expect(buildRoute({ screen: 'page', id: 'home' }, adjacent)).toBe('#page/home');
		expect(parseRoute('#component/', adjacent)).toMatchObject({ screen: 'report', view: 'overview', notice: NOTICES.itemReport });
	});
	it('opens Live in every viewer (R10.14, R10.17)', () => {
		expect(pick(parseRoute('#live', adjacent))).toEqual({ screen: 'live' });
		expect(pick(parseRoute('#live/home/a/b/desktop', adjacent))).toEqual({ screen: 'live' });
		expect(buildRoute({ screen: 'live' }, adjacent)).toBe('#live');
	});
});

describe('#layer (R10.85, R10.67)', () => {
	it('opens Tests, or the report, with a notice for an unknown layer', () => {
		for (const hash of ['#layer/fonts', '#layer', '#layer/contrast/home', '#layer/%E0%A4%A', '#layer/__proto__']) {
			expect(pick(parseRoute(hash)), hash).toEqual({ screen: 'tests', notice: NOTICES.layer });
			expect(pick(parseRoute(hash, { adjacent: true })), hash).toEqual({ screen: 'report', view: 'overview', notice: NOTICES.layerReport });
		}
	});
	it('opens next to an adjacent report', () => {
		expect(pick(parseRoute('#layer/speed?page=home', { adjacent: true }))).toEqual({ screen: 'layer', id: 'speed', page: 'home' });
		expect(buildRoute({ screen: 'layer', id: 'speed', page: 'home' }, { adjacent: true })).toBe('#layer/speed?page=home');
	});
	it('drops a query part that fails its rule, with a notice, and keeps the layer', () => {
		for (const [query, notice] of [['page=https%3A%2F%2Fx', NOTICES.url], ['page=%E0%A4%A', NOTICES.unreadable], ['filter=all', NOTICES.query], [`page=${'x'.repeat(161)}`, NOTICES.unreadable]]) {
			expect(pick(parseRoute(`#layer/health?${query}`)), query).toEqual({ screen: 'layer', id: 'health', notice });
		}
		expect(pick(parseRoute('#layer/health?page='))).toEqual({ screen: 'layer', id: 'health' });
	});
	it('builds no link for an unknown layer or a page that is a URL', () => {
		expect(buildRoute({ screen: 'layer', id: 'fonts' })).toBe(null);
		expect(buildRoute({ screen: 'layer', id: 'speed', page: 'https://x' })).toBe(null);
		expect(buildRoute({ screen: 'layer', id: 'speed', page: '' })).toBe(null);
	});
});

describe('the view state of Component and Page (R10.64, R10.65)', () => {
	const adjacent = { adjacent: true };
	it('round-trips each tab and sort, and leaves the default out', () => {
		for (const [screen, tabs] of Object.entries(ITEM_TABS)) for (const options of [undefined, adjacent]) for (const tab of tabs) {
			const hash = tab === tabs[0] ? `#${screen}/card` : `#${screen}/card?tab=${tab}`;
			expect(buildRoute({ screen, id: 'card', tab }, options)).toBe(hash);
			expect(pick(parseRoute(`#${screen}/card?tab=${tab}`, options)), tab).toEqual(tab === tabs[0] ? { screen, id: 'card' } : { screen, id: 'card', tab });
		}
		expect(COMPONENT_SORTS).toEqual(SORTS.map(([key]) => key));
		expect(pick(parseRoute('#component/%40a?sort=unstable&tab=tests'))).toEqual({ screen: 'component', id: '@a', tab: 'tests', sort: 'unstable' });
		expect(buildRoute(parseRoute('#component/%40a?sort=unstable&tab=tests'))).toBe('#component/%40a?tab=tests&sort=unstable');
	});
	it('drops a part that fails its rule, with a notice, and keeps the item and the rest', () => {
		for (const [query, notice] of [['tab=structure', NOTICES.tab], ['tab=constructor', NOTICES.tab], ['sort=name', NOTICES.sort], ['sort=', NOTICES.sort], ['mode=blink', NOTICES.query], ['__proto__=x', NOTICES.query], ['x=https%3A%2F%2Fx', NOTICES.url], ['x=%E0%A4%A', NOTICES.unreadable]]) {
			expect(pick(parseRoute(`#component/card?tab=where&${query}`)), query).toEqual({ screen: 'component', id: 'card', tab: 'where', notice });
		}
		// A key that comes twice: the last valid value counts, and the notice is true in both orders.
		for (const query of ['tab=where&tab=structure', 'tab=structure&tab=where']) expect(pick(parseRoute(`#component/card?${query}`)), query).toEqual({ screen: 'component', id: 'card', tab: 'where', notice: NOTICES.tab });
		for (const query of ['sort=unstable&sort=x', 'sort=x&sort=unstable']) expect(pick(parseRoute(`#component/card?${query}`)), query).toEqual({ screen: 'component', id: 'card', sort: 'unstable', notice: NOTICES.sort });
		expect([NOTICES.tab, NOTICES.sort]).toEqual(['The link names an unknown tab. It is not used.', 'The link names an unknown sort. It is not used.']);
		expect(pick(parseRoute('#page/home?tab='))).toEqual({ screen: 'page', id: 'home', notice: NOTICES.tab });
		expect(pick(parseRoute('#page/home?tab=tests&sort=unstable'))).toEqual({ screen: 'page', id: 'home', tab: 'tests', notice: NOTICES.query });
		expect(pick(parseRoute('#component/card?tab=tests&sort=unstable', adjacent))).toEqual({ screen: 'component', id: 'card', tab: 'tests', notice: NOTICES.query });
	});
	it('builds no link for an unknown tab or sort', () => {
		expect(buildRoute({ screen: 'component', id: 'card', tab: 'history' })).toBe(null);
		expect(buildRoute({ screen: 'component', id: 'card', sort: 'name' })).toBe(null);
		expect(buildRoute({ screen: 'page', id: 'https://x', tab: 'tests' })).toBe(null);
	});
});

describe('a 1.x link of Findings (R10.26, R10.50)', () => {
	it('opens the evidence of the finding that it names', () => {
		expect(parseRoute('#r-rep1/findings////f1')).toMatchObject({ screen: 'evidence', view: 'evidence', reportId: 'rep1', targetId: null, artifact: null, findingId: 'f1', notice: null });
		expect(parseRoute('#findings/a/b/screenshot/f1?mode=blink', { adjacent: true })).toMatchObject({ screen: 'evidence', targetId: 'a', viewportId: 'b', artifact: 'screenshot', findingId: 'f1', mode: 'blink', notice: null });
		expect(parseRoute('#r-rep1/findings/a/b/screenshot/f/extra')).toMatchObject({ screen: 'evidence', findingId: 'f', notice: NOTICES.itemParts });
	});
	it('opens the Finished run without a finding, or with a bad one', () => {
		expect(parseRoute('#r-rep1/findings/a/b')).toMatchObject({ screen: 'report', view: 'findings', notice: null });
		expect(parseRoute('#r-rep1/findings////%ZZ')).toMatchObject({ screen: 'report', notice: NOTICES.unreadable });
		expect(parseRoute('#r-rep1/findings/%ZZ///f1')).toMatchObject({ screen: 'report', notice: NOTICES.unreadable });
	});
});

describe('buildRoute (R10.26)', () => {
	it('round-trips every form', () => {
		for (const hash of [
			'#runs', '#tests', '#live', '#run/run-1', '#component/card', '#page/%40project', '#layer/contrast', '#layer/health?page=home%20page',
			'#r-rep1', '#r-rep1/info', '#r-rep1/findings', '#r-rep1/evidence/home/desktop/screenshot/f1?mode=blink',
			'#r-rep1/evidence/home//html', '#r-rep1/evidence/a%20b',
		]) {
			expect(buildRoute(parseRoute(hash))).toBe(hash);
		}
		expect(buildRoute(parseRoute('#evidence/home', { adjacent: true }), { adjacent: true })).toBe('#evidence/home');
		expect(buildRoute(parseRoute('', { adjacent: true }), { adjacent: true })).toBe('');
	});
	it('refuses a route that cannot form a valid link', () => {
		expect(buildRoute({ screen: 'run', runId: '../x' })).toBe(null);
		expect(buildRoute({ screen: 'report', reportId: 'a.b' })).toBe(null);
		expect(buildRoute({ screen: 'component', id: 'https://example.com' })).toBe(null);
		expect(buildRoute({ screen: 'page', id: '' })).toBe(null);
		expect(buildRoute({ screen: 'evidence', reportId: 'r', artifact: 'video' })).toBe(null);
		expect(buildRoute({ screen: 'evidence', reportId: 'r', mode: 'overlay' })).toBe(null);
		expect(buildRoute({ screen: 'evidence', reportId: 'r', targetId: '\uD800' })).toBe(null);
		expect(buildRoute({ screen: 'runs' }, { adjacent: true })).toBe(null);
		expect(buildRoute({ screen: 'nope' })).toBe(null);
		expect(buildRoute(null)).toBe(null);
	});
	it('reads and builds the form of Exceptions (R10.44)', () => {
		expect(parseRoute('#r-rep1/exceptions')).toMatchObject({ screen: 'exceptions', reportId: 'rep1', notice: null });
		expect(parseRoute('#exceptions', { adjacent: true })).toMatchObject({ screen: 'exceptions', reportId: null, notice: null });
		expect(parseRoute('#r-rep1/exceptions/home')).toMatchObject({ screen: 'exceptions', notice: NOTICES.query });
		expect(parseRoute('#r-rep1/exceptions?mode=slider')).toMatchObject({ screen: 'exceptions', notice: NOTICES.query });
		expect(parseRoute('#exceptions')).toMatchObject({ screen: 'runs', notice: NOTICES.unknown });
		expect(buildRoute({ screen: 'exceptions', reportId: 'rep1' })).toBe('#r-rep1/exceptions');
		expect(buildRoute({ screen: 'exceptions' }, { adjacent: true })).toBe('#exceptions');
		expect(buildRoute({ screen: 'exceptions', reportId: 'a.b' })).toBe(null);
		expect(buildRoute({ screen: 'report', reportId: 'rep1', view: 'exceptions' })).toBe(null);
	});
	describe('#tests query (R10.63)', () => {
		it('reads filter, viewport and search, and builds them back', () => {
			const r = parseRoute('#tests?filter=differences&viewport=mobile&q=hero%20card');
			expect([r.filter, r.viewport, r.q, r.notice]).toEqual(['differences', 'mobile', 'hero card', null]);
			expect(buildRoute(r)).toBe('#tests?filter=differences&viewport=mobile&q=hero%20card');
			expect(buildRoute({ screen: 'tests', filter: 'all' })).toBe('#tests');
		});
		it('drops a value that fails its rule, with a notice', () => {
			expect(parseRoute('#tests?filter=bogus')).toMatchObject({ filter: null, notice: NOTICES.filter });
			expect(parseRoute('#tests?q=a%07b')).toMatchObject({ q: null, notice: NOTICES.search });
			expect(parseRoute('#tests?q=https://evil.example')).toMatchObject({ q: null, notice: NOTICES.url });
			expect(parseRoute('#tests?other=1')).toMatchObject({ notice: NOTICES.query });
			expect(parseRoute(`#tests?q=${'x'.repeat(150)}`).q.length).toBe(100);
		});
	});
});
