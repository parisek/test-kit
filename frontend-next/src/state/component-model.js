// Pure model of the Component screen (R10.64, R10.66, R10.67, R4.4). The facts come from the shared functions of
// src/report/component.js and src/report/atlas.js, which `tests --component` and `query --components` use too (R11.6).
// Report data is untrusted: the views put every value in as text, and every link comes from buildRoute.
import { lastFinished, timeFacts } from '../../../src/report/atlas.js';
import { targetClass, targetState } from '../../../src/report/classify.js';
import {
	COMPONENT_ID, MAP_COMPONENT_ID, componentEntries, componentSetUp, componentTests, componentTypeClass, contractClass, inMap, mapRows, mapSides,
	runStrip, sideMeasured, stripChanges, stripSentence, usedOn,
} from '../../../src/report/component.js';
import { buildRoute } from './route.js';
import { ADJACENT, TYPE_LABEL, cellView, timeText } from './tests-model.js';

// The evidence types that have a value in the hash of R10.14 (R10.26).
const HASH_ARTIFACTS = new Set(['screenshot', 'html', 'status', 'content', 'behavior', 'lighthouse']);
export const SORTS = [['type', 'Type'], ['unstable', 'Least stable']];
export const SIDE_LABEL = { a: 'Side A', b: 'Side B' };

// R10.66: the Evidence link of one mark: the first target of the scope in that report, its first viewport row that
// indexes the type (or its first row, or no viewport for a target without rows), and the type when the hash has a value for it.
export function evidenceHref(reportId, entry, kind = null) {
	const row = (kind && entry.viewports.find((item) => item.artifacts?.[kind])) || entry.viewports[0];
	return buildRoute({ screen: 'evidence', reportId, targetId: entry.id, viewportId: row?.id ?? null, artifact: kind && HASH_ARTIFACTS.has(kind) ? kind : null }, { adjacent: reportId === ADJACENT });
}

// R10.66: a strip with a link on each mark of a report that holds the scope, and its sentence. `entryOf(report)` gives
// the entry that the link opens.
export function strip(history, markOf, entryOf, kind = null) {
	const marks = runStrip(history, markOf).map((mark) => {
		if (mark.mark !== 'class') return { ...mark, href: null };
		const report = history.find((item) => item.reportId === mark.reportId)?.report;
		const entry = report ? entryOf(report) : null;
		return { ...mark, status: mark.class ?? 'unclassified', href: entry ? evidenceHref(mark.reportId, entry, kind) : null };
	});
	return { marks, sentence: stripSentence(marks), changes: stripChanges(marks) };
}

const typeTarget = (component, kind) => (report) => componentEntries(report, component).map(({ entry }) => entry)
	.find((entry) => entry.viewports.some((row) => row.artifacts?.[kind]) || entry.artifacts?.[kind]) ?? null;
// The entry of a contract mark: the first target whose behavior scope lists the contract.
const contractTarget = (component, checkId) => (report) => componentEntries(report, component).map(({ entry }) => entry)
	.find((entry) => entry.viewports.some((row) => (row.artifacts?.behavior?.scope?.checks ?? []).includes(checkId))) ?? null;

// R10.64 item 2: the checks of one type that the scope of the targets lists, with the catalog title where the report
// names one (R8.10). A behavior contract row names its own check.
function checksOf(report, entries, kind) {
	const ids = new Set();
	for (const entry of entries) for (const row of entry.viewports) for (const id of row.artifacts?.[kind]?.scope?.checks ?? []) {
		if (typeof id === 'string' && !(kind === 'behavior' && id.startsWith('behavior.'))) ids.add(id);
	}
	return [...ids].sort().map((id) => {
		const title = report.checks?.[id]?.title;
		return typeof title === 'string' ? title : id;
	});
}

// R10.64, R10.67: says that the report holds the component, as a target or in its map.
export const holdsComponent = (report, component) => (COMPONENT_ID.test(component) && componentEntries(report, component).length > 0) || (MAP_COMPONENT_ID.test(component) && inMap(report, component));

/**
 * The Component screen for `#component/<id>`. Returns null while no report of the history loads, `{ missing: true }`
 * when the last finished run holds no target of the component and its map lists no such component (R10.67).
 */
export function componentView(history, component, { sort = 'type' } = {}) {
	const at = lastFinished(history);
	if (at < 0) return null;
	const { reportId, report } = history[at];
	// R10.64: the targets need a safe ID, as `tests --component` takes it (R11.30); a component of the map has the ID
	// form of R6.51, as `query --components --component` takes it.
	const found = COMPONENT_ID.test(component) ? componentEntries(report, component) : [];
	if (!holdsComponent(report, component)) return { missing: true, reportId };
	const entries = found.map(({ entry }) => entry);
	const targets = found.map(({ entry, match }) => {
		const time = timeFacts(history, at, entry.id);
		const value = targetClass(report, entry);
		return {
			targetId: entry.id, byPrefix: Boolean(match.byPrefix), view: cellView({ class: value, state: targetState(entry) }),
			href: evidenceHref(reportId, entry), time, timeText: timeText(time, { adjacent: reportId === ADJACENT }),
			strip: strip(history, (other) => {
				const item = other.entries.find((candidate) => candidate.id === entry.id);
				return item ? targetClass(other, item) : undefined;
			}, (other) => other.entries.find((candidate) => candidate.id === entry.id) ?? null),
		};
	});
	const tests = componentTests(report, component).map((row) => {
		// contractClass gives `{ class, state }` or undefined; an unclassified contract has class null and keeps its mark.
		const contractMark = (other) => contractClass(other, componentEntries(other, component).map(({ entry }) => entry), row.contract);
		const markOf = row.contract
			? (other) => { const result = contractMark(other); return result === undefined ? undefined : result.class; }
			: (other) => componentTypeClass(other, component, row.kind);
		return {
			...row, label: row.contract ? row.label : TYPE_LABEL[row.kind] ?? row.kind,
			checks: row.contract ? [row.title ?? row.id] : checksOf(report, entries, row.kind),
			view: cellView({ class: row.class, state: row.state, coverage: row.coverage }),
			strip: strip(history, markOf, row.contract ? contractTarget(component, row.id) : typeTarget(component, row.kind), row.kind),
		};
	});
	if (sort === 'unstable') tests.sort((x, y) => y.strip.changes - x.strip.changes);
	const setUp = componentSetUp(report, component);
	const rows = mapRows(report);
	const where = rows.length ? mapSides(report).map((key) => {
		const result = usedOn(rows, key, component);
		const kinds = new Map(report.entries.map((entry) => [entry.id, entry.kind]));
		// R10.64 item 3: the pages whose map lists the component.
		const used = result.used.filter((item) => kinds.get(item.targetId) === 'page');
		return {
			key, label: SIDE_LABEL[key], targets: new Set(used.map((item) => item.targetId)).size,
			used: used.map((item) => ({ ...item, href: buildRoute({ screen: 'page', id: item.targetId }) })),
			unmeasured: result.unmeasured,
			// The count is a count of pages, so only page cells make it a lower bound. The list names every target (R10.64).
			pagesUnmeasured: result.unmeasured.filter((item) => kinds.get(item.targetId) === 'page').length,
			pagesMeasured: rows.filter((row) => kinds.get(row.targetId) === 'page' && sideMeasured(row.components[key])).length,
		};
	}) : null;
	return {
		reportId, generated: report.meta.generated, component,
		targets,
		setUp: { ...setUp, labels: setUp.artifacts.map((kind) => TYPE_LABEL[kind] ?? kind) }, tests, where,
	};
}
