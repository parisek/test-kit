import { describe, expect, it } from 'vitest';
// The 1.x reader tests, run against the 2.0 copy of the reader (R10.13).
import { parseIndex, previewPath, previewPosition, shortHash } from './index-list.js';
import { validId } from './route.js';

const hash = 'sha256:' + 'ab12cd34ef56'.repeat(5) + 'abcd';
const row = (id, extra = {}) => ({
	id, kind: 'convergence', createdAt: '2026-10-02T09:00:00.000Z', settingsHash: hash,
	path: `reports/${id}/report.json`, targets: 3, ...extra,
});
const index = (extra = {}) => ({ schemaVersion: 1, generatedAt: '2026-10-03T08:00:00.000Z', reports: [], runs: [], ...extra });

describe('publish directory index', () => {
	it('keeps the order of the file and shortens the settings hash', () => {
		const result = parseIndex(index({ reports: [row('b'), row('a'), row('c')] }));
		expect(result.ok).toBe(true);
		expect(result.reports.map((item) => item.id)).toEqual(['b', 'a', 'c']);
		expect(result.reports[0]).toMatchObject({ kind: 'convergence', targets: 3, available: true });
		expect(result.reports[0].settingsHash).toBe(hash.slice(0, 19));
	});
	it('marks a null path or a foreign path as unavailable', () => {
		const result = parseIndex(index({ reports: [
			row('a', { path: null }),
			row('b', { path: 'reports/other/report.json' }),
			row('c', { path: '../report.json' }),
			row('d', { path: 'https://example.invalid/report.json' }),
		] }));
		expect(result.reports.map((item) => item.available)).toEqual([false, false, false, false]);
	});
	it('refuses an unknown schemaVersion and does not guess', () => {
		for (const schemaVersion of [2, 0, '1', null, undefined]) {
			const result = parseIndex(index({ schemaVersion, reports: [row('a')] }));
			expect(result.ok).toBe(false);
			expect(result.error).toMatch(/^Unsupported index schemaVersion/);
		}
		expect(parseIndex([]).ok).toBe(false);
		expect(parseIndex(null).ok).toBe(false);
	});
	it('validates the id with the history id charset', () => {
		expect(validId('a')).toBe(true);
		expect(validId('A_b-9')).toBe(true);
		expect(validId('a'.repeat(160))).toBe(true);
		for (const bad of ['', '-a', '_a', 'a b', 'a/b', '..', 'a.b', 'a'.repeat(161), 7, null, '<b>']) expect(validId(bad)).toBe(false);
		const result = parseIndex(index({ reports: [row('good'), row('../x'), row('<img src=x>'), { path: 'x' }, null] }));
		expect(result.reports.map((item) => item.id)).toEqual(['good']);
		expect(result.skipped).toBe(4);
	});
	it('turns unknown or wrongly typed fields into null', () => {
		const result = parseIndex(index({ reports: [row('a', { kind: 7, createdAt: 'yesterday', settingsHash: 'md5:1', targets: -1 })], extra: 1 }));
		expect(result.reports[0]).toMatchObject({ kind: null, createdAt: null, settingsHash: null, targets: null });
		expect(parseIndex(index({ reports: [], runs: [] }))).toMatchObject({ ok: true, reports: [], runs: [] });
	});
	it('treats a missing or non-array reports or runs as an error, not an empty list', () => {
		for (const bad of [{ reports: 'x' }, { reports: {} }, { reports: null }, { runs: {} }, { runs: undefined }, { reports: undefined }]) {
			const result = parseIndex({ schemaVersion: 1, reports: [], runs: [], ...bad });
			expect(result.ok).toBe(false);
			expect(result.error).toMatch(/malformed/);
		}
	});
	it('reads the progress of a run only from its exact path (R10.13, R10.24)', () => {
		const result = parseIndex(index({ runs: [
			{ id: 'r2', createdAt: null, settingsHash: hash, path: 'runs/r2/run.json', progress: 'runs/r2/progress.json' },
			{ id: 'r1', createdAt: null, settingsHash: hash, path: 'runs/r1/run.json', progress: 'runs/r2/progress.json' },
			{ id: 'r0', createdAt: null, settingsHash: hash, path: 'runs/r0/run.json', progress: '../progress.json' },
		] }));
		expect(result.runs.map((item) => item.progress)).toEqual([true, false, false]);
	});
	it('lists runs as unavailable unless the run path is exact', () => {
		const result = parseIndex(index({ runs: [
			{ id: 'r1', createdAt: null, settingsHash: hash, path: 'runs/r1/run.json' },
			{ id: 'r2', createdAt: null, settingsHash: null, path: null },
		] }));
		expect(result.runs.map((item) => item.available)).toEqual([true, false]);
	});
	it('refuses a short hash that is not sha256 hex', () => {
		expect(shortHash('sha256:xyz')).toBeNull();
	});
	it('keeps a summary only when every key is a count and the five classes partition the targets (R10.13)', () => {
		const summary = { unexplained: 1, explained: 0, match: 1, oracle: 0, unclassified: 1, incomplete: 1 };
		const read = (extra) => parseIndex(index({ reports: [row('a', extra)] })).reports[0].summary;
		expect(read({ summary })).toEqual(summary);
		expect(read({ summary: { ...summary, match: 2 } })).toBeNull();
		expect(read({ summary: { ...summary, incomplete: 4 } })).toBeNull();
		expect(read({ summary: { ...summary, oracle: '0' } })).toBeNull();
		const { explained, ...missing } = summary;
		expect(read({ summary: missing })).toBeNull();
		expect(read({ summary: [] })).toBeNull();
	});
});

describe('row title and thumbnail (#391, #474 point 7)', () => {
	const preview = (extra = {}) => ({ targetId: 'home', viewportId: 'mobile', ratio: 0.4, src: 'diff/home/mobile.png', ...extra });
	const parsed = (extra) => parseIndex(index({ reports: [row('example-a', extra)] })).reports[0];
	it('keeps a valid title and preview', () => {
		const entry = parsed({ title: 'reference → styleguide', preview: preview() });
		expect(entry.title).toBe('reference → styleguide');
		expect(entry.preview).toEqual({ ...preview(), focus: null });
		expect(previewPath('example-a', entry.preview)).toBe('reports/example-a/diff/home/mobile.png');
	});
	it('turns a bad title or any bad preview part into null', () => {
		for (const title of [7, '', 'a\u0000b', 'x'.repeat(201), null]) expect(parsed({ title }).title).toBeNull();
		for (const bad of [{ src: '../x.png' }, { src: 'https://x/a.png' }, { src: 'diff/a.svg' }, { src: '/diff/a.png' }, { ratio: 0 }, { ratio: 'x' }, { targetId: 7 }, { viewportId: '' }, { targetId: 'a‮b' }])
			expect(parsed({ preview: preview(bad) }).preview).toBeNull();
		expect(parsed({ preview: [] }).preview).toBeNull();
	});
	it('keeps a valid focus point and drops a bad one without dropping the preview (R10.13)', () => {
		expect(parsed({ preview: preview({ focus: { x: 50, y: 73 } }) }).preview.focus).toEqual({ x: 50, y: 73 });
		expect(previewPosition(parsed({ preview: preview({ focus: { x: 0, y: 100 } }) }).preview)).toBe('0% 100%');
		for (const focus of [{ x: 50 }, { x: -1, y: 5 }, { x: 5, y: 101 }, { x: 1.5, y: 5 }, { x: '5', y: 5 }, [], 'center', null]) {
			const entry = parsed({ preview: preview({ focus }) });
			expect(entry.preview.src).toBe('diff/home/mobile.png');
			expect(entry.preview.focus).toBeNull();
			expect(previewPosition(entry.preview)).toBe('0% 0%');
		}
	});
	it('drops the preview of an unavailable report', () => {
		expect(parsed({ path: null, preview: preview() }).preview).toBeNull();
	});
});
