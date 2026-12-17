// R11.50, R11.51: readers of the stored site files. Pure; the viewer bundles this file (no Node module).
export const SITE_FILE_NAMES = Object.freeze(['robots', 'llms']);
export const FILE_TITLES = Object.freeze({ robots: 'robots.txt', llms: 'llms.txt' });
export const SITE_FILE_STATES = Object.freeze(['found', 'absent', 'redirected', 'failed']);
const MAX_BYTES = 512 * 1024;
const isPlain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' && value.length <= max && !/[\p{Cc}\p{Cf}]/u.test(value);
const status = value => Number.isSafeInteger(value) && value >= 100 && value <= 599;

// One stored file of a run. `stored` is true for the run.json record, which also holds the body path and hash.
function fileRecord(name, record, { stored }) {
	if (!isPlain(record) || !SITE_FILE_STATES.includes(record.state)) return false;
	const allowed = ['state', 'statusCode', 'contentType', 'bytes', 'truncated', 'reason', 'origin', ...(stored ? ['sha256', 'path'] : [])];
	if (Object.keys(record).some(key => !allowed.includes(key))) return false;
	if (record.statusCode !== undefined && !status(record.statusCode)) return false;
	if (record.contentType !== undefined && record.contentType !== null && !text(record.contentType, 200)) return false;
	if (record.reason !== undefined && !text(record.reason, 200)) return false;
	if (record.origin !== undefined && (record.state !== 'redirected' || !text(record.origin, 200))) return false;
	if (record.truncated !== undefined && record.truncated !== true) return false;
	const body = record.bytes !== undefined;
	if (body && (record.state !== 'found' || !Number.isSafeInteger(record.bytes) || record.bytes < 0 || record.bytes > MAX_BYTES)) return false;
	if (record.truncated && !body) return false;
	if (stored) {
		if (body !== (record.path !== undefined) || body !== (record.sha256 !== undefined)) return false;
		if (body && (record.path !== `site-files/${name}.txt` || !/^[a-f0-9]{64}$/.test(record.sha256))) return false;
		if (record.state === 'found' && !body) return false;
	}
	if (record.state === 'redirected' && record.origin === undefined) return false;
	return true;
}

// The `siteFiles` entry of run.json. Returns the entry, or null when it is invalid. The caller treats null as failed.
export function readSiteFilesEntry(entry) {
	if (!isPlain(entry) || !text(entry.tool, 200) || !text(entry.version, 200) || !/^sha256:[a-f0-9]{64}$/.test(entry.settingsHash ?? '') || !isPlain(entry.files)) return null;
	if (Object.keys(entry).some(key => !['tool', 'version', 'settingsHash', 'files', 'stop'].includes(key))) return null;
	if (entry.stop !== undefined && (!isPlain(entry.stop) || entry.stop.code !== 'REMOTE_EDGE_STOP' || !text(entry.stop.message, 300))) return null;
	const names = Object.keys(entry.files);
	if (names.length !== SITE_FILE_NAMES.length || !SITE_FILE_NAMES.every(name => fileRecord(name, entry.files[name], { stored: true }))) return null;
	return entry;
}

const lineList = value => Array.isArray(value) && value.length <= 500 && value.every(line => text(line, 200));
const count = value => Number.isSafeInteger(value) && value >= 0;
// The comparison sidecar `diff/site-files.json` (R11.51). Throws on an invalid value, like the other comparison readers.
export function validateSiteFilesComparison(value) {
	if (!isPlain(value) || !['complete', 'missing', 'failed', 'incompatible'].includes(value.state) || typeof value.changed !== 'boolean' || !isPlain(value.files)) throw new Error('Invalid site files comparison.');
	for (const [name, item] of Object.entries(value.files)) {
		if (!SITE_FILE_NAMES.includes(name) || !isPlain(item) || typeof item.changed !== 'boolean') throw new Error('Invalid site file comparison.');
		for (const side of ['a', 'b']) if (item[side] !== null && !fileRecord(name, item[side], { stored: false })) throw new Error('Invalid site file record.');
		if (item.changed && (!lineList(item.onlyInA) || !lineList(item.onlyInB) || !count(item.omittedA) || !count(item.omittedB))) throw new Error('Invalid site file lines.');
		if (item.reordered !== undefined && item.reordered !== true) throw new Error('Invalid site file lines.');
		if (item.blocksAll !== undefined && (!isPlain(item.blocksAll) || ['a', 'b'].some(side => item.blocksAll[side] !== null && typeof item.blocksAll[side] !== 'boolean'))) throw new Error('Invalid site file facts.');
	}
	if (JSON.stringify(value).length > 2 * 1024 * 1024) throw new Error('Site files comparison exceeds its limit.');
	return value;
}
