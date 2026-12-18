// Pure model of the Evidence screen (R10.30, R4.4): one item of one report. The report is the validated version 4
// report of src/report/model.js; the classes come from src/report/classify.js, so the viewer and the report agree.
import { validSizes } from '../../../src/report/size.js';
import { artifactClass, artifactIndex, artifactState, cellClass, cellState, worstTarget } from '../../../src/report/classify.js';

// The evidence types of R10.4 in tab order, with the names of R10.30.
// The order is the one of DESIGN.md, "Evidence type tabs".
export const EVIDENCE_TYPES = [
	{ id: 'screenshot', label: 'Visual' },
	{ id: 'content', label: 'Content' },
	{ id: 'status', label: 'HTTP' },
	{ id: 'lighthouse', label: 'Speed' },
	{ id: 'html', label: 'HTML' },
	{ id: 'behavior', label: 'Behavior' },
];
// The accessibility checks (Accessibility) show with the check list of the item, in a later step of #575.
// The class in words (verdict wording of 1.x). A cell without a class names its state, never a class (R10.27).
const CLASS_WORDS = { unexplained: 'unexplained', explained: 'explained', oracle: 'oracle', match: 'match' };
export const STATE_WORDS = { failed: 'capture failed', missing: 'missing', incompatible: 'not comparable', complete: 'not measured' };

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
export function resolveItem(report, linked) {
	let route = linked;
	let findingNotice = null;
	// R10.14: the finding id of a link picks the finding; it wins with a notice when it names another place.
	if (route.findingId) {
		const finding = report?.findings?.find((item) => item?.id === route.findingId);
		if (!finding) findingNotice = 'finding';
		else {
			// A finding of a check that is not an evidence type (a11y, lint) belongs to the check list of the item.
			const evidence = EVIDENCE_TYPES.some((type) => type.id === finding.artifact);
			const place = { targetId: finding.targetId, viewportId: finding.viewportId ?? route.viewportId, artifact: evidence ? finding.artifact : route.artifact };
			if (!evidence) findingNotice = 'findingCheck';
			else if (['targetId', 'viewportId', 'artifact'].some((key) => route[key] && route[key] !== place[key])) findingNotice = 'findingPlace';
			route = { ...route, ...place };
		}
	}
	const result = resolvePlace(report, route);
	return findingNotice && !result.missing && !result.notice ? { ...result, notice: findingNotice } : result;
}

function resolvePlace(report, route) {
	// R10.14: an omitted item takes the first valid value, the worst item first; a named item must be in the report.
	const target = route.targetId ? targetOf(report, route.targetId) : worstTarget(report);
	if (!target) return { missing: true, target: null, viewportId: null, artifact: null, notice: route.targetId ? 'item' : 'empty' };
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
	empty: 'The report has no item. The run opens instead.',
	finding: 'The report has no finding of this link. The item opens without it.',
	findingPlace: 'The finding of this link belongs to another place. Its place opens instead.',
	findingCheck: 'The finding of this link is in the check list of the item, which the 2.0 viewer does not show yet. The item opens.',
	viewport: 'The item has no viewport of this link. Its first viewport opens instead.',
	artifact: 'The cell has no evidence of the type of this link. Its first evidence type opens instead.',
};

// The tabs with the class of each evidence type in words, or null when the type has no class (DESIGN.md, tabs).
export function evidenceTabsWithClass(report, target, viewportId) {
	return evidenceTabs(target, viewportId).map((tab) => {
		const cls = artifactClass(report, target, viewportId, tab.id);
		const state = artifactState(target, viewportId, tab.id);
		// A type with no class names its state in words, never a class (R10.27).
		return { ...tab, cls, word: cls ?? (state === 'complete' ? null : STATE_WORDS[state] ?? state) };
	});
}

/**
 * The names of the sides A and B for a caption (R10.31): the side of each run of the pair, with the run label when
 * both runs have the same side. A report without a pair (a single run) or without a recorded side says so.
 */
export function sideNames(report) {
	const run = (id) => (typeof id === 'string' ? report?.runs?.find((item) => item.id === id) ?? null : null);
	const a = run(report?.pair?.aRunId);
	const b = run(report?.pair?.bRunId);
	const text = (value) => (typeof value === 'string' && value ? value : null);
	const same = text(a?.side) && text(a?.side) === text(b?.side);
	const name = (item) => {
		const side = text(item?.side);
		if (!side) return 'side not recorded';
		const label = text(item?.label);
		return same && label ? `${side} (${label})` : side;
	};
	return { a: name(a), b: name(b) };
}

// R8.18: the sizes of A and B from `diff.size` of the report, with the checks of src/report/size.js; null when
// they are missing or invalid. The viewer never measures them from the images.
export const reportSizes = (size) => validSizes(size);
const box = (side) => `${side.width} × ${side.height} px`;
// The size part of the caption: one size when A and B are equal, else both.
export function sizeText(sizes) {
	if (!sizes) return 'size not recorded';
	return box(sizes.a) === box(sizes.b) ? box(sizes.b) : `A ${box(sizes.a)}, B ${box(sizes.b)}`;
}
// The height change of the page (R10.31 "Measured", R8.18).
export function heightChange(sizes) {
	if (!sizes) return 'page height not recorded';
	const delta = sizes.b.height - sizes.a.height;
	return `page height ${delta > 0 ? '+' : delta < 0 ? '−' : '±'}${Math.abs(delta)} px`;
}
