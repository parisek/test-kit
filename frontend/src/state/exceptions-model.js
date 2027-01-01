// Pure model of where a check fails and of the facts of a run (R10.44, R4.4): the parts of the cells in which a check fails,
// the facts that differ (R9.24) and the near misses (R9.26). The cells,
// the facts and the near misses come from src/report/, which `query --exceptions` and `query --near` use too (R11.6).
// Report and sidecar data is untrusted: the view shows every value as text.
import { findingIsExplained } from '../../../src/report/classify.js';
import { MAX_NEAR_ITEMS, NEAR_ARTIFACT, NEAR_KINDS } from '../../../src/report/near.js';
import { LENGTH } from '../../../src/layout/compare.js';
import { typeLabel } from './decide-model.js';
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
/** The same findings, each with its item: R10.44 rule 6 lists them. */
const looseOf = (report, toDecide, check, cells) => outsideCells(cells, toDecide.flatMap((item) => item.findings
	.filter((finding) => checkOf(finding) === check && !findingIsExplained(report, finding)).map((finding) => ({ item, finding }))));
const countOutside = (loose) => new Set(loose.map(({ finding }) => finding)).size;
/** The number of these findings for one check, as the row of Exceptions counts them. `toDecide` is a list of `runItems`. */
export const outsideOf = (report, toDecide, check, cells) => countOutside(looseOf(report, toDecide, check, cells));

const STATE_TEXT = { failed: 'capture failed', missing: 'missing', incompatible: 'not comparable', complete: 'not measured as a cell of this check' };
/** One row for each unexplained finding outside the measured cells (R10.44 rule 6): its place, its words and the state of its artifact. */
export const outsideRows = (report, toDecide, check, cells) => looseOf(report, toDecide, check, cells).map(({ item, finding }) => ({ item, finding, state: STATE_TEXT[item.state] ?? 'not measured',
	message: [finding.message, finding.title].find((text) => typeof text === 'string' && text.trim() !== '')?.slice(0, 500) ?? null }));

// R10.44 rule 5: what the delta says of the scope of a cell. A scope that is not in the map has no known change.
const KNOWN = ['new', 'changed', 'open'];
/** The failing cells that are new, changed, or without a known change. Zeros without a complete delta. */
export function freshCells(delta, cells) {
	const fresh = { new: 0, changed: 0, unknown: 0 };
	if (delta?.state !== 'complete') return fresh;
	const known = new Map((delta.items ?? []).filter((item) => KNOWN.includes(item?.status)).map((item) => [itemKey(item), item.status]));
	for (const cell of cells) {
		if (cell.group !== 'failing') continue;
		const statuses = [...new Set(cell.open.map((finding) => finding.artifact))].map((artifact) => known.get(scopeKey(cell.entry.id, cell.viewportId, artifact)) ?? null);
		const word = ['new', 'changed'].find((status) => statuses.includes(status)) ?? (statuses.includes(null) ? 'unknown' : null);
		if (word) fresh[word] += 1;
	}
	return fresh;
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
