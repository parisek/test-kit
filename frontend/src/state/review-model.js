// Pure model of the review screen (R10.90 to R10.94, R4.4): the changes with the parts that a person split off, their words,
// and the place that a link opens. The changes come from src/report/changes.js, as in `query --changes` (R11.6). Report data
// is untrusted: the view shows every value as text, and links come from buildRoute.
import { artifactIndex, findingIsExplained } from '../../../src/report/classify.js';
import { buildRoute, ARTIFACTS } from './route.js';
import { evidenceTabs, linkedFinding, reportSizes, resolveItem, targetOf, viewportRow } from './evidence-model.js';
import { cropOf, regionsOf } from './compare-model.js';
import { checkName, itemKey } from './exceptions-model.js';
import { typeLabel } from './decide-model.js';
import { titleOf } from './title.js';

export const DECISIONS = [
	{ id: 'ok', key: '1', label: 'This is OK' },
	{ id: 'fix', key: '2', label: 'Fix it' },
	{ id: 'unsure', key: '3', label: 'Not sure yet' },
];
export const decisionLabel = (id) => DECISIONS.find((row) => row.id === id)?.label ?? null;

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cap = (value, max) => (value.length > max ? `${value.slice(0, max)}…` : value);
const holds = (finding, cell) => finding.targetId === cell.targetId && (finding.viewportId ?? cell.viewportId) === cell.viewportId;

// R10.91: a person can split a part, a target or a viewport off a change.
const SPLIT = { part: (finding) => finding.artifact, target: (finding) => finding.targetId, viewport: (finding) => finding.viewportId ?? null };

function withFindings(change, keep, more = {}) {
	const parts = change.parts.map((part) => {
		const findings = part.findings.filter(keep);
		return { ...part, findings, cells: part.cells.filter((cell) => findings.some((finding) => holds(finding, cell))) };
	}).filter((part) => part.findings.length);
	const findings = parts.flatMap((part) => part.findings);
	return { ...change, ...more, parts, count: findings.length, properties: change.properties ? [...new Set(findings.map((finding) => finding.property).filter((value) => typeof value === 'string' && value))] : null };
}

/**
 * The changes after the splits `{ key, by, value }` of the person, in their order. A split takes the findings that fit out of
 * the change `key` into a row of its own right after it, with `split` (the split) and `from` (the key of the change). Each
 * finding stays in exactly one row. A split that would leave one of the two rows empty does nothing.
 */
export function splitChanges(changes, splits = []) {
	const rows = [...changes];
	for (const split of splits) {
		const at = rows.findIndex((row) => row.key === split.key);
		if (at < 0 || !SPLIT[split.by]) continue;
		const fits = (finding) => SPLIT[split.by](finding) === split.value;
		const own = withFindings(rows[at], fits, { key: splitKey(split), split, from: split.key });
		const rest = withFindings(rows[at], (finding) => !fits(finding));
		if (own.count && rest.count) rows.splice(at, 1, rest, own);
	}
	return rows;
}
export const splitKey = (split) => JSON.stringify([split.key, split.by, split.value]);

// The splits without `split` and without those of the row that it made.
export function withoutSplit(splits, split) {
	const gone = new Set([splitKey(split)]);
	for (const row of splits) if (gone.has(row.key)) gone.add(splitKey(row));
	return splits.filter((row) => !gone.has(splitKey(row)));
}

const findingsOf = (change) => change.parts.flatMap((part) => part.findings);

/** The keys of the rows that name the same findings in both lists: only these keep a decision (R10.92). */
export function sameRows(before, after) {
	const old = new Map(before.map((row) => [row.key, new Set(findingsOf(row))]));
	return after.filter((row) => { const own = findingsOf(row), was = old.get(row.key); return was?.size === own.length && own.every((finding) => was.has(finding)); }).map((row) => row.key);
}

/** What the person can split off a change: `{ by, value, label, count }`, each kind only when the change holds two or more of it. */
export function splitOptions(report, change) {
	const findings = findingsOf(change);
	const label = { part: (value) => typeLabel(value), target: (value) => targetTitle(report, value), viewport: (value) => value ?? 'whole item' };
	return Object.keys(SPLIT).flatMap((by) => {
		const values = new Map();
		for (const finding of findings) values.set(SPLIT[by](finding), (values.get(SPLIT[by](finding)) ?? 0) + 1);
		return values.size < 2 ? [] : [...values].map(([value, own]) => ({ by, value, label: label[by](value), count: own }));
	});
}

/** The words that name one finding of a change (R10.92): its place, its evidence type and what tells it from the others there. */
export function findingName(report, finding, change) {
	const own = finding.artifact === 'layout' ? [finding.part, finding.property] : [finding.checkId == null ? null : checkName(report, finding.checkId), finding.message === change.message ? null : finding.message];
	return [targetTitle(report, finding.targetId), finding.viewportId ?? 'whole item', typeLabel(finding.artifact), ...own.filter((value) => typeof value === 'string' && value).map((value) => cap(value, 200))].join(' · ');
}

export const targetTitle = (report, targetId) => { const target = targetOf(report, targetId); return (target && titleOf(target)) || String(targetId); };

const NAMES_SHOWN = 3;
const names = (list) => (list.length > NAMES_SHOWN ? `${list.slice(0, NAMES_SHOWN).join(', ')} and ${list.length - NAMES_SHOWN} more` : list.join(', '));
/**
 * The words of a row (R10.90): `title` says what changed, `where` names the targets and the viewports, `parts` the evidence
 * types with their number of findings. The words state no cause.
 */
export function changeText(report, change) {
	const targets = [...new Set(findingsOf(change).map((finding) => finding.targetId))];
	const cells = change.parts.flatMap((part) => part.cells);
	const viewports = [...new Set(cells.map((cell) => cell.viewportId ?? 'whole item'))];
	const kinds = change.parts.map((part) => part.artifact);
	let title;
	if (change.kind === 'appearance') {
		const name = targetTitle(report, change.targetId);
		const [html, text] = [kinds.includes('html'), kinds.some((kind) => kind !== 'html' && kind !== 'screenshot')];
		title = kinds.includes('screenshot') ? `${name} looks different` : html && text ? `The HTML and the text of ${name} are different` : `The ${html ? 'HTML' : 'text'} of ${name} is different`;
	} else if (change.kind === 'design') title = `${cap(change.layoutPart, 200)} of ${targetTitle(report, change.targetId)} differs`;
	else title = change.message ? cap(change.message, 300) : checkName(report, change.check);
	return {
		title,
		check: change.kind === 'check' && change.message ? checkName(report, change.check) : null,
		where: `${names(targets.map((id) => targetTitle(report, id)))} · ${names(viewports)}`,
		parts: change.parts.map((part) => ({ artifact: part.artifact, label: typeLabel(part.artifact), count: part.findings.length, text: `${typeLabel(part.artifact)} · ${count(part.findings.length, 'finding')}` })),
		properties: change.properties?.length ? names(change.properties) : null,
	};
}

/** The cells of a change by part, in report order: one place for each evidence type of each target and viewport. */
export const placesOf = (change) => change.parts.flatMap((part) => part.cells.map((cell) => ({ ...cell, artifact: part.artifact, finding: part.findings.find((finding) => holds(finding, cell)) })));
export const placeKey = (place) => itemKey(place);

/** Whether a place has a changed area that the page can cut out of the images (R10.32). */
export function hasArea(report, place) {
	if (place.artifact !== 'screenshot') return false;
	const diff = artifactIndex(targetOf(report, place.targetId), place.viewportId, 'screenshot')?.diff;
	const sizes = reportSizes(diff?.size);
	return regionsOf(diff).some((region) => cropOf(sizes, region));
}
/** The place that a change opens with (R10.90 item 2): the first one with a changed area, else a screenshot, else the first. */
export const firstPlace = (report, places) => places.find((place) => hasArea(report, place)) ?? places.find((place) => place.artifact === 'screenshot') ?? places[0];

/**
 * The viewport row of the item of a place (R10.30): each viewport of the report with its class, and the link of its evidence.
 * A viewport where the same change has a finding opens that change. The shown viewport has no link.
 */
export function placeViewports(report, items, change, place, { reportId = null, adjacent = false } = {}) {
	const target = targetOf(report, place.targetId);
	const own = placesOf(change).filter((each) => each.targetId === place.targetId);
	return viewportRow(report, target).map((row) => {
		if (!row.present || row.id === place.viewportId) return { ...row, href: null };
		const at = own.filter((each) => each.viewportId === row.id);
		const same = at.find((each) => each.artifact === place.artifact) ?? at[0];
		const artifact = evidenceTabs(report, target, row.id).some((tab) => tab.id === place.artifact) ? place.artifact : null;
		return { ...row, href: (same && placeHref(report, items, same, { reportId, adjacent })) ?? buildRoute({ screen: 'evidence', reportId, targetId: target.id, viewportId: row.id, artifact }, { adjacent }) };
	});
}

// The scopes of the report in the order of the report (`toDecide` of runItems) that hold a finding to decide.
const open = (report, item) => item.findings.find((finding) => !findingIsExplained(report, finding)) ?? null;

/**
 * The place of the review screen that a link opens (R10.94), or null when its scope holds no finding to decide: then the
 * Evidence screen opens. A named finding wins; else the target, the viewport and the artifact of the link are the scope.
 * `notices` are those of `resolveItem`.
 */
export function reviewPlace(report, items, route) {
	const named = linkedFinding(report, route);
	const resolved = resolveItem(report, route);
	if (resolved.missing) return null;
	// The type of the link opens, also when the cell does not index it: then no other type took its place.
	const place = (item, finding) => ({ targetId: item.targetId, viewportId: item.viewportId, artifact: item.artifact, finding,
		notices: item.artifact === route.artifact ? resolved.notices.filter((notice) => notice !== 'artifact') : resolved.notices });
	if (named) {
		if (findingIsExplained(report, named)) return null;
		const at = items.toDecide.filter((item) => item.findings.includes(named));
		const item = at.find((row) => row.viewportId === (route.viewportId ?? null)) ?? at[0];
		return item ? place(item, named) : null;
	}
	const viewportId = route.viewportId ? resolved.viewportId : null;
	const first = (artifact) => items.toDecide.find((row) => row.targetId === resolved.target.id && (viewportId === null || row.viewportId === viewportId || row.viewportId === null)
		&& (artifact === null || row.artifact === artifact) && open(report, row));
	if (!route.artifact) { const item = first(null); return item ? place(item, open(report, item)) : null; }
	// The type of the link is the scope, also when the cell does not index it: its findings still count (R8.12). Only a type
	// without a finding to decide gives way to the tab that the page would show, and then the page says so.
	const own = first(route.artifact);
	if (own) return place(own, open(report, own));
	const shown = first(resolved.artifact);
	return shown ? place(shown, open(report, shown)) : null;
}

/** The change that holds a finding, or null. */
export const changeOfFinding = (changes, finding) => changes.find((change) => change.parts.some((part) => part.findings.includes(finding))) ?? null;

// R10.26: a place that no link can name stays in the history entry instead. The prefix keeps it apart from the results of Evidence.
const PREFIX = 'review:';
// The entry can outlive its report: a newer report of the run takes its place. So it names the finding by its own values too.
const text = (value) => (typeof value === 'string' ? value.slice(0, 300) : null);
const same = (finding) => JSON.stringify([finding.targetId, finding.checkId, finding.message, finding.part, finding.property].map(text));
export const placeResult = (report, place) => `${PREFIX}${JSON.stringify([report.findings.indexOf(place.finding), place.viewportId, place.artifact, place.targetId, same(place.finding)])}`;
export function resultPlace(report, items, result) {
	if (typeof result !== 'string' || !result.startsWith(PREFIX)) return null;
	try {
		const [index, viewportId, artifact, targetId, name] = JSON.parse(result.slice(PREFIX.length));
		const item = items.toDecide.find((row) => row.targetId === targetId && row.viewportId === viewportId && row.artifact === artifact);
		const list = (item?.findings ?? []).filter((finding) => !findingIsExplained(report, finding));
		// The same finding. The words of a difference can hold a measure, so a difference is also the same one by its place and
		// part. Another finding of a check there is another thing to decide.
		const [, check, , part, property] = JSON.parse(name);
		const finding = list.find((row) => report.findings[index] === row && same(row) === name) ?? list.find((row) => same(row) === name) ?? (check === null ? list.find((row) => row.checkId == null && text(row.part) === part && text(row.property) === property) : null);
		return finding ? { targetId, viewportId, artifact, finding, notices: [] } : null;
	} catch {
		return null;
	}
}

// The names of the place of a history entry, for a place that the report does not hold (any more).
export function resultName(report, result) {
	if (typeof result !== 'string' || !result.startsWith(PREFIX)) return null;
	try {
		const [, viewportId, artifact, targetId] = JSON.parse(result.slice(PREFIX.length));
		return [targetTitle(report, targetId), viewportId, typeLabel(artifact)].filter(Boolean).join(' · ');
	} catch {
		return null;
	}
}

/**
 * The link of a place, or null. It names the finding of the place, and it counts only when the same page would open this
 * place from it: an ID can repeat, or hold a character that no link can carry (R10.14).
 */
export function placeHref(report, items, place, { reportId = null, adjacent = false, mode = null } = {}) {
	const { finding } = place;
	const base = { screen: 'evidence', reportId, targetId: place.targetId, viewportId: place.viewportId, artifact: ARTIFACTS.includes(place.artifact) ? place.artifact : null, mode };
	for (const findingId of [typeof finding.id === 'string' ? finding.id : null, null]) {
		const route = { ...base, findingId };
		const href = buildRoute(route, { adjacent });
		const opened = href === null ? null : reviewPlace(report, items, route);
		if (opened && opened.finding === finding && itemKey(opened) === itemKey(place)) return href;
	}
	return null;
}

/** The next open change after the row `at`, around the end of the list, or null when each change has a decision. */
export function nextOpen(changes, decisions, at) {
	for (let step = 1; step <= changes.length; step += 1) {
		const row = changes[(at + step) % changes.length];
		if (!decisions[row.key]) return row;
	}
	return null;
}

// The history value of a result to decide of the cell, or null: its first unexplained finding.
export function decideResult(report, row) {
	const finding = row.decide ? row.findings.find((each) => !findingIsExplained(report, each)) : null;
	return finding ? placeResult(report, { ...row, finding }) : null;
}
