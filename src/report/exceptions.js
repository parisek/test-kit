// The exception model of one check (R9.23, R9.24, #526, #576): the cells of the check by group, and the facts of the report
// that differ between the failing and the matching cells. Pure: no DOM, no file system (R4.4). `query --exceptions` and
// the Exceptions screen of the 2.0 viewer use these functions, so both give the same cells and counts (R10.44, R11.6).
// The report is untrusted and adapted; the caller gives the reader of the sidecars.
import { validateBehaviorComparison } from '../behavior/compare.js';
import { artifactState, artifactIndex, findingIsExplained, findingsFor } from './classify.js';
import { behaviorCheckId } from './catalog.js';
import { markCut } from './cut.js';

// The comparisons whose findings have no `checkId` (R8.11).
export const CHECKLESS = Object.freeze(['screenshot', 'html', 'status']);
// R9.24: the facts, in their fixed order. `components` and `steps` are list facts.
export const FACTS = Object.freeze(['viewportId', 'viewportWidth', 'kind', 'group', 'pathPrefix', 'availabilityB', 'components', 'steps']);
const LIST_FACTS = new Set(['components', 'steps']);
const AVAILABILITY = new Set(['ok', 'http-error', 'capture-error', 'unknown']);
// R9.24: the sidecar bounds of the `steps` fact.
export const MAX_SIDECAR_BYTES = 2 * 1024 * 1024;
export const MAX_SIDECARS_BYTES = 64 * 1024 * 1024;
// R9.25: values of one fact.
const MAX_VALUES = 20;
const MAX_PATH_PREFIX = 64;
export const EXCEPTIONS_NOTE = 'The facts describe a correlation between the cells where the check fails and where it matches, not a cause.';

// The first segment of a path: `/blog` for `/blog/post`, `/` for the root (R9.24). A path that is not a string has none.
function pathPrefix(path) {
	if (typeof path !== 'string') return null;
	const segment = path.split(/[?#]/)[0].split('/').find((part) => part !== '');
	return segment === undefined ? '/' : `/${segment}`.slice(0, MAX_PATH_PREFIX);
}

// Does an artifact index select the check? A catalog check: `scope.checks` lists it (R9.10). An index without `scope`
// makes no claim (a version 2 report, R9.1): it counts when its kind can hold the check.
function selects(kind, index, check, kinds) {
	if (CHECKLESS.includes(check)) return kind === check;
	if (Array.isArray(index?.scope?.checks)) return index.scope.checks.includes(check);
	return kinds.has(kind);
}

// The rule of `artifactClass`: a content artifact or an absolute result with no executed check has no class.
const ranNoCheck = (kind, index) => (kind === 'content' || index?.result) && !((index?.diff?.checks ?? index?.result?.checks) > 0);

const findingOf = (check) => (finding) => CHECKLESS.includes(check) ? finding.artifact === check && finding.checkId == null : finding.checkId === check;

// R9.23: each cell of the check in report order: `group`, `findings` (their count), `own` (all of them), `open` (its unexplained findings) and
// `artifact`, the first artifact that selects the check.
export function exceptionCells(report, check) {
	const isOfCheck = findingOf(check);
	const findings = report.findings.filter(isOfCheck);
	// The kinds of artifact that can hold the check: of its findings, and of the indexes whose scope lists it.
	const kinds = new Set(findings.map((finding) => finding.artifact));
	for (const entry of report.entries) for (const artifacts of [entry.artifacts, ...(entry.viewports ?? []).map((row) => row.artifacts)]) {
		for (const [kind, index] of Object.entries(artifacts ?? {})) if (index?.scope?.checks?.includes?.(check)) kinds.add(kind);
	}
	// The findings of one target at a time: a report can hold many of both.
	const byTarget = new Map();
	for (const finding of findings) {
		if (!byTarget.has(finding.targetId)) byTarget.set(finding.targetId, []);
		byTarget.get(finding.targetId).push(finding);
	}
	const cells = [];
	for (const entry of report.entries) {
		const mine = byTarget.get(entry.id) ?? [];
		const scopes = [...(entry.viewports ?? []).map((row) => ({ viewportId: row.id, row, artifacts: row.artifacts ?? {} })), { viewportId: null, row: null, artifacts: entry.artifacts ?? {} }];
		for (const { viewportId, row, artifacts } of scopes) {
			const selected = Object.entries(artifacts).filter(([kind, index]) => selects(kind, index, check, kinds));
			if (!selected.length) continue;
			// The findings of the cell, as the shared classifier reads them (R11.6): at viewport scope a finding of a
			// viewport artifact with no `viewportId` counts for every viewport; at target scope only a finding with no
			// `viewportId` of an artifact selected there.
			const own = viewportId === null
				? mine.filter((finding) => finding.viewportId == null && selected.some(([kind]) => kind === finding.artifact))
				: findingsFor({ findings: mine }, entry.id, { viewportId });
			const open = own.filter((finding) => !findingIsExplained(report, finding));
			const scoped = selected.some(([, index]) => Array.isArray(index?.scope?.checks)) || CHECKLESS.includes(check);
			let group;
			// R8.7, R11.6: an artifact that is not complete, or that ran no check (an empty check set), measured nothing.
			if (selected.some(([kind]) => artifactState(entry, viewportId, kind) !== 'complete' || ranNoCheck(kind, artifactIndex(entry, viewportId, kind)))) group = 'unmeasured';
			// R11.6: a target that judges by oracle has the class oracle, never match or unexplained.
			else if (entry.judge === 'oracle') group = 'unmeasured';
			else if (open.length) group = 'failing';
			else if (own.length) group = 'explained';
			// An index without scope makes no claim of selection: no finding there is not a match (R9.23).
			// Equal status evidence is not proof of a match (R6.1): a status cell with no finding has no class.
			else group = scoped && check !== 'status' ? 'matching' : 'unmeasured';
			cells.push({ entry, row, viewportId, group, findings: own.length, own, open, artifact: selected[0][0] });
		}
	}
	return cells;
}

// R9.24: the facts of one cell, from the report only; `steps` from the behavior sidecar of the cell.
function factsOf(report, cell) {
	const { entry, row, viewportId } = cell;
	const width = viewportId === null ? null : report.meta?.viewports?.find?.((item) => item?.id === viewportId)?.width;
	const availability = report.pair && row ? row.availability?.b : undefined;
	const components = row?.components?.b?.state === 'complete' ? row.components.b.items.map((item) => item.id) : null;
	return {
		viewportId,
		viewportWidth: Number.isFinite(width) ? width : null,
		kind: typeof entry.kind === 'string' ? entry.kind : null,
		group: typeof entry.group === 'string' ? entry.group : null,
		pathPrefix: pathPrefix(entry.path),
		availabilityB: AVAILABILITY.has(availability) ? availability : null,
		components,
	};
}

// Counts each value of each fact per group. A list fact counts each item; a fact a cell does not hold is the value null.
function tally(cells, names) {
	const facts = new Map(names.map((name) => [name, new Map()]));
	for (const cell of cells) for (const name of names) {
		const value = cell.facts[name];
		const values = LIST_FACTS.has(name) && Array.isArray(value) ? [...new Set(value)] : [value];
		for (const item of values) {
			const key = JSON.stringify(item);
			const counts = facts.get(name);
			if (!counts.has(key)) counts.set(key, { value: item, failing: 0, matching: 0 });
			counts.get(key)[cell.group] += 1;
		}
	}
	return facts;
}

export function countCells(cells) {
	const counts = { failing: 0, explained: 0, matching: 0, unmeasured: 0 };
	for (const cell of cells) counts[cell.group] += 1;
	return counts;
}

// The facts compare the failing and the matching cells.
const comparedCells = (cells) => cells.filter((cell) => cell.group === 'failing' || cell.group === 'matching');
export const hasSteps = (check) => check.startsWith('behavior.');

// R9.24: the `steps` fact of a behavior check: the changed or failed steps of its contract, from the behavior sidecar of
// each compared cell. `read(src, { maxBytes, budget })` resolves to the parsed JSON and rejects for a file that fails its
// rules; a file past the bound of all sidecars sets `budget.over`, and the reading stops there. The result maps a cell to
// its list of steps; a cell that is not in the map was not read, and `unread` counts those cells.
export async function readSteps(cells, check, read) {
	const budget = { read: 0, max: MAX_SIDECARS_BYTES, over: false };
	const values = new Map();
	let unread = 0;
	for (const cell of comparedCells(cells)) {
		const src = cell.row?.artifacts?.behavior?.diff?.src;
		if (budget.over || typeof src !== 'string') { unread += 1; continue; }
		try {
			const detail = validateBehaviorComparison(await read(src, { maxBytes: MAX_SIDECAR_BYTES, budget }));
			values.set(cell, detail.steps.filter((step) => step.contract && behaviorCheckId(step.contract) === check && (step.state === 'changed' || step.state === 'failed')).map((step) => step.id));
		} catch { unread += 1; }
	}
	return { values, unread };
}

/**
 * R9.24, R9.25: the facts that differ between the failing and the matching cells, the one that separates them best first,
 * each with at most 20 values. `hidden` names the facts whose values have the same share in both groups, and `empty` those
 * of them for which no compared cell holds a value. `steps` is the
 * `values` of `readSteps`, or null for a check that has no steps.
 */
export function exceptionFacts(report, cells, steps = null) {
	const compared = comparedCells(cells).map((cell) => ({ group: cell.group, facts: { ...factsOf(report, cell), ...(steps ? { steps: steps.get(cell) ?? null } : {}) } }));
	const names = FACTS.filter((name) => name !== 'steps' || steps !== null);
	const tallied = tally(compared, names);
	// Shares compare as integers: failing / F against matching / M.
	const { failing: F, matching: M } = countCells(compared);
	const comparable = F > 0 && M > 0;
	const hidden = [], shown = [];
	for (const name of names) {
		const values = [...tallied.get(name).values()];
		if (comparable && values.every((item) => item.failing * M === item.matching * F)) { hidden.push(name); continue; }
		// One value at a time: the list can hold more values than a call takes arguments.
		const spread = comparable ? values.reduce((most, item) => Math.max(most, Math.abs(item.failing / F - item.matching / M)), 0) : 0;
		values.sort((x, y) => y.failing - x.failing || y.matching - x.matching);
		const listed = values.slice(0, MAX_VALUES).map((item) => ({ value: typeof item.value === 'string' ? markCut(item.value) : item.value, failing: item.failing, matching: item.matching }));
		shown.push({ name, spread, fact: { name, values: listed, ...(values.length > MAX_VALUES ? { valuesOmitted: values.length - MAX_VALUES } : {}) } });
	}
	// A cell with an empty list adds no value, so a fact that differs can hold null only: `empty` names hidden facts alone.
	const empty = hidden.filter((name) => [...tallied.get(name).values()].every((item) => item.value === null));
	// The fact that most separates the groups comes first; equal facts keep their fixed order.
	if (comparable) shown.sort((x, y) => y.spread - x.spread);
	return { facts: shown.map((item) => item.fact), hidden, empty, comparable };
}
