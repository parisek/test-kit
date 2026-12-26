// Pure model of the comparison facts of the Live page (R10.72, R10.73, R4.4). The facts come from report data, never
// from a frame (R10.76). Report data is untrusted: every ID is matched against the report, every value goes in as
// text, and every link comes from buildRoute.
import { MAP_COMPONENT_ID } from '../../../src/report/component.js';
import { buildRoute } from './route.js';

const entryOf = (report, targetId) => report?.entries?.find((entry) => entry.id === targetId) ?? null;
const rowOf = (entry, viewportId) => entry?.viewports?.find((row) => row.id === viewportId) ?? null;

/**
 * R10.73: the comparison report of the Live page. With an adjacent report.json it is that report; else the newest
 * report of the history walk of R10.60 (at most 10, newest first) that loads and holds the shown target and viewport.
 * Returns `{ reportId, report, entry, row }` or null ("no comparison of this page yet").
 */
export function comparisonOf({ adjacentReport = null, history = [] } = {}, targetId, viewportId) {
	const candidates = adjacentReport ? [{ reportId: null, report: adjacentReport }] : history.filter((item) => item?.report);
	for (const { reportId, report } of candidates) {
		const entry = entryOf(report, targetId);
		const row = rowOf(entry, viewportId);
		if (row) return { reportId, report, entry, row };
	}
	return null;
}

/**
 * R10.60, R10.73: what the walk did not read, so the line never reads as the whole truth: the newer reports that are gaps, or
 * every gap and every omitted report when no report holds the shown cell. Null when nothing is missing.
 */
export function comparisonGaps(walk, comparison) {
	const history = walk?.history ?? [];
	const at = comparison ? history.findIndex((item) => item.reportId === comparison.reportId) : history.length;
	const gaps = history.slice(0, Math.max(0, at)).filter((item) => item.gap).length;
	const reports = (n, word) => `${n} ${word}${n === 1 ? 'report' : 'reports'}`;
	if (comparison) return gaps ? `${reports(gaps, 'newer ')} could not be read.` : null;
	const parts = [];
	if (gaps) parts.push(`${reports(gaps, '')} could not be read.`);
	if (walk?.reportsOmitted) parts.push(`${reports(walk.reportsOmitted, 'older ')} ${walk.reportsOmitted === 1 ? 'was' : 'were'} not read: the history reads at most 64 MiB of reports.`);
	return parts.length ? parts.join(' ') : null;
}

/** R10.73: the line that names the comparison report, with the Evidence link of the shown cell. */
export function comparisonLine(comparison, { adjacent = false } = {}) {
	if (!comparison) return null;
	const { reportId, report, entry, row } = comparison;
	const generated = typeof report.meta?.generated === 'string' ? report.meta.generated : null;
	const href = buildRoute({ screen: 'evidence', reportId, targetId: entry.id, viewportId: row.id }, { adjacent });
	return { generated, href };
}

// The report side ('a' or 'b') whose run has the side of the config: the later run when both have it, as a pair of
// `before` and `after` on one side does.
function reportSide(report, sideId) {
	const runSide = (runId) => report.runs?.find((run) => run.id === runId)?.side ?? null;
	const keys = report.pair ? [['b', report.pair.bRunId], ['a', report.pair.aRunId]] : [['b', report.subject?.runId ?? null]];
	for (const [key, runId] of keys) if (runId && runSide(runId) === sideId) return key;
	return null;
}

/**
 * R10.72: the components panel for the shown sides. `null` without a comparison report. `{ noMap: true }` when no row
 * of the report has `components`. Else one item for each shown side: `state` is `absent` ("not in the last run"),
 * `unmeasured` ("not measured") or `complete` with the items sorted by ID, each with its `#component/<id>` link.
 */
export function componentsPanel(comparison, sides) {
	if (!comparison) return null;
	const { report, row } = comparison;
	if (!report.entries.some((entry) => entry.viewports.some((item) => item.components))) return { noMap: true };
	return {
		noMap: false,
		sides: sides.map(({ label, id }) => {
			const key = reportSide(report, id);
			if (!key) return { label, id, state: 'absent' };
			const value = row.components?.[key];
			if (!value || value.state !== 'complete' || !Array.isArray(value.items)) return { label, id, state: 'unmeasured' };
			const items = value.items.filter((item) => typeof item?.id === 'string' && MAP_COMPONENT_ID.test(item.id) && Number.isSafeInteger(item.count))
				.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
				.map((item) => ({ id: item.id, count: item.count, href: buildRoute({ screen: 'component', id: item.id }) }));
			const omitted = Number.isSafeInteger(value.omitted) && value.omitted > 0 ? value.omitted : 0;
			return { label, id, state: 'complete', items, omitted };
		}),
	};
}
