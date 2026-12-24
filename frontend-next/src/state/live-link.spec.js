import { describe, expect, it } from 'vitest';
import { liveLinkOf, WINDOW_MARGIN, frameHeight, SYNC_HOLD_MS, SYNC_MAX_MS, SYNC_SETTLE_MS, buildLiveHash, syncSettle, syncStep, frameSource, isLiveHash, measureCommand, parseLiveHash, readLiveIndex, resolveLive, scaleFactor, targetsFor, validRatio } from './live-link.js';

const raw = {
	sides: [{ id: 'local', origin: 'http://127.0.0.1:4101' }, { id: 'production', origin: 'http://127.0.0.1:4102' }, { id: 'staging', origin: 'http://127.0.0.1:4103' }],
	targets: [{ id: 'home', paths: { local: '/', production: '/', staging: '/' } }, { id: 'old', paths: { local: '/old', production: null, staging: '/old' } }],
	viewports: [{ id: 'desktop', width: 1440, height: 900 }, { id: 'phone', width: 390, height: 844 }],
};
const index = readLiveIndex(raw);

describe('the Live hash (R10.14, R10.17 item 5)', () => {
	it('matches #live, #live/ and #live? only', () => {
		for (const hash of ['#live', '#live/', '#live?layout=swap', '#live/home/a/b/desktop']) expect(isLiveHash(hash)).toBe(true);
		for (const hash of ['#lively', '#r-live', '', '#overview', 'live']) expect(isLiveHash(hash)).toBe(false);
	});
	it('parses, resolves and builds the same state', () => {
		const state = { targetId: 'old', sideA: 'local', sideB: 'staging', viewportId: 'phone', layout: 'side-by-side', zoom: '75', show: 'b', sync: 'off', height: 'window' };
		const hash = buildLiveHash(state);
		expect(hash).toBe('#live/old/local/staging/phone?layout=side-by-side&zoom=75&show=b&sync=off&height=window');
		expect(resolveLive(parseLiveHash(hash), index)).toEqual({ ...state, notice: null });
	});
	it('fills an omitted part with the first valid value; side B is the first side that is not A', () => {
		expect(resolveLive(parseLiveHash('#live'), index)).toEqual({ targetId: 'home', sideA: 'local', sideB: 'production', viewportId: 'desktop', layout: 'swap', zoom: 'fit', show: 'a', sync: 'on', height: 'viewport', notice: null });
		expect(resolveLive(parseLiveHash('#live//production'), index).sideB).toBe('local');
		// #468: a link from before the sync key opens with sync on and no notice.
		expect(resolveLive(parseLiveHash('#live/home/local/production/desktop?layout=side-by-side&zoom=fit&show=a'), index)).toMatchObject({ sync: 'on', height: 'viewport', notice: null });
		expect(buildLiveHash({ targetId: 'home', sideA: 'local', sideB: 'production', viewportId: 'desktop', layout: 'swap', zoom: 'fit', show: 'a' })).toBe('#live/home/local/production/desktop?layout=swap&zoom=fit&show=a&sync=on&height=viewport');
	});
	it('says so for a repeated part and keeps its first value (R10.17 item 5)', () => {
		const notice = expect.stringMatching(/unknown part/);
		expect(resolveLive(parseLiveHash('#live?layout=grid&layout=side-by-side'), index)).toMatchObject({ layout: 'swap', notice });
		expect(resolveLive(parseLiveHash('#live?layout=side-by-side&layout=grid'), index)).toMatchObject({ layout: 'side-by-side', notice });
	});
	it('replaces an unknown part and says so, without repeating the link', () => {
		expect(resolveLive(parseLiveHash('#live?sync=maybe'), index)).toMatchObject({ sync: 'on', notice: expect.stringMatching(/unknown part/) });
		expect(resolveLive(parseLiveHash('#live?height=page'), index)).toMatchObject({ height: 'viewport', notice: expect.stringMatching(/unknown part/) });
		for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
			expect(resolveLive(parseLiveHash(`#live/home/local/production/desktop?${key}=1&show=b`), index)).toMatchObject({ show: 'b', notice: expect.stringMatching(/unknown part/) });
		}
		const resolved = resolveLive(parseLiveHash('#live/<script>/local/nope/desktop?layout=grid&extra=1'), index);
		expect(resolved).toMatchObject({ targetId: 'home', sideA: 'local', sideB: 'production', layout: 'swap' });
		expect(resolved.notice).toMatch(/unknown part/);
		expect(resolved.notice).not.toMatch(/script|nope|grid/);
	});
	it('offers only targets with a path on both sides (R5.19)', () => {
		expect(targetsFor(index, 'local', 'production').map((t) => t.id)).toEqual(['home']);
		expect(resolveLive(parseLiveHash('#live/old/local/production/desktop'), index).targetId).toBe('home');
	});
	it('never builds a hash from an id that is not valid', () => {
		expect(buildLiveHash({ targetId: 'a/b', sideA: 'x', sideB: 'y', viewportId: 'd', layout: 'swap', zoom: 'fit', show: 'a' })).toBe('#live');
		expect(buildLiveHash({ targetId: 'home', sideA: 'x', sideB: 'y', viewportId: 'd', layout: 'swap', zoom: 'fit', show: 'a', sync: 'yes' })).toBe('#live');
		expect(buildLiveHash({ targetId: 'home', sideA: 'x', sideB: 'y', viewportId: 'd', layout: 'swap', zoom: 'fit', show: 'a', height: 'page' })).toBe('#live');
		expect(buildLiveHash({ targetId: null, sideA: 'x', sideB: 'y', viewportId: 'd', layout: 'swap', zoom: 'fit', show: 'a' })).toBe('#live//x/y/d?layout=swap&zoom=fit&show=a&sync=on&height=viewport');
		expect(buildLiveHash({ targetId: null, sideA: null, sideB: null, viewportId: 'd', layout: 'swap', zoom: 'fit', show: 'a' })).toBe('#live');
		expect(buildLiveHash({ targetId: 'https://evil.example', sideA: 'x', sideB: 'y', viewportId: 'd', layout: 'swap', zoom: 'fit', show: 'a' })).toBe('#live');
	});
});

describe('/live.json is untrusted (R10.17 items 1 and 4)', () => {
	it('keeps every target of the largest configuration (R10.17 item 1)', () => {
		const targets = Array.from({ length: 1000 }, (_, i) => ({ id: `page${i}`, paths: { local: '/', production: '/' } }));
		const read = readLiveIndex({ ...raw, targets });
		expect(read.targets).toHaveLength(1000);
		expect(resolveLive(parseLiveHash('#live/page999/local/production/desktop'), read)).toMatchObject({ targetId: 'page999', notice: null });
		expect(readLiveIndex({ ...raw, targets: [...targets, { id: 'more', paths: {} }] }).targets).toHaveLength(1000);
	});
	it('keeps only loopback proxy origins, valid ids, valid paths and sizes', () => {
		const read = readLiveIndex({
			sides: [...raw.sides, { id: 'evil', origin: 'https://evil.example' }, { id: 'bad id', origin: 'http://127.0.0.1:1' }, { id: 'port', origin: 'http://127.0.0.1:99999' }, { id: 'path', origin: 'http://127.0.0.1:5/x' }],
			targets: [...raw.targets, { id: 'x', paths: { local: '//evil.example/', production: 'javascript:alert(1)', staging: '/ok' } }],
			viewports: [...raw.viewports, { id: 'huge', width: 1e9, height: 1 }, { id: 'neg', width: -1, height: 5 }],
		});
		expect(read.sides.map((s) => s.id)).toEqual(['local', 'production', 'staging']);
		expect(read.targets.find((t) => t.id === 'x').paths).toEqual({ local: null, production: null, staging: '/ok' });
		expect(read.viewports.map((v) => v.id)).toEqual(['desktop', 'phone']);
	});
	it('drops a side on the viewer origin and sides that share one origin (R10.18 item 2)', () => {
		const [a, b, c] = raw.sides;
		const read = readLiveIndex({ sides: [a, b, c, { id: 'twin', origin: b.origin }], targets: raw.targets, viewports: raw.viewports }, { viewerOrigin: a.origin });
		expect(read.sides.map((s) => s.id)).toEqual([c.id]);
		const same = readLiveIndex({ sides: [a, b, c, { id: c.id, origin: 'http://127.0.0.1:4999' }], targets: raw.targets, viewports: raw.viewports });
		expect(same.sides.map((s) => s.id)).toEqual([a.id, b.id]);
		expect(read.usable).toBe(false);
	});
	it('is not usable with fewer than two sides', () => {
		expect(readLiveIndex({ sides: [raw.sides[0]], targets: raw.targets, viewports: raw.viewports }).usable).toBe(false);
		expect(readLiveIndex(null)).toBe(null);
	});
	it('builds the frame src from the proxy origin and the path only', () => {
		expect(frameSource(index, 'local', 'old')).toBe('http://127.0.0.1:4101/old');
		expect(frameSource(index, 'production', 'old')).toBe(null);
		expect(frameSource(index, 'missing', 'home')).toBe(null);
	});
});

describe('measure, scroll and scale', () => {
	it('copies one command for exactly the shown cell (R10.17 item 8)', () => {
		expect(measureCommand({ targetId: 'home', sideA: 'production', sideB: 'local', viewportId: 'phone' }))
			.toBe('test-kit before --config FILE --side production --target home --viewport phone && test-kit after --config FILE --side local --target home --viewport phone');
		expect(measureCommand({ targetId: 'home; rm -rf /', sideA: 'a', sideB: 'b', viewportId: 'c' })).toBe(null);
	});
	it('accepts a ratio from 0 to 1 only (R10.18 item 6)', () => {
		for (const value of [0, 0.5, 1]) expect(validRatio(value)).toBe(true);
		for (const value of [-0.1, 1.1, NaN, Infinity, '0.5', null]) expect(validRatio(value)).toBe(false);
	});
	it('fits the frame to its pane and never grows it (R10.17 item 3)', () => {
		expect(scaleFactor('fit', 720, 1440)).toBe(0.5);
		expect(scaleFactor('fit', 2000, 1440)).toBe(1);
		expect(scaleFactor('75', 100, 1440)).toBe(0.75);
		expect(scaleFactor('fit', 0, 1440)).toBe(1);
	});
});

describe('the scroll sync of side-by-side (R10.17 item 2, #468)', () => {
	const none = { a: null, b: null };
	it('sends the ratio of one frame to the other frame', () => {
		const step = syncStep(none, 'a', 0.4, 1000);
		expect(step.post).toEqual({ side: 'b', ratio: 0.4 });
		expect(step.guard).toEqual({ a: null, b: { target: 0.4, at: 1000, until: 1000 + SYNC_HOLD_MS, dist: 1, moved: false } });
	});
	it('ignores the echo of the scrolled frame and follows it again once it is quiet', () => {
		const sent = syncStep(none, 'a', 0.4, 1000).guard;
		const echo = syncStep(sent, 'b', 0.4, 1050);
		expect(echo.post).toBeNull();
		expect(echo.guard.b.until).toBe(1050 + SYNC_SETTLE_MS);
		expect(syncStep(echo.guard, 'b', 0.7, 1050 + SYNC_SETTLE_MS).post).toEqual({ side: 'a', ratio: 0.7 });
	});
	it('keeps the guard while a smooth scroll runs toward the target, up to the cap', () => {
		let guard = syncStep(none, 'a', 0.5, 0).guard;
		// A smooth scroll sends a ratio on each frame of its animation: none goes back to frame A.
		for (let now = 16; now <= 800; now += 16) {
			const step = syncStep(guard, 'b', Math.min(0.5, now / 1600), now);
			expect(step.post).toBeNull();
			guard = step.guard;
		}
		// The guard never lasts longer than SYNC_MAX_MS.
		for (let now = 816; now < SYNC_MAX_MS; now += 16) guard = syncStep(guard, 'b', 0.5, now).guard;
		expect(guard.b.until).toBeLessThanOrEqual(SYNC_MAX_MS);
		expect(syncStep(guard, 'b', 0.2, SYNC_MAX_MS).post).toEqual({ side: 'a', ratio: 0.2 });
	});
	it('follows the frame again after the hold time when no echo comes', () => {
		const sent = syncStep(none, 'a', 0.4, 1000).guard;
		expect(syncStep(sent, 'b', 0.9, 1000 + SYNC_HOLD_MS).post).toEqual({ side: 'a', ratio: 0.9 });
	});
	it('keeps following the frame that the person scrolls', () => {
		let guard = none;
		for (const [ratio, now] of [[0.1, 0], [0.2, 16], [0.3, 32]]) {
			const step = syncStep(guard, 'a', ratio, now);
			expect(step.post).toEqual({ side: 'b', ratio });
			guard = step.guard;
		}
	});
	it('lets the other frame follow once when the person scrolled the guarded frame', () => {
		let guard = syncStep(none, 'a', 0.5, 0).guard;
		guard = syncStep(guard, 'b', 0.5, 50).guard;
		guard = syncStep(guard, 'b', 0.3, 150).guard;
		expect(syncSettle(guard, { a: 0.5, b: 0.3 }, 200)).toEqual({ guard, post: null });
		const settled = syncSettle(guard, { a: 0.5, b: 0.3 }, 300);
		expect(settled.post).toEqual({ side: 'a', ratio: 0.3 });
		expect(settled.guard).toEqual({ a: { target: 0.3, at: 300, until: 300 + SYNC_HOLD_MS, dist: 1, moved: false }, b: null });
	});
	it('never pulls a frame back when the guarded frame sent nothing or reached the target', () => {
		// A page that cannot scroll reports 0 and sends no echo: the person's frame keeps its place.
		const silent = syncStep(none, 'a', 0.5, 0).guard;
		expect(syncSettle(silent, { a: 0.5, b: 0 }, SYNC_HOLD_MS)).toEqual({ guard: none, post: null });
		const reached = syncStep(syncStep(none, 'a', 0.5, 0).guard, 'b', 0.505, 50).guard;
		expect(syncSettle(reached, { a: 0.5, b: 0.505 }, 200)).toEqual({ guard: none, post: null });
		// A page with a scroll range of a few px rounds the position: the echo stops short of the target.
		const short = syncStep(syncStep(none, 'a', 0.3, 0, { a: 0.3, b: 0 }).guard, 'b', 0.2, 50).guard;
		expect(short.b.moved).toBe(false);
		expect(syncSettle(short, { a: 0.3, b: 0.2 }, 200)).toEqual({ guard: none, post: null });
		// A smooth echo comes closer on each step and is never read as a person's scroll.
		let smooth = syncStep(none, 'a', 0.6, 0, { a: 0.6, b: 0.1 }).guard;
		for (const [value, now] of [[0.2, 16], [0.35, 32], [0.5, 48], [0.59, 64]]) smooth = syncStep(smooth, 'b', value, now).guard;
		expect(smooth.b.moved).toBe(false);
		expect(syncSettle(smooth, { a: 0.6, b: 0.59 }, 300).post).toBeNull();
	});
	it('ignores a ratio outside 0 to 1 and an unknown side', () => {
		expect(syncStep(none, 'a', 2, 0)).toEqual({ guard: none, post: null });
		expect(syncStep(none, 'c', 0.5, 0)).toEqual({ guard: none, post: null });
	});
});

describe('the frame height (R10.17 item 3, #469)', () => {
	it('is the viewport height with viewport, and for any invalid input', () => {
		expect(frameHeight('viewport', 900, 1200, 0.5)).toBe(900);
		expect(frameHeight('window', 900, NaN, 0.5)).toBe(900);
		expect(frameHeight('window', 900, 1200, 0)).toBe(900);
		expect(frameHeight('window', 900, WINDOW_MARGIN, 0.5)).toBe(900);
		expect(frameHeight('other', 900, 1200, 0.5)).toBe(900);
		expect(frameHeight('window', -1, 1200, 0.5)).toBe(0);
	});
	it('with window, fills the window at the current scale, never less than the viewport and never more than 20000 px', () => {
		expect(frameHeight('window', 900, 1248, 0.5)).toBe(2400);
		expect(frameHeight('window', 900, 1248 + WINDOW_MARGIN - WINDOW_MARGIN, 1)).toBe(1200);
		expect(frameHeight('window', 900, 600, 1)).toBe(900);
		expect(frameHeight('window', 900, 100000, 0.01)).toBe(20000);
	});
});

describe('the Live link of a report cell (R10.75)', () => {
	it('is built by buildLiveHash in its path form', () => {
		expect(buildLiveHash({ targetId: 'home', sideA: 'local', sideB: null, viewportId: 'desktop' }, { path: true })).toBe('#live/home/local//desktop');
		expect(buildLiveHash({ targetId: 'home', sideA: 'local', sideB: 'a b', viewportId: 'desktop' }, { path: true })).toBe(null);
	});
	const runs = [{ id: 'r1', side: 'production' }, { id: 'r2', side: 'local' }];
	it('takes side A and side B from the runs of the pair', () => {
		const report = { runs, pair: { aRunId: 'r1', bRunId: 'r2' } };
		expect(liveLinkOf(report, 'home', 'desktop')).toBe('#live/home/production/local/desktop');
		const link = liveLinkOf(report, 'home', 'desktop');
		const parsed = parseLiveHash(link);
		expect([parsed.targetId, parsed.sideA, parsed.sideB, parsed.viewportId]).toEqual(['home', 'production', 'local', 'desktop']);
	});
	it('leaves out side B for a pair on one side and for a subject report', () => {
		const one = { runs: [{ id: 'r1', side: 'local' }, { id: 'r2', side: 'local' }], pair: { aRunId: 'r1', bRunId: 'r2' } };
		expect(liveLinkOf(one, 'home', 'desktop')).toBe('#live/home/local//desktop');
		// The Live page takes the first side that is not side A (R10.17 item 5).
		expect(resolveLive(parseLiveHash('#live/home/local//desktop'), index)).toMatchObject({ sideA: 'local', sideB: 'production', notice: null });
		expect(liveLinkOf({ runs, subject: { runId: 'r2' } }, 'home', 'desktop')).toBe('#live/home/local//desktop');
	});
	it('does not offer a design side (R10.75, R5.5)', () => {
		const design = (id) => ({ id, side: 'figma', settings: { sides: { figma: { kind: 'design' } } } });
		const pair = { aRunId: 'r1', bRunId: 'r2' };
		expect(liveLinkOf({ runs: [design('r1'), { id: 'r2', side: 'production' }], pair }, 'home', 'desktop')).toBe('#live/home/production//desktop');
		expect(liveLinkOf({ runs: [{ id: 'r1', side: 'local' }, design('r2')], pair }, 'home', 'desktop')).toBe('#live/home/local//desktop');
		expect(liveLinkOf({ runs: [design('r1'), design('r2')], pair }, 'home', 'desktop')).toBe(null);
	});
	it('gives no link for an id that fails validId or a run with no side', () => {
		const report = { runs, pair: { aRunId: 'r1', bRunId: 'r2' } };
		expect(liveLinkOf(report, 'a b', 'desktop')).toBe(null);
		expect(liveLinkOf(report, 'home', '../x')).toBe(null);
		expect(liveLinkOf({ runs, pair: { aRunId: 'nope', bRunId: 'r2' } }, 'home', 'desktop')).toBe(null);
		// Side B too: a link without it would open another side with no notice (R10.75).
		expect(liveLinkOf({ runs, pair: { aRunId: 'r1', bRunId: 'nope' } }, 'home', 'desktop')).toBe(null);
		expect(liveLinkOf({ runs: [{ id: 'r1', side: 'local' }, { id: 'r2', side: 'bad id' }], pair: { aRunId: 'r1', bRunId: 'r2' } }, 'home', 'desktop')).toBe(null);
		expect(liveLinkOf({ runs: [{ id: 'r1', side: 'http://x' }, { id: 'r2', side: 'local' }], pair: { aRunId: 'r1', bRunId: 'r2' } }, 'home', 'desktop')).toBe(null);
	});
});
