// Pure model of the Runs screen (R10.25, R4.4). Input is the parsed index.json (index-list.js).
import { SUMMARY_KEYS } from './index-list.js';

// The kinds a report can hold (R10.13): the pair kinds of the specification (section 3), as in 1.x, and
// `single-run` of a subject report (src/report/model.js). The filters show them in this order, then any other kind.
export const KINDS = ['convergence', 'self-baseline', 'update', 'migration', 'deploy', 'adhoc', 'drift', 'single-run'];
export const TREND_ROWS = 8;

// Two rows compare when both name the same kind, targets and viewports, none null (R10.13, R10.25).
export function sameScope(row, previous) {
	if (!row || !previous) return false;
	return ['kind', 'targets', 'viewports'].every((key) => row[key] != null && row[key] === previous[key]);
}

// The change of a row against the next older row, as short text; null when the two do not compare.
// Equal counts do not prove equal pages, so the text says counts.
export function changeText(row, previous) {
	if (!sameScope(row, previous) || !row.summary || !previous.summary) return null;
	const parts = [];
	for (const name of SUMMARY_KEYS) {
		const delta = row.summary[name] - previous.summary[name];
		if (delta) parts.push(`${delta > 0 ? '+' : '−'}${Math.abs(delta)} ${name}`);
	}
	return parts.length ? parts.join(', ') : 'same counts as the previous run';
}

// Rows of Runs in file order, newest first. The previous row is the next older entry.
export function runsRows(reports) {
	const list = Array.isArray(reports) ? reports : [];
	return list.map((row, i) => ({ ...row, change: changeText(row, list[i + 1]) }));
}

// The filters of R10.25: All, With differences, Incomplete, and one for each kind in the file.
export function filtersOf(rows) {
	// Every kind of the file gets its filter (R10.25). The label says "Kind:" before a kind that this viewer does not
	// know, because the index is untrusted and its text can equal the name of another filter. A kind with unusual white
	// space is in quotes, so it differs from the same kind without it.
	const found = new Set(rows.map((row) => row.kind).filter((kind) => typeof kind === 'string'));
	const kinds = [...KINDS.filter((kind) => found.has(kind)), ...[...found].filter((kind) => !KINDS.includes(kind)).sort()];
	return [
		{ id: 'all', label: 'All' },
		{ id: 'differences', label: 'With differences' },
		{ id: 'incomplete', label: 'Incomplete' },
		...kinds.map((kind) => ({ id: `kind:${kind}`, label: KINDS.includes(kind) ? kind : `Kind: ${/^[^\s"]+( [^\s"]+)*$/.test(kind) ? kind : JSON.stringify(kind)}` })),
	];
}

// A row whose summary is null shows "counts unknown" and stays in every filter.
export function filterRows(rows, filter) {
	return rows.filter((row) => {
		if (filter === 'all' || row.summary === null) return true;
		if (filter === 'differences') return row.summary.unexplained > 0;
		if (filter === 'incomplete') return row.summary.incomplete > 0;
		if (typeof filter === 'string' && filter.startsWith('kind:')) return row.kind === filter.slice(5);
		return true;
	});
}

// The unexplained count over the last 8 rows that compare with the newest row, oldest first.
// A row without counts is a gap (null), never 0 (principle 1). Fewer than two points give no trend.
export function unexplainedTrend(rows) {
	const newest = rows[0];
	if (!newest) return [];
	const points = rows.filter((row, i) => i === 0 || sameScope(newest, row)).slice(0, TREND_ROWS);
	return points.reverse().map((row) => ({ id: row.id, value: row.summary ? row.summary.unexplained : null }));
}

// The short identifier of a row (DESIGN.md "Comparison row"): a long id keeps its start and end.
export function shortId(id, max = 32) {
	if (id.length <= max) return id;
	const head = Math.ceil((max - 1) / 2);
	return `${id.slice(0, head)}…${id.slice(id.length - (max - 1 - head))}`;
}
// The kind, when it is one that a report can hold, and the short identifier.
export const rowRecord = (row) => [KINDS.includes(row.kind) ? row.kind : null, shortId(row.id)].filter(Boolean).join(' ');

// The short detail of a row, as in 1.x: how much the report covers.
export function rowDetail(row) {
	const count = (n, word) => (Number.isInteger(n) ? `${n} ${word}${n === 1 ? '' : 's'}` : null);
	return [count(row.targets, 'target') ?? 'targets unknown', count(row.viewports, 'viewport')].filter(Boolean).join(', ');
}

// The row verdict of 1.x (DESIGN.md "Kept from 1.x"): the worst class above zero, a word with a dot.
// Unclassified (an item without a class, also one whose evidence is missing or failed) ranks above every class except unexplained, the only problem signal. Null when unknown.
const ROW_ORDER = ['unexplained', 'unclassified', 'explained', 'oracle', 'match'];
const WORDS = { unexplained: 'unexplained', unclassified: 'unclassified', explained: 'explained', oracle: 'oracle', match: 'match' };
export function rowVerdict(summary) {
	const name = summary ? ROW_ORDER.find((key) => summary[key] > 0) : undefined;
	return name ? { name, word: WORDS[name] } : null;
}

// Every count of the summary (R10.25, principle 1) in the count order of 1.x (DESIGN.md "Kept from 1.x"):
// match, explained, unexplained, then oracle and unclassified above zero, then incomplete as a state beside them.
export function countsOf(summary) {
	if (!summary) return [];
	const list = ['match', 'explained', 'unexplained'].map((name) => ({ name, word: WORDS[name], value: summary[name] }));
	for (const name of ['oracle', 'unclassified']) if (summary[name] > 0) list.push({ name, word: WORDS[name], value: summary[name] });
	if (summary.incomplete > 0) list.push({ name: 'incomplete', word: 'incomplete', value: summary.incomplete });
	return list;
}

// The run time of a report (R10.25, R6.41): `durationMs` of its newest run, the run B of a pair or the run of a
// subject report. Whole milliseconds or null; anything else is a gap, never 0 (principle 1).
export function reportDuration(report) {
	if (!report || typeof report !== 'object' || !Array.isArray(report.runs)) return null;
	const runId = report.pair?.bRunId ?? report.subject?.runId;
	if (typeof runId !== 'string') return null;
	const run = report.runs.find((item) => item && typeof item === 'object' && item.id === runId);
	return Number.isSafeInteger(run?.durationMs) && run.durationMs >= 0 ? run.durationMs : null;
}

// The run time over the same rows as the unexplained trend. `durations` maps a row id to its duration or null.
// A row that is not read yet is undefined: the trend waits. With no duration at all, it says so.
export function durationTrend(trend, durations) {
	const points = trend.map((point) => ({ id: point.id, value: Object.hasOwn(durations, point.id) ? durations[point.id] : undefined }));
	if (points.some((point) => point.value === undefined)) return { state: 'loading', points: [] };
	if (points.every((point) => point.value === null)) return { state: 'none', points: [] };
	return { state: 'ready', points };
}

// A pixel difference ratio in percent, as in 1.x: a ratio above zero never reads 0, below 100 never reads 100.
export function formatRatio(value) {
	if (!Number.isFinite(value)) return null;
	if (value > 0 && value < 0.005) return '<0.01%';
	if (value < 100 && value.toFixed(2) === '100.00') return '>99.99%';
	return `${Number(value.toFixed(2))}%`;
}

// "1.2 s", "3 min 4 s": a duration measured on one machine, as text.
export function formatDuration(ms) {
	if (!Number.isFinite(ms)) return 'unknown';
	// Round first, so a value never shows as "60.0 s" or "1 min 60 s".
	const tenths = Math.round(ms / 100);
	if (tenths < 600) return `${(tenths / 10).toFixed(1)} s`;
	const seconds = Math.round(ms / 1000);
	return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
