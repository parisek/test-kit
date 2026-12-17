// `tests --component ID [--config FILE] [--store PATH] [--last N]` (R11.30, R11.31, #524): the test inventory of one
// component, from the configuration and the newest reports of the store. It writes nothing, takes no lock, sends no
// request, and never loads a behavior contract (project code). Report data is untrusted: every list is bounded.
import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { resolveStore } from '../workflow/index.js';
import { readReportFile, MAX_REPORT_BYTES } from '../delta/store.js';
import { CAPTURE_RUN_ID } from './durations.js';
import { cellClass, cellState, targetClass, findingsFor, findingIsExplained } from '../report/classify.js';
import { BEHAVIOR_PREFIX } from '../report/catalog.js';
import { markCut, wasCut, fitLists, outputBytes, OUTPUT_BYTE_LIMIT } from './bound.js';

// R11.30: a safe ID (R13.52).
export const COMPONENT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
// R11.31: the walk and the answer.
export const MAX_FOLDERS = 200;
export const MAX_WALK_BYTES = 64 * 1024 * 1024;
const MAX_TARGETS = 50;
const NO_SOURCE_TARGETS = 'With targetSource the targets exist only in a run. See results.';

// The targets of a component: kind `component`, ID equal to the component or a variant `ID--...` (R13.52).
// A prefix match can be a variant or another component whose ID holds `--`, so it says so.
export function componentMatch(targetId, component) {
	if (targetId === component) return {};
	return typeof targetId === 'string' && targetId.startsWith(`${component}--`) ? { byPrefix: true } : null;
}

// R11.30: the `configured` part, from a normalized configuration. Pure.
export function configuredInventory(config, component) {
	const targets = [];
	for (const target of config.targets) {
		const match = target.kind === 'component' ? componentMatch(target.id, component) : null;
		if (!match) continue;
		targets.push({ targetId: target.id, ...match, paths: target.paths ?? (target.path !== undefined ? target.path : null),
			selector: target.selector !== undefined, layoutParts: (target.layout?.parts ?? []).map((part) => part.id), expectText: target.expectText?.length ?? 0 });
	}
	return {
		targets: targets.slice(0, MAX_TARGETS), targetsOmitted: Math.max(0, targets.length - MAX_TARGETS),
		...(config.targetSource ? { targetSource: true, note: NO_SOURCE_TARGETS } : {}),
		artifacts: [...config.artifacts], checks: [...config.checks], packs: [...(config.packs ?? [])],
		found: targets.length,
	};
}

// The class of a finding by the shared rules (R11.6).
const findingClass = (report, target, finding) => target.judge === 'oracle' ? 'oracle' : findingIsExplained(report, finding) ? 'explained' : 'unexplained';
const named = (id) => ({ id: markCut(id), ...(wasCut(id) ? { idTruncated: true } : {}) });

// R11.30: one target of the component in one report. Pure.
export function reportTarget(report, entry, match) {
	const viewports = entry.viewports.map((row) => ({ viewportId: markCut(row.id), ...(wasCut(row.id) ? { idTruncated: true } : {}),
		class: cellClass(report, entry, row.id), state: cellState(entry, row.id), durations: row.durations ?? null }));
	const artifacts = [];
	for (const row of entry.viewports) for (const [kind, index] of Object.entries(row.artifacts ?? {})) artifacts.push({ artifact: kind, viewportId: markCut(row.id), state: index?.state ?? 'missing' });
	for (const [kind, index] of Object.entries(entry.artifacts ?? {})) artifacts.push({ artifact: kind, viewportId: null, state: index?.state ?? 'missing' });
	// Check IDs come from the untrusted report: a map without a prototype keeps `constructor` and others as plain keys.
	const checks = Object.create(null);
	for (const finding of findingsFor(report, entry.id)) {
		const id = typeof finding.checkId === 'string' ? finding.checkId : finding.artifact;
		checks[id] ??= { unexplained: 0, explained: 0, oracle: 0 };
		checks[id][findingClass(report, entry, finding)]++;
	}
	const contracts = new Set();
	for (const row of entry.viewports) for (const id of row.artifacts?.behavior?.scope?.checks ?? []) {
		if (typeof id === 'string' && id.startsWith(BEHAVIOR_PREFIX)) contracts.add(id.slice(BEHAVIOR_PREFIX.length));
	}
	const { id, idTruncated } = named(entry.id);
	return { targetId: id, ...(idTruncated ? { idTruncated } : {}), ...match, class: targetClass(report, entry), viewports, artifacts, checks, contracts: [...contracts].sort() };
}

// R11.30: one report of `results`. Pure.
export function reportInventory(report, reportId, component) {
	const sides = report.pair ? report.runs.map((run) => run.side) : report.runs.slice(0, 1).map((run) => run.side);
	const targets = [];
	for (const entry of report.entries) {
		const match = entry.kind === 'component' ? componentMatch(entry.id, component) : null;
		if (match) targets.push(reportTarget(report, entry, match));
	}
	return { reportId, generated: report.meta.generated, kind: report.pair?.kind ?? 'single-run', sides,
		targets: targets.slice(0, MAX_TARGETS), targetsOmitted: Math.max(0, targets.length - MAX_TARGETS), found: targets.length };
}

// R11.31: the newest report folders, newest first by report ID, at most 200 and 64 MiB. A file that fails a check is
// skipped and does not count toward N.
export async function walkReports(storePath, { last, limits = {} }) {
	const maxFolders = limits.folders ?? MAX_FOLDERS, maxBytes = limits.bytes ?? MAX_WALK_BYTES, maxReport = limits.report ?? MAX_REPORT_BYTES;
	const folder = join(storePath, 'reports');
	let names = [];
	try {
		const info = await lstat(folder);
		if (info.isDirectory() && !info.isSymbolicLink()) names = (await readdir(folder)).filter((name) => CAPTURE_RUN_ID.test(name));
	} catch (error) { if (error?.code !== 'ENOENT') throw error; }
	names.sort().reverse();
	const found = [];
	let read = 0, reportsSkipped = 0, reportsOmitted = 0;
	const window = names.slice(0, maxFolders);
	for (const [index, name] of window.entries()) {
		if (found.length >= last) break;
		if (read >= maxBytes) { reportsOmitted = window.length - index; break; }
		const path = join(folder, name, 'report.json');
		// R11.31: a file above the limit of one report is skipped and counted. Its size decides before the budget does,
		// because the reader gives the same error for both limits. The reader checks the size again when it opens the file.
		const info = await lstat(path).catch(() => null);
		if (info?.isFile() && info.size > maxReport) { reportsSkipped++; continue; }
		try {
			const { report, bytes } = await readReportFile(path, { roots: [storePath], maxBytes: Math.min(maxReport, maxBytes - read) });
			read += bytes;
			found.push({ reportId: name, report });
		} catch (error) {
			// A file above the rest of the budget stops the walk: the budget bounds the bytes.
			if (error.message === 'The report exceeds the size limit.') { reportsOmitted = window.length - index; break; }
			read += error.bytes ?? 0;
			reportsSkipped++;
		}
	}
	return { found, reportsSkipped, reportsOmitted };
}

export async function testInventory({ component, config, store, last = 5, cwd = process.cwd(), limits } = {}) {
	if (typeof component !== 'string' || !COMPONENT_ID.test(component)) throw new Error('--component must be a safe ID: 1 to 64 letters, digits, _ or -, starting with a letter or digit.');
	if (!Number.isInteger(last) || last < 1 || last > 20) throw new Error('--last must be an integer from 1 to 20.');
	const configPath = resolve(cwd, config ?? 'test-kit.config.json');
	const { loadConfig } = await import('../config/index.js');
	let configured;
	try { configured = configuredInventory((await loadConfig(configPath)).config, component); }
	catch (error) {
		// Without --config, a missing default configuration leaves the part empty. A named file must load.
		if (config !== undefined || error?.code !== 'ENOENT') throw error;
		configured = null;
	}
	const storePath = resolveStore({ config: configPath, store });
	const walk = await walkReports(storePath, { last, limits });
	const results = walk.found.map(({ reportId, report }) => reportInventory(report, reportId, component));
	const held = (configured?.found ?? 0) + results.reduce((sum, item) => sum + item.found, 0);
	// R11.31: exit 1 with a message when neither the configuration nor a read report holds a target of the component.
	if (!held) throw new Error(`No target of component ${component} in the configuration or in the ${results.length} newest reports of the store.`);
	const answer = { component, configured: configured && (({ found, ...rest }) => rest)(configured), results: results.map(({ found, ...rest }) => rest),
		reportsSkipped: walk.reportsSkipped, reportsOmitted: walk.reportsOmitted, resultsOmitted: 0,
		next: `query REPORT --components --component ${component} lists the pages that use the component (R6.52).` };
	// R11.31: when the answer does not fit, remove the oldest report of `results` first, then the last configured targets.
	while (outputBytes(answer) > OUTPUT_BYTE_LIMIT && answer.results.length) { answer.results.pop(); answer.resultsOmitted++; }
	if (answer.configured && !fitLists(answer, () => [{ owner: answer.configured, key: 'targets', counter: 'targetsOmitted' }])) throw new Error('The answer exceeds the query byte limit.');
	if (outputBytes(answer) > OUTPUT_BYTE_LIMIT) throw new Error('The answer exceeds the query byte limit.');
	return answer;
}
