// Pure model of the Design tab (R10.35, R6.15, R9.14, R4.4): the parts and the differences of a layout comparison in words.
// The input is the value that `validateLayoutComparison` accepted and the findings of the report. Report data is untrusted:
// the view shows every value as text.
import { LENGTH } from '../../../src/layout/compare.js';
import { findingIsExplained, findingsFor } from '../../../src/report/classify.js';
import { targetOf } from './evidence-model.js';

const SIDES = ['top', 'right', 'bottom', 'left'];
const NAMES = {
	part: 'part', count: 'number of elements', 'box.width': 'width', 'box.height': 'height',
	'layout.display': 'display', 'layout.direction': 'flex direction', 'layout.wrap': 'flex wrap', 'layout.justify': 'justify', 'layout.align': 'align', 'layout.gap': 'gap',
	'type.family': 'font family', 'type.size': 'font size', 'type.weight': 'font weight', 'type.lineHeight': 'line height', 'type.letterSpacing': 'letter spacing',
	'paint.color': 'text color', 'paint.background': 'background color', 'paint.borderWidth': 'border width', 'paint.borderColor': 'border color', 'paint.radius': 'corner radius',
};
/** The name of a property in words. An unknown property keeps its recorded name. */
export function propertyName(property) {
	const padding = /^layout\.padding\[([0-3])\]$/.exec(property);
	return padding ? `padding ${SIDES[padding[1]]}` : Object.hasOwn(NAMES, property) ? NAMES[property] : property;
}
const valueText = (property, value, token) => `${value === null ? 'none' : LENGTH.has(property) && typeof value === 'number' ? `${value} px` : value === '' ? 'an empty text' : String(value)}${token ? ` (${token})` : ''}`;

const PART_WORDS = { differs: 'differs', missing: 'missing on a side', match: 'match' };
const PART_ORDER = ['differs', 'missing', 'match'];
const key = (row) => JSON.stringify([row.part, row.property]);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The parts and the differences of one cell: `{ sentence, parts, rows, omitted }`. A difference has the class of its finding
 * (R9.14); the report holds at most 100 findings of a cell, so a difference can have none, and the row says so.
 */
export function partsView(data, report, targetId, viewportId) {
	const oracle = targetOf(report, targetId)?.judge === 'oracle';
	const findings = new Map();
	for (const finding of findingsFor(report, targetId, { viewportId, artifact: 'layout' })) if (!findings.has(key(finding))) findings.set(key(finding), finding);
	const rows = data.differences.map((item) => {
		const finding = findings.get(key(item));
		const status = !finding ? 'none' : oracle ? 'oracle' : findingIsExplained(report, finding) ? 'explained' : 'unexplained';
		return { part: item.part, property: propertyName(item.property), a: valueText(item.property, item.a, item.tokenA), b: valueText(item.property, item.b, item.tokenB), status, word: finding ? status : 'no finding in the report' };
	});
	const { parts: total, match, differs, missing } = data.counts;
	return {
		sentence: total === 0 ? 'The comparison holds no part.' : `${count(total, 'part', 'parts')}: ${[[differs, 'differ'], [missing, 'missing on a side'], [match, 'match']].filter(([n]) => n).map(([n, word]) => `${n} ${n === 1 && word === 'differ' ? 'differs' : word}`).join(', ')}.`,
		parts: data.parts.map((part) => ({ id: part.id, state: part.state, word: PART_WORDS[part.state] })).sort((x, y) => PART_ORDER.indexOf(x.state) - PART_ORDER.indexOf(y.state)),
		rows, omitted: data.differencesOmitted,
	};
}
