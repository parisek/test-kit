import * as nodeFs from 'node:fs/promises';
import { dirname, join, relative, isAbsolute, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { historyEvidencePath, scanHistory } from '../history/index.js';
import { writeIfAbsent } from '../config/store.js';
import { boundedRead } from '../server/files.js';
import { buildPublishIndex } from './index-file.js';
import { prepareReportEvidence } from './report.js';
import { plainPath, plainPaths, MAX_REPORT_BYTES } from '../delta/store.js';
import { relativePath } from '../report/safe.js';
import { MAX_SIDECAR_BYTES } from '../packs/a11y/contrast.js';
import { CAPTURE_RUN_ID } from '../report/run-id.js';
import { acceptProgress, MAX_PROGRESS_BYTES, PROGRESS_FILE } from '../capture/progress.js';

// The store viewer (R10.16, #312): the viewer files and `index.json` at the root of the store.
// It reads the store in place. It copies nothing and replaces no folder. Each write is a temp file plus a rename.

const packageRoot = fileURLToPath(new URL('../../', import.meta.url));
export const VIEWER_FILES = ['index.html', 'app.js', 'style.css', 'favicon.svg'];
// A static server sends these as active content. Publish renames them to inert names. The store viewer cannot.
export const VIEWER_MARKER = '.test-kit-viewer';
export const MARKER_BODY = `${JSON.stringify({ tool: 'test-kit', kind: 'store-viewer', schemaVersion: 1 })}\n`;
const ACTIVE = /\.(?:html?|xhtml|svg|js|mjs)$/i;
const ROUNDS = 4;
// How many sidecars, or folders of them, of one report the index checks at the same time.
const CHECKS_AT_ONCE = 64;

const inside = (parent, child) => {
  const offset = relative(parent, child);
  return offset !== '' && offset !== '..' && !offset.startsWith('../') && !isAbsolute(offset);
};

// Atomic file write: a temp file beside the target, then a rename. A failure removes the temp file.
async function writeAtomic(fs, path, bytes) {
  const temporary = join(dirname(path), `.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, bytes, { flag: 'wx' });
    await fs.rename(temporary, path);
  } finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
}

// The marker says the viewer wrote the files here. A store with a viewer file name and no marker is not ours:
// write nothing. Only a regular file (not a link, not a folder) with exactly MARKER_BODY counts; any other
// marker is foreign. Returns { warning } when the store is foreign, else { fresh }: `fresh` is true when this
// call created the marker. A fresh claim then writes every viewer file and the first index.json without
// replacing anything, so a foreign file that appears after the check is never overwritten (#312).
const foreignWarning = store => `test-kit: warning: store ${store} holds files the viewer did not write; the viewer was not written.`;
async function claimStore(fs, store) {
  const marker = join(store, VIEWER_MARKER);
  let info = null;
  try { info = await fs.lstat(marker); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (info) {
    if (!info.isFile() || info.size !== Buffer.byteLength(MARKER_BODY)) return { warning: foreignWarning(store) };
    return (await fs.readFile(marker, 'utf8')) === MARKER_BODY ? { fresh: false } : { warning: foreignWarning(store) };
  }
  for (const name of [...VIEWER_FILES, 'index.json']) {
    try { await fs.lstat(join(store, name)); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    return { warning: foreignWarning(store) };
  }
  if (await writeIfAbsent(marker, MARKER_BODY, { fs })) return { fresh: true };
  // Another process created a marker meanwhile: judge it like any existing marker.
  return claimStore(fs, store);
}

// A concurrent refresh that judged the marker valid may write index.json before the claiming call does.
// Such a file has the index shape; anything else at that name is foreign.
async function isViewerIndex(fs, path) {
  try {
    const info = await fs.lstat(path);
    if (!info.isFile() || info.size > 64 * 1024 * 1024) return false;
    const value = JSON.parse(await fs.readFile(path, 'utf8'));
    return value?.schemaVersion === 1 && typeof value.generatedAt === 'string' && Array.isArray(value.runs) && Array.isArray(value.reports);
  } catch { return false; }
}

// The bytes of a viewer file in the store, or null when the path is no regular file: a FIFO would hang the read (#727).
async function readStored(fs, path) {
  return (await fs.stat(path)).isFile() ? fs.readFile(path) : null;
}

// Returns false when a fresh claim met a foreign file (nothing of it was replaced), else true.
// `written` collects the files a fresh claim created, so a blocked claim can remove exactly those.
async function copyViewer(fs, store, fresh, written = []) {
  for (const name of VIEWER_FILES) {
    const bytes = await boundedRead(join(packageRoot, 'viewer', name));
    if (fresh) {
      if (await writeIfAbsent(join(store, name), bytes, { fs })) { written.push(name); continue; }
      const current = await readStored(fs, join(store, name)).catch(() => null);
      if (current && current.equals(bytes)) continue;
      return false;
    }
    let current = null;
    try { current = await readStored(fs, join(store, name)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (current && current.equals(bytes)) continue;
    await writeAtomic(fs, join(store, name), bytes);
  }
  return true;
}

// R10.81: the contrast layer of the 2.0 viewer needs the `a11y` sidecars in place. A browser cannot check the file rules
// of R6.48, so the index does it: a plain relative path, a regular file, no symbolic link in the path, at most 2 MiB.
// `stat` is for tests.
export async function contrastProblem(root, report, { stat } = {}) {
  const indexes = report.entries.flatMap(entry => [entry.artifacts, ...entry.viewports.map(row => row.artifacts)]).map(artifacts => artifacts?.a11y);
  const paths = indexes.map(index => index?.evidence?.src).filter(src => src !== undefined && src !== null);
  // The sidecars of a report share a few folders, so one pass checks each folder once and each file on its own. After the last
  // file it checks the folders again: a folder that is no longer plain then refuses the report. A folder that is swapped
  // and swapped back during the pass is not seen. No walk of lstat calls is atomic, and the next refresh checks again.
  const plain = plainPaths(root, { stat });
  const reason = src => `has missing or oversized evidence, or a symbolic link in its path (${src})`;
  const fails = async src => {
    if (!relativePath(src)) return true;
    try { return (await plain(join(root, src))).size > MAX_SIDECAR_BYTES; } catch { return true; }
  };
  for (let at = 0; at < paths.length; at += CHECKS_AT_ONCE) {
    const part = paths.slice(at, at + CHECKS_AT_ONCE);
    const bad = part[(await Promise.all(part.map(fails))).indexOf(true)];
    if (bad !== undefined) return reason(bad);
  }
  const changed = await plain.changedFolder(CHECKS_AT_ONCE);
  return changed === null ? null : reason(paths.find(src => resolve(root, src).startsWith(changed + sep)));
}

// A report is listed with a path only when the viewer can read its evidence in place without active content.
// Returns null when the report is usable, else the reason. `tests` uses it too, so a report without a path in the
// index is a gap in the CLI history as well (R10.60, R11.32).
export async function reportProblem(store, id) {
  // R10.60: a browser cannot check that a file is regular and has no symbolic link in its path, so the index does it
  // with the file checks of R11.31 that the CLI walk uses (`readReportFile`). A report that fails them has no path.
  try {
    const info = await plainPath(resolve(store), resolve(store, 'reports', id, 'report.json'));
    if (info.size > MAX_REPORT_BYTES) return 'fails the file checks of R11.31 (The report exceeds the size limit.)';
  } catch (error) { return `fails the file checks of R11.31 (${error.message})`; }
  let prepared;
  try { prepared = await prepareReportEvidence(await historyEvidencePath(store, 'reports', id, 'report.json')); }
  catch (error) {
    if (error.code === 'EINVALIDREPORT') return `fails validation (${error.message})`;
    if (error.code === 'ENOENT' || error.code === 'EFBIG') return `has missing or oversized evidence (${error.code})`;
    return `cannot be read (${error.message})`;
  }
  const { root, files } = prepared;
  for (const [src, descriptor] of files) {
    if (ACTIVE.test(src)) return `holds active content (${src}). Run history --publish DIR to get an inert copy`;
    try {
      const real = await nodeFs.realpath(join(root, src));
      if (!inside(root, real)) return `holds evidence outside its folder (${src})`;
      const info = await nodeFs.stat(real);
      if (!info.isFile() || info.size > descriptor.maxBytes) return `has missing or oversized evidence (${src})`;
    } catch { return `has missing or oversized evidence (${src})`; }
  }
  return contrastProblem(root, prepared.report);
}

// R10.13: the id of the newest run by capture run ID (R6.41) when its progress file passes R6.46 and says `running`, else
// null. The file is untrusted: a regular file, no symbolic link in the path, at most 64 KiB. The state `stalled` is for
// the reader: a run whose process died still says `running` here.
export async function runningRunId(store, ids) {
  const id = ids.filter(name => CAPTURE_RUN_ID.test(name)).sort().at(-1);
  if (id === undefined) return null;
  const file = join(store, 'runs', id, PROGRESS_FILE);
  try {
    if ((await plainPath(store, file)).size > MAX_PROGRESS_BYTES) return null;
    const bytes = await boundedRead(file, MAX_PROGRESS_BYTES);
    return acceptProgress(JSON.parse(bytes.toString('utf8')), id)?.state === 'running' ? id : null;
  } catch { return null; }
}

async function build(store, now) {
  const history = await scanHistory(store);
  const unavailable = [];
  const warnings = [];
  for (const { id, value } of history.reports) {
    if (!value) continue;
    const problem = await reportProblem(store, id);
    if (problem) { unavailable.push(id); warnings.push(`test-kit: warning: report ${id} ${problem}. It is listed without a path.`); }
  }
  const index = buildPublishIndex(history, { now, unavailableReportIds: unavailable, runningRunId: await runningRunId(store, history.runs.map(run => run.id)) });
  return { index, unavailable, warnings, runCount: index.runs.filter(row => row.path).length, reportCount: index.reports.filter(row => row.path).length };
}

const sameListing = (a, b) => JSON.stringify({ ...a, generatedAt: 0 }) === JSON.stringify({ ...b, generatedAt: 0 });

/**
 * Write the viewer files and `index.json` at the root of the store.
 * `fs` overrides single `node:fs/promises` functions (a test seam).
 * A run or report that appears during the refresh is picked up: the index is checked against the store after each write.
 * @param {{ store: string, now?: Date|number|string, fs?: object }} options
 * @returns {Promise<{ store: string, runCount: number, reportCount: number, unavailable: string[], warnings: string[] }>}
 */
export async function refreshStoreViewer({ store, now = new Date(), fs: seam } = {}) {
  if (typeof store !== 'string' || !store) throw new Error('The store viewer needs a store.');
  const fs = { ...nodeFs, ...seam };
  const root = await nodeFs.realpath(store);
  if (!(await nodeFs.stat(root)).isDirectory()) throw new Error(`The store ${store} is not a directory.`);
  const blocked = warning => ({ store: root, runCount: 0, reportCount: 0, unavailable: [], warnings: [warning] });
  const claim = await claimStore(fs, root);
  if (claim.warning) return blocked(claim.warning);
  // A fresh claim that meets a foreign file undoes itself: it removes the files it created and the marker, so
  // the next refresh judges the store as foreign again instead of trusting a marker over a file it never wrote.
  const written = [];
  const withdraw = async () => {
    // The marker goes first: if removing a viewer file fails, a leftover file without a marker still reads as foreign.
    for (const name of [VIEWER_MARKER, ...written]) await fs.rm(join(root, name), { force: true });
    return blocked(foreignWarning(root));
  };
  if (!(await copyViewer(fs, root, claim.fresh, written))) return withdraw();
  let result = await build(root, now);
  if (claim.fresh && !(await writeIfAbsent(join(root, 'index.json'), `${JSON.stringify(result.index, null, 2)}\n`, { fs })) && !(await isViewerIndex(fs, join(root, 'index.json')))) return withdraw();
  let settled = false;
  for (let round = 0; round < ROUNDS && !settled; round++) {
    await writeAtomic(fs, join(root, 'index.json'), `${JSON.stringify(result.index, null, 2)}\n`);
    const next = await build(root, now);
    settled = sameListing(result.index, next.index);
    result = next;
  }
  if (!settled) {
    // The store changed on every rescan. Write the last scan so index.json is never older than the last look at the store.
    await writeAtomic(fs, join(root, 'index.json'), `${JSON.stringify(result.index, null, 2)}\n`);
    result.warnings.push(`test-kit: warning: index.json did not settle after ${ROUNDS} rounds. It lists the store as the last scan saw it.`);
  }
  return { store: root, runCount: result.runCount, reportCount: result.reportCount, unavailable: result.unavailable, warnings: result.warnings };
}
