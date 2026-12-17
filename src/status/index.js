// `status [--config FILE] [--store PATH] [--run ID] [--watch]` (R11.20, #521): the progress of a run (R6.44).
// It writes nothing, takes no lock and sends no request. The progress file is untrusted (R6.46).
import { constants } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { runsLocation, runsRootProblem, CAPTURE_RUN_ID } from '../query/durations.js';
import { acceptProgress, derivedState, MAX_PROGRESS_BYTES, PROGRESS_FILE } from '../capture/progress.js';

// R11.20: without --run, the progress files of at most the 20 newest run directories.
export const MAX_STATUS_RUNS = 20;
// --watch reads at least each second, prints at most one line each second, and gives up on a run stalled for 5 minutes.
export const WATCH_INTERVAL_MS = 1000;
export const STALLED_GIVE_UP_MS = 5 * 60 * 1000;
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const NEXT = 'Start a run with test-kit run, before, after or capture. Then status shows its progress.';

// One progress file: a regular file with no symbolic link below the runs root, at most 64 KiB. Null for "no progress".
async function readProgress(root, runId) {
	const directory = join(root, runId), file = join(directory, PROGRESS_FILE);
	try {
		for (const path of [directory, file]) if ((await lstat(path)).isSymbolicLink()) return null;
		const handle = await open(file, READ_FLAGS);
		try {
			const info = await handle.stat();
			if (!info.isFile() || info.size > MAX_PROGRESS_BYTES) return null;
			const bytes = Buffer.alloc(info.size + 1);
			let count = 0;
			while (count < bytes.length) {
				const { bytesRead } = await handle.read(bytes, count, bytes.length - count, null);
				if (!bytesRead) break;
				count += bytesRead;
			}
			if (count !== info.size) return null;
			return acceptProgress(JSON.parse(bytes.subarray(0, count).toString('utf8')), runId);
		} finally { await handle.close(); }
	} catch { return null; }
}

// The run to show: the named run, or the valid file with the newest `startedAt` among the 20 newest run directories.
async function findProgress(root, run) {
	if (run !== undefined) return readProgress(root, run);
	let names = [];
	try { names = (await readdir(root)).filter((name) => CAPTURE_RUN_ID.test(name)); } catch { return null; }
	names.sort().reverse();
	let best = null;
	for (const name of names.slice(0, MAX_STATUS_RUNS)) {
		const found = await readProgress(root, name);
		if (found && (!best || Date.parse(found.startedAt) > Date.parse(best.startedAt))) best = found;
	}
	return best;
}

// The line of R11.20: the accepted file with the derived state and its age, or `{ runId, state: null, next }`.
function line(progress, run, nowMs) {
	if (!progress) return { runId: run ?? null, state: null, next: NEXT };
	return { ...progress, state: derivedState(progress, nowMs), ageMs: Math.max(0, nowMs - Date.parse(progress.updatedAt)) };
}

export async function status({ config, store, run, watch = false, cwd = process.cwd() } = {}, { now = () => Date.now(), sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), write = (text) => process.stdout.write(text), interrupted = () => false } = {}) {
	if (run !== undefined && !CAPTURE_RUN_ID.test(run)) throw new Error('--run must be a capture run ID (R6.41).');
	const { root, base } = await runsLocation({ store, config, cwd });
	// R6.41: no symbolic link on the way to the runs root. The check runs on each read, because a run can start later.
	const read = async () => (await runsRootProblem(root, base)) === null ? findProgress(root, run) : null;
	if (!watch) {
		const shown = line(await read(), run, now());
		return { output: shown, exitCode: shown.state === null ? 1 : 0 };
	}
	// --watch: NDJSON, one line at the start and one line when the file or the derived state changes.
	let last = null, stalledSince = null;
	for (;;) {
		if (interrupted()) return { streamed: true, exitCode: 130 };
		const nowMs = now();
		const progress = await read();
		const shown = line(progress, run, nowMs);
		const key = JSON.stringify({ ...shown, ageMs: undefined });
		if (key !== last) { write(`${JSON.stringify(shown)}\n`); last = key; }
		if (shown.state !== null && shown.state !== 'running' && shown.state !== 'stalled') return { streamed: true, exitCode: shown.state === 'complete' ? 0 : 1 };
		if (shown.state === null) return { streamed: true, exitCode: 1 };
		stalledSince = shown.state === 'stalled' ? (stalledSince ?? nowMs) : null;
		if (stalledSince !== null && nowMs - stalledSince >= STALLED_GIVE_UP_MS) return { streamed: true, exitCode: 1 };
		await sleep(WATCH_INTERVAL_MS);
	}
}
