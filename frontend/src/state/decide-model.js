// Pure facts of the Finished run (R10.43, R4.4): the items of a report by class, the run sentence, the delta line
// and "fixed since". An item is one scope of the report, as in the delta of R9.22: a target, a viewport (null for
// an artifact at target scope, R9.9) and an artifact. Report data is untrusted: the view shows these values as text.
import { artifactClass, artifactIndex, artifactState, cellClass, cellState, findingIsExplained, findingsFor } from '../../../src/report/classify.js';
import { TARGET_SCOPE_ARTIFACTS, findingBasis } from '../../../src/report/catalog.js';
import { TEST_TYPES } from '../../../src/report/atlas.js';
import { ARTIFACT_LABELS } from './header-path.js';
import { ARTIFACTS, buildRoute } from './route.js';
import { formatRatio } from './runs-model.js';
import { titleOf } from './title.js';

// The words of a scope that has no class because it is not complete (R10.27, principle 1).
const STATE_WORDS = { failed: 'capture failed', missing: 'missing', incompatible: 'not comparable' };
// The status words of a delta item (R9.22) on a card: the change against the previous run (DESIGN.md, Decision card).
const STATUS_WORDS = { new: 'new', changed: 'changed', open: 'still open' };

// The name of a type (R10.30, R10.61): `a11y` is Accessibility, `layout` is Design.
const TYPE_LABELS = new Map(TEST_TYPES.map((type) => [type.kind, type.label]));
export const typeLabel = (artifact) => ARTIFACT_LABELS[artifact] ?? TYPE_LABELS.get(artifact) ?? artifact;

function scopesOf(target) {
	const scopes = [];
	for (const row of target.viewports ?? []) {
		const kinds = Object.keys(row.artifacts ?? {});
		// A legacy row (schema 2, 3) keeps its screenshot on the cell and has no `artifacts`; the shared classifier
		// reads it as one screenshot scope (artifactState). A row with no artifact at all still shows, never hides.
		for (const artifact of kinds.length ? kinds : ['screenshot']) scopes.push({ viewportId: row.id, artifact, row });
	}
	for (const artifact of Object.keys(target.artifacts ?? {})) scopes.push({ viewportId: null, artifact, row: null });
	return scopes;
}

// A finding can name an artifact that its target does not index, or one that is not complete. Runs counts it
// (`targetClass`, R8.12), so the page lists it too and never says "nothing to decide" over it. The rule is per finding,
// as there: screenshot, HTML and status evidence counts only while its artifact is complete, except an HTML finding
// without a viewport, which always counts, and a screenshot or HTML finding of a cell that has a class (`cellClass`).
function counted(report, target, finding, state) {
	if (state === 'complete' || !['screenshot', 'html', 'status'].includes(finding.artifact)) return true;
	if (finding.artifact === 'html' && finding.viewportId == null) return true;
	if (finding.artifact === 'status') return false;
	return (target.viewports ?? []).some((row) => (finding.viewportId == null || row.id === finding.viewportId) && cellClass(report, target, row.id) !== null);
}
// The class of the counted findings of a scope that has no class of its own. Null when none counts.
function looseClass(report, target, findings) {
	if (!findings.length) return null;
	if (target.judge === 'oracle') return 'oracle';
	return findings.every((finding) => findingIsExplained(report, finding)) ? 'explained' : 'unexplained';
}
function looseScopes(report, target, scopes) {
	const key = (viewportId, artifact) => `${viewportId ?? ''}\u0000${artifact ?? ''}`;
	const known = new Set(scopes.map((scope) => key(scope.viewportId, scope.artifact)));
	const loose = new Map();
	for (const finding of findingsFor(report, target.id)) {
		const id = key(finding.viewportId, finding.artifact);
		// A finding without a viewport belongs to each viewport scope of its artifact (`findingsFor`).
		const spread = finding.viewportId == null && !TARGET_SCOPE_ARTIFACTS.includes(finding.artifact);
		if (known.has(id) || (spread && scopes.some((scope) => scope.viewportId !== null && scope.artifact === finding.artifact))) continue;
		if (!loose.has(id)) loose.set(id, { viewportId: finding.viewportId ?? null, artifact: finding.artifact ?? null, findings: [] });
		loose.get(id).findings.push(finding);
	}
	return [...loose.values()];
}

export const countFindings = (findings) => `${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}`;
// R9.13: the producer stops the findings of a layout artifact at a limit and counts the differences without a finding.
export function findingsOmitted(target, viewportId, artifact) {
	const omitted = target && artifact === 'layout' ? artifactIndex(target, viewportId, artifact)?.diff?.findingsOmitted : 0;
	return Number.isInteger(omitted) && omitted > 0 ? omitted : 0;
}
export const omittedText = (omitted) => (omitted ? `${omitted} more ${omitted === 1 ? 'difference has' : 'differences have'} no finding in this report` : null);

// What changed, in one short phrase: the pixel ratio of a screenshot, else the count of findings of the scope.
function changeOf(report, target, scope) {
	if (scope.artifact === 'screenshot' && typeof scope.row?.ratio === 'number') return `pixel difference ${formatRatio(scope.row.ratio)}`;
	const findings = findingsFor(report, target.id, { viewportId: scope.viewportId, artifact: scope.artifact });
	return findings.length ? [countFindings(findings), omittedText(findingsOmitted(target, scope.viewportId, scope.artifact))].filter(Boolean).join(', ') : null;
}

/**
 * The scopes of a report by class: `toDecide` (unexplained), `explained`, `notMeasured` (a scope that is not
 * complete: never "fixed" and never "match", principle 1) and the counts of the scopes that are not listed
 * (`match`, `oracle`, `unclassified`), `matchCells`, the cells of class match, and `matchOther`, the matching scopes
 * outside those cells, and `matchIncomplete`, the scopes without a difference in a cell that is not complete: they are
 * counted, but never as a match. Report order inside each list. An item to decide or explained holds the `findings` that give it
 * its class.
 */
export function runItems(whole) {
	const result = { toDecide: [], explained: [], notMeasured: [], match: 0, oracle: 0, unclassified: 0, matchCells: 0, matchOther: 0, matchIncomplete: 0 };
	const addLoose = (item) => {
		if (item.cls === 'oracle') result.oracle += 1;
		else result[item.cls === 'explained' ? 'explained' : 'toDecide'].push(item);
	};
	// The findings of one target at a time: a report can hold many of both.
	const byTarget = new Map();
	for (const finding of whole?.findings ?? []) {
		if (!byTarget.has(finding.targetId)) byTarget.set(finding.targetId, []);
		byTarget.get(finding.targetId).push(finding);
	}
	for (const target of whole?.entries ?? []) {
		const report = { ...whole, findings: byTarget.get(target.id) ?? [] };
		// The folded line counts cells, a target in a viewport, as DESIGN.md does ("238 match cells are not listed").
		const matching = new Set((target.viewports ?? []).filter((row) => cellClass(report, target, row.id) === 'match').map((row) => row.id));
		result.matchCells += matching.size;
		const scopes = scopesOf(target);
		const notMeasured = (viewportId, state) => result.notMeasured.push({ targetId: target.id, title: titleOf(target), viewportId, artifact: null, state, cls: null, word: STATE_WORDS[state] ?? 'not measured' });
		// R8.7, principle 1: a cell can fail while each of its artifacts is complete. The cell itself is then not measured,
		// and no artifact of it counts as a match. A target without any scope is missing (`targetState`).
		const failed = new Set();
		for (const row of target.viewports ?? []) {
			const state = cellState(target, row.id);
			if (state === 'complete') continue;
			failed.add(row.id);
			if (!scopes.some((scope) => scope.viewportId === row.id && artifactState(target, row.id, scope.artifact) !== 'complete')) notMeasured(row.id, state);
		}
		if (!scopes.length) notMeasured(null, 'missing');
		for (const scope of scopes) {
			const state = artifactState(target, scope.viewportId, scope.artifact);
			const item = { targetId: target.id, title: titleOf(target), viewportId: scope.viewportId, artifact: scope.artifact, state };
			const word = STATE_WORDS[state] ?? 'not measured';
			const cls = artifactClass(report, target, scope.viewportId, scope.artifact);
			// R8.12: a measured defect never hides behind an incomplete state. A scope without a class can still hold
			// findings that Runs counts (one check of it was incomplete), so it shows with them too.
			const findings = cls === null ? findingsFor(report, target.id, { viewportId: scope.viewportId, artifact: scope.artifact })
				.filter((finding) => (scope.viewportId !== null || finding.viewportId == null) && counted(report, target, finding, state)) : [];
			const measured = looseClass(report, target, findings);
			// The scope is then in two lists, because both facts are true: it has findings, and a part of it was not measured.
			if (state !== 'complete') result.notMeasured.push({ ...item, cls: null, word: measured && measured !== 'oracle' ? `${word}, its findings are listed above` : word });
			if (measured) {
				addLoose({ ...item, cls: measured, findings, change: `${countFindings(findings)}, the other checks are ${state === 'complete' ? 'not measured' : word}` });
				continue;
			}
			if (state !== 'complete') continue;
			const scoped = () => findingsFor(report, target.id, { viewportId: scope.viewportId, artifact: scope.artifact });
			if (cls === 'unexplained') result.toDecide.push({ ...item, cls, findings: scoped(), change: changeOf(report, target, scope) });
			else if (cls === 'explained') result.explained.push({ ...item, cls, findings: scoped(), change: changeOf(report, target, scope) });
			else if (cls === 'match' && failed.has(scope.viewportId)) { result.matchIncomplete += 1; continue; }
			else if (cls === 'match' || cls === 'oracle') result[cls] += 1;
			else result.unclassified += 1;
			if (cls === 'match' && !matching.has(scope.viewportId)) result.matchOther += 1;
		}
		for (const scope of looseScopes(report, target, scopes)) {
			const { findings: all, ...place } = scope;
			const findings = all.filter((finding) => counted(report, target, finding, 'missing'));
			const cls = looseClass(report, target, findings);
			const item = { targetId: target.id, title: titleOf(target), ...place, state: 'missing', cls };
			if (cls === null) result.notMeasured.push({ ...item, word: STATE_WORDS.missing });
			else addLoose({ ...item, findings, change: countFindings(findings) });
		}
	}
	return result;
}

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

export const runSentence = (items) => runSentenceParts(items).map((part) => part.text).join(' · ');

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

/** Whether a link can open the item: an id that the hash cannot carry gets no link (R10.14). */
export const hasAddress = (item, reportId, { adjacent = false } = {}) => buildRoute(evidenceRoute(item, reportId), { adjacent }) !== null;

/**
 * The link that keeps a result without a tab in focus on the shown viewport, with an image mode or without: it names a
 * finding of the result (R10.14, R10.26). Null when no link can name the result.
 */
export function resultHref(item, reportId, { report, viewportId, mode = null, adjacent = false }) {
	const finding = namedFinding(item, report);
	return finding ? buildRoute({ screen: 'evidence', reportId, targetId: item.targetId, viewportId: finding.viewportId ?? viewportId, artifact: null, findingId: finding.id, mode }, { adjacent }) : null;
}
