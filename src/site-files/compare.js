// R11.51: compare the site files of run A and run B. `compareRuns` calls `compareSiteFiles` once.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { readSidecar } from '../artifacts/compare.js';
import { PROJECT_TARGET, SITE_FILES_CHECKS } from '../report/catalog.js';
import { settingsHash } from '../config/settings.js';
import { SITE_FILES, SITE_FILE_LIMITS, SITE_FILES_VERSION } from './fetch.js';
import { normalizeSiteFile, compareLines, robotsBlocksAll, boundLines, EVIDENCE_LINES, EVIDENCE_LINE_CHARS, SIDECAR_LINES } from './normalize.js';
import { readSiteFilesEntry, FILE_TITLES } from './schema.js';
import { absoluteFingerprints } from '../allowlist/fingerprint.js';

export const SITE_FILES_COMPARE_TOOL = 'test-kit-site-files-compare';
const compareSettings = settingsHash({ tool: SITE_FILES_COMPARE_TOOL, version: SITE_FILES_VERSION, evidenceLines: EVIDENCE_LINES, sidecarLines: SIDECAR_LINES });

async function readLines(runsRoot, run, name, record) {
	const bytes = Buffer.from(await readSidecar(join(runsRoot, run.id), record.path, SITE_FILE_LIMITS.maxBytes));
	if (bytes.length !== record.bytes || createHash('sha256').update(bytes).digest('hex') !== record.sha256) throw new Error('Stored site file differs from its record.');
	return normalizeSiteFile(new TextDecoder('utf-8').decode(bytes), { name, origin: run.settings.sides[run.side].origin });
}

const lineCount = n => `${n} ${n === 1 ? 'line' : 'lines'}`;
const sideRecord = record => record ? Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'path' && key !== 'sha256')) : null;

// Returns null when neither run stored site files (R5.1). Otherwise the project entry, its findings and catalog entries.
export async function compareSiteFiles({ runsRoot, a, b, output }) {
	if (a.siteFiles === undefined && b.siteFiles === undefined) return null;
	// A design side records nothing (R11.50), so a pair with a design run has no site files to compare.
	if ([a, b].some(run => run.settings?.sides?.[run.side]?.kind === 'design')) return null;
	const entries = [a, b].map(run => run.siteFiles === undefined ? undefined : readSiteFilesEntry(run.siteFiles));
	const artifact = { kind: 'site-files', state: 'complete', scope: { checks: Object.keys(SITE_FILES_CHECKS) } };
	const diagnostics = [];
	if (entries.includes(undefined)) { artifact.state = 'missing'; diagnostics.push(`Run ${entries[0] === undefined ? 'A' : 'B'} stored no site files.`); }
	if (entries.includes(null)) { artifact.state = 'failed'; diagnostics.push('A stored site files entry is invalid.'); }
	const valid = entries.map(entry => entry ?? null);
	if (valid[0] && valid[1] && (valid[0].settingsHash !== valid[1].settingsHash || valid[0].version !== valid[1].version)) { artifact.state = 'incompatible'; diagnostics.push('The site files of the two runs were read with other settings.'); }
	for (const [index, run, key] of [[0, a, 'a'], [1, b, 'b']]) {
		const entry = valid[index];
		if (!entry) continue;
		const src = `runs/${run.id}/site-files.json`;
		await mkdir(dirname(join(output, src)), { recursive: true });
		await writeFile(join(output, src), JSON.stringify({ tool: entry.tool, version: entry.version, settingsHash: entry.settingsHash, ...(entry.stop ? { stop: entry.stop } : {}), files: Object.fromEntries(Object.entries(entry.files).map(([name, record]) => [name, sideRecord(record)])) }));
		artifact[key] = { kind: 'site-files', src, tool: entry.tool, version: entry.version, settingsHash: entry.settingsHash };
		if (entry.stop) { if (artifact.state === 'complete') artifact.state = 'failed'; diagnostics.push(`Run ${key.toUpperCase()}: ${entry.stop.message}`); }
	}
	const findings = [];
	const files = {};
	let changedFiles = 0, absentFiles = 0;
	for (const { name } of SITE_FILES) {
		const records = valid.map(entry => entry?.files[name] ?? null);
		const item = { a: sideRecord(records[0]), b: sideRecord(records[1]), changed: false };
		files[name] = item;
		if (records.some(record => record?.state === 'absent')) absentFiles++;
		for (const [index, record] of records.entries()) if (record?.state === 'failed') {
			if (artifact.state === 'complete') artifact.state = 'failed';
			diagnostics.push(`${FILE_TITLES[name]} of run ${index ? 'B' : 'A'} failed: ${record.reason ?? `HTTP ${record.statusCode}`}.`);
		}
		if (artifact.state === 'incompatible' || records.some(record => !record || record.state === 'failed')) continue;
		const lines = [[], []];
		try { for (const [index, run] of [a, b].entries()) if (records[index].state === 'found') lines[index] = await readLines(runsRoot, run, name, records[index]); }
		catch { if (artifact.state === 'complete') artifact.state = 'failed'; diagnostics.push(`The stored ${FILE_TITLES[name]} is missing or differs from its record.`); continue; }
		if (name === 'robots') {
			item.blocksAll = { a: records[0].state === 'found' ? robotsBlocksAll(lines[0]) : null, b: records[1].state === 'found' ? robotsBlocksAll(lines[1]) : null };
			// R9.8, R9.12: an absolute finding gets its evidence fingerprint, so an allowlist entry can explain it. The text names no
			// run, so the same robots.txt gives the same fingerprint in run A and run B. Each run is hashed on its own.
			for (const [index, run] of [a, b].entries()) if (item.blocksAll[index ? 'b' : 'a']) {
				const finding = { targetId: PROJECT_TARGET, artifact: 'site-files', checkId: 'robots-blocks-all', message: 'robots.txt blocks all crawlers: a User-agent: * group holds Disallow: /.', evidence: { file: 'robots.txt', group: 'User-agent: *', rule: 'Disallow: /' } };
				findings.push({ id: `robots-blocks-all-${index ? 'b' : 'a'}`, ...finding, ...absoluteFingerprints([finding])[0], layer: 'package', runId: run.id, severity: 'warning' });
			}
		}
		// R11.50: a redirected file compares as its state, with no lines. The target origin is a fact of each side, not a difference.
		const stateChanged = records[0].state !== records[1].state;
		const compared = records[0].state === 'found' && records[1].state === 'found' ? compareLines(lines[0], lines[1]) : { changed: false, onlyInA: [], onlyInB: [] };
		if (!stateChanged && !compared.changed) continue;
		item.changed = true; changedFiles++;
		const sidecarA = boundLines(compared.onlyInA, { max: SIDECAR_LINES, chars: EVIDENCE_LINE_CHARS }), sidecarB = boundLines(compared.onlyInB, { max: SIDECAR_LINES, chars: EVIDENCE_LINE_CHARS });
		Object.assign(item, { onlyInA: sidecarA.lines, onlyInB: sidecarB.lines, omittedA: sidecarA.omitted, omittedB: sidecarB.omitted, ...(compared.reordered ? { reordered: true } : {}) });
		const evidenceA = boundLines(compared.onlyInA, { max: EVIDENCE_LINES, chars: EVIDENCE_LINE_CHARS }), evidenceB = boundLines(compared.onlyInB, { max: EVIDENCE_LINES, chars: EVIDENCE_LINE_CHARS });
		const message = stateChanged ? `${FILE_TITLES[name]}: ${records[0].state} in run A, ${records[1].state} in run B.`
			: compared.reordered ? `${FILE_TITLES[name]}: the same lines in another order.` : `${FILE_TITLES[name]}: ${lineCount(compared.onlyInA.length)} only in run A, ${lineCount(compared.onlyInB.length)} only in run B.`;
		findings.push({ id: `site-files-${name}`, targetId: PROJECT_TARGET, artifact: 'site-files', checkId: 'site-files', layer: 'package', severity: 'warning', message,
			evidence: { file: FILE_TITLES[name], stateA: records[0].state, stateB: records[1].state, onlyInA: evidenceA.lines, onlyInB: evidenceB.lines, omittedA: evidenceA.omitted, omittedB: evidenceB.omitted } });
	}
	const changed = changedFiles > 0;
	const src = 'diff/site-files.json';
	await mkdir(dirname(join(output, src)), { recursive: true });
	await writeFile(join(output, src), JSON.stringify({ state: artifact.state, changed, files }));
	artifact.diff = { kind: 'site-files', src, tool: SITE_FILES_COMPARE_TOOL, version: SITE_FILES_VERSION, settingsHash: compareSettings, changed };
	artifact.files = { changed: changedFiles, absent: absentFiles };
	if (diagnostics.length) artifact.diagnostic = diagnostics.join(' ').slice(0, 2000);
	// An incompatible artifact makes no claim (R8.9).
	const kept = artifact.state === 'incompatible' ? [] : findings;
	return { entry: { id: PROJECT_TARGET, kind: 'project', title: 'Project', path: '/', viewports: [], artifacts: { 'site-files': artifact } }, findings: kept, catalog: { ...SITE_FILES_CHECKS }, tool: { name: SITE_FILES_COMPARE_TOOL, version: SITE_FILES_VERSION, settingsHash: compareSettings } };
}
