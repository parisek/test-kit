// Pure facts of "Run details" in the context column (R10.21, R4.4): the runs of the report with their side, time and
// duration, the full scope lists (R4.5), the components without a fixture, and the problems of the captures, each with
// every cell that it names. The 1.x run summary shows the same facts. Report data is untrusted: the view shows every
// value as text.
import { noFixtureIds, reportScope } from '../../../src/report/scope.js';
import { cellWarningsText } from '../../../src/report/warnings.js';
import { droppedNotListed, droppedWarnings } from '../../../src/report/dropped.js';

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const text = (value) => (typeof value === 'string' && value.trim() ? value : null);
const duration = (run) => (Number.isSafeInteger(run?.durationMs) && run.durationMs >= 0 ? run.durationMs : null);

/** The runs of a report: run A and run B of a pair, or the one run of a subject report (R9.7). */
export function runFacts(report) {
	const named = report.subject ? [['Checked run', report.subject.runId]] : [['A, baseline', report.pair?.aRunId], ['B, compared run', report.pair?.bRunId]];
	return named.map(([part, id]) => {
		const run = (report.runs ?? []).find((entry) => entry?.id === id);
		return { part, id, side: text(run?.side), label: text(run?.label), at: text(run?.at), durationMs: duration(run) };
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

const PROBLEMS = { 'http-error': 'HTTP error', 'capture-error': 'capture error' };

/**
 * The problems of the captures, each with a sentence that counts and the cells it names: declared viewports that an item
 * does not hold, sides that did not answer well, capture warnings (R5.11) and aborted fonts and stylesheets (R3.8). None
 * of them is a class or a verdict. An empty problem is left out.
 */
export function captureNotes(report) {
	const cells = (report.entries ?? []).flatMap((target) => (target.viewports ?? []).map((row) => ({ target, row, place: `${target.title ?? target.id} · ${row.id}` })));
	// The project entry has no viewport rows, so it has none to miss.
	const absent = (report.entries ?? []).filter((target) => target.kind !== 'project').flatMap((target) => (report.meta?.viewports ?? [])
		.filter((viewport) => !(target.viewports ?? []).some((row) => row.id === viewport.id)).map((viewport) => ({ place: `${target.title ?? target.id} · ${viewport.id}`, text: 'absent' })));
	const availability = cells.map(({ row, place }) => ({ place, text: ['a', 'b'].filter((side) => Object.hasOwn(PROBLEMS, row.availability?.[side] ?? ''))
		.map((side) => `${side.toUpperCase()}: ${PROBLEMS[row.availability[side]]}`).join(' · ') })).filter((cell) => cell.text);
	const warnings = cells.map(({ row, place }) => ({ place, text: cellWarningsText(row) })).filter((cell) => cell.text);
	const aborted = new Map();
	let requests = 0;
	for (const item of droppedWarnings(report)) {
		const key = `${item.side} ${item.resourceType} ${item.origin}`;
		const group = aborted.get(key) ?? { place: `${item.side.toUpperCase()}: ${item.resourceType} from ${item.origin}`, count: 0 };
		group.count += item.count;
		requests += item.count;
		aborted.set(key, group);
	}
	const cut = droppedNotListed(report);
	return [
		{ id: 'absent', title: `${plural(absent.length, 'viewport measurement')} absent`, note: null, items: absent },
		{ id: 'availability', title: `${plural(availability.length, 'cell')} with an availability problem`, note: null, items: availability },
		{ id: 'warnings', title: `${plural(warnings.length, 'cell')} with a capture warning`, note: null, items: warnings },
		{ id: 'aborted', title: `${plural(requests, 'font or stylesheet request')} aborted`,
			note: ['The page may show a fallback font or miss a stylesheet on that side. A remote side aborts every request to another origin.',
				cut ? `${plural(cut, 'more aborted request is', 'more aborted requests are')} not listed in the captures, and can be fonts or stylesheets too.` : null].filter(Boolean).join(' '),
			items: [...aborted.values()].map(({ place, count }) => ({ place, text: plural(count, 'request') })) },
	].filter((part) => part.items.length || (part.id === 'aborted' && cut));
}
