// Pure model of one result on the Evidence screen (R10.30, R10.33, R10.66, R4.4): the results of the shown cell, the run
// strip of a result, and where a check fails, by viewport. The classes, the cells and the counts come from src/report/, so
// the page and the queries agree (R11.6). Report data is untrusted: the view shows every value as text.
import { artifactClass, artifactIndex, artifactState, findingIsExplained } from '../../../src/report/classify.js';
import { runStrip, stripSentence } from '../../../src/report/component.js';
import { countCells, exceptionCells } from '../../../src/report/exceptions.js';
import { STATE_WORDS, evidenceTabs, targetOf } from './evidence-model.js';
import { evidenceRoute, typeLabel } from './decide-model.js';
import { checkName, checkOf, itemKey, sentence } from './exceptions-model.js';
import { buildRoute } from './route.js';
import { titleOf } from './title.js';

const wordOf = (cls, state) => cls ?? STATE_WORDS[state] ?? state;

/**
 * The results that the page can put in focus for the shown cell: the evidence type in view first, then each result to
 * decide of the cell or of the whole item that has no tab of its own (for example `a11y`, `layout` or `lint`), so no
 * decision is hidden (principle 1). Another evidence type with a tab is one click away in the tabs. `items` is `runItems(report)`,
 * `place` the resolved item of the route. `start` is the index that opens: the scope of the finding of the link, else the
 * type in view, else the first result to decide when the link names no type and the type in view needs no decision.
 */
export function cellResults(report, place, items, route = {}) {
	const { target, viewportId, artifact } = place;
	const tabs = new Set(evidenceTabs(target, viewportId).map((tab) => tab.id));
	const here = (item) => item.targetId === target.id && (item.viewportId === viewportId || item.viewportId === null);
	const own = artifact ? [...items.toDecide, ...items.explained].find((item) => here(item) && item.viewportId === viewportId && item.artifact === artifact) : null;
	const results = [];
	if (artifact) {
		const cls = artifactClass(report, target, viewportId, artifact);
		const state = artifactState(target, viewportId, artifact);
		results.push({ ...(own ?? { targetId: target.id, title: titleOf(target), viewportId, artifact, state, cls, findings: [] }), word: wordOf(own?.cls ?? cls, state) });
	}
	for (const item of items.toDecide) if (here(item) && item !== own && (item.viewportId === null || !tabs.has(item.artifact))) results.push({ ...item, word: item.cls });
	const rows = results.map((item) => ({ ...item, key: itemKey(item), decide: item.cls === 'unexplained', label: `${typeLabel(item.artifact ?? 'Result')}${item.viewportId === null && viewportId !== null ? ' · whole item' : ''}` }));
	const finding = route.findingId ? report.findings.find((item) => item.id === route.findingId) : null;
	const linked = finding ? rows.findIndex((row) => row.artifact === finding.artifact && (row.findings.includes(finding))) : -1;
	const open = !route.artifact && !finding && rows.length > 1 && !rows[0].decide ? 1 : 0;
	return { rows, start: linked >= 0 ? linked : open };
}

/**
 * The run strip of one result (R10.66): one mark for each report of the history, oldest at the left. The shown report gives
 * its mark from the content on the page, never from the history's own read of the file (R10.24). A result without a class
 * names its state, as the tab does. `note` places the shown report when it is not the newest mark.
 */
export function cellStrip(history, reportId, report, item, { adjacent = false } = {}) {
	const at = history.findIndex((row) => row.reportId === reportId);
	const rows = history.map((row, index) => (index === at ? { reportId, report } : row));
	const reports = new Map(rows.map((row) => [row.reportId, row.report]));
	const marks = runStrip(rows, (other) => {
		const entry = targetOf(other, item.targetId);
		if (!entry || (!artifactIndex(entry, item.viewportId, item.artifact) && artifactState(entry, item.viewportId, item.artifact) === 'missing')) return undefined;
		return artifactClass(other, entry, item.viewportId, item.artifact);
	}).map((mark) => {
		if (mark.mark !== 'class') return { ...mark, href: null, current: mark.reportId === reportId };
		const state = artifactState(targetOf(reports.get(mark.reportId), item.targetId), item.viewportId, item.artifact);
		return { ...mark, word: wordOf(mark.class, state), status: mark.class ?? 'unclassified', current: mark.reportId === reportId, href: buildRoute(evidenceRoute(item, mark.reportId), { adjacent }) };
	});
	const note = at > 0 ? `This report is mark ${marks.length - at} of ${marks.length}.` : at < 0 && marks.length ? 'This report is not one of these runs.' : null;
	return { marks, sentence: stripSentence(marks, at === 0 ? undefined : 'in the newest run'), note };
}

// The checks with an unexplained finding in a result, each once: { check, name, findings }.
export function openChecks(report, item) {
	const counts = new Map();
	for (const finding of item.findings) if (!findingIsExplained(report, finding)) counts.set(checkOf(finding), (counts.get(checkOf(finding)) ?? 0) + 1);
	return [...counts].map(([check, findings]) => ({ check, name: checkName(report, check), findings }));
}

const GROUP = { failing: 'unexplained', explained: 'explained', matching: 'match' };
function cellWord(cell) {
	if (GROUP[cell.group]) return { status: GROUP[cell.group], word: GROUP[cell.group] };
	const state = artifactState(cell.entry, cell.viewportId, cell.artifact);
	if (state === 'complete' && cell.entry.judge === 'oracle') return { status: 'oracle', word: 'oracle' };
	return { status: 'unclassified', word: wordOf(null, state) };
}

/**
 * Where one check fails (R10.33, DESIGN.md "Where it happens grid"): the cells of `exceptionCells` as items by viewport.
 * The shown item is the first row, then the items with the most failing cells, in report order for equal counts. A
 * viewport column is null for a result of the whole item; `cells` holds null where the report has no instance of the check.
 */
export function whereView(report, check, { targetId, reportId, adjacent = false }) {
	const cells = exceptionCells(report, check);
	const counts = countCells(cells);
	const used = new Set(cells.map((cell) => cell.viewportId));
	const known = (report.meta?.viewports ?? []).map((row) => row.id).filter((id) => used.has(id));
	const columns = [...new Set([...known, ...[...used].filter((id) => id !== null)]), ...(used.has(null) ? [null] : [])];
	const byTarget = new Map();
	for (const cell of cells) {
		if (!byTarget.has(cell.entry)) byTarget.set(cell.entry, new Map());
		byTarget.get(cell.entry).set(cell.viewportId, cell);
	}
	const rows = [...byTarget].map(([entry, own]) => ({
		targetId: entry.id, title: titleOf(entry) || entry.id, current: entry.id === targetId,
		failing: [...own.values()].filter((cell) => cell.group === 'failing').length,
		cells: columns.map((viewportId) => {
			const cell = own.get(viewportId);
			return cell ? { ...cellWord(cell), href: buildRoute(evidenceRoute({ targetId: entry.id, viewportId, artifact: cell.artifact }, reportId), { adjacent }) } : null;
		}),
	}));
	rows.sort((x, y) => Number(y.current) - Number(x.current) || y.failing - x.failing);
	return { check, cells, counts, columns, rows, comparable: counts.failing > 0 && counts.matching > 0, sentence: sentence({ counts }) };
}
