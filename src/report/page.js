// The Page screen (R10.65, R6.51, R11.32, #577). Pure: no DOM, no file system (R4.4). `tests --page` and the 2.0
// viewer (`frontend-next/`) use these functions, so a person and an agent see the same facts (R11.6).
// Report data is untrusted: every ID is matched against the report, every list is bounded.
import { findingsFor, targetClass, WORST_FIRST } from './classify.js';
import { findingBasis } from './catalog.js';
import { componentEntries, contractClass, COMPONENT_ID } from './component.js';
import { markCut } from './cut.js';

// R11.32: at most 100 items of the map for each viewport and side.
export const MAX_MAP_ITEMS = 100;

const rank = (value) => WORST_FIRST.indexOf(value ?? 'unclassified');
const worst = (classes) => classes.reduce((best, item) => (rank(item) < rank(best) ? item : best), classes[0]);

// R11.32 `--page`, R10.65 item 1: the component map of a page in one report (R6.51), for each viewport and side.
// `cut` names an ID for an answer; the viewer passes the whole ID.
export function pageMap(report, entry, { cut = markCut } = {}) {
	const sides = report.pair ? ['a', 'b'] : ['b'];
	const map = [];
	for (const row of entry.viewports) {
		for (const side of sides) {
			const value = row.components?.[side];
			if (row.components === undefined) { map.push({ viewportId: cut(row.id), side, state: 'not-recorded' }); continue; }
			if (value === null || value === undefined) { map.push({ viewportId: cut(row.id), side, state: 'missing', items: [], omitted: 0 }); continue; }
			map.push({ viewportId: cut(row.id), side, state: value.state, items: value.items.slice(0, MAX_MAP_ITEMS),
				omitted: (value.omitted ?? 0) + Math.max(0, value.items.length - MAX_MAP_ITEMS) });
		}
	}
	return map;
}

// R10.65 item 1: the result of a component in the styleguide in the same report: the worst class over its targets of
// R11.30, with `byPrefix` when a prefix match counts. `undefined` when the report has no target of it ("not tested in
// this run"). A component difference never changes the class of the page (PRODUCT.md).
export function styleguideResult(report, component) {
	if (!COMPONENT_ID.test(component)) return undefined;
	const found = componentEntries(report, component);
	if (!found.length) return undefined;
	return { class: worst(found.map(({ entry }) => targetClass(report, entry))), byPrefix: found.some(({ match }) => match.byPrefix) };
}

// R10.65 item 1: the behavior contract of a component on a page: the `behavior.<name>` check of the page whose name
// equals the component ID, with its class by the shared classifier, or `undefined` ("—").
export const pageContract = (report, entry, component) => contractClass(report, [entry], component);

// R10.65 item 2: the findings of absolute checks of the page (the check list of R10.30), in report order.
export const absoluteFindings = (report, entry) => findingsFor(report, entry.id).filter((finding) => findingBasis(report, finding) === 'absolute');
