import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import ItemNotes from '../components/ItemNotes.vue';
import { availabilitySignal, cardThumb, causeLines, changeLabel, cellWarnings, sizeSignal, standingNotes } from './card-model.js';

const SOURCE = 'http://127.0.0.1:4173/reports/rep1/report.json';
const report = (extra = {}) => ({
	schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, runs: [{ id: 'a', side: 'local' }, { id: 'b', side: 'stage' }], meta: {}, causes: [], checks: {},
	entries: [{ id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'desktop', state: 'complete', artifacts: {
		screenshot: { state: 'complete', a: { src: 'runs/a/home.png' }, b: { src: 'runs/b/home.png' }, diff: { src: 'diff/home.png', ratio: 3.1, changed: true,
			size: { a: { width: 100, height: 200 }, b: { width: 100, height: 200 } }, regions: [{ x: 0, y: 100, width: 100, height: 100, pixels: 9 }] } },
		content: { state: 'complete' },
	} }] }],
	findings: [], ...extra,
});
const finding = (extra = {}) => ({ id: 'f1', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', ...extra });
const item = (findings = [finding()], extra = {}) => ({ targetId: 'home', title: 'Home', viewportId: 'desktop', artifact: 'screenshot', findings, ...extra });

describe('card thumbnail (DESIGN.md, Decision card)', () => {
	it('is the difference image at its change, else the compared side of the cell', () => {
		expect(cardThumb(report(), item(), SOURCE)).toEqual({ src: 'http://127.0.0.1:4173/reports/rep1/diff/home.png', position: '50% 75%', alt: 'Difference of Home at desktop' });
		expect(cardThumb(report(), item([], { artifact: 'content' }), SOURCE)).toEqual({ src: 'http://127.0.0.1:4173/reports/rep1/runs/b/home.png', position: '0% 0%', alt: 'Compared side of Home at desktop' });
	});
	it('is placed at the topmost notable change and not at the shifted rest of the page (R10.13, #563)', () => {
		const value = report();
		value.entries[0].viewports[0].artifacts.screenshot.diff.regions = [{ x: 0, y: 120, width: 100, height: 80, pixels: 1000 }, { x: 0, y: 0, width: 100, height: 10, pixels: 99 }, { x: 0, y: 40, width: 100, height: 20, pixels: 100 }];
		expect(cardThumb(value, item(), SOURCE).position).toBe('50% 25%');
	});
	it('gives none for a path that is not a plain relative PNG path, and without a complete screenshot', () => {
		for (const src of ['../x.png', '//evil.example/x.png', 'https://evil.example/x.png', 'javascript:alert(1)', 'a%2f..%2fx.png', 'x.svg', undefined]) {
			const value = report();
			value.entries[0].viewports[0].artifacts.screenshot.diff.src = src;
			expect(cardThumb(value, item(), SOURCE), String(src)).toBeNull();
		}
		const failed = report();
		failed.entries[0].viewports[0].artifacts.screenshot.state = 'failed';
		expect(cardThumb(failed, item([], { artifact: 'content' }), SOURCE)).toBeNull();
		expect(cardThumb(report(), item([], { viewportId: null, artifact: 'lint' }), SOURCE)).toBeNull();
	});
});

describe('signals of an item (DESIGN.md, Target list signals)', () => {
	const cell = (value) => value.entries[0].viewports[0];
	it('names an availability problem in words, HTTP first, with the full text', () => {
		const value = report();
		expect(availabilitySignal(value, item())).toBeNull();
		cell(value).availability = { a: 'ok', b: 'capture-error' };
		expect(availabilitySignal(value, item())).toEqual({ text: 'Capture error', title: 'Side B could not be captured.' });
		cell(value).availability = { a: 'http-error', b: 'capture-error' };
		expect(availabilitySignal(value, item())).toEqual({ text: 'HTTP error', title: 'Side A answered with an HTTP error status. Side B could not be captured.' });
		expect(availabilitySignal({ ...value, subject: { runId: 'b' } }, item()), 'one run has no sides').toBeNull();
		expect(availabilitySignal(value, item([], { viewportId: null }))).toBeNull();
		const notes = mount(ItemNotes, { props: { report: value, item: item([]) } });
		expect(notes.find('[data-availability-signal]').attributes('title')).toContain('Side A answered');
		expect(mount(ItemNotes, { props: { report: value, item: item([]), signals: false } }).find('[data-item-notes]').exists()).toBe(false);
	});
	it('shows the size line of a screenshot item only (R8.18)', () => {
		const value = report();
		expect(sizeSignal(value, item())).toBeNull();
		cell(value).artifacts.screenshot.diff.size = { a: { width: 100, height: 200 }, b: { width: 100, height: 150 } };
		expect(sizeSignal(value, item())).toBe('Size: A 100×200 px · B 100×150 px · height 25.0 %');
		expect(sizeSignal(value, item([], { artifact: 'content' }))).toBeNull();
		expect(changeLabel(value, item([], { change: 'pixel difference 3.1%' }))).toEqual({ text: 'pixel difference 3.1%', size: true });
		cell(value).ratio = 0;
		expect(changeLabel(value, item([], { change: 'pixel difference 0%' })), 'size stands alone for a ratio of 0').toEqual({ text: null, size: true });
		expect(mount(ItemNotes, { props: { report: value, item: item([]) } }).find('[data-size-signal]').text()).toContain('height 25.0 %');
	});
});

describe('cause of an item', () => {
	const causes = [{ id: 'c1', title: 'New font', known: true }, { id: 'c2', known: false }];
	it('names the cause that explains, and never lets a recorded cause read as an explanation (principle 1)', () => {
		expect(causeLines(report({ causes }), item([finding({ causeId: 'c1' })]))).toEqual(['Cause: New font']);
		const scoped = report({ causes: [{ ...causes[0], acceptance: 'recorded-evidence' }] });
		expect(causeLines(scoped, item([finding({ causeId: 'c1' })]))).toEqual(['The recorded cause New font does not explain this difference']);
		expect(causeLines(report({ causes }), item([finding({ causeId: 'c2' })]))).toEqual(['Possible cause: c2']);
	});
	it('never says that a cause explains what a standing record or an allowlist entry explains (R7.3, R9.12)', () => {
		const standing = [{ id: 's1', kind: 'update', sideA: 'local', sideB: 'stage', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', maxRatio: 4, cause: 'fluid-type', reason: 'Decided', ref: 'ADR 7', owner: 'team', status: 'active', ratio: 3.1 }];
		expect(causeLines(report({ causes, standing }), item([finding({ causeId: 'c2' })]))).toEqual(['Possible cause: c2']);
		expect(causeLines(report({ causes: [{ ...causes[0], acceptance: 'recorded-evidence' }], standing }), item([finding({ causeId: 'c1' })]))).toEqual(['The recorded cause New font does not explain this difference']);
		const absolute = report({ causes, checks: { lint: { basis: 'absolute', layer: 'package', title: 'Lint' } } });
		expect(causeLines(absolute, item([finding({ causeId: 'c1', checkId: 'lint', artifact: 'content', runId: 'b' })]))).toEqual(['The recorded cause New font does not explain this difference']);
		expect(causeLines(report({ causes }), item([finding({ causeId: 'c1', artifact: 'layout' })]))).toEqual(['The recorded cause New font does not explain this difference']);
	});
	it.each([[{ toString: null }], [''], [' '], [7], [null], [['x']]])('names the cause by its ID when its title is %j (R9.1 does not check titles)', (title) => {
		expect(causeLines(report({ causes: [{ id: 'c1', title, known: true }] }), item([finding({ causeId: 'c1' })]))).toEqual(['Cause: c1']);
	});
	it('counts the findings that name a cause, and says nothing without one', () => {
		expect(causeLines(report({ causes }), item([finding({ causeId: 'c2' }), finding({ id: 'f2' })]))).toEqual(['Possible cause: c2 (1 of 2 findings)']);
		expect(causeLines(report({ causes }), item())).toBeNull();
		expect(causeLines(report({ causes }), item([finding({ causeId: 'gone' })]))).toBeNull();
	});
	it('lists 3 causes and counts the rest', () => {
		const many = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, known: false }));
		const lines = causeLines(report({ causes: many }), item(many.map((cause, i) => finding({ id: `f${i}`, causeId: cause.id }))));
		expect(lines).toHaveLength(4);
		expect(lines[3]).toBe('2 more causes that this viewer does not show yet.');
	});
});

describe('the notes of an item', () => {
	it('keep no cause line of an earlier report, also when two causes have one title', async () => {
		const of = (titles) => {
			const causes = titles.map((title, i) => ({ id: `c${i}`, title, known: false }));
			return { report: report({ causes }), item: item(causes.map((cause, i) => finding({ id: `f${i}`, causeId: cause.id }))) };
		};
		const wrapper = mount(ItemNotes, { props: of(['A', 'X', 'X']) });
		await wrapper.setProps(of(['B', 'X', 'A']));
		expect(wrapper.findAll('[data-cause]').map((line) => line.text())).toEqual(['B', 'X', 'A'].map((title) => `Possible cause: ${title} (1 of 3 findings)`));
	});
});

describe('standing known difference (R9.15)', () => {
	const entry = { id: 's1', kind: 'update', sideA: 'local', sideB: 'stage', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', maxRatio: 4, cause: 'fluid-type', reason: 'Decided', ref: 'ADR 7', owner: 'team', status: 'due', ratio: 3.1 };
	it('shows the bound, the reason, the owner and the record of the entry that explains', () => {
		const result = standingNotes(report({ standing: [entry] }), item());
		expect(result).toEqual({ all: true, notes: [{ id: 's1', line: 'ratio 3.1% of max 4%', cause: 'fluid-type', reason: 'Decided', owner: 'team', ref: 'ADR 7', due: true }] });
	});
	it('never rounds a small ratio to 0 (#653)', () => {
		const value = report({ standing: [{ ...entry, ratio: 0.001 }] });
		value.entries[0].viewports[0].artifacts.screenshot.diff.ratio = 0.001;
		expect(standingNotes(value, item()).notes[0].line).toBe('ratio <0.01% of max 4%');
	});
	it('shows nothing for an entry out of its bound, and nothing when a known difference explains the finding', () => {
		expect(standingNotes(report({ standing: [{ ...entry, maxRatio: 2 }] }), item())).toEqual({ all: false, notes: [] });
		expect(standingNotes(report({ standing: [entry], causes: [{ id: 'c1', known: true }] }), item([finding({ causeId: 'c1' })])).notes).toEqual([]);
	});
});

describe('capture warnings of a cell (R5.11)', () => {
	it('gives the line of the cell, or none', () => {
		const value = report();
		expect(cellWarnings(value, item())).toBeNull();
		value.entries[0].viewports[0].warnings = { a: [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 7 }] };
		expect(cellWarnings(value, item())).toBe('A: LAZY_IMAGES_NOT_SWEPT (7) · B: none');
		expect(cellWarnings(value, item([], { viewportId: null }))).toBeNull();
	});
});
