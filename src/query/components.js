// `query REPORT --components [--target ID] [--component ID] [--max-targets N]` (R6.52, #523): the page to component
// map of a report (R6.51). The report is untrusted; `adaptReport` validates it, and every list of the answer is bounded.
import { dirname, basename, resolve } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { markCut, wasCut, fitLists } from './bound.js';

const COMPONENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_IDS = 500;
export const COMPONENTS_NOTE = 'Measured in the server HTML. A component that only script adds after the load is not listed.';
const NEXT = 'Set components.classPrefix in the configuration, then run diff or after again (R6.50).';

// An ID of the report, cut for the answer (R11.2).
const named = (targetId, viewportId) => ({ targetId: markCut(targetId), viewportId: markCut(viewportId), ...(wasCut(targetId) || wasCut(viewportId) ? { idTruncated: true } : {}) });

// A side is measured when its map is complete and its list was not cut (R6.52).
const omittedOf = (side) => side?.omitted ?? 0;
const measured = (side) => side?.state === 'complete' && omittedOf(side) === 0;

function copySide(side) {
	if (!side) return null;
	return { state: side.state, items: side.items.map(({ id, count }) => ({ id, count })), ...(side.omitted ? { omitted: side.omitted } : {}), ...(side.diagnostic ? { diagnostic: side.diagnostic.slice(0, 500) } : {}) };
}

// The cells whose map does not count as "not used": not complete, cut, or with no capture entry (R6.52).
function unmeasuredOf(rows, key, maxTargets) {
	const all = rows.filter((row) => !measured(row.components[key])).map((row) => {
		const side = row.components[key];
		return { ...named(row.targetId, row.viewportId), state: side?.state ?? null, ...(omittedOf(side) ? { omitted: omittedOf(side) } : {}) };
	});
	return { unmeasured: all.slice(0, maxTargets), unmeasuredOmitted: Math.max(0, all.length - maxTargets), lowerBound: all.length > 0 };
}

export async function queryComponents(reportPath, { target, component, maxTargets = 20 } = {}) {
	if (!Number.isInteger(maxTargets) || maxTargets < 1 || maxTargets > 1000) throw new Error('maxTargets must be an integer from 1 to 1000.');
	if (component !== undefined && (typeof component !== 'string' || !COMPONENT_ID.test(component))) throw new Error('A component ID is 1 to 64 letters, digits, _ and -.');
	const path = resolve(reportPath);
	const report = adaptReport(JSON.parse(await readSidecar(dirname(path), basename(path), 16_000_000)));
	const keys = report.subject !== undefined && report.pair === undefined ? ['b'] : ['a', 'b'];
	const rows = [];
	for (const entry of report.entries) for (const row of entry.viewports) {
		if (row.components) rows.push({ targetId: entry.id, viewportId: row.id, components: row.components });
	}
	// A report without the map: the configuration key is not set (R6.50).
	if (!rows.length) return { components: null, next: NEXT };
	let scoped = rows;
	if (target !== undefined) {
		const entry = report.entries.find((item) => item.id === target);
		if (!entry) throw new Error('Unknown target.');
		scoped = rows.filter((row) => row.targetId === target);
		// With --target and no --component: the components of each viewport and side.
		if (component === undefined) {
			const result = { target: markCut(target), ...(wasCut(target) ? { targetTruncated: true } : {}),
				viewports: entry.viewports.map((row) => ({ viewportId: markCut(row.id), ...(wasCut(row.id) ? { idTruncated: true } : {}),
					...Object.fromEntries(keys.map((key) => [key, copySide(row.components?.[key])])) })),
				note: COMPONENTS_NOTE };
			// The item lists are cut first, so each viewport and side stays in the answer (R6.52). Only then the viewports.
			const items = () => result.viewports.flatMap((row) => keys.filter((key) => row[key]).map((key) => ({ owner: row[key], key: 'items', counter: 'omitted' })));
			if (!fitLists(result, items) && !fitLists(result, () => [{ owner: result, key: 'viewports', counter: 'viewportsOmitted' }])) throw new Error('The answer exceeds the query byte limit.');
			return result;
		}
	}
	const sides = {};
	if (component !== undefined) {
		// Where used: the cells whose map lists the component, on each side.
		for (const key of keys) {
			const used = [];
			const targets = new Set();
			for (const row of scoped) {
				const side = row.components[key];
				const item = side?.state === 'complete' ? side.items.find((entry) => entry.id === component) : undefined;
				if (!item) continue;
				targets.add(row.targetId);
				used.push({ ...named(row.targetId, row.viewportId), count: item.count });
			}
			sides[key] = { targets: targets.size, cells: used.length, used: used.slice(0, maxTargets), usedOmitted: Math.max(0, used.length - maxTargets), ...unmeasuredOf(scoped, key, maxTargets) };
		}
		const result = { component, ...(target !== undefined ? { target: markCut(target) } : {}), ...sides, note: COMPONENTS_NOTE };
		const lists = () => keys.flatMap((key) => [{ owner: result[key], key: 'used', counter: 'usedOmitted' }, { owner: result[key], key: 'unmeasured', counter: 'unmeasuredOmitted' }]);
		if (!fitLists(result, lists)) throw new Error('The answer exceeds the query byte limit.');
		return result;
	}
	// The listing of the report: each component ID with the number of targets that use it on each side (R6.52).
	const users = new Map();
	for (const row of scoped) for (const key of keys) {
		const side = row.components[key];
		if (side?.state !== 'complete') continue;
		for (const { id } of side.items) {
			if (!users.has(id)) users.set(id, Object.fromEntries(keys.map((name) => [name, new Set()])));
			users.get(id)[key].add(row.targetId);
		}
	}
	const ids = [...users.keys()].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
	const components = ids.slice(0, MAX_IDS).map((id) => ({ id, ...Object.fromEntries(keys.map((key) => [key, users.get(id)[key].size])) }));
	for (const key of keys) sides[key] = unmeasuredOf(scoped, key, maxTargets);
	const result = { components, componentsOmitted: ids.length - components.length, ...sides, note: COMPONENTS_NOTE };
	const lists = () => [{ owner: result, key: 'components', counter: 'componentsOmitted' }, ...keys.map((key) => ({ owner: result[key], key: 'unmeasured', counter: 'unmeasuredOmitted' }))];
	if (!fitLists(result, lists)) throw new Error('The answer exceeds the query byte limit.');
	return result;
}
