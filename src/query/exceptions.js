// `query REPORT --exceptions --check ID [--max-targets N]` (R9.23 to R9.25, #526): for one check, the cells where it
// fails against the cells where it matches, and the facts of the report that differ between them. The report is
// untrusted; `adaptReport` validates it, and every list of the answer is bounded (R11.2). The query writes nothing.
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { dirname, basename, resolve, join } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { comparisonDetail } from '../artifacts/schema.js';
import { relativePath } from '../report/safe.js';
import { artifactState, artifactIndex, findingIsExplained, findingsFor } from '../report/classify.js';
import { behaviorCheckId, LAYER_ARTIFACTS } from '../report/catalog.js';
import { markCut, wasCut, fitLists } from './bound.js';

// The comparisons whose findings have no `checkId` (R8.11).
export const CHECKLESS = Object.freeze(['screenshot', 'html', 'status']);
// R9.24: the facts, in their fixed order. `components` and `steps` are list facts.
export const FACTS = Object.freeze(['viewportId', 'viewportWidth', 'kind', 'group', 'pathPrefix', 'availabilityB', 'components', 'steps']);
const LIST_FACTS = new Set(['components', 'steps']);
const AVAILABILITY = new Set(['ok', 'http-error', 'capture-error', 'unknown']);
// R9.24: the sidecar bounds of the `steps` fact.
export const MAX_SIDECAR_BYTES = 2 * 1024 * 1024;
export const MAX_SIDECARS_BYTES = 64 * 1024 * 1024;
// R9.25: values of one fact, keys listed in a message.
const MAX_VALUES = 20;
const MAX_KEYS = 50;
const MAX_PATH_PREFIX = 64;
// An ID that a command line can carry as it is: no space, quote or shell character, and not cut (R11.5).
const PLAIN_ID = /^[A-Za-z0-9@][A-Za-z0-9@._-]{0,199}$/;
// The artifacts that `query --artifact` reads (R11.5: `next` names only a command that works).
const QUERY_ARTIFACTS = ['html', 'status', 'content', 'behavior', 'layout', 'lighthouse', ...LAYER_ARTIFACTS, 'lint', 'a11y'];
export const EXCEPTIONS_NOTE = 'The facts describe a correlation between the cells where the check fails and where it matches, not a cause.';
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

const named = (targetId, viewportId) => ({ targetId: markCut(targetId), viewportId: viewportId === null ? null : markCut(viewportId), ...(wasCut(targetId) || wasCut(viewportId) ? { idTruncated: true } : {}) });

// The first segment of a path: `/blog` for `/blog/post`, `/` for the root (R9.24). A path that is not a string has none.
function pathPrefix(path) {
	if (typeof path !== 'string') return null;
	const segment = path.split(/[?#]/)[0].split('/').find((part) => part !== '');
	return segment === undefined ? '/' : `/${segment}`.slice(0, MAX_PATH_PREFIX);
}

// Does an artifact index select the check? A catalog check: `scope.checks` lists it (R9.10). An index without `scope`
// makes no claim (a version 2 report, R9.1): it counts when its kind can hold the check.
function selects(kind, index, check, kinds) {
	if (CHECKLESS.includes(check)) return kind === check;
	if (Array.isArray(index?.scope?.checks)) return index.scope.checks.includes(check);
	return kinds.has(kind);
}

// The rule of `artifactClass`: a content artifact or an absolute result with no executed check has no class.
const ranNoCheck = (kind, index) => (kind === 'content' || index?.result) && !((index?.diff?.checks ?? index?.result?.checks) > 0);

// R9.25, R11.5: the first next line names a command that works for the first failing cell, else the viewer. The report is
// untrusted: an ID goes into a command line only when it holds no character a shell reads.
export function nextCommand(targetId, viewportId, artifact, fallback = 'Open the failing target in the viewer with test-kit serve.') {
	if (artifact === 'site-files') return 'query REPORT --artifact site-files';
	if (QUERY_ARTIFACTS.includes(artifact) && PLAIN_ID.test(targetId) && (viewportId === null || PLAIN_ID.test(viewportId))) {
		return `query REPORT --target ${targetId}${viewportId === null ? '' : ` --viewport ${viewportId}`} --artifact ${artifact}`;
	}
	return fallback;
}

const findingOf = (check) => (finding) => CHECKLESS.includes(check) ? finding.artifact === check && finding.checkId == null : finding.checkId === check;

// Reads one behavior comparison sidecar: a plain relative path inside the folder of the report, no symbolic link in the
// path, a regular file of at most 2 MiB. `budget` counts the bytes of all sidecars. Throws on any failed check.
async function readBehaviorSidecar(folder, path, budget) {
	if (!relativePath(path)) throw new Error('unsafe path');
	let current = folder;
	const parts = path.split('/');
	for (const [index, part] of parts.entries()) {
		current = join(current, part);
		const entry = await lstat(current);
		if (entry.isSymbolicLink()) throw new Error('symbolic link');
		if (index < parts.length - 1 ? !entry.isDirectory() : !entry.isFile()) throw new Error('not a regular file');
	}
	const handle = await open(current, READ_FLAGS);
	try {
		const info = await handle.stat();
		if (!info.isFile() || info.size > MAX_SIDECAR_BYTES) throw new Error('size');
		if (budget.read + info.size > MAX_SIDECARS_BYTES) { budget.over = true; throw new Error('bound'); }
		budget.read += info.size;
		const bytes = Buffer.alloc(info.size + 1);
		let count = 0;
		while (count < bytes.length) {
			const { bytesRead } = await handle.read(bytes, count, bytes.length - count, null);
			if (!bytesRead) break;
			count += bytesRead;
		}
		if (count !== info.size) throw new Error('changed');
		return comparisonDetail('behavior', JSON.parse(bytes.subarray(0, count).toString('utf8')));
	} finally { await handle.close(); }
}

// R9.23: each cell of the check in report order, with its group and its findings of the check.
function cellsOf(report, check) {
	const isOfCheck = findingOf(check);
	const findings = report.findings.filter(isOfCheck);
	// The kinds of artifact that can hold the check: of its findings, and of the indexes whose scope lists it.
	const kinds = new Set(findings.map((finding) => finding.artifact));
	for (const entry of report.entries) for (const artifacts of [entry.artifacts, ...(entry.viewports ?? []).map((row) => row.artifacts)]) {
		for (const [kind, index] of Object.entries(artifacts ?? {})) if (index?.scope?.checks?.includes?.(check)) kinds.add(kind);
	}
	const cells = [];
	for (const entry of report.entries) {
		const scopes = [...(entry.viewports ?? []).map((row) => ({ viewportId: row.id, row, artifacts: row.artifacts ?? {} })), { viewportId: null, row: null, artifacts: entry.artifacts ?? {} }];
		for (const { viewportId, row, artifacts } of scopes) {
			const selected = Object.entries(artifacts).filter(([kind, index]) => selects(kind, index, check, kinds));
			if (!selected.length) continue;
			// The findings of the cell, as the shared classifier reads them (R11.6): at viewport scope a finding of a
			// viewport artifact with no `viewportId` counts for every viewport; at target scope only a finding with no
			// `viewportId` of an artifact selected there.
			const own = viewportId === null
				? findings.filter((finding) => finding.targetId === entry.id && finding.viewportId == null && selected.some(([kind]) => kind === finding.artifact))
				: findingsFor({ findings }, entry.id, { viewportId });
			const scoped = selected.some(([, index]) => Array.isArray(index?.scope?.checks)) || CHECKLESS.includes(check);
			let group;
			// R8.7, R11.6: an artifact that is not complete, or that ran no check (an empty check set), measured nothing.
			if (selected.some(([kind]) => artifactState(entry, viewportId, kind) !== 'complete' || ranNoCheck(kind, artifactIndex(entry, viewportId, kind)))) group = 'unmeasured';
			// R11.6: a target that judges by oracle has the class oracle, never match or unexplained.
			else if (entry.judge === 'oracle') group = 'unmeasured';
			else if (own.some((finding) => !findingIsExplained(report, finding))) group = 'failing';
			else if (own.length) group = 'explained';
			// An index without scope makes no claim of selection: no finding there is not a match (R9.23).
			// Equal status evidence is not proof of a match (R6.1): a status cell with no finding has no class.
			else group = scoped && check !== 'status' ? 'matching' : 'unmeasured';
			cells.push({ entry, row, viewportId, group, findings: own.length, artifact: selected[0][0] });
		}
	}
	return cells;
}

// R9.24: the facts of one cell, from the report only; `steps` from the behavior sidecar of the cell.
function factsOf(report, cell) {
	const { entry, row, viewportId } = cell;
	const width = viewportId === null ? null : report.meta?.viewports?.find?.((item) => item?.id === viewportId)?.width;
	const availability = report.pair && row ? row.availability?.b : undefined;
	const components = row?.components?.b?.state === 'complete' ? row.components.b.items.map((item) => item.id) : null;
	return {
		viewportId,
		viewportWidth: Number.isFinite(width) ? width : null,
		kind: typeof entry.kind === 'string' ? entry.kind : null,
		group: typeof entry.group === 'string' ? entry.group : null,
		pathPrefix: pathPrefix(entry.path),
		availabilityB: AVAILABILITY.has(availability) ? availability : null,
		components,
	};
}

// Counts each value of each fact per group. A list fact counts each item; a fact a cell does not hold is the value null.
function tally(cells, names) {
	const facts = new Map(names.map((name) => [name, new Map()]));
	for (const cell of cells) for (const name of names) {
		const value = cell.facts[name];
		const values = LIST_FACTS.has(name) && Array.isArray(value) ? [...new Set(value)] : [value];
		for (const item of values) {
			const key = JSON.stringify(item);
			const counts = facts.get(name);
			if (!counts.has(key)) counts.set(key, { value: item, failing: 0, matching: 0 });
			counts.get(key)[cell.group] += 1;
		}
	}
	return facts;
}

export async function queryExceptions(reportPath, { check, maxTargets = 50 } = {}) {
	if (!Number.isInteger(maxTargets) || maxTargets < 1 || maxTargets > 1000) throw new Error('maxTargets must be an integer from 1 to 1000.');
	if (typeof check !== 'string' || !check) throw new Error('query --exceptions needs --check ID.');
	const path = resolve(reportPath);
	const report = adaptReport(JSON.parse(await readSidecar(dirname(path), basename(path), 16_000_000)));
	const catalog = report.checks ?? {};
	if (!CHECKLESS.includes(check) && !Object.hasOwn(catalog, check)) {
		const keys = [...CHECKLESS, ...Object.keys(catalog)];
		const shown = keys.slice(0, MAX_KEYS).map((key) => markCut(key, 128));
		throw new Error(`Unknown check. The report knows: ${shown.join(', ')}${keys.length > MAX_KEYS ? ` and ${keys.length - MAX_KEYS} more` : ''}.`);
	}
	const basis = CHECKLESS.includes(check) ? 'relative' : catalog[check].basis;
	const cells = cellsOf(report, check);
	const counts = { failing: 0, explained: 0, matching: 0, unmeasured: 0 };
	for (const cell of cells) counts[cell.group] += 1;

	// The facts compare the failing and the matching cells.
	const compared = cells.filter((cell) => cell.group === 'failing' || cell.group === 'matching');
	for (const cell of compared) cell.facts = factsOf(report, cell);
	const behavior = check.startsWith('behavior.');
	let stepsUnread = 0;
	if (behavior) {
		const budget = { read: 0, over: false };
		const folder = dirname(path);
		for (const cell of compared) {
			cell.facts.steps = null;
			const src = cell.row?.artifacts?.behavior?.diff?.src;
			if (budget.over || typeof src !== 'string') { stepsUnread += 1; continue; }
			try {
				const detail = await readBehaviorSidecar(folder, src, budget);
				cell.facts.steps = detail.steps.filter((step) => step.contract && behaviorCheckId(step.contract) === check && (step.state === 'changed' || step.state === 'failed')).map((step) => step.id);
			} catch { stepsUnread += 1; }
		}
	}
	const names = FACTS.filter((name) => name !== 'steps' || behavior);
	const tallied = tally(compared, names);
	const comparable = counts.failing > 0 && counts.matching > 0;
	// Shares compare as integers: failing / F against matching / M.
	const F = counts.failing, M = counts.matching;
	const hidden = [], shown = [];
	for (const name of names) {
		const values = [...tallied.get(name).values()];
		if (comparable && values.every((item) => item.failing * M === item.matching * F)) { hidden.push(name); continue; }
		const spread = comparable ? Math.max(...values.map((item) => Math.abs(item.failing / F - item.matching / M))) : 0;
		values.sort((x, y) => y.failing - x.failing || y.matching - x.matching);
		const listed = values.slice(0, MAX_VALUES).map((item) => ({ value: typeof item.value === 'string' ? markCut(item.value) : item.value, failing: item.failing, matching: item.matching }));
		shown.push({ name, spread, fact: { name, values: listed, ...(values.length > MAX_VALUES ? { valuesOmitted: values.length - MAX_VALUES } : {}) } });
	}
	// The fact that most separates the groups comes first; equal facts keep their fixed order.
	if (comparable) shown.sort((x, y) => y.spread - x.spread);

	const list = (group) => cells.filter((cell) => cell.group === group).map((cell) => ({ ...named(cell.entry.id, cell.viewportId), findings: cell.findings }));
	const failing = list('failing'), explained = list('explained');
	const first = cells.find((cell) => cell.group === 'failing');
	const next = first ? [nextCommand(first.entry.id, first.viewportId, first.artifact)] : [];
	next.push('Use summary --filter unexplained for every unexplained target.');
	const result = {
		check: markCut(check),
		basis,
		counts,
		failing: failing.slice(0, maxTargets), failingOmitted: Math.max(0, failing.length - maxTargets),
		explained: explained.slice(0, maxTargets), explainedOmitted: Math.max(0, explained.length - maxTargets),
		facts: shown.map((item) => item.fact), factsOmitted: 0,
		hiddenFacts: hidden,
		comparable,
		...(behavior ? { stepsUnread } : {}),
		note: EXCEPTIONS_NOTE,
		next,
	};
	const lists = () => [{ owner: result, key: 'failing', counter: 'failingOmitted' }, { owner: result, key: 'explained', counter: 'explainedOmitted' },
		...result.facts.map((fact) => ({ owner: fact, key: 'values', counter: 'valuesOmitted' })), { owner: result, key: 'facts', counter: 'factsOmitted' }];
	if (!fitLists(result, lists)) throw new Error('The answer exceeds the query byte limit.');
	return result;
}
