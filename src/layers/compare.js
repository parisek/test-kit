// One 1.9 capture artifact of one cell in a pair report (section 6, "New layers"). It reads the two stored files,
// writes the difference sidecar and returns the index at viewport scope, with `a`, `b`, `diff` and `scope.checks`, and
// the findings of the selected checks (layer `package`), as the `content` artifact does (R9.10).
import { errorText } from '../report/safe.js';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { readSidecar } from '../artifacts/compare.js';
import { artifactState } from '../artifacts/state.js';
import { settingsHash } from '../config/settings.js';
import { absoluteFingerprints } from '../allowlist/fingerprint.js';
import { LAYER_CHECKS } from '../report/catalog.js';
import { LAYERS, sidecarPath, MAX_LAYER_BYTES } from './index.js';

const ownOrigin = run => { try { return new URL(run.settings.sides[run.side].origin).origin; } catch { return null; } };
// The catalog entries of the checks that a layer selects (R5.1: selecting the artifact selects its checks).
export const layerCatalog = kind => Object.fromEntries(LAYERS[kind].checks.map(id => [id, { basis: LAYER_CHECKS[id].basis, layer: LAYER_CHECKS[id].layer, title: LAYER_CHECKS[id].title }]));

// Reads and checks one stored file. Throws an error with a safe message that names the run.
export async function readLayerFile({ kind, run, index, targetId, viewportId, runsRoot }) {
  const name = `The ${kind} file of run ${run.id}`;
  if (index?.path !== sidecarPath(kind, targetId, viewportId)) throw new Error(`${name} has an unexpected path.`);
  let bytes;
  try { bytes = await readSidecar(join(runsRoot, run.id), index.path, MAX_LAYER_BYTES); }
  catch { throw new Error(`${name} is missing or exceeds its limit.`); }
  if (index.sha256 !== 'sha256:' + createHash('sha256').update(bytes).digest('hex')) throw new Error(`${name} changed after capture.`);
  let value;
  try { value = JSON.parse(bytes); } catch { throw new Error(`${name} is not JSON.`); }
  try { return { bytes, record: LAYERS[kind].read(value) }; }
  catch (error) { throw new Error(`${name} is invalid. ${error?.code === 'LAYER_SHAPE' ? error.message : ''}`.trim()); }
}

export async function compareLayerArtifact({ kind, a, b, ac, bc, runsRoot, output, targetId, viewportId }) {
  const layer = LAYERS[kind];
  const indexes = [ac?.artifacts?.[kind], bc?.artifacts?.[kind]];
  const scope = { checks: [...layer.checks] };
  const artifact = { kind, state: artifactState(...indexes), scope, a: null, b: null, diff: null };
  const fail = (state, diagnostic) => { artifact.state = state; artifact.diagnostic ??= String(diagnostic).slice(0, 500); return { artifact, findings: [] }; };
  if (artifact.state !== 'complete') {
    const failed = indexes.find(index => index?.state === 'failed');
    return fail(artifact.state, artifact.state === 'incompatible' ? `The ${kind} artifacts of A and B have other tools, versions, settings or browser versions.`
      : failed?.error?.message ?? `Requested ${kind} evidence is missing or failed.`);
  }
  const viewport = run => run.settings.viewports.find(item => item.id === viewportId);
  if (settingsHash(viewport(a) ?? null) !== settingsHash(viewport(b) ?? null) || settingsHash(a.captureSettings?.browser ?? null) !== settingsHash(b.captureSettings?.browser ?? null))
    return fail('incompatible', `The ${kind} viewports or browser settings of A and B differ.`);
  const records = [];
  for (const [index, run, side] of [[indexes[0], a, 'a'], [indexes[1], b, 'b']]) {
    let read;
    try { read = await readLayerFile({ kind, run, index, targetId, viewportId, runsRoot }); }
    catch (error) { return fail('failed', errorText(error)); }
    const src = `runs/${run.id}/${index.path}`;
    await mkdir(dirname(join(output, src)), { recursive: true }); await writeFile(join(output, src), read.bytes);
    artifact[side] = { kind, src, tool: index.tool, version: index.version, settingsHash: index.settingsHash, browserVersion: index.browserVersion, bytes: read.bytes.length };
    records.push(read.record);
  }
  const result = layer.compare(records[0], records[1], { a: ownOrigin(a), b: ownOrigin(b) });
  const src = `diff/${kind}/${targetId}/${viewportId}.json`;
  await mkdir(dirname(join(output, src)), { recursive: true });
  await writeFile(join(output, src), JSON.stringify({ changed: result.changed, ...result.detail }));
  // A check that could not run on its evidence makes the artifact `missing` (R8.7); its findings stay.
  if (result.incomplete) { artifact.state = 'missing'; artifact.diagnostic = String(result.incomplete).slice(0, 500); }
  artifact.diff = { kind, src, tool: `test-kit-${kind}-compare`, version: layer.version, settingsHash: settingsHash({ kind, version: layer.version }),
    changed: result.changed, checks: scope.checks.length, counts: result.counts };
  // R9.8: an absolute finding names the run it checks (run B) and gets its fingerprint from its evidence.
  const prints = absoluteFingerprints(result.findings.map(item => item.basis === 'absolute' ? { checkId: item.checkId, targetId, viewportId, artifact: kind, message: item.message, evidence: item.evidence } : null));
  const findings = result.findings.map((item, number) => ({ ...prints[number], id: `${kind}-${targetId}-${viewportId}-${item.checkId}-${number}`, targetId, viewportId,
    artifact: kind, checkId: item.checkId, layer: 'package', ...(item.basis === 'absolute' ? { runId: b.id } : {}), severity: item.severity, message: item.message, evidence: item.evidence }));
  return { artifact, findings };
}
