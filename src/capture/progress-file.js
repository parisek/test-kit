// The progress file of a run that already ended (R6.44). The rules of the file are in progress.js.
import { randomUUID } from 'node:crypto';
import { rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { plainPath } from '../delta/store.js';
import { boundedRead } from '../server/files.js';
import { acceptProgress, MAX_PROGRESS_BYTES, PROGRESS_FILE } from './progress.js';

/**
 * Writes `failed` to the progress file of a run whose capture ended, because the command stopped before its report. It
 * changes only a valid file (R6.46) that does not say `failed`. A file that still says `running` missed its last write:
 * the capture is over here, so nothing else writes the file. It never throws: the error of the command counts.
 * A write that fails is a warning (R6.44).
 * @returns {Promise<boolean>} true when the file was written
 */
export async function failEndedProgress(store, runId, { now = () => new Date(), warn = () => {}, move = rename } = {}) {
  const file = join(store, 'runs', runId, PROGRESS_FILE);
  const temp = join(dirname(file), `.progress-${randomUUID()}.tmp`);
  let progress;
  try {
    if ((await plainPath(store, file)).size > MAX_PROGRESS_BYTES) return false;
    progress = acceptProgress(JSON.parse((await boundedRead(file, MAX_PROGRESS_BYTES)).toString('utf8')), runId);
    if (!progress || progress.state === 'failed') return false;
  } catch { return false; }
  // R6.45: the estimate when the run ends.
  const estimate = progress.estimate.basis === 'this-run' ? { remainingMs: 0, basis: 'this-run' } : { remainingMs: null, basis: 'none' };
  try {
    await writeFile(temp, JSON.stringify({ ...progress, state: 'failed', updatedAt: now().toISOString(), current: null, estimate }));
    await move(temp, file);
    return true;
  } catch {
    await unlink(temp).catch(() => {});
    warn('Warning PROGRESS_WRITE_FAILED: the progress file could not be written. No report of this run comes.');
    return false;
  }
}
