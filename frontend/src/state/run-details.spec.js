import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { headerLine } from '../../../src/report/scope.js';
import RunDetails from '../components/RunDetails.vue';
import { captureNotes, noiseFloor, runFacts, scopeRows, settleRows } from './run-details.js';

const report = (extra = {}) => ({
	pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, runs: [{ id: 'a', side: 'local', label: 'before', at: '2026-12-01T10:00:00.000Z', durationMs: 1200, state: 'partial', settingsHash: 'sha256:1', tools: [{ name: 'playwright', version: '1.0.0' }, null], settings: { sides: { local: { settle: { waitMs: 5 } } }, targets: [{ id: 'home', settle: { waitMs: 9 } }] } }, { id: 'b', side: 'stage' }],
	meta: { viewports: [{ id: 'mobile' }, { id: 'desktop' }] },
	entries: [{ id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'mobile' }, { id: 'desktop' }] }], ...extra,
});
const rows = (mobile, desktop) => report({ entries: [{ id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'mobile', ...mobile }, { id: 'desktop', ...desktop }] }] });

const NOTHING = { label: null, state: null, at: null, settingsHash: null, tools: [], ownTools: false, settle: [], overrides: [], design: false };

describe('noise floor (R8.3)', () => {
	it('shows the floor of a pair, and null as not measured', () => {
		const shown = (floor) => mount(RunDetails, { props: { report: report({ meta: { viewports: [], noiseFloor: floor } }) } }).find('[data-noise-floor]').text();
		expect(shown(0.123)).toMatch(/Noise floor\s*0\.12/);
		expect(shown(null)).toContain('not measured');
		expect(noiseFloor(report({ meta: { noiseFloor: '0' } }))).toBe(null);
		expect(noiseFloor(report({ pair: undefined, subject: { runId: 'b' } }))).toBe(undefined);
	});
});

describe('run facts (R6.41, R9.7)', () => {
	it('gives both runs of a pair, and a missing value is null, never 0', () => {
		expect(runFacts(report())).toEqual([
			{ part: 'A, baseline', id: 'a', side: 'local', label: 'before', state: 'partial', at: '2026-12-01T10:00:00.000Z', durationMs: 1200, settingsHash: 'sha256:1',
				tools: ['playwright 1.0.0'], ownTools: true, settle: [{ name: 'Wait', values: ['5 ms'] }], overrides: [{ name: 'home · Wait', values: ['9 ms'] }], design: false },
			{ part: 'B, compared run', id: 'b', side: 'stage', ...NOTHING, durationMs: undefined },
		]);
	});
	it('gives the one run of a subject report, and drops a duration that is no whole number', () => {
		expect(runFacts(report({ pair: undefined, subject: { runId: 'b' }, runs: [{ id: 'b', side: 'stage', durationMs: -1 }] })))
			.toEqual([{ part: 'Checked run', id: 'b', side: 'stage', ...NOTHING, durationMs: null }]);
	});
	it('says "not measured" for null, and names what adds a run time that the report does not hold (R6.41, R10.21)', () => {
		const value = report({ runs: [{ id: 'a', side: 'local', at: '2026-12-01T10:00:00.000Z', durationMs: null }, { id: 'b', side: 'stage', durationMs: 61500 }] });
		const times = (of) => mount(RunDetails, { props: { report: of } }).findAll('[data-run-duration]').map((cell) => cell.text());
		expect(times(value)).toEqual(['not measured', '1 min 2 s']);
		delete value.runs[0].durationMs;
		expect(times(value)[0]).toBe('not in this report: a comparison that writes schema version 4 adds it (R6.41)');
	});
	it('shows the times and the run ID as records (DESIGN.md, Typography)', () => {
		const cells = mount(RunDetails, { props: { report: report() } }).findAll('[data-run-facts]')[0].findAll('dt').map((name) => [name.text(), name.element.nextElementSibling.classList.contains('tk-record')]);
		expect(Object.fromEntries(cells)).toEqual({ Side: false, Label: false, State: false, Captured: true, 'Run time': true, Run: true });
	});
});

describe('tools of a run', () => {
	it('are the tools of the whole report when the run records none', () => {
		const value = report({ meta: { viewports: [], tools: [{ name: 'pixelmatch', version: '8.0.0' }] } });
		expect(runFacts(value).map(({ tools, ownTools }) => [tools, ownTools])).toEqual([[['playwright 1.0.0'], true], [['pixelmatch 8.0.0'], false]]);
	});
});

describe('settle recipe in words (R5.4, R5.8)', () => {
	it('names each setting, and a cleared list says "none"', () => {
		expect(settleRows({ hide: [], disableMotion: true, lazyImages: false, masks: ['.ad', '.map'], reveal: [{ action: 'click', selector: '#menu' }] })).toEqual([
			{ name: 'Masks', values: ['.ad', '.map'] }, { name: 'Motion', values: ['off'] }, { name: 'Reveal steps', values: ['click #menu'] },
			{ name: 'Lazy images', values: ['no scrolling'] }, { name: 'Hidden', values: ['none'] },
		]);
	});
	it('keeps an unknown key and says when a value has a wrong type, never JSON', () => {
		expect(settleRows({ later: 3, masks: { x: 1 }, pin: [null] })).toEqual([
			{ name: 'Masks', values: ['a value that this viewer cannot read'] }, { name: 'Pinned as static', values: ['a value that this viewer cannot read'] }, { name: 'later', values: ['3'] },
		]);
		for (const value of [null, undefined, 4, []]) expect(settleRows(value)).toEqual([]);
	});
	it('names the target and the side of a recipe for one side', () => {
		const value = report({ runs: [{ id: 'a', side: 'local', settings: { targets: [null, { id: 'home', settleBySide: { local: { waitMs: 0 } } }] } }, { id: 'b', side: 'stage' }] });
		expect(runFacts(value)[0].overrides).toEqual([{ name: 'home · side local · Wait', values: ['0 ms'] }]);
	});
});

describe('Run details of a run without a value (R10.21)', () => {
	const settleOf = (value) => mount(RunDetails, { props: { report: value } }).findAll('[data-no-settle]').map((line) => line.text());
	it('names what adds an absent value, and says that a design has no settle recipe', () => {
		const design = { id: 'a', side: 'design', settings: { sides: { design: { kind: 'design' } }, targets: [{ id: 'home', settle: { waitMs: 9 } }] } };
		expect(settleOf(report({ runs: [design, { id: 'b', side: 'stage' }] }))).toEqual([
			'None: an imported design uses no settle recipe.', 'not in this report: a report made from stored runs adds it']);
		const page = mount(RunDetails, { props: { report: report({ runs: [design, { id: 'b', side: 'stage' }] }) } });
		expect(page.find('[data-settle-targets]').exists(), 'the import applies no recipe of a target').toBe(false);
		expect(page.text()).not.toMatch(/not recorded|time unknown/);
	});
	it('shows the recipes of single targets in parts of 50 rows', async () => {
		const targets = Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, settle: i ? { waitMs: i } : { masks: ['.a', '.b'] } }));
		const list = mount(RunDetails, { props: { report: report({ runs: [{ id: 'a', side: 'local', settings: { targets } }, { id: 'b' }] }) } }).find('[data-settle-targets]');
		expect(list.findAll('li')).toHaveLength(50);
		expect(list.findAll('li')[0].findAll('[data-value]').map((value) => value.text())).toEqual(['.a', '.b']);
		await list.find('[data-more]').trigger('click');
		expect(list.findAll('li')).toHaveLength(60);
		expect(list.findAll('li')[59].text()).toMatch(/^t59 · Wait\s*59 ms$/);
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
			{ title: '2 viewport measurements with an availability problem', items: [{ place: 'Home · mobile', text: 'B: HTTP error' }, { place: 'Home · desktop', text: 'A: capture error' }] },
			{ title: '1 capture with a warning', items: [{ place: 'Home · desktop', captures: 1, text: 'A: none · B: LAZY_IMAGES_NOT_SWEPT (2)' }] },
		]);
	});
	it('counts a warning on A and on B as two captures, as the scope line does (R5.11)', () => {
		const list = [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 3 }];
		const value = rows({ warnings: { a: list, b: list } });
		expect(captureNotes(value)[0].title).toBe('2 captures with a warning');
		expect(headerLine(value)).toContain('in 2 cells (6 in all)');
	});
	it('lists no availability problem and names no side for a subject report (R11.6), and never throws on a wrong type', () => {
		const value = { ...rows({ availability: { b: 'http-error' }, warnings: { b: [{ code: 'CAPTURE_RETRIED', count: 1 }] } }, { availability: { a: { toString: 1, valueOf: 1 } }, warnings: 'x', dropped: 4 }), pair: undefined, subject: { runId: 'b' } };
		expect(captureNotes(value).map((note) => note.items)).toEqual([[{ place: 'Home · mobile', captures: 1, text: 'CAPTURE_RETRIED (1)' }]]);
		expect(captureNotes({ ...rows({}, {}), entries: [{ id: 'home', kind: 'page', title: { toString: null }, viewports: [] }] })[0].items[0].place).toBe('home · mobile');
	});
	it('never says 0 when the captures only cut their lists', () => {
		const [note] = captureNotes(rows({ dropped: { omitted: { b: 7 } } }));
		expect(note.title).toBe('7 aborted requests not listed');
		expect(note.items).toEqual([]);
	});
	it('adds up the aborted fonts and stylesheets by side and origin, and says what the captures do not list', () => {
		const font = { resourceType: 'font', origin: 'https://fonts.example', count: 2 };
		const [note, ...rest] = captureNotes(rows({ dropped: { a: [], b: [font, { ...font, resourceType: 'image' }] } }, { dropped: { a: [], b: [font], omitted: { a: 0, b: 7 } } }));
		expect(rest).toEqual([]);
		expect(note.title).toBe('4 font or stylesheet requests aborted, 7 more not listed');
		expect(note.items).toEqual([{ place: 'B: font from https://fonts.example', text: '4 requests' }]);
		expect(note.note).toContain('7 aborted requests are not listed in the captures');
	});
});
