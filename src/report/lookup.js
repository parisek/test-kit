// Lookups by id over the lists of a report, in constant time (#680). A report is untrusted and can hold tens of
// thousands of entries, viewports, causes and findings, so a scan for each of them takes quadratic time. Pure (R4.4).
// An index belongs to one array and is built again when the length of the array changes. A lookup also sees
// that an item it would return was replaced. It does not see an item whose id, target, viewport or artifact changes in place,
// so no code may do that after a lookup.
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
	for (const [at, item] of list.entries()) if (item !== null && typeof item === 'object' && !map.has(item.id)) map.set(item.id, at);
	return map;
}

/** The first item of `list` with this id, as `list.find((item) => item.id === id)` gives it. */
export function byId(list, id) {
	if (!Array.isArray(list)) return undefined;
	const at = indexOf(list, buildIds).get(id);
	if (at === undefined) return undefined;
	return list[at]?.id === id ? list[at] : list.find((item) => item?.id === id);
}

function buildFindings(list) {
	const targets = new Map();
	for (const [at, finding] of list.entries()) {
		if (!targets.has(finding.targetId)) targets.set(finding.targetId, { all: [], viewports: new Map(), loose: [] });
		const target = targets.get(finding.targetId), item = { at, finding };
		target.all.push(item);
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
	const items = viewportId === null ? target.all : scoped(target, viewportId, spreads);
	if (items.some((item) => list[item.at] !== item.finding)) {
		indexes.delete(list);
		return findingsOf(list, targetId, viewportId, spreads);
	}
	return items.map((item) => item.finding);
}

function scoped(target, viewportId, spreads) {
	// The same findings spread to each viewport, so they are filtered once and not for each of them.
	if (target.spreads !== spreads) Object.assign(target, { spreads, spread: target.loose.filter((item) => spreads(item.finding)) });
	const own = target.viewports.get(viewportId) ?? [], loose = target.spread;
	return own.length && loose.length ? [...own, ...loose].sort((a, b) => a.at - b.at) : own.length ? own : loose;
}
