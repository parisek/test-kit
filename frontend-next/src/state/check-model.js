// Pure model of the rest of the check list of an item (R10.30, R8.6, R8.7, R9.9, R4.4), next to its findings: the state
// of each absolute result, and the checks of the catalog, those with a finding first. A check counts as selected only where an
// artifact lists it in `scope.checks` (R9.10). Report data is untrusted: the view shows every value as text.
import { ABSOLUTE_ARTIFACTS, ARTIFACT_KINDS, IMPLICIT_ARTIFACTS, findingLayer, isPlain } from '../../../src/report/catalog.js';
import { artifactIndex } from '../../../src/report/classify.js';
import { noneRan } from '../../../src/report/page.js';
import { STATE_WORDS } from './evidence-model.js';
import { typeLabel } from './decide-model.js';

// A complete result that executed no check proves nothing (R8.7), as in `artifactClass`.
const NOT_RUN = 'not-run';
const WORST = ['failed', 'incompatible', 'missing', NOT_RUN];
const stateOf = ({ kind, index }) => (index.state === 'complete' && noneRan(kind, index) ? NOT_RUN : index.state);
const cap = (value, max) => (value.length > max ? `${value.slice(0, max)}…` : value);
const stateWord = (state) => (state === NOT_RUN ? 'without an executed check' : STATE_WORDS[state]) ?? 'unknown state';

// The artifacts of the item or of a cell that say which checks they select (R9.10), of any kind: { kind, index, where }.
const selections = (cell) => Object.entries(cell.artifacts ?? {}).filter(([, index]) => Array.isArray(index?.scope?.checks)).map(([kind, index]) => ({ kind, index, where: cell.viewports ? null : cell.id }));
// The overrides of a check on an item. A list in the scope limits its axis, and a scope with another axis or without a list
// has no effect (R8.2, R8.5), as in src/packs/run.js. The axis `artifacts` can leave results of the item in force, so the
// caller reads it for each result.
const AXES = ['targets', 'kinds', 'artifacts'];
function overridesOf(report, target) {
	const facts = { targets: target.id, kinds: report?.pair ? report.pair.kind : 'single-run' };
	const kinds = new Set([target, ...target.viewports].flatMap((cell) => Object.keys(cell.artifacts ?? {})));
	const byCheck = new Map();
	for (const item of report?.overrides ?? []) {
		const scope = isPlain(item.scope) ? item.scope : {};
		if (!Object.entries(scope).every(([axis, list]) => AXES.includes(axis) && Array.isArray(list) && (axis === 'artifacts' ? list.some((kind) => kinds.has(kind)) : list.includes(facts[axis])))) continue;
		byCheck.set(item.checkId, [...(byCheck.get(item.checkId) ?? []), { item, artifacts: scope.artifacts?.filter((kind) => kinds.has(kind)) ?? null }]);
	}
	return byCheck;
}
// The place "every viewport", for a screen that shows the whole item (R10.65). No viewport ID is a symbol.
export const ALL_VIEWPORTS = Symbol('all viewports');
// The kinds that hold an absolute result: every one in a report of one run (R9.9).
const absoluteKinds = (report) => (report?.subject ? ARTIFACT_KINDS.filter((kind) => !IMPLICIT_ARTIFACTS.includes(kind)) : ABSOLUTE_ARTIFACTS);
// The absolute artifacts of the item and of the viewport in view: { kind, where, index }.
const indexesOf = (report, target, viewportId) => absoluteKinds(report).flatMap((kind) => [null, ...(viewportId === ALL_VIEWPORTS ? target.viewports.map((cell) => cell.id) : viewportId === null ? [] : [viewportId])]
	.map((where) => ({ kind, where, index: artifactIndex(target, where, kind) })).filter(({ index }) => index));

/** One line for each absolute result (R9.9): what ran, and in words whether it found something or why there is no result. */
export function absoluteLines(report, target, viewportId = null) {
	return indexesOf(report, target, viewportId).map(({ kind, where, index }) => {
		const { checks, violations } = isPlain(index.result) ? index.result : {};
		const ran = Number.isSafeInteger(checks) ? `${checks} ${checks === 1 ? 'check' : 'checks'} ran` : null;
		const complete = stateOf({ kind, index }) === 'complete';
		return {
			key: `${kind} ${where ?? ''}`,
			label: `${typeLabel(kind)} · ${where ?? 'whole item'}`,
			// Only a complete result says that nothing was found (R8.7).
			text: [complete ? null : stateWord(stateOf({ kind, index })), ran, complete && typeof violations === 'boolean' ? (violations ? 'violations found' : 'no violation found') : null].filter(Boolean).join(' · '),
			incomplete: !complete,
			diagnostic: typeof index.diagnostic === 'string' ? cap(index.diagnostic, 2000) : null,
		};
	});
}

/**
 * The checks of the catalog at the item (R8.6): `fired` lists each check with a finding at any
 * viewport of the item, with its count and how many of them belong to the viewport in view, and `other`
 * the absolute checks without one, or that an override switches off (R8.2). A check that no artifact here selects shows
 * only when the report selects it somewhere else, else it says nothing about this evidence. An override changes only the
 * results in its scope: another result of the check keeps its state. With `ALL_VIEWPORTS`, each viewport is in view.
 */
export function catalogRows(report, target, viewportId = null) {
	const catalog = isPlain(report?.checks) ? report.checks : {};
	const cells = [target, ...target.viewports];
	const all = viewportId === ALL_VIEWPORTS;
	const inView = (cell) => all || cell === target || cell.id === viewportId;
	const here = cells.filter(inView).flatMap(selections);
	const others = cells.filter((cell) => !inView(cell)).flatMap(selections);
	const onItem = new Set(cells.flatMap(selections).flatMap(({ index }) => index.scope.checks));
	// The kinds of artifact that select each check in the report. Only an index of such a kind says that it is not selected,
	// and an index without `scope` says nothing about its kind (R9.10).
	const kindsOf = new Map();
	for (const { kind, index } of report.entries.flatMap((entry) => [entry, ...entry.viewports]).flatMap(selections)) for (const id of index.scope.checks) kindsOf.set(id, (kindsOf.get(id) ?? new Set()).add(kind));
	const silentKinds = (list) => new Set(list.flatMap((cell) => Object.entries(cell.artifacts ?? {})).filter(([, index]) => index && !Array.isArray(index.scope?.checks)).map(([kind]) => kind));
	const silent = silentKinds(cells), silentHere = silentKinds(cells.filter(inView)), silentAway = silentKinds(cells.filter((cell) => !inView(cell)));
	const unselected = (id) => { const kinds = [...(kindsOf.get(id) ?? [])]; return here.some(({ kind }) => kinds.includes(kind)) && !kinds.some((kind) => silent.has(kind)); };
	const counts = new Map(), elsewhere = new Map();
	for (const finding of report.findings) {
		if (finding.targetId !== target.id) continue;
		counts.set(finding.checkId, (counts.get(finding.checkId) ?? 0) + 1);
		if (!all && viewportId !== null && finding.viewportId != null && finding.viewportId !== viewportId) elsewhere.set(finding.checkId, (elsewhere.get(finding.checkId) ?? 0) + 1);
	}
	const overrides = overridesOf(report, target);
	const fired = [], other = [];
	for (const [id, entry] of Object.entries(catalog)) {
		const count = counts.get(id) ?? 0;
		const away = elsewhere.get(id) ?? 0;
		const rules = overrides.get(id) ?? [];
		const whole = rules.find((rule) => rule.artifacts === null) ?? null;
		const off = [...new Set(rules.flatMap((rule) => rule.artifacts ?? []))];
		const selects = ({ index }) => index.scope.checks.includes(id);
		const inForce = ({ kind }) => !whole && !off.includes(kind);
		if (!count && entry?.basis !== 'absolute') continue;
		if (!count && !rules.length && !onItem.has(id) && !unselected(id)) continue;
		// An override changes what a result means, never whether it is there: a failed or missing one still shows (R8.13).
		const selected = here.filter(selects), selectedAway = others.filter(selects);
		const scoped = selected.filter(inForce), elsewhereOn = selectedAway.filter(inForce);
		const worst = (list) => WORST.find((state) => list.some((item) => stateOf(item) === state));
		const bad = worst(selected);
		// The findings count for the whole item, so an incomplete result at another viewport shows here too (R8.7).
		const badAway = worst(selectedAway);
		// The viewports without any result of the kinds that select this check at a viewport. A capture that failed before its
		// checks leaves none (R8.7).
		const cellKinds = [...new Set(target.viewports.flatMap(selections).filter(selects).map(({ kind }) => kind))];
		// A result that says that it does not select this check is not a lost one (R9.10). One that does not say it counts as there.
		const leavesOut = (index) => Array.isArray(index?.scope?.checks) && !index.scope.checks.includes(id);
		const lost = (cell) => cellKinds.filter((kind) => !cell.artifacts?.[kind]).length;
		const leftOut = (cell) => cellKinds.filter((kind) => leavesOut(cell.artifacts?.[kind])).length;
		const lacking = target.viewports.filter(lost);
		const absent = lacking.filter((cell) => lost(cell) + leftOut(cell) === cellKinds.length).map((cell) => cell.id);
		const partly = lacking.map((cell) => cell.id).filter((cell) => !absent.includes(cell));
		const outside = all && cellKinds.length ? target.viewports.filter((cell) => leftOut(cell) === cellKinds.length).map((cell) => cell.id) : [];
		// With one viewport in view: every type that selects this check at another viewport has a result here that leaves it out.
		const viewed = all ? null : target.viewports.find((cell) => cell.id === viewportId) ?? null;
		const outsideHere = elsewhereOn.length > 0 && elsewhereOn.every(({ kind }) => leavesOut((viewed ?? target).artifacts?.[kind]));
		const nothingHere = !count && !bad && !scoped.length;
		const last = !nothingHere ? null : elsewhereOn.length ? (elsewhereOn.some(({ kind }) => silentHere.has(kind)) ? 'the report does not say if it ran here' : outsideHere ? 'not selected here' : 'no result here') : rules.length ? null : 'not selected on this item';
		const lostHere = lacking.includes(viewed), lostAway = lacking.filter((cell) => cell !== viewed);
		const lostText = all ? [absent.length ? `no result at ${absent.join(', ')}` : null, partly.length ? `not every result at ${partly.join(', ')}` : null] : [
			lostHere && last !== 'no result here' ? (absent.includes(viewed.id) && !selected.length && !last ? 'no result here' : 'not every result here') : null,
			lostAway.length ? `${lostAway.some((cell) => absent.includes(cell.id)) ? 'no result' : 'not every result'} at another viewport` : null,
		];
		// A result that does not say what it selects and is not complete can be one of this check.
		const unsure = cells.some((cell) => [...(kindsOf.get(id) ?? [])].some((kind) => { const index = cell.artifacts?.[kind]; return index && !Array.isArray(index.scope?.checks) && stateOf({ kind, index }) !== 'complete'; }));
		// With every viewport in view, a state names its viewports, and the result of another viewport stays readable.
		const places = (list) => [...new Set(list.map(({ where }) => where ?? 'the whole item'))];
		const broken = selected.filter((item) => WORST.includes(stateOf(item)));
		const badText = !bad ? null : !all ? stateWord(bad) : WORST.flatMap((state) => { const at = places(broken.filter((item) => stateOf(item) === state)); return at.length ? [`${stateWord(state)} at ${at.join(', ')}`] : []; }).join(' · ');
		const cleanAt = all && bad && !count ? places(scoped.filter((item) => stateOf(item) === 'complete')).filter((place) => !places(broken).includes(place)) : [];
		const word = [
			count ? `${count} ${count === 1 ? 'finding' : 'findings'}` : null,
			away ? (away === count ? 'only at other viewports' : `${away} of them at other viewports`) : null,
			whole ? 'switched off' : off.length ? `switched off for ${off.map(typeLabel).join(', ')}` : null,
			badText,
			badAway ? `${stateWord(badAway)} at another viewport` : null,
			...lostText,
			outside.length ? `not selected at ${outside.join(', ')}` : null,
			cleanAt.length ? `no finding at ${cleanAt.join(', ')}` : null,
			// R8.6: a check with an incomplete result never reads as a clean one, so the clean part names its place.
			!count && !bad && scoped.length ? (all && scoped.some(({ kind }) => silentHere.has(kind)) ? 'no finding where the report says that it ran' : all && (lacking.length || outside.length) ? 'no finding where it ran' : badAway || lacking.length || scoped.some(({ kind }) => silentAway.has(kind)) ? `no finding at ${viewportId ?? 'the item itself'}` : 'no finding') : null,
			unsure ? 'a result that is not complete does not say what it selects' : null,
			last,
		].filter(Boolean).join(' · ');
		(count ? fired : other).push({
			// The whole ID (CHECK_ID of the catalog limits it), because a cut one could name two checks.
			id,
			title: cap(typeof entry?.title === 'string' ? entry.title : id, 200),
			layer: findingLayer(report, { layer: entry?.layer }),
			word,
			// A check that has a result only at another viewport has no evidence here (R8.7), unless it is not selected here.
			incomplete: Boolean(bad || badAway || unsure || lacking.length || (!count && !scoped.length && elsewhereOn.length && !outsideHere)),
			// Each override that acts here, with its own reason and owner (R8.2). `kinds` is null for all types.
			overrides: rules.map(({ item, artifacts }) => ({
				kinds: artifacts?.map(typeLabel).join(', ') ?? null,
				reason: typeof item.reason === 'string' ? cap(item.reason, 1000) : null,
				owner: typeof item.owner === 'string' ? cap(item.owner, 200) : null,
			})),
		});
	}
	return { fired, other };
}
