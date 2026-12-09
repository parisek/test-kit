// Pure standing known difference logic (R4.4, R9.15, #393). No file system, no clock, no Node module.
// The viewer bundles this file through `rules/classify.js` and `report/model.js`.
// A standing entry explains a bounded relative `screenshot` difference that a project decided on purpose. It binds a
// scope (pair kind, sides, target, viewport, artifact) and a bound (ratio and size), not a pair key and a fingerprint.
// It stays fail-closed: above the bound, or outside the scope, the finding stays unexplained.
// The producer decides the status of each entry once. The classifier reads only the report, and checks the bound again.
import { isHash } from '../rules/model.js';
import { isPlain } from '../report/catalog.js';

export const STANDING_FILE = 'test-kit.standing.json';
export const STANDING_SCHEMA_VERSION = 1;
export const MAX_ENTRIES = 500;
export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_REPORT_ENTRIES = 100;
export const MAX_RATIO = 50;
export const MAX_SIZE_DELTA = 2000;
const MAX_PX = 100_000;
// The pair kinds of section 3. `report/model.js` holds the same list as PAIR_KINDS; a unit test keeps them equal.
// A copy, because `report/model.js` imports this file.
export const STANDING_KINDS = Object.freeze(['convergence', 'self-baseline', 'update', 'migration', 'deploy', 'adhoc', 'drift']);
export const STANDING_ARTIFACTS = Object.freeze(['screenshot']);
// `active` and `due` explain. `out-of-bound`, `unused` and `unchecked` do not. The order is the order in the report.
export const STATUSES = Object.freeze(['active', 'due', 'out-of-bound', 'unused', 'unchecked']);
const EXPLAINS = new Set(['active', 'due']);
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const REPORT_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FILE_KEYS = ['id', 'kind', 'sideA', 'sideB', 'targetId', 'viewportId', 'artifact', 'maxRatio', 'maxSizeDelta', 'cause', 'reason', 'ref', 'owner', 'reviewBy', 'recordedFrom'];
const REQUIRED = ['id', 'kind', 'sideA', 'sideB', 'targetId', 'viewportId', 'artifact', 'maxRatio', 'cause', 'reason', 'ref', 'owner'];
const REPORT_KEYS = [...FILE_KEYS, 'status', 'ratio', 'diagnostic'];
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);

// A calendar date `YYYY-MM-DD` that exists. Returns the end of that day in UTC as a time value, or null.
export function reviewEnd(value) {
	const match = typeof value === 'string' ? DATE.exec(value) : null;
	if (!match) return null;
	const [year, month, day] = match.slice(1).map(Number);
	const start = Date.UTC(year, month - 1, day);
	const date = new Date(start);
	if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
	return start + 86_400_000 - 1;
}

// The scope of an entry. Two entries with one scope are a validation error.
export const scopeKey = (item) => [item.kind, item.sideA, item.sideB, item.targetId, item.viewportId, item.artifact].join('\u0000');

const validRatio = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_RATIO;
const validSizeDelta = (value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_SIZE_DELTA;

function recordedProblem(value) {
	if (!isPlain(value)) return 'recordedFrom must be an object.';
	const keys = Object.keys(value);
	if (keys.length !== 3 || !['reportId', 'ratio', 'fingerprint'].every((key) => keys.includes(key))) return 'recordedFrom must hold reportId, ratio and fingerprint.';
	if (typeof value.reportId !== 'string' || !REPORT_ID.test(value.reportId)) return 'recordedFrom.reportId must be a report directory name.';
	if (typeof value.ratio !== 'number' || !Number.isFinite(value.ratio) || value.ratio < 0 || value.ratio > 100) return 'recordedFrom.ratio must be a number from 0 to 100.';
	if (!isHash(value.fingerprint)) return 'recordedFrom.fingerprint must be a sha256 hash.';
	return null;
}

// The first problem of one entry, or null. `keys` lists the keys that the entry may hold.
function entryProblem(entry, keys) {
	if (!isPlain(entry)) return 'The entry must be an object.';
	const unknown = Object.keys(entry).find((key) => !keys.includes(key));
	if (unknown !== undefined) return `The key ${JSON.stringify(unknown.slice(0, 40))} is not allowed.`;
	const missing = REQUIRED.find((key) => !Object.hasOwn(entry, key));
	if (missing !== undefined) return `The key ${missing} is required.`;
	if (typeof entry.id !== 'string' || !ID.test(entry.id)) return 'id must be 1 to 64 characters: a letter or digit, then letters, digits, _ and -.';
	if (!STANDING_KINDS.includes(entry.kind)) return 'kind must be a pair kind.';
	if (typeof entry.sideA !== 'string' || !ID.test(entry.sideA)) return 'sideA must be a side id.';
	if (typeof entry.sideB !== 'string' || !ID.test(entry.sideB)) return 'sideB must be a side id.';
	if (typeof entry.targetId !== 'string' || !ID.test(entry.targetId)) return 'targetId must be a target id.';
	if (typeof entry.viewportId !== 'string' || !ID.test(entry.viewportId)) return 'viewportId must be a viewport id.';
	if (!STANDING_ARTIFACTS.includes(entry.artifact)) return 'artifact must be screenshot.';
	if (!validRatio(entry.maxRatio)) return `maxRatio must be a number above 0 and at most ${MAX_RATIO} (percent).`;
	if (entry.maxSizeDelta !== undefined && !validSizeDelta(entry.maxSizeDelta)) return `maxSizeDelta must be an integer from 0 to ${MAX_SIZE_DELTA}.`;
	if (typeof entry.cause !== 'string' || !ID.test(entry.cause)) return 'cause must be 1 to 64 characters: a letter or digit, then letters, digits, _ and -.';
	if (!text(entry.reason, 1000)) return 'reason is required: 1 to 1000 characters, no control character.';
	if (!text(entry.ref, 500)) return 'ref is required: 1 to 500 characters, no control character.';
	if (!text(entry.owner, 200)) return 'owner is required: 1 to 200 characters, no control character.';
	if (entry.reviewBy !== undefined && reviewEnd(entry.reviewBy) === null) return 'reviewBy must be a calendar date YYYY-MM-DD.';
	if (entry.recordedFrom !== undefined) {
		const problem = recordedProblem(entry.recordedFrom);
		if (problem) return problem;
	}
	return null;
}

const copyEntry = (entry) => Object.fromEntries(FILE_KEYS.filter((name) => entry[name] !== undefined)
	.map((name) => [name, name === 'recordedFrom' ? { reportId: entry.recordedFrom.reportId, ratio: entry.recordedFrom.ratio, fingerprint: entry.recordedFrom.fingerprint } : entry[name]]));

// Validates the parsed standing file and returns a clean copy. It throws on the first problem.
// A rejected file never falls back to an empty list. `sideIds`, when given, are the configured side ids.
export function normalizeStanding(input, { sideIds } = {}) {
	const fail = (message) => { throw new Error(`Invalid standing known differences: ${message}`); };
	if (!isPlain(input)) fail('the file must hold an object.');
	const unknown = Object.keys(input).find((key) => !['schemaVersion', 'entries'].includes(key));
	if (unknown !== undefined) fail(`the key ${JSON.stringify(unknown.slice(0, 40))} is not allowed.`);
	if (input.schemaVersion !== STANDING_SCHEMA_VERSION) fail(`schemaVersion must be ${STANDING_SCHEMA_VERSION}.`);
	if (!Array.isArray(input.entries)) fail('entries must be an array.');
	if (input.entries.length > MAX_ENTRIES) fail(`the file holds more than ${MAX_ENTRIES} entries.`);
	const ids = new Set(), scopes = new Set();
	const entries = Array.from({ length: input.entries.length }, (_, index) => {
		const entry = input.entries[index];
		const problem = entryProblem(entry, FILE_KEYS);
		if (problem) fail(`entry ${index + 1}: ${problem}`);
		if (sideIds && (!sideIds.has(entry.sideA) || !sideIds.has(entry.sideB))) fail(`entry ${index + 1}: sideA and sideB must be configured sides.`);
		if (ids.has(entry.id)) fail(`entry ${index + 1} repeats the id of an earlier entry.`);
		if (scopes.has(scopeKey(entry))) fail(`entry ${index + 1} repeats the scope of an earlier entry.`);
		ids.add(entry.id);
		scopes.add(scopeKey(entry));
		return copyEntry(entry);
	});
	return { schemaVersion: STANDING_SCHEMA_VERSION, entries };
}

// Parses the bytes of the file. The caller has already limited the size (MAX_FILE_BYTES).
export function parseStanding(bytes, options) {
	if (bytes.length > MAX_FILE_BYTES) throw new Error('Invalid standing known differences: the file is larger than 1 MB.');
	let value;
	try { value = JSON.parse(bytes.toString('utf8')); } catch { throw new Error('Invalid standing known differences: the file is not JSON.'); }
	return normalizeStanding(value, options);
}

// The sides of run A and run B of a pair report, from the report's own `runs` list. Null when it cannot tell.
export function pairSides(report) {
	if (!isPlain(report?.pair) || !Array.isArray(report.runs)) return null;
	const side = (id) => report.runs.find((run) => isPlain(run) && run.id === id)?.side;
	const sideA = side(report.pair.aRunId), sideB = side(report.pair.bRunId);
	return typeof sideA === 'string' && typeof sideB === 'string' ? { kind: report.pair.kind, sideA, sideB } : null;
}

// The screenshot index of one cell, or undefined.
function screenshotCell(report, targetId, viewportId) {
	const entry = Array.isArray(report?.entries) ? report.entries.find((item) => isPlain(item) && item.id === targetId) : undefined;
	const row = Array.isArray(entry?.viewports) ? entry.viewports.find((item) => isPlain(item) && item.id === viewportId) : undefined;
	const index = row?.artifacts?.screenshot;
	return isPlain(index) ? index : undefined;
}

// The measured values of a complete screenshot cell: `{ ratio, width, height }`, with `width` and `height` the absolute
// difference of the two images. Null when one of them is not a finite number: such a cell is never explained.
export function cellMeasure(index) {
	const ratio = index?.diff?.ratio;
	const size = index?.diff?.size;
	const dimension = (side, key) => size?.[side]?.[key];
	const values = [dimension('a', 'width'), dimension('a', 'height'), dimension('b', 'width'), dimension('b', 'height')];
	// A valid size is that of R8.18: each length a whole number from 1 to 100000 (`src/report/size.js`).
	if (typeof ratio !== 'number' || !Number.isFinite(ratio) || !values.every((value) => Number.isSafeInteger(value) && value > 0 && value <= MAX_PX)) return null;
	return { ratio, width: Math.abs(values[0] - values[2]), height: Math.abs(values[1] - values[3]) };
}

// The screenshot finding of a cell: a relative finding, no `runId`. There is at most one.
const isCellFinding = (finding, targetId, viewportId) => isPlain(finding) && finding.artifact === 'screenshot' && finding.runId === undefined
	&& finding.targetId === targetId && finding.viewportId === viewportId;

const percent = (value) => `${Math.round(value * 100) / 100} %`;

// The producer decides the status of each entry once (R9.15). `entries` come from the file, `report` is the report
// before its validation, with findings and cells in place. `now` is the clock of the run.
// Only an entry whose scope matches the pair and whose target and viewport the report holds is copied.
// Returns { standing, omitted }: at most 100 items, the entries that explain first.
export function standingForReport(entries, report, now) {
	const pair = pairSides(report);
	if (!pair || report.subject !== undefined) return { standing: [], omitted: 0 };
	const time = now instanceof Date ? now.getTime() : Number.NaN;
	const targets = new Set((report.entries ?? []).map((entry) => entry?.id));
	const viewports = new Set((report.meta?.viewports ?? []).map((viewport) => viewport?.id));
	const decided = [];
	for (const entry of entries) {
		if (entry.kind !== pair.kind || entry.sideA !== pair.sideA || entry.sideB !== pair.sideB) continue;
		if (!targets.has(entry.targetId) || !viewports.has(entry.viewportId)) continue;
		const index = screenshotCell(report, entry.targetId, entry.viewportId);
		const finding = (report.findings ?? []).find((item) => isCellFinding(item, entry.targetId, entry.viewportId));
		const measure = cellMeasure(index);
		const maxSizeDelta = entry.maxSizeDelta ?? 0;
		let status, diagnostic;
		const oracle = report.entries.find((item) => item?.id === entry.targetId)?.judge === 'oracle';
		if (oracle) { status = 'unchecked'; diagnostic = 'The target is an oracle, so no record explains its findings.'; }
		else if (index?.state !== 'complete') { status = 'unchecked'; diagnostic = 'The screenshot of this cell is not complete in this report, so the entry proves nothing.'; }
		else if (!finding) status = 'unused';
		else if (!measure) { status = 'unchecked'; diagnostic = 'The screenshot of this cell has no measured ratio or size.'; }
		else if (measure.ratio > entry.maxRatio) { status = 'out-of-bound'; diagnostic = `The ratio ${percent(measure.ratio)} is above the bound of ${percent(entry.maxRatio)}.`; }
		else if (Math.max(measure.width, measure.height) > maxSizeDelta) { status = 'out-of-bound'; diagnostic = `The size differs by ${measure.width} px in width and ${measure.height} px in height. The bound is ${maxSizeDelta} px.`; }
		else {
			const end = entry.reviewBy === undefined ? null : reviewEnd(entry.reviewBy);
			status = end !== null && Number.isFinite(time) && time > end ? 'due' : 'active';
			if (status === 'due') diagnostic = `The review date ${entry.reviewBy} has passed. The entry still explains. Review it.`;
		}
		decided.push({ entry, status, ratio: index?.state === 'complete' && measure ? measure.ratio : null, diagnostic });
	}
	const order = new Map(STATUSES.map((status, index) => [status, index]));
	const ordered = decided.map((item, index) => ({ ...item, index })).sort((a, b) => order.get(a.status) - order.get(b.status) || a.index - b.index);
	const standing = ordered.slice(0, MAX_REPORT_ENTRIES).map(({ entry, status, ratio, diagnostic }) => ({ ...entry, status, ratio, ...(diagnostic ? { diagnostic } : {}) }));
	return { standing, omitted: Math.max(0, ordered.length - standing.length) };
}

// The standing item that explains a finding, or null. The classifier reads only the report (R4.4), and it checks the
// measured ratio and size of the cell again, so an edited copy of a measured value never explains. It trusts the copied
// maxRatio and maxSizeDelta inside their ranges (at most 50 % and 2000 px), as R9.15 Binding specifies.
// A finding of another artifact, an absolute finding, a subject report or a cell that is not complete is never explained.
export function standingFor(report, finding) {
	if (!isPlain(finding) || finding.artifact !== 'screenshot' || finding.runId !== undefined) return null;
	if (report?.subject !== undefined || !Array.isArray(report?.standing)) return null;
	const pair = pairSides(report);
	if (!pair) return null;
	if (report.entries?.find((item) => isPlain(item) && item.id === finding.targetId)?.judge === 'oracle') return null;
	const index = screenshotCell(report, finding.targetId, finding.viewportId);
	if (index?.state !== 'complete') return null;
	const measure = cellMeasure(index);
	if (!measure) return null;
	return report.standing.slice(0, MAX_REPORT_ENTRIES).find((item) => isPlain(item) && EXPLAINS.has(item.status)
		&& item.artifact === 'screenshot' && item.kind === pair.kind && item.sideA === pair.sideA && item.sideB === pair.sideB
		&& item.targetId === finding.targetId && item.viewportId === finding.viewportId
		&& validRatio(item.maxRatio) && item.ratio === measure.ratio && measure.ratio <= item.maxRatio
		&& Math.max(measure.width, measure.height) <= (item.maxSizeDelta === undefined ? 0 : validSizeDelta(item.maxSizeDelta) ? item.maxSizeDelta : -1)) ?? null;
}

// R9.15: a relative `screenshot` finding is explained by a standing entry exactly when `standingFor` finds one.
export const isStanding = (report, finding) => standingFor(report, finding) !== null;

// The first problem of one item of `report.standing`, or null.
export function reportEntryProblem(item, { targetIds, viewportIds }) {
	if (entryProblem(item, REPORT_KEYS)) return 'Invalid standing entry.';
	if (!STATUSES.includes(item.status)) return 'A standing entry needs a known status.';
	if (item.ratio !== null && !(typeof item.ratio === 'number' && Number.isFinite(item.ratio) && item.ratio >= 0 && item.ratio <= 100)) return 'A standing ratio must be null or a number from 0 to 100.';
	if (item.diagnostic !== undefined && !text(item.diagnostic, 1000)) return 'A standing diagnostic must be bounded text.';
	if (!targetIds.has(item.targetId)) return 'A standing entry names an unknown target.';
	if (!viewportIds.has(item.viewportId)) return 'A standing entry names an unknown viewport.';
	return null;
}

// The items of `report.standing` and the `standing` key of the findings, checked by the report validator.
export function validateReportStanding(report, context, problems) {
	if (report.standing !== undefined) {
		if (!Array.isArray(report.standing) || report.standing.length > MAX_REPORT_ENTRIES) problems.push('standing must be an array of at most 100 entries.');
		else if (report.pair === undefined) problems.push('A subject report holds no standing known differences.');
		else {
			const ids = new Set();
			for (const item of report.standing) {
				const problem = reportEntryProblem(item, context);
				if (problem) problems.push(problem);
				else if (ids.has(item.id)) problems.push('A standing entry id repeats.');
				else ids.add(item.id);
			}
		}
	}
	const omitted = report.meta?.standingOmitted;
	if (omitted !== undefined && (!Number.isSafeInteger(omitted) || omitted < 1)) problems.push('meta.standingOmitted must be a positive integer.');
	for (const finding of Array.isArray(report.findings) ? report.findings : []) {
		if (!isPlain(finding) || finding.standing === undefined) continue;
		const value = finding.standing;
		if (!(isPlain(value) && Object.keys(value).length === 3 && typeof value.id === 'string' && ID.test(value.id)
			&& typeof value.ratio === 'number' && Number.isFinite(value.ratio) && validRatio(value.maxRatio) && finding.artifact === 'screenshot')) problems.push('Invalid finding standing.');
	}
}

// The count of entries for each status. Used by `summary` and `query`. Run data is untrusted, so only known statuses count.
export function standingCounts(report, targetId) {
	const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]));
	if (!Array.isArray(report?.standing)) return counts;
	for (const item of report.standing.slice(0, MAX_REPORT_ENTRIES)) {
		if (isPlain(item) && STATUSES.includes(item.status) && (targetId == null || item.targetId === targetId)) counts[item.status]++;
	}
	return counts;
}

// The relative `screenshot` findings of a target that a standing entry explains, for `query` (R9.15).
// Each item names the entry and `ratio of maxRatio`. `knownExplains(finding)` tells when a known difference explains
// the finding: then the item names the known difference instead, because it is checked first. The caller passes it,
// because the classifier imports this file.
export function standingExplained(report, targetId, viewportId, knownExplains = () => false) {
	if (!Array.isArray(report?.findings)) return [];
	return report.findings.filter((finding) => isPlain(finding) && finding.targetId === targetId && (viewportId == null || finding.viewportId === viewportId))
		.map((finding) => ({ finding, item: standingFor(report, finding) })).filter(({ item }) => item !== null).slice(0, MAX_REPORT_ENTRIES)
		.map(({ finding, item }) => knownExplains(finding)
			? { viewport: finding.viewportId, knownDifference: typeof finding.causeId === 'string' ? finding.causeId.slice(0, 64) : null }
			: { viewport: finding.viewportId, id: item.id, ratio: item.ratio, maxRatio: item.maxRatio, status: item.status,
				text: `ratio ${percent(item.ratio)} of max ${percent(item.maxRatio)}` });
}
