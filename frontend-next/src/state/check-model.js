// Pure model of the rest of the check list of an item (R10.30, R8.6, R8.7, R9.9, R4.4), next to its findings: the state
// of each absolute result, and the checks of the catalog without a finding. A check counts as selected only where an
// artifact lists it in `scope.checks` (R9.10). Report data is untrusted: the view shows every value as text.
import { ABSOLUTE_ARTIFACTS, findingLayer, isPlain } from '../../../src/report/catalog.js';
import { artifactIndex } from '../../../src/report/classify.js';
import { STATE_WORDS } from './evidence-model.js';
import { typeLabel } from './decide-model.js';

// The artifact kinds that can hold an absolute check.
const KINDS = [...ABSOLUTE_ARTIFACTS, 'content', 'lighthouse'];
const WORST = ['failed', 'incompatible', 'missing'];
const cap = (value, max) => (value.length > max ? `${value.slice(0, max)}…` : value);
const stateWord = (state) => STATE_WORDS[state] ?? 'unknown state';

// The artifacts of the item and of the viewport in view: { kind, where, index }.
const indexesOf = (target, viewportId, kinds) => kinds.flatMap((kind) => [null, ...(viewportId === null ? [] : [viewportId])]
	.map((where) => ({ kind, where, index: artifactIndex(target, where, kind) })).filter(({ index }) => index));

/** One line for each absolute result (R9.9): what ran, and in words whether it found something or why there is no result. */
export function absoluteLines(target, viewportId = null) {
	return indexesOf(target, viewportId, ABSOLUTE_ARTIFACTS).map(({ kind, where, index }) => {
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
 * The checks of the catalog that have no finding here, or that an override switches off (R8.2): `{ found, rows }`. `found`
 * says that a check of the catalog has a finding here. A check that no artifact here selects shows only when the report
 * selects it on another item, else it says nothing about this evidence.
 */
export function catalogRows(report, target, viewportId = null) {
	const catalog = isPlain(report?.checks) ? report.checks : {};
	const here = indexesOf(target, viewportId, KINDS).filter(({ index }) => Array.isArray(index.scope?.checks));
	const selected = new Set();
	for (const entry of report.entries) for (const row of [entry, ...entry.viewports]) for (const kind of KINDS) for (const id of row.artifacts?.[kind]?.scope?.checks ?? []) selected.add(id);
	const fired = new Set(report.findings.filter((finding) => finding.targetId === target.id && KINDS.includes(finding.artifact)
		&& (viewportId === null || finding.viewportId == null || finding.viewportId === viewportId)).map((finding) => finding.checkId));
	const overrides = new Map();
	for (const item of report.overrides ?? []) if (!overrides.has(item.checkId) && (!Array.isArray(item.scope?.targets) || item.scope.targets.includes(target.id))) overrides.set(item.checkId, item);
	const rows = [];
	let found = false;
	for (const [id, entry] of Object.entries(catalog)) {
		if (entry?.basis !== 'absolute') continue;
		const override = overrides.get(id);
		if (fired.has(id)) found = true;
		if (fired.has(id) && !override) continue;
		const scoped = here.filter(({ index }) => index.scope.checks.includes(id));
		if (!override && !scoped.length && !(here.length && selected.has(id))) continue;
		const bad = WORST.find((state) => scoped.some(({ index }) => index.state === state));
		rows.push({
			id: cap(id, 120),
			title: cap(typeof entry.title === 'string' ? entry.title : id, 200),
			layer: findingLayer(report, { layer: entry.layer }),
			word: override ? 'switched off' : bad ? stateWord(bad) : scoped.length ? 'no finding' : 'not selected on this item',
			incomplete: !override && Boolean(bad),
			reason: typeof override?.reason === 'string' ? cap(override.reason, 1000) : null,
			owner: typeof override?.owner === 'string' ? cap(override.owner, 200) : null,
		});
	}
	return { found, rows };
}
