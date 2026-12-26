// Pure model of the site layers (R10.80 to R10.86, R4.4, #579). The facts come from src/report/site-layers.js, which
// `query --layer` uses too (R11.33): the viewer and the CLI show the same lists. Report and sidecar data is untrusted:
// the views put every value in as text.
import { LAYER_IDS, TURN_ON, WEIGHT_METRIC, layerSelected, siteLayer, unreadIn } from '../../../src/report/site-layers.js';
import { LAYER_ARTIFACTS, PROJECT_TARGET } from '../../../src/report/catalog.js';
import { layerTotals } from '../../../src/report/layers.js';
import { buildRoute } from './route.js';

export const LAYER_LABEL = { contrast: 'Contrast', speed: 'Speed', readability: 'Machine readability', health: 'Site health' };
// R10.81, R10.82: these layers read sidecars, so the atlas reads them only when the person asks (R10.85).
export const SIDECAR_LAYERS = ['contrast', 'speed'];
// The artifact of the Evidence link of a row. The other layers have no value in the hash (R10.26), so their link has an
// empty artifact segment and the check list of R10.30 shows the findings.
const HASH_ARTIFACT = { contrast: 'a11y', speed: 'lighthouse', readability: 'content' };
const METRIC_LABEL = {
	lcp_ms: 'Largest Contentful Paint (LCP)', fcp_ms: 'First Contentful Paint (FCP)', tbt_ms: 'Total Blocking Time (TBT)',
	cls: 'Cumulative Layout Shift (CLS)', speed_index_ms: 'Speed Index', [WEIGHT_METRIC]: 'Total byte weight',
};
const NOT_RECORDED = {
	contrast: 'Not recorded in this report. Run capture --packs with the a11y pack (R13.51) again, then compare.',
	speed: 'Not recorded in this report. Run perf for both sides, then diff.',
	readability: 'Not recorded in this report. No page of this run lists one of the eight checks.',
};
const FOLDED = {
	contrast: ['has no contrast problem in the stored nodes', 'have no contrast problem in the stored nodes'],
	speed: ['has no speed finding', 'have no speed finding'],
	readability: ['has no finding of these checks', 'have no finding of these checks'],
	health: ['has no finding of these checks', 'have no finding of these checks'],
};
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const sum = (list, key) => list.reduce((total, item) => total + item[key], 0);

export const metricLabel = (metric) => METRIC_LABEL[metric] ?? metric;

// One measured value in words: a time in ms or s, a weight in KiB or MiB, a layout shift as a number.
export function formatMeasure(metric, value) {
	if (!Number.isFinite(value)) return 'unknown';
	if (metric === WEIGHT_METRIC) return value < 1024 * 1024 ? `${(value / 1024).toFixed(1)} KiB` : `${(value / 1024 / 1024).toFixed(2)} MiB`;
	if (metric === 'cls') return value.toFixed(3);
	// Round first, so a value never shows as "1000 ms".
	return Math.round(value) < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(2)} s`;
}

// DESIGN.md, Measure bar: the position of the range, the median and the budget on a line from 0 to 100. The scale starts
// at 0 and ends at the largest value of `ranges` and the budget.
export function measureScale(ranges, budget) {
	const top = Math.max(0, budget ?? 0, ...ranges.filter(Boolean).map((range) => range.max));
	const at = (value) => (top > 0 ? Math.round((value / top) * 1000) / 10 : 0);
	return {
		bars: ranges.map((range) => (range ? { from: at(range.min), width: at(range.max) - at(range.min), median: at(range.median) } : null)),
		budget: budget === null || budget === undefined ? null : at(budget),
	};
}

// DESIGN.md, Ratio scale: the position of a contrast ratio on a logarithmic line from 1 to 21, as 0 to 100.
export const ratioAt = (ratio) => Math.round((Math.log(Math.min(21, Math.max(1, ratio))) / Math.log(21)) * 1000) / 10;

// The report limited to one page or one viewport. The project target stays: `site-files` belongs to the run.
function scoped(report, { targetId = null, viewportId = null }) {
	if (targetId === null && viewportId === null) return report;
	return { ...report, entries: report.entries.filter((entry) => targetId === null || entry.id === targetId || entry.id === PROJECT_TARGET)
		.map((entry) => (viewportId === null || entry.id === PROJECT_TARGET ? entry : { ...entry, viewports: entry.viewports.filter((row) => row.id === viewportId) })) };
}
const checkTitle = (report, id) => (Object.hasOwn(report.checks ?? {}, id) && typeof report.checks[id].title === 'string' ? report.checks[id].title : id);

// R10.85: the words of the atlas cell of a layer. `reading` is the state of its sidecars: null (the person did not ask),
// 'loading' or 'ready'. A cell that was not read is never a match and never "0 below the limit".
// `missed` says that a sidecar of the cell was not read: a worse measurement state must not hide that.
export function layerCellView(id, cell, reading = 'ready', missed = cell?.state === 'not-read') {
	if (!cell) return { kind: 'no-data', word: '—' };
	const unread = reading === 'ready' ? 'not read' : reading === 'loading' ? 'reading' : 'not read yet';
	if (id !== 'contrast') {
		if (cell.class === null && cell.state === 'not-read') return { kind: 'words', word: unread };
		const word = cell.class ?? 'unclassified';
		return { kind: 'class', word, status: word, incomplete: ['complete', 'not-read'].includes(cell.state) ? null : cell.state, note: missed ? unread : null };
	}
	const least = cell.omitted > 0 || cell.state !== 'complete' ? 'at least ' : '';
	const below = cell.violations ? `${least}${cell.violations} below the limit` : null;
	if (cell.state !== 'complete') return { kind: 'words', word: cell.state === 'not-read' ? unread : 'not recorded', note: below };
	if (below) return { kind: 'words', word: below };
	const rest = cell.omitted ? `, ${cell.omitted} not read` : '';
	if (cell.uncomputed) return { kind: 'words', word: `not computed (${count(cell.uncomputed, 'node', 'nodes')})${rest}` };
	return { kind: 'words', word: cell.omitted ? `0 below the limit in the read nodes${rest}` : '0 below the limit' };
}

// R10.85: the layer columns of the atlas, and the cell of each page. `sidecars[id]` is { status, values } or absent.
export function layerColumns(report, { viewportId = null, sidecars = {} } = {}) {
	const ids = LAYER_IDS.filter((id) => layerSelected(report, id));
	const source = scoped(report, { viewportId });
	const columns = ids.map((id) => {
		const reading = SIDECAR_LAYERS.includes(id) ? sidecars[id]?.status ?? null : 'ready';
		const model = layerSelected(source, id) ? siteLayer(source, id, sidecars[id]?.values ?? new Map()) : null;
		const cells = new Map((model?.cells ?? []).map((cell) => [cell.targetId, layerCellView(id, cell, reading, unreadIn(model, cell.targetId))]));
		return { id, label: `${LAYER_LABEL[id]} layer`, href: buildRoute({ screen: 'layer', id }), reading, cells };
	});
	return {
		columns,
		cellsOf: (row) => columns.map(({ id, cells }) => {
			const view = row.kind === 'page' ? cells.get(row.targetId) : undefined;
			return { id, view: view ?? layerCellView(id, undefined), href: view ? buildRoute({ screen: 'layer', id, page: row.targetId }) : null };
		}),
		notSelected: LAYER_IDS.filter((id) => !ids.includes(id)).map((id) => `${LAYER_LABEL[id]} layer`),
	};
}

// R10.60: the layers that the run selected, as links.
export const layerLinks = (report, { adjacent = false } = {}) => LAYER_IDS.filter((id) => layerSelected(report, id))
	.map((id) => ({ id, label: LAYER_LABEL[id], href: buildRoute({ screen: 'layer', id }, { adjacent }) }));

// R6.9, R6.10, R10.82: two sides that do not compare stay apart, each on its own scale, and the row says why.
function apartOf(cell, facts) {
	if (facts.environments === 'two') return 'Two environments: no speed comparison. Each side has its own scale.';
	return cell.state === 'incompatible' ? 'The two sides do not compare: other settings, tool versions or load. No speed comparison. Each side has its own scale.' : null;
}

// A row opens the Evidence of its cell (R10.80), or stays text when no route holds its ids.
const evidenceHref = (id, { targetId, viewportId }, link) => buildRoute({ screen: 'evidence', reportId: link.reportId, targetId, viewportId, artifact: HASH_ARTIFACT[id] ?? null }, { adjacent: link.adjacent });

function pageRow(report, id, item, link, model) {
	const { targetId, viewportId, cell, facts } = item;
	const base = { targetId, viewportId, href: evidenceHref(id, item, link) };
	if (id === 'contrast') {
		const notes = [];
		if (cell.uncomputed) notes.push(`${count(cell.uncomputed, 'node', 'nodes')} not computed`);
		if (cell.omitted) notes.push(`${count(cell.omitted, 'node', 'nodes')} not read`);
		return { ...base, view: null, text: `${cell.omitted ? 'at least ' : ''}${count(cell.violations, 'node', 'nodes')} below the limit${cell.lowestRatio === null ? '' : `, lowest ratio ${cell.lowestRatio}:1`}`, notes, checks: [], facts: null };
	}
	return { ...base, view: layerCellView(id, cell, 'ready', unreadIn(model, targetId, viewportId)), text: null, notes: [], checks: cell.checks.map((check) => ({ id: check, title: checkTitle(report, check) })), facts,
		apart: facts ? apartOf(cell, facts) : null };
}

function causeRow(report, id, item, lcp) {
	const contrast = id === 'contrast';
	return {
		key: JSON.stringify([item.cause, item.origin]), pages: item.pages, nodes: item.nodes, lowestRatio: item.lowestRatio, expected: item.expected, origin: item.origin,
		title: contrast ? `${item.cause.foreground ?? 'unknown'} on ${item.cause.background ?? 'unknown'}` : id === 'speed' ? metricLabel(item.cause) : checkTitle(report, item.cause),
		checkId: contrast || id === 'speed' ? null : item.cause,
		elements: item.cause === 'lcp_ms' ? lcp : [],
	};
}

// The LCP elements of the pages where LCP fails (R6.58, R10.82), one line for each element. A page where LCP got faster,
// or whose sides were not compared, is in the list by page but is no failure (src/report/site-layers.js, causes).
function lcpElements(report, byPage) {
	const found = new Map();
	for (const { targetId, viewportId, cell, facts } of byPage) {
		if (!facts?.lcpElement || cell.state !== 'complete' || !report.findings.some((item) => item.artifact === 'lighthouse' && item.metric === 'lcp_ms'
			&& item.state !== 'improvement' && item.targetId === targetId && item.viewportId === viewportId)) continue;
		const { selector, label } = facts.lcpElement;
		found.set(JSON.stringify([selector, label]), { selector, label });
	}
	return [...found.values()];
}

// R10.84: the counts of `summary` (R6.64, R6.67), one line for each artifact, never added. A line shows only when there
// is something to count, as in the command `summary`.
function countLines(report, pageId) {
	const { console: errors, consent } = layerTotals(report, pageId);
	return [
		errors && { id: 'console', label: 'Console', text: `${count(errors.errors, 'error', 'errors')} in ${count(errors.cells, 'cell', 'cells')}` },
		consent && { id: 'consent', label: 'Before consent', text: `${count(consent.thirdPartyOrigins, 'third-party origin', 'third-party origins')} in ${count(consent.cells, 'cell', 'cells')}` },
	].filter(Boolean);
}

// The artifacts that a cell of each layer reads.
const LAYER_KINDS = { contrast: ['a11y'], speed: ['lighthouse'], readability: ['content'], health: LAYER_ARTIFACTS };

// The pages of the folded line, each with the Evidence of its first viewport that has data of the layer.
function foldedRows(report, id, pages, link) {
	const first = new Map(report.entries.map((entry) => [entry.id, entry.viewports.find((row) => LAYER_KINDS[id].some((kind) => row.artifacts?.[kind]))?.id ?? null]));
	return pages.map((targetId) => ({ targetId, href: evidenceHref(id, { targetId, viewportId: first.get(targetId) }, link) }));
}

/**
 * One site layer for the route `#layer/<id>?page=<target id>`. `sidecars` is the map of `readLayerSidecars`; `link` holds
 * `reportId` and `adjacent` for the links. The lists are not cut: the view shows them in parts.
 */
export function layerView(report, { id, page = null, sidecars = new Map(), link }) {
	const pageId = page !== null && report.entries.some((entry) => entry.kind === 'page' && entry.id === page) ? page : null;
	const whole = siteLayer(report, id, sidecars);
	const source = scoped(report, { targetId: pageId });
	// A page without data of a selected layer is not "not selected in this run".
	const model = pageId === null || whole.state === 'not-selected' ? whole : layerSelected(source, id) ? siteLayer(source, id, sidecars) : { ...whole, state: 'complete', byPage: [], byCause: [], cells: [], uncomputed: [], folded: 0, foldedPages: [], unread: new Set(), notRead: 0, notRecorded: 0 };
	const omitted = id === 'contrast' ? sum(model.cells, 'omitted') : 0;
	const lcp = id === 'speed' ? lcpElements(report, model.byPage) : [];
	// R10.81: `serve`, `report --export` and `history --publish` serve no a11y sidecar, so none of them can be read there.
	// A published history has an index.json as the store viewer has, so there the text names both reasons.
	const noneRead = id === 'contrast' && model.notRead > 0 && sidecars.size === 0;
	const notServed = noneRead && link.adjacent;
	const unit = id === 'contrast' ? ['contrast sidecar', 'contrast sidecars'] : ['speed sidecar', 'speed sidecars'];
	return {
		id, label: LAYER_LABEL[id], state: model.state, pageId, pageUnknown: page !== null && pageId === null, generated: report.meta.generated,
		message: model.state === 'not-selected' ? TURN_ON[id] : model.state !== 'not-recorded' ? null : pageId === null || whole.state === 'not-recorded' ? NOT_RECORDED[id] : 'This page has no recorded data of this layer.',
		// A layer with data of components or of the project only measured no page: never "no problem" (principle 1).
		noPage: ['complete', 'partial'].includes(model.state) && model.cells.length === 0,
		notServed,
		notRead: model.notRead && !notServed ? `${count(model.notRead, unit[0], unit[1])} not read: missing, not valid, or past the bound of 200 files and 64 MiB. ${id === 'speed' ? 'Their values and LCP elements do not show. The number of LCP elements and of pages without a speed finding is a lower bound.' : 'Each count is a lower bound.'}${noneRead ? ' A published history does not serve the contrast data. The store viewer does.' : ''}` : null,
		notRecorded: model.state !== 'not-recorded' && model.notRecorded ? `${count(model.notRecorded, 'cell', 'cells')} without recorded data of this layer. ${model.notRecorded === 1 ? 'It counts' : 'They count'} in no list.` : null,
		omitted: omitted ? `${count(omitted, 'node', 'nodes')} not read: past the bound of the capture (500 nodes and 2 MiB for each cell) or not valid. Each count is a lower bound.` : null,
		// The speed findings are in the report, so a sidecar that was not read makes no page count of a cause a lower bound (`notRead` names the counts that it affects).
		atLeast: id === 'contrast' && (model.notRead > 0 || omitted > 0),
		byPage: model.byPage.map((item) => pageRow(report, id, item, link, model)),
		byCause: model.byCause.map((item) => causeRow(report, id, item, lcp)),
		uncomputed: model.uncomputed.map((item) => ({ ...item, href: evidenceHref(id, item, link) })),
		folded: model.folded ? `${count(model.folded, 'page', 'pages')} ${FOLDED[id][model.folded === 1 ? 0 : 1]}.` : null,
		// An adjacent report has no Tests (R10.23), so the folded line lists its pages itself.
		foldedPages: link.adjacent ? foldedRows(report, id, model.foldedPages, link) : [],
		notSelected: model.state === 'not-selected' ? [] : whole.notSelected,
		counts: id === 'health' && model.state !== 'not-selected' ? countLines(report, pageId) : [],
		siteFiles: model.siteFiles && {
			changed: model.siteFiles.changed === null ? 'the comparison is not complete' : model.siteFiles.changed ? 'changed' : 'not changed',
			absent: model.siteFiles.absent === null ? 'the number of absent files is not recorded' : count(model.siteFiles.absent, 'absent file', 'absent files'),
		},
		indexNote: id === 'readability' && Object.hasOwn(report.checks ?? {}, 'robots-noindex'),
	};
}
