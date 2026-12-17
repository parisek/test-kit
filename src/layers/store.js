// Writes the sidecar and the capture entry of a 1.9 capture artifact (section 6, "New layers"; R6.4).
import { createHash } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { sidecarPath, MAX_LAYER_BYTES } from './index.js';

// The entry of a failed step: the artifact fails alone, and the cell keeps its other artifacts.
export const failedLayer = (kind, provenance, message) => ({ kind, ...provenance, state: 'failed',
  error: { code: `${kind.toUpperCase()}_CAPTURE_FAILED`, message: String(message).slice(0, 300) } });

// `provenance` is { tool, version, browserVersion, settingsHash }. `read` returns the record. `valid` says whether the page
// is still the evidence of the side (no edge stop, no blocked request, the own origin).
// `read` may return `{ record, failure }`: a step that changes the page (the consent action) keeps its facts in the file
// and still fails its artifact with the reason (R6.62).
export async function storeLayer({ kind, provenance, runDir, targetId, viewportId, read, valid = () => true, failing = false }) {
  const path = sidecarPath(kind, targetId, viewportId);
  const file = join(runDir, path);
  let written = false;
  try {
    const result = await read();
    const record = failing ? result.record : result;
    const failure = failing ? result.failure : null;
    const bytes = Buffer.from(JSON.stringify(record));
    if (bytes.length > MAX_LAYER_BYTES) return failedLayer(kind, provenance, `The ${kind} record exceeds its limit of 2 MiB.`);
    if (!valid()) return failedLayer(kind, provenance, `The ${kind} record is unavailable: the cell ended or the page left its side.`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes, { mode: 0o600 });
    written = true;
    const entry = { kind, ...provenance, state: 'captured', path, bytes: bytes.length, sha256: 'sha256:' + createHash('sha256').update(bytes).digest('hex') };
    return failure ? { ...entry, state: 'failed', error: { code: `${kind.toUpperCase()}_CAPTURE_FAILED`, message: String(failure).slice(0, 300) } } : entry;
  } catch (error) {
    if (written) await unlink(file).catch(() => {});
    return failedLayer(kind, provenance, typeof error?.layerMessage === 'string' ? error.layerMessage : `The ${kind} record is unavailable.`);
  }
}
