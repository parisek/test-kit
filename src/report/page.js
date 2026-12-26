// The Page screen (R10.65, R6.51, R11.32, #577). Pure: no DOM, no file system (R4.4). `tests --page` and the 2.0
// viewer (`frontend-next/`) share `pageMap` (R11.6). The other functions serve only the viewer: `tests --page` returns the
// list of R11.32.
// Report data is untrusted: every ID is matched against the report, every list is bounded.
import { findingsFor, targetClass, targetState, WORST_FIRST } from './classify.js';
import { ABSOLUTE_ARTIFACTS, IMPLICIT_ARTIFACTS, findingBasis } from './catalog.js';
import { componentEntries, contractClass, COMPONENT_ID } from './component.js';
import { markCut } from './cut.js';

// R11.32: at most 100 items of the map for each viewport and side.
export const MAX_MAP_ITEMS = 100;

const rank = (value) => WORST_FIRST.indexOf(value ?? 'unclassified');
// The measurement state of several targets, in the order of `targetState` (R8.7).
const STATES = ['failed', 'incompatible', 'missing'];
const worst = (classes) => classes.reduce((best, item) => (rank(item) < rank(best) ? item : best), classes[0]);

// R11.32 `--page`, R10.65 item 1: the component map of a page in one report (R6.51), for each viewport and side.
// `cut` names an ID for an answer; the viewer passes the whole ID. `limit` is the item limit of the answer (R11.32); the
// viewer passes Infinity, because the report already bounds each side to 500 items (R6.51).
export function pageMap(report, entry, { cut = markCut, limit = MAX_MAP_ITEMS } = {}) {
	const sides = report.pair ? ['a', 'b'] : ['b'];
	const map = [];
	for (const row of entry.viewports) {
		for (const side of sides) {
			const value = row.components?.[side];
			if (row.components === undefined) { map.push({ viewportId: cut(row.id), side, state: 'not-recorded' }); continue; }
			if (value === null || value === undefined) { map.push({ viewportId: cut(row.id), side, state: 'missing', items: [], omitted: 0 }); continue; }
			map.push({ viewportId: cut(row.id), side, state: value.state, items: value.items.slice(0, limit),
				omitted: (value.omitted ?? 0) + Math.max(0, value.items.length - limit) });
		}
	}
	return map;
}

// R10.65 item 1: the result of a component in the styleguide in the same report: the worst class over its targets of
// R11.30 and the worst measurement state (R10.61 item 2), with `byPrefix` when a prefix match counts. `undefined` when the report has no target of it ("not tested in
// this run"). A component difference never changes the class of the page (PRODUCT.md).
export function styleguideResult(report, component) {
	if (!COMPONENT_ID.test(component)) return undefined;
	const found = componentEntries(report, component);
	if (!found.length) return undefined;
	const states = found.map(({ entry }) => targetState(entry));
	return { class: worst(found.map(({ entry }) => targetClass(report, entry))), state: STATES.find((state) => states.includes(state)) ?? 'complete', byPrefix: found.some(({ match }) => match.byPrefix) };
}

// R10.65 item 1: the behavior contract of a component on a page: the `behavior.<name>` check of the page whose name
// equals the component ID, with its class by the shared classifier, or `undefined` ("—").
export const pageContract = (report, entry, component) => contractClass(report, [entry], component);

// R10.65 item 2: the findings of absolute checks of the page (the check list of R10.30), in report order.
export const absoluteFindings = (report, entry) => findingsFor(report, entry.id).filter((finding) => findingBasis(report, finding) === 'absolute');

// These artifacts hold relative checks only (catalog.js). A report that records no `scope.checks` for one of them leaves
// no absolute check unrecorded.
const RELATIVE_ONLY = ['behavior', 'layout'];

// The rule of `artifactClass` (classify.js): a content result, or a result of one run, that counts no executed check proves
// nothing, whatever its state and its scope say (R8.7).
export const noneRan = (kind, artifact) => (kind === 'content' || Boolean(artifact.result)) && !((artifact.diff?.checks ?? artifact.result?.checks) > 0);

// R8.6, R8.7: what an empty list of absolute findings can say. `ran` counts the results that hold an absolute check and
// are `complete` with an executed check; `unmeasured` lists the ones that are not, so a finding of them can be absent (R8.12, R9.10); `unrecorded` lists the results of a report
// that does not record its checks (`scope.checks`, R9.10), so nothing is claimed about them.
export function absoluteCoverage(report, entry) {
	const coverage = { ran: 0, unmeasured: [], unrecorded: [] };
	// The viewports with a result that can hold an absolute check.
	const seen = new Set();
	const scopes = [...entry.viewports.map((row) => [row.id, row.artifacts]), [null, entry.artifacts]];
	for (const [viewportId, artifacts] of scopes) {
		for (const [kind, artifact] of Object.entries(artifacts ?? {})) {
			if (!artifact || IMPLICIT_ARTIFACTS.includes(kind)) continue;
			const checks = artifact.scope?.checks;
			if (RELATIVE_ONLY.includes(kind) && !Array.isArray(checks)) continue;
			const recorded = ABSOLUTE_ARTIFACTS.includes(kind) || Array.isArray(checks);
			const absolute = ABSOLUTE_ARTIFACTS.includes(kind) || (recorded && checks.some((checkId) => findingBasis(report, { checkId }) === 'absolute'));
			if (recorded && !absolute) continue;
			seen.add(viewportId);
			if (artifact.state !== 'complete') coverage.unmeasured.push({ kind, viewportId, state: artifact.state });
			else if (recorded && noneRan(kind, artifact)) coverage.unmeasured.push({ kind, viewportId, state: 'without an executed check' });
			else if (recorded) coverage.ran++;
			else coverage.unrecorded.push({ kind, viewportId });
		}
	}
	// A capture that failed before its checks leaves no artifact at the cell, so the cell itself says what is absent (R8.7).
	if (coverage.ran || coverage.unmeasured.length) {
		for (const row of entry.viewports) {
			const state = row.state ?? (row.error ? 'failed' : 'complete');
			if (state !== 'complete' && !seen.has(row.id)) coverage.unmeasured.push({ kind: null, viewportId: row.id, state });
		}
	}
	return coverage;
}
