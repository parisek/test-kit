// Pure model of the rest of the check list of an item (R10.30, R8.6, R8.7, R9.9, R4.4), next to its findings: the state
// of each absolute result, and the checks of the catalog, those with a finding first. A check counts as selected only where an
// artifact lists it in `scope.checks` (R9.10). Report data is untrusted: the view shows every value as text.
import { ABSOLUTE_ARTIFACTS, findingLayer, isPlain } from '../../../src/report/catalog.js';
import { artifactIndex } from '../../../src/report/classify.js';
import { STATE_WORDS } from './evidence-model.js';
import { typeLabel } from './decide-model.js';

const WORST = ['failed', 'incompatible', 'missing'];
const cap = (value, max) => (value.length > max ? `${value.slice(0, max)}…` : value);
const stateWord = (state) => STATE_WORDS[state] ?? 'unknown state';

// The artifacts of the item or of a cell that say which checks they select (R9.10), of any kind.
const selections = (cell) => Object.values(cell.artifacts ?? {}).filter((index) => Array.isArray(index?.scope?.checks));
// The absolute artifacts of the item and of the viewport in view: { kind, where, index }.
const indexesOf = (target, viewportId) => ABSOLUTE_ARTIFACTS.flatMap((kind) => [null, ...(viewportId === null ? [] : [viewportId])]
	.map((where) => ({ kind, where, index: artifactIndex(target, where, kind) })).filter(({ index }) => index));

/** One line for each absolute result (R9.9): what ran, and in words whether it found something or why there is no result. */
export function absoluteLines(target, viewportId = null) {
	return indexesOf(target, viewportId).map(({ kind, where, index }) => {
		const { checks, violations } = isPlain(index.result) ? index.result : {};
		const ran = Number.isSafeInteger(checks) ? `${checks} ${checks === 1 ? 'check' : 'checks'} ran` : null;
		const complete = index.state === 'complete';
		return {
			key: `${kind} ${where ?? ''}`,
			label: `${typeLabel(kind)} · ${where ?? 'whole item'}`,
			// Only a complete result says that nothing was found (R8.7).
			text: [complete ? null : stateWord(index.state), ran, complete && typeof violations === 'boolean' ? (violations ? 'violations found' : 'no violation found') : null].filter(Boolean).join(' · '),
			incomplete: !complete,
			diagnostic: typeof index.diagnostic === 'string' ? cap(index.diagnostic, 2000) : null,
		};
	});
}

/**
 * The checks of the catalog at the item (R8.6): `fired` lists each check with a finding at any
 * viewport of the item, with its count and how many of them belong to the viewport in view, and `other`
 * the absolute checks without one, or that an override switches off (R8.2). A check that no artifact here selects shows
 * only when the report selects it somewhere else, else it says nothing about this evidence.
 */
export function catalogRows(report, target, viewportId = null) {
	const catalog = isPlain(report?.checks) ? report.checks : {};
	const cells = [target, ...target.viewports];
	const here = cells.filter((cell) => cell === target || cell.id === viewportId).flatMap(selections);
	const others = cells.filter((cell) => cell !== target && cell.id !== viewportId).flatMap(selections);
	const onItem = new Set(cells.flatMap(selections).flatMap((index) => index.scope.checks));
	const inReport = new Set(report.entries.flatMap((entry) => [entry, ...entry.viewports]).flatMap(selections).flatMap((index) => index.scope.checks));
	const counts = new Map(), elsewhere = new Map();
	for (const finding of report.findings) {
		if (finding.targetId !== target.id) continue;
		counts.set(finding.checkId, (counts.get(finding.checkId) ?? 0) + 1);
		if (viewportId !== null && finding.viewportId != null && finding.viewportId !== viewportId) elsewhere.set(finding.checkId, (elsewhere.get(finding.checkId) ?? 0) + 1);
	}
	const overrides = new Map();
	for (const item of report.overrides ?? []) if (!overrides.has(item.checkId) && (!Array.isArray(item.scope?.targets) || item.scope.targets.includes(target.id))) overrides.set(item.checkId, item);
	const fired = [], other = [];
	for (const [id, entry] of Object.entries(catalog)) {
		const count = counts.get(id) ?? 0;
		const away = elsewhere.get(id) ?? 0;
		const override = overrides.get(id);
		if (!count && entry?.basis !== 'absolute') continue;
		if (!count && !override && !onItem.has(id) && !(here.length && inReport.has(id))) continue;
		const scoped = here.filter((index) => index.scope.checks.includes(id));
		const bad = WORST.find((state) => scoped.some((index) => index.state === state));
		// The findings count for the whole item, so an incomplete result at another viewport shows here too (R8.7).
		const badAway = WORST.find((state) => others.some((index) => index.state === state && index.scope.checks.includes(id)));
		const word = [
			count ? `${count} ${count === 1 ? 'finding' : 'findings'}` : null,
			away ? (away === count ? 'only at other viewports' : `${away} of them at other viewports`) : null,
			override ? 'switched off' : bad ? stateWord(bad) : null,
			!count && !override && !bad ? (scoped.length ? 'no finding' : onItem.has(id) ? 'no result here' : 'not selected on this item') : null,
			!override && badAway ? `${stateWord(badAway)} at another viewport` : null,
		].filter(Boolean).join(' · ');
		(count ? fired : other).push({
			// The whole ID (CHECK_ID of the catalog limits it), because a cut one could name two checks.
			id,
			title: cap(typeof entry?.title === 'string' ? entry.title : id, 200),
			layer: findingLayer(report, { layer: entry?.layer }),
			word,
			// A check that has a result only at another viewport has no evidence here (R8.7).
			incomplete: !override && Boolean(bad || badAway || (!count && !scoped.length && onItem.has(id))),
			reason: typeof override?.reason === 'string' ? cap(override.reason, 1000) : null,
			owner: typeof override?.owner === 'string' ? cap(override.owner, 200) : null,
		});
	}
	return { fired, other };
}
