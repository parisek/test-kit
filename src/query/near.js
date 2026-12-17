// `query REPORT --near [--target ID] [--kind KIND] [--within P] [--max-targets N] [--max-lines N]` (R9.26, R9.27,
// #527): results that pass, with the margin to their limit. The report and its sidecars are untrusted. A near miss is
// never a finding: it changes no class, no state and no exit code. The query writes nothing.
import { dirname, basename, resolve } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { comparisonDetail } from '../artifacts/schema.js';
import { validateLayoutSnapshot, MAX_LAYOUT_BYTES } from '../layout/snapshot.js';
import { LENGTH, RATIO, LENGTH_TOLERANCE, RATIO_TOLERANCE, MAX_COMPARISON_BYTES, sameToken, flattenRecord, validateLayoutComparison } from '../layout/compare.js';
import { MAX_REPEAT } from '../layout/declaration.js';
import { readContrast, MAX_SIDECAR_BYTES as MAX_A11Y_BYTES } from '../packs/a11y/contrast.js';
import { standingFor, cellMeasure } from '../standing/model.js';
import { readPlainJson } from './plain-file.js';
import { nextCommand } from './exceptions.js';
import { markCut, wasCut, fitLists } from './bound.js';

export const NEAR_KINDS = Object.freeze(['speed', 'layout', 'contrast', 'pixel', 'standing']);
// The artifact that each kind reads, and the artifact that `query --artifact` reads for an item (null: the viewer).
const ARTIFACT = { speed: 'lighthouse', layout: 'layout', contrast: 'a11y', pixel: 'screenshot', standing: 'screenshot' };
const QUERY_ARTIFACT = { speed: 'lighthouse', layout: 'layout', contrast: 'a11y', pixel: null, standing: null };
// R9.27: at most 64 MiB of sidecars in all.
export const MAX_NEAR_BYTES = 64 * 1024 * 1024;
const MAX_SPEED_BYTES = 2 * 1024 * 1024;
const EPSILON = 1e-9;
export const NEAR_NOTE = 'A near miss passes. It is never a finding and changes no class. A speed margin is measured on one machine.';
const SPEED_NEXT = 'Run diff again: a lighthouse comparison of 1.8 or later records the budgets of run B (R9.26).';
const CONTRAST_NEXT = 'Run capture --packs with the a11y pack (R13.51) to record contrast.';

const round3 = (value) => Math.round(value * 1000) / 1000;

// One near-miss candidate. A limit of 0 has no share, so it gives no item (R9.27).
function candidate(limit, margin) {
	if (!(limit > 0) || !(margin >= -EPSILON)) return null;
	return { limit, margin: Math.max(0, margin), share: Math.max(0, margin) / limit };
}

// The cells of one kind in report order, each with its target, viewport and artifact index.
function cellsOf(report, kind, target) {
	const artifact = ARTIFACT[kind];
	const cells = [];
	for (const entry of report.entries) {
		if (target !== undefined && entry.id !== target) continue;
		for (const row of entry.viewports ?? []) {
			const index = row.artifacts?.[artifact] ?? (artifact === 'screenshot' && !row.artifacts && Number.isFinite(row.ratio) ? { state: row.state, diff: { ratio: row.ratio } } : undefined);
			if (index) cells.push({ entry, row, index });
		}
	}
	return cells;
}

const cellFindings = (report, cell, artifact) => report.findings.filter((finding) => finding.targetId === cell.entry.id && finding.viewportId === cell.row.id && finding.artifact === artifact);

// Each kind reads one cell and returns { items, recorded, nodesOmitted? }. `recorded` false: the data is not recorded.
const READERS = {
	async speed(report, cell, folder, budget) {
		const src = cell.index.diff?.src;
		if (typeof src !== 'string') return { items: [], recorded: false };
		const detail = comparisonDetail('lighthouse', await readPlainJson(folder, src, { maxBytes: MAX_SPEED_BYTES, budget }));
		if (!detail.compatible || !detail.budgets) return { items: [], recorded: false };
		const items = [];
		for (const [metric, limit] of Object.entries(detail.budgets)) {
			const measured = detail.b.metrics[metric];
			if (!measured || measured.median > limit) continue;
			const near = candidate(limit, limit - measured.median);
			if (near) items.push({ subject: metric, value: measured.median, ...near, rangeCrosses: measured.max > limit });
		}
		return { items, recorded: true };
	},
	async layout(report, cell, folder, budget) {
		const read = async (side) => validateLayoutSnapshot(await readPlainJson(folder, cell.index[side]?.src, { maxBytes: MAX_LAYOUT_BYTES, budget }));
		const a = await read('a'), b = await read('b');
		// R9.26, R6.15: a match by alias is a match. The comparison sidecar records the aliases of run B; an older one has none.
		let aliases = null;
		try { aliases = validateLayoutComparison(await readPlainJson(folder, cell.index.diff?.src, { maxBytes: MAX_COMPARISON_BYTES, budget })).aliases ?? null; }
		catch (error) { if (budget.over) throw error; }
		const partsB = new Map(b.parts.map((part) => [part.id, part]));
		const items = [];
		for (const partA of a.parts) {
			const partB = partsB.get(partA.id);
			if (!partB) continue;
			const repeat = partA.repeat || partB.repeat;
			const common = Math.min(partA.records.length, partB.records.length, MAX_REPEAT);
			for (let position = 0; position < common; position++) {
				const recordA = partA.records[position], recordB = partB.records[position];
				const name = repeat ? `${partA.id}[${position}]` : partA.id;
				const valuesB = new Map(flattenRecord(recordB));
				for (const [property, x] of flattenRecord(recordA)) {
					const y = valuesB.get(property);
					const tolerance = LENGTH.has(property) ? LENGTH_TOLERANCE : RATIO.has(property) ? RATIO_TOLERANCE : null;
					if (tolerance === null || typeof x !== 'number' || typeof y !== 'number') continue;
					// The same token on both sides is a match by token, not a near miss.
					if (sameToken(recordA.tokens?.[property] ?? null, recordB.tokens?.[property] ?? null, aliases ?? {})) continue;
					const difference = Math.abs(x - y);
					if (difference <= EPSILON || difference > tolerance + EPSILON) continue;
					const near = candidate(tolerance, tolerance - difference);
					if (near) items.push({ subject: `${name}.${property}`, value: difference, ...near });
				}
			}
		}
		return { items, recorded: true, aliasesUnread: aliases === null };
	},
	async contrast(report, cell, folder, budget) {
		const value = await readPlainJson(folder, cell.index.evidence?.src, { maxBytes: MAX_A11Y_BYTES, budget });
		const contrast = value !== null && typeof value === 'object' ? readContrast(value.contrast) : null;
		if (!contrast) return { items: [], recorded: false };
		const items = [];
		for (const node of contrast.nodes) {
			if (node.result !== 'pass' || typeof node.ratio !== 'number' || typeof node.expected !== 'number') continue;
			const near = candidate(node.expected, node.ratio - node.expected);
			if (near) items.push({ subject: markCut(node.selector, 300), value: node.ratio, ...near });
		}
		return { items, recorded: true, nodesOmitted: contrast.omitted };
	},
	async pixel(report, cell) {
		const floor = report.meta?.noiseFloor;
		const ratio = cell.index.diff?.ratio;
		if (cellFindings(report, cell, 'screenshot').length || typeof ratio !== 'number' || !(ratio > 0)) return { items: [], recorded: true };
		const near = candidate(floor, floor - ratio);
		return { items: near ? [{ subject: null, value: ratio, ...near }] : [], recorded: true };
	},
	async standing(report, cell) {
		const items = [];
		for (const finding of cellFindings(report, cell, 'screenshot')) {
			const item = standingFor(report, finding);
			const measure = item ? cellMeasure(cell.index) : null;
			if (!measure) continue;
			// The smaller share decides. A missing maxSizeDelta reads as 0, and a limit of 0 leaves the other limit alone.
			const ratio = candidate(item.maxRatio, item.maxRatio - measure.ratio);
			const sizeLimit = item.maxSizeDelta ?? 0, size = Math.max(measure.width, measure.height);
			const sized = candidate(sizeLimit, sizeLimit - size);
			const decides = [ratio && { value: measure.ratio, ...ratio }, sized && { value: size, ...sized }].filter(Boolean).sort((x, y) => x.share - y.share)[0];
			if (decides) items.push({ subject: null, ...decides });
		}
		return { items, recorded: true };
	},
};

export async function queryNear(reportPath, { target, kind, within = 10, maxTargets = 50, maxLines = 50 } = {}) {
	if (!Number.isInteger(within) || within < 1 || within > 50) throw new Error('--within must be an integer percent from 1 to 50.');
	if (!Number.isInteger(maxTargets) || maxTargets < 1 || maxTargets > 1000) throw new Error('maxTargets must be an integer from 1 to 1000.');
	if (!Number.isInteger(maxLines) || maxLines < 1 || maxLines > 1000) throw new Error('maxLines must be an integer from 1 to 1000.');
	if (kind !== undefined && !NEAR_KINDS.includes(kind)) throw new Error(`--kind must be one of ${NEAR_KINDS.join(', ')}.`);
	const path = resolve(reportPath);
	const folder = dirname(path);
	const report = adaptReport(JSON.parse(await readSidecar(folder, basename(path), 16_000_000)));
	if (target !== undefined && !report.entries.some((entry) => entry.id === target)) throw new Error('Unknown target.');
	const budget = { read: 0, max: MAX_NEAR_BYTES, over: false };
	const kinds = {}, unmeasured = {};
	const all = [];
	let cellsOmitted = 0, order = 0;
	for (const name of kind === undefined ? NEAR_KINDS : [kind]) {
		const cells = cellsOf(report, name, target);
		const status = { state: 'none', items: 0 };
		unmeasured[name] = 0;
		let measured = 0, notRecorded = 0, nodesOmitted = 0, unread = 0, aliasesUnread = 0;
		if (name === 'pixel' && typeof report.meta?.noiseFloor !== 'number') {
			// R8.3: without a measured floor a ratio above 0 is a finding, so no screenshot passes near a limit.
			kinds[name] = { state: 'none', items: 0, reason: 'no measured noise floor' };
			unmeasured[name] = cells.filter((cell) => cell.index.state !== 'complete').length;
			continue;
		}
		for (const [position, cell] of cells.entries()) {
			if (position >= maxTargets || budget.over) { cellsOmitted += cells.length - position; break; }
			if (cell.index.state !== 'complete') { unmeasured[name] += 1; continue; }
			let read;
			try { read = await READERS[name](report, cell, folder, budget); }
			catch {
				// A file that fails its rules gives no item; a file past the 64 MiB bound stops the walk.
				if (budget.over) { cellsOmitted += cells.length - position; break; }
				unread += 1; continue;
			}
			if (!read.recorded) { notRecorded += 1; continue; }
			measured += 1;
			nodesOmitted += read.nodesOmitted ?? 0;
			if (read.aliasesUnread) aliasesUnread += 1;
			for (const item of read.items) {
				if (item.share > within / 100 + EPSILON) continue;
				status.items += 1;
				all.push({ order: order++, kind: name, ...item, targetId: cell.entry.id, viewportId: cell.row.id });
			}
		}
		if (measured) status.state = 'measured';
		else if (notRecorded) { status.state = 'not-recorded'; status.reason = name === 'speed' ? 'the comparison sidecars hold no budgets' : 'the artifacts hold no contrast key'; }
		else status.reason = cells.length ? 'no complete artifact was read' : 'the report holds no such artifact';
		if (unread) status.unread = unread;
		// A layout cell whose comparison sidecar holds no aliases may list a match by alias as a near miss.
		if (aliasesUnread) status.aliasesUnread = aliasesUnread;
		if (nodesOmitted) { status.nodesOmitted = nodesOmitted; status.lowerBound = true; }
		kinds[name] = status;
	}
	all.sort((x, y) => x.share - y.share || x.order - y.order);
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
