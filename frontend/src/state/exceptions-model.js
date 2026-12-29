// Pure model of the Exceptions screen (R10.44, R4.4, #576): one row for each check with an unexplained result, in the
// order of R10.44, the places where a check fails, the facts that differ (R9.24) and the near misses (R9.26). The cells,
// the facts and the near misses come from src/report/, which `query --exceptions` and `query --near` use too (R11.6).
// Report and sidecar data is untrusted: the view shows every value as text.
import { findingIsExplained } from '../../../src/report/classify.js';
import { CHECKLESS, countCells, exceptionCells } from '../../../src/report/exceptions.js';
import { MAX_NEAR_ITEMS, NEAR_ARTIFACT, NEAR_KINDS } from '../../../src/report/near.js';
import { LENGTH } from '../../../src/layout/compare.js';
import { findingsOmitted, omittedText, runItems, typeLabel } from './decide-model.js';
import { formatMeasure, metricLabel } from './layer-model.js';
import { formatRatio } from './runs-model.js';
import { titleOf } from './title.js';

// R10.44 rule 8: the `steps` fact of one check reads at most 200 files.
export const MAX_STEP_FILES = 200;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const scopeKey = (targetId, viewportId, artifact) => JSON.stringify([targetId, viewportId ?? null, artifact ?? null]);
export const itemKey = (item) => scopeKey(item.targetId, item.viewportId, item.artifact);
// R8.11: a finding without a `checkId` belongs to the check with the name of its artifact.
export const checkOf = (finding) => finding.checkId ?? finding.artifact;

export function checkName(report, check) {
	const title = Object.hasOwn(report.checks ?? {}, check) ? report.checks[check].title : null;
	if (typeof title === 'string' && title !== '') return title;
	return typeLabel(check);
}

// R10.44 rule 5: what the delta says of the scope of a cell. Null: no known change.
const KNOWN = ['new', 'changed', 'open'];
function deltaScopes(delta) {
	if (delta?.state !== 'complete') return null;
	return new Map((delta.items ?? []).filter((item) => KNOWN.includes(item?.status)).map((item) => [scopeKey(item.targetId, item.viewportId, item.artifact), item.status]));
}

// The part of the cells in which a check fails, in words: `row` holds `counts` of `countCells`.
export function sentence(row) {
	const { failing, matching } = row.counts;
	if (failing && matching) return `Fails in ${failing} of ${failing + matching} cells that fail or match`;
	return failing ? `Fails in ${count(failing, 'cell', 'cells')}. Nothing to compare: no cell matches` : 'Nothing to compare: no measured cell fails';
}

// R10.44 rule 2: the unexplained findings of items to decide that are in no failing cell of the check, whatever the reason.
// `open` is a list of { item, finding }. By item and finding: a finding without a viewport belongs to each viewport, and one
// of them can be not measured.
function outsideCells(cells, open) {
	const covered = new Map();
	for (const cell of cells) if (cell.group === 'failing') for (const finding of cell.open) {
		if (!covered.has(finding)) covered.set(finding, new Set());
		covered.get(finding).add(scopeKey(cell.entry.id, cell.viewportId, finding.artifact));
	}
	return open.filter(({ item, finding }) => !covered.get(finding)?.has(itemKey(item)));
}
const countOutside = (loose) => new Set(loose.map(({ finding }) => finding)).size;
/** The number of these findings for one check, as the row of Exceptions counts them. `toDecide` is a list of `runItems`. */
export const outsideOf = (report, toDecide, check, cells) => countOutside(outsideCells(cells, toDecide.flatMap((item) => item.findings
	.filter((finding) => checkOf(finding) === check && !findingIsExplained(report, finding)).map((finding) => ({ item, finding })))));

/**
 * The rows of the page (R10.44, rules 1 to 5 and 9). A row is { check, name, counts, cells, places, outside, new, changed,
 * unknown, share }. A place is { item, findings, outside, status }: a scope with its unexplained findings of the check;
 * `outside` marks a finding that is in no failing cell. `folded` counts the explained checks without a row.
 */
export function exceptionRows(report) {
	const items = runItems(report);
	const byScope = new Map(items.toDecide.map((item) => [itemKey(item), item]));
	const known = deltaScopes(report.delta);
	const isOpen = (finding) => !findingIsExplained(report, finding);
	const catalog = [...CHECKLESS, ...Object.keys(report.checks ?? {})];
	const checks = [...new Set([...catalog, ...items.toDecide.flatMap((item) => item.findings.filter(isOpen).map(checkOf))])];
	// Rule 3: also the explained findings of an item that is still to decide.
	const rows = [], explained = new Set([...items.explained.flatMap((item) => item.findings), ...items.toDecide.flatMap((item) => item.findings.filter((finding) => !isOpen(finding)))].map(checkOf));
	const byCheck = new Map(checks.map((check) => [check, []]));
	for (const item of items.toDecide) for (const finding of item.findings) if (isOpen(finding)) byCheck.get(checkOf(finding)).push({ item, finding });
	for (const [order, check] of checks.entries()) {
		const cells = exceptionCells(report, check);
		const counts = countCells(cells);
		if (counts.explained) explained.add(check);
		const failing = cells.filter((cell) => cell.group === 'failing');
		const places = [];
		const fresh = { new: 0, changed: 0, unknown: 0 };
		for (const cell of failing) {
			const statuses = [];
			for (const artifact of new Set(cell.open.map((finding) => finding.artifact))) {
				const key = scopeKey(cell.entry.id, cell.viewportId, artifact);
				const status = known?.get(key) ?? null;
				statuses.push(status);
				places.push({ outside: false, status, findings: cell.open.filter((finding) => finding.artifact === artifact),
					item: byScope.get(key) ?? { targetId: cell.entry.id, title: titleOf(cell.entry), viewportId: cell.viewportId, artifact, state: 'complete', findings: cell.open } });
			}
			const word = ['new', 'changed'].find((status) => statuses.includes(status)) ?? (statuses.includes(null) ? 'unknown' : null);
			if (word) fresh[word] += 1;
		}
		// Rule 2: an unexplained finding of an item to decide that is in no failing cell, whatever the reason.
		const loose = outsideCells(cells, byCheck.get(check));
		for (const { item, finding } of loose) {
			const last = places.at(-1);
			if (last?.outside && last.item === item) last.findings.push(finding);
			else places.push({ outside: true, status: null, findings: [finding], item });
		}
		if (!places.length) continue;
		const row = { check, order, name: checkName(report, check), counts, cells, places, outside: countOutside(loose), ...fresh };
		rows.push({ ...row, comparable: counts.failing > 0 && counts.matching > 0, sentence: sentence(row) });
	}
	const newness = (row) => (row.new ? 0 : row.changed ? 1 : 2);
	// Shares compare as integers: failing / (failing + matching) of the one row against the other.
	const total = (row) => row.counts.failing + row.counts.matching;
	rows.sort((x, y) => Number(y.comparable) - Number(x.comparable)
		|| (x.comparable ? x.counts.failing * total(y) - y.counts.failing * total(x) : 0)
		|| newness(x) - newness(y) || y.counts.failing - x.counts.failing || x.order - y.order);
	const shown = new Set(rows.map((row) => row.check));
	return { rows, toDecide: items.toDecide.length, notMeasured: items.notMeasured.length, folded: [...explained].filter((check) => !shown.has(check)).length };
}

// The counts of a row, each with the verdict of its color (DESIGN.md "Color"). `matching` and `unmeasured` are included, so
// a small share never reads as "all measured".
const part = (status, value, words) => ({ status, value, text: `${value} ${words}` });
export const countParts = ({ counts, outside }) => [part('unexplained', counts.failing, 'failing'), part('explained', counts.explained, 'explained'),
	part('match', counts.matching, 'matching'), part('incomplete', counts.unmeasured, 'unmeasured'),
	...(outside ? [part('unexplained', outside, 'unexplained outside the measured cells')] : [])];

// Rule 5: null when the report holds no complete delta, or when no cell of the row fails.
export function changeText(delta, row) {
	if (delta?.state !== 'complete' || !row.counts.failing) return null;
	const parts = [row.new ? `${row.new} new` : null, row.changed ? `${row.changed} changed` : null, row.unknown ? `${row.unknown} with no known change` : null].filter(Boolean);
	return parts.length ? parts.join(' · ') : 'still open: no cell is new or changed';
}

export function newnessNote(delta) {
	if (!delta) return { state: 'none', text: null };
	if (delta.state !== 'complete') return { state: 'incompatible', text: typeof delta.diagnostic === 'string' ? delta.diagnostic : 'the two reports do not compare.' };
	return { state: 'complete', text: null };
}

const MAX_MESSAGES = 3;
const STATE_TEXT = { failed: 'capture failed', missing: 'missing', incompatible: 'not comparable', complete: 'not measured as a cell of this check' };
const STATUS_TEXT = { new: 'new', changed: 'changed', open: 'still open' };
/** The words of a place: its findings, the state of its artifact (rule 2) or its change, and the findings of other checks (rule 6). */
export function placeView(report, row, place) {
	const { item, findings } = place;
	const others = (item.findings ?? []).filter((finding) => checkOf(finding) !== row.check);
	// The query and Finished run count every finding of the check, so the place names its explained ones too.
	const settled = (item.findings ?? []).filter((finding) => checkOf(finding) === row.check && findingIsExplained(report, finding)).length;
	const open = others.filter((finding) => !findingIsExplained(report, finding)).length;
	const messages = [...new Set(findings.map((finding) => finding.message ?? finding.title).filter((text) => typeof text === 'string' && text.trim() !== '').map((text) => text.slice(0, 500)))];
	const more = messages.length - MAX_MESSAGES;
	return {
		messages: messages.slice(0, MAX_MESSAGES),
		more: more > 0 ? `${count(more, 'more message', 'more messages')} of this check that the row does not show.` : null,
		findings: [settled ? `${findings.length} unexplained and ${count(settled, 'explained finding', 'explained findings')} of this check` : count(findings.length, 'finding', 'findings'), omittedText(findingsOmitted(report.entries.find((entry) => entry.id === item.targetId), item.viewportId, item.artifact))].filter(Boolean).join(', '),
		note: place.outside ? `outside the measured cells: ${STATE_TEXT[item.state] ?? 'not measured'}` : place.status ? STATUS_TEXT[place.status] : report.delta?.state === 'complete' ? 'no known change' : null,
		others: others.length ? `This item also holds findings of other checks: ${[open ? `${open} unexplained` : null, others.length - open ? `${others.length - open} explained` : null].filter(Boolean).join(', ')}. The decision is for the whole item. A record action that covers only a part of its unexplained findings says so.` : null,
	};
}

const FACT_LABEL = { viewportId: 'Viewport', viewportWidth: 'Viewport width', kind: 'Kind', group: 'Group', pathPrefix: 'Path', availabilityB: 'Compared side answers', components: 'Component on the page', steps: 'Behavior step' };
/**
 * The facts of `exceptionFacts` in words (R9.24). A cell that does not hold a fact counts under "not recorded". The `steps`
 * of a cell are null only when nobody read its file (R10.44 rule 8), so that value is "not read".
 */
export function factsView({ facts, hidden, empty }, counts, { stepsUnread = 0 } = {}) {
	const labels = (names) => (names.length ? names.map((name) => FACT_LABEL[name]).join(', ') : null);
	const valueText = (name, value) => (value === null ? (name === 'steps' ? 'not read' : 'not recorded') : name === 'viewportWidth' ? `${value} px` : String(value));
	return {
		facts: facts.map((fact) => ({
			name: fact.name, label: FACT_LABEL[fact.name],
			values: fact.values.map((item) => ({ text: valueText(fact.name, item.value), recorded: item.value !== null, 
				counts: [part('unexplained', item.failing, `of ${counts.failing} failing`), part('match', item.matching, `of ${counts.matching} matching`)] })),
			omitted: fact.valuesOmitted ? `${count(fact.valuesOmitted, 'more value is', 'more values are')} not listed.` : null,
		})),
		same: labels(hidden.filter((name) => !empty.includes(name))),
		// A fact that no compared cell holds says nothing about the two groups (principle 1).
		// The notice of the unread files says it for the steps.
		empty: labels(empty.filter((name) => name !== 'steps' || !stepsUnread)),
	};
}

// Counts the files of one read and stops at the limit, as the bound of the bytes does (`budget.over`).
export function limitFiles(read, max) {
	let files = 0;
	return (src, options) => {
		if (files >= max) {
			options.budget.over = true;
			return Promise.reject(new Error('bound'));
		}
		files += 1;
		return read(src, options);
	};
}

const NEAR_LABEL = { speed: 'Speed budget', layout: 'Design tolerance', contrast: 'Contrast limit', pixel: 'Noise floor', standing: 'Standing known difference' };
const NEAR_NEXT = {
	speed: 'Run diff again: a lighthouse comparison of 1.8 or later records the budgets.',
	contrast: 'Run capture --packs with the a11y pack to record contrast.',
};
const number = (value) => String(Math.round(value * 1000) / 1000);
const percent = (share) => `${Math.round(share * 1000) / 10}%`;
function nearText(item) {
	const unit = (value) => {
		if (item.kind === 'speed') return formatMeasure(item.subject, value);
		if (item.kind === 'contrast') return `${number(value)}:1`;
		if (item.kind === 'pixel' || (item.kind === 'standing' && item.measure === 'ratio')) return formatRatio(value);
		if (item.kind === 'standing') return `${number(value)} px`;
		return [...LENGTH].some((property) => item.subject.endsWith(`.${property}`)) ? `${number(value)} px` : number(value);
	};
	const word = { speed: 'median', layout: 'difference', contrast: 'ratio', pixel: 'pixel difference', standing: item.measure === 'ratio' ? 'pixel difference' : 'size difference' }[item.kind];
	return `${word} ${unit(item.value)}, limit ${unit(item.limit)}, margin ${percent(item.share)} of the limit${item.rangeCrosses ? '. The largest sample is over the limit' : ''}`;
}
/**
 * The result of `nearMisses` in words (R10.44, rule 7). `served` false: nothing serves the a11y sidecars here (R10.81), so
 * the page asked for none. The list has the default limit of `query --near` (R9.27) and says how many items it leaves out.
 */
export function nearView(report, result, { served = true } = {}) {
	const targetTitle = (id) => titleOf(report.entries.find((entry) => entry.id === id)) || id;
	const omitted = result.items.length - MAX_NEAR_ITEMS;
	return {
		items: result.items.slice(0, MAX_NEAR_ITEMS).map((item) => ({
			kind: NEAR_LABEL[item.kind], title: targetTitle(item.targetId), targetId: item.targetId, viewportId: item.viewportId, artifact: NEAR_ARTIFACT[item.kind],
			subject: item.subject === null ? null : item.kind === 'speed' ? metricLabel(item.subject) : item.subject, text: nearText(item),
		})),
		itemsOmitted: omitted > 0 ? `${count(omitted, 'more near miss is', 'more near misses are')} not listed: the list holds the ${MAX_NEAR_ITEMS} with the smallest margin.` : null,
		kinds: NEAR_KINDS.map((kind) => {
			const state = result.states[kind], unmeasured = result.unmeasured[kind];
			const noneRead = kind === 'contrast' && state.unread > 0 && state.state === 'none';
			const notServed = noneRead && !served;
			return {
				kind, label: NEAR_LABEL[kind], state: state.state,
				text: [
					notServed ? 'the contrast data is not served in this view; open the store viewer' : state.state === 'measured' ? (state.items ? `${state.items} near` : 'none near')
						: `${state.state === 'none' ? 'none' : 'not recorded'}: ${state.reason}`,
					state.unread && !notServed ? `${count(state.unread, 'cell', 'cells')} not read` : null,
					// A published history has an index.json as the store viewer has, so there the text names both reasons (R10.81).
					noneRead && served ? 'a published history does not serve the contrast data; open the store viewer' : null,
					unmeasured ? `${count(unmeasured, 'cell', 'cells')} not measured` : null,
					state.aliasesUnread ? `${count(state.aliasesUnread, 'cell', 'cells')} without token aliases, so a match by alias can be listed` : null,
					state.nodesOmitted ? `${count(state.nodesOmitted, 'node', 'nodes')} not in the data, so the list can be short` : null,
				].filter(Boolean).join(' · '),
				next: state.state === 'not-recorded' ? NEAR_NEXT[kind] ?? null : null,
			};
		}),
		cellsOmitted: result.cellsOmitted ? `The list can be short: each kind reads at most 50 cells, and all kinds together at most 64 MiB. Left out, with a cell counted once for each kind: ${result.cellsOmitted}.` : null,
	};
}
