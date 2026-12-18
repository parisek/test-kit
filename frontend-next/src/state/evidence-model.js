// Pure model of the Evidence screen (R10.30, R4.4): one item of one report. The report is the validated version 4
// report of src/report/model.js; the classes come from src/report/classify.js, so the viewer and the report agree.
import { artifactIndex, cellClass, cellState } from '../../../src/report/classify.js';

// The evidence types of R10.4 in tab order, with the names of R10.30.
export const EVIDENCE_TYPES = [
	{ id: 'screenshot', label: 'Visual' },
	{ id: 'html', label: 'HTML' },
	{ id: 'status', label: 'HTTP' },
	{ id: 'content', label: 'Content' },
	{ id: 'behavior', label: 'Behavior' },
	{ id: 'lighthouse', label: 'Speed' },
];
// The accessibility checks (Accessibility) show with the check list of the item, in a later step of #575.
// The class in words (verdict wording of 1.x). A cell without a class names its state, never a class (R10.27).
const CLASS_WORDS = { unexplained: 'unexplained', explained: 'explained', oracle: 'oracle', match: 'match' };
const STATE_WORDS = { failed: 'capture failed', missing: 'missing', incompatible: 'not comparable', complete: 'not measured' };

export const targetOf = (report, targetId) => report?.entries?.find((target) => target.id === targetId) ?? null;

/**
 * The viewport row (R10.30): each viewport of the report that the item has, in the order of `meta.viewports`, with
 * its class, or its state in words when it has none. A viewport the report does not list is never shown.
 */
export function viewportRow(report, target) {
	if (!report || !target) return [];
	const own = new Set(target.viewports.map((row) => row.id));
	return (report.meta?.viewports ?? []).filter((row) => own.has(row.id)).map((row) => {
		const cls = cellClass(report, target, row.id);
		const state = cellState(target, row.id);
		return { id: row.id, cls, word: cls ? CLASS_WORDS[cls] : (STATE_WORDS[state] ?? state) };
	});
}

// The tabs of a cell: only the evidence types the report indexes for it (R10.30, R10.4).
export function evidenceTabs(target, viewportId) {
	if (!target || !viewportId) return [];
	return EVIDENCE_TYPES.filter((type) => artifactIndex(target, viewportId, type.id));
}

/**
 * Resolves the item of a route against the report (R10.26): the target, the viewport (the route's when the item has
 * it, else the first of the row) and the tab (the route's when indexed, else the first). `notice` names a part of
 * the link that the report does not hold; `missing` is true when the item itself is not in the report.
 */
export function resolveItem(report, route) {
	const target = targetOf(report, route.targetId);
	if (!target) return { missing: true, target: null, viewportId: null, artifact: null, notice: route.targetId ? 'item' : null };
	const row = viewportRow(report, target);
	let notice = null;
	let viewportId = row.find((item) => item.id === route.viewportId)?.id ?? null;
	if (!viewportId) {
		if (route.viewportId) notice = 'viewport';
		viewportId = row[0]?.id ?? null;
	}
	const tabs = evidenceTabs(target, viewportId);
	let artifact = tabs.find((tab) => tab.id === route.artifact)?.id ?? null;
	if (!artifact) {
		if (route.artifact && !notice) notice = 'artifact';
		artifact = tabs[0]?.id ?? null;
	}
	return { missing: false, target, viewportId, artifact, notice };
}

export const EVIDENCE_NOTICES = {
	item: 'The report has no item of this link. The run opens instead.',
	viewport: 'The item has no viewport of this link. Its first viewport opens instead.',
	artifact: 'The cell has no evidence of the type of this link. Its first evidence type opens instead.',
};
