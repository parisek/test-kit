// `query REPORT --near [--target ID] [--kind KIND] [--within P] [--max-targets N] [--max-lines N]` (R9.26, R9.27,
// #527): results that pass, with the margin to their limit. The report and its sidecars are untrusted. A near miss is
// never a finding: it changes no class, no state and no exit code. The query writes nothing. The model is pure and
// shared with the 2.0 viewer (`src/report/near.js`); this file adds the files and the bounds.
import { dirname, basename, resolve } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { MAX_NEAR_ITEMS, NEAR_KINDS, NEAR_NOTE, nearMisses } from '../report/near.js';
import { readPlainJson } from './plain-file.js';
import { nextCommand } from './exceptions.js';
import { markCut, wasCut, fitLists } from './bound.js';

export { MAX_NEAR_BYTES, NEAR_KINDS } from '../report/near.js';
// The artifact that `query --artifact` reads for an item (null: the viewer).
const QUERY_ARTIFACT = { speed: 'lighthouse', layout: 'layout', contrast: 'a11y', pixel: null, standing: null };
const SPEED_NEXT = 'Run diff again: a lighthouse comparison of 1.8 or later records the budgets of run B (R9.26).';
const CONTRAST_NEXT = 'Run capture --packs with the a11y pack (R13.51) to record contrast.';

const round3 = (value) => Math.round(value * 1000) / 1000;

export async function queryNear(reportPath, { target, kind, within = 10, maxTargets = 50, maxLines = MAX_NEAR_ITEMS } = {}) {
	if (!Number.isInteger(within) || within < 1 || within > 50) throw new Error('--within must be an integer percent from 1 to 50.');
	if (!Number.isInteger(maxTargets) || maxTargets < 1 || maxTargets > 1000) throw new Error('maxTargets must be an integer from 1 to 1000.');
	if (!Number.isInteger(maxLines) || maxLines < 1 || maxLines > 1000) throw new Error('maxLines must be an integer from 1 to 1000.');
	if (kind !== undefined && !NEAR_KINDS.includes(kind)) throw new Error(`--kind must be one of ${NEAR_KINDS.join(', ')}.`);
	const path = resolve(reportPath);
	const folder = dirname(path);
	const report = adaptReport(JSON.parse(await readSidecar(folder, basename(path), 16_000_000)));
	if (target !== undefined && !report.entries.some((entry) => entry.id === target)) throw new Error('Unknown target.');
	const { items: all, states: kinds, unmeasured, cellsOmitted } = await nearMisses(report, (src, options) => readPlainJson(folder, src, options), { target, kinds: kind === undefined ? NEAR_KINDS : [kind], within, maxTargets });
	const items = all.slice(0, maxLines).map(({ kind: name, targetId, viewportId, subject, value, limit, margin, share, rangeCrosses }) => ({
		kind: name, targetId: markCut(targetId), viewportId: markCut(viewportId), ...(wasCut(targetId) || wasCut(viewportId) ? { idTruncated: true } : {}),
		subject, value: round3(value), limit: round3(limit), margin: round3(margin), share: round3(share), ...(name === 'speed' ? { rangeCrosses } : {}) }));
	const next = [];
	const first = all[0];
	// The report is untrusted: nextCommand names a report ID in a command line only when the ID is plain.
	const viewer = 'Open the target in the viewer with test-kit serve.';
	if (first) next.push(QUERY_ARTIFACT[first.kind] ? nextCommand(first.targetId, first.viewportId, QUERY_ARTIFACT[first.kind], viewer) : viewer);
	if (kinds.speed?.state === 'not-recorded') next.push(SPEED_NEXT);
	if (kinds.contrast?.state === 'not-recorded') next.push(CONTRAST_NEXT);
	if (!next.length) next.push('Use --within with a larger percent, or summary for the findings.');
	const result = { within, items, itemsOmitted: all.length - items.length, kinds, unmeasured, cellsOmitted, note: NEAR_NOTE, next };
	if (!fitLists(result, () => [{ owner: result, key: 'items', counter: 'itemsOmitted' }])) throw new Error('The answer exceeds the query byte limit.');
	return result;
}
