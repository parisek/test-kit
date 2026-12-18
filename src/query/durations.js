// `query REPORT --target ID --durations` (R6.41, #520): the durations of each viewport of a target, read from the
// run.json of each run. The report is untrusted, so the run IDs in it are untrusted too. A duration is never a finding.
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { dirname, basename, resolve, join, relative, isAbsolute, sep } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { readTimings } from '../capture/timings.js';
import { fitLists } from './bound.js';

// The form that `createRunId` writes: the ISO time of the capture, the process ID and the commit (R6.41).
export { CAPTURE_RUN_ID } from '../report/run-id.js';
import { CAPTURE_RUN_ID } from '../report/run-id.js';
const MAX_RUN_BYTES = 16 * 1024 * 1024;
// O_NOFOLLOW refuses a symbolic link at open. O_NONBLOCK makes the open of a FIFO return at once; fstat then refuses it.
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
export const DURATIONS_NOTE = 'Measured on the machine of each run. A difference between two machines is no regression.';

// The runs root: `<store>/runs` with --store, else the runsRoot of the configuration, else `test-kit/runs` (R12.1).
export async function durationsRunsRoot(options = {}) {
	return (await runsLocation(options)).root;
}

// The runs root and the directory that its path starts from: the working directory for --store and for the
// default store, the directory of the configuration for its runsRoot.
export async function runsLocation({ store, config, cwd = process.cwd() } = {}) {
	if (store !== undefined) {
		// A store outside the working directory is checked from the folder that holds it: the store and its runs folder.
		const storePath = resolve(cwd, store);
		return { root: join(storePath, 'runs'), base: inside(resolve(cwd), storePath) ? resolve(cwd) : dirname(storePath) };
	}
	const { loadConfig } = await import('../config/index.js');
	const configPath = resolve(cwd, config ?? 'test-kit.config.json');
	try { return { root: (await loadConfig(configPath)).runsRoot, base: dirname(configPath) }; }
	catch (error) {
		// Without --config, a missing default configuration falls back to the default store. A named file must load.
		if (config === undefined && error?.code === 'ENOENT') return { root: resolve(cwd, 'test-kit', 'runs'), base: resolve(cwd) };
		throw error;
	}
}

function inside(base, path) {
	const offset = relative(base, path);
	return Boolean(offset) && offset !== '..' && !offset.startsWith(`..${sep}`) && !isAbsolute(offset);
}

// R6.41: no symbolic link in the path. Every component from the base directory to the runs root must be a plain
// directory, the runs root too. A root outside the base is checked from the root down. For --store the base is the
// folder that holds the store, so the store itself is checked too; the folders above it are where the person put
// the store (the macOS temp folder is a link).
// Returns null for a plain root, else a short reason that names no path.
export async function runsRootProblem(root, base) {
	const offset = relative(base, root);
	const paths = [];
	if (inside(base, root)) {
		let current = base;
		for (const part of offset.split(sep)) paths.push(current = join(current, part));
	} else paths.push(root);
	for (const path of paths) {
		let entry;
		try { entry = await lstat(path); } catch (error) { return error?.code === 'ENOENT' ? 'run not found' : 'run unreadable'; }
		if (entry.isSymbolicLink()) return 'symbolic link in the run path';
		if (!entry.isDirectory()) return 'the runs root is not a directory';
	}
	return null;
}

// Reads `runs/<id>/run.json`: a regular file with no symbolic link in the path under the runs root, at most 16 MiB.
// Returns the parsed object, or throws a short reason that names no path.
export async function readRun(root, id, { onBytes = () => {} } = {}) {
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
		// The walk of R6.45 counts the bytes it reads, also of a file that then fails.
		onBytes(info.size);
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
async function sideTimings(root, runId, targetId, viewportId, runs, rootProblem) {
	if (typeof runId !== 'string' || !CAPTURE_RUN_ID.test(runId)) return { value: null, reason: 'the run ID is not a capture run ID' };
	if (rootProblem) return { value: null, reason: rootProblem };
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
	const { root, base } = await runsLocation({ store, config, cwd });
	const rootProblem = await runsRootProblem(root, base);
	const ids = report.pair ? { a: report.pair.aRunId, b: report.pair.bRunId } : { a: null, b: report.subject.runId };
	const runs = new Map();
	const durations = [];
	for (const row of rows) {
		const item = { viewportId: row.id, a: null, b: null };
		const reasons = [];
		for (const side of ['a', 'b']) {
			if (ids[side] === null) continue;
			const result = await sideTimings(root, ids[side], target, row.id, runs, rootProblem);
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
