// Pure facts of a finished run (R10.43, R4.4): the items of a report by class. An item is one scope of the report, as in
// the delta of R9.22: a target, a viewport (null for an artifact at target scope, R9.9) and an artifact. The viewer and
// `query --changes` share it (R11.6). Report data is untrusted: a caller shows these values as text.
import { artifactClass, artifactIndex, artifactState, cellClass, cellState, findingIsExplained, findingsFor } from './classify.js';
import { TARGET_SCOPE_ARTIFACTS } from './catalog.js';
import { formatRatio, titleOf } from './text.js';

// The words of a scope that has no class because it is not complete (R10.27, principle 1).
const STATE_WORDS = { failed: 'capture failed', missing: 'missing', incompatible: 'not comparable' };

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
// `classes` holds the class of each cell of the target, and `classed` says that one of them is not null (#680).
function counted({ classes, classed }, finding, state) {
	if (state === 'complete' || !['screenshot', 'html', 'status'].includes(finding.artifact)) return true;
	if (finding.artifact === 'html' && finding.viewportId == null) return true;
	if (finding.artifact === 'status') return false;
	if (finding.viewportId == null) return classed;
	return (classes.get(finding.viewportId) ?? null) !== null;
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
	const spreadTo = new Set(scopes.filter((scope) => scope.viewportId !== null).map((scope) => scope.artifact));
	const loose = new Map();
	for (const finding of findingsFor(report, target.id)) {
		const id = key(finding.viewportId, finding.artifact);
		// A finding without a viewport belongs to each viewport scope of its artifact (`findingsFor`).
		const spread = finding.viewportId == null && !TARGET_SCOPE_ARTIFACTS.includes(finding.artifact);
		if (known.has(id) || (spread && spreadTo.has(finding.artifact))) continue;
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
 * (`match`, `oracle`, `unclassified`; `oracleItems` and `unclassifiedItems` name the last two), `matchCells`, the cells of class match, and `matchOther`, the matching scopes
 * outside those cells, and `matchIncomplete`, the scopes without a difference in a cell that is not complete: they are
 * counted, but never as a match. Report order inside each list. An item to decide or explained holds the `findings` that give it
 * its class.
 */
export function runItems(whole) {
	const result = { toDecide: [], explained: [], notMeasured: [], match: 0, oracle: 0, unclassified: 0, matchCells: 0, matchOther: 0, matchIncomplete: 0, oracleItems: [], unclassifiedItems: [] };
	const addLoose = (item) => {
		if (item.cls === 'oracle') { result.oracle += 1; result.oracleItems.push(item); }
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
		const classes = new Map((target.viewports ?? []).map((row) => [row.id, cellClass(report, target, row.id)]));
		const cells = { classes, classed: [...classes.values()].some((cls) => cls !== null) };
		const matching = new Set([...classes.keys()].filter((id) => classes.get(id) === 'match'));
		result.matchCells += matching.size;
		const scopes = scopesOf(target);
		const notMeasured = (viewportId, state) => result.notMeasured.push({ targetId: target.id, title: titleOf(target), viewportId, artifact: null, state, cls: null, word: STATE_WORDS[state] ?? 'not measured' });
		// R8.7, principle 1: a cell can fail while each of its artifacts is complete. The cell itself is then not measured,
		// and no artifact of it counts as a match. A target without any scope is missing (`targetState`).
		const incomplete = new Set(scopes.filter((scope) => scope.viewportId !== null && artifactState(target, scope.viewportId, scope.artifact) !== 'complete').map((scope) => scope.viewportId));
		const failed = new Set();
		for (const row of target.viewports ?? []) {
			const state = cellState(target, row.id);
			if (state === 'complete') continue;
			failed.add(row.id);
			if (!incomplete.has(row.id)) notMeasured(row.id, state);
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
				.filter((finding) => (scope.viewportId !== null || finding.viewportId == null) && counted(cells, finding, state)) : [];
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
			else if (cls === 'match') result.match += 1;
			else if (cls === 'oracle') { result.oracle += 1; result.oracleItems.push({ ...item, cls }); }
			else { result.unclassified += 1; result.unclassifiedItems.push({ ...item, cls: null }); }
			if (cls === 'match' && !matching.has(scope.viewportId)) result.matchOther += 1;
		}
		for (const scope of looseScopes(report, target, scopes)) {
			const { findings: all, ...place } = scope;
			const findings = all.filter((finding) => counted(cells, finding, 'missing'));
			const cls = looseClass(report, target, findings);
			const item = { targetId: target.id, title: titleOf(target), ...place, state: 'missing', cls };
			if (cls === null) result.notMeasured.push({ ...item, word: STATE_WORDS.missing });
			else addLoose({ ...item, findings, change: countFindings(findings) });
		}
	}
	return result;
}
