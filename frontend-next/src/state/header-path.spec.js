import { describe, expect, it } from 'vitest';
import { headerPath } from './header-path.js';
import { parseRoute } from './route.js';

const time = (iso) => `T(${iso})`;
const index = { reports: [{ id: 'rep1', createdAt: '2026-12-18T09:40:00.000Z' }], runs: [] };

describe('headerPath (R10.22)', () => {
	it('has no parts on a navigation level', () => {
		for (const hash of ['#runs', '#tests', '#live', '']) expect(headerPath(parseRoute(hash), { index })).toEqual([]);
	});
	it('names a running run by its start time, else by its id', () => {
		const route = parseRoute('#run/run9');
		expect(headerPath(route, { progress: { startedAt: '2026-12-18T09:00:00.000Z' }, time })).toEqual([{ label: 'Run T(2026-12-18T09:00:00.000Z)', href: '#run/run9', record: false, time: '2026-12-18T09:00:00.000Z' }]);
		expect(headerPath(route, {})).toEqual([{ label: 'run9', href: '#run/run9', record: true, time: null }]);
	});
	it('goes from the run to the item of the evidence, each part a link to its level', () => {
		const parts = headerPath(parseRoute('#r-rep1/evidence/hero/mobile/screenshot/f1'), { index, time });
		expect(parts).toEqual([
			{ label: 'Run T(2026-12-18T09:40:00.000Z)', href: '#r-rep1', record: false, time: '2026-12-18T09:40:00.000Z' },
			{ label: 'hero · mobile · Visual', href: '#r-rep1/evidence/hero/mobile/screenshot', record: false, time: null },
		]);
	});
	it('uses the report id when the index has no time, and meta.generated next to a report', () => {
		expect(headerPath(parseRoute('#r-rep2'), { index })).toEqual([{ label: 'rep2', href: '#r-rep2', record: true, time: null }]);
		const adjacent = headerPath(parseRoute('#evidence/hero', { adjacent: true }), { adjacent: true, report: { meta: { generated: '2026-12-18T08:00:00.000Z' } }, time });
		expect(adjacent.map((part) => part.label)).toEqual(['Run T(2026-12-18T08:00:00.000Z)', 'hero']);
		expect(adjacent[0].href).toBe('#');
		expect(headerPath(parseRoute('', { adjacent: true }), { adjacent: true, report: { meta: { generated: 'yesterday' } } })[0].label).toBe('Run');
	});
	it('keeps an item id as text, never as markup', () => {
		const parts = headerPath(parseRoute('#component/%3Cb%3Ehero'), {});
		expect(parts[0]).toMatchObject({ label: '<b>hero', record: true });
		expect(parts[0].href).toBe('#component/%3Cb%3Ehero');
	});
});
