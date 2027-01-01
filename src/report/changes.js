// The findings to decide of a report, grouped into changes (R10.91). Pure (R4.4). `query --changes` uses this
// function, and the review screen uses the same one (R11.6). A change is a way to read findings: it is not a class, it states no cause, and it enters no
// stored file. Report data is untrusted: a caller shows each value as text and cuts it.
import { findingIsExplained } from './classify.js';
import { findingsOmitted, runItems } from './run-items.js';

const text = (value) => (typeof value === 'string' && value ? value : null);
const own = (value) => (typeof value === 'string' ? value : null);
const keyOf = (...parts) => JSON.stringify(parts);

// The first rule of R10.91 that fits the finding: the key of its change and the values that name the change.
// `serial` is a number that no other finding has.
function placeOf(finding, serial) {
	const { targetId, artifact } = finding;
	if (artifact === 'screenshot' || artifact === 'html' || finding.checkId === 'text-difference') {
		return { key: keyOf('appearance', targetId), kind: 'appearance', check: null, message: null, targetId, layoutPart: null };
	}
	if (artifact === 'layout' && text(finding.part)) {
		return { key: keyOf('design', targetId, finding.part), kind: 'design', check: null, message: null, targetId, layoutPart: finding.part };
	}
	// The key says whether the name is a check or an artifact, so a check with the name of an artifact stays on its own.
	// An empty name or message is a value of the report, and not an absent one.
	const check = own(finding.checkId), message = own(finding.message);
	// The report check accepts a message that is not text. A number stays as it is. An object can be nested without a limit, so
	// nothing walks through it: its finding is a change of its own.
	const exact = finding.message !== null && typeof finding.message === 'object' ? { serial } : finding.message;
	return { key: keyOf('check', check !== null, check ?? artifact, exact), kind: 'check', check: check ?? artifact, message, targetId: null, layoutPart: null };
}

/**
 * The changes of a report, in report order: a change takes the place of its first item (R10.90). `items` is the answer of
 * `runItems(report)`. A change is `{ key, kind, check, message, targetId, layoutPart, properties, count, parts }`, and a
 * part is `{ artifact, findings, cells }`: the findings of one evidence type, as the report holds them, and the cells
 * `{ targetId, viewportId }` of the items that hold them. Each finding to decide is in exactly one change: a finding
 * without a viewport belongs to an item of each viewport, and it counts once.
 */
export function reportChanges(report, items = runItems(report)) {
	const changes = new Map(), placed = new Map();
	for (const item of items.toDecide) {
		// An item of each viewport can hold the same findings, so the work for each pair of them stays small (#680).
		const cell = { targetId: item.targetId, viewportId: item.viewportId }, cellKey = keyOf(item.targetId, item.viewportId);
		const parts = new Set();
		for (const finding of item.findings) {
			let part = placed.get(finding);
			if (!part) {
				if (findingIsExplained(report, finding)) continue;
				const { key, ...name } = placeOf(finding, placed.size);
				if (!changes.has(key)) changes.set(key, { key, ...name, properties: name.kind === 'design' ? new Set() : null, count: 0, parts: [] });
				const change = changes.get(key);
				part = change.parts.find((each) => each.artifact === finding.artifact);
				if (!part) change.parts.push(part = { artifact: finding.artifact, findings: [], cells: new Map() });
				part.findings.push(finding);
				placed.set(finding, part);
				change.count += 1;
				const property = text(finding.property);
				if (change.properties && property) change.properties.add(property);
			}
			parts.add(part);
		}
		for (const part of parts) part.cells.set(cellKey, cell);
	}
	return [...changes.values()].map((change) => ({ ...change, properties: change.properties && [...change.properties], parts: change.parts.map((part) => ({ ...part, cells: [...part.cells.values()] })) }));
}

// R9.13, R10.91: the layout differences without a finding, once for each layout cell. They belong to no change.
export const layoutOmitted = (report) => (report?.entries ?? []).flatMap((target) => (target.viewports ?? [])
	.map((row) => ({ targetId: target.id, viewportId: row.id, count: findingsOmitted(target, row.id, 'layout') })).filter((cell) => cell.count > 0));
