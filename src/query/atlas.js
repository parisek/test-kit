// `tests --page ID` and `tests --atlas` (R11.32, #577): one page, or the rows of the Tests atlas (R10.63), with the
// history walk and the time against the median (R10.60, R10.62). The facts come from the pure functions of
// `src/report/atlas.js`, which the viewer uses too (R11.6). It writes nothing, takes no lock and sends no request.
import { resolve } from 'node:path';
import { resolveStore } from '../workflow/index.js';
import { atlasModel, lastFinished } from '../report/atlas.js';
import { COMPONENT_ID, storeRoot, walkReports, reportTarget, readHistory, historyList, targetHistory, cutHistory } from './inventory.js';
import { markCut, wasCut, fitLists, outputBytes, OUTPUT_BYTE_LIMIT } from './bound.js';

export const MAX_ROWS = 200;
// R11.32: at most 100 items of the component map for each viewport and side.
export const MAX_MAP_ITEMS = 100;
// R11.2: at most 200 "cannot run" rows, with `cannotRunOmitted`.
export const MAX_CANNOT_RUN = 200;

// The history walk reads a report without the time rule of R9.20, so `meta.generated` is untrusted text here: an ISO
// time in UTC, or null (R11.2).
const isoTime = (value) => (typeof value === 'string' && value.length <= 30 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : null);
const named = (id) => ({ targetId: markCut(id), ...(wasCut(id) ? { idTruncated: true } : {}) });

// R11.32 `--page`: the configured part of one page target, from a normalized configuration. Pure.
export function configuredPage(config, pageId) {
	const target = config.targets.find((item) => item.kind === 'page' && item.id === pageId);
	return {
		targets: target ? [{ targetId: target.id, paths: target.paths ?? (target.path !== undefined ? target.path : null), selector: target.selector !== undefined,
			layoutParts: (target.layout?.parts ?? []).map((part) => part.id), expectText: target.expectText?.length ?? 0 }] : [],
		...(config.targetSource ? { targetSource: true, note: 'With targetSource the targets exist only in a run. See results.' } : {}),
		artifacts: [...config.artifacts], checks: [...config.checks], packs: [...(config.packs ?? [])],
	};
}

// R11.32 `--page`: the component map of a page in one report (R6.51), for each viewport and side. Pure.
export function pageMap(report, entry) {
	const sides = report.pair ? ['a', 'b'] : ['b'];
	const map = [];
	for (const row of entry.viewports) {
		for (const side of sides) {
			const value = row.components?.[side];
			if (row.components === undefined) { map.push({ viewportId: markCut(row.id), side, state: 'not-recorded' }); continue; }
			if (value === null || value === undefined) { map.push({ viewportId: markCut(row.id), side, state: 'missing', items: [], omitted: 0 }); continue; }
			map.push({ viewportId: markCut(row.id), side, state: value.state, items: value.items.slice(0, MAX_MAP_ITEMS),
				omitted: (value.omitted ?? 0) + Math.max(0, value.items.length - MAX_MAP_ITEMS) });
		}
	}
	return map;
}

async function loadConfigured(configPath, explicit, build) {
	const { loadConfig } = await import('../config/index.js');
	try { return build((await loadConfig(configPath)).config); }
	catch (error) {
		// Without --config, a missing default configuration leaves the part empty. A named file must load.
		if (explicit || error?.code !== 'ENOENT') throw error;
		return null;
	}
}

export async function pageInventory({ page, config, store, last = 5, cwd = process.cwd(), limits } = {}) {
	if (typeof page !== 'string' || !COMPONENT_ID.test(page)) throw new Error('--page must be a safe ID: 1 to 64 letters, digits, _ or -, starting with a letter or digit.');
	if (!Number.isInteger(last) || last < 1 || last > 20) throw new Error('--last must be an integer from 1 to 20.');
	// A test can lower the byte limit of R11.2 to reach the cuts.
	const limit = limits?.output ?? OUTPUT_BYTE_LIMIT;
	const configPath = resolve(cwd, config ?? 'test-kit.config.json');
	const configured = await loadConfigured(configPath, config !== undefined, (value) => configuredPage(value, page));
	const storePath = await storeRoot(resolveStore({ config: configPath, store }));
	const walk = await walkReports(storePath, { last, limits });
	const results = walk.found.map(({ reportId, report }) => {
		const entry = report.entries.find((item) => item.kind === 'page' && item.id === page);
		const sides = report.pair ? report.runs.map((run) => run.side) : report.runs.slice(0, 1).map((run) => run.side);
		return { reportId, generated: report.meta.generated, kind: report.pair?.kind ?? 'single-run', sides, targets: entry ? [reportTarget(report, entry, {})] : [] };
	});
	const { history, reportsOmitted: historyReportsOmitted } = await readHistory(storePath, { limits });
	const newest = lastFinished(history);
	const entry = newest < 0 ? null : history[newest].report.entries.find((item) => item.kind === 'page' && item.id === page);
	// R11.32: exit 0 when the last finished run of the walk holds the page, else 1 with a message.
	if (!entry) throw new Error(newest < 0 ? 'No report of the store could be read. Run a comparison first.' : `The last finished run (${history[newest].reportId}) holds no page ${page}.`);
	const answer = { page, configured, results, reportsSkipped: walk.reportsSkipped, reportsOmitted: walk.reportsOmitted, resultsOmitted: 0,
		lastFinished: history[newest].reportId, components: pageMap(history[newest].report, entry),
		history: historyList(history), historyReportsOmitted, historyOmitted: 0, ...targetHistory(history, page) };
	// R11.32: remove the oldest report of `history` first, then cut as R11.31 says.
	cutHistory(answer, () => [answer], limit);
	while (outputBytes(answer) > limit && answer.results.length) { answer.results.pop(); answer.resultsOmitted++; }
	if (!fitLists(answer, () => answer.components.map((side) => ({ owner: side, key: 'items', counter: 'omitted' })), limit)) throw new Error('The answer exceeds the query byte limit.');
	return answer;
}

export async function atlasInventory({ config, store, cwd = process.cwd(), limits } = {}) {
	const limit = limits?.output ?? OUTPUT_BYTE_LIMIT;
	const configPath = resolve(cwd, config ?? 'test-kit.config.json');
	const storePath = resolveStore({ config: configPath, store });
	const { history, reportsOmitted } = await readHistory(storePath, { limits });
	const newest = lastFinished(history);
	// R11.32: exit 0 when the walk holds a report that is not a gap, else 1 with a message.
	if (newest < 0) throw new Error('No report of the store could be read. Run a comparison first.');
	const report = history[newest].report;
	const model = atlasModel(report);
	const rows = model.rows.map((row) => ({ ...named(row.targetId), kind: row.kind,
		// R11.32: `cells` maps each test type that the row indexes. A column the row does not index is "not selected".
		cells: Object.fromEntries(Object.entries(row.cells).filter(([, cell]) => cell.state !== 'not-selected')), ...targetHistory(history, row.targetId) }));
	const answer = { lastFinished: history[newest].reportId, generated: isoTime(report.meta.generated), columns: model.columns,
		rows: rows.slice(0, MAX_ROWS), rowsOmitted: Math.max(0, rows.length - MAX_ROWS),
		cannotRun: model.cannotRun.slice(0, MAX_CANNOT_RUN), cannotRunOmitted: Math.max(0, model.cannotRun.length - MAX_CANNOT_RUN), project: model.project, notSelected: model.notSelected,
		history: historyList(history), reportsOmitted,
		note: 'time is measured on the machine of each run; slower than usual is a change of time, never a regression' };
	// R11.32: when the answer does not fit R11.2, remove rows from the end.
	while (outputBytes(answer) > limit && answer.rows.length) { answer.rows.pop(); answer.rowsOmitted++; }
	while (outputBytes(answer) > limit && answer.cannotRun.length) { answer.cannotRun.pop(); answer.cannotRunOmitted++; }
	if (outputBytes(answer) > limit) throw new Error('The answer exceeds the query byte limit.');
	return answer;
}
