// Pure model of the Evidence screen (R10.30, R4.4): one item of one report. The report is the validated version 4
// report of src/report/model.js; the classes come from src/report/classify.js, so the viewer and the report agree.
import { validSizes } from '../../../src/report/size.js';
import { artifactClass, artifactIndex, artifactState, cellClass, cellState, findingIsExplained, worstTarget } from '../../../src/report/classify.js';
import { findingBasis, isPlain } from '../../../src/report/catalog.js';
import { allowlistEntriesFor } from '../../../src/allowlist/model.js';
import { titleOf } from './title.js';

// The evidence types of R10.30 in tab order, with their names.
// The order is the one of DESIGN.md, "Evidence type tabs".
export const EVIDENCE_TYPES = [
	{ id: 'screenshot', label: 'Visual' },
	{ id: 'content', label: 'Content' },
	{ id: 'a11y', label: 'Accessibility' },
	{ id: 'status', label: 'HTTP' },
	{ id: 'lighthouse', label: 'Speed' },
	{ id: 'html', label: 'HTML' },
	{ id: 'behavior', label: 'Behavior' },
	{ id: 'layout', label: 'Design' },
];
// The class in words (verdict wording of 1.x). A cell without a class names its state, never a class (R10.27).
const CLASS_WORDS = { unexplained: 'unexplained', explained: 'explained', oracle: 'oracle', match: 'match' };
// A complete cell without a class is "unclassified" (DESIGN.md, verdict words): it was measured, but no class applies.
export const STATE_WORDS = { failed: 'capture failed', missing: 'missing', incompatible: 'not comparable', complete: 'unclassified' };

export const targetOf = (report, targetId) => report?.entries?.find((target) => target.id === targetId) ?? null;

/**
 * The viewport row (R10.30): each viewport of `meta.viewports` in its order, with its class, or its state in words
 * when it has none. A viewport the item has no cell for stays in the row as "missing" and is not a link
 * (`present: false`), as in the 1.x matrix, so a gap is never hidden (principle 1).
 */
export function viewportRow(report, target) {
	if (!report || !target) return [];
	// An entry with no viewport rows (the `@project` entry) has no viewport row at all, never a row of "missing" cells.
	if (!target.viewports?.length) return [];
	const own = new Set(target.viewports.map((row) => row.id));
	return (report.meta?.viewports ?? []).map((row) => {
		if (!own.has(row.id)) return { id: row.id, cls: null, word: 'missing', present: false };
		const cls = cellClass(report, target, row.id);
		const state = cellState(target, row.id);
		return { id: row.id, cls, word: cls ? CLASS_WORDS[cls] : (STATE_WORDS[state] ?? state), present: true };
	});
}

const PARTS_SHOWN = 20;
const partId = (part) => (typeof part === 'string' ? part : typeof part?.id === 'string' ? part.id : null);
/**
 * R9.5: what an item is composed of (`composedOf` of the report) and the items that are composed of it, as text lines, or
 * null. The report is untrusted: only ids and titles that are text, and at most 20 names in a line.
 */
export function compositionLines(report, target) {
	const entries = report?.entries ?? [];
	const line = (items, nameOf) => (items.length ? `${items.slice(0, PARTS_SHOWN).map(nameOf).join(', ')}${items.length > PARTS_SHOWN ? ` and ${items.length - PARTS_SHOWN} more` : ''}` : null);
	const partsOf = (entry) => (Array.isArray(entry?.composedOf) ? entry.composedOf : []).map(partId).filter(Boolean);
	const nameOf = (id) => { const entry = entries.find((item) => item.id === id); return entry ? titleOf(entry) : id; };
	return { composedOf: line([...new Set(partsOf(target))], nameOf), usedOn: line(entries.filter((entry) => target && partsOf(entry).includes(target.id)), titleOf) };
}

const text = (value, max = 2000) => (typeof value === 'string' && value ? value.slice(0, max) : null);
/**
 * The facts of a cell that explain its state (R10.27): the diagnostic of the cell (`diagnostic`, as `compareRuns`
 * writes it; a v1 row has `error`, as text or as `{ message }`) and the availability of A and B. Report data is untrusted: only short strings, shown as text.
 */
export function cellFacts(target, viewportId) {
	const row = target?.viewports?.find((item) => item.id === viewportId);
	if (!row) return { error: null, availability: null };
	const error = text(row.diagnostic) ?? text(row.error) ?? text(row.error?.message) ?? (row.error || row.diagnostic ? 'The cell failed. The report gives no message.' : null);
	const side = (id) => text(row.availability?.[id], 40);
	// A row without an availability object reads as unknown on both sides, as 1.x does: "Availability not measured".
	const availability = { a: side('a') ?? 'unknown', b: side('b') ?? 'unknown' };
	return { error, availability };
}

/**
 * The availability line of a cell, as 1.x shows it: only the sides that are not "ok" (exceptions first, DESIGN.md);
 * two unmeasured sides read as one phrase. A subject report has no sides A and B, so it has no line.
 */
export function availabilityText(availability, subject) {
	if (!availability || subject) return null;
	const sides = ['a', 'b'].map((side) => [side, availability[side] ?? 'unknown']).filter(([, value]) => value !== 'ok');
	if (!sides.length) return null;
	if (sides.length === 2 && sides.every(([, value]) => value === 'unknown')) return 'Availability not measured';
	return sides.map(([side, value]) => `${side.toUpperCase()}: ${value}`).join(' · ');
}

const cap = (value, max) => (typeof value === 'string' ? (value.length > max ? `${value.slice(0, max)}…` : value) : null);
export const placeOf = (location) => {
	if (!isPlain(location)) return null;
	if (typeof location.selector === 'string') return cap(location.selector, 200);
	if (typeof location.file !== 'string') return null;
	return cap([location.file, location.line, location.line === undefined ? undefined : location.column].filter((part) => part !== undefined).join(':'), 200);
};

/**
 * One row of a check list (R10.30): the message, the check, the place and the class in words of one finding. The
 * Evidence and the Page screen (R10.65) use it.
 */
export function checkRow(report, finding, index) {
	const entry = typeof finding.checkId === 'string' && isPlain(report.checks) && isPlain(report.checks[finding.checkId]) ? report.checks[finding.checkId] : null;
	const explained = findingIsExplained(report, finding);
	const absolute = findingBasis(report, finding) === 'absolute';
	// A target that a named oracle judges has the class oracle, never explained or unexplained (R11.6).
	const oracle = targetOf(report, finding.targetId)?.judge === 'oracle';
	return {
		key: `${typeof finding.id === 'string' ? finding.id : 'finding'}\u0000${index}`,
		message: cap(finding.message ?? finding.title, 500) ?? `${cap(finding.artifact, 40) ?? 'A check'} reports a finding.`,
		check: typeof finding.checkId === 'string' ? cap(typeof entry?.title === 'string' ? `${entry.title} (${finding.checkId})` : finding.checkId, 120) : null,
		where: finding.viewportId == null ? 'whole item' : cap(finding.viewportId, 40),
		place: placeOf(finding.location),
		explained,
		status: oracle ? 'oracle' : explained ? 'explained' : 'unexplained',
		word: oracle ? 'oracle' : explained ? (absolute ? 'explained · allowlist entry' : 'explained') : 'unexplained',
	};
}

// A finding shows in the tab of its type. An accessibility or a layout finding needs that tab at its own viewport: without one it lists
// under Checks, so a finding never disappears (principle 1).
const inTab = (report, finding) => EVIDENCE_TYPES.some((type) => type.id === finding.artifact)
	&& (!['a11y', 'layout'].includes(finding.artifact) || (finding.viewportId != null && Boolean(targetOf(report, finding.targetId)?.viewports.find((row) => row.id === finding.viewportId)?.artifacts?.[finding.artifact])));

/**
 * The check list of an item (R10.30): the findings outside the evidence types (for example `lint`), of the whole item
 * or of the viewport in view, as 1.x lists them under "Checks". An absolute finding is
 * explained only through an allowlist entry (R9.12), so the word says so. Text only: the viewer writes each value as
 * a text node.
 */
export function checkList(report, targetId, viewportId = null) {
	return (report?.findings ?? []).filter((finding) => isPlain(finding) && finding.targetId === targetId && !inTab(report, finding)
		&& (finding.viewportId == null || finding.viewportId === viewportId))
		.map((finding, index) => checkRow(report, finding, index));
}

const MAX_NAMES = 10;
/**
 * The findings of the check list that belong to another viewport: `{ count, viewports, omitted }`, or null. It names at
 * most 10 viewports and counts the rest. The list
 * shows one viewport, so the page names what it leaves out (principle 1).
 */
export function checksElsewhere(report, targetId, viewportId) {
	const others = (report?.findings ?? []).filter((finding) => isPlain(finding) && finding.targetId === targetId && !inTab(report, finding)
		&& finding.viewportId != null && finding.viewportId !== viewportId);
	const ids = [...new Set(others.map((finding) => cap(finding.viewportId, 40)))];
	return others.length ? { count: others.length, viewports: ids.slice(0, MAX_NAMES), omitted: Math.max(0, ids.length - MAX_NAMES) } : null;
}

// The sides of the pair that are a design file (R8.15): the stored settings of the run decide. This is the rule of
// src/design/compare.js, which reads image files and so does not run in a browser.
export function designSides(report) {
	const isDesign = (id) => {
		const run = typeof id === 'string' && Array.isArray(report?.runs) ? report.runs.find((item) => item?.id === id) : null;
		const sides = isPlain(run?.settings) && isPlain(run.settings.sides) ? run.settings.sides : {};
		return typeof run?.side === 'string' && Object.hasOwn(sides, run.side) && sides[run.side]?.kind === 'design';
	};
	return { a: isDesign(report?.pair?.aRunId), b: isDesign(report?.pair?.bRunId) };
}

// The tabs of a cell: only the evidence types the report indexes for it (R10.30). A design pair also has the Design tab
// when it compared screenshots and no layout parts (R10.35): a design side of files or Figma has images only (R8.15).
export function evidenceTabs(report, target, viewportId) {
	if (!target || !viewportId) return [];
	const sides = designSides(report);
	const images = (sides.a || sides.b) && Boolean(artifactIndex(target, viewportId, 'screenshot'));
	return EVIDENCE_TYPES.filter((type) => artifactIndex(target, viewportId, type.id) || (type.id === 'layout' && images));
}

// The finding that a link names: the first one with that ID in report order (R10.14), or null.
export const linkedFinding = (report, { findingId = null }) => (findingId ? report?.findings?.find((item) => item?.id === findingId) ?? null : null);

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
		const finding = linkedFinding(report, route);
		if (!finding) findingNotice = 'finding';
		else {
			// A finding of a check without a tab (for example lint) belongs to the check list of the item.
			const evidence = inTab(report, finding);
			// R10.26: a finding of the whole item has no viewport. Its link opens the tab of its type at the linked viewport.
			const item = targetOf(report, finding.targetId);
			const cells = finding.viewportId == null ? viewportRow(report, item).filter((row) => row.present) : [];
			const holds = (row) => Boolean(row) && EVIDENCE_TYPES.some((type) => type.id === finding.artifact) && Boolean(artifactIndex(item, row.id, finding.artifact));
			// A link without a viewport opens the first one that has the type.
			const cell = (route.viewportId ? cells.find((row) => row.id === route.viewportId) : cells.find(holds)) ?? cells[0];
			const whole = !evidence && !route.artifact && holds(cell);
			const place = { targetId: finding.targetId, viewportId: finding.viewportId ?? route.viewportId ?? (whole ? cell.id : null), artifact: evidence || whole ? finding.artifact : route.artifact };
			// Without a type in the link, its result opens and the link needs no notice.
			if (!evidence && route.artifact && route.artifact !== finding.artifact) findingNotice = 'findingCheck';
			else if (['targetId', 'viewportId', 'artifact'].some((key) => route[key] && route[key] !== place[key])) findingNotice = 'findingPlace';
			route = { ...route, ...place };
		}
	}
	const result = resolvePlace(report, route);
	if (result.missing) return { ...result, notices: [result.notice] };
	// Every part of the link that changed gets its notice: the finding first, then the place (principle 9).
	const notices = [findingNotice, result.notice].filter(Boolean);
	return { ...result, notice: notices[0] ?? null, notices };
}

function resolvePlace(report, route) {
	// R10.14: an omitted item takes the first valid value, the worst item first; a named item must be in the report.
	const target = route.targetId ? targetOf(report, route.targetId) : worstTarget(report);
	if (!target) return { missing: true, target: null, viewportId: null, artifact: null, notice: route.targetId ? 'item' : 'empty' };
	const row = viewportRow(report, target).filter((item) => item.present);
	let notice = null;
	let viewportId = row.find((item) => item.id === route.viewportId)?.id ?? null;
	if (!viewportId) {
		if (route.viewportId) notice = 'viewport';
		viewportId = row[0]?.id ?? null;
	}
	const tabs = evidenceTabs(report, target, viewportId);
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
	findingCheck: 'The finding of this link belongs to another type, which has no tab. Its result opens, and the check list names the finding.',
	viewport: 'The item has no viewport of this link. Its first viewport opens instead.',
	artifact: 'The cell has no evidence of the type of this link. Its first evidence type shows instead.',
};

// The tabs with the class of each evidence type in words, or null when the type has no class (DESIGN.md, tabs).
export function evidenceTabsWithClass(report, target, viewportId) {
	return evidenceTabs(report, target, viewportId).map((tab) => {
		// The Design tab of a pair without layout parts shows the screenshots: it has no class of its own.
		if (!artifactIndex(target, viewportId, tab.id)) return { ...tab, cls: null, word: null };
		const cls = artifactClass(report, target, viewportId, tab.id);
		const state = artifactState(target, viewportId, tab.id);
		// A type with no class names its state in words, never a class (R10.27).
		return { ...tab, cls, word: cls ?? STATE_WORDS[state] ?? state };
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

const shortPrint = (value) => (typeof value === 'string' ? value.slice(0, 19) : null);
/**
 * The allowlist entries of the item (R9.12; docs/viewer-workflow.md, "Checks list"): the check, the status, the
 * reason, the owner, the expiry and a short fingerprint, through the shared checker of src/allowlist/model.js. Text
 * only, capped.
 */
export function allowlistRows(report, targetId) {
	return allowlistEntriesFor(report, targetId).map((entry, index) => {
		const catalog = isPlain(report.checks) && isPlain(report.checks[entry.checkId]) ? report.checks[entry.checkId] : null;
		return {
			key: `${entry.checkId}\u0000${entry.fingerprint}\u0000${index}`,
			// DESIGN.md (1.x allowlist list, meaning unchanged): the check title, and its id in the record style.
			title: cap(typeof catalog?.title === 'string' ? catalog.title : entry.checkId, 120),
			checkId: cap(entry.checkId, 120),
			status: cap(entry.status, 40),
			reason: cap(entry.reason, 500),
			owner: cap(entry.owner, 120),
			expires: cap(entry.expires, 40),
			diagnostic: cap(entry.diagnostic, 500),
			fingerprint: entry.fingerprint,
			print: shortPrint(entry.fingerprint),
		};
	});
}
