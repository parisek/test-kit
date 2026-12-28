// Pure facts of "Run details" in the context column (R10.21, R4.4): the runs of the report with their side, state, time,
// duration, tools and settle recipe (the Run info of 1.x, R10.21, R5.4), the full scope lists (R4.5), the components without a fixture, and the problems of the captures, each with
// every cell that it names. The 1.x run summary shows the same facts. Report data is untrusted: the view shows every
// value as text.
import { noFixtureIds, reportScope } from '../../../src/report/scope.js';
import { cellWarningsText, sanitizeWarnings } from '../../../src/report/warnings.js';
import { droppedNotListed, droppedWarnings } from '../../../src/report/dropped.js';
import { titleOf } from './title.js';

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const text = (value) => (typeof value === 'string' && value.trim() ? value : null);
// Undefined when the report holds no such key, null when the run was not measured (R6.41): two different facts (R10.21).
const duration = (run) => (run?.durationMs === undefined ? undefined : Number.isSafeInteger(run.durationMs) && run.durationMs >= 0 ? run.durationMs : null);

// R8.3: a pair shows its noise floor, in percent of the pixels as the ratio of a screenshot. An unmeasured floor is null,
// never 0. A report of one run has no pair, so it has no floor.
export function noiseFloor(report) {
	if (!report?.pair) return undefined;
	const floor = report.meta?.noiseFloor;
	return typeof floor === 'number' && Number.isFinite(floor) && floor >= 0 ? floor : null;
}

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// The settle recipe in words (R5.4, R5.8): the viewer shows no raw JSON (PRODUCT.md). A key that this viewer does not
// know keeps its own name, so the recipe is never shorter than the report says.
const SETTINGS = [['waitMs', 'Wait'], ['selectors', 'Wait for'], ['masks', 'Masks'], ['disableMotion', 'Motion'], ['reveal', 'Reveal steps'],
	['lazyImages', 'Lazy images'], ['pin', 'Pinned as static'], ['afterSweep', 'Wait for after the lazy images'], ['hide', 'Hidden']];
const ON_OFF = { disableMotion: ['off', 'on'], lazyImages: ['loaded by scrolling the page', 'no scrolling'] };
const ODD = 'a value that this viewer cannot read';
const word = (value) => {
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	if (isPlain(value) && typeof value.action === 'string' && typeof value.selector === 'string') return `${value.action} ${value.selector}`;
	return ODD;
};
function settingValues(key, value) {
	if (key === 'waitMs' && typeof value === 'number') return [`${value} ms`];
	if (Object.hasOwn(ON_OFF, key) && typeof value === 'boolean') return [ON_OFF[key][value ? 0 : 1]];
	if (Array.isArray(value)) return value.length ? value.map(word) : ['none'];
	return [word(value)];
}
/** The settings of a recipe as rows of a name and its values, or no row when the report holds no recipe. */
export function settleRows(recipe, place = '') {
	if (typeof recipe === 'string' && recipe.trim()) return [{ name: `${place}Recipe`, values: [recipe] }];
	if (!isPlain(recipe)) return [];
	const known = SETTINGS.filter(([key]) => Object.hasOwn(recipe, key));
	const other = Object.keys(recipe).filter((key) => !SETTINGS.some(([name]) => name === key)).map((key) => [key, key]);
	return [...known, ...other].map(([key, name]) => ({ name: `${place}${name}`, values: settingValues(key, recipe[key]) }));
}
// The recipes that single targets set (R5.8), each row with its target, and with the side when it is for one side.
const overrideRows = (targets) => (Array.isArray(targets) ? targets : []).filter(isPlain).flatMap((target) => [
	...settleRows(target.settle, `${word(target.id)} · `),
	...Object.entries(isPlain(target.settleBySide) ? target.settleBySide : {}).flatMap(([side, recipe]) => settleRows(recipe, `${word(target.id)} · side ${side} · `)),
]);
// Some reports hold the tools in `meta` only: these are the tools of the whole report, and `ownTools` is then false.
const toolsOf = (report, run) => {
	const tools = run?.tools ?? report.meta?.tools;
	return Array.isArray(tools) ? tools.filter((tool) => isPlain(tool) && text(tool.name)).map((tool) => [tool.name, text(tool.version)].filter(Boolean).join(' ')) : [];
};

/** The runs of a report: run A and run B of a pair, or the one run of a subject report (R9.7). */
export function runFacts(report) {
	const named = report.subject ? [['Checked run', report.subject.runId]] : [['A, baseline', report.pair?.aRunId], ['B, compared run', report.pair?.bRunId]];
	return named.map(([part, id]) => {
		const run = (report.runs ?? []).find((entry) => entry?.id === id);
		const settings = isPlain(run?.settings) ? run.settings : {};
		const sides = isPlain(settings.sides) ? settings.sides : {};
		const own = typeof run?.side === 'string' && Object.hasOwn(sides, run.side) ? sides[run.side] : null;
		// The import of a design applies no settle recipe, also not the one of a target (R8.15).
		const design = own?.kind === 'design';
		return {
			part, id, side: text(run?.side), label: text(run?.label), state: text(run?.state), at: text(run?.at), durationMs: duration(run), settingsHash: text(run?.settingsHash),
			tools: toolsOf(report, run), ownTools: Array.isArray(run?.tools), settle: settleRows(own?.settle ?? run?.settle), overrides: design ? [] : overrideRows(settings.targets), design,
		};
	});
}

// A selection holds `targets` and `viewports`; an absent axis selects all of it.
const selection = (value, none) => (value ? ['targets', 'viewports'].map((axis) => `${axis}: ${value[axis] ? value[axis].join(', ') : 'all'}`).join(' · ') : none);

/** The full lists behind the scope line (#287, #290). A full report without a skipped component has none. */
export function scopeRows(report) {
	const scope = reportScope(report);
	const without = noFixtureIds(report);
	const sides = report.subject ? [['Selection of the run', scope?.a ?? scope?.b]] : [['Selection of run A', scope?.a], ['Selection of run B', scope?.b]];
	return [
		...(scope ? [
			['Compared targets', scope.targetIds.join(', ')],
			['Compared viewports', scope.viewportIds.join(', ')],
			...sides.map(([name, value]) => [name, selection(value, 'full run, no selection')]),
			['Filter of this comparison', selection(scope.filter, 'no filter')],
		] : []),
		...(without.length ? [['Components without a fixture', without.join(', ')]] : []),
	].map(([name, value]) => ({ name, value }));
}

const PROBLEMS = new Map([['http-error', 'HTTP error'], ['capture-error', 'capture error']]);
const SIDES = ['a', 'b'];

/**
 * The problems of the captures, each with a sentence that counts and the cells it names: declared viewports that an item
 * does not hold, sides that did not answer well, capture warnings (R5.11) and aborted fonts and stylesheets (R3.8). None
 * of them is a class or a verdict. An empty problem is left out.
 */
export function captureNotes(report) {
	// A subject report has one run (R9.7), so its lists name no side.
	const prefix = (side) => (report.subject ? '' : `${side.toUpperCase()}: `);
	const cells = (report.entries ?? []).flatMap((target) => (target.viewports ?? []).map((row) => ({ target, row, place: `${titleOf(target)} · ${row.id}` })));
	// The project entry has no viewport rows, so it has none to miss.
	const absent = (report.entries ?? []).filter((target) => target.kind !== 'project').flatMap((target) => (report.meta?.viewports ?? [])
		.filter((viewport) => !(target.viewports ?? []).some((row) => row.id === viewport.id)).map((viewport) => ({ place: `${titleOf(target)} · ${viewport.id}`, text: 'absent' })));
	// A subject report has no sides A and B, so it has no availability problem (R11.6), as in `summary`.
	const availability = report.subject ? [] : cells.map(({ row, place }) => ({ place, text: SIDES.filter((side) => PROBLEMS.has(row.availability?.[side]))
		.map((side) => `${prefix(side)}${PROBLEMS.get(row.availability[side])}`).join(' · ') })).filter((cell) => cell.text);
	const valid = (row) => SIDES.map((side) => sanitizeWarnings(row.warnings?.[side])).filter((list) => list.length);
	const warnings = cells.map(({ row, place }) => ({ place, captures: valid(row).length,
		text: report.subject ? valid(row).flat().map((item) => `${item.code} (${item.count})`).join(', ') : cellWarningsText(row) })).filter((cell) => cell.captures);
	// The scope line counts a warning on A and on B as two (R5.11). A capture is one side of one cell, so the two agree.
	const captures = warnings.reduce((sum, cell) => sum + cell.captures, 0);
	const aborted = new Map();
	let requests = 0;
	for (const item of droppedWarnings(report)) {
		const key = `${item.side} ${item.resourceType} ${item.origin}`;
		const group = aborted.get(key) ?? { place: `${prefix(item.side)}${item.resourceType} from ${item.origin}`, count: 0 };
		group.count += item.count;
		requests += item.count;
		aborted.set(key, group);
	}
	const cut = droppedNotListed(report);
	return [
		{ id: 'absent', title: `${plural(absent.length, 'viewport measurement')} absent`, note: null, items: absent },
		{ id: 'availability', title: `${plural(availability.length, 'viewport measurement')} with an availability problem`, note: null, items: availability },
		{ id: 'warnings', title: `${plural(captures, 'capture')} with a warning`, note: null, items: warnings },
		{ id: 'aborted', title: requests ? `${plural(requests, 'font or stylesheet request')} aborted${cut ? `, ${cut} more not listed` : ''}` : `${plural(cut, 'aborted request')} not listed`,
			note: ['The captures recorded these aborted requests. The page may show a fallback font or miss a stylesheet on that side.',
				cut ? `${plural(cut, 'aborted request is', 'aborted requests are')} not listed in the captures, and can be fonts or stylesheets too.` : null].filter(Boolean).join(' '),
			items: [...aborted.values()].map(({ place, count }) => ({ place, text: plural(count, 'request') })) },
	].filter((part) => part.items.length || (part.id === 'aborted' && cut));
}
