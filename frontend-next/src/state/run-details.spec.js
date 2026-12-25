import { describe, expect, it } from 'vitest';
import { captureNotes, runFacts, scopeRows } from './run-details.js';

const report = (extra = {}) => ({
	pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, runs: [{ id: 'a', side: 'local', label: 'before', at: '2026-12-01T10:00:00.000Z', durationMs: 1200 }, { id: 'b', side: 'stage' }],
	meta: { viewports: [{ id: 'mobile' }, { id: 'desktop' }] },
	entries: [{ id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'mobile' }, { id: 'desktop' }] }], ...extra,
});
const rows = (mobile, desktop) => report({ entries: [{ id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'mobile', ...mobile }, { id: 'desktop', ...desktop }] }] });

describe('run facts (R6.41, R9.7)', () => {
	it('gives both runs of a pair, and a missing value is null, never 0', () => {
		expect(runFacts(report())).toEqual([
			{ part: 'A, baseline', id: 'a', side: 'local', label: 'before', at: '2026-12-01T10:00:00.000Z', durationMs: 1200 },
			{ part: 'B, compared run', id: 'b', side: 'stage', label: null, at: null, durationMs: null },
		]);
	});
	it('gives the one run of a subject report, and drops a duration that is no whole number', () => {
		expect(runFacts(report({ pair: undefined, subject: { runId: 'b' }, runs: [{ id: 'b', side: 'stage', durationMs: -1 }] })))
			.toEqual([{ part: 'Checked run', id: 'b', side: 'stage', label: null, at: null, durationMs: null }]);
	});
});

describe('scope lists (#287, #290)', () => {
	it('has none for a full report', () => expect(scopeRows(report())).toEqual([]));
	it('gives the full lists of a scoped report and the components without a fixture', () => {
		const value = report({ meta: { viewports: [{ id: 'mobile' }], skipped: 3, scope: { a: null, b: { targets: ['home', 'faq'] } } }, runs: [{ id: 'a' }, { id: 'b', noFixture: ['card', '<b>'] }] });
		expect(Object.fromEntries(scopeRows(value).map((row) => [row.name, row.value]))).toEqual({
			'Compared targets': 'home', 'Compared viewports': 'mobile', 'Selection of run A': 'full run, no selection', 'Selection of run B': 'targets: home, faq · viewports: all',
			'Filter of this comparison': 'no filter', 'Components without a fixture': 'card',
		});
	});
});

describe('capture notes (R3.8, R5.11)', () => {
	it('has none for a report without a problem', () => expect(captureNotes(report())).toEqual([]));
	it('names each declared viewport that an item does not hold, and never the project entry', () => {
		const value = report({ entries: [{ id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'mobile' }] }, { id: '@project', kind: 'project', viewports: [] }] });
		expect(captureNotes(value)).toEqual([{ id: 'absent', title: '1 viewport measurement absent', note: null, items: [{ place: 'Home · desktop', text: 'absent' }] }]);
	});
	it('names the cells with an availability problem and with a capture warning', () => {
		const value = rows({ availability: { a: 'ok', b: 'http-error' } }, { availability: { a: 'capture-error', b: 'constructor' }, warnings: { a: [], b: [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 2 }] } });
		expect(captureNotes(value).map(({ title, items }) => ({ title, items }))).toEqual([
			{ title: '2 cells with an availability problem', items: [{ place: 'Home · mobile', text: 'B: HTTP error' }, { place: 'Home · desktop', text: 'A: capture error' }] },
			{ title: '1 cell with a capture warning', items: [{ place: 'Home · desktop', text: 'A: none · B: LAZY_IMAGES_NOT_SWEPT (2)' }] },
		]);
	});
	it('adds up the aborted fonts and stylesheets by side and origin, and says what the captures do not list', () => {
		const font = { resourceType: 'font', origin: 'https://fonts.example', count: 2 };
		const [note, ...rest] = captureNotes(rows({ dropped: { a: [], b: [font, { ...font, resourceType: 'image' }] } }, { dropped: { a: [], b: [font], omitted: { a: 0, b: 7 } } }));
		expect(rest).toEqual([]);
		expect(note.title).toBe('4 font or stylesheet requests aborted');
		expect(note.items).toEqual([{ place: 'B: font from https://fonts.example', text: '4 requests' }]);
		expect(note.note).toContain('7 more aborted requests are not listed in the captures');
	});
});
