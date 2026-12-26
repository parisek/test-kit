// Pure model of the Design tab (R10.35, R6.15, R9.14, R4.4): the parts and the differences of a layout comparison in words.
// The input is the value that `validateLayoutComparison` accepted and the findings of the report. Report data is untrusted:
// the view shows every value as text.
import { DECISIONS, decisionKey } from '../../../src/decisions/model.js';
import { LENGTH } from '../../../src/layout/compare.js';
import { isPlain } from '../../../src/report/catalog.js';
import { findingIsExplained, findingsFor } from '../../../src/report/classify.js';
import { checkRow, targetOf } from './evidence-model.js';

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

const PART_WORDS = { differs: 'differs', missing: 'missing', match: 'match' };
const PART_ORDER = ['differs', 'missing', 'match'];
// R9.14: `implement` labels a difference and never explains it. A stale decision was made for another design value.
const labelText = ({ decision, status }) => `${status === 'stale' ? 'stale decision' : 'decision'}: ${decision}`;
const decisionText = (finding) => (isPlain(finding.decision) && DECISIONS.includes(finding.decision.decision) ? labelText(finding.decision) : null);
/** The findings of the layout parts as rows with their class and their decision, for a list without the table. */
export const partRows = (report, findings) => findings.map((finding, i) => {
	const row = checkRow(report, finding, i);
	const decided = decisionText(finding);
	return decided ? { ...row, word: `${row.word} · ${decided}` } : row;
});
const key = (row) => JSON.stringify([row.part, row.property]);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The parts and the differences of one cell: `{ sentence, parts, rows, others, omitted }`. A difference has the class of its
 * findings (R9.14), and one that is not explained decides. The report holds at most 100 findings of a cell, so a difference
 * can have none, and the row says so. `others` holds the findings that name no listed difference, so none disappears.
 */
export function partsView(data, report, targetId, viewportId) {
	const oracle = targetOf(report, targetId)?.judge === 'oracle';
	const findings = new Map();
	for (const finding of findingsFor(report, targetId, { viewportId, artifact: 'layout' })) {
		const id = key(finding);
		if (findings.has(id)) findings.get(id).push(finding);
		else findings.set(id, [finding]);
	}
	// The producer also decides the differences past the limit of the findings. Their entry is in the copy of the report: the
	// active one first, else a stale one, as `query` reads it (R9.14, R11.9).
	const entries = new Map();
	for (const status of ['stale', 'active']) for (const entry of (Array.isArray(report.decisions) ? report.decisions : []).filter((row) => isPlain(row) && row.status === status && DECISIONS.includes(row.decision)).reverse()) entries.set(decisionKey(entry), entry);
	const rows = data.differences.map((item) => {
		const own = findings.get(key(item)) ?? [];
		const status = !own.length ? 'none' : oracle ? 'oracle' : own.every((finding) => findingIsExplained(report, finding)) ? 'explained' : 'unexplained';
		const entry = entries.get(decisionKey({ targetId, viewportId, part: item.part, property: item.property }));
		const decided = own.map(decisionText).find(Boolean) ?? (entry ? labelText(entry) : null);
		return { part: item.part, property: propertyName(item.property), a: valueText(item.property, item.a, item.tokenA), b: valueText(item.property, item.b, item.tokenB), status, word: `${own.length ? status : 'no finding in the report'}${decided ? ` · ${decided}` : ''}` };
	});
	const listed = new Set(data.differences.map(key));
	const others = partRows(report, [...findings].filter(([id]) => !listed.has(id)).flatMap(([, own]) => own));
	const { parts: total, match, differs, missing } = data.counts;
	return {
		sentence: total === 0 ? 'The comparison holds no part.' : `${count(total, 'part', 'parts')}: ${[[differs, 'differ'], [missing, 'missing'], [match, 'match']].filter(([n]) => n).map(([n, word]) => `${n} ${n === 1 && word === 'differ' ? 'differs' : word}`).join(', ')}.`,
		parts: data.parts.map((part) => ({ id: part.id, state: part.state, word: PART_WORDS[part.state] })).sort((x, y) => PART_ORDER.indexOf(x.state) - PART_ORDER.indexOf(y.state)),
		rows, others, omitted: data.differencesOmitted,
		decisionsOmitted: Number.isSafeInteger(report.meta?.decisionsOmitted) && report.meta.decisionsOmitted > 0 ? report.meta.decisionsOmitted : 0,
	};
}
