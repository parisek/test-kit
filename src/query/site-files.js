// R11.52: `query REPORT --artifact site-files [--max-lines N]`. The artifact has one scope, so the query takes no
// target and no viewport. The report and the sidecar are untrusted: both are validated, and the answer is bounded.
import { dirname, basename, resolve } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { comparisonDetail } from '../artifacts/schema.js';
import { PROJECT_TARGET } from '../report/catalog.js';
import { SITE_FILE_NAMES, FILE_TITLES } from '../site-files/schema.js';
import { clip, fitLists } from './bound.js';

const NEXT_NONE = 'This report holds no site files. Capture both sides with --artifacts screenshot,site-files, then compare.';

export async function querySiteFiles(reportPath, { maxLines = 40 } = {}) {
	if (!Number.isInteger(maxLines) || maxLines < 1 || maxLines > 100) throw new Error('maxLines must be 1..100.');
	const path = resolve(reportPath), root = dirname(path);
	const report = adaptReport(JSON.parse(await readSidecar(root, basename(path), 16_000_000)));
	const index = report.entries.find(entry => entry.id === PROJECT_TARGET)?.artifacts?.['site-files'];
	if (!index) return { artifact: 'site-files', state: null, files: null, next: NEXT_NONE };
	const result = { artifact: 'site-files', state: clip(index.state, 64), diagnostic: typeof index.diagnostic === 'string' ? index.diagnostic.slice(0, 500) : null, changed: index.diff?.changed === true, files: null, next: 'Open the project entry in the viewer.' };
	if (!index.diff?.src) return result;
	const detail = comparisonDetail('site-files', JSON.parse(await readSidecar(root, index.diff.src, 4 * 1024 * 1024)));
	let remaining = maxLines;
	const take = (lines = [], omitted = 0) => { const kept = lines.slice(0, remaining); remaining -= kept.length; return { lines: kept, omitted: omitted + lines.length - kept.length }; };
	result.files = SITE_FILE_NAMES.filter(name => detail.files[name]).map(name => {
		const item = detail.files[name];
		const side = record => record ? { state: record.state, statusCode: record.statusCode ?? null, ...(record.reason !== undefined ? { reason: record.reason } : {}), ...(record.origin !== undefined ? { origin: record.origin } : {}), ...(record.bytes !== undefined ? { bytes: record.bytes } : {}), ...(record.truncated ? { truncated: true } : {}) } : null;
		const onlyInA = take(item.onlyInA, item.omittedA), onlyInB = take(item.onlyInB, item.omittedB);
		return { file: FILE_TITLES[name], a: side(item.a), b: side(item.b), changed: item.changed,
			...(item.changed ? { onlyInA: onlyInA.lines, onlyInAOmitted: onlyInA.omitted, onlyInB: onlyInB.lines, onlyInBOmitted: onlyInB.omitted } : {}),
			...(item.reordered ? { reordered: true } : {}), ...(item.blocksAll ? { blocksAll: item.blocksAll } : {}) };
	});
	// R11.2: halve the line lists until the answer fits. The omitted counts say what the cut left out.
	const lists = () => result.files.flatMap(file => file.changed ? [{ owner: file, key: 'onlyInA', counter: 'onlyInAOmitted' }, { owner: file, key: 'onlyInB', counter: 'onlyInBOmitted' }] : []);
	if (!fitLists(result, lists)) throw new Error('The answer exceeds the query byte limit. Open the report in the viewer.');
	return result;
}
