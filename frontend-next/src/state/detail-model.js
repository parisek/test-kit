// Pure model of the evidence that lives in a comparison file (R10.4, R10.30, R10.32, R10.34): Content, HTTP,
// Speed, HTML and Behavior.
// The input is the value that `comparisonDetail` (src/artifacts/schema.js) accepted. Report data is untrusted: this file
// gives plain strings and numbers, and the components write them as text nodes.
import { statusDifference } from '../../../src/artifacts/schema.js';
import { METRICS } from '../../../src/perf/core.js';
import { relativePath } from '../../../src/report/safe.js';
import { TWO_ENVIRONMENTS, WEIGHT_METRIC } from '../../../src/report/site-layers.js';
import { formatMeasure, metricLabel } from './layer-model.js';
import { ruleApplies } from '../../../src/rules/model.js';
import { isPlain } from '../../../src/report/catalog.js';
import { STATE_WORDS } from './evidence-model.js';

// The types this file shows.
export const DETAIL_TYPES = ['content', 'status', 'lighthouse', 'html', 'behavior'];
export const MAX_DETAIL_BYTES = 2 * 1024 * 1024;
const MAX_TEXT = 300;
export const cut = (value, max = MAX_TEXT) => (value.length > max ? `${value.slice(0, max)}…` : value);
const words = (value, max) => (typeof value === 'string' && value.trim() ? cut(value.trim(), max) : null);

const MAX_FACTS = 200;
const MAX_DEPTH = 20;
// Two values that differ never read the same, so an empty value says what it is, and a text that looks like another kind
// of value says that it is a text.
const LOOKS_OTHER = /^(?:true|false|no value|an empty (?:list|object|text)|-?\d[\d.eE+-]*)(?: \(text\))*$/;
const factText = (item) => (item === null ? 'no value' : item === '' ? 'an empty text' : typeof item === 'string' && LOOKS_OTHER.test(item) ? `${item} (text)` : cut(String(item), 2000));
// The recorded names stay as they are, with a mark between the levels, so two different values never give the same facts. A
// name that is not one plain word is in quotes, so it cannot look like a level or like the number of a list item.
const factName = (path) => path.map((part) => (typeof part === 'number' ? `item ${part + 1}` : /^[\w$-]+$/.test(part) ? part : JSON.stringify(part))).join(' › ');
/**
 * A recorded value as named facts, because the viewer shows no raw JSON (PRODUCT.md): `{ rows: [{ name, value }],
 * omitted }`. An item of a list has its number in the name (`list › item 1 › src`). `omitted` counts the facts after the first 200.
 */
export function factRows(value, skip = []) {
	const rows = [];
	let omitted = 0;
	const add = (path, text) => { if (rows.length < MAX_FACTS) rows.push({ name: factName(path), value: text }); else omitted += 1; };
	const walk = (item, path) => {
		if (path.length > MAX_DEPTH) add(path.slice(0, 3), 'nested too deep to show');
		else if (item !== null && typeof item === 'object') {
			const parts = Array.isArray(item) ? item.map((part, i) => [i, part]) : Object.entries(item).filter(([key]) => path.length || !skip.includes(key));
			if (!parts.length && Object.keys(item).length === 0) add(path, Array.isArray(item) ? 'an empty list' : 'an empty object');
			for (const [key, part] of parts) walk(part, [...path, key]);
		} else add(path, factText(item));
	};
	if (value !== undefined) walk(value, []);
	return { rows, omitted };
}
// The facts of a record, such as the evidence of a finding. A record without a key has nothing to show.
const recordFacts = (record, skip) => factRows(Object.keys(record).length ? record : undefined, skip);

/** Why a comparison is not a verdict, or null for a complete one. The diagnostic is a text of the report. */
const STATE_SENTENCES = {
	failed: 'This evidence is not complete.',
	missing: 'A part of this evidence is missing.',
	incompatible: 'A and B cannot be compared.',
};
export function stateNote(artifact) {
	if (artifact?.state === 'complete') return null;
	return [STATE_SENTENCES[artifact?.state] ?? 'The state of this evidence is unknown.', words(artifact?.diagnostic, 2000), 'Incomplete is not a verdict.'].filter(Boolean).join(' ');
}

/* Behavior (R10.32). */
const FAILURE_WORDS = {
	'not-visible': 'The element was not visible.',
	'not-enabled': 'The element was not enabled.',
	detached: 'The element left the page before the action ended.',
	'outside-viewport': 'The element was outside of the viewport.',
	timeout: 'The time ran out before the action ended.',
};
/** Why a step did not finish, in words (R6.78). The element names come from the page, so they are cut and shown as text. */
export function failureText(failure) {
	if (!failure) return null;
	const covering = words(failure.covering, 200);
	const cause = failure.cause === 'intercepted' ? `Another element covered the element of the step${covering ? `: ${covering}` : ''}.` : (Object.hasOwn(FAILURE_WORDS, failure.cause) ? FAILURE_WORDS[failure.cause] : null);
	const at = failure.target;
	const top = at?.top && at.inside === false ? `At the centre of the element of the step the page had ${words(at.top, 200)}.` : null;
	return [cause, top].filter(Boolean).join(' ') || null;
}
const STEP_WORDS = { complete: 'finished', failed: 'did not finish', skipped: 'skipped', incompatible: 'cannot run' };
// Facts on one line: a text that holds the mark between two facts is in quotes.
const oneLine = (fact) => { const text = fact.value.includes('; ') ? JSON.stringify(fact.value) : fact.value; return fact.name ? `${fact.name}: ${text}` : text; };
const valueText = (value) => (value === undefined || value === null ? null : cut(factRows(value).rows.map(oneLine).join('; ')) || 'No value recorded.');
function stepSide(result) {
	if (!result) return { word: 'missing', text: 'Step evidence is missing on this side.', error: null, ms: null, image: null, recorded: factRows() };
	const why = result.state === 'complete' ? null : failureText(result.failure);
	const message = words(result.error ?? result.reason, 2000);
	// Only a known cause is the reason. Without one the recorded message is, and the sentence about the page follows it (R10.32).
	const known = result.failure?.cause === 'intercepted' || Object.hasOwn(FAILURE_WORDS, result.failure?.cause);
	const [first, second] = known ? [why, message] : [message ?? 'The run recorded no reason.', why];
	return {
		word: STEP_WORDS[result.state],
		text: result.state === 'complete' ? (valueText(result.result) ?? 'No value recorded.') : first,
		// The message of the tool stays next to the sentence that explains it.
		error: second,
		ms: result.ms ?? null,
		image: relativePath(result.evidence?.screenshot),
		// The whole value, and the console, network and dataLayer events of the step, as the run recorded them.
		recorded: recordFacts({ ...(result.result === undefined || result.result === null ? {} : { result: result.result }), ...(isPlain(result.evidence) ? result.evidence : {}) }, ['screenshot']),
	};
}
export const stepTime = (ms) => (ms === null ? 'not recorded' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

// The result of one step in words. A missing side can be a step the side lacks or a file that nobody could read, so the
// word claims neither. A step skipped on both sides ran nowhere, so it is never "the same" (R7.7).
function stepWord(step, compared) {
	const sides = [step.resultA, step.resultB];
	if (!compared) return 'not compared';
	if (sides.some((side) => side?.state === 'failed')) return 'did not finish';
	if (sides.some((side) => side?.state === 'incompatible')) return 'cannot run';
	if (sides.some((side) => !side)) return sides.every((side) => !side) ? 'missing' : `missing on ${step.resultA ? 'B' : 'A'}`;
	if (sides.every((side) => side.state === 'skipped')) return 'skipped';
	// One side did not run the step, so nothing was compared (R7.7).
	if (sides.some((side) => side.state === 'skipped')) return `skipped on ${step.resultA.state === 'skipped' ? 'A' : 'B'}`;
	return step.state === 'same' ? 'same' : 'different';
}
/**
 * The step table of a comparison (R10.32): `{ open, skipped, same }`. `open` holds the steps that differ or give no
 * result, `skipped` the steps that both sides skipped, and `same` the equal ones, which the table folds. A is the reference, so its result is what B is expected
 * to give: a contract stores no other expectation. A comparison that is incompatible compares nothing, so no step of it
 * reads as "same" or "different" (R6.2, principle 1).
 */
export function stepRows(data, state) {
	const compared = state !== 'incompatible' && data.state !== 'incompatible';
	const rows = data.steps.map((step) => ({
		id: step.id,
		title: cut(step.title, 500),
		contract: step.contract ?? null,
		word: stepWord(step, compared),
		a: stepSide(step.resultA),
		b: stepSide(step.resultB),
	}));
	// A cut text can read the same on both sides, so the row says where the difference is.
	// Spaces show as recorded, but a person does not see them: a difference of only spaces says so too.
	const plain = (text) => text.replace(/\s+/g, ' ').trim();
	for (const row of rows) {
		row.alike = row.word === 'different' && row.a.text === row.b.text;
		row.spaces = row.word === 'different' && !row.alike && plain(row.a.text) === plain(row.b.text);
	}
	return { open: rows.filter((row) => !['same', 'skipped'].includes(row.word)), skipped: rows.filter((row) => row.word === 'skipped'), same: rows.filter((row) => row.word === 'same') };
}
/** The commands that open the traces. A value that reaches a shell must be a plain relative path (AGENTS.md). */
export const traceCommands = (data) => ['a', 'b'].flatMap((side) => {
	const path = relativePath(data[side === 'a' ? 'traceA' : 'traceB']);
	return path ? [{ side, text: `npx playwright show-trace ${path}` }] : [];
});

/* Content (R7.1). */
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// `gap` is the state of an artifact that is not complete, in words: then a check without a finding never reads "no finding"
// (R8.6), and a recorded finding shows next to that state.
function contentSide(side, reference, gap) {
	const total = side.findings.length + side.omitted;
	const passed = gap ?? 'no finding';
	return {
		word: reference ? 'the reference' : side.state === 'passed' ? passed : side.state === 'incomplete' ? 'incomplete' : [count(total, 'finding'), gap].filter(Boolean).join(' · '),
		incomplete: side.state === 'incomplete' || (!reference && gap !== null),
		findings: side.findings.map((finding) => ({ message: cut(finding.message, 500), severity: finding.severity, ...lineLists(finding.evidence), facts: recordFacts(finding.evidence, LINE_KEYS) })),
		omitted: side.omitted,
	};
}
const LINE_KEYS = ['sideA', 'sideB', 'onlyInA', 'onlyInB', 'onlyInACount', 'onlyInBCount'];
// The lines of `text-difference` that one side only holds. The reader of the comparison checked their shape.
function lineLists(evidence) {
	const lists = ['A', 'B'].flatMap((side) => {
		const lines = evidence[`onlyIn${side}`];
		if (!Array.isArray(lines) || !lines.length) return [];
		return [{ side, lines, omitted: Math.max(0, evidence[`onlyIn${side}Count`] - lines.length) }];
	});
	return { lists };
}
/**
 * The checks that the report selected for a content artifact and that have no outcome in the comparison (R9.10): each reads
 * as missing. Null when the index has no `scope`, because such a report makes no claim about the selection.
 */
export function missingChecks(report, artifact, data) {
	const selected = artifact?.scope?.checks;
	if (!Array.isArray(selected)) return null;
	const seen = new Set(data.checks.map((check) => check.id));
	const catalog = isPlain(report?.checks) ? report.checks : {};
	return selected.filter((id) => typeof id === 'string' && !seen.has(id)).map((id) => ({ id, title: (Object.hasOwn(catalog, id) ? words(catalog[id]?.title) : null) ?? id }));
}
/**
 * The checks of a content comparison: the ones with a finding on B first, then the incomplete ones, then the rest. `quiet`
 * marks a completed check without a finding on a side, which the view folds (R8.6). `state` is the state of the artifact.
 */
export function contentRows(data, state = 'complete') {
	const gap = state === 'complete' ? null : (STATE_WORDS[state] ?? 'state unknown');
	const rank = (check) => (check.b.state === 'failed' ? 0 : check.b.state === 'incomplete' || check.a.state === 'incomplete' ? 1 : check.a.state === 'failed' ? 2 : 3);
	return [...data.checks].sort((x, y) => rank(x) - rank(y))
		// `text-difference` compares B with A, so A has no result of its own.
		.map((check) => ({ id: check.id, title: check.title, a: contentSide(check.a, check.id === 'text-difference', gap), b: contentSide(check.b, false, gap) }))
		.map((row) => ({ ...row, quiet: [row.a, row.b].every((side) => !side.incomplete && !side.findings.length && !side.omitted) }));
}

/* HTTP (R6.13). */
const STATUS_WORDS = { statusCode: 'status code', finalPath: 'final path', redirects: 'redirect chain' };
export function statusView(data) {
	const differs = statusDifference(data.a, data.b);
	const row = (key, label, value) => ({ key, label, a: value(data.a), b: value(data.b), differs: differs.includes(key) });
	return {
		sentence: differs.length ? `A and B differ in the ${differs.map((field) => STATUS_WORDS[field]).join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : 'Status code, final path and redirect chain are equal.',
		rows: [
			row('statusCode', 'Status code', (side) => [String(side.statusCode)]),
			row('finalPath', 'Final path', (side) => [side.finalPath]),
			row('redirects', 'Redirect chain', (side) => (side.redirects.length ? side.redirects : ['no redirect'])),
			// #348: the origin is stored only when the page ends on another origin than its side.
			...(data.a.finalOrigin || data.b.finalOrigin ? [row('finalOrigin', 'Ends on another origin', (side) => [side.finalOrigin ?? 'no'])] : []),
		],
		counts: [row('requests', 'Requests', (side) => [String(side.assets.requests)]), row('failed', 'Failed requests', (side) => [String(side.assets.failed)]), row('httpErrors', 'HTTP errors', (side) => [String(side.assets.httpErrors)])],
		// R6.13: only these facts are compared.
		compared: Object.keys(STATUS_WORDS),
		errors: ['a', 'b'].filter((side) => data[side].statusCode >= 400).map((side) => side.toUpperCase()),
	};
}

/* HTML (R6.2). */
// Longer than any text that a valid rule holds (src/rules/model.js).
const MAX_RULE_TEXT = 2000;
const plainSpaces = (text) => text.replace(/\s+/g, ' ').trim();
/** One window of an HTML comparison: `raw` is the response before the evidenced rules. Null when the report has none. */
export function htmlWindow(data, raw) {
	const from = raw ? data.rawWindow : data;
	if (!from) return null;
	return {
		lines: from.lines,
		// The window starts at the first and ends at the last line that differs.
		summary: `The changed part has ${count(from.removedLines, 'line')} of A and ${count(from.addedLines, 'line')} of B`,
		omitted: from.omittedLines,
		cut: from.lines.some((line) => line.truncated),
		// A line of A and a line of B that differ only in white space look the same in the table.
		spaces: from.lines.some((line) => line.kind === 'removed' && !line.truncated && from.lines.some((other) => other.kind === 'added' && !other.truncated && other.text !== line.text && plainSpaces(other.text) === plainSpaces(line.text))),
		empty: from.changed ? 'This window shows none of the changed lines.' : 'No changed line.',
	};
}
/**
 * The rules in scope of the HTML of an item, the ones that fired first, with the number of uses that the comparison
 * records and the reason why a rule did not apply.
 */
export function ruleRows(report, targetId, artifact, data) {
	const ids = Array.isArray(artifact?.diff?.firedRuleIds) ? artifact.diff.firedRuleIds : [];
	const scope = { pairKey: report?.pair?.key, kind: report?.pair?.kind, targetId, artifact: 'html' };
	const reasons = new Map((data?.normalization?.diagnostics ?? []).map((item) => [item.id, item.reason]));
	const rows = Object.entries(isPlain(report?.rules) ? report.rules : {}).filter(([, rule]) => isPlain(rule) && ruleApplies(rule, scope)).map(([id, rule]) => {
		const reason = reasons.get(id) ?? null;
		reasons.delete(id);
		return {
			id: cut(id, 120),
			fired: ids.includes(id),
			uses: data?.normalization?.fired.find((item) => item.id === id)?.occurrences ?? null,
			reason,
			text: words(rule.text, MAX_RULE_TEXT),
			evidence: words(rule.evidence, MAX_RULE_TEXT),
		};
	});
	// A reason that names no rule in scope still shows: the comparison recorded it (principle 1).
	const others = [...reasons].map(([id, reason]) => ({ id, fired: false, uses: null, reason, text: null, evidence: null }));
	return [...rows.sort((x, y) => Number(y.fired) - Number(x.fired) || Number(Boolean(y.reason)) - Number(Boolean(x.reason))), ...others];
}

/* Speed (R6.6 to R6.10, R10.34). */
const range = (value) => (value ? { median: value.median, min: value.min, max: value.max } : null);
const SPEED_WORDS = { regression: 'worse on B', improvement: 'better on B', 'within-noise': 'within the noise' };
const signed = (metric, value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatMeasure(metric, Math.abs(value))}`;
const THROTTLING = { simulate: 'simulated throttling', devtools: 'DevTools throttling', provided: 'no added throttling' };
const settingsText = ({ settings, suspect }) => [count(settings.runs, 'measured run'), settings.warmup ? 'one warm-up run not counted' : null, settings.formFactor, THROTTLING[settings.throttlingMethod], suspect ? 'the machine was under load' : null].filter(Boolean).join(' · ');
/**
 * The speed comparison of a cell. `apart` says why A and B are not compared (R6.9, R6.10), or is null: then each metric
 * has its change against the noise, which is the wider range of the two sides. Without a comparison no metric has a change.
 */
export function speedView(data) {
	const apart = data.compatible ? null : data.reason === TWO_ENVIRONMENTS ? 'Two environments: no speed comparison.' : `No speed comparison: ${words(data.reason, 1000)}`;
	// A comparison written before 1.8 holds a budget only in the finding of a budget that failed (R9.26).
	const failed = new Map(data.findings.filter((finding) => finding.cause === 'performance-budget').map((finding) => [finding.metric, finding.budget]));
	const metrics = Object.keys(METRICS).map((metric) => {
		const [a, b] = [data.a.metrics[metric], data.b.metrics[metric]];
		const change = data.compatible ? data.metrics[metric] : null;
		return {
			measure: { metric, a: range(a), b: range(b), budget: data.budgets?.[metric] ?? failed.get(metric) ?? null },
			word: change ? SPEED_WORDS[change.state] : null,
			change: change ? `${signed(metric, change.delta)}, noise ${formatMeasure(metric, change.noiseFloor)}` : null,
			over: failed.has(metric),
			samples: [['A', a], ['B', b]].map(([side, value]) => `${side}: ${value.samples.map((sample) => formatMeasure(metric, sample)).join(', ')}`),
		};
	});
	const weight = { metric: WEIGHT_METRIC, a: range(data.facts?.a?.weight), b: range(data.facts?.b?.weight), budget: null };
	// A fact can come from fewer audits than the side has runs (R6.57): then the screen says from how many.
	const runs = (side, fact) => (fact && fact.samples < data[side].settings.runs ? `from ${fact.samples} of ${count(data[side].settings.runs, 'run')}` : null);
	// R10.21: a comparison written before 1.8 has no facts at all, which is not the same as a fact that no audit gave.
	const missing = data.facts ? ['a', 'b'].flatMap((side) => [['weight', 'Page weight'], ['lcpElement', 'LCP element']].filter(([key]) => !data.facts[side]?.[key]).map(([, name]) => `${name} of ${side.toUpperCase()}: not measured.`))
		: ['Page weight and LCP element: not in this report. A comparison with test-kit 1.8 or newer adds them (1.8 D10, R6.57).'];
	return {
		apart, metrics, missing,
		settings: ['a', 'b'].map((side) => ({ side, text: settingsText(data[side]) })),
		weight: weight.a || weight.b ? weight : null,
		weightRuns: ['a', 'b'].map((side) => [side, runs(side, data.facts?.[side]?.weight)]).filter(([, text]) => text).map(([side, text]) => `Weight of ${side.toUpperCase()}: ${text}.`),
		elements: ['a', 'b'].map((side) => ({ side, element: data.facts?.[side]?.lcpElement ?? null, runs: runs(side, data.facts?.[side]?.lcpElement) })).filter((row) => row.element),
		blocked: ['a', 'b'].map((side) => ({ side, groups: data[side].blocked ?? [], omitted: data[side].blockedOmitted ?? 0 })).filter((row) => row.groups.length || row.omitted),
	};
}
/** The links to the raw Lighthouse reports of each side. `link` gives a safe URL or null. */
export const rawReports = (artifact, link) => ['a', 'b'].flatMap((side) => (Array.isArray(artifact?.[side]?.reports) ? artifact[side].reports : []).slice(0, 20)
	.map((report, i) => ({ key: `${side}${i}`, side, name: `${side.toUpperCase()} run ${i + 1}`, file: `lighthouse-${side}-${i + 1}`, html: link(report?.html?.src), json: link(report?.json?.src) }))).filter((row) => row.html || row.json);
