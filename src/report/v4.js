// Report schema 4 (R9.28, #530): the adapter from version 3 and the checks of the keys that version 4 adds.
// Pure: no DOM, no file system (R4.4). Every new key is optional. An absent key is valid and means "not measured".
import { isHash } from '../rules/model.js';
import { ARTIFACT_KINDS, isPlain } from './catalog.js';
import { CLASSES } from './classify.js';

const STATES = ['complete', 'missing', 'failed', 'incompatible'];
// R6.51: a component ID, the limits of one list and of one report. "Sorted by ID" is JavaScript code-unit order.
const COMPONENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_COMPONENT_ITEMS = 500;
const MAX_COMPONENT_COUNT = 100_000;
const MAX_REPORT_COMPONENTS = 20_000;
// R9.22: the statuses of a delta item, the keys of the counts, and the item limit.
const DELTA_ITEM_STATUSES = ['new', 'changed', 'open', 'gone', 'unmeasured', 'explained', 'fixed'];
const DELTA_COUNTS = ['fixed', 'new', 'changed', 'open', 'explained', 'unmeasured', 'unchanged', 'added', 'gone', 'skipped'];
const MAX_DELTA_ITEMS = 500;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// Version 3 to version 4 (R9.28). Version 4 is additive: the step sets the version and adds no key,
// so every new fact of a converted report is unmeasured (absent), never 0.
export function adaptV3(input) {
	return { ...input, schemaVersion: 4 };
}

const count = (value) => Number.isSafeInteger(value) && value >= 0;
const shortText = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
const isoTime = (value) => typeof value === 'string' && ISO_TIME.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
const exactKeys = (value, required, optional = []) => isPlain(value)
	&& required.every((key) => Object.hasOwn(value, key))
	&& Object.keys(value).every((key) => required.includes(key) || optional.includes(key));

// The sides of a row fact: `{ a, b }` in a pair report, `{ b }` in a subject report (R6.41, R6.51).
const sidesOf = (subject) => (subject ? ['b'] : ['a', 'b']);

// R6.41, R6.42: a duration in whole milliseconds from 0 to 24 hours, or null when it was not measured.
const MAX_DURATION_MS = 86_400_000;
const duration = (value) => value === null || (count(value) && value <= MAX_DURATION_MS);

// R6.51: one side of the component map, or null when the run holds no capture entry for the cell.
function componentSide(side) {
	if (side === null) return { ok: true, items: 0 };
	if (!exactKeys(side, ['state', 'items'], ['omitted', 'diagnostic'])) return { ok: false };
	if (!['complete', 'missing', 'failed'].includes(side.state)) return { ok: false };
	if (side.diagnostic !== undefined && !shortText(side.diagnostic, 1000)) return { ok: false };
	if (side.omitted !== undefined && !count(side.omitted)) return { ok: false };
	const items = side.items;
	if (!Array.isArray(items) || items.length > MAX_COMPONENT_ITEMS) return { ok: false };
	let previous = null;
	for (const item of items) {
		if (!exactKeys(item, ['id', 'count']) || typeof item.id !== 'string' || !COMPONENT_ID.test(item.id)
			|| !Number.isSafeInteger(item.count) || item.count < 1 || item.count > MAX_COMPONENT_COUNT) return { ok: false };
		// Sorted by ID, each ID once.
		if (previous !== null && !(previous < item.id)) return { ok: false };
		previous = item.id;
	}
	// A list that is not complete holds no measured component.
	if (side.state !== 'complete' && items.length) return { ok: false };
	return { ok: true, items: items.length };
}

function validDeltaRuns(runs) {
	const one = (value) => (exactKeys(value, ['aRunId', 'bRunId']) && shortText(value.aRunId, 200) && shortText(value.bRunId, 200))
		|| (exactKeys(value, ['runId']) && shortText(value.runId, 200));
	return exactKeys(runs, ['a', 'b']) && (runs.a === null || one(runs.a)) && one(runs.b);
}

function validDeltaItem(item) {
	if (!exactKeys(item, ['status', 'targetId', 'viewportId', 'artifact', 'stateA', 'stateB', 'classA', 'classB'], ['ratio'])) return false;
	if (!DELTA_ITEM_STATUSES.includes(item.status) || !shortText(item.targetId, 200) || !ARTIFACT_KINDS.includes(item.artifact)) return false;
	if (item.viewportId !== null && !shortText(item.viewportId, 200)) return false;
	if (![item.stateA, item.stateB].every((state) => state === null || STATES.includes(state))) return false;
	if (![item.classA, item.classB].every((value) => value === null || CLASSES.includes(value))) return false;
	// R9.21: a screenshot item carries `ratio: { a, b }`; an item of another artifact has none.
	if ((item.artifact === 'screenshot') !== (item.ratio !== undefined)) return false;
	if (item.ratio !== undefined) {
		const ratio = (value) => value === null || (Number.isFinite(value) && value >= 0 && value <= 100);
		if (!exactKeys(item.ratio, ['a', 'b']) || !ratio(item.ratio.a) || !ratio(item.ratio.b)) return false;
	}
	return true;
}

// R9.22: the stored delta of `after --delta` and `diff --since`.
function validDelta(delta) {
	if (!exactKeys(delta, ['schemaVersion', 'state', 'since', 'runs', 'baselineChanged', 'counts', 'items', 'itemsOmitted'], ['diagnostic'])) return false;
	if (delta.schemaVersion !== 1 || !['complete', 'incompatible'].includes(delta.state)) return false;
	// R9.20: the diagnostic names both values of the first failed condition, which can be a list of target IDs.
	// The size of the whole report bounds it (R9.2), so only its type is checked here.
	if (delta.diagnostic !== undefined && (typeof delta.diagnostic !== 'string' || !delta.diagnostic.length)) return false;
	if (!exactKeys(delta.since, ['reportId', 'generated']) || (delta.since.reportId !== null && !shortText(delta.since.reportId, 200)) || (delta.since.generated !== null && !isoTime(delta.since.generated))) return false;
	if (!validDeltaRuns(delta.runs) || typeof delta.baselineChanged !== 'boolean') return false;
	// R9.22: `since.generated` and `runs.a` are null together, and only when no report A was found: then `since.reportId`
	// is null too and the state is incompatible. The reader of the delta refuses a report A without a valid time.
	const noReportA = delta.since.generated === null;
	if (noReportA !== (delta.runs.a === null) || (noReportA && (delta.since.reportId !== null || delta.state !== 'incompatible' || delta.baselineChanged))) return false;
	if (!Array.isArray(delta.items) || delta.items.length > MAX_DELTA_ITEMS || !count(delta.itemsOmitted)) return false;
	// An incompatible delta has a diagnostic, no counts and no items: it never reads as "nothing changed".
	if (delta.state === 'incompatible') return delta.diagnostic !== undefined && delta.counts === null && delta.items.length === 0 && delta.itemsOmitted === 0;
	if (!exactKeys(delta.counts, DELTA_COUNTS) || !DELTA_COUNTS.every((key) => count(delta.counts[key]))) return false;
	return delta.items.every(validDeltaItem);
}

// Checks each key of version 4 by the rules of its requirement (R9.28). It adds a problem for a key of the wrong shape.
export function validateV4Keys(report, { subject }, problems) {
	for (const run of report.runs) {
		if (!isPlain(run)) continue;
		if (run.settingsHash !== undefined && !isHash(run.settingsHash)) problems.push('runs[].settingsHash must be a sha256 hash.');
		if (run.durationMs !== undefined && !duration(run.durationMs)) problems.push('runs[].durationMs must be whole milliseconds or null.');
	}
	const binding = (artifact) => {
		if (isPlain(artifact) && artifact.binding !== undefined && !isHash(artifact.binding)) problems.push('An artifact binding must be a sha256 hash.');
	};
	let components = 0;
	for (const target of report.entries) {
		if (!isPlain(target)) continue;
		for (const artifact of Object.values(isPlain(target.artifacts) ? target.artifacts : {})) binding(artifact);
		for (const row of Array.isArray(target.viewports) ? target.viewports : []) {
			if (!isPlain(row)) continue;
			for (const artifact of Object.values(isPlain(row.artifacts) ? row.artifacts : {})) binding(artifact);
			if (row.durations !== undefined && !(exactKeys(row.durations, sidesOf(subject)) && sidesOf(subject).every((side) => duration(row.durations[side])))) {
				problems.push('A row durations value must name each side with whole milliseconds or null.');
			}
			if (row.components !== undefined) {
				const sides = exactKeys(row.components, sidesOf(subject)) ? sidesOf(subject).map((side) => componentSide(row.components[side])) : [{ ok: false }];
				if (sides.some((side) => !side.ok)) problems.push('Invalid row components.');
				else components += sides.reduce((sum, side) => sum + side.items, 0);
			}
		}
	}
	if (components > MAX_REPORT_COMPONENTS) problems.push('A report holds at most 20000 component items.');
	if (report.meta?.componentsOmitted !== undefined && !count(report.meta.componentsOmitted)) problems.push('meta.componentsOmitted must be a non-negative integer.');
	if (report.delta !== undefined && !validDelta(report.delta)) problems.push('Invalid delta.');
}
