// Pure facts of one decision card and of one explained item (DESIGN.md, Decision card; R10.43, R4.4): the thumbnail, the
// cause, the standing known difference (R9.15) and the capture warnings of the cell (R5.11). `item` is an item of
// `runItems`. Report data is untrusted: the view shows every value as text, and builds the image URL from a checked path.
import { artifactIndex, artifactState } from '../../../src/report/classify.js';
import { previewFocus, previewPathOk } from '../../../src/export/preview-path.js';
import { sizeMismatchText } from '../../../src/report/size.js';
import { cellWarningsText } from '../../../src/report/warnings.js';
import { sameOriginUrl } from '../../../src/report/safe.js';
import { standingFor } from '../../../src/standing/model.js';
import { findingIsExplained } from '../../../src/rules/classify.js';
import { findingBasis } from '../../../src/report/catalog.js';
import { formatRatio } from './runs-model.js';
import { titleOf } from './title.js';

const targetOf = (report, item) => report.entries.find((entry) => entry.id === item.targetId) ?? null;

/**
 * The thumbnail of an item: the difference image for a screenshot item, placed at the first notable change, else the
 * screenshot of the compared side (B) of the same cell. Null without a complete screenshot of the cell, or when a path is
 * not a plain relative PNG path (R10.13). `source` is the URL of the report.
 */
export function cardThumb(report, item, source) {
	const target = targetOf(report, item);
	if (!target || item.viewportId === null || artifactState(target, item.viewportId, 'screenshot') !== 'complete') return null;
	const index = artifactIndex(target, item.viewportId, 'screenshot');
	const difference = item.artifact === 'screenshot';
	const path = difference ? index?.diff?.src : index?.b?.src;
	const src = previewPathOk(path) && source ? sameOriginUrl(path, source) : null;
	if (!src) return null;
	const focus = difference ? previewFocus(index.diff) : null;
	return { src, position: focus ? `${focus.x}% ${focus.y}%` : '0% 0%', alt: `${difference ? 'Difference' : 'Compared side'} of ${item.title} at ${item.viewportId}` };
}

// Only a known cause of a relative finding explains it (R7.3). A standing record, an allowlist entry (R9.12) and a layout
// decision (R9.14) explain a finding too, but not through its cause.
const causeExplains = (report, finding) => finding.artifact !== 'layout' && findingBasis(report, finding) !== 'absolute'
	&& findingIsExplained({ ...report, standing: undefined }, finding);

const MAX_CAUSES = 3;
const CAUSE_TEXT = { explains: (name) => `Cause: ${name}`, recorded: (name) => `The recorded cause ${name} does not explain this difference`, possible: (name) => `Possible cause: ${name}` };
/**
 * The cause lines of an item (DESIGN.md: "why, the cause when known"). Null when no finding of the item names a cause of
 * the report. A recorded cause on a finding that stays unexplained does not explain it, and the line says so
 * (principle 1); a cause that nobody confirmed is a "possible cause".
 */
export function causeLines(report, item) {
	const groups = new Map();
	for (const finding of item.findings ?? []) {
		const cause = report.causes.find((entry) => entry.id === finding.causeId);
		if (!cause) continue;
		const kind = causeExplains(report, finding) ? 'explains' : cause.known === true ? 'recorded' : 'possible';
		const key = `${kind}\u0000${cause.id}`;
		if (!groups.has(key)) groups.set(key, { kind, name: titleOf(cause), count: 0 });
		groups.get(key).count += 1;
	}
	if (!groups.size) return null;
	const all = item.findings.length;
	const lines = [...groups.values()].map(({ kind, name, count }) => `${CAUSE_TEXT[kind](name)}${count < all ? ` (${count} of ${all} findings)` : ''}`);
	const more = lines.length - MAX_CAUSES;
	return more > 0 ? [...lines.slice(0, MAX_CAUSES), `${more} more ${more === 1 ? 'cause' : 'causes'} that this viewer does not show yet.`] : lines;
}

/**
 * The standing known differences that explain an item (R9.15), through the shared check, never from the copy on the
 * finding. A known difference is the narrower record, so a finding that it explains shows no standing note. `all` says that
 * every finding of the item is explained by one, so the item reads "Explained (standing)".
 */
export function standingNotes(report, item) {
	const found = new Map();
	let count = 0;
	for (const finding of item.findings ?? []) {
		const entry = standingFor(report, finding);
		if (!entry || causeExplains(report, finding)) continue;
		count += 1;
		found.set(entry.id, { id: entry.id, line: `ratio ${formatRatio(entry.ratio)} of max ${formatRatio(entry.maxRatio)}`, cause: entry.cause, reason: entry.reason, owner: entry.owner, ref: entry.ref, due: entry.status === 'due' });
	}
	return { notes: [...found.values()], all: count > 0 && count === item.findings.length };
}

// The signals of an item (DESIGN.md "Target list signals"), in the words of 1.x. They are measurement notes, never a class.
export const SIZE_TITLE = 'The screenshots differ in size. The ratio counts the white padding of the smaller image as a match.';
const rowOf = (report, item) => (item.viewportId === null ? null : targetOf(report, item)?.viewports.find((row) => row.id === item.viewportId) ?? null);
/** An availability problem of the cell in words, with the full text for its title. A subject report has no sides A and B. */
export function availabilitySignal(report, item) {
	const availability = report.subject ? null : rowOf(report, item)?.availability;
	const sides = (state) => ['a', 'b'].filter((side) => availability?.[side] === state).map((side) => side.toUpperCase()).join(' and ');
	const http = sides('http-error'), capture = sides('capture-error');
	if (http) return { text: 'HTTP error', title: `Side ${http} answered with an HTTP error status.${capture ? ` Side ${capture} could not be captured.` : ''}` };
	return capture ? { text: 'Capture error', title: `Side ${capture} could not be captured.` } : null;
}
/** R8.18: the size line of a screenshot item whose images differ in size, or null. */
export const sizeSignal = (report, item) => (item.artifact === 'screenshot' ? sizeMismatchText(rowOf(report, item)?.artifacts?.screenshot?.diff?.size) : null);

// What changed, and whether ` · size` follows it. The label "size" stands alone for a ratio of 0 (R8.18).
export function changeLabel(report, item) {
	const size = sizeSignal(report, item) !== null;
	const zero = size && rowOf(report, item)?.ratio === 0;
	return { text: zero ? null : item.change ?? null, size };
}

// R5.11: the capture warnings of the cell of an item, "A: LAZY_IMAGES_NOT_SWEPT (7) · B: none", or null. A warning is
// never a class and never a verdict (owner decision of 2026-11-06).
export const cellWarnings = (report, item) => (item.viewportId === null ? null : cellWarningsText(targetOf(report, item)?.viewports.find((row) => row.id === item.viewportId)));
