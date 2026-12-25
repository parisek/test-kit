// The near misses of a report (R9.26, R9.27, #527, #576): results that pass, with the margin to their limit. Pure: no DOM, no
// file system (R4.4). `query --near` and the Exceptions screen of the 2.0 viewer use it (R10.44, R11.6). The report is
// adapted and untrusted, and so is each sidecar. A near miss is never a finding: it changes no class and no state.
import { validatePerformanceComparison } from '../perf/schema.js';
import { validateLayoutSnapshot, MAX_LAYOUT_BYTES } from '../layout/snapshot.js';
import { LENGTH, RATIO, LENGTH_TOLERANCE, RATIO_TOLERANCE, MAX_COMPARISON_BYTES, sameToken, flattenRecord, validateLayoutComparison } from '../layout/compare.js';
import { MAX_REPEAT } from '../layout/declaration.js';
import { readContrast, MAX_SIDECAR_BYTES as MAX_A11Y_BYTES } from '../packs/a11y/contrast.js';
import { standingFor, cellMeasure } from '../standing/model.js';
import { artifactState } from './classify.js';
import { markCut } from './cut.js';

export const NEAR_KINDS = Object.freeze(['speed', 'layout', 'contrast', 'pixel', 'standing']);
// The artifact that each kind reads.
export const NEAR_ARTIFACT = { speed: 'lighthouse', layout: 'layout', contrast: 'a11y', pixel: 'screenshot', standing: 'screenshot' };
// R9.27: at most 64 MiB of sidecars in all.
export const MAX_NEAR_BYTES = 64 * 1024 * 1024;
// R9.27: the default count of listed items, for `query --near` and for the Exceptions screen (R10.44 rule 7).
export const MAX_NEAR_ITEMS = 50;
const MAX_SPEED_BYTES = 2 * 1024 * 1024;
const EPSILON = 1e-9;
export const NEAR_NOTE = 'A near miss passes. It is never a finding and changes no class. A speed margin is measured on one machine.';

// One near-miss candidate. A limit of 0 has no share, so it gives no item (R9.27).
function candidate(limit, margin) {
	if (!(limit > 0) || !(margin >= -EPSILON)) return null;
	return { limit, margin: Math.max(0, margin), share: Math.max(0, margin) / limit };
}

// The state as the shared classifier reads it (R11.6): an index of an older report can hold no state of its own.
const isComplete = (kind, cell) => artifactState(cell.entry, cell.row.id, NEAR_ARTIFACT[kind]) === 'complete';

// The cells of one kind in report order, each with its target, viewport and artifact index.
function cellsOf(report, kind, target) {
	const artifact = NEAR_ARTIFACT[kind];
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

// Each kind reads one cell with `read(src, { maxBytes })` and returns { items, recorded, nodesOmitted? }. `recorded` false: the data is not recorded.
const READERS = {
	async speed(report, cell, read) {
		const src = cell.index.diff?.src;
		if (typeof src !== 'string') return { items: [], recorded: false };
		const detail = validatePerformanceComparison(await read(src, { maxBytes: MAX_SPEED_BYTES }));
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
	async layout(report, cell, read) {
		const snapshot = async (side) => validateLayoutSnapshot(await read(cell.index[side]?.src, { maxBytes: MAX_LAYOUT_BYTES }));
		const a = await snapshot('a'), b = await snapshot('b');
		// R9.26, R6.15: a match by alias is a match. The comparison sidecar records the aliases of run B; an older one has none.
		let aliases = null;
		try { aliases = validateLayoutComparison(await read(cell.index.diff?.src, { maxBytes: MAX_COMPARISON_BYTES })).aliases ?? null; }
		catch (error) { if (read.budget.over) throw error; }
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
	async contrast(report, cell, read) {
		const value = await read(cell.index.evidence?.src, { maxBytes: MAX_A11Y_BYTES });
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
			const decides = [ratio && { value: measure.ratio, measure: 'ratio', ...ratio }, sized && { value: size, measure: 'size', ...sized }].filter(Boolean).sort((x, y) => x.share - y.share)[0];
			if (decides) items.push({ subject: null, ...decides });
		}
		return { items, recorded: true };
	},
};

/**
 * The near misses of a report, the smallest share of the limit first, with no cut. `read(src, { maxBytes, budget, kind })`
 * resolves to the parsed JSON, counts the bytes in `budget.read` and rejects for a file that fails its rules; a file past
 * the bound sets `budget.over`, and the reading stops there. Each kind reads at most `maxTargets` cells. `states` holds
 * the state of each kind, `unmeasured` its cells that are not complete, `cellsOmitted` the cells that no kind read.
 */
export async function nearMisses(report, read, { target, kinds = NEAR_KINDS, within = 10, maxTargets = 50 } = {}) {
	const budget = { read: 0, max: MAX_NEAR_BYTES, over: false };
	const states = {}, unmeasured = {};
	const bounded = (src, { maxBytes }) => read(src, { maxBytes, budget, kind: current });
	bounded.budget = budget;
	const all = [];
	let cellsOmitted = 0, order = 0, current = null;
	for (const name of kinds) {
		current = name;
		const cells = cellsOf(report, name, target);
		const status = { state: 'none', items: 0 };
		unmeasured[name] = 0;
		let measured = 0, notRecorded = 0, nodesOmitted = 0, unread = 0, aliasesUnread = 0;
		if (name === 'pixel' && typeof report.meta?.noiseFloor !== 'number') {
			// R8.3: without a measured floor a ratio above 0 is a finding, so no screenshot passes near a limit.
			states[name] = { state: 'none', items: 0, reason: 'no measured noise floor' };
			unmeasured[name] = cells.filter((cell) => !isComplete(name, cell)).length;
			continue;
		}
		for (const [position, cell] of cells.entries()) {
			if (position >= maxTargets || budget.over) { cellsOmitted += cells.length - position; break; }
			if (!isComplete(name, cell)) { unmeasured[name] += 1; continue; }
			let result;
			try { result = await READERS[name](report, cell, bounded); }
			catch {
				// A file that fails its rules gives no item; a file past the 64 MiB bound stops the walk.
				if (budget.over) { cellsOmitted += cells.length - position; break; }
				unread += 1; continue;
			}
			if (!result.recorded) { notRecorded += 1; continue; }
			measured += 1;
			nodesOmitted += result.nodesOmitted ?? 0;
			if (result.aliasesUnread) aliasesUnread += 1;
			for (const item of result.items) {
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
		states[name] = status;
	}
	all.sort((x, y) => x.share - y.share || x.order - y.order);
	return { items: all, states, unmeasured, cellsOmitted };
}
