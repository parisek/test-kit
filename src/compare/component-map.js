// The component map of one side of a cell (R6.51, #523). It reads the stored `html` artifact of the cell and
// lists its components with the pure `listComponents`. Run data is untrusted: only fixed diagnostics and checked
// values leave this module.
import { join } from 'node:path';
import { readSidecar } from '../artifacts/compare.js';
import { listComponents } from './components.js';

const HTML_TYPES = ['text/html', 'application/xhtml+xml'];

const unmeasured = (state, diagnostic) => ({ state, items: [], diagnostic });

// Returns `{ state, items, omitted?, diagnostic? }`, or null when the run holds no capture entry for the cell.
// `expectStatus` is the expected status of the target (R8.17), the value that the availability rule of R6.1 reads.
export async function componentSide({ run, capture, expectStatus, prefix, runsRoot }) {
	if (!capture) return null;
	if (!(run.settings.artifacts ?? ['screenshot']).includes('html')) return unmeasured('missing', 'The run did not capture the html artifact.');
	const index = capture.artifacts?.html;
	if (!index || index.state !== 'captured') {
		return index?.state === 'failed' ? unmeasured('failed', 'The html artifact of the cell failed.') : unmeasured('missing', 'The cell has no html artifact.');
	}
	const status = capture.statusCode;
	if (status == null) return unmeasured('missing', 'The capture of the cell has no HTTP status.');
	if (!Number.isInteger(status)) return unmeasured('missing', 'The capture of the cell has an invalid HTTP status.');
	if (status >= 400 && status !== expectStatus) return unmeasured('missing', `The page answered HTTP ${status}, so the response is an error page.`);
	const type = typeof index.contentType === 'string' ? index.contentType.trim().toLowerCase() : '';
	if (!HTML_TYPES.some((prefix) => type.startsWith(prefix))) return unmeasured('missing', 'The response is not HTML.');
	let bytes;
	try { bytes = await readSidecar(join(runsRoot, run.id), index.path); }
	catch { return unmeasured('failed', 'The html artifact is missing, invalid, or exceeds its limit.'); }
	// R6.51: the bytes are read as UTF-8. A byte sequence that is not UTF-8 becomes U+FFFD, which no ID holds.
	const text = new TextDecoder('utf-8', { ignoreBOM: false }).decode(bytes);
	return { state: 'complete', ...listComponents(text, prefix) };
}
