// Pure model of the Page screen (R10.65, R10.66, R10.67, R4.4). The facts come from the shared functions of
// src/report/page.js, src/report/component.js and src/report/atlas.js. `tests --page` shares the component map, the cells and the time (R11.6, R11.32).
// Report data is untrusted: the views put every value in as text, and every link comes from buildRoute.
import { TEST_TYPES, lastFinished, timeFacts, typeCell } from '../../../src/report/atlas.js';
import { targetClass, targetState } from '../../../src/report/classify.js';
import { TARGET_SCOPE_ARTIFACTS, findingBasis } from '../../../src/report/catalog.js';
import { MAP_COMPONENT_ID } from '../../../src/report/component.js';
import { absoluteCoverage, absoluteFindings, pageContract, pageMap, styleguideResult } from '../../../src/report/page.js';
import { ALL_VIEWPORTS, absoluteLines, catalogRows } from './check-model.js';
import { allowlistRows, checkRow } from './evidence-model.js';
import { liveLinkOf } from './live-link.js';
import { ARTIFACTS, buildRoute } from './route.js';
import { SIDE_LABEL, strip, timeChart } from './component-model.js';
import { ADJACENT, TYPE_LABEL, cellHref, cellView, timeText } from './tests-model.js';

// The evidence types that have a value in the hash of R10.14 (R10.26).
const HASH_ARTIFACTS = new Set(ARTIFACTS);
const whole = (id) => id;
const pageOf = (report, id) => report.entries.find((entry) => entry.kind === 'page' && entry.id === id) ?? null;

// R10.65 item 1: one viewport and side of the map, with the styleguide result and the contract of each component.
function structureOf(report, entry) {
	// A component shows once for each viewport and side, so its result is read once.
	const results = new Map();
	const resultOf = (id) => {
		if (!results.has(id)) results.set(id, styleguideResult(report, id));
		return results.get(id);
	};
	// The contract is one class for the whole page (R10.65 item 1), so it is read once for each component too.
	const contracts = new Map();
	const contractOf = (id) => {
		if (!contracts.has(id)) contracts.set(id, pageContract(report, entry, id));
		return contracts.get(id);
	};
	return pageMap(report, entry, { cut: whole, limit: Infinity }).map((side) => {
		const measured = side.state === 'complete';
		return {
			viewportId: side.viewportId, side: side.side, label: SIDE_LABEL[side.side], state: side.state, measured, omitted: side.omitted ?? 0,
			items: (side.items ?? []).map((item) => {
				const result = resultOf(item.id);
				const contract = contractOf(item.id);
				return {
					id: item.id, count: item.count,
					href: MAP_COMPONENT_ID.test(item.id) ? buildRoute({ screen: 'component', id: item.id }) : null,
					result: result ? { view: cellView({ class: result.class, state: result.state }), byPrefix: result.byPrefix } : null,
					contract: contract ? cellView({ class: contract.class, state: contract.state }) : null,
				};
			}),
		};
	});
}

// R10.65 item 2: each cell opens the Evidence screen. A cell without a class opens its viewport and names no type, because
// the report has no evidence of that type there.
function testHref(reportId, report, entry, kind, cell, viewportId) {
	return cellHref(reportId, report, entry, kind, cell, viewportId)
		?? buildRoute({ screen: 'evidence', reportId, targetId: entry.id, viewportId, artifact: null }, { adjacent: reportId === ADJACENT });
}

// R10.65 item 2: the test types of the page, each with the state of R10.61 for each viewport and a link to its Evidence.
function testsOf(reportId, report, entry) {
	const viewports = entry.viewports.map((row) => row.id);
	const rows = [];
	for (const { kind, label } of TEST_TYPES) {
		if (typeCell(report, entry, kind).state === 'not-selected') continue;
		const targetScope = TARGET_SCOPE_ARTIFACTS.includes(kind);
		const cells = (targetScope ? [null] : viewports).map((viewportId) => {
			const cell = typeCell(report, entry, kind, viewportId);
			return { viewportId, view: cellView(cell), href: testHref(reportId, report, entry, kind, cell, viewportId ?? entry.viewports[0]?.id ?? null) };
		});
		rows.push({ kind, label, targetScope, cells });
	}
	return { viewports, rows };
}

// R10.65 item 2, R10.30: the check list of the absolute checks of the page, with the row of the Evidence screen. A
// finding of an oracle item is "oracle".
function checkList(reportId, report, entry) {
	return absoluteFindings(report, entry).map((finding, index) => {
		const row = checkRow(report, finding, index);
		const oracle = entry.judge === 'oracle';
		const viewportId = finding.viewportId ?? entry.viewports[0]?.id ?? null;
		return {
			...row, word: oracle ? 'oracle' : row.word, status: oracle ? 'oracle' : row.explained ? 'explained' : 'unexplained',
			href: typeof finding.id === 'string' ? buildRoute({ screen: 'evidence', reportId, targetId: entry.id, viewportId,
				// A tab belongs to a viewport, so a finding of the whole item names no type.
				artifact: finding.viewportId != null && HASH_ARTIFACTS.has(finding.artifact) ? finding.artifact : null, findingId: finding.id }, { adjacent: reportId === ADJACENT }) : null,
		};
	});
}

// R10.65 item 2: the list holds absolute checks only. The catalog of an item also names a relative check with a finding.
function absoluteCatalog(report, entry) {
	const { fired, other } = catalogRows(report, entry, ALL_VIEWPORTS);
	return { fired: fired.filter((row) => findingBasis(report, { checkId: row.id }) === 'absolute'), other };
}

// R8.6, R8.7: the sentences about the absolute checks. "No finding" stands only for a check that was measured. A result
// that is not complete can still hold findings of the checks that ended (R9.10), so its sentence does not deny them.
function checkSentences(report, entry, found) {
	const { ran, unmeasured, unrecorded, gaps } = absoluteCoverage(report, entry);
	const name = ({ kind, viewportId, state }) => [TYPE_LABEL[kind] ?? kind, viewportId, state].filter(Boolean).join(' ');
	const lines = [];
	if (!found && ran) lines.push(unmeasured.length || unrecorded.length || gaps.length ? 'No finding in the absolute checks with a complete result.' : 'No finding of an absolute check on this page in this run.');
	if (!found && !ran && !unmeasured.length && !unrecorded.length && !gaps.length) lines.push('This run had no absolute check on this page.');
	if (unmeasured.length) lines.push(`Not complete, so findings can be absent from this list: ${unmeasured.map(name).join(', ')}.`);
	for (const { viewportId, state, kinds } of gaps) lines.push(`${viewportId} has no result of ${kinds.map((kind) => TYPE_LABEL[kind] ?? kind).join(', ')}${state === 'complete' ? '' : `, and its measurement is ${state}`}, so findings can be absent from this list.`);
	if (unrecorded.length) lines.push(`The report does not record which checks ran: ${unrecorded.map(name).join(', ')}.`);
	return lines;
}

/**
 * The Page screen for `#page/<id>`. Returns null while no report of the history loads, and `{ missing: true }` when the
 * last finished run holds no target of kind `page` with that id (R10.67).
 */
export function pageView(history, id) {
	const at = lastFinished(history);
	if (at < 0) return null;
	const { reportId, report } = history[at];
	const entry = pageOf(report, id);
	if (!entry) return { missing: true, reportId };
	const time = timeFacts(history, at, id);
	const structure = structureOf(report, entry);
	const checks = checkList(reportId, report, entry);
	return {
		// R10.75: "Open in Live" at the first viewport of the page.
		liveHref: liveLinkOf(report, entry.id, entry.viewports[0]?.id),
		reportId, generated: report.meta.generated, id, title: typeof entry.title === 'string' ? entry.title : null,
		view: cellView({ class: targetClass(report, entry), state: targetState(entry) }),
		// R10.64 item 3: a report without `components` on any row has no map at all.
		hasMap: report.entries.some((item) => item.viewports.some((row) => row.components)),
		structure,
		tests: testsOf(reportId, report, entry), checks, checkNotes: checkSentences(report, entry, checks.length > 0), allowed: allowlistRows(report, entry.id),
		// R10.65 item 2, R10.30: the state of each result and the checks of the catalog, over every viewport of the page.
		results: absoluteLines(report, entry, ALL_VIEWPORTS), catalog: absoluteCatalog(report, entry),
		chart: timeChart(history, at, id), time, timeText: timeText(time, { adjacent: reportId === ADJACENT }),
		strip: strip(history, (other) => {
			const item = pageOf(other, id);
			return item ? targetClass(other, item) : undefined;
		}, (other) => pageOf(other, id)),
	};
}
