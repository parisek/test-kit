// Pure model of the Tests atlas (R10.60, R10.61, R10.62, R10.63, R4.4). The facts come from the shared functions of
// src/report/atlas.js, which `tests --atlas` uses too (R11.32): the viewer and the CLI show the same rows.
// Report data is untrusted: the views put every value in as text.
import { adaptReport } from '../../../src/report/model.js';
import { HISTORY_BYTES, TEST_TYPES, atlasModel, historyIds, lastFinished, timeFacts, typeCell, walkHistory } from '../../../src/report/atlas.js';
import { reportPath } from './index-list.js';
import { ARTIFACTS, buildRoute } from './route.js';
import { classifySource } from './source.js';
import { formatDuration } from './runs-model.js';
import { layerColumns } from './layer-model.js';

export const TYPE_LABEL = Object.fromEntries(TEST_TYPES.map((type) => [type.kind, type.label]));
export const FILTER_LABELS = [
	['all', 'Everything'], ['not-selected', 'Nothing selected'], ['no-design', 'No design check'],
	['differences', 'With differences'], ['slower', 'Slower than usual'],
];
// The evidence types that have a value in the hash (R10.26). Another type opens the Evidence screen of
// the target and the viewport with an empty artifact segment (R10.63).
const HASH_ARTIFACTS = new Set(ARTIFACTS);

// R10.60: the rows of index.json for the history walk. An unavailable row (its path is not its own) is a gap.
export const historyItems = (index) => (index?.reports ?? []).map((row) => ({ id: row.id, path: row.available ? reportPath(row.id) : null }));

// R10.60: the key of the walk: the report ids it reads and whether each is available. A new key reads it again.
export const historyKey = (index) => historyIds(historyItems(index)).map((item) => `${item.id}:${item.gap ? 0 : 1}`).join(',');

const bytesOf = (text) => new TextEncoder().encode(text).length;

// R10.60: the history walk of the viewer. `get(path)` resolves { status, text }. `cache` keeps each read report in the
// memory of the page, by report id. Each read is the report of its validated id (R10.13), never a path of the file.
export function readHistory(index, get, cache = new Map(), onStep = () => {}) {
	// The cache keeps only the reports of the current walk (at most 10).
	const keep = new Set(historyIds(historyItems(index)).map((item) => item.id));
	for (const id of [...cache.keys()]) if (!keep.has(id)) cache.delete(id);
	const read = async (id, bytesLeft) => {
		if (cache.has(id)) return cache.get(id);
		const response = await get(reportPath(id));
		const bytes = bytesOf(response.text ?? '');
		if (bytes > bytesLeft) throw Object.assign(new Error('over budget'), { overBudget: true });
		const result = classifySource(response.status, response.text);
		if (result.kind !== 'data') throw Object.assign(new Error('unreadable'), { bytes });
		let report;
		try { report = adaptReport(result.data); } catch { throw Object.assign(new Error('invalid'), { bytes }); }
		const value = { report, bytes };
		cache.set(id, value);
		return value;
	};
	return walkHistory(historyItems(index), read, { onStep });
}

// R10.60: the newer reports of index.json than the last finished run that are gaps, with their time.
export function unreadNewer(index, history) {
	const last = lastFinished(history);
	const ids = (last < 0 ? history : history.slice(0, last)).filter((item) => item.gap).map((item) => item.reportId);
	return ids.map((id) => ({ id, createdAt: index?.reports.find((row) => row.id === id)?.createdAt ?? null }));
}

// R10.61: the words of a cell. `status` drives the dot color; a class is always a word with its dot.
export function cellView(cell) {
	if (cell.state === 'not-selected') return { kind: 'not-selected', word: 'not selected' };
	if (cell.state === 'no-instance') return { kind: 'no-instance', word: '—' };
	if (cell.state === 'cannot-run') return { kind: 'cannot-run', word: 'cannot run' };
	const word = cell.class ?? 'unclassified';
	return {
		kind: 'class', word, status: word,
		coverage: cell.coverage && cell.coverage.of > 1 ? `${cell.coverage.count}/${cell.coverage.of}` : null,
		// R10.61 item 2, DESIGN.md Colors: the word is "incomplete"; the R8.7 state goes in a `title`.
		incomplete: cell.state !== 'complete' ? cell.state : null,
	};
}

// R10.62: "3.1 s · median 2.6 s · +19 %", "no median yet (2 runs)" or "not measured" (DESIGN.md: `null` is "not measured").
export function timeText(facts, { adjacent = false } = {}) {
	if (!facts || facts.ms === null) return 'not measured';
	const time = formatDuration(facts.ms);
	// R10.60: an adjacent report has no history, so it has no median.
	if (adjacent) return `${time} · the median needs the store of the project`;
	if (facts.median === null) return `${time} · no median yet (${facts.medianOf} ${facts.medianOf === 1 ? 'run' : 'runs'})`;
	if (facts.change === null) return `${time} · median ${formatDuration(facts.median)}`;
	const sign = facts.change > 0 ? '+' : '';
	return `${time} · median ${formatDuration(facts.median)} · ${sign}${facts.change} %`;
}

// R10.63: the viewport of a cell link: the selected viewport, or the first viewport row with the shown class.
function cellViewport(report, entry, kind, cell, viewportId) {
	if (viewportId) return viewportId;
	const rows = entry.viewports.filter((row) => row.artifacts?.[kind]);
	const match = rows.find((row) => (typeCell(report, { ...entry, viewports: [row] }, kind).class ?? null) === (cell.class ?? null));
	return (match ?? rows[0] ?? entry.viewports[0])?.id ?? null;
}

// The id of the adjacent report.json in the memory of the page (R10.60). Its links have the adjacent form (R10.23).
export const ADJACENT = '';

// R10.63, R10.26: the Evidence link of a cell. Null when no link can be built.
export function cellHref(reportId, report, entry, kind, cell, viewportId) {
	if (!['class'].includes(cellView(cell).kind)) return null;
	const viewport = cellViewport(report, entry, kind, cell, viewportId);
	return buildRoute({ screen: 'evidence', reportId, targetId: entry.id, viewportId: viewport, artifact: HASH_ARTIFACTS.has(kind) ? kind : null }, { adjacent: reportId === ADJACENT });
}

// R10.63: No design check: a component row whose `layout` artifact no report of the history indexes.
export function hasDesignCheck(history, targetId) {
	return history.some((item) => item.report?.entries.some((entry) => entry.id === targetId
		&& (entry.viewports.some((row) => row.artifacts?.layout) || entry.artifacts?.layout)));
}

const searchable = (value) => (typeof value === 'string' ? value.toLowerCase() : '');

// The whole atlas of the last finished run of `history`, for the route of `#tests`. Returns null when the history
// holds no report that is not a gap. `layers` holds the sidecars read for the layer columns (state/viewer.js).
export function testsView(history, { filter = null, viewport = null, q = null } = {}, layers = null) {
	const at = lastFinished(history);
	if (at < 0) return null;
	const { reportId, report } = history[at];
	const viewports = (report.meta.viewports ?? []).map((item) => item.id).filter((id) => typeof id === 'string');
	const viewportId = viewport && viewports.includes(viewport) ? viewport : null;
	const model = atlasModel(report, { viewportId });
	// R10.85: the sidecars that the page read count only for the report that shows.
	const site = layerColumns(report, { viewportId, sidecars: layers?.reportId === reportId ? layers : {} });
	const entries = new Map(report.entries.map((entry) => [entry.id, entry]));
	const rows = model.rows.map((row) => {
		const entry = entries.get(row.targetId);
		const time = timeFacts(history, at, row.targetId);
		return {
			...row,
			href: buildRoute({ screen: row.kind, id: row.targetId }),
			cells: model.columns.map((kind) => ({ kind, cell: row.cells[kind], view: cellView(row.cells[kind]), href: cellHref(reportId, report, entry, kind, row.cells[kind], viewportId) })),
			layers: site.cellsOf(row),
			time, timeText: timeText(time),
			designCheck: row.kind === 'component' ? hasDesignCheck(history, row.targetId) : true,
		};
	});
	const needle = typeof q === 'string' ? q.trim().toLowerCase() : '';
	const kept = rows.filter((row) => {
		if (needle && !searchable(row.targetId).includes(needle) && !searchable(row.title).includes(needle)) return false;
		if (filter === 'not-selected') return row.cells.some((item) => item.view.kind === 'not-selected');
		if (filter === 'no-design') return row.kind === 'component' && !row.designCheck;
		if (filter === 'differences') return row.cells.some((item) => item.cell.class === 'unexplained');
		if (filter === 'slower') return row.time.slower === true;
		return true;
	});
	// R10.63: the "cannot run" rows show with Everything; with No design check those of components without a layout record.
	// Every other filter names a fact that they do not have.
	const cannotRun = model.cannotRun.filter((item) => (!filter || filter === 'all'
		|| (filter === 'no-design' && item.kind === 'component' && !hasDesignCheck(history, item.targetId)))
		&& (!needle || searchable(item.targetId).includes(needle)));
	const project = Object.entries(model.project).map(([kind, cell]) => ({ kind, label: TYPE_LABEL[kind] ?? kind, view: cellView(cell), href: cellHref(reportId, report, entries.get('@project'), kind, cell, null) }));
	return {
		reportId, generated: report.meta.generated, viewports, viewportId,
		viewportUnknown: Boolean(viewport) && !viewportId,
		columns: model.columns.map((kind) => ({ kind, label: TYPE_LABEL[kind] ?? kind })),
		layers: site.columns.map(({ id, label, href, reading }) => ({ id, label, href, reading })),
		rows: kept, project,
		cannotRun,
		// R10.61 item 4: a component cannot run row follows the component rows; a `page--<id>` row follows the page rows.
		body: [
			...kept.filter((row) => row.kind === 'component').map((row) => ({ type: 'row', row })),
			...cannotRun.filter((item) => item.kind === 'component').map((item) => ({ type: 'cannot-run', item })),
			...kept.filter((row) => row.kind !== 'component').map((row) => ({ type: 'row', row })),
			...cannotRun.filter((item) => item.kind !== 'component').map((item) => ({ type: 'cannot-run', item })),
		],
		// R10.60: an older report of the walk that is a gap says so; it counts in no median and in no filter.
		olderGaps: history.slice(at + 1).filter((item) => item.gap).length,
		total: rows.length + model.cannotRun.length,
		notSelected: [...model.notSelected.map((kind) => TYPE_LABEL[kind] ?? kind), ...site.notSelected],
		slowerAny: rows.some((row) => row.time.slower === true),
	};
}

/**
 * R10.60, R10.73: the history that Live shows while a walk runs. `walk` has the `key` of `historyKey`, the steps that it has
 * taken (`history`), and `last` ({ key, history }): what Live showed before it, also of a walk that did not end. The answer
 * has the steps, then the rest of the reports of this walk as they were known. A report that left the 10 newest is not in
 * this walk, so it gives no comparison. A row without a file is a gap at once. A report that no walk has read is left out.
 * The walk stops at `maxBytes`, so a known report that does not fit after the known sizes before it is left out too, with all
 * that follow. The size of a report that is not read yet is not known.
 */
export function runningHistory(walk, { maxBytes = HISTORY_BYTES } = {}) {
	const part = walk?.history ?? [];
	const taken = new Set(part.map((item) => item.reportId));
	const rows = (key) => (key ? key.split(',').map((row) => ({ id: row.slice(0, -2), gap: row.endsWith(':0') })) : []);
	// A row that had no file before and has one now was never read.
	const unread = new Set(rows(walk?.last?.key).filter((row) => row.gap).map((row) => row.id));
	const known = new Map((walk?.last?.history ?? []).filter((item) => !unread.has(item.reportId)).map((item) => [item.reportId, item]));
	const rest = rows(walk?.key).filter((row) => !taken.has(row.id)).map((row) => (row.gap ? { reportId: row.id, gap: true } : known.get(row.id))).filter(Boolean);
	let bytes = 0;
	const full = [...part, ...rest].findIndex((item) => (bytes += item.bytes ?? 0) > maxBytes);
	const history = full < 0 ? [...part, ...rest] : [...part, ...rest].slice(0, full);
	return history.length ? { status: 'ready', key: walk.key, history, reportsOmitted: 0 } : null;
}
