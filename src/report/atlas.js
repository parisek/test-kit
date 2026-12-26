// The Tests atlas, the history walk and the time against the median (R10.60 to R10.63, R10.66, R11.32, #577).
// Pure: no DOM, no file system (R4.4). `tests` uses these functions, and the 2.0 viewer (`frontend-next/`) is to use the
// same ones, so a person and an agent see the same facts (R11.6, PRODUCT.md "Every fact in the viewer exists in the CLI first").
// Report data is untrusted: every ID is matched against the report, every list is bounded by the report bounds.
import { artifactClass, artifactState, WORST_FIRST } from './classify.js';
import { noFixtureIds } from './scope.js';
import { PROJECT_TARGET, TARGET_SCOPE_ARTIFACTS } from './catalog.js';
import { CAPTURE_RUN_ID } from './run-id.js';

// R10.61: the test types in their order, named as the evidence type tabs name them (R10.30).
export const TEST_TYPES = Object.freeze([
	['screenshot', 'Visual'], ['html', 'HTML'], ['status', 'HTTP'], ['content', 'Content'], ['a11y', 'Accessibility'],
	['lighthouse', 'Speed'], ['behavior', 'Behavior'], ['layout', 'Design'], ['lint', 'Lint'], ['console', 'Console'],
	['security', 'Security'], ['aria', 'Aria'], ['consent', 'Consent'], ['interaction', 'Interaction'], ['site-files', 'Site files'],
].map(([kind, label]) => Object.freeze({ kind, label })));
const KINDS = TEST_TYPES.map((type) => type.kind);
// R10.61: `site-files` has one scope for the run. It shows in the project line and in the Health layer only.
const ROW_KINDS = KINDS.filter((kind) => kind !== 'site-files');

// R10.60: the history walk. At most 10 reports, newest first by report ID, gaps kept in place, 64 MiB in all.
export const HISTORY_SIZE = 10;
export const HISTORY_BYTES = 64 * 1024 * 1024;
// R10.62: the median takes at most 8 comparable reports and needs at least 3 times.
export const MEDIAN_MAX = 8;
export const MEDIAN_MIN = 3;
// R10.62: an estimate. The first trial on a real store must confirm or change these limits (principle 8).
export const SLOWER_SHARE = 0.2;
export const SLOWER_MS = 500;
export const TIME_NOTE = 'measured on the machine of each run';

const rank = (value) => WORST_FIRST.indexOf(value ?? 'unclassified');
const STATE_ORDER = ['failed', 'incompatible', 'missing'];

// R10.60: the report IDs of the walk: valid capture run IDs, each once, newest first, at most 10. `items` holds strings
// or `{ id, path }` rows of `index.json`; a row without its own path is a gap that the walk does not read.
export function historyIds(items) {
	const seen = new Map();
	for (const item of Array.isArray(items) ? items : []) {
		const id = typeof item === 'string' ? item : item?.id;
		if (typeof id !== 'string' || !CAPTURE_RUN_ID.test(id) || seen.has(id)) continue;
		// R10.13: a row of `index.json` is readable only with the path `reports/<id>/report.json`; any other path is a gap.
		seen.set(id, typeof item === 'object' && item.path !== `reports/${id}/report.json`);
	}
	return [...seen.keys()].sort().reverse().slice(0, HISTORY_SIZE).map((id) => ({ id, gap: seen.get(id) }));
}

// R10.60: the history walk that the viewer and the CLI share. `read(id, bytesLeft)` resolves to `{ report, bytes }` with
// an adapted report, or rejects. A rejection with `overBudget: true` means the file is larger than `bytesLeft`: the walk
// stops there and counts the reports it did not read. Any other rejection is a gap, and its `bytes` count. The walk is
// pure: the caller gives the reader (the file system in the CLI, `fetch` in the viewer). `onStep` gets the history after each
// report and gap, for a view that needs only the newest ones.
export async function walkHistory(items, read, { maxBytes = HISTORY_BYTES, onStep = () => {} } = {}) {
	const ids = historyIds(items);
	const history = [];
	let bytes = 0;
	for (const [index, { id, gap }] of ids.entries()) {
		if (gap) history.push({ reportId: id, gap: true });
		else {
			try {
				const result = await read(id, maxBytes - bytes);
				if (!result?.report || !(Number.isFinite(result.bytes) && result.bytes >= 0) || result.bytes > maxBytes - bytes) throw Object.assign(new Error('over budget'), { overBudget: result?.bytes > maxBytes - bytes });
				bytes += result.bytes;
				history.push({ reportId: id, report: result.report, bytes: result.bytes });
			} catch (error) {
				if (error?.overBudget) return { history, reportsOmitted: ids.length - index, bytes };
				const size = Number.isFinite(error?.bytes) && error.bytes > 0 ? error.bytes : 0;
				bytes += size;
				history.push({ reportId: id, gap: true, ...(size ? { bytes: size } : {}) });
			}
		}
		onStep([...history]);
	}
	return { history, reportsOmitted: 0, bytes };
}

// R10.60: the last finished run is the newest report of the walk that is not a gap. -1 when there is none.
export function lastFinished(history) {
	return history.findIndex((item) => Boolean(item?.report));
}

// R10.61: the state of one cell (a row and a test type). `viewportId` limits it to one viewport (R10.63).
export function typeCell(report, entry, kind, viewportId = null) {
	if (TARGET_SCOPE_ARTIFACTS.includes(kind)) {
		if (!entry.artifacts?.[kind]) return { state: 'not-selected' };
		const state = artifactState(entry, null, kind);
		const value = artifactClass(report, entry, null, kind);
		return { class: value, state, coverage: { count: 1, of: 1 } };
	}
	const rows = viewportId === null ? entry.viewports : entry.viewports.filter((row) => row.id === viewportId);
	// R10.61 item 5: one viewport selected, and the entry has no row for it.
	if (!rows.length) return viewportId === null ? { state: 'not-selected' } : { state: 'no-instance' };
	const indexed = rows.filter((row) => row.artifacts?.[kind]);
	if (!indexed.length) return { state: 'not-selected' };
	const classes = indexed.map((row) => artifactClass(report, entry, row.id, kind));
	const states = indexed.map((row) => artifactState(entry, row.id, kind));
	// A null class is unclassified: it ranks between oracle and match (WORST_FIRST).
	const value = classes.reduce((best, item) => (rank(item) < rank(best) ? item : best), classes[0]);
	return {
		class: value,
		state: STATE_ORDER.find((state) => states.includes(state)) ?? 'complete',
		// "explained 1/4": the viewports with the shown class, of the viewports of the row.
		coverage: { count: classes.filter((item) => item === value).length, of: rows.length },
	};
}

// R10.63: the test types that the report selected, from every entry, `@project` included.
export function selectedKinds(report) {
	const kinds = new Set();
	for (const entry of report.entries) {
		for (const row of entry.viewports) for (const kind of Object.keys(row.artifacts ?? {})) kinds.add(kind);
		for (const kind of Object.keys(entry.artifacts ?? {})) kinds.add(kind);
	}
	return KINDS.filter((kind) => kinds.has(kind));
}

// R10.61 item 4: a `noFixture` ID of the form `page--<id>` is a styleguide page (R13.52).
const cannotRunKind = (id) => (id.startsWith('page--') ? 'page' : 'component');

// R10.63, R11.32 `--atlas`: the rows, the columns, the project line, the cannot run rows and the fold line.
export function atlasModel(report, { viewportId = null } = {}) {
	const selected = selectedKinds(report);
	const rowEntries = report.entries.filter((entry) => entry.id !== PROJECT_TARGET && (entry.kind === 'component' || entry.kind === 'page'));
	const columns = ROW_KINDS.filter((kind) => selected.includes(kind) && rowEntries.some((entry) => typeCell(report, entry, kind).state !== 'not-selected'));
	const toRow = (entry) => ({ targetId: entry.id, kind: entry.kind, title: typeof entry.title === 'string' ? entry.title : null,
		cells: Object.fromEntries(columns.map((kind) => [kind, typeCell(report, entry, kind, viewportId)])) });
	const rows = [...rowEntries.filter((entry) => entry.kind === 'component'), ...rowEntries.filter((entry) => entry.kind === 'page')].map(toRow);
	const project = report.entries.find((entry) => entry.id === PROJECT_TARGET);
	// R10.63: a type that only `@project` indexes (selected, but no row indexes it) shows in the project line.
	const projectLine = {};
	for (const kind of selected) if (!columns.includes(kind) && project) projectLine[kind] = typeCell(report, project, kind);
	const cannotRun = noFixtureIds(report).filter((id) => !report.entries.some((entry) => entry.id === id)).map((id) => ({ targetId: id, kind: cannotRunKind(id) }));
	const notSelected = KINDS.filter((kind) => !selected.includes(kind));
	return { columns, rows, project: projectLine, cannotRun, notSelected };
}

// R10.62: the time of a row in a report, or null. A viewport without a duration, or with an artifact that is not
// `complete` (R8.7), gives no time.
export function rowTime(entry) {
	if (!entry?.viewports?.length) return null;
	let sum = 0;
	for (const row of entry.viewports) {
		const ms = row.durations?.b;
		if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null;
		for (const kind of Object.keys(row.artifacts ?? {})) if (artifactState(entry, row.id, kind) !== 'complete') return null;
		sum += ms;
	}
	return sum;
}

const runB = (report) => {
	const id = report.pair ? report.pair.bRunId : report.subject?.runId;
	return report.runs.find((run) => run.id === id) ?? null;
};
// R10.13 compares the counts that `index.json` holds: the targets (the entries) and the viewports.
const scopeOf = (report) => [report.pair?.kind ?? report.subject?.kind ?? null, report.entries.length, (report.meta.viewports ?? []).length];

// R10.62: two reports are comparable when they meet the rule of R10.13 (same kind, targets and viewports) and their
// run B has the same side and the same settingsHash (R9.28). An absent settingsHash makes them not comparable.
export function comparable(a, b) {
	if (!a || !b) return false;
	if (!scopeOf(a).every((value, index) => value !== null && value === scopeOf(b)[index])) return false;
	const runA = runB(a), runOther = runB(b);
	if (!runA || !runOther || runA.side !== runOther.side) return false;
	return typeof runA.settingsHash === 'string' && runA.settingsHash === runOther.settingsHash;
}

export function median(values) {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// R10.62, R11.32 `time`: the time of a target in the report at `index` of the history, against the median of the
// newest 8 older reports that are comparable with it. Each value is null when the rule gives none.
export function timeFacts(history, index, targetId) {
	const report = history[index]?.report;
	const entry = report?.entries.find((item) => item.id === targetId);
	const ms = entry ? rowTime(entry) : null;
	const times = [];
	// At most 8 comparable reports, as R10.25 counts its rows: a comparable report without a time is a gap among them.
	let counted = 0;
	for (const item of history.slice(index + 1)) {
		if (counted >= MEDIAN_MAX) break;
		if (!item?.report || !comparable(report, item.report)) continue;
		counted++;
		const older = item.report.entries.find((other) => other.id === targetId);
		const value = older ? rowTime(older) : null;
		if (value !== null) times.push(value);
	}
	const base = times.length >= MEDIAN_MIN ? median(times) : null;
	const change = ms !== null && base !== null && base > 0 ? Math.round(((ms - base) / base) * 1000) / 10 : null;
	const slower = ms !== null && base !== null ? ms > base * (1 + SLOWER_SHARE) && ms - base > SLOWER_MS : null;
	return { ms, median: base, medianOf: times.length, change, slower, note: TIME_NOTE };
}

// R10.66, R11.32 `types`: the class and the state of each test type of one target, and its time `ms`, in each report
// of the history. A gap is `{ reportId, gap: true }`; a report without the target is `{ reportId, absent: true }`.
export function historyTypes(history, targetId) {
	return history.map((item) => {
		if (!item?.report) return { reportId: item?.reportId ?? null, gap: true };
		const entry = item.report.entries.find((other) => other.id === targetId);
		if (!entry) return { reportId: item.reportId, absent: true };
		const types = {};
		for (const kind of ROW_KINDS) {
			const cell = typeCell(item.report, entry, kind);
			if (cell.state !== 'not-selected') types[kind] = { class: cell.class, state: cell.state };
		}
		return { reportId: item.reportId, types, ms: rowTime(entry) };
	});
}

// R11.32 `time`: the facts of R10.62 for one target in each report of the history, newest first. A gap gives the same
// shape with each value null.
const NO_TIME = Object.freeze({ ms: null, median: null, medianOf: 0, change: null, slower: null, note: TIME_NOTE });
export function historyTimes(history, targetId) {
	return history.map((item, index) => (item?.report ? timeFacts(history, index, targetId) : { ...NO_TIME }));
}
