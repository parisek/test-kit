// The server HTML of one cell for the machine readability checks (R6.53, #528): the bytes of the stored `html`
// artifact of the same run and cell, read as UTF-8 text. Run data is untrusted: only fixed reasons leave this module.
import { join } from 'node:path';
import { readSidecar } from '../artifacts/compare.js';

const HTML_TYPES = ['text/html', 'application/xhtml+xml'];

// Returns `{ text }`, or `{ reason }` when the artifact cannot be used. `expectStatus` is the expected status of the
// target (R8.17), the value that the availability rule of R6.1 reads.
export async function serverHtml({ run, capture, expectStatus, runsRoot }) {
	const index = capture?.artifacts?.html;
	if (!index || index.state !== 'captured') return { reason: 'The html artifact of the cell is not captured.' };
	const status = capture.statusCode;
	if (status == null) return { reason: 'The capture of the cell has no HTTP status.' };
	if (!Number.isInteger(status)) return { reason: 'The capture of the cell has an invalid HTTP status.' };
	if (status >= 400 && status !== expectStatus) return { reason: `The page answered HTTP ${status}, so the response is an error page.` };
	const type = typeof index.contentType === 'string' ? index.contentType.trim().toLowerCase() : '';
	if (!HTML_TYPES.some((prefix) => type.startsWith(prefix))) return { reason: 'The response is not HTML.' };
	try {
		const bytes = await readSidecar(join(runsRoot, run.id), index.path);
		return { text: new TextDecoder('utf-8').decode(bytes) };
	} catch { return { reason: 'The html artifact is missing, invalid, or exceeds its limit.' }; }
}

// The origin of the side of a run and the path of the target on it, for `canonical` (R6.54).
export function pageLocation(run, targetId) {
	const target = run.settings.targets.find((item) => item.id === targetId);
	const origin = run.settings.sides?.[run.side]?.origin;
	const path = target?.paths?.[run.side] ?? target?.path ?? '/';
	return { origin: typeof origin === 'string' ? origin : undefined, pagePath: typeof path === 'string' ? path : '/' };
}
