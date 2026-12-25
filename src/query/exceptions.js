// `query REPORT --exceptions --check ID [--max-targets N]` (R9.23 to R9.25, #526): for one check, the cells where it
// fails against the cells where it matches, and the facts of the report that differ between them. The model is pure and
// shared with the 2.0 viewer (`src/report/exceptions.js`); this file adds the files and the bounds. The report is
// untrusted; `adaptReport` validates it, and every list of the answer is bounded (R11.2). The query writes nothing.
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { dirname, basename, resolve, join } from 'node:path';
import { adaptReport } from '../report/model.js';
import { readSidecar } from '../artifacts/compare.js';
import { LAYER_ARTIFACTS } from '../report/catalog.js';
import { relativePath } from '../report/safe.js';
import { CHECKLESS, EXCEPTIONS_NOTE, MAX_SIDECAR_BYTES, MAX_SIDECARS_BYTES, countCells, exceptionCells, exceptionFacts, hasSteps, readSteps } from '../report/exceptions.js';
import { markCut, wasCut, fitLists } from './bound.js';

export { MAX_SIDECAR_BYTES, MAX_SIDECARS_BYTES };

// R9.25: keys listed in a message.
const MAX_KEYS = 50;
// An ID that a command line can carry as it is: no space, quote or shell character, and not cut (R11.5).
const PLAIN_ID = /^[A-Za-z0-9@][A-Za-z0-9@._-]{0,199}$/;
// The artifacts that `query --artifact` reads (R11.5: `next` names only a command that works).
const QUERY_ARTIFACTS = ['html', 'status', 'content', 'behavior', 'layout', 'lighthouse', ...LAYER_ARTIFACTS, 'lint', 'a11y'];
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

const named = (targetId, viewportId) => ({ targetId: markCut(targetId), viewportId: viewportId === null ? null : markCut(viewportId), ...(wasCut(targetId) || wasCut(viewportId) ? { idTruncated: true } : {}) });

// R9.25, R11.5: the first next line names a command that works for the first failing cell, else the viewer. The report is
// untrusted: an ID goes into a command line only when it holds no character a shell reads.
export function nextCommand(targetId, viewportId, artifact, fallback = 'Open the failing target in the viewer with test-kit serve.') {
	if (artifact === 'site-files') return 'query REPORT --artifact site-files';
	if (QUERY_ARTIFACTS.includes(artifact) && PLAIN_ID.test(targetId) && (viewportId === null || PLAIN_ID.test(viewportId))) {
		return `query REPORT --target ${targetId}${viewportId === null ? '' : ` --viewport ${viewportId}`} --artifact ${artifact}`;
	}
	return fallback;
}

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
		return JSON.parse(bytes.subarray(0, count).toString('utf8'));
	} finally { await handle.close(); }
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
	const cells = exceptionCells(report, check);
	const behavior = hasSteps(check);
	const folder = dirname(path);
	const steps = behavior ? await readSteps(cells, check, (src, { budget }) => readBehaviorSidecar(folder, src, budget)) : null;
	const { facts, hidden, comparable } = exceptionFacts(report, cells, steps?.values ?? null);

	const list = (group) => cells.filter((cell) => cell.group === group).map((cell) => ({ ...named(cell.entry.id, cell.viewportId), findings: cell.findings }));
	const failing = list('failing'), explained = list('explained');
	const first = cells.find((cell) => cell.group === 'failing');
	const next = first ? [nextCommand(first.entry.id, first.viewportId, first.artifact)] : [];
	next.push('Use summary --filter unexplained for every unexplained target.');
	const result = {
		check: markCut(check),
		basis,
		counts: countCells(cells),
		failing: failing.slice(0, maxTargets), failingOmitted: Math.max(0, failing.length - maxTargets),
		explained: explained.slice(0, maxTargets), explainedOmitted: Math.max(0, explained.length - maxTargets),
		facts, factsOmitted: 0,
		hiddenFacts: hidden,
		comparable,
		...(behavior ? { stepsUnread: steps.unread } : {}),
		note: EXCEPTIONS_NOTE,
		next,
	};
	const lists = () => [{ owner: result, key: 'failing', counter: 'failingOmitted' }, { owner: result, key: 'explained', counter: 'explainedOmitted' },
		...result.facts.map((fact) => ({ owner: fact, key: 'values', counter: 'valuesOmitted' })), { owner: result, key: 'facts', counter: 'factsOmitted' }];
	if (!fitLists(result, lists)) throw new Error('The answer exceeds the query byte limit.');
	return result;
}
