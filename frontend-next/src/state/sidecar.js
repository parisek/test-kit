// The sidecar reader of the site layers (R10.81, R10.82, R10.86, #579). The path comes from an untrusted report: only a
// plain relative path inside the folder of the report, requested from the page origin, at most `maxBytes`.
// `budget` ({ read, max, over }) counts the bytes of one view. Rejects on any failed check; a file that would pass the
// budget sets `budget.over`. It is the reader of `readLayerSidecars` (src/report/site-layers.js).
import { relativePath, sameOriginUrl } from '../../../src/report/safe.js';

export function sidecarReader(base, { fetch = globalThis.fetch } = {}) {
	return async (src, { maxBytes, budget }) => {
		const url = relativePath(src) ? sameOriginUrl(src, base) : null;
		if (!url) throw new Error('unsafe path');
		const abort = new AbortController();
		const left = budget.max - budget.read;
		if (left <= 0) { budget.over = true; throw new Error('bound'); }
		// A redirect can leave the page origin, so it fails the read.
		const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal: abort.signal });
		const chunks = [];
		let size = 0;
		try {
			if (response.status !== 200 || !response.body) throw new Error('missing');
			// A file that names its size is refused before it is read.
			if (Number(response.headers.get('content-length')) > maxBytes) throw new Error('size');
			const reader = response.body.getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				size += value.byteLength;
				if (size > left) { budget.over = true; throw new Error('bound'); }
				if (size > maxBytes) throw new Error('size');
				chunks.push(value);
			}
		} catch (problem) {
			// The bytes that came count, also for a refused file: one view reads at most 64 MiB in all (R10.81, R10.82). A file
			// that names its size is refused before a byte comes, as in the reader of `query --layer`.
			budget.read += size;
			abort.abort();
			throw problem;
		}
		budget.read += size;
		return JSON.parse(await new Blob(chunks).text());
	};
}
