// The contrast facts of `query REPORT --target ID --viewport ID --artifact a11y` (R6.48, #525). The report and its
// sidecar are untrusted. The sidecar of run B is read from `evidence.src`: a plain relative path inside the report
// folder, a regular file with no symbolic link in the path, at most 2 MiB.
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { relativePath } from '../report/safe.js';
import { readContrast, contrastCounts, MAX_SIDECAR_BYTES } from '../packs/a11y/contrast.js';
import { outputBytes, OUTPUT_BYTE_LIMIT } from './bound.js';

export const CONTRAST_NEXT = 'Run capture --packs with the a11y pack (R13.51) to record contrast.';
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

async function readEvidence(root, src) {
	if (typeof src !== 'string' || !relativePath(src)) throw new Error('unsafe path');
	let current = root;
	const parts = src.split('/');
	for (const [index, part] of parts.entries()) {
		current = join(current, part);
		const entry = await lstat(current);
		if (entry.isSymbolicLink() || (index < parts.length - 1 ? !entry.isDirectory() : !entry.isFile())) throw new Error('not a plain path');
	}
	const handle = await open(current, READ_FLAGS);
	try {
		const info = await handle.stat();
		if (!info.isFile() || info.size > MAX_SIDECAR_BYTES) throw new Error('not a bounded file');
		const bytes = Buffer.alloc(info.size + 1);
		let count = 0;
		while (count < bytes.length) {
			const { bytesRead } = await handle.read(bytes, count, bytes.length - count, null);
			if (!bytesRead) break;
			count += bytesRead;
		}
		if (count !== info.size) throw new Error('changed during reading');
		return JSON.parse(bytes.subarray(0, count).toString('utf8'));
	} finally { await handle.close(); }
}

// The keys that the answer adds: `contrast` (or null with a `next`), `nodesOmitted` and `counts`.
// `nodesOmitted` counts every node that the answer leaves out: the nodes beyond --max-lines, the nodes that the
// reader left out and the nodes that the stored key already left out.
export async function contrastAnswer(root, index, maxLines) {
	let value;
	try { value = await readEvidence(root, index?.evidence?.src); } catch { value = null; }
	const contrast = value !== null && typeof value === 'object' ? readContrast(value.contrast) : null;
	if (!contrast) return { contrast: null, next: CONTRAST_NEXT };
	const nodes = contrast.nodes.slice(0, maxLines);
	return { contrast: { version: contrast.version, nodes }, nodesOmitted: contrast.omitted + contrast.nodes.length - nodes.length, counts: contrastCounts(contrast.nodes) };
}

// R6.48: above the byte limit of R11.2, the nodes leave from the end until the answer fits. Changes it in place.
export function fitContrastAnswer(result, limit = OUTPUT_BYTE_LIMIT) {
	while (result.contrast?.nodes?.length && outputBytes(result) > limit) { result.contrast.nodes.pop(); result.nodesOmitted++; }
	return result;
}
