// Reads the reports of a delta (R9.22, R11.40, #522). The report files are untrusted: every read is bounded.
import { constants } from 'node:fs';
import { lstat, open, readdir, readlink, realpath } from 'node:fs/promises';
import { resolve, relative, join, sep, isAbsolute, dirname, basename } from 'node:path';
import { adaptReport } from '../report/model.js';
import { CAPTURE_RUN_ID } from '../query/durations.js';
import { computeDelta, noEarlierReport, incompatibility } from './compute.js';

// The size that `summary` accepts (R11.40).
export const MAX_REPORT_BYTES = 64 * 1024 * 1024;
// R9.22: the walk of `after --delta` and `delta --since previous`.
export const MAX_WALK_REPORTS = 200;
export const MAX_WALK_BYTES = 256 * 1024 * 1024;
// O_NOFOLLOW refuses a symbolic link at open. O_NONBLOCK makes the open of a FIFO return at once; fstat then refuses it.
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

function inside(base, path) {
	const offset = relative(base, path);
	return Boolean(offset) && offset !== '..' && !offset.startsWith(`..${sep}`) && !isAbsolute(offset);
}

// One component of a path: no symbolic link, and a folder, or a regular file when `last`. Returns its lstat.
async function plainEntry(path, last, stat = lstat) {
	let entry;
	try { entry = await stat(path); } catch (error) { throw new Error(error?.code === 'ENOENT' ? 'The report file does not exist.' : 'The report file cannot be read.'); }
	if (entry.isSymbolicLink()) throw new Error('The report path holds a symbolic link.');
	if (last ? !entry.isFile() : !entry.isDirectory()) throw new Error('The report path is not a regular file.');
	return entry;
}

// Checks each component from the root (the root too) to the file with lstat: no symbolic link, folders, then a regular
// file. Returns the lstat of the file.
export async function plainPath(root, file) {
	return plainPaths(root)(file);
}

// The check of `plainPath` for many files of one root in one pass. Each file gets its own lstat. A folder that several
// files share gets one lstat for the pass, and one more from `changedFolder(atOnce)`, which the caller asks after the last file:
// it returns the first folder of the pass that is no longer plain, or null. Without it a folder that became a symbolic
// link during the pass would stay accepted. Make a new checker for each pass. `stat` is for tests.
export function plainPaths(base, { stat = lstat } = {}) {
	const root = resolve(base);
	const folders = new Map();
	const folder = (path) => {
		if (!folders.has(path)) folders.set(path, (path === root ? Promise.resolve() : folder(dirname(path))).then(() => plainEntry(path, false, stat)));
		return folders.get(path);
	};
	const check = async (path) => {
		const file = resolve(path);
		if (!inside(root, file)) throw new Error('The report path is not a regular file.');
		await folder(dirname(file));
		return plainEntry(file, true, stat);
	};
	check.changedFolder = async (atOnce = 64) => {
		const paths = [...folders.keys()];
		for (let at = 0; at < paths.length; at += atOnce) {
			const part = paths.slice(at, at + atOnce);
			const plain = await Promise.all(part.map((path) => plainEntry(path, false, stat).then(() => true, () => false)));
			if (plain.includes(false)) return part[plain.indexOf(false)];
		}
		return null;
	};
	return check;
}

// The path of an open file as the kernel resolved it, or null where Node cannot ask for it (macOS, Windows).
async function kernelPath(handle) {
	if (process.platform !== 'linux') return null;
	try { return await readlink(`/proc/self/fd/${handle.fd}`); } catch { return null; }
}

function sameFile(a, b) {
	return a.dev === b.dev && a.ino === b.ino;
}

/**
 * Reads one report file: a regular file inside one of `roots`, no symbolic link from that root to the file and the
 * root itself no symbolic link, at most `maxBytes`. Returns `{ report, bytes }` with the adapted report. Throws a
 * short message on any failed check. The folders above a root are where the person put the store; they are not
 * checked (the macOS temp folder is a link).
 */
// `requireGenerated: false` skips the time rule of R9.20: the history walk of `tests` (R10.60) reads a report as the
// viewer reads it, and the viewer does not order reports by `meta.generated`.
export async function readReportFile(path, { roots, maxBytes = MAX_REPORT_BYTES, openedPath = kernelPath, requireGenerated = true }) {
	const file = resolve(path);
	const root = roots.map((item) => resolve(item)).find((item) => inside(item, file));
	if (!root) throw new Error('The report must be a file inside the store or the current directory.');
	const checked = await plainPath(root, file);
	let handle;
	try { handle = await open(file, READ_FLAGS); } catch { throw new Error('The report file cannot be read.'); }
	try {
		const info = await handle.stat();
		if (!info.isFile()) throw new Error('The report path is not a regular file.');
		// O_NOFOLLOW guards only the last component. A folder of the path that changes between the check and the open
		// can lead to another file. The open file must be the checked file, and the path must still be plain after it.
		// A walk of lstat calls is not atomic, so a folder swapped back and forth during both walks can still pass them.
		// Where the kernel names the path of the open file (Linux), that path must be inside the real root.
		if (!sameFile(info, checked) || !sameFile(info, await plainPath(root, file))) throw new Error('The report path changed during reading.');
		const opened = await openedPath(handle);
		if (opened !== null && !inside(await realpath(root), opened)) throw new Error('The report path changed during reading.');
		if (info.size > maxBytes) throw new Error('The report exceeds the size limit.');
		const bytes = Buffer.alloc(info.size + 1);
		let count = 0;
		while (count < bytes.length) {
			const { bytesRead } = await handle.read(bytes, count, bytes.length - count, null);
			if (!bytesRead) break;
			count += bytesRead;
		}
		if (count !== info.size) throw new Error('The report changed during reading.');
		// A file that fails after the read still counts its bytes against the bound of a walk.
		const fail = (message) => Object.assign(new Error(message), { bytes: count });
		let value;
		try { value = JSON.parse(bytes.subarray(0, count).toString('utf8')); } catch { throw fail('The report is not JSON.'); }
		let report;
		try { report = adaptReport(value); } catch (error) { throw fail(error.message); }
		// R9.20 orders the reports by `meta.generated`, and R9.22 copies it into `since`. A report without a valid time cannot be read.
		const generated = report.meta?.generated;
		if (requireGenerated && (typeof generated !== 'string' || !ISO_TIME.test(generated) || Number.isNaN(Date.parse(generated)) || new Date(generated).toISOString() !== generated)) throw fail('The report has no valid meta.generated.');
		return { report, bytes: count };
	} finally { await handle.close(); }
}

// The store ID of a report: `<id>` of `<store>/reports/<id>/report.json`, or null outside that store.
export function storeReportId(path, storePath) {
	const file = resolve(path), id = basename(dirname(file));
	if (basename(file) !== 'report.json' || !CAPTURE_RUN_ID.test(id)) return null;
	return dirname(dirname(file)) === join(resolve(storePath), 'reports') ? id : null;
}

/**
 * R9.22: the delta of report B against the newest report of the store with the same group whose `meta.generated` is
 * older and that passes every condition of R9.20. It reads at most the 200 newest report folders by report ID and at
 * most 256 MiB. A folder name of another form is skipped before it counts. A file that fails a check is skipped.
 */
export async function deltaSincePrevious(storePath, b, { excludeId = null, limits = {} } = {}) {
	const maxReports = limits.reports ?? MAX_WALK_REPORTS, maxBytes = limits.bytes ?? MAX_WALK_BYTES;
	const reports = join(resolve(storePath), 'reports');
	let names = [];
	try {
		const info = await lstat(reports);
		if (info.isDirectory() && !info.isSymbolicLink()) names = (await readdir(reports)).filter((name) => CAPTURE_RUN_ID.test(name) && name !== excludeId);
	} catch (error) { if (error?.code !== 'ENOENT') throw error; }
	// A report ID starts with the time of its run B, so the order of the names is the order of time (R6.41).
	names.sort().reverse();
	const limitText = maxBytes % (1024 * 1024) === 0 ? `${maxBytes / 1024 / 1024} MiB` : `${maxBytes} bytes`;
	const stopped = () => noEarlierReport(b, `no earlier comparable report before the read limit of ${limitText}`);
	let read = 0;
	for (const name of names.slice(0, maxReports)) {
		if (read >= maxBytes) return stopped();
		let found;
		try { found = await readReportFile(join(reports, name, 'report.json'), { roots: [storePath], maxBytes: Math.min(MAX_REPORT_BYTES, maxBytes - read) }); }
		catch (error) {
			// A file above the remaining budget stops the walk: the budget bounds the bytes, not the count.
			if (error.message === 'The report exceeds the size limit.' && maxBytes - read < MAX_REPORT_BYTES) return stopped();
			read += error.bytes ?? 0;
			continue;
		}
		read += found.bytes;
		if (incompatibility(found.report, b) === null) return computeDelta(found.report, b, { reportId: name });
	}
	return noEarlierReport(b, `no earlier comparable report in the newest ${maxReports} reports`);
}
