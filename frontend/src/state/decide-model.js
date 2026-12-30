// Pure facts of the Finished run (R10.43, R4.4): the items of a report by class, the run sentence, the delta line
// and "fixed since". An item is one scope of the report, as in the delta of R9.22: a target, a viewport (null for
// an artifact at target scope, R9.9) and an artifact. Report data is untrusted: the view shows these values as text.
import { findingBasis } from '../../../src/report/catalog.js';
import { TEST_TYPES } from '../../../src/report/atlas.js';
import { ARTIFACT_LABELS } from './header-path.js';
import { ARTIFACTS, buildRoute } from './route.js';

// The items of a report by class: shared with `query --changes` (R10.91, R11.6).
export { countFindings, findingsOmitted, omittedText, runItems } from '../../../src/report/run-items.js';

// The status words of a delta item (R9.22) on a card: the change against the previous run (DESIGN.md, Decision card).
const STATUS_WORDS = { new: 'new', changed: 'changed', open: 'still open' };

// The name of a type (R10.30, R10.61): `a11y` is Accessibility, `layout` is Design.
const TYPE_LABELS = new Map(TEST_TYPES.map((type) => [type.kind, type.label]));
export const typeLabel = (artifact) => ARTIFACT_LABELS[artifact] ?? TYPE_LABELS.get(artifact) ?? artifact;

/**
 * The run sentence of a finished run (DESIGN.md, Run sentence): the counts that need a look first. It counts results,
 * one evidence type of one cell, the unit of the cards and of the delta (R9.22), and names the items they are in, so it
 * reads against the per-item counts of Runs. A report exists, so the run has ended; "Nothing changed" shows only when no
 * result is unexplained, explained, not measured or unclassified.
 */
// The parts of the run sentence, each with the verdict status of its count (DESIGN.md "Color": a count above zero
// uses its verdict color). A part without a status uses the body color.
// Tells whether the report compares two runs (R9.7) and holds a relative result: an absolute check judges one run.
const RELATIVE = ['screenshot', 'html', 'status', 'layout'];
export const comparesRuns = (report) => Boolean(report?.pair) && (report.entries ?? []).some((entry) => (entry.viewports ?? []).some((row) => !row.artifacts
	|| Object.entries(row.artifacts).some(([kind, value]) => RELATIVE.includes(kind) || (Array.isArray(value?.scope?.checks) ? value.scope.checks : []).some((checkId) => findingBasis(report, { checkId }) === 'relative'))));

// Without a comparison (`compared` false) nothing is "changed" or "unchanged", so the matches read "No finding" (principle 1).
export function runSentenceParts(items, { compared = true } = {}) {
	const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
	const inItems = (list) => ` in ${plural(new Set(list.map((item) => item.targetId)).size, 'item')}`;
	const parts = [
		items.toDecide.length ? { status: 'unexplained', text: `${plural(items.toDecide.length, 'unexplained result')}${inItems(items.toDecide)}` } : null,
		items.explained.length ? { status: 'explained', text: `${plural(items.explained.length, 'explained result')}${inItems(items.explained)}` } : null,
		items.notMeasured.length ? { status: 'incomplete', text: `${plural(items.notMeasured.length, 'result')} not measured${inItems(items.notMeasured)}` } : null,
		items.oracle ? { status: 'oracle', text: `${plural(items.oracle, 'result')} judged by an oracle` } : null,
		items.unclassified ? { status: 'unclassified', text: `${plural(items.unclassified, 'unclassified result')}` } : null,
	].filter(Boolean);
	const match = items.match ? { status: 'match', text: `${plural(items.match, 'result')} match` } : null;
	// Without a result to look at, the matches show too: equal status evidence is always unclassified (R6.1), and a run
	// of matches must not read as a run without one.
	const look = items.toDecide.length || items.explained.length || items.notMeasured.length;
	if (parts.length) return match && !look ? [...parts, match] : parts;
	return match ? [{ status: null, text: compared ? 'Nothing changed' : 'No finding' }, match] : [{ status: null, text: 'The report holds no result' }];
}

/**
 * The delta line (R9.22, R10.43): the counts of a `complete` delta, each status of R9.21 that has a count, with
 * "new baseline" next to "fixed" when run A changed. The line shows only for a `complete` delta (R10.43; DESIGN.md
 * "Run sentence": only when both runs compare). An `incompatible` delta, or none, gives null: no line, and so never
 * "no change" (R9.20).
 */
export function deltaLine(delta, time = (iso) => iso) {
	if (!delta || typeof delta !== 'object') return null;
	if (delta.state !== 'complete' || !delta.counts) return null;
	const since = typeof delta.since?.generated === 'string' ? `vs ${time(delta.since.generated)}` : 'vs the previous run';
	const c = delta.counts;
	const n = (value) => (Number.isInteger(value) && value > 0 ? value : 0);
	const parts = [
		[n(c.fixed), delta.baselineChanged ? 'fixed (new baseline)' : 'fixed'], [n(c.new), 'new'], [n(c.changed), 'changed'],
		[n(c.open), 'still open'], [n(c.explained), 'explained'], [n(c.unmeasured), 'not measured'],
		[n(c.added), 'added'], [n(c.gone), 'gone'], [n(c.skipped), 'oracle or unclassified'],
	].filter(([count]) => count > 0).map(([count, word]) => `${count} ${word}`);
	return `${since}: ${parts.length ? parts.join(' · ') : 'no change'}`;
}

const sameScope = (a, b) => a.targetId === b.targetId && (a.viewportId ?? null) === (b.viewportId ?? null) && a.artifact === b.artifact;
const deltaItems = (delta) => (delta?.state === 'complete' && Array.isArray(delta.items) ? delta.items.filter((item) => item && typeof item === 'object') : []);

// The change of an item against the previous run, or null when the delta does not name it.
export function changeWord(delta, item) {
	const found = deltaItems(delta).find((entry) => sameScope(entry, item));
	return found ? STATUS_WORDS[found.status] ?? null : null;
}

// "Fixed since": the delta items with status `fixed`, each with the new-baseline flag (R9.22). `omitted` counts the
// fixed items the report cut: `counts.fixed` minus the fixed items it lists, so the list says how many it does not show.
export function fixedSince(delta) {
	const items = deltaItems(delta).filter((item) => item.status === 'fixed' && typeof item.targetId === 'string')
		.map((item) => ({ targetId: item.targetId, viewportId: typeof item.viewportId === 'string' ? item.viewportId : null, artifact: typeof item.artifact === 'string' ? item.artifact : null, baselineChanged: delta.baselineChanged === true }));
	const total = delta?.state === 'complete' && Number.isInteger(delta.counts?.fixed) ? delta.counts.fixed : 0;
	const omitted = Math.max(0, total - items.length);
	return { items, omitted };
}

// The place of an item in words: "desktop · Visual", or "whole item · Lint" for a scope at target scope.
export const placeText = (item) => [item.viewportId ?? 'whole item', item.artifact ? typeLabel(item.artifact) : null].filter(Boolean).join(' · ');

/**
 * The route of "Open evidence" for an item (R10.43): its cell and type. A type without an evidence tab of the hash
 * (`lint`, a site layer) opens the cell with an empty type, as R10.63 does; a scope at target scope opens the item.
 */
export const evidenceRoute = (item, reportId) => ({
	screen: 'evidence', reportId, targetId: item.targetId, viewportId: item.viewportId ?? null,
	artifact: item.viewportId && ARTIFACTS.includes(item.artifact) ? item.artifact : null,
});

// The first finding of each ID, once for the findings of a report.
const firstIds = new WeakMap();
function isFirst(findings, finding) {
	if (!firstIds.has(findings)) {
		const first = new Map();
		for (const row of findings) if (!first.has(row.id)) first.set(row.id, row);
		firstIds.set(findings, first);
	}
	return firstIds.get(findings).get(finding.id) === finding;
}

// The finding that names an item in a link: the first one whose ID a link can hold and selects it (R10.14), or null.
const namedFinding = (item, report) => (item.findings ?? []).find((row) => typeof row.id === 'string' && isFirst(report.findings, row)
	&& buildRoute({ screen: 'evidence', reportId: null, targetId: null, viewportId: null, artifact: null, findingId: row.id }, { adjacent: true }) !== null) ?? null;

/** The Evidence link that opens exactly this item, or null when no link names it (R10.14): its type, or one of its findings. */
export function exactHref(item, reportId, { report = null, adjacent = false } = {}) {
	const route = evidenceRoute(item, reportId);
	if (route.artifact !== null) return buildRoute(route, { adjacent });
	const finding = report ? namedFinding(item, report) : null;
	return finding ? buildRoute({ ...route, findingId: finding.id }, { adjacent }) : null;
}

/**
 * The Evidence link of an item, or null. An item whose type has no value in the hash (R10.14) names one of its findings, so
 * the page opens that result and not another one of the cell. A link selects the first finding with its ID in report order,
 * so it names only such a finding of `report`. Without one, or with an ID that no link can hold, it is the link of the cell.
 */
export function evidenceHref(item, reportId, { report = null, adjacent = false } = {}) {
	return exactHref(item, reportId, { report, adjacent }) ?? buildRoute(evidenceRoute(item, reportId), { adjacent });
}

/**
 * The Evidence link of a check in a cell. It names a finding of the check also when the type has a value in the hash: one
 * cell can hold findings of more than one check, and each is another change (R10.44, R10.94).
 */
export function checkHref(item, reportId, { report, adjacent = false }) {
	const finding = namedFinding(item, report);
	return (finding && buildRoute({ ...evidenceRoute(item, reportId), findingId: finding.id }, { adjacent })) ?? evidenceHref(item, reportId, { report, adjacent });
}

/**
 * The link that keeps a result without a tab in focus on the shown viewport, with an image mode or without: it names a
 * finding of the result (R10.14, R10.26). Null when no link can name the result.
 */
export function resultHref(item, reportId, { report, viewportId, mode = null, adjacent = false }) {
	const finding = namedFinding(item, report);
	return finding ? buildRoute({ screen: 'evidence', reportId, targetId: item.targetId, viewportId: finding.viewportId ?? viewportId, artifact: null, findingId: finding.id, mode }, { adjacent }) : null;
}
