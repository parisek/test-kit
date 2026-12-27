// Pure reader of index.json (R10.13), shared rules with the 1.x reader. Input is untrusted.
// The runs of the file also carry the progress of a running run (R10.24): only its exact path counts.
import { previewPathOk } from '../../../src/export/preview-path.js';
import { validId } from './route.js';
export const INDEX_SCHEMA_VERSION = 1;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export const reportPath = (id) => `reports/${id}/report.json`;
export const runPath = (id) => `runs/${id}/run.json`;
export const progressPath = (id) => `runs/${id}/progress.json`;
// "sha256:" and the first 12 characters of the hex digest.
export function shortHash(value) {
	return typeof value === 'string' && /^sha256:[0-9a-f]+$/i.test(value) ? value.slice(0, 19) : null;
}

// R10.13 (#391): a title is short text with no control or format character. Anything else is unknown. The longest title of
// the writer has 245 characters: a side and two labels of 80 and the signs between them (`<side>: <A> → <B>`).
const TITLE_MAX = 245;
function titleOf(value) {
	return typeof value === 'string' && value.length > 0 && value.length <= TITLE_MAX && !/[\p{Cc}\p{Cf}]/u.test(value) ? value : null;
}
// R10.13 (#391): the thumbnail of a row. Every part must hold, else there is no thumbnail.
function previewOf(value) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const { targetId, viewportId, ratio, src } = value;
	if (typeof targetId !== 'string' || !targetId || targetId.length > 160 || /[\p{Cc}\p{Cf}]/u.test(targetId)) return null;
	if (typeof viewportId !== 'string' || !viewportId || viewportId.length > 160 || /[\p{Cc}\p{Cf}]/u.test(viewportId)) return null;
	if (!Number.isFinite(ratio) || ratio <= 0 || !previewPathOk(src)) return null;
	return { targetId, viewportId, ratio, src, focus: focusOf(value.focus) };
}
// R10.13: the focus point of a thumbnail, whole percent 0 to 100. Absent or invalid is null: the image starts top left.
function focusOf(value) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const part = (n) => Number.isInteger(n) && n >= 0 && n <= 100;
	return part(value.x) && part(value.y) ? { x: value.x, y: value.y } : null;
}
// The CSS position of a thumbnail image: the focus point, or the top left without one.
export const previewPosition = (preview) => (preview?.focus ? `${preview.focus.x}% ${preview.focus.y}%` : '0% 0%');
// The image of a thumbnail, built from the validated id and the checked path, next to its report.
export const previewPath = (id, preview) => (validId(id) && preview && previewPathOk(preview.src) ? `reports/${id}/${preview.src}` : null);

const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
export const SUMMARY_KEYS = ['unexplained', 'explained', 'match', 'oracle', 'unclassified', 'incomplete'];
const CLASS_KEYS = SUMMARY_KEYS.slice(0, 5);
// R10.13: every key must be a count, else the whole summary is unknown (null).
function summaryOf(value) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const result = {};
	for (const key of SUMMARY_KEYS) {
		const n = count(value[key]);
		if (n === null) return null;
		result[key] = n;
	}
	return result;
}

function common(row, expectedPath) {
	if (!row || typeof row !== 'object' || !validId(row.id)) return null;
	return {
		id: row.id,
		createdAt: typeof row.createdAt === 'string' && TIME.test(row.createdAt) ? row.createdAt : null,
		settingsHash: shortHash(row.settingsHash),
		// Only the exact path of the entry counts. Anything else is unavailable.
		available: row.path === expectedPath(row.id),
	};
}

// Returns { ok: true, reports, runs, skipped } or { ok: false, error }.
// The order of the file is kept: the writer sorts (R10.13).
export function parseIndex(data) {
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		return { ok: false, error: 'The index is not an object.' };
	}
	if (data.schemaVersion !== INDEX_SCHEMA_VERSION) {
		const seen = typeof data.schemaVersion === 'number' ? String(data.schemaVersion) : 'missing or invalid';
		return { ok: false, error: `Unsupported index schemaVersion (${seen}). This viewer reads schemaVersion ${INDEX_SCHEMA_VERSION}.` };
	}
	if (!Array.isArray(data.reports) || !Array.isArray(data.runs)) {
		return { ok: false, error: 'The index is malformed: reports and runs must be arrays.' };
	}
	let skipped = 0;
	const list = (rows, build) => rows.flatMap((row) => {
		const entry = build(row);
		if (!entry) skipped++;
		return entry ? [entry] : [];
	});
	const reports = list(data.reports, (row) => {
		const base = common(row, reportPath);
		if (!base) return base;
		const targets = count(row.targets);
		let summary = summaryOf(row.summary);
		// R10.13: the five classes partition the targets. A file that breaks this is untrusted.
		if (summary && targets !== null && (CLASS_KEYS.reduce((sum, key) => sum + summary[key], 0) !== targets || summary.incomplete > targets)) summary = null;
		return {
			...base,
			kind: typeof row.kind === 'string' ? row.kind : null,
			targets,
			viewports: count(row.viewports),
			summary,
			title: titleOf(row.title),
			// An unavailable report has no evidence in the directory.
			preview: base.available ? previewOf(row.preview) : null,
		};
	});
	const runs = list(data.runs, (row) => {
		const base = common(row, runPath);
		// R10.13: `progress` is the exact path of the progress file of the run, else the run has none.
		return base && { ...base, progress: row.progress === progressPath(row.id) };
	});
	return { ok: true, reports, runs, skipped };
}
