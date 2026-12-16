import { describe, expect, it } from 'vitest';
import { NAV_OF, NOTICES, buildRoute, parseRoute } from './route.js';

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
		expect(pick(parseRoute('#component/card'))).toEqual({ screen: 'component', id: 'card' });
		expect(pick(parseRoute('#page/%40project'))).toEqual({ screen: 'page', id: '@project' });
		expect(pick(parseRoute('#layer/fonts'))).toEqual({ screen: 'layer', id: 'fonts' });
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
		expect(parseRoute('#r-rep1/evidence/a/b/screenshot/f/extra')).toMatchObject({ screen: 'report', notice: NOTICES.parts });
		expect(parseRoute('#r-rep1/evidence/a/b/video')).toMatchObject({ screen: 'report', notice: NOTICES.artifact });
		expect(parseRoute('#r-rep1/evidence/%E0%A4%A')).toMatchObject({ screen: 'report', notice: NOTICES.unreadable });
		expect(parseRoute('#component/')).toMatchObject({ screen: 'tests', notice: NOTICES.item });
		expect(parseRoute('#page/a/b')).toMatchObject({ screen: 'tests', notice: NOTICES.item });
	});
	it('never takes a URL from the hash', () => {
		expect(parseRoute('#javascript:alert(1)')).toMatchObject({ screen: 'runs', notice: NOTICES.unknown });
		expect(parseRoute('#r-rep1/evidence/https%3A%2F%2Fexample.com')).toMatchObject({ screen: 'report', notice: NOTICES.url });
		expect(parseRoute('#r-rep1/evidence/a?mode=java%0Ascript%3Ax')).toMatchObject({ screen: 'report', notice: NOTICES.url });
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
		for (const hash of ['#runs', '#run/x', '#tests', '#component/a', '#live', '#r-rep1']) {
			expect(parseRoute(hash, adjacent)).toMatchObject({ screen: 'report', view: 'overview', notice: NOTICES.adjacent });
		}
		expect(parseRoute('#bogus', adjacent)).toMatchObject({ screen: 'report', notice: NOTICES.unknown });
	});
});

describe('buildRoute (R10.26)', () => {
	it('round-trips every form', () => {
		for (const hash of [
			'#runs', '#tests', '#live', '#run/run-1', '#component/card', '#page/%40project', '#layer/fonts',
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
});
