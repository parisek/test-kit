// Pure model of the accessibility evidence (R10.30, R6.47, R6.48, R9.9, R4.4): the findings of the axe check grouped by rule,
// and the contrast texts of the stored result. Report and sidecar data is untrusted: the view shows every value as text.
import { findingIsExplained } from '../../../src/report/classify.js';
import { targetOf, placeOf } from './evidence-model.js';
import { checkName } from './exceptions-model.js';
import { isPlain } from '../../../src/report/catalog.js';
import { a11yAxeCheck } from '../../../src/packs/a11y/index.js';
import { readContrast } from '../../../src/packs/a11y/contrast.js';

const cut = (value, max) => (typeof value === 'string' && value ? (value.length > max ? `${value.slice(0, max)}…` : value) : null);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The accessibility findings of one cell, never those of another viewport.
const findingsOf = (report, targetId, viewportId) => report.findings.filter((row) => row.targetId === targetId && row.viewportId === viewportId && row.artifact === 'a11y');

/**
 * The findings of a cell, one group for each axe rule: `rules` (a violation), `review` (axe could not decide, or it did
 * not check a part) and `gap` (axe did not run, with the reason), each in report order. `check` names a check other than axe.
 * An element has its selector and its HTML. `elements` is the count that axe reports, which can be more than the report keeps.
 */
export function a11yRules(report, targetId, viewportId) {
	const groups = new Map();
	// A target that a named oracle judges has the class oracle, never explained or unexplained (R11.6).
	const oracle = targetOf(report, targetId)?.judge === 'oracle';
	for (const finding of findingsOf(report, targetId, viewportId)) {
		const evidence = isPlain(finding.evidence) ? finding.evidence : {};
		const rule = cut(evidence.ruleId, 100);
		const review = evidence.needsReview === true || evidence.truncated === true;
		const gap = ['incomplete', 'unknown'].includes(evidence.state);
		// A finding without a rule stands alone: a frame that axe did not enter, or a list that was cut. So does each finding of
		// a check of the project: its message, title and place are its own.
		const axe = finding.checkId === a11yAxeCheck.id;
		const key = rule === null || !axe ? groups.size : `${gap ? 'gap' : review} ${finding.checkId} ${rule}`;
		if (!groups.has(key)) {
			groups.set(key, { key: String(key), check: axe || typeof finding.checkId !== 'string' ? null : cut(checkName(report, finding.checkId), 200), section: gap ? 'gap' : review ? 'review' : 'rules', reason: gap ? cut(evidence.reason, 500) : null, rule, message: cut(finding.message, 500) ?? cut(finding.title, 500) ?? 'The check gives no message.', impact: cut(evidence.impact, 20), help: cut(evidence.helpUrl, 500),
				elements: Number.isSafeInteger(evidence.nodeCount) && evidence.nodeCount >= 0 ? evidence.nodeCount : null, nodes: [], place: null, findings: 0, explained: 0 });
		}
		const group = groups.get(key);
		group.findings += 1;
		const explained = findingIsExplained(report, finding);
		if (explained) group.explained += 1;
		for (const node of Array.isArray(evidence.nodes) ? evidence.nodes : [evidence]) {
			const selector = cut(node?.selector, 300);
			const html = cut(node?.html, 300);
			if (selector || html) group.nodes.push({ selector, html, explained });
		}
		// The place that the finding records, unless an element of the list already names it.
		const at = cut(finding.location?.selector, 300);
		if (at === null || !group.nodes.some((node) => node.selector === at)) group.place ??= placeOf(finding.location);
	}
	const all = [...groups.values()].map((group) => ({
		...group,
		facts: [group.impact ? `impact ${group.impact}` : null, group.elements === null ? null : count(group.elements, 'element', 'elements')].filter(Boolean).join(' · '),
		// Only a rule with both classes names the class of each element.
		mixed: !oracle && group.explained > 0 && group.explained < group.findings,
		status: oracle ? 'oracle' : group.explained === group.findings ? 'explained' : 'unexplained',
		word: oracle ? 'oracle' : group.explained === group.findings ? 'explained · allowlist entry' : group.explained ? `${group.findings - group.explained} unexplained, ${group.explained} explained` : 'unexplained',
	}));
	const of = (section) => all.filter((group) => group.section === section);
	return { rules: of('rules'), review: of('review'), gap: of('gap') };
}

/**
 * The contrast texts of the stored result (R6.48), or null when the result holds none. `below` lists the violations, lowest
 * ratio first, `undecided` the texts that axe could not decide or that have no computed ratio: they are never a pass (R10.81).
 */
export function contrastView(value) {
	const contrast = isPlain(value) && value.status === 'complete' ? readContrast(value.contrast) : null;
	if (!contrast) return null;
	const undecided = contrast.nodes.filter((node) => node.result === 'incomplete' || node.ratio === null);
	const below = contrast.nodes.filter((node) => node.result === 'violation' && node.ratio !== null);
	const passed = contrast.nodes.length - undecided.length - below.length;
	return {
		below, undecided, omitted: contrast.omitted,
		sentence: contrast.nodes.length === 0 ? 'The result lists no text.' : [
			`${count(below.length, 'text', 'texts')} below the limit`,
			undecided.length ? `${undecided.length} undecided or without a ratio` : null,
			`${passed} at or above the limit`,
		].filter(Boolean).join(', ') + '.',
	};
}
/** The facts of one text next to the ratio scale. */
export const contrastText = (node) => [
	node.ratio === null ? 'ratio not computed' : `ratio ${node.ratio}:1`,
	node.expected === null ? 'limit not recorded' : `limit ${node.expected}:1`,
	`${node.foreground ?? 'unknown color'} on ${node.background ?? 'unknown color'}`,
	node.fontSizePx === null ? null : `${node.fontSizePx} px${node.fontWeight ? ` ${node.fontWeight}` : ''}`,
].filter(Boolean).join(' · ');
