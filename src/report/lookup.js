// Lookups by id over the lists of a report, in constant time (#680). A report is untrusted and can hold tens of
// thousands of entries, viewports, causes and findings, so a scan for each of them takes quadratic time. Pure (R4.4).
// An index belongs to one array and is built again when the length of the array changes. Nothing changes the id, the
// target, the viewport or the artifact of an item after it enters a report.
const indexes = new WeakMap();

function indexOf(list, build) {
	const held = indexes.get(list);
	if (held?.length === list.length && held.build === build) return held.value;
	const value = build(list);
	indexes.set(list, { length: list.length, build, value });
	return value;
}

function buildIds(list) {
	const map = new Map();
	for (const item of list) if (item !== null && typeof item === 'object' && !map.has(item.id)) map.set(item.id, item);
	return map;
}

/** The first item of `list` with this id, as `list.find((item) => item.id === id)` gives it. */
export const byId = (list, id) => (Array.isArray(list) ? indexOf(list, buildIds).get(id) : undefined);

function buildFindings(list) {
	const targets = new Map();
	for (const [at, finding] of list.entries()) {
		if (!targets.has(finding.targetId)) targets.set(finding.targetId, { all: [], viewports: new Map(), loose: [] });
		const target = targets.get(finding.targetId), item = { at, finding };
		target.all.push(finding);
		if (finding.viewportId == null) target.loose.push(item);
		else if (target.viewports.has(finding.viewportId)) target.viewports.get(finding.viewportId).push(item);
		else target.viewports.set(finding.viewportId, [item]);
	}
	return targets;
}

/**
 * The findings of a target in report order. With a viewport: the findings of that viewport and the ones without a
 * viewport for which `spreads(finding)` is true.
 */
export function findingsOf(list, targetId, viewportId, spreads) {
	const target = indexOf(list, buildFindings).get(targetId);
	if (!target) return [];
	if (viewportId === null) return target.all.slice();
	const own = target.viewports.get(viewportId) ?? [], loose = target.loose.filter((item) => spreads(item.finding));
	const items = own.length && loose.length ? [...own, ...loose].sort((a, b) => a.at - b.at) : own.length ? own : loose;
	return items.map((item) => item.finding);
}
