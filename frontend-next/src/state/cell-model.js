// Pure model of one result on the Evidence screen (R10.30, R10.33, R10.66, R4.4): the results of the shown cell, the run
// strip of a result, and where a check fails, by viewport. The classes, the cells and the counts come from src/report/, so
// the page and the queries agree (R11.6). Report data is untrusted: the view shows every value as text.
import { artifactClass, artifactIndex, artifactState, findingIsExplained, findingsFor } from '../../../src/report/classify.js';
import { runStrip, stripSentence } from '../../../src/report/component.js';
import { countCells, exceptionCells } from '../../../src/report/exceptions.js';
import { STATE_WORDS, evidenceTabs, linkedFinding, targetOf } from './evidence-model.js';
import { standingNotes } from './card-model.js';
import { countFindings, evidenceHref, typeLabel } from './decide-model.js';
import { checkName, checkOf, itemKey, outsideOf, sentence } from './exceptions-model.js';
import { titleOf } from './title.js';

const wordOf = (cls, state) => cls ?? STATE_WORDS[state] ?? state;

/**
 * The results that the page can put in focus for the shown cell: the evidence type in view first, then each result of the
 * cell or of the whole item that has no tab of its own (for example `console` or `lint`), the results to decide
 * first, so no decision is hidden (principle 1). Another evidence type with a tab is one click away in the tabs. `items` is
 * `runItems(report)`, `place` the resolved item of the route. `start` is the index that opens: the scope of the finding of
 * the link, else the type in view, else the first result to decide when the link names no type and the type in view needs
 * no decision.
 */
export function cellResults(report, place, items, route = {}) {
	const { target, viewportId, artifact } = place;
	const tabs = new Set(evidenceTabs(report, target, viewportId).map((tab) => tab.id).filter((id) => artifactIndex(target, viewportId, id)));
	// The Design tab of a pair without layout parts shows the screenshots (R10.35), so their result is in focus.
	const inView = artifact === null || tabs.has(artifact) ? artifact : 'screenshot';
	const listed = new Map([...items.toDecide, ...items.explained].filter((item) => item.targetId === target.id).map((item) => [itemKey(item), item]));
	const resultOf = (scope) => {
		const state = artifactState(target, scope.viewportId, scope.artifact);
		const plain = { targetId: target.id, title: titleOf(target), ...scope, state, cls: artifactClass(report, target, scope.viewportId, scope.artifact), findings: [] };
		const item = listed.get(itemKey(plain)) ?? plain;
		const standing = item.cls === 'explained' && standingNotes(report, item).all;
		const row = { ...item, cls: plain.cls, decide: item.cls === 'unexplained', word: standing ? 'explained (standing)' : wordOf(item.cls, state) };
		// R8.12: a result that is not complete has no class. Its state shows, and next to it the findings that still count.
		if (plain.cls !== null || item === plain) return row;
		const open = item.findings.filter((finding) => !findingIsExplained(report, finding));
		const rest = item.findings.length - open.length;
		return { ...row, word: `${wordOf(null, state)} · ${row.decide ? `${countFindings(open)} to decide${rest ? `, ${rest} explained` : ''}` : `${countFindings(item.findings)} explained`}` };
	};
	const known = new Set(target.viewports.map((row) => row.id));
	// A finding can name a viewport that the item has no cell for. No viewport link opens it, so each cell lists it.
	const here = (scope) => scope.viewportId === viewportId || scope.viewportId === null || !known.has(scope.viewportId);
	const noTab = (scope) => scope.viewportId !== viewportId || !tabs.has(scope.artifact);
	const scopes = [
		...[...listed.values()].filter(here).map((item) => ({ viewportId: item.viewportId, artifact: item.artifact })),
		...(viewportId === null ? [] : Object.keys(target.viewports.find((row) => row.id === viewportId)?.artifacts ?? {}).map((kind) => ({ viewportId, artifact: kind }))),
		...Object.keys(target.artifacts ?? {}).map((kind) => ({ viewportId: null, artifact: kind })),
	].filter(noTab);
	const unique = new Map(scopes.map((scope) => [itemKey({ targetId: target.id, ...scope }), scope]));
	const others = [...unique.values()].map(resultOf).sort((x, y) => Number(y.decide) - Number(x.decide));
	const rows = [...(inView ? [resultOf({ viewportId, artifact: inView })] : []), ...others]
		.map((item) => ({ ...item, key: itemKey(item), label: `${typeLabel(item.artifact ?? 'Result')}${item.viewportId === viewportId ? '' : ` · ${item.viewportId ?? 'whole item'}`}` }));
	const finding = linkedFinding(report, route);
	const wanted = finding ? (row) => row.artifact === finding.artifact && (row.viewportId === (finding.viewportId ?? null) || finding.viewportId == null)
		// The link can name an evidence type that the cell does not index: its findings still count (R8.12).
		: (row) => Boolean(route.artifact) && row.artifact === route.artifact;
	const exact = rows.findIndex((row) => wanted(row) && row.viewportId === (finding ? finding.viewportId ?? null : route.viewportId ?? null));
	const linked = exact >= 0 ? exact : rows.findIndex(wanted);
	const open = !route.artifact && !finding && rows.length > 1 && !rows[0].decide && rows[1].decide ? 1 : 0;
	return { rows, start: linked >= 0 ? linked : open };
}

// The findings of a scope: a link names one of them when the type has no value in the hash.
const scopeFindings = (report, { targetId, viewportId, artifact }) => findingsFor(report, targetId, { viewportId, artifact })
	.filter((row) => viewportId !== null || row.viewportId == null);

/**
 * The run strip of one result (R10.66): one mark for each report of the history, oldest at the left. The shown report gives
 * its mark from the content on the page, never from the history's own read of the file (R10.24). A report that the history
 * did not read stays a gap, the shown one too. A result without a class
 * names its state, as the tab does. `note` places the shown report when it is not the newest mark.
 */
export function cellStrip(history, reportId, report, item, { adjacent = false } = {}) {
	const at = history.findIndex((row) => row.reportId === reportId);
	const rows = history.map((row, index) => (index === at && row.report ? { reportId, report } : row));
	const reports = new Map(rows.map((row) => [row.reportId, row.report]));
	const marks = runStrip(rows, (other) => {
		const entry = targetOf(other, item.targetId);
		if (!entry) return undefined;
		const cls = artifactClass(other, entry, item.viewportId, item.artifact);
		const held = artifactIndex(entry, item.viewportId, item.artifact) || artifactState(entry, item.viewportId, item.artifact) !== 'missing' || scopeFindings(other, item).length > 0;
		return cls === null && !held ? undefined : cls;
	}).map((mark) => {
		if (mark.mark !== 'class') return { ...mark, href: null, current: mark.reportId === reportId };
		const other = reports.get(mark.reportId);
		const state = artifactState(targetOf(other, item.targetId), item.viewportId, item.artifact);
		return { ...mark, word: wordOf(mark.class, state), status: mark.class ?? 'unclassified', current: mark.reportId === reportId, href: evidenceHref({ ...item, findings: scopeFindings(other, item) }, mark.reportId, { report: other, adjacent }) };
	});
	const note = at > 0 ? `This report is mark ${marks.length - at} of ${marks.length}.` : at < 0 && marks.length ? 'This report is not one of these runs.' : null;
	// R8.12: a finding of an artifact that is not complete gives the scope no class, and still needs a decision.
	const loose = at >= 0 && history[at].report && item.decide && artifactState(targetOf(report, item.targetId) ?? { viewports: [] }, item.viewportId, item.artifact) !== 'complete'
		? 'The evidence of this result is not complete, so its mark names no class. Its unexplained findings still need a decision.' : null;
	return { marks, sentence: stripSentence(marks, at === 0 ? undefined : 'in the newest run'), note: [note, loose].filter(Boolean).join(' ') || null };
}

// The checks with an unexplained finding in a result, each once: { check, name, findings }.
export function openChecks(report, item) {
	const counts = new Map();
	for (const finding of item.findings) if (!findingIsExplained(report, finding)) counts.set(checkOf(finding), (counts.get(checkOf(finding)) ?? 0) + 1);
	return [...counts].map(([check, findings]) => ({ check, name: checkName(report, check), findings }));
}

// The class of a tab with its short count, as `{ word, count }` (DESIGN.md: the verdict first, then the number in its color): the findings that give the class. A type
// without such a class names its state and counts every finding, so none is hidden. Zero has the count null. A
// standing known difference that explains the whole result is in the word (R9.15).
export function tabWord(report, items, place, tab) {
	const { target, viewportId } = place;
	const findings = findingsFor(report, target.id, { viewportId, artifact: tab.id });
	if (tab.cls !== 'unexplained' && tab.cls !== 'explained') return { word: tab.word, count: findings.length ? `${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}` : null };
	const count = findings.filter((finding) => findingIsExplained(report, finding) === (tab.cls === 'explained')).length;
	const item = tab.cls === 'explained' ? items.explained.find((row) => row.targetId === target.id && row.viewportId === viewportId && row.artifact === tab.id) : null;
	return { word: item && standingNotes(report, item).all ? 'explained (standing)' : tab.word, count: count ? String(count) : null };
}

/**
 * The place of a result in the list to decide of the run (R10.29): `index` is -1 for a result that needs no decision.
 * From there, the next item is the first of the list. The ends of the list have no neighbour. `hasLink` says whether a link
 * can open an item.
 */
export function decideQueue(items, result, hasLink = () => true) {
	const list = items?.toDecide ?? [];
	const key = result ? itemKey(result) : null;
	const index = list.findIndex((item) => itemKey(item) === key);
	return {
		index, total: list.length,
		previous: list.slice(0, Math.max(index, 0)).findLast(hasLink) ?? null,
		next: list.slice(index + 1).find(hasLink) ?? null,
		// R10.14: an id that the hash cannot carry gets no link. The queue passes such an item and names it (principle 1).
		passed: list.filter((item) => !hasLink(item)),
	};
}

const GROUP = { failing: 'unexplained', explained: 'explained', matching: 'match' };
function cellWord(report, cell) {
	if (GROUP[cell.group]) return { status: GROUP[cell.group], word: GROUP[cell.group] };
	const state = artifactState(cell.entry, cell.viewportId, cell.artifact);
	// The class of an oracle target does not depend on its findings.
	if (cell.entry.judge === 'oracle' && artifactClass({ ...report, findings: [] }, cell.entry, cell.viewportId, cell.artifact) === 'oracle') return { status: 'oracle', word: 'oracle' };
	return { status: 'unclassified', word: wordOf(null, state) };
}

/**
 * Where one check fails (R10.33, DESIGN.md "Where it happens grid"): the cells of `exceptionCells` as items by viewport.
 * The items with the most failing cells come first, in report order for equal counts. The shown item is the first row while
 * one of its cells fails. A
 * `outside` counts the unexplained findings of `toDecide` in no measured cell, as Exceptions does (R10.44 rule 2). A
 * viewport column is null for a result of the whole item; `cells` holds null where the report has no instance of the check.
 */
export function whereView(report, check, { targetId, reportId, toDecide = [], adjacent = false }) {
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
			return cell ? { ...cellWord(report, cell), key: itemKey({ targetId: entry.id, viewportId, artifact: cell.artifact }), href: evidenceHref({ targetId: entry.id, viewportId, artifact: cell.artifact, findings: cell.own }, reportId, { report, adjacent }) } : null;
		}),
	}));
	const first = (row) => Number(row.current && row.failing > 0);
	rows.sort((x, y) => first(y) - first(x) || y.failing - x.failing || Number(y.current) - Number(x.current));
	return { check, cells, counts, outside: outsideOf(report, toDecide, check, cells), columns, rows, comparable: counts.failing > 0 && counts.matching > 0, sentence: sentence({ counts }) };
}
