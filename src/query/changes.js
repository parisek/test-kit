// `query REPORT --changes [--max-targets N]` (R11.34, #702): the findings to decide, grouped into changes. The model is
// pure and in `src/report/changes.js`, for the review screen of #703 too (R11.6); this file adds the file and the bounds. The report is
// untrusted: `adaptReport` validates it, and every list and text of the answer is bounded (R11.2). The query writes nothing.
import { dirname, basename, resolve } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { artifactState } from '../report/classify.js';
import { byId } from '../report/lookup.js';
import { layoutOmitted, reportChanges } from '../report/changes.js';
import { runItems } from '../report/run-items.js';
import { nextCommand } from './exceptions.js';
import { OUTPUT_BYTE_LIMIT, markCut, outputBytes, wasCut } from './bound.js';

const MAX_MESSAGE = 300;
// The property names of a design change. The report check tests their form, not their number or their length.
const MAX_PROPERTIES = 50;
const VIEWER = 'Open the report in the viewer with test-kit serve.';
const NOTHING = 'No finding to decide. Use summary for the counts of the other results.';

const id = (value) => (value === null || value === undefined ? null : markCut(value));
// R11.34: the limit of a message counts characters, so the cut never splits one that takes two UTF-16 units.
function messageOf(message) {
	if (message === null) return { message };
	const characters = [...message.slice(0, 2 * MAX_MESSAGE + 1)];
	return characters.length > MAX_MESSAGE ? { message: `${characters.slice(0, MAX_MESSAGE - 1).join('')}…`, messageTruncated: true } : { message };
}
const cutFlag = (...values) => (values.some((value) => wasCut(value)) ? { idTruncated: true } : {});

function partOf({ artifact, findings }, maxFindings) {
	const shown = findings.slice(0, maxFindings);
	return { artifact, count: findings.length,
		findings: shown.map((finding) => ({ target: id(finding.targetId), viewport: id(finding.viewportId), id: id(finding.id), ...cutFlag(finding.targetId, finding.viewportId, finding.id) })),
		findingsLeftOut: findings.length - shown.length };
}
function changeOf({ kind, check, message, targetId, layoutPart, properties, count, parts }, maxFindings) {
	const named = properties?.slice(0, MAX_PROPERTIES) ?? null;
	return { kind, check: id(check), ...messageOf(message),
		targetId: id(targetId), layoutPart: id(layoutPart), ...cutFlag(check, targetId, layoutPart, ...(named ?? [])),
		properties: named?.map(id) ?? null, ...(properties?.length > MAX_PROPERTIES ? { propertiesOmitted: properties.length - MAX_PROPERTIES } : {}),
		count, parts: parts.map((part) => partOf(part, maxFindings)) };
}

// R11.5: the first evidence that `query` can read, in the order of the changes: an artifact that is complete, in a cell
// that the command can name. A screenshot shows only in the viewer.
const NO_VIEWPORT = ['lint', 'a11y', 'site-files'];
function nextOf(report, changes) {
	if (!changes.length) return [NOTHING];
	for (const change of changes) {
		for (const { artifact, cells } of change.parts) {
			for (const { targetId, viewportId } of cells) {
				const target = byId(report.entries, targetId);
				if (artifactState(target, viewportId, artifact) !== 'complete' || (viewportId === null && !NO_VIEWPORT.includes(artifact))) continue;
				const command = nextCommand(targetId, viewportId, artifact, null);
				if (command) return [command, VIEWER];
			}
		}
	}
	return [VIEWER];
}

export async function queryChanges(reportPath, { maxTargets = 20, limit = OUTPUT_BYTE_LIMIT } = {}) {
	if (!Number.isInteger(maxTargets) || maxTargets < 1 || maxTargets > 1000) throw new Error('maxTargets must be an integer from 1 to 1000.');
	const path = resolve(reportPath);
	const report = adaptReport(JSON.parse(await readSidecar(dirname(path), basename(path), 16_000_000)));
	const items = runItems(report);
	const changes = reportChanges(report, items), omitted = layoutOmitted(report), next = nextOf(report, changes);
	const answer = (max) => ({
		changes: changes.slice(0, max.changes).map((change) => changeOf(change, max.findings)), changesOmitted: Math.max(0, changes.length - max.changes),
		layoutOmitted: omitted.slice(0, max.cells).map(({ targetId, viewportId, count }) => ({ target: id(targetId), viewport: id(viewportId), count, ...cutFlag(targetId, viewportId) })),
		layoutOmittedLeftOut: Math.max(0, omitted.length - max.cells),
		notMeasured: items.notMeasured.length, next,
	});
	// R11.34: the answer lists fewer findings first, then fewer changes, and then fewer cells. Each cut halves one limit.
	const max = { findings: maxTargets, changes: Math.min(maxTargets, changes.length), cells: maxTargets };
	let result = answer(max);
	const cut = (key, least, bytes) => {
		while (max[key] > least && outputBytes(result) > bytes) {
			max[key] = Math.floor(max[key] / 2);
			result = answer(max);
		}
	};
	const grow = (key, full) => {
		while (max[key] < full) {
			const size = max[key];
			max[key] = Math.min(full, size * 2 || 1);
			const larger = answer(max);
			if (outputBytes(larger) > limit) { max[key] = size; return; }
			result = larger;
		}
	};
	cut('findings', 0, limit);
	cut('changes', 1, limit);
	if (outputBytes(result) > limit) {
		// The cells alone are too long. They keep half of the answer, so the changes get the other half back, and the
		// findings what is then left. Findings come back only when each change of `--max-targets` is in the answer.
		cut('cells', 0, limit / 2);
		cut('changes', 0, limit);
		grow('changes', Math.min(maxTargets, changes.length));
		if (max.changes === Math.min(maxTargets, changes.length)) grow('findings', maxTargets);
	}
	if (outputBytes(result) > limit) throw new Error('The answer exceeds the query byte limit.');
	return result;
}
