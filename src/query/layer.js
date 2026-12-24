// `query REPORT --layer ID [--max-targets N] [--max-lines N]` (R11.33, #579): one site layer of a report, by page and by
// cause. The facts come from the pure functions of `src/report/site-layers.js`. The report and its sidecars are
// untrusted: a sidecar passes the file rules of `plain-file.js`, and every list is bounded. The query writes nothing.
import { dirname, basename, resolve } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { artifactIndex, artifactState } from '../report/classify.js';
import { LAYER_ARTIFACTS } from '../report/catalog.js';
import { LAYER_IDS, TURN_ON, readLayerSidecars, siteLayer } from '../report/site-layers.js';
import { readPlainJson } from './plain-file.js';
import { nextCommand } from './exceptions.js';
import { markCut, wasCut, fitLists } from './bound.js';

const VIEWER = 'Open the report in the viewer with test-kit serve.';
// R10.81: `serve` does not serve the contrast data, so the viewer is no next step.
const CONTRAST_UNREAD = 'Some contrast data was not read. Query one page: query REPORT --target ID --viewport ID --artifact a11y.';
const NOT_RECORDED = {
	contrast: 'Contrast is not recorded in this report. Run capture --packs with the a11y pack (R13.51) again, then compare.',
	speed: 'The speed comparison is not recorded in this report. Run perf for both sides, then diff.',
	readability: TURN_ON.readability,
};
const named = ({ targetId, viewportId, ...rest }) => ({ targetId: markCut(targetId), ...(viewportId === undefined ? {} : { viewportId: markCut(viewportId) }),
	...(wasCut(targetId) || wasCut(viewportId) ? { idTruncated: true } : {}), ...rest });

function nextOf(report, model) {
	if (model.state === 'not-selected') return TURN_ON[model.layer];
	const first = model.byPage[0];
	if (!first && model.layer === 'contrast' && model.notRead) return CONTRAST_UNREAD;
	if (!first) return model.state === 'not-recorded' ? NOT_RECORDED[model.layer] : model.siteFiles && (model.siteFiles.changed !== false || model.siteFiles.absent !== 0) ? 'query REPORT --artifact site-files' : VIEWER;
	const entry = report.entries.find((item) => item.id === first.targetId);
	// The artifact of the first failing check, else one that is not complete, else the first one that the cell indexes.
	const failing = report.findings.find((finding) => finding.targetId === first.targetId && finding.checkId === first.cell.checks?.[0] && LAYER_ARTIFACTS.includes(finding.artifact))?.artifact;
	const artifact = { contrast: 'a11y', speed: 'lighthouse', readability: 'content' }[model.layer]
		?? failing ?? LAYER_ARTIFACTS.find((kind) => artifactIndex(entry, first.viewportId, kind) && artifactState(entry, first.viewportId, kind) !== 'complete') ?? LAYER_ARTIFACTS.find((kind) => artifactIndex(entry, first.viewportId, kind));
	return nextCommand(first.targetId, first.viewportId, artifact, VIEWER);
}

export async function queryLayer(reportPath, { layer, maxTargets = 20, maxLines = 20, limits } = {}) {
	if (!LAYER_IDS.includes(layer)) throw new Error(`--layer must be ${LAYER_IDS.slice(0, -1).join(', ')} or ${LAYER_IDS.at(-1)}.`);
	if (!Number.isInteger(maxTargets) || maxTargets < 1 || maxTargets > 1000) throw new Error('maxTargets must be an integer from 1 to 1000.');
	if (!Number.isInteger(maxLines) || maxLines < 1 || maxLines > 100) throw new Error('maxLines must be an integer from 1 to 100.');
	const path = resolve(reportPath), folder = dirname(path);
	const report = adaptReport(JSON.parse(await readSidecar(folder, basename(path), 16_000_000)));
	// A test can lower the bounds of R10.81 and the byte limit of R11.2 to reach the cuts.
	const sidecars = await readLayerSidecars(report, layer, (src, options) => readPlainJson(folder, src, options), limits?.sidecars);
	const model = siteLayer(report, layer, sidecars);
	const over = (list, max) => Math.max(0, list.length - max);
	const answer = {
		layer, state: model.state,
		byPage: model.byPage.slice(0, maxTargets).map(named), byPageOmitted: over(model.byPage, maxTargets),
		byCause: model.byCause.slice(0, maxLines), byCauseOmitted: over(model.byCause, maxLines),
		cells: model.cells.slice(0, maxTargets).map(named), cellsOmitted: over(model.cells, maxTargets),
		// R11.2: a cut list carries an omitted count, so `uncomputed` has one too.
		uncomputed: model.uncomputed.slice(0, maxLines).map(named), uncomputedOmitted: over(model.uncomputed, maxLines),
		siteFiles: model.siteFiles, folded: model.folded, notRead: model.notRead, notRecorded: model.notRecorded, notSelected: model.notSelected,
		next: nextOf(report, model),
	};
	const lists = () => ['byPage', 'byCause', 'cells', 'uncomputed'].map((key) => ({ owner: answer, key, counter: `${key}Omitted` }));
	if (!fitLists(answer, lists, limits?.output)) throw new Error('The answer exceeds the query byte limit.');
	return answer;
}
