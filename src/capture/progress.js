// The progress file of a capture (R6.44 to R6.46, #521). The rules of the file are pure (R4.4); the writer takes its
// clocks, its timers and its write function as parameters. A progress file is never evidence: it enters no hash.
import { TIMING_STEPS, MAX_DURATION_MS } from './timings.js';

export const PROGRESS_FILE = 'progress.json';
export const PROGRESS_KEYS = Object.freeze(['schemaVersion', 'runId', 'command', 'side', 'state', 'startedAt', 'updatedAt', 'cells', 'current', 'estimate']);
export const PROGRESS_COMMANDS = Object.freeze(['run', 'before', 'after', 'capture']);
export const PROGRESS_STATES = Object.freeze(['running', 'complete', 'partial', 'failed']);
export const ESTIMATE_BASES = Object.freeze(['this-run', 'previous-run', 'none']);
// R6.46: the reader limits.
export const MAX_PROGRESS_BYTES = 64 * 1024;
const MAX_CELLS = 100_000;
// R6.44: at most one write each 250 ms between the first and the last; at least one each 5 seconds while active.
export const MIN_WRITE_GAP_MS = 250;
export const HEARTBEAT_MS = 5000;
// The heartbeat ticks each second and writes when the last write is 3750 ms old; with the 250 ms window the largest
// gap between two writes is 5 s.
const TICK_MS = 1000;
const HEARTBEAT_AGE_MS = HEARTBEAT_MS - TICK_MS - MIN_WRITE_GAP_MS;
// R6.46: a running file older than this reads as stalled.
export const STALLED_AFTER_MS = 30_000;
// The ID rule of R4.5.
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, keys) => isPlain(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isoTime = (value) => typeof value === 'string' && ISO_TIME.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
const count = (value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_CELLS;

/**
 * R6.45: the estimate of the time that remains. `cellMs` holds the `ms` of each cell of this run that ended with
 * timings. `previousMeanMs` is the mean cell `ms` of the newest matching earlier run, or null.
 */
export function estimateRemaining({ cellMs, remaining, previousMeanMs = null }) {
	let basis = 'none', mean = null;
	if (cellMs.length) { basis = 'this-run'; mean = cellMs.reduce((sum, ms) => sum + ms, 0) / cellMs.length; }
	else if (previousMeanMs !== null) { basis = 'previous-run'; mean = previousMeanMs; }
	if (mean === null) return { remainingMs: null, basis: 'none' };
	const remainingMs = Math.round(mean * remaining);
	// A value above 24 hours is no valid estimate, so the file stays valid.
	if (!Number.isSafeInteger(remainingMs) || remainingMs < 0 || remainingMs > MAX_DURATION_MS) return { remainingMs: null, basis: 'none' };
	return { remainingMs, basis };
}

// R6.45: the estimate when the run ends.
export const finalEstimate = (cellMs) => cellMs.length ? { remainingMs: 0, basis: 'this-run' } : { remainingMs: null, basis: 'none' };

/**
 * R6.46: the accepted progress object, or null ("no progress"). `runId` is the name of the run directory.
 */
export function acceptProgress(value, runId) {
	if (!exactKeys(value, PROGRESS_KEYS) || value.schemaVersion !== 1 || value.runId !== runId) return null;
	if (!PROGRESS_COMMANDS.includes(value.command) || typeof value.side !== 'string' || !ID.test(value.side)) return null;
	if (!PROGRESS_STATES.includes(value.state) || !isoTime(value.startedAt) || !isoTime(value.updatedAt)) return null;
	const { cells, current, estimate } = value;
	if (!exactKeys(cells, ['total', 'done', 'failed']) || ![cells.total, cells.done, cells.failed].every(count) || cells.done > cells.total || cells.failed > cells.total) return null;
	if (current !== null && !(exactKeys(current, ['targetId', 'viewportId', 'step', 'stepStartedAt']) && typeof current.targetId === 'string' && ID.test(current.targetId)
		&& typeof current.viewportId === 'string' && ID.test(current.viewportId) && TIMING_STEPS.includes(current.step) && isoTime(current.stepStartedAt))) return null;
	if (!exactKeys(estimate, ['remainingMs', 'basis']) || !ESTIMATE_BASES.includes(estimate.basis)) return null;
	if (estimate.remainingMs !== null && !(Number.isSafeInteger(estimate.remainingMs) && estimate.remainingMs >= 0 && estimate.remainingMs <= MAX_DURATION_MS)) return null;
	return value;
}

// R6.46: a reader derives `stalled` for a running file whose `updatedAt` is more than 30 seconds old.
export function derivedState(progress, nowMs) {
	return progress.state === 'running' && nowMs - Date.parse(progress.updatedAt) > STALLED_AFTER_MS ? 'stalled' : progress.state;
}

/**
 * The writer of R6.44. `write(text)` stores the file (a temp file and a rename). `wallNow()` gives a Date, `monoNow()`
 * milliseconds for the throttle. `setTimer(fn, ms)`/`clearTimer(handle)` and `setTicker(fn, ms)`/`clearTicker(handle)`
 * schedule the deferred write and the heartbeat. A failed write calls `warn` once and changes nothing else.
 */
export function createProgressWriter({ runId, command, side, total, previousMeanMs = null, write, warn = () => {},
	wallNow = () => new Date(), monoNow = () => performance.now(),
	setTimer = (fn, ms) => setTimeout(fn, ms).unref?.() ?? null, clearTimer = (handle) => clearTimeout(handle),
	setTicker = (fn, ms) => { const handle = setInterval(fn, ms); handle.unref?.(); return handle; }, clearTicker = (handle) => clearInterval(handle) }) {
	const startedAt = wallNow().toISOString();
	const cells = { total, done: 0, failed: 0 };
	const cellMs = [];
	let state = 'running', current = null, lastWrite = -Infinity, deferred = null, ticker = null, warned = false, closed = false, chain = Promise.resolve();
	const snapshot = () => ({ schemaVersion: 1, runId, command, side, state, startedAt, updatedAt: wallNow().toISOString(), cells: { ...cells }, current: current && { ...current },
		estimate: state === 'running' ? estimateRemaining({ cellMs, remaining: cells.total - cells.done, previousMeanMs }) : finalEstimate(cellMs) });
	// Writes run one after another, so an older snapshot never replaces a newer file.
	const flush = () => {
		lastWrite = monoNow();
		const text = JSON.stringify(snapshot());
		chain = chain.then(() => write(text)).catch(() => { if (!warned) { warned = true; warn('Warning PROGRESS_WRITE_FAILED: the progress file could not be written. The capture goes on.'); } });
		return chain;
	};
	const request = () => {
		if (closed || deferred !== null) return;
		const wait = lastWrite + MIN_WRITE_GAP_MS - monoNow();
		if (wait <= 0) { flush(); return; }
		// A write inside the window waits for its end and then carries the latest values.
		deferred = setTimer(() => { deferred = null; if (!closed) flush(); }, wait) ?? true;
	};
	return {
		// The promise resolves after the first write, also when that write fails.
		start() {
			const first = flush();
			ticker = setTicker(() => { if (!closed && monoNow() - lastWrite >= HEARTBEAT_AGE_MS) request(); }, TICK_MS);
			return first;
		},
		step(targetId, viewportId, step) {
			current = { targetId, viewportId, step, stepStartedAt: wallNow().toISOString() };
			request();
		},
		// A cell ended: `entry` is its capture entry of run.json.
		cellEnd(entry) {
			cells.done += 1;
			if (entry?.state === 'failed') cells.failed += 1;
			if (Number.isSafeInteger(entry?.timings?.ms)) cellMs.push(entry.timings.ms);
			current = null;
			request();
		},
		// The last write: `complete`, `partial` or `failed`. It is never deferred.
		async finish(finalState) {
			if (closed) return chain;
			closed = true;
			if (deferred !== null && deferred !== true) clearTimer(deferred);
			if (ticker !== null) clearTicker(ticker);
			state = finalState;
			current = null;
			return flush();
		},
	};
}
