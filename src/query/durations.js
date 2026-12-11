// `query REPORT --target ID --durations` (R6.41, #520): the durations of each viewport of a target, read from the
// run.json of each run. The report is untrusted, so the run IDs in it are untrusted too. A duration is never a finding.
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { dirname, basename, resolve, join } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { readTimings } from '../capture/timings.js';
import { fitLists } from './bound.js';

// The form that `createRunId` writes: the ISO time of the capture, the process ID and the commit (R6.41).
export const CAPTURE_RUN_ID = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-\d{1,10}-[a-f0-9]{7,40}$/;
const MAX_RUN_BYTES = 16 * 1024 * 1024;
// O_NOFOLLOW refuses a symbolic link at open. O_NONBLOCK makes the open of a FIFO return at once; fstat then refuses it.
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
export const DURATIONS_NOTE = 'Measured on the machine of each run. A difference between two machines is no regression.';

// The runs root: `<store>/runs` with --store, else the runsRoot of the configuration, else `test-kit/runs` (R12.1).
export async function durationsRunsRoot({ store, config, cwd = process.cwd() } = {}) {
	if (store !== undefined) return resolve(cwd, store, 'runs');
	const { loadConfig } = await import('../config/index.js');
	const configPath = resolve(cwd, config ?? 'test-kit.config.json');
	try { return (await loadConfig(configPath)).runsRoot; }
	catch (error) {
		// Without --config, a missing default configuration falls back to the default store. A named file must load.
		if (config === undefined && error?.code === 'ENOENT') return resolve(cwd, 'test-kit', 'runs');
		throw error;
	}
}

// Reads `runs/<id>/run.json`: a regular file with no symbolic link in the path under the runs root, at most 16 MiB.
// Returns the parsed object, or throws a short reason that names no path.
async function readRun(root, id) {
	const directory = join(root, id), file = join(directory, 'run.json');
	for (const path of [directory, file]) {
		let entry;
		try { entry = await lstat(path); } catch (error) { throw new Error(error?.code === 'ENOENT' ? 'run not found' : 'run unreadable'); }
		if (entry.isSymbolicLink()) throw new Error('symbolic link in the run path');
		if (path === file && !entry.isFile()) throw new Error('run.json is not a regular file');
	}
	let handle;
	try { handle = await open(file, READ_FLAGS); } catch { throw new Error('run unreadable'); }
	try {
		const info = await handle.stat();
		if (!info.isFile()) throw new Error('run.json is not a regular file');
		if (info.size > MAX_RUN_BYTES) throw new Error('run.json exceeds 16 MiB');
		const bytes = Buffer.alloc(info.size + 1);
		let count = 0;
		while (count < bytes.length) {
			const { bytesRead } = await handle.read(bytes, count, bytes.length - count, null);
			if (!bytesRead) break;
			count += bytesRead;
		}
		if (count !== info.size) throw new Error('run.json changed during reading');
		const value = JSON.parse(bytes.subarray(0, count).toString('utf8'));
		if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('run.json is not an object');
		return value;
	} catch (error) {
		throw new Error(error instanceof SyntaxError ? 'run.json is not JSON' : error.message);
	} finally { await handle.close(); }
}

// One side: `{ ms, steps }` of the cell, or null with a reason. A missing run or a bad file never fails the query.
async function sideTimings(root, runId, targetId, viewportId, runs) {
	if (typeof runId !== 'string' || !CAPTURE_RUN_ID.test(runId)) return { value: null, reason: 'the run ID is not a capture run ID' };
	if (!runs.has(runId)) {
		try { runs.set(runId, { run: await readRun(root, runId) }); } catch (error) { runs.set(runId, { reason: error.message }); }
	}
	const { run, reason } = runs.get(runId);
	if (!run) return { value: null, reason };
	const captures = Array.isArray(run.captures) ? run.captures.filter((item) => item?.targetId === targetId && item?.viewportId === viewportId) : [];
	if (captures.length !== 1) return { value: null, reason: 'the run holds no single entry for the cell' };
	const timings = readTimings(captures[0].timings, { cell: true });
	return timings ? { value: timings } : { value: null, reason: 'the cell has no valid durations' };
}

export async function queryDurations(reportPath, { target, viewport, store, config, cwd = process.cwd() }) {
	const path = resolve(cwd, reportPath);
	const report = adaptReport(JSON.parse(await readSidecar(dirname(path), basename(path), 16_000_000)));
	const entry = report.entries.find((item) => item.id === target);
	if (!entry) throw new Error('Unknown target.');
	const rows = viewport == null ? entry.viewports : entry.viewports.filter((row) => row.id === viewport);
	if (viewport != null && !rows.length) throw new Error('Unknown target viewport.');
	const root = await durationsRunsRoot({ store, config, cwd });
	const ids = report.pair ? { a: report.pair.aRunId, b: report.pair.bRunId } : { a: null, b: report.subject.runId };
	const runs = new Map();
	const durations = [];
	for (const row of rows) {
		const item = { viewportId: row.id, a: null, b: null };
		const reasons = [];
		for (const side of ['a', 'b']) {
			if (ids[side] === null) continue;
			const result = await sideTimings(root, ids[side], target, row.id, runs);
			item[side] = result.value;
			if (result.reason) reasons.push(`${side.toUpperCase()}: ${result.reason}.`);
		}
		if (reasons.length) item.diagnostic = reasons.join(' ');
		durations.push(item);
	}
	// R11.2: the answer stays under the byte limit of every query. The report is untrusted, so its rows can be many.
	const result = { target, durations, note: DURATIONS_NOTE };
	if (!fitLists(result, () => [{ owner: result, key: 'durations', counter: 'durationsOmitted' }])) throw new Error('The answer exceeds the query byte limit. Name one viewport with --viewport.');
	return result;
}
