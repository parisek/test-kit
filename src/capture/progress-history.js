// R6.45 (#521): the basis `previous-run` of the estimate. It reads the run.json of at most 20 earlier runs of the runs
// root, newest first by capture run ID, with the file rules of R6.41, and at most 64 MiB in all.
import { lstat, readdir } from 'node:fs/promises';
import { CAPTURE_RUN_ID, readRun } from '../query/durations.js';
import { readTimings } from './timings.js';

export const MAX_HISTORY_RUNS = 20;
export const MAX_HISTORY_BYTES = 64 * 1024 * 1024;

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The mean cell `ms` of the newest earlier run (by `at`) with state `complete`, the same side and the same
 * `settingsHash`, with timings in every cell. Null when no such run is found, and null when the walk reaches its byte bound (R6.45: it then stops with basis `none`).
 */
export async function previousMeanMs(root, { side, settingsHash, excludeId, limits = {} }) {
	const maxRuns = limits.runs ?? MAX_HISTORY_RUNS, maxBytes = limits.bytes ?? MAX_HISTORY_BYTES;
	let names;
	try {
		const info = await lstat(root);
		if (!info.isDirectory() || info.isSymbolicLink()) return null;
		names = (await readdir(root)).filter((name) => CAPTURE_RUN_ID.test(name) && name !== excludeId);
	} catch { return null; }
	names.sort().reverse();
	let read = 0, best = null, over = false;
	for (const name of names.slice(0, maxRuns)) {
		let run;
		// The size check runs before the read: a file that would pass the bound is not read, and the walk stops.
		const onBytes = (bytes) => { if (read + bytes > maxBytes) { over = true; throw new Error('read bound'); } read += bytes; };
		try { run = await readRun(root, name, { onBytes }); } catch { if (over) return null; continue; }
		if (run.state !== 'complete' || run.side !== side || run.settingsHash !== settingsHash || typeof run.at !== 'string' || Number.isNaN(Date.parse(run.at))) continue;
		const captures = Array.isArray(run.captures) ? run.captures : [];
		const ms = captures.map((entry) => isPlain(entry) ? readTimings(entry.timings, { cell: true })?.ms : undefined);
		if (!ms.length || ms.some((value) => !Number.isSafeInteger(value))) continue;
		if (!best || Date.parse(run.at) > best.at) best = { at: Date.parse(run.at), mean: ms.reduce((sum, value) => sum + value, 0) / ms.length };
	}
	return best ? best.mean : null;
}
