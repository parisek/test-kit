// `delta REPORT [--since REPORT|previous] [--store PATH] [--config FILE]` (R11.40, #522). It writes nothing.
import { resolveStore } from '../workflow/index.js';
import { fitLists, markCut } from '../query/bound.js';
import { computeDelta } from './compute.js';
import { readReportFile, storeReportId, deltaSincePrevious } from './store.js';

const NEXT = [
	'Use query REPORT --target ID --viewport ID --artifact KIND for the evidence of one item (html, status, content, behavior, layout).',
	'Open a screenshot item with test-kit serve REPORT.',
	'A delta is evidence, not a verdict: an incompatible delta never reads as "nothing changed".',
];

export async function queryDelta(reportPath, { since, store, config, cwd = process.cwd() } = {}) {
	const storePath = resolveStore({ store, config });
	const roots = [storePath, cwd];
	const { report: b } = await readReportFile(reportPath, { roots });
	let delta;
	if (since === undefined && b.delta !== undefined) delta = b.delta;
	else if (since === undefined || since === 'previous') {
		const id = storeReportId(reportPath, storePath);
		if (!id) throw new Error('--since previous needs REPORT as reports/<id>/report.json of the store. Use --since REPORT to name report A.');
		delta = await deltaSincePrevious(storePath, b, { excludeId: id });
	} else {
		const { report: a } = await readReportFile(since, { roots });
		delta = computeDelta(a, b, { reportId: storeReportId(since, storePath) });
	}
	// R11.2, R11.5: at most 500 items, under the byte limit, and a `next`. The stored diagnostic can name long lists.
	const result = { ...delta, items: [...delta.items], ...(delta.diagnostic !== undefined ? { diagnostic: markCut(delta.diagnostic, 2000) } : {}), next: NEXT };
	if (!fitLists(result, () => [{ owner: result, key: 'items', counter: 'itemsOmitted' }])) throw new Error('The answer exceeds the query byte limit.');
	return result;
}
