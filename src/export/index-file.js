import { validId } from '../history/valid-id.js';
import { adaptToCurrent, validateReport } from '../report/model.js';
import { summarize, targetClass, WORST_FIRST } from '../report/classify.js';
import { previewFocus, previewPathOk } from './preview-path.js';

export { previewPathOk };

// Pure writer for the publish `index.json` (R10.13). No file system, no DOM (R4.4).
// Input: the result of `scanHistory`, a clock value, and the report ids whose evidence is unavailable.

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => (typeof value === 'string' ? value : null);

function isoOrNull(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) || date.toISOString() !== value ? null : value;
}

function hashOrNull(value) {
  return typeof value === 'string' && value.startsWith('sha256:') ? value : null;
}

// A report of version 2, 3 or 4, adapted to version 4 and valid (R9.1, R9.28), or null. A legacy version 1 report
// and a report of another version give null, so the index shows no summary and no preview for them.
function adaptedOrNull(input) {
  if (![2, 3, 4].includes(input.schemaVersion)) return null;
  const value = adaptToCurrent(input);
  return validateReport(value).length ? null : value;
}

// Counts of the target classes (R10.13). Null for a legacy v1 report or one that fails validation.
function summaryOrNull(input) {
  const value = adaptedOrNull(input);
  if (!value) return null;
  const { counts } = summarize(value);
  const { unexplained, explained, match, oracle, unclassified, incomplete } = counts;
  return { unexplained, explained, match, oracle, unclassified, incomplete };
}

// Workflow commands name a run after themselves ("before", "after", "run"). Such a label is no better name
// than the side (#391, owner decision on #474 point 7).
const WORKFLOW_LABELS = new Set(['before', 'after', 'run']);
const NAME_MAX = 80;

// The title of a pair whose runs have one side (R10.13, #565): `local: before → after`, else the side alone.
function sameSideTitle(side, runA, runB) {
  if (!side) return null;
  const a = nameOrNull(runA.label);
  const b = nameOrNull(runB.label);
  return a && b ? `${side}: ${a} → ${b}` : side;
}

// A short display text, or null: a string with no control or format characters, 1 to NAME_MAX characters.
function nameOrNull(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > NAME_MAX || /[\p{Cc}\p{Cf}]/u.test(trimmed)) return null;
  return trimmed;
}

function runOf(value, runId) {
  if (typeof runId !== 'string' || !Array.isArray(value.runs)) return null;
  return value.runs.find(run => isObject(run) && run.id === runId) ?? null;
}

// The name of a run: its label when a person gave one, else its side.
function runName(run) {
  if (!isObject(run)) return null;
  const label = nameOrNull(run.label);
  if (label && !WORKFLOW_LABELS.has(label.toLowerCase())) return { name: label, given: true };
  const side = nameOrNull(run.side);
  return side ? { name: side, given: false } : null;
}

// The title of a comparison row (R10.13): the labels of a pair when a person named both runs, else the
// sides (`reference → styleguide`). A pair of one side names the side first (`local: before → after`). A subject
// report takes the name of its run. Null when a part is unknown.
function titleOrNull(value) {
  if (isObject(value.pair)) {
    const runA = runOf(value, value.pair.aRunId);
    const runB = runOf(value, value.pair.bRunId);
    // The raw sides decide: a shared side that is no name gives no title.
    if (runA && runB && typeof runA.side === 'string' && runA.side === runB.side) return sameSideTitle(nameOrNull(runA.side), runA, runB);
    const a = runName(runA);
    const b = runName(runB);
    if (!a || !b) return null;
    if (a.given && b.given) return `${a.name} → ${b.name}`;
    const sideA = nameOrNull(runA.side);
    const sideB = nameOrNull(runB.side);
    return sideA && sideB ? `${sideA} → ${sideB}` : null;
  }
  if (isObject(value.subject)) return runName(runOf(value, value.subject.runId))?.name ?? null;
  return null;
}

// The thumbnail of a comparison row (R10.13): the screenshot difference image of the worst target. Targets rank by
// class, worst first (WORST_FIRST, the order of the Evidence view, R11.6). Inside the first class that has a usable
// image, the cell with the largest screenshot difference ratio above 0 wins, the first in report order on a tie.
// `paths` maps a raw evidence path to its published name (publish); without it the raw path stays (store viewer).
// Null when no cell has a usable difference image.
function previewOrNull(input, paths) {
  const value = adaptedOrNull(input);
  if (!value) return null;
  const ranked = new Map();
  for (const entry of value.entries) {
    if (!isObject(entry) || !Array.isArray(entry.viewports) || typeof entry.id !== 'string') continue;
    const rank = WORST_FIRST.indexOf(targetClass(value, entry) ?? 'unclassified');
    for (const row of entry.viewports) {
      const diff = row?.artifacts?.screenshot?.diff;
      const ratio = diff?.ratio;
      if (!Number.isFinite(ratio) || ratio <= 0 || typeof row.id !== 'string') continue;
      const raw = typeof diff.src === 'string' ? diff.src : null;
      const src = raw && paths ? paths.get(raw) ?? null : raw;
      if (!previewPathOk(src)) continue;
      const best = ranked.get(rank);
      if (!best || ratio > best.ratio) ranked.set(rank, { targetId: entry.id, viewportId: row.id, ratio, src, focus: previewFocus(diff) });
    }
  }
  const worst = Math.min(...ranked.keys());
  return ranked.get(worst) ?? null;
}

// Newest first, `null` last, ties by id descending. Plain `>` comparison, not `localeCompare`.
function compare(a, b) {
  if (a.createdAt !== b.createdAt) {
    if (a.createdAt === null) return 1;
    if (b.createdAt === null) return -1;
    return a.createdAt > b.createdAt ? -1 : 1;
  }
  if (a.id === b.id) return 0;
  return a.id > b.id ? -1 : 1;
}

function clockIso(now) {
  if (now == null) throw new Error('The clock value is required.');
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) throw new Error('The clock value is not a valid time.');
  return date.toISOString();
}

/**
 * Build the `index.json` object of a publish directory (R10.13).
 * @param {{ runs?: Array<{id: string, value?: object, error?: string}>, reports?: Array<{id: string, value?: object, error?: string}> }} history result of `scanHistory`
 * @param {{ now: Date|number|string, unavailableReportIds?: Iterable<string>, evidencePaths?: Map<string, Map<string, string>>, runningRunId?: string|null }} options `now` is the clock; `unavailableReportIds` names readable reports whose evidence is missing or oversized; `evidencePaths` maps a report id to its published evidence names (publish only); `runningRunId` names the run whose progress file says `running` (store viewer only, R10.24)
 * @returns {{ schemaVersion: 1, generatedAt: string, reports: object[], runs: object[] }}
 */
export function buildPublishIndex(history, { now, unavailableReportIds = [], evidencePaths = null, runningRunId = null } = {}) {
  const generatedAt = clockIso(now);
  const unavailable = new Set(unavailableReportIds);
  const scanned = list => (Array.isArray(list) ? list : []).filter(entry => isObject(entry) && validId(entry.id));

  const runHashes = new Map();
  const runs = scanned(history?.runs).map(({ id, value }) => {
    if (!isObject(value)) return { id, createdAt: null, settingsHash: null, path: null, progress: null };
    const settingsHash = hashOrNull(value.settingsHash);
    runHashes.set(id, settingsHash);
    return { id, createdAt: isoOrNull(value.at), settingsHash, path: `runs/${id}/run.json`, progress: id === runningRunId ? `runs/${id}/progress.json` : null };
  });

  const runHash = runId => (validId(runId) ? runHashes.get(runId) ?? null : null);

  const reports = scanned(history?.reports).map(({ id, value }) => {
    if (!isObject(value)) return { id, kind: null, createdAt: null, settingsHash: null, path: null, targets: null, viewports: null, summary: null, title: null, preview: null };
    let kind = null;
    let settingsHash = null;
    if (isObject(value.pair)) {
      kind = text(value.pair.kind);
      const a = runHash(value.pair.aRunId);
      const b = runHash(value.pair.bRunId);
      settingsHash = a !== null && a === b ? a : null;
    } else if (isObject(value.subject)) {
      kind = text(value.subject.kind);
      settingsHash = runHash(value.subject.runId);
    }
    return {
      id,
      kind,
      createdAt: isoOrNull(isObject(value.meta) ? value.meta.generated : undefined),
      settingsHash,
      path: unavailable.has(id) ? null : `reports/${id}/report.json`,
      targets: Array.isArray(value.entries) ? value.entries.length : null,
      viewports: Array.isArray(value.meta?.viewports) ? value.meta.viewports.length : null,
      summary: summaryOrNull(value),
      title: titleOrNull(value),
      // A report without its evidence has no image to show.
      preview: unavailable.has(id) ? null : previewOrNull(value, evidencePaths ? evidencePaths.get(id) ?? new Map() : null),
    };
  });

  return { schemaVersion: 1, generatedAt, reports: reports.sort(compare), runs: runs.sort(compare) };
}
