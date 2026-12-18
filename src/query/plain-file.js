// One bounded reader for the files that a report indexes (R9.24, R9.26). The path comes from the untrusted report: a
// plain relative path inside the folder of the report, no symbolic link in the path, a regular file of at most
// `maxBytes`. `budget` ({ read, max, over }) counts the bytes of all files of one answer. Throws on any failed check;
// a file that would pass the budget is not read and sets `budget.over`.
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { relativePath } from '../report/safe.js';

const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

export async function readPlainJson(folder, path, { maxBytes, budget = null }) {
	if (!relativePath(path)) throw new Error('unsafe path');
	let current = folder;
	const parts = path.split('/');
	for (const [index, part] of parts.entries()) {
		current = join(current, part);
		const entry = await lstat(current);
		if (entry.isSymbolicLink()) throw new Error('symbolic link');
		if (index < parts.length - 1 ? !entry.isDirectory() : !entry.isFile()) throw new Error('not a regular file');
	}
	const handle = await open(current, READ_FLAGS);
	try {
		const info = await handle.stat();
		if (!info.isFile() || info.size > maxBytes) throw new Error('size');
		if (budget) {
			if (budget.read + info.size > budget.max) { budget.over = true; throw new Error('bound'); }
			budget.read += info.size;
		}
		const bytes = Buffer.alloc(info.size + 1);
		let count = 0;
		while (count < bytes.length) {
			const { bytesRead } = await handle.read(bytes, count, bytes.length - count, null);
			if (!bytesRead) break;
			count += bytesRead;
		}
		if (count !== info.size) throw new Error('changed');
		return JSON.parse(bytes.subarray(0, count).toString('utf8'));
	} finally { await handle.close(); }
}
