// The progress file of a run that already ended (R6.44). The rules of the file are in progress.js.
import { randomUUID } from 'node:crypto';
import { rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { plainPath } from '../delta/store.js';
import { boundedRead } from '../server/files.js';
import { acceptProgress, MAX_PROGRESS_BYTES, PROGRESS_FILE } from './progress.js';

/**
 * Writes `failed` to the progress file of a run whose capture ended, because the command stopped before its report. It
 * changes only a valid file (R6.46) that says `complete` or `partial`. It never throws: the error of the command counts.
 * @returns {Promise<boolean>} true when the file was written
 */
export async function failEndedProgress(store, runId, { now = () => new Date() } = {}) {
  const file = join(store, 'runs', runId, PROGRESS_FILE);
  const temp = join(dirname(file), `.progress-${randomUUID()}.tmp`);
  try {
    if ((await plainPath(store, file)).size > MAX_PROGRESS_BYTES) return false;
    const progress = acceptProgress(JSON.parse((await boundedRead(file, MAX_PROGRESS_BYTES)).toString('utf8')), runId);
    if (!progress || !['complete', 'partial'].includes(progress.state)) return false;
    await writeFile(temp, JSON.stringify({ ...progress, state: 'failed', updatedAt: now().toISOString() }));
    await rename(temp, file);
    return true;
  } catch {
    await unlink(temp).catch(() => {});
    return false;
  }
}
