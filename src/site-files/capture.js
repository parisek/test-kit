// R11.50: the capture hook of the site files. `capture` calls `splitSiteFiles` once and `runSiteFiles` before the first cell.
import { captureSiteFiles } from './fetch.js';

// `site-files` is an artifact of the run, not of a cell. The cells, the settings hash and run.settings see the other artifacts only.
export function splitSiteFiles(config) {
	if (!config.artifacts.includes('site-files')) return { config, selected: false };
	const artifacts = config.artifacts.filter(kind => kind !== 'site-files');
	if (!artifacts.length) throw new Error('site-files needs at least one other artifact, for example screenshot.');
	return { config: { ...config, artifacts }, selected: true };
}

// Stores `run.siteFiles` and its tool entry, writes run.json, and returns true when a remote edge stops the run (R3.6).
export async function runSiteFiles({ selected, run, runDir, side, write, send, timeoutMs }) {
	if (!selected) return false;
	const { entry, edge } = await captureSiteFiles({ runDir, side, send, timeoutMs });
	if (edge) entry.stop = { code: 'REMOTE_EDGE_STOP', message: `The remote edge stops the run: ${edge}.` };
	run.siteFiles = entry;
	run.tools.push({ name: entry.tool, version: entry.version, settingsHash: entry.settingsHash, artifact: 'site-files' });
	await write();
	return Boolean(edge);
}
