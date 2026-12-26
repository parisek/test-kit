// The Component screen, the run strip and the component map facts (R10.64, R10.66, R6.52, R11.30, #577).
// Pure: no DOM, no file system (R4.4). `tests --component`, `query --components` and the 2.0 viewer (`frontend-next/`)
// use these functions, so a person and an agent see the same facts (R11.6).
// Report data is untrusted: every ID is matched against the report, every list is bounded by the report bounds.
import { artifactClass, artifactState, cellClass, cellState, targetClass, findingsFor, findingIsExplained, WORST_FIRST } from './classify.js';
import { BEHAVIOR_PREFIX, TARGET_SCOPE_ARTIFACTS } from './catalog.js';
import { typeCell, TEST_TYPES } from './atlas.js';
import { markCut, wasCut } from './cut.js';

const rank = (value) => WORST_FIRST.indexOf(value ?? 'unclassified');
const STATE_ORDER = ['failed', 'incompatible', 'missing'];
const worst = (classes) => classes.reduce((best, item) => (rank(item) < rank(best) ? item : best), classes[0]);

// R11.30: a component ID is a safe ID (R13.52).
export const COMPONENT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
// R6.51: a component ID of the map.
export const MAP_COMPONENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

// The targets of a component: kind `component`, ID equal to the component or a variant `ID--...` (R13.52).
// A prefix match can be a variant or another component whose ID holds `--`, so it says so.
export function componentMatch(targetId, component) {
	if (targetId === component) return {};
	return typeof targetId === 'string' && targetId.startsWith(`${component}--`) ? { byPrefix: true } : null;
}

// R10.64: the entries of one report that are targets of the component, in report order.
export function componentEntries(report, component) {
	const found = [];
	for (const entry of report?.entries ?? []) {
		const match = entry.kind === 'component' ? componentMatch(entry.id, component) : null;
		if (match) found.push({ entry, match });
	}
	return found;
}

// The class of a finding by the shared rules (R11.6).
const findingClass = (report, target, finding) => target.judge === 'oracle' ? 'oracle' : findingIsExplained(report, finding) ? 'explained' : 'unexplained';
const named = (id) => ({ id: markCut(id), ...(wasCut(id) ? { idTruncated: true } : {}) });

// The `behavior.<name>` contracts that the scope of a target lists (R11.30).
export function targetContracts(entry) {
	const contracts = new Set();
	for (const row of entry.viewports) for (const id of row.artifacts?.behavior?.scope?.checks ?? []) {
		if (typeof id === 'string' && id.startsWith(BEHAVIOR_PREFIX)) contracts.add(id.slice(BEHAVIOR_PREFIX.length));
	}
	return [...contracts].sort();
}

// R11.30: one target of the component in one report. Pure.
export function reportTarget(report, entry, match) {
	const viewports = entry.viewports.map((row) => ({ viewportId: markCut(row.id), ...(wasCut(row.id) ? { idTruncated: true } : {}),
		class: cellClass(report, entry, row.id), state: cellState(entry, row.id), durations: row.durations ?? null }));
	const artifacts = [];
	for (const row of entry.viewports) for (const [kind, index] of Object.entries(row.artifacts ?? {})) artifacts.push({ artifact: kind, viewportId: markCut(row.id), state: index?.state ?? 'missing' });
	for (const [kind, index] of Object.entries(entry.artifacts ?? {})) artifacts.push({ artifact: kind, viewportId: null, state: index?.state ?? 'missing' });
	// Check IDs come from the untrusted report: a map without a prototype keeps `constructor` and others as plain keys.
	const checks = Object.create(null);
	for (const finding of findingsFor(report, entry.id)) {
		const id = typeof finding.checkId === 'string' ? finding.checkId : finding.artifact;
		checks[id] ??= { unexplained: 0, explained: 0, oracle: 0 };
		checks[id][findingClass(report, entry, finding)]++;
	}
	const { id, idTruncated } = named(entry.id);
	return { targetId: id, ...(idTruncated ? { idTruncated } : {}), ...match, class: targetClass(report, entry), viewports, artifacts, checks, contracts: targetContracts(entry) };
}

// R10.64 item 2: the class of one `behavior.<name>` contract over the targets of a component in one report, by the
// shared classifier (R11.6): on each viewport whose behavior scope lists the contract, the class of the behavior
// artifact with the findings of that check only (state first, executed checks, oracle judge). The worst class wins.
// `undefined` when no target lists the contract.
export function contractClass(report, entries, name) {
	const checkId = `${BEHAVIOR_PREFIX}${name}`;
	const classes = [];
	const states = [];
	// The shared classifier reads the findings of the report: a view of the report that holds only the findings of this
	// check gives the class of the contract with every other rule unchanged.
	const only = { ...report, findings: (report.findings ?? []).filter((finding) => finding.checkId === checkId) };
	for (const entry of entries) for (const row of entry.viewports) {
		if (!(row.artifacts?.behavior?.scope?.checks ?? []).includes(checkId)) continue;
		classes.push(artifactClass(only, entry, row.id, 'behavior'));
		states.push(artifactState(entry, row.id, 'behavior'));
	}
	if (!classes.length) return undefined;
	return { class: worst(classes), state: STATE_ORDER.find((state) => states.includes(state)) ?? 'complete' };
}

// R10.66: a run strip. One mark for each report of the history, oldest at the left. `markOf(report)` gives the class
// of the scope in that report (a string or null for unclassified), or `undefined` when the report does not hold it.
export function runStrip(history, markOf) {
	return [...history].reverse().map((item) => {
		if (!item?.report) return { reportId: item?.reportId ?? null, mark: 'gap', word: 'not read' };
		const value = markOf(item.report);
		if (value === undefined) return { reportId: item.reportId, mark: 'absent', word: 'not in this run' };
		return { reportId: item.reportId, mark: 'class', class: value, word: value ?? 'unclassified' };
	});
}

// R10.66: the sentence of a strip: "match × 9, then unexplained in this run (last mark)". `here`
// names the run of the last mark when it is not the shown one (Evidence of an older report).
export function stripSentence(marks, here = 'in this run') {
	if (!marks.length) return 'no run in the history';
	const groups = [];
	for (const mark of marks) {
		const last = groups.at(-1);
		if (last && last.word === mark.word) last.count++;
		else groups.push({ word: mark.word, count: 1, class: mark.mark === 'class' });
	}
	return groups.map((group, index) => {
		const end = index === groups.length - 1;
		if (end && group.count === 1) return group.class ? `${group.word} ${here} (last mark)` : `${group.word} (last mark)`;
		return `${group.word} × ${group.count}${end ? ' (last mark)' : ''}`;
	}).join(', then ');
}

// R10.66: the number of changes of class between marks of a strip. A gap mark breaks no run (R10.64 "least stable").
export function stripChanges(marks) {
	const classes = marks.filter((mark) => mark.mark === 'class').map((mark) => mark.word);
	return classes.slice(1).filter((word, index) => word !== classes[index]).length;
}

// R10.64: the class of the component in one report: the worst class over its targets, or `undefined` without a target.
export function componentClass(report, component) {
	const found = componentEntries(report, component);
	return found.length ? worst(found.map(({ entry }) => targetClass(report, entry))) : undefined;
}

// R10.64 item 2: the class of one test type over the targets of a component in one report, or `undefined` when no
// target indexes the type.
export function componentTypeClass(report, component, kind) {
	const cells = componentEntries(report, component).map(({ entry }) => typeCell(report, entry, kind)).filter((cell) => cell.state !== 'not-selected');
	return cells.length ? worst(cells.map((cell) => cell.class)) : undefined;
}

// R10.64 item 2: the test types and contracts of the component in one report, in the order of R10.61, then the
// contracts by name. Each row names the viewports where it runs, its last class and its state.
export function componentTests(report, component) {
	const found = componentEntries(report, component).map(({ entry }) => entry);
	const rows = [];
	for (const { kind, label } of TEST_TYPES) {
		const cells = found.map((entry) => ({ entry, cell: typeCell(report, entry, kind) })).filter((item) => item.cell.state !== 'not-selected');
		if (!cells.length) continue;
		// R10.61: a type at target scope has one cell for the target and no viewport.
		const viewports = TARGET_SCOPE_ARTIFACTS.includes(kind) ? [] : [...new Set(cells.flatMap(({ entry }) => entry.viewports.filter((row) => row.artifacts?.[kind]).map((row) => row.id)))];
		const states = cells.map((item) => item.cell.state);
		const value = worst(cells.map((item) => item.cell.class));
		// R10.61 item 1: the coverage counts the viewports (or target cells) with the shown class over all targets.
		const coverage = cells.reduce((sum, item) => ({ count: sum.count + (item.cell.class === value ? item.cell.coverage.count : 0), of: sum.of + item.cell.coverage.of }), { count: 0, of: 0 });
		rows.push({ id: kind, kind, label, viewports, targetScope: TARGET_SCOPE_ARTIFACTS.includes(kind), class: value, coverage,
			state: STATE_ORDER.find((state) => states.includes(state)) ?? 'complete' });
	}
	const names = [...new Set(found.flatMap(targetContracts))].sort();
	for (const name of names) {
		const result = contractClass(report, found, name);
		const checkId = `${BEHAVIOR_PREFIX}${name}`;
		const viewports = [...new Set(found.flatMap((entry) => entry.viewports.filter((row) => (row.artifacts?.behavior?.scope?.checks ?? []).includes(checkId)).map((row) => row.id)))];
		const title = report.checks?.[checkId]?.title;
		rows.push({ id: checkId, kind: 'behavior', contract: name, label: `Behavior contract ${name}`, title: typeof title === 'string' ? title : null,
			viewports, class: result.class, state: result.state });
	}
	return rows;
}

// R10.64 item 1: what the report indexes for the targets of the component: artifacts, checks and contracts. No score.
export function componentSetUp(report, component) {
	const found = componentEntries(report, component).map(({ entry }) => entry);
	const artifacts = new Set();
	const checks = new Set();
	for (const entry of found) {
		for (const row of entry.viewports) {
			for (const kind of Object.keys(row.artifacts ?? {})) artifacts.add(kind);
			for (const id of row.artifacts?.behavior?.scope?.checks ?? []) if (typeof id === 'string') checks.add(id);
			for (const index of Object.values(row.artifacts ?? {})) for (const id of index?.scope?.checks ?? []) if (typeof id === 'string') checks.add(id);
		}
		for (const kind of Object.keys(entry.artifacts ?? {})) artifacts.add(kind);
		for (const finding of findingsFor(report, entry.id)) if (typeof finding.checkId === 'string') checks.add(finding.checkId);
	}
	return {
		artifacts: TEST_TYPES.map((type) => type.kind).filter((kind) => artifacts.has(kind)),
		checks: [...checks].filter((id) => !id.startsWith(BEHAVIOR_PREFIX)).sort(),
		contracts: [...new Set(found.flatMap(targetContracts))].sort(),
	};
}

// R6.52: the rows of a report that carry the component map, and the sides of the map.
export function mapRows(report) {
	const rows = [];
	for (const entry of report?.entries ?? []) for (const row of entry.viewports) {
		if (row.components) rows.push({ targetId: entry.id, viewportId: row.id, components: row.components });
	}
	return rows;
}
export const mapSides = (report) => (report?.subject !== undefined && report?.pair === undefined ? ['b'] : ['a', 'b']);

// R6.52: a side is measured when its map is complete and its list was not cut.
export const sideMeasured = (side) => side?.state === 'complete' && (side?.omitted ?? 0) === 0;

// R6.52 "where used": the cells of one side whose map lists the component, and the cells whose map does not count as
// "not used" (not complete, cut, or with no capture entry). IDs stay whole; the caller cuts them for its answer.
export function usedOn(rows, key, component) {
	const used = [];
	const targets = new Set();
	for (const row of rows) {
		const side = row.components[key];
		const item = side?.state === 'complete' ? side.items.find((entry) => entry.id === component) : undefined;
		if (!item) continue;
		targets.add(row.targetId);
		used.push({ targetId: row.targetId, viewportId: row.viewportId, count: item.count });
	}
	const unmeasured = rows.filter((row) => !sideMeasured(row.components[key])).map((row) => {
		const side = row.components[key];
		return { targetId: row.targetId, viewportId: row.viewportId, state: side?.state ?? null, omitted: side?.omitted ?? 0 };
	});
	return { targets: targets.size, used, unmeasured };
}

// R10.64: whether a component ID is listed by the map of any row of the report.
export const inMap = (report, component) => mapRows(report).some((row) => Object.values(row.components).some((side) => side?.state === 'complete' && side.items.some((item) => item.id === component)));
