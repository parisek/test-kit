// `record-known --standing`: the command that adds one standing known difference (R5.3, R9.15).
// Evidence starts the record: it needs one relative `screenshot` finding of a complete cell in a pair report, and the
// measured ratio and size of that cell must already be inside the bound. It is a command, not a viewer action.
import { resolve, dirname, basename } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { loadConfig } from '../config/index.js';
import { normalizeStanding, pairSides, cellMeasure, reviewEnd, MAX_SIZE_DELTA } from './model.js';
import { standingPath, appendStanding } from './file.js';

const NUMBER = /^\d+(\.\d+)?$/;

export async function recordStanding({ reportPath, target, viewport, artifact, maxRatio, maxSizeDelta, cause, reason, ref, owner, reviewBy, id, configPath, standing: override, now = new Date() }) {
	if (artifact !== undefined && artifact !== 'screenshot') throw new Error('A standing known difference applies to the screenshot artifact only (R9.15).');
	if (typeof maxRatio !== 'string' || !NUMBER.test(maxRatio)) throw new Error('--max-ratio must be a number above 0 and at most 50 (percent).');
	if (maxSizeDelta !== undefined && !/^\d+$/.test(maxSizeDelta)) throw new Error(`--max-size-delta must be an integer from 0 to ${MAX_SIZE_DELTA}.`);
	const entry = {
		id: id ?? `${target}-${viewport}`.slice(0, 64), kind: 'update', sideA: 'a', sideB: 'b', targetId: target, viewportId: viewport, artifact: 'screenshot',
		maxRatio: Number(maxRatio), ...(maxSizeDelta !== undefined ? { maxSizeDelta: Number(maxSizeDelta) } : {}),
		cause, reason, ref, owner, ...(reviewBy !== undefined ? { reviewBy } : {}),
	};
	// Validate the text and the bound first. A bad field fails before any file is read.
	try { normalizeStanding({ schemaVersion: 1, entries: [entry] }); } catch (error) { throw new Error(error.message.replace(/^Invalid standing known differences: (entry 1: )?/, 'Invalid standing known difference: ')); }
	if (reviewBy !== undefined && reviewEnd(reviewBy) < now.getTime()) throw new Error('--review-by must be a date that has not passed.');
	const reportFile = resolve(reportPath);
	const reportId = basename(dirname(reportFile));
	const report = adaptReport(JSON.parse(await readSidecar(dirname(reportFile), basename(reportFile), 16_000_000)));
	if (!report.pair) throw new Error('A standing known difference needs a pair report. A subject report has none (R9.7).');
	const pair = pairSides(report);
	if (!pair) throw new Error('The report does not name the sides of its runs.');
	const row = report.entries.find((item) => item.id === target);
	if (!row) throw new Error('Unknown target.');
	if (row.judge === 'oracle') throw new Error('An oracle target takes no standing known difference.');
	const cell = row.viewports.find((item) => item.id === viewport);
	if (!cell) throw new Error('Unknown target viewport.');
	const index = cell.artifacts?.screenshot;
	if (index?.state !== 'complete') throw new Error('The screenshot of this cell is not complete. Compare again before recording.');
	const finding = report.findings.find((item) => item.artifact === 'screenshot' && item.runId === undefined && item.targetId === target && item.viewportId === viewport);
	if (!finding) throw new Error('The screenshot of this cell has no finding. A standing known difference starts from a reviewed finding.');
	if (typeof finding.evidenceFingerprint !== 'string') throw new Error('The finding has no evidence fingerprint. Compare again before recording.');
	const measure = cellMeasure(index);
	if (!measure) throw new Error('The screenshot of this cell has no measured ratio or size.');
	if (measure.ratio > entry.maxRatio) throw new Error(`The measured ratio ${measure.ratio} % is above --max-ratio ${entry.maxRatio}. The bound must hold the evidence.`);
	const sizeBound = entry.maxSizeDelta ?? 0;
	if (Math.max(measure.width, measure.height) > sizeBound) throw new Error(`The size differs by ${measure.width} px in width and ${measure.height} px in height, above --max-size-delta ${sizeBound}. The bound must hold the evidence.`);
	// R9.15: an entry that names a side the config does not hold would make the whole file invalid for `diff` and `after`.
	const { config } = await loadConfig(configPath ?? 'test-kit.config.json');
	if (!Object.hasOwn(config.sides ?? {}, pair.sideA) || !Object.hasOwn(config.sides ?? {}, pair.sideB)) throw new Error(`The config does not hold the sides ${pair.sideA} and ${pair.sideB} of this report. Compare again with the current config.`);
	const complete = { ...entry, kind: pair.kind, sideA: pair.sideA, sideB: pair.sideB, recordedFrom: { reportId, ratio: measure.ratio, fingerprint: finding.evidenceFingerprint } };
	try { normalizeStanding({ schemaVersion: 1, entries: [complete] }); } catch (error) { throw new Error(error.message.replace(/^Invalid standing known differences: (entry 1: )?/, 'Invalid standing known difference: ')); }
	const file = standingPath({ configPath, override });
	const entries = await appendStanding(file, complete);
	return { id: complete.id, kind: complete.kind, sideA: complete.sideA, sideB: complete.sideB, targetId: target, viewportId: viewport,
		ratio: measure.ratio, maxRatio: complete.maxRatio, maxSizeDelta: sizeBound, standing: file, entries,
		next: 'Run the comparison again. Existing reports are unchanged.' };
}
