// Reads and writes `test-kit.standing.json` (R9.15). The only module of the area that touches the file system.
// It follows the file discipline of the allowlist (src/allowlist/file.js): no config key, a flag overrides the path,
// a missing file is empty, an invalid file fails, and a write goes through a temporary file and a rename.
// The read is stricter than that of the allowlist: the path must name a regular file (see readBytes).
import { constants } from 'node:fs';
import { open, lstat, writeFile, rename, unlink } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { STANDING_FILE, MAX_FILE_BYTES, normalizeStanding, parseStanding, scopeKey } from './model.js';

// The path of the standing file: the `--standing` value, else the file beside the config. There is no config key.
export function standingPath({ configPath = 'test-kit.config.json', override } = {}) {
	return override !== undefined ? resolve(override) : join(dirname(resolve(configPath)), STANDING_FILE);
}

// O_NOFOLLOW refuses a symbolic link at open. O_NONBLOCK makes the open of a FIFO return at once, so a FIFO that replaces
// the file after `lstat` cannot hang the command; `fstat` then refuses it. Both are 0 where the platform has no flag.
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const NOT_REGULAR = 'Invalid standing known differences: the path is not a regular file. A symbolic link, a FIFO, a device and a directory are refused.';

// Returns the bytes of the file, or null when the file does not exist. Anything but a regular file, or a file over 1 MB, is an error.
// `lstat` sees the path itself, so it refuses a symbolic link before any open. `fstat` of the handle must show the same
// regular file (dev and ino), so a path that changes between the two calls is refused too.
async function readBytes(file) {
	let entry;
	try { entry = await lstat(file); } catch (error) {
		if (error.code === 'ENOENT') return null;
		throw error;
	}
	if (!entry.isFile()) throw new Error(NOT_REGULAR);
	let handle;
	try { handle = await open(file, READ_FLAGS); } catch (error) {
		if (error.code === 'ENOENT') throw new Error('Invalid standing known differences: the file changed during reading.');
		if (error.code === 'ELOOP') throw new Error(NOT_REGULAR);
		throw error;
	}
	try {
		const info = await handle.stat();
		if (!info.isFile()) throw new Error(NOT_REGULAR);
		if (info.dev !== entry.dev || info.ino !== entry.ino) throw new Error('Invalid standing known differences: the file changed during reading.');
		if (info.size > MAX_FILE_BYTES) throw new Error('Invalid standing known differences: the file is larger than 1 MB.');
		const bytes = Buffer.alloc(info.size + 1);
		let length = 0;
		while (length < bytes.length) {
			const { bytesRead } = await handle.read(bytes, length, bytes.length - length, null);
			if (!bytesRead) break;
			length += bytesRead;
		}
		if (length > info.size) throw new Error('Invalid standing known differences: the file changed during reading.');
		return bytes.subarray(0, length);
	} finally { await handle.close(); }
}

// A missing file is an empty list. An invalid file throws: it never falls back to an empty list.
// `sideIds`, when given, are the configured side ids: an entry that names another side is an error.
export async function readStanding(file, options) {
	const bytes = await readBytes(file);
	return { entries: bytes === null ? [] : parseStanding(bytes, options).entries, bytes };
}

// The file must be unchanged since it was read. A file that did not exist must still not exist.
async function commitStanding(file, original, updated) {
	const temporary = `${file}.test-kit-${process.pid}-${Date.now()}.tmp`;
	try {
		await writeFile(temporary, `${JSON.stringify(updated, null, 2)}\n`, { flag: 'wx', mode: 0o644 });
		const current = await readBytes(file);
		const same = original === null ? current === null : current !== null && current.equals(original);
		if (!same) throw new Error('The standing file changed during recording. No update is written.');
		await rename(temporary, file);
	} finally { await unlink(temporary).catch(() => {}); }
}

// Adds one entry. It never edits or removes an entry. A repeated id or a repeated scope is refused.
export async function appendStanding(file, entry) {
	const { entries, bytes } = await readStanding(file);
	if (entries.some((item) => item.id === entry.id)) throw new Error(`The standing file already has an entry with the id ${entry.id}. Pass another --id.`);
	if (entries.some((item) => scopeKey(item) === scopeKey(entry))) throw new Error('The standing file already has an entry for this pair kind, these sides, this target and this viewport. Edit test-kit.standing.json by hand to change it.');
	const updated = normalizeStanding({ schemaVersion: 1, entries: [...entries, entry] });
	await commitStanding(file, bytes, updated);
	return updated.entries.length;
}
