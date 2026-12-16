// The delta between two reports (R9.20 to R9.22, #522). Pure: it reads two adapted reports and no run (R4.4).
import { artifactState, artifactClass, artifactIndex, findingsFor } from '../report/classify.js';

export const DELTA_SCHEMA_VERSION = 1;
export const MAX_DELTA_ITEMS = 500;
export const DELTA_COUNT_KEYS = ['fixed', 'new', 'changed', 'open', 'explained', 'unmeasured', 'unchanged', 'added', 'gone', 'skipped'];
// R9.22: the order of the items, so a cut list keeps the new differences first.
const ITEM_ORDER = ['new', 'changed', 'open', 'gone', 'unmeasured', 'explained', 'fixed'];
const NOT_MEASURED = ['oracle', null];

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// A JSON text with sorted keys, so two equal values give equal texts.
function canonical(value) {
	if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
	if (isPlain(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
	return JSON.stringify(value ?? null);
}

const runOf = (report, id) => report.runs.find((run) => isPlain(run) && run.id === id);

// The run IDs of a report: `{ aRunId, bRunId }` of a pair report, `{ runId }` of a subject report.
export function reportRunIds(report) {
	return report.pair ? { aRunId: report.pair.aRunId, bRunId: report.pair.bRunId } : { runId: report.subject.runId };
}

// The group of R12.5, item 8: the kind with the side of each run. The same rule as `reportGroup` of `history --prune`.
export function deltaGroup(report) {
	const side = (id) => runOf(report, id)?.side ?? null;
	return report.pair ? ['pair', report.pair.kind, side(report.pair.aRunId), side(report.pair.bRunId)] : ['subject', report.subject.kind, side(report.subject.runId)];
}

// The runs in their roles: run A with run A, run B with run B, or the one subject run.
const roles = (report) => report.pair ? [['run A', report.pair.aRunId], ['run B', report.pair.bRunId]] : [['the subject run', report.subject.runId]];

function kindsOf(report) {
	const kinds = new Set();
	for (const entry of report.entries) {
		for (const kind of Object.keys(entry.artifacts ?? {})) kinds.add(kind);
		for (const row of entry.viewports) for (const kind of Object.keys(row.artifacts ?? {})) kinds.add(kind);
	}
	return [...kinds].sort();
}

const show = (value) => value === undefined ? 'absent' : canonical(value);

// R9.20: the first condition that fails, as a diagnostic that names both values. `null` when the reports are comparable.
export function incompatibility(a, b) {
	const ga = deltaGroup(a), gb = deltaGroup(b);
	if (canonical(ga) !== canonical(gb)) return `The group differs: A ${canonical(ga)}, B ${canonical(gb)}.`;
	const ta = Date.parse(a.meta.generated), tb = Date.parse(b.meta.generated);
	if (!(ta < tb)) return `Report A is not older than report B: A ${show(a.meta.generated)}, B ${show(b.meta.generated)}.`;
	const rolesA = roles(a), rolesB = roles(b);
	for (const [index, [role, idA]] of rolesA.entries()) {
		const hashA = runOf(a, idA)?.settingsHash, hashB = runOf(b, rolesB[index][1])?.settingsHash;
		// A run with no settingsHash (a report made before schema 4) is never equal.
		if (hashA === undefined || hashB === undefined || hashA !== hashB) return `The settingsHash of ${role} differs: A ${hashA ?? 'absent'}, B ${hashB ?? 'absent'}.`;
	}
	const lists = [
		['target IDs', (report) => report.entries.map((entry) => entry.id).sort()],
		['viewports', (report) => (report.meta.viewports ?? []).map((viewport) => isPlain(viewport) ? viewport.id : viewport).sort()],
		['artifact kinds', kindsOf],
		['meta.scope', (report) => report.meta.scope],
		['meta.skipped', (report) => report.meta.skipped],
	];
	for (const [name, read] of lists) {
		const va = read(a), vb = read(b);
		if (canonical(va) !== canonical(vb)) return `The selection differs in ${name}: A ${show(va)}, B ${show(vb)}.`;
	}
	return null;
}

// Every scope of a report, in report order: one artifact of one cell, or one artifact at target scope (R9.9).
function scopesOf(report) {
	const scopes = [];
	for (const entry of report.entries) {
		for (const kind of Object.keys(entry.artifacts ?? {})) scopes.push([entry.id, null, kind]);
		for (const row of entry.viewports) for (const kind of Object.keys(row.artifacts ?? {})) scopes.push([entry.id, row.id, kind]);
	}
	return scopes;
}

// A selection (R4.5) or skipped cells: then a scope that is absent may be outside the selection.
const recordsSelection = (report) => report.meta.scope !== undefined || (report.meta.skipped ?? 0) > 0;

function side(report, [targetId, viewportId, artifact]) {
	const target = report.entries.find((entry) => entry.id === targetId);
	const index = target ? artifactIndex(target, viewportId, artifact) : undefined;
	if (!target || !index) {
		const row = target && viewportId !== null ? target.viewports.find((item) => item.id === viewportId) : undefined;
		// A row that exists and is not complete may lack the index of a failed capture (a pack index, for example).
		// The row (or, at target scope, the entry) says that the cell is inside the selection of the report (R4.5).
		return { present: false, inside: viewportId === null ? Boolean(target) : Boolean(row), rowIncomplete: Boolean(row) && (row.state ?? (row.error ? 'failed' : 'complete')) !== 'complete' };
	}
	const state = artifactState(target, viewportId, artifact);
	return { present: true, index, state, class: artifactClass(report, target, viewportId, artifact),
		keys: findingsFor(report, targetId, { viewportId, artifact }).map((finding) => canonical(['artifact', 'checkId', 'causeId', 'part', 'property', 'location'].map((key) => finding[key] ?? null))).sort() };
}

// R9.21: the first rule that holds gives the result. `item: false` marks a count without an item.
function statusOf(A, B, a, b) {
	const classA = A.present ? A.class : undefined, classB = B.present ? B.class : undefined;
	if ((A.present && A.state !== 'complete') || (B.present && B.state !== 'complete')) return { status: 'unmeasured' };
	if (A.present && B.present && (A.index.binding === undefined || B.index.binding === undefined || A.index.binding !== B.index.binding)) return { status: 'unmeasured' };
	// A scope absent from a report with a selection: an item only when its cell is inside that selection (R9.22).
	const outside = (side, report) => !side.present && recordsSelection(report) && !side.inside;
	if ((!A.present && recordsSelection(a)) || (!B.present && recordsSelection(b))) return { status: 'unmeasured', item: !outside(A, a) && !outside(B, b) };
	if ((!A.present && A.rowIncomplete) || (!B.present && B.rowIncomplete)) return { status: 'unmeasured' };
	if (classA === 'unexplained' && B.present && NOT_MEASURED.includes(classB)) return { status: 'unmeasured' };
	if (!B.present) return { status: 'gone', item: classA === 'unexplained' };
	if ((NOT_MEASURED.includes(classA) && A.present) || NOT_MEASURED.includes(classB)) {
		if (classA !== 'unexplained' && classB !== 'unexplained') return { status: 'skipped', item: false };
	}
	if (!A.present) return classB === 'unexplained' ? { status: 'new' } : { status: 'added', item: false };
	if (classB === 'unexplained') return classA === 'unexplained' ? { status: canonical(A.keys) === canonical(B.keys) ? 'open' : 'changed' } : { status: 'new' };
	if (classA === 'unexplained' && classB === 'match') return { status: 'fixed' };
	if (['unexplained', 'match'].includes(classA) && classB === 'explained') return { status: 'explained' };
	return { status: 'unchanged', item: false };
}

const ratioOf = (side) => side.present && Number.isFinite(side.index.diff?.ratio) ? side.index.diff.ratio : null;

/**
 * The delta of report B against an earlier report A (R9.20 to R9.22). Both reports are adapted to schema 4.
 * `reportId` is the store ID of report A, or null outside a store.
 */
export function computeDelta(a, b, { reportId = null } = {}) {
	const base = { schemaVersion: DELTA_SCHEMA_VERSION, since: { reportId, generated: a.meta.generated }, runs: { a: reportRunIds(a), b: reportRunIds(b) },
		baselineChanged: Boolean(a.pair && b.pair && a.pair.aRunId !== b.pair.aRunId) };
	const diagnostic = incompatibility(a, b);
	if (diagnostic) return { schemaVersion: base.schemaVersion, state: 'incompatible', diagnostic, since: base.since, runs: base.runs, baselineChanged: base.baselineChanged, counts: null, items: [], itemsOmitted: 0 };
	const counts = Object.fromEntries(DELTA_COUNT_KEYS.map((key) => [key, 0]));
	const seen = new Set();
	const items = [];
	// Report order: the scopes of B, then the scopes that only A has.
	for (const scope of [...scopesOf(b), ...scopesOf(a)]) {
		const key = canonical(scope);
		if (seen.has(key)) continue;
		seen.add(key);
		const A = side(a, scope), B = side(b, scope);
		const { status, item = true } = statusOf(A, B, a, b);
		counts[status] += 1;
		if (!item) continue;
		const [targetId, viewportId, artifact] = scope;
		items.push({ status, targetId, viewportId, artifact, stateA: A.present ? A.state : null, stateB: B.present ? B.state : null,
			classA: A.present ? A.class : null, classB: B.present ? B.class : null, ...(artifact === 'screenshot' ? { ratio: { a: ratioOf(A), b: ratioOf(B) } } : {}) });
	}
	const ordered = items.map((item, index) => ({ item, index })).sort((x, y) => ITEM_ORDER.indexOf(x.item.status) - ITEM_ORDER.indexOf(y.item.status) || x.index - y.index).map(({ item }) => item);
	return { ...base, state: 'complete', counts, items: ordered.slice(0, MAX_DELTA_ITEMS), itemsOmitted: Math.max(0, ordered.length - MAX_DELTA_ITEMS) };
}

// R9.22: no earlier comparable report. `since` and `runs.a` are null, because no report A exists.
export function noEarlierReport(b, diagnostic) {
	return { schemaVersion: DELTA_SCHEMA_VERSION, state: 'incompatible', diagnostic, since: { reportId: null, generated: null }, runs: { a: null, b: reportRunIds(b) }, baselineChanged: false, counts: null, items: [], itemsOmitted: 0 };
}
