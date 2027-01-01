import { lstat, readdir, readFile, realpath, rm, mkdir, writeFile, unlink, rmdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, relative, isAbsolute, resolve, sep } from 'node:path';
import { readTextFile } from '../artifacts/open-file.js';
import { validId } from './valid-id.js';
import { loadHistoryEvidence } from './index.js';
import { VIEWER_MARKER, MARKER_BODY } from '../export/store-viewer.js';

// `history --prune` removes old runs on request (R12.5, #161). It deletes only with `yes`, only inside `<store>/runs/`.
// Every check fails closed: when the command cannot prove a run is safe to remove, the run stays.

export const DEFAULT_KEEP = 20;
export const MAX_KEEP = 100000;

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const inside = (parent, child) => {
  const offset = relative(parent, child);
  return offset !== '' && offset !== '..' && !offset.startsWith(`..${sep}`) && !isAbsolute(offset);
};

/** Validate `--keep`. Pure. */
export function parseKeep(value = DEFAULT_KEEP) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_KEEP) throw new Error(`--keep must be 1..${MAX_KEEP}`);
  return value;
}

/**
 * Decide which runs to remove (R12.5). Pure: no file system.
 * `runs`: `{ id, side, at }` with `side` a string and `at` a time in ms, or `null` when unreadable.
 * `referenced`: a Map of run id to the reason that protects it.
 * Order: the run's own recorded time, newest first, ties by id descending. The newest `keep` runs of each side stay.
 * A run with no readable side or time stays and uses no slot. A referenced run stays.
 * @returns {{ remove: object[], skipped: Array<{id: string, reason: string}>, keptCount: number }} `remove` is oldest first.
 */
export function planPrune({ runs, keep, referenced = new Map() }) {
  parseKeep(keep);
  const skipped = [];
  const sides = new Map();
  for (const run of runs) {
    if (typeof run.side !== 'string' || !run.side || !Number.isFinite(run.at)) { skipped.push({ id: run.id, reason: run.reason ?? 'no readable time or side' }); continue; }
    if (!sides.has(run.side)) sides.set(run.side, []);
    sides.get(run.side).push(run);
  }
  const remove = [];
  let keptCount = 0;
  for (const list of sides.values()) {
    list.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    list.forEach((run, position) => {
      if (position < keep) { keptCount += 1; return; }
      if (referenced.has(run.id)) { skipped.push({ id: run.id, reason: referenced.get(run.id) }); return; }
      remove.push(run);
    });
  }
  remove.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  skipped.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { remove, skipped, keptCount };
}

/**
 * Collect the run ids that the store refers to (R12.5). Pure: takes parsed JSON.
 * Throws when a document has a shape the command cannot read, so an unknown reference never hides.
 */
export function collectReferences({ reports = [], state = null }) {
  const referenced = new Map();
  const bad = what => { throw new Error(`${what} has a shape the command cannot read, so its references are unknown. Nothing was removed.`); };
  // An absent key is fine. A present key of the wrong shape stops the command.
  const add = (container, key, reason, what) => {
    if (!Object.hasOwn(container, key)) return;
    if (typeof container[key] !== 'string') bad(what);
    if (!referenced.has(container[key])) referenced.set(container[key], reason);
  };
  for (const { id, value } of reports) {
    if (!isObject(value)) throw new Error(`Report ${id} is not readable. Nothing was removed.`);
    const reason = `named by report ${id}`;
    const where = `Report ${id}`;
    const named = new Set();
    const addNamed = (container, key, what) => { add(container, key, reason, what); if (Object.hasOwn(container, key)) named.add(container[key]); };
    // A valid report names its runs (R9.7). One with no run reference protects nothing, so it stops the command.
    if (!['pair', 'subject', 'runs'].some(key => Object.hasOwn(value, key))) bad(`${where} (no pair, subject or runs)`);
    if (Object.hasOwn(value, 'pair')) {
      if (!isObject(value.pair)) bad(`${where} (pair)`);
      // A pair report names both runs (R9.7).
      if (!Object.hasOwn(value.pair, 'aRunId') || !Object.hasOwn(value.pair, 'bRunId')) bad(`${where} (pair without aRunId or bRunId)`);
      addNamed(value.pair, 'aRunId', `${where} (pair.aRunId)`); addNamed(value.pair, 'bRunId', `${where} (pair.bRunId)`);
    }
    if (Object.hasOwn(value, 'subject')) {
      if (!isObject(value.subject)) bad(`${where} (subject)`);
      if (!Object.hasOwn(value.subject, 'runId')) bad(`${where} (subject without runId)`);
      addNamed(value.subject, 'runId', `${where} (subject.runId)`);
    }
    if (Object.hasOwn(value, 'runs')) {
      if (!Array.isArray(value.runs)) bad(`${where} (runs)`);
      for (const run of value.runs) { if (!isObject(run)) bad(`${where} (a runs element)`); addNamed(run, 'id', `${where} (runs[].id)`); }
    }
    // A report that names no run at all (pair: {}, subject: {}, runs: []) could hide a reference, so it stops the command.
    if (named.size === 0) bad(`${where} (names no run)`);
  }
  if (state !== null) {
    if (!isObject(state) || !isObject(state.profiles)) throw new Error('The workflow state is not readable. Nothing was removed.');
    for (const profile of Object.values(state.profiles)) {
      if (!isObject(profile)) bad('The workflow state (a profile)');
      add(profile, 'before', 'baseline in the workflow state', 'The workflow state (profile.before)');
    }
  }
  return referenced;
}

/**
 * The group of a report for `--reports` (R12.5, item 8). Pure.
 * A pair report: its kind and the sides of run A and run B, from the report's own `runs` list.
 * A subject report: its kind and the side of its run. `null` when a part is not a readable string.
 */
export function reportGroup(value) {
  if (!isObject(value)) return null;
  const sideOf = id => {
    const run = Array.isArray(value.runs) ? value.runs.find(item => isObject(item) && item.id === id) : undefined;
    return typeof run?.side === 'string' && run.side ? run.side : null;
  };
  const kindOf = container => (typeof container.kind === 'string' && container.kind ? container.kind : null);
  if (isObject(value.pair)) {
    const kind = kindOf(value.pair), a = sideOf(value.pair.aRunId), b = sideOf(value.pair.bRunId);
    return kind && a && b ? JSON.stringify(['pair', kind, a, b]) : null;
  }
  if (isObject(value.subject)) {
    const kind = kindOf(value.subject), side = sideOf(value.subject.runId);
    return kind && side ? JSON.stringify(['subject', kind, side]) : null;
  }
  return null;
}

/**
 * Decide which reports to remove with `--reports` (R12.5, item 8). Pure: no file system.
 * `reports`: `{ id, value }` as `collectReferences` takes them. `knownPairKeys`: the keys of `known_diffs` in the configuration.
 * The newest `keep` reports of each group stay, by `meta.generated`, ties by id. A report with no readable group or time stays
 * and uses no slot. A report whose `pair.key` has a known difference stays, and so does the report of `latestReportId`.
 * @returns {{ remove: object[], skipped: Array<{id: string, reason: string}>, keptCount: number }} `remove` is oldest first.
 */
export function planReportPrune({ reports, keep, knownPairKeys = new Set(), latestReportId = null }) {
  const protectedReports = new Map();
  // The workflow reads `state.report` for `test-kit report` without `--run`, so that report stays.
  if (latestReportId !== null) protectedReports.set(latestReportId, 'latest report in the workflow state');
  const items = reports.map(({ id, value }) => {
    const group = reportGroup(value);
    const at = typeof value?.meta?.generated === 'string' ? Date.parse(value.meta.generated) : NaN;
    if (isObject(value?.pair) && typeof value.pair.key === 'string' && knownPairKeys.has(value.pair.key)) protectedReports.set(id, 'its pair has a known difference');
    return group && Number.isFinite(at) ? { id, side: group, at } : { id, side: null, at: NaN, reason: 'no readable time or pair' };
  });
  return planPrune({ runs: items, keep, referenced: protectedReports });
}

/** The id of the report that `state.report` names, or null when the state names none. Throws on a shape the command cannot read. Pure. */
export function latestReportIdOf(state) {
  if (!isObject(state) || !Object.hasOwn(state, 'report')) return null;
  const match = typeof state.report === 'string' ? /^reports\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,127})\/report\.json$/.exec(state.report) : null;
  if (!match) throw new Error('The workflow state (report) has a shape the command cannot read. Nothing was removed.');
  return match[1];
}

/** The keys of `known_diffs` in a parsed configuration. Throws on a shape the command cannot read. Pure. */
export function knownPairKeysOf(config) {
  if (!isObject(config)) throw new Error('The configuration is not readable, so its known differences are unknown. Nothing was removed.');
  if (config.known_diffs === undefined) return new Set();
  if (!isObject(config.known_diffs)) throw new Error('known_diffs in the configuration has a shape the command cannot read. Nothing was removed.');
  return new Set(Object.keys(config.known_diffs));
}

/** The store path below the configuration directory must hold no symbolic link (the rule of `ensureStore`). Read only. */
export async function assertPlainStorePath(configDir, storePath) {
  const offset = relative(configDir, storePath);
  if (!offset || offset === '..' || offset.startsWith(`..${sep}`) || isAbsolute(offset)) throw new Error('The store must be a subdirectory of the configuration directory.');
  let current = configDir;
  for (const part of offset.split(sep)) {
    current = join(current, part);
    let info;
    try { info = await lstat(current); } catch (error) { if (error.code === 'ENOENT') throw new Error(`There is no store at ${storePath}. Nothing was removed.`); throw error; }
    if (info.isSymbolicLink()) throw new Error('The workflow store must not use symbolic links.');
    if (!info.isDirectory()) throw new Error(`${current} is not a directory.`);
  }
}

async function plainDirectory(path) {
  try { const info = await lstat(path); return info.isDirectory() && !info.isSymbolicLink(); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function readJson(path, missing) {
  let text;
  try { text = await readTextFile(path); } catch (error) { if (error.code === 'ENOENT') return missing; throw error; }
  return JSON.parse(text);
}

async function assertStore(local) {
  const info = await lstat(local).catch(() => null);
  if (!info || info.isSymbolicLink() || !info.isDirectory()) throw new Error('The store must be a real directory. Nothing was removed.');
  const root = await realpath(local);
  const marker = await lstat(join(root, VIEWER_MARKER)).catch(() => null);
  if (!marker || !marker.isFile() || marker.size !== Buffer.byteLength(MARKER_BODY) || (await readFile(join(root, VIEWER_MARKER), 'utf8')) !== MARKER_BODY) {
    throw new Error(`${root} is not a test-kit store: the marker ${VIEWER_MARKER} is missing or foreign. Nothing was removed.`);
  }
  // runs/ may be absent (nothing to prune). reports/ must exist: absence is never read as "no references".
  if ((await plainDirectory(join(root, 'runs'))) === false) throw new Error('runs/ in the store must be a real directory, not a link or a file. Nothing was removed.');
  if (!(await plainDirectory(join(root, 'reports')))) throw new Error('reports/ in the store is missing or is not a real directory, so the references are unknown. Nothing was removed.');
  return root;
}

async function scanRuns(root) {
  let names;
  try { names = await readdir(join(root, 'runs')); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const runs = [];
  for (const id of names.sort()) {
    if (!validId(id)) { runs.push({ id, reason: 'not a safe run id' }); continue; }
    if (!(await plainDirectory(join(root, 'runs', id)))) { runs.push({ id, reason: 'not a real directory' }); continue; }
    try {
      const value = await loadHistoryEvidence(root, 'runs', id, 'run.json');
      if (value.id !== undefined && value.id !== id) { runs.push({ id, reason: 'run.json names another id' }); continue; }
      runs.push({ id, side: value.side, at: typeof value.at === 'string' ? Date.parse(value.at) : NaN });
    } catch { runs.push({ id, reason: 'run.json is not readable' }); }
  }
  return runs;
}

async function scanReports(root) {
  const names = await readdir(join(root, 'reports'));
  const reports = [];
  for (const id of names.sort()) {
    // Any entry that is not a safe-id real directory may hide a reference, so it stops the prune.
    if (!validId(id) || !(await plainDirectory(join(root, 'reports', id)))) throw new Error(`The entry reports/${id} is not a safe report folder, so its runs are unknown. Nothing was removed.`);
    // A report that cannot be read may name any run, so it stops the prune.
    try { reports.push({ id, value: await loadHistoryEvidence(root, 'reports', id, 'report.json') }); }
    catch { throw new Error(`Report ${id} is not readable, so its runs are unknown. Nothing was removed.`); }
  }
  return reports;
}

export const MAX_WALK = 100000;
// True when every entry of the tree has the device number of `dev`. lstat only, no link followed, bounded.
async function sameDevice(dir, dev, statFn, limit = MAX_WALK) {
  const queue = [dir];
  let count = 0;
  while (queue.length) {
    const current = queue.pop();
    const info = await statFn(current);
    if (info.dev !== dev) return false;
    if (++count > limit) return false;
    if (info.isDirectory() && !info.isSymbolicLink()) for (const name of await readdir(current)) queue.push(join(current, name));
  }
  return true;
}

// Remove `<base>/<id>/` for each item, oldest first (R12.5, item 5). A failure stops the loop and leaves the later items.
async function removeFolders(base, items, statFn, walkLimit) {
  const removed = [], refused = [];
  let failed = null;
  // Nothing to remove means no device read.
  const baseDev = items.length ? (await lstat(base)).dev : null;
  for (const item of items) {
    const dir = join(base, item.id);
    try {
      // Check again right before the delete: still a real directory, and its real path is the expected one.
      if (!(await plainDirectory(dir)) || (await realpath(dir)) !== resolve(base, item.id) || !inside(base, dir)) throw new Error('not a real directory in its folder');
      // A mount point inside the folder would let the recursive delete reach another file system. Walk first, link-safe.
      if (!(await sameDevice(dir, baseDev, statFn, walkLimit))) { refused.push({ id: item.id, reason: 'different filesystem, or too many entries to check' }); continue; }
      // The walk takes time. Check the real path once more just before the delete.
      if (!(await plainDirectory(dir)) || (await realpath(dir)) !== resolve(base, item.id)) throw new Error('not a real directory in its folder');
      await rm(dir, { recursive: true });
      removed.push(item.id);
    } catch (error) { failed = { id: item.id, error: error.message }; break; }
  }
  return { removed, refused, failed };
}

/**
 * Plan, and with `yes` remove, the oldest runs beyond `keep` for each side.
 * With `reports`, first the oldest reports beyond `keep` for each group (R12.5, item 8).
 * Without `yes` nothing is written, not even a lock.
 * A failed removal stops the command. The runs after it stay.
 * @returns {Promise<{ output: object, exitCode: number }>}
 */
export async function pruneHistory({ local, keep = DEFAULT_KEEP, yes = false, reports: withReports = false, knownPairKeys, beforeRelease, lstatSeam, walkLimit = MAX_WALK } = {}) {
  const statFn = lstatSeam ?? lstat;
  parseKeep(keep);
  // The known differences protect reports. A caller must pass them, so a missing set never drops the protection.
  if (withReports && !(knownPairKeys instanceof Set)) throw new Error('--reports needs the known differences of the configuration. Nothing was removed.');
  const root = await assertStore(local);
  // The workflow lock keeps a writer out while the command reads references and removes runs.
  // The lock holds a file `owner` with a random token. The release removes the lock only while it is still ours.
  const token = randomUUID();
  const lockPath = join(root, 'lock');
  let locked = false;
  if (yes) {
    try { await mkdir(lockPath); }
    catch (error) { if (error.code === 'EEXIST') throw new Error('A workflow already owns this store. Remove its lock only after the process stops. Nothing was removed.'); throw error; }
    locked = true;
    try { await writeFile(join(lockPath, 'owner'), token, { flag: 'wx' }); }
    catch (error) { await rmdir(lockPath).catch(() => {}); throw error; }
  }
  const release = async () => {
    if (!locked) return null;
    try {
      const info = await lstat(lockPath);
      if (info.isDirectory() && !info.isSymbolicLink() && (await readFile(join(lockPath, 'owner'), 'utf8')) === token) {
        await unlink(join(lockPath, 'owner'));
        await rmdir(lockPath);
        return null;
      }
    } catch { /* fall through to the warning */ }
    return `test-kit: warning: the lock ${lockPath} is no longer the one this command made. It was left in place.`;
  };
  let result;
  try {
    if (!yes && (await lstat(join(root, 'lock')).catch(() => null))) throw new Error('A workflow already owns this store. Nothing was removed.');
    const reports = await scanReports(root);
    const state = await readJson(join(root, 'state.json'), null).catch(() => { throw new Error('The workflow state is not readable. Nothing was removed.'); });
    // Every report is checked for its shape first, also one that `--reports` removes.
    collectReferences({ reports, state });
    // With --reports, the reports beyond `keep` per group go first. Their runs are then free for the run plan (R12.5, item 8).
    const reportPlan = withReports ? planReportPrune({ reports, keep, knownPairKeys, latestReportId: latestReportIdOf(state) }) : null;
    const leaving = new Set(reportPlan ? reportPlan.remove.map(report => report.id) : []);
    const referenced = collectReferences({ reports: reports.filter(report => !leaving.has(report.id)), state });
    const plan = planPrune({ runs: await scanRuns(root), keep, referenced });
    const output = { store: root, keep, dryRun: !yes, wouldRemove: plan.remove.map(run => run.id), removed: [], failed: null, kept: plan.keptCount + plan.skipped.length, skipped: plan.skipped };
    if (reportPlan) output.reports = { wouldRemove: reportPlan.remove.map(report => report.id), removed: [], failed: null, kept: reportPlan.keptCount + reportPlan.skipped.length, skipped: reportPlan.skipped };
    if (!yes) { result = { output, exitCode: 0 }; return result; }
    delete output.wouldRemove;
    if (reportPlan) {
      delete output.reports.wouldRemove;
      const done = await removeFolders(join(root, 'reports'), reportPlan.remove, statFn, walkLimit);
      output.reports.removed = done.removed;
      output.reports.failed = done.failed;
      output.reports.skipped = [...output.reports.skipped, ...done.refused];
      output.reports.kept = reportPlan.remove.length - done.removed.length + reportPlan.keptCount + reportPlan.skipped.length;
      // A report that stays may name a run of the plan. So any report that stays stops the run removal.
      if (done.removed.length !== reportPlan.remove.length) {
        output.kept = plan.remove.length + plan.keptCount + plan.skipped.length;
        result = { output, exitCode: done.failed ? 1 : 0 };
        return result;
      }
    }
    const done = await removeFolders(join(root, 'runs'), plan.remove, statFn, walkLimit);
    output.removed = done.removed;
    output.failed = done.failed;
    output.skipped = [...output.skipped, ...done.refused];
    output.kept = plan.remove.length - output.removed.length + plan.keptCount + plan.skipped.length;
    result = { output, exitCode: output.failed ? 1 : 0 };
    return result;
  } finally {
    if (beforeRelease) await beforeRelease(lockPath); // test seam
    const warning = await release();
    if (warning && result) result.stderr = [warning];
    else if (warning) process.stderr.write(`${warning}\n`);
  }
}
