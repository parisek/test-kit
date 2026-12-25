// The site layers (R10.80 to R10.86, R11.33, #579): one fact over all pages of a report, by page and by cause.
// Pure: no DOM, no file system (R4.4). `query --layer` and the 2.0 viewer use these functions
// (R10.80, R11.6). The report and its sidecars are untrusted: a check ID, a metric, an origin and a sidecar value pass
// their own reader before they enter a result.
import { artifactClass, artifactState, findingsFor, WORST_FIRST } from './classify.js';
import { LAYER_ARTIFACTS, PROJECT_TARGET } from './catalog.js';
import { isOrigin } from '../layers/text.js';
import { readContrast } from '../packs/a11y/contrast.js';
import { validatePerformanceComparison } from '../perf/schema.js';
import { METRICS } from '../perf/core.js';

export const LAYER_IDS = Object.freeze(['contrast', 'speed', 'readability', 'health']);
// R6.53: the checks of the group `machine-readability`, in their order. A test compares this list with `src/checks`.
export const READABILITY_CHECKS = Object.freeze(['meta-description', 'canonical', 'robots-noindex', 'json-ld', 'landmarks', 'button-link', 'control-label', 'text-without-js']);
// R10.80: what turns a layer on, for a report that did not select it.
export const TURN_ON = Object.freeze({
	contrast: 'Not selected in this run. Run capture --packs with the a11y pack (R13.51) to record contrast.',
	speed: 'Not selected in this run: perf. Run perf for both sides, then diff.',
	readability: 'Not selected in this run: --checks machine-readability.',
	health: `Not selected in this run: --artifacts ${[...LAYER_ARTIFACTS, 'site-files'].join(',')}.`,
});
// R10.81, R10.82: the bounds of the sidecars of one view.
export const MAX_LAYER_SIDECARS = 200;
export const MAX_LAYER_BYTES = 64 * 1024 * 1024;
export const MAX_LAYER_SIDECAR_BYTES = 2 * 1024 * 1024;
export const WEIGHT_METRIC = 'total-byte-weight';
// The reason that `comparePerformance` stores for a pair of two environments (R6.10). A test compares the two.
export const TWO_ENVIRONMENTS = 'Different environments must not be compared for speed.';
const HEALTH_ARTIFACTS = [...LAYER_ARTIFACTS, 'site-files'];
// R8.7, and `not-read` for a cell whose sidecar was not read (R10.85).
const STATE_ORDER = ['failed', 'incompatible', 'missing', 'not-read'];

const rank = (value) => WORST_FIRST.indexOf(value ?? 'unclassified');
const worstClass = (values) => values.reduce((best, item) => (rank(item) < rank(best) ? item : best));
const worstState = (values) => STATE_ORDER.find((state) => values.includes(state)) ?? 'complete';
const keyOf = (targetId, viewportId) => JSON.stringify([targetId, viewportId]);
const low = (a, b) => (a === null ? b : b === null ? a : Math.min(a, b));
const pagesOf = (report) => report.entries.filter((entry) => entry.kind === 'page');
const everyArtifact = (report) => report.entries.flatMap((entry) => [entry.artifacts, ...entry.viewports.map((row) => row.artifacts)]).flatMap((artifacts) => Object.keys(artifacts ?? {}));

// R10.84, R10.85: the artifacts or the checks of a layer that the run did not select.
function notSelectedOf(report, id) {
	if (id === 'readability') return READABILITY_CHECKS.filter((check) => !Object.hasOwn(report.checks ?? {}, check));
	const indexed = new Set(everyArtifact(report));
	return ({ contrast: ['a11y'], speed: ['lighthouse'], health: HEALTH_ARTIFACTS })[id].filter((kind) => !indexed.has(kind));
}
const partsOf = { contrast: 1, speed: 1, readability: READABILITY_CHECKS.length, health: HEALTH_ARTIFACTS.length };
export const layerSelected = (report, id) => notSelectedOf(report, id).length < partsOf[id];

// The sidecar of a cell: the `a11y` evidence of run B, or the `lighthouse` comparison. Null when the cell names none.
function sidecarPath(id, row) {
	const src = id === 'contrast' ? row.artifacts?.a11y?.evidence?.src : id === 'speed' ? row.artifacts?.lighthouse?.diff?.src : null;
	return typeof src === 'string' ? src : null;
}

// R10.81, R10.82: reads the sidecars of the layer in report order, at most 200 and 64 MiB in all.
// `read(src, { maxBytes, budget })` resolves to the parsed JSON, adds the size of the file to `budget.read`, and rejects
// for a file that fails its rules; a file that would pass `budget.max` sets `budget.over`, and the reading stops there.
// The result maps a cell to its value. A cell with a sidecar that is not in the map was not read.
export async function readLayerSidecars(report, id, read, { maxFiles = MAX_LAYER_SIDECARS, maxBytes = MAX_LAYER_BYTES } = {}) {
	const values = new Map();
	const budget = { read: 0, max: maxBytes, over: false };
	let files = 0;
	for (const entry of pagesOf(report)) for (const row of entry.viewports) {
		const src = sidecarPath(id, row);
		if (src === null) continue;
		if (files >= maxFiles || budget.over) return values;
		files++;
		try { values.set(keyOf(entry.id, row.id), await read(src, { maxBytes: MAX_LAYER_SIDECAR_BYTES, budget })); } catch { /* not read */ }
	}
	return values;
}

// The findings of a cell that count as a failing check: their artifact is complete (R8.7).
function failing(report, entry, row, kinds, checks = null) {
	return findingsFor(report, entry.id, { viewportId: row.id }).filter((finding) => kinds.includes(finding.artifact)
		&& (checks === null || checks.includes(finding.checkId)) && artifactState(entry, row.id, finding.artifact) === 'complete');
}
const checkIds = (findings) => [...new Set(findings.map((finding) => finding.checkId))];

// R10.85: the class of a readability cell comes from the findings of the eight checks only, through the shared
// classifier: it gets the report with the other content findings left out.
function readabilityCell(report, scoped, entry, row) {
	const content = row.artifacts?.content;
	if (!content) return null;
	const listed = content.scope?.checks;
	// A complete artifact without a list of its checks makes no claim that one of the eight ran (R9.10).
	if (Array.isArray(listed) ? !listed.some((check) => READABILITY_CHECKS.includes(check)) : content.state === 'complete') return { recorded: false };
	const state = worstState([artifactState(entry, row.id, 'content'), artifactState(entry, row.id, 'html')]);
	const findings = state === 'complete' ? failing(scoped, entry, row, ['content']) : [];
	return { recorded: true, findings, cell: { class: state === 'complete' ? artifactClass(scoped, entry, row.id, 'content') : null, state, checks: checkIds(findings) } };
}

function artifactsCell(report, entry, row, layerKinds) {
	const kinds = layerKinds.filter((kind) => row.artifacts?.[kind]);
	if (!kinds.length) return null;
	const findings = failing(report, entry, row, kinds);
	return { recorded: true, findings, cell: { class: worstClass(kinds.map((kind) => artifactClass(report, entry, row.id, kind))), state: worstState(kinds.map((kind) => artifactState(entry, row.id, kind))), checks: checkIds(findings) } };
}

const range = (value) => (value ? { median: value.median, min: value.min, max: value.max } : null);
// R10.82, R11.33: the speed facts of one cell from its comparison sidecar. Null when the sidecar fails its reader.
function speedFactsOf(value) {
	let detail;
	try { detail = validatePerformanceComparison(value); } catch { return null; }
	const failed = new Set(detail.findings.map((finding) => finding.metric));
	// A sidecar written before 1.8 has no `budgets` (R9.26). A budget that failed is then in its finding.
	const broken = new Map(detail.findings.filter((finding) => finding.cause === 'performance-budget').map((finding) => [finding.metric, finding.budget]));
	// A pair that was not compared has no finding: each value stands apart, with no delta (R6.10).
	const metrics = Object.keys(METRICS).filter((metric) => !detail.compatible || failed.has(metric))
		.map((metric) => ({ metric, a: range(detail.a.metrics[metric]), b: range(detail.b.metrics[metric]), budget: detail.budgets?.[metric] ?? broken.get(metric) ?? null }));
	const weight = { metric: WEIGHT_METRIC, a: range(detail.facts?.a?.weight), b: range(detail.facts?.b?.weight), budget: null };
	if (weight.a || weight.b) metrics.push(weight);
	return { environments: !detail.compatible && detail.reason === TWO_ENVIRONMENTS ? 'two' : 'same', metrics, lcpElement: detail.facts?.b?.lcpElement ?? null };
}

// The causes of the findings of a layer: a check, a metric, or a check with an origin. `add` counts a page once.
function causeList() {
	const causes = new Map();
	return {
		add(key, targetId, first, node = null) {
			if (!causes.has(key)) causes.set(key, { item: first(), pages: new Set() });
			const cause = causes.get(key);
			cause.pages.add(targetId);
			if (node) {
				cause.item.nodes++;
				cause.item.lowestRatio = low(cause.item.lowestRatio, node.ratio);
				// One pair can fail as normal and as large text. The higher ratio is enough for both.
				if (node.expected !== null) cause.item.expected = Math.max(cause.item.expected ?? 0, node.expected);
			}
		},
		// Worst first: the most pages, then the most nodes, then the lowest ratio, then the order of the report.
		list: () => [...causes.values()].map(({ item, pages }) => ({ ...item, pages: pages.size }))
			.sort((x, y) => y.pages - x.pages || (y.nodes ?? 0) - (x.nodes ?? 0) || (x.lowestRatio ?? Infinity) - (y.lowestRatio ?? Infinity) || 0),
	};
}
const cause = (value, origin = null) => ({ cause: value, pages: 0, nodes: null, lowestRatio: null, expected: null, origin });

function classLayer(report, id, sidecars) {
	const byPage = [], cells = [], causes = causeList();
	const foldedPages = [], unread = new Set();
	let notRead = 0, notRecorded = 0;
	const scoped = id === 'readability' ? { ...report, findings: report.findings.filter((finding) => finding.artifact === 'content' && READABILITY_CHECKS.includes(finding.checkId)) } : report;
	const kinds = id === 'speed' ? ['lighthouse'] : LAYER_ARTIFACTS;
	for (const entry of pagesOf(report)) {
		const found = [];
		let whole = true;
		for (const row of entry.viewports) {
			const result = id === 'readability' ? readabilityCell(report, scoped, entry, row) : artifactsCell(report, entry, row, kinds);
			if (!result) continue;
			if (!result.recorded) { notRecorded++; whole = false; continue; }
			let facts = null, missed = false;
			if (id === 'speed') {
				const src = sidecarPath(id, row), key = keyOf(entry.id, row.id);
				facts = sidecars.has(key) ? speedFactsOf(sidecars.get(key)) : null;
				if (src !== null && !facts) { notRead++; whole = false; missed = true; unread.add(key).add(keyOf(entry.id, null)); }
				else if (src === null && result.cell.state === 'complete') { notRecorded++; whole = false; }
			}
			// R10.85: a cell that was not read shows "not read", never a match. It keeps a finding of the report.
			const value = result.cell.class;
			if (missed) Object.assign(result.cell, { class: value === 'match' ? null : value, state: worstState([result.cell.state, 'not-read']) });
			found.push(result.cell);
			// R10.80: a result that is not `match` is an exception, also a cell that was not measured.
			if (value !== 'match') byPage.push({ targetId: entry.id, viewportId: row.id, cell: result.cell, facts });
			for (const finding of result.findings) {
				if (id === 'speed') {
					// An improvement is a change, not a metric that fails.
					if (typeof finding.metric === 'string' && Object.hasOwn(METRICS, finding.metric) && finding.state !== 'improvement') causes.add(finding.metric, entry.id, () => cause(finding.metric));
					continue;
				}
				const origin = finding.checkId === 'consent-requests' && isOrigin(finding.evidence?.origin) ? finding.evidence.origin : null;
				causes.add(JSON.stringify([finding.checkId, origin]), entry.id, () => cause(finding.checkId, origin));
			}
		}
		if (!found.length) continue;
		cells.push({ targetId: entry.id, class: worstClass(found.map((cell) => cell.class)), state: worstState(found.map((cell) => cell.state)), checks: [...new Set(found.flatMap((cell) => cell.checks))] });
		if (whole && found.every((cell) => cell.class === 'match')) foldedPages.push(entry.id);
	}
	byPage.sort((x, y) => rank(x.cell.class) - rank(y.cell.class) || y.cell.checks.length - x.cell.checks.length);
	return { byPage, byCause: causes.list(), cells, uncomputed: [], folded: foldedPages.length, foldedPages, unread, notRead, notRecorded };
}

function contrastLayer(report, sidecars) {
	const byPage = [], cells = [], uncomputed = [], causes = causeList();
	const foldedPages = [], unread = new Set();
	let notRead = 0, notRecorded = 0;
	for (const entry of pagesOf(report)) {
		const found = [];
		for (const row of entry.viewports) {
			if (!row.artifacts?.a11y) continue;
			const key = keyOf(entry.id, row.id);
			const cell = { state: 'complete', violations: 0, lowestRatio: null, uncomputed: 0, omitted: 0 };
			found.push(cell);
			// R6.47: an artifact that is not complete holds no contrast, so it reads as "not recorded".
			const complete = artifactState(entry, row.id, 'a11y') === 'complete';
			if (complete && sidecarPath('contrast', row) !== null && !sidecars.has(key)) { cell.state = 'not-read'; notRead++; unread.add(key).add(keyOf(entry.id, null)); continue; }
			const contrast = complete ? readContrast(sidecars.get(key)?.contrast) : null;
			if (!contrast) { cell.state = 'not-recorded'; notRecorded++; continue; }
			cell.omitted = contrast.omitted;
			for (const node of contrast.nodes) {
				if (node.result === 'violation') {
					cell.violations++;
					cell.lowestRatio = low(cell.lowestRatio, node.ratio);
					causes.add(`${node.foreground} ${node.background}`, entry.id, () => ({ ...cause({ foreground: node.foreground, background: node.background }), nodes: 0 }), node);
				}
				// R10.81: a node without a ratio is never a pass.
				if (node.result === 'incomplete' || node.ratio === null) {
					cell.uncomputed++;
					uncomputed.push({ targetId: entry.id, viewportId: row.id, selector: node.selector, foreground: node.foreground, background: node.background });
				}
			}
			if (cell.violations) byPage.push({ targetId: entry.id, viewportId: row.id, cell, facts: null });
		}
		if (!found.length) continue;
		const sum = (name) => found.reduce((total, cell) => total + cell[name], 0);
		const page = { state: ['not-read', 'not-recorded'].find((state) => found.some((cell) => cell.state === state)) ?? 'complete',
			violations: sum('violations'), lowestRatio: found.reduce((best, cell) => low(best, cell.lowestRatio), null), uncomputed: sum('uncomputed'), omitted: sum('omitted') };
		cells.push({ targetId: entry.id, ...page });
		if (page.state === 'complete' && !page.violations && !page.uncomputed && !page.omitted) foldedPages.push(entry.id);
	}
	byPage.sort((x, y) => y.cell.violations - x.cell.violations || (x.cell.lowestRatio ?? Infinity) - (y.cell.lowestRatio ?? Infinity) || 0);
	return { byPage, byCause: causes.list(), cells, uncomputed, folded: foldedPages.length, foldedPages, unread, notRead, notRecorded };
}

// R10.84: the two facts of the index entry of `site-files`. A value is null when the comparison did not finish, so it
// never reads as "nothing changed" (R8.7). Null when the run did not select `site-files`.
function siteFilesOf(report) {
	const index = report.entries.find((entry) => entry.id === PROJECT_TARGET)?.artifacts?.['site-files'];
	if (!index) return null;
	const complete = index.state === 'complete', absent = index.files?.absent;
	return { changed: complete ? index.diff?.changed ?? null : null, absent: complete && Number.isSafeInteger(absent) && absent >= 0 ? absent : null };
}

// Says that a sidecar of the page, or of one cell of it, was not read, also when a worse measurement state hides that
// (R10.85).
export const unreadIn = (model, targetId, viewportId = null) => model.unread.has(keyOf(targetId, viewportId));

// R11.33: one layer of a report, with no cut. `sidecars` is the result of `readLayerSidecars`; `readability` and
// `health` read none. The caller bounds the lists. `foldedPages` (the pages of the folded line) and `unread` (see
// `unreadIn`) are for the viewer: the answer of `query --layer` holds the fields of R11.33 only.
export function siteLayer(report, id, sidecars = new Map()) {
	if (!LAYER_IDS.includes(id)) throw new Error('Unknown site layer.');
	const notSelected = notSelectedOf(report, id);
	const siteFiles = id === 'health' ? siteFilesOf(report) : null;
	if (!layerSelected(report, id)) return { layer: id, state: 'not-selected', byPage: [], byCause: [], cells: [], uncomputed: [], siteFiles, folded: 0, foldedPages: [], unread: new Set(), notRead: 0, notRecorded: 0, notSelected };
	const result = id === 'contrast' ? contrastLayer(report, sidecars) : classLayer(report, id, sidecars);
	// The layer has no data at all: each cell of it was written before its rule, or without it (principle 1).
	const cellCount = pagesOf(report).flatMap((entry) => entry.viewports).filter((row) => (id === 'contrast' ? row.artifacts?.a11y : id === 'speed' ? row.artifacts?.lighthouse : id === 'readability' ? row.artifacts?.content : false)).length;
	const state = result.notRead ? 'partial' : cellCount && result.notRecorded === cellCount ? 'not-recorded' : 'complete';
	return { layer: id, state, ...result, siteFiles, notSelected };
}
