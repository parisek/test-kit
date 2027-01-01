// Pure model of a running run (R10.24, R10.27, R4.4). The progress file is untrusted: the content checks of R6.46
// are the ones of the capture code, so the writer and the reader keep one rule. The file checks of R6.46 (regular
// file, no symbolic link) belong to the index writer (R10.13).
import { acceptProgress, derivedState, MAX_PROGRESS_BYTES } from '../../../src/capture/progress.js';
import { adaptReport, adaptToCurrent } from '../../../src/report/model.js';
import { progressPath } from './index-list.js';
import { validId } from './route.js';
import { formatDuration } from './runs-model.js';

export { progressPath };
// R10.24: the read intervals.
export const POLL_RUNNING_MS = 2000;
export const POLL_STALLED_MS = 10000;
export const REPORT_FAST_MS = 5000;
export const REPORT_FAST_FOR_MS = 120000;
export const REPORT_SLOW_MS = 30000;

/**
 * R6.46: the progress of the run `runId` from the text of its file, or null ("no progress"). The result keeps the
 * accepted object and adds `view`, the state that the viewer shows: the file state, or `stalled` (derived).
 */
export function readProgress(text, runId, nowMs) {
	if (!validId(runId) || typeof text !== 'string') return null;
	if (new TextEncoder().encode(text).length > MAX_PROGRESS_BYTES) return null;
	let data;
	try {
		data = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		return null;
	}
	const progress = acceptProgress(data, runId);
	return progress ? { ...progress, view: derivedState(progress, nowMs) } : null;
}

// R10.24: the time until the next read of the file, or null when the reads stop (the state ended).
export function pollDelay(view) {
	if (view === 'running') return POLL_RUNNING_MS;
	if (view === 'stalled') return POLL_STALLED_MS;
	return null;
}

// R10.24: only `after` compares and writes a report. `run`, `before` and `capture` write none.
export const writesReport = (progress) => progress?.command === 'after';

// R10.24: the time until the next read of index.json while the viewer waits for the report of a run.
export const reportWaitDelay = (waitedMs) => (waitedMs < REPORT_FAST_FOR_MS ? REPORT_FAST_MS : REPORT_SLOW_MS);

/**
 * R10.24: the listed reports with a `createdAt` later than the `startedAt` of the run, newest first, the unavailable
 * ones too. Both times have the exact form of toISOString, so the text order is the time order.
 */
export function reportsSince(reports, startedAt, skip = new Set()) {
	if (!Array.isArray(reports) || typeof startedAt !== 'string') return [];
	// R10.24: every newer-than-startedAt report is a candidate, newest first, with no cap; a report already read that
	// names another run is skipped, so it is read once only.
	return reports.filter((row) => !skip.has(row.id) && typeof row.createdAt === 'string' && row.createdAt > startedAt)
		.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}
/** R10.24: the reports that can be the result of the run: an unavailable one (`path` null) never is. */
export const reportCandidates = (reports, startedAt, skip) => reportsSince(reports, startedAt, skip).filter((row) => row.available);

const namesRun = (report, runId) => report.pair?.bRunId === runId || report.subject?.runId === runId;
/**
 * R10.24: a report.json is the result of the run only when `pair.bRunId` or `subject.runId` names the run. The screens
 * show the adapted report, and the adapter of a legacy report sets its own pair (R9.1), so the adapted pair must name the
 * run too. A report that cannot be adapted counts by its own fields: the screen then says why it is not valid.
 */
export function reportNamesRun(report, runId) {
	if (!report || typeof report !== 'object' || !validId(runId) || !namesRun(report, runId)) return false;
	try { return namesRun(adaptToCurrent(report), runId); } catch { return true; }
}
/** Tells whether a report.json that does not name the run belongs to another one for certain: it names a run, or it is a valid report with a list of entries (the adapter reads an empty object as a report of version 1). */
export function reportNamesOther(report, runId) {
	if (!report || typeof report !== 'object' || reportNamesRun(report, runId)) return false;
	if ([report.pair?.bRunId, report.subject?.runId].some(validId)) return true;
	try { return Array.isArray(report.entries) && Boolean(adaptReport(report)); } catch { return false; }
}

// The share of the cells that ended, in whole percent, rounded down so 100 % means every cell ended.
// No percent when the run selects no cell (R10.24).
export function percentDone(cells) {
	if (!cells || !cells.total) return null;
	return Math.floor((cells.done / cells.total) * 100);
}

// R10.24: the text of the run chip. `time` formats the local time of the start.
export function chipText(progress, time) {
	const percent = percentDone(progress.cells);
	return `Run ${time(progress.startedAt)}${percent === null ? '' : ` · ${percent} %`}`;
}

const BASIS = { 'this-run': 'the cells of this run', 'previous-run': 'the previous run with the same settings' };
const hasEstimate = (estimate) => Boolean(estimate) && estimate.basis !== 'none' && estimate.remainingMs !== null;
// R10.24, R6.45, DESIGN.md "Progress block": the time left and the end time; basis `none` never shows a number.
// The end time counts from the last write of the file. `time` formats a local clock time.
export function estimateText(progress, time) {
	const { estimate, updatedAt } = progress ?? {};
	if (!hasEstimate(estimate)) return 'estimate not ready yet';
	const end = Date.parse(updatedAt) + estimate.remainingMs;
	return `about ${formatDuration(estimate.remainingMs)} left, done around ${time(new Date(end).toISOString())}`;
}
// The basis of the estimate, shown under the block in the label style; null without one.
export const basisText = (estimate) => (hasEstimate(estimate) ? `estimate from ${BASIS[estimate.basis]}` : null);

// R10.27: the usual time of a cell, from the estimate: the remaining time over the cells that remain.
// The progress file holds no time of one step, so the viewer gives the time of a cell. Null without a basis.
export function usualCellMs(progress) {
	const { estimate, cells } = progress ?? {};
	if (!estimate || estimate.basis === 'none' || estimate.remainingMs === null || !cells) return null;
	const remaining = cells.total - cells.done;
	return remaining > 0 ? Math.round(estimate.remainingMs / remaining) : null;
}

// The current cell as text, or null when no cell runs.
export const cellText = (current) => (current ? `${current.step} of ${current.targetId} · ${current.viewportId}` : null);

// R10.27: the time since the last write of the file.
export function sinceUpdate(progress, nowMs) {
	const ms = nowMs - Date.parse(progress.updatedAt);
	return Number.isFinite(ms) && ms >= 0 ? formatDuration(ms) : 'unknown';
}

// R10.13: the running run of the index: the run with a `progress`. The writer lists at most one; the first wins.
export const runningRunId = (index) => index?.runs?.find((run) => run.progress)?.id ?? null;

// The state of a run in words (R10.27). A state never shows a class.
const RUN_STATES = { running: 'running', stalled: 'seems stalled', complete: 'finished', partial: 'finished, some cells failed', failed: 'run failed' };
export const runStateWord = (view) => RUN_STATES[view] ?? 'state unknown';
// The cells of a run as text: the cells that ended of all, and the failed ones when there are any.
export function cellsText(cells) {
	if (!cells) return 'cells unknown';
	return `${cells.done} of ${cells.total} cells done${cells.failed ? `, ${cells.failed} failed` : ''}`;
}
