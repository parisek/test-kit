// The sidecar reader of the site layers (R10.81, R10.82, R10.86, #579). The path comes from an untrusted report: only a
// plain relative path inside the folder of the report, requested from the page origin, at most `maxBytes`.
// `budget` ({ read, max, over }) counts the bytes of one view. Rejects on any failed check; a file that would pass the
// budget sets `budget.over`. It is the reader of `readLayerSidecars` (src/report/site-layers.js).
import { relativePath, sameOriginUrl } from '../../../src/report/safe.js';

// A file that fails a rule fails it again, so only a failure without this mark (the network, a server error) is worth another read.
const refused = (reason) => Object.assign(new Error(reason), { refused: true });

export function sidecarReader(base, { fetch = globalThis.fetch } = {}) {
	return async (src, { maxBytes, budget }) => {
		const url = relativePath(src) ? sameOriginUrl(src, base) : null;
		if (!url) throw refused('unsafe path');
		const abort = new AbortController();
		const left = budget.max - budget.read;
		if (left <= 0) { budget.over = true; throw refused('bound'); }
		// A redirect can leave the page origin, so it fails the read.
		const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal: abort.signal });
		const chunks = [];
		let size = 0;
		try {
			if (response.status >= 500) throw new Error('server');
			if (response.status !== 200 || !response.body) throw refused('missing');
			// A file that names its size is refused before it is read.
			if (Number(response.headers.get('content-length')) > maxBytes) throw refused('size');
			const reader = response.body.getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				size += value.byteLength;
				if (size > left) { budget.over = true; throw refused('bound'); }
				if (size > maxBytes) throw refused('size');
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
		const text = await new Blob(chunks).text();
		try { return JSON.parse(text); } catch { throw refused('not JSON'); }
	};
}

/**
 * One read of a layer that can follow a read that failed (R10.81, R10.82). `known` is a Map of the files that were read before:
 * they come from the memory and count in the budget with their size, so the bound stays the bound of one view.
 * `failed()` says that a file is worth another read.
 */
export function layerReader(read, known) {
	let failed = false;
	return {
		failed: () => failed,
		async read(src, limits) {
			const { budget } = limits;
			const before = known.get(src);
			if (before) {
				if (budget.read + before.bytes > budget.max) { budget.over = true; throw refused('bound'); }
				budget.read += before.bytes;
				return before.value;
			}
			const start = budget.read;
			try {
				const value = await read(src, limits);
				known.set(src, { value, bytes: budget.read - start });
				return value;
			} catch (problem) {
				if (!problem?.refused) failed = true;
				throw problem;
			}
		},
	};
}
