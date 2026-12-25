import { describe, expect, it } from 'vitest';
import { headerPath } from './header-path.js';
import { parseRoute } from './route.js';

const time = (iso) => `T(${iso})`;
const index = { reports: [{ id: 'rep1', createdAt: '2026-12-18T09:40:00.000Z' }], runs: [] };

describe('headerPath (R10.22)', () => {
	it('has no parts on a navigation level', () => {
		for (const hash of ['#runs', '#tests', '']) expect(headerPath(parseRoute(hash), { index })).toEqual([]);
	});
	it('shows "Live" as the path of the Live page, also with a full Live hash (R10.70)', () => {
		for (const hash of ['#live', '#live/home/a/b/desktop?layout=swap']) expect(headerPath(parseRoute(hash), { index })).toEqual([{ label: 'Live', href: '#live', record: false, time: null }]);
	});
	it('names a running run by its start time, else by its id', () => {
		const route = parseRoute('#run/run9');
		expect(headerPath(route, { progress: { startedAt: '2026-12-18T09:00:00.000Z' }, time })).toEqual([{ label: 'Run T(2026-12-18T09:00:00.000Z)', href: '#run/run9', record: false, time: '2026-12-18T09:00:00.000Z' }]);
		expect(headerPath(route, {})).toEqual([{ label: 'run9', href: '#run/run9', record: true, time: null }]);
	});
	it('goes from the run to the item of the evidence, each part a link to its level', () => {
		const hasItem = (target, viewport) => target === 'hero' && viewport === 'mobile';
		const parts = headerPath(parseRoute('#r-rep1/evidence/hero/mobile/screenshot/f1'), { index, time, hasItem, hasArtifact: (t, v, a) => a === 'screenshot' });
		expect(headerPath(parseRoute('#r-rep1/evidence/hero/mobile/html'), { index, time, hasItem })[1].label).toBe('hero · mobile');
		expect(parts).toEqual([
			{ label: 'Run T(2026-12-18T09:40:00.000Z)', href: '#r-rep1', record: false, time: '2026-12-18T09:40:00.000Z' },
			{ label: 'hero · mobile · Visual', href: '#r-rep1/evidence/hero/mobile/screenshot', record: false, time: null },
		]);
	});
	it('shows only ids matched against the loaded data (R10.26)', () => {
		expect(headerPath(parseRoute('#r-rep2'), { index })).toEqual([]);
		expect(headerPath(parseRoute('#r-rep1/evidence/ghost/mobile'), { index, time }).map((part) => part.label)).toEqual(['Run T(2026-12-18T09:40:00.000Z)']);
		expect(headerPath(parseRoute('', { adjacent: true }), { adjacent: true })).toEqual([]);
	});
	it('puts a layer under Tests, and under the run next to an adjacent report (R10.85, R10.60)', () => {
		expect(headerPath(parseRoute('#layer/health?page=home'), { index }).map((part) => [part.label, part.href])).toEqual([['Tests', '#tests'], ['Site health', '#layer/health']]);
		const report = { meta: { generated: '2026-12-18T08:00:00.000Z' } };
		expect(headerPath(parseRoute('#layer/speed', { adjacent: true }), { adjacent: true, report, time }).map((part) => [part.label, part.href])).toEqual([['Run T(2026-12-18T08:00:00.000Z)', '#'], ['Speed', '#layer/speed']]);
	});
	it('puts a component and a page under Tests in the store viewer (R10.22)', () => {
		const parts = (hash) => headerPath(parseRoute(hash), { index, knows: (screen, id) => id !== 'ghost' }).map((part) => [part.label, part.href]);
		expect(parts('#page/home')).toEqual([['Tests', '#tests'], ['home', '#page/home']]);
		expect(parts('#component/hero')).toEqual([['Tests', '#tests'], ['hero', '#component/hero']]);
		expect(parts('#page/ghost')).toEqual([['Tests', '#tests']]);
	});
	it('starts the path of Live at the run next to an adjacent report, and has only Live without a report (R10.23, R10.70)', () => {
		const parts = (options) => headerPath(parseRoute('#live/home/a/b/desktop', { adjacent: true }), { adjacent: true, time, ...options }).map((part) => [part.label, part.href]);
		expect(parts({ report: { meta: { generated: '2026-12-18T08:00:00.000Z' } } })).toEqual([['Run T(2026-12-18T08:00:00.000Z)', '#'], ['Live', '#live']]);
		expect(parts({})).toEqual([['Live', '#live']]);
	});
	it('puts a component and a page under the run next to an adjacent report, which has no other way up (R10.22, R10.23)', () => {
		const options = { adjacent: true, report: { meta: { generated: '2026-12-18T08:00:00.000Z' } }, time, knows: (screen, id) => screen === 'page' && id === 'home' };
		const parts = (hash) => headerPath(parseRoute(hash, { adjacent: true }), options).map((part) => [part.label, part.href]);
		expect(parts('#page/home')).toEqual([['Run T(2026-12-18T08:00:00.000Z)', '#'], ['home', '#page/home']]);
		expect(parts('#component/ghost')).toEqual([['Run T(2026-12-18T08:00:00.000Z)', '#']]);
	});
	it('uses the report id when the index has no time, and meta.generated next to a report', () => {
		expect(headerPath(parseRoute('#r-rep3'), { index: { reports: [{ id: 'rep3', createdAt: null }] } })).toEqual([{ label: 'rep3', href: '#r-rep3', record: true, time: null }]);
		const adjacent = headerPath(parseRoute('#evidence/hero', { adjacent: true }), { adjacent: true, report: { meta: { generated: '2026-12-18T08:00:00.000Z' } }, time, hasItem: () => true });
		expect(adjacent.map((part) => part.label)).toEqual(['Run T(2026-12-18T08:00:00.000Z)', 'hero']);
		expect(adjacent[0].href).toBe('#');
		expect(headerPath(parseRoute('', { adjacent: true }), { adjacent: true, report: { meta: { generated: 'yesterday' } } })[0].label).toBe('Run');
	});
	it('keeps an item id as text, never as markup', () => {
		const parts = headerPath(parseRoute('#r-rep1/evidence/%3Cb%3Ehero/mobile'), { index, hasItem: () => true });
		expect(parts[1]).toMatchObject({ label: '<b>hero · mobile', record: false });
		expect(parts[1].href).toBe('#r-rep1/evidence/%3Cb%3Ehero/mobile');
	});
});
