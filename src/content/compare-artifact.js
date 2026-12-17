import { comparatorIndex } from '../rules/evidence.js';
import { gunzipSync } from 'node:zlib';
import { storedResponses as responses } from './responses.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { readSidecar } from '../artifacts/compare.js';
import { artifactState } from '../artifacts/state.js';
import { settingsHash, settleRecipe, settlementMatches } from '../config/settings.js';
import { validateContentSnapshot } from './snapshot.js';
import { compareContentSnapshots } from './compare.js';
import { CHECK_VERSION, needsServerHtml } from '../checks/index.js';
import { serverHtml, pageLocation } from './server-html.js';
import { safeCount } from '../checks/builtin/text-difference.js';

export async function compareContentArtifact({ a, b, ac, bc, runsRoot, output, targetId, viewportId, contentChecks, contentExpectedLanguage }) {
  const indexes = [ac?.artifacts?.content, bc?.artifacts?.content];
  const policy = run => ({ checks: contentChecks ?? run.settings.checks ?? [], expectedLanguage: contentExpectedLanguage ?? run.settings.content?.expectedLanguage ?? null });
  // The selected checks come from the settings of run B, never from the viewer (owner decision 2, R8.7).
  const result = { kind: 'content', state: artifactState(...indexes), scope: { checks: [...policy(b).checks] }, a: null, b: null, diff: null };
  const viewport = run => run.settings.viewports.find(item => item.id === viewportId);
  if (result.state === 'complete' && (settingsHash(policy(a)) !== settingsHash(policy(b))
    || settingsHash(viewport(a)) !== settingsHash(viewport(b))
    || settingsHash(a.captureSettings?.browser ?? null) !== settingsHash(b.captureSettings?.browser ?? null))) result.state = 'incompatible';
  if (indexes.every(Boolean)) {
    try {
      const targets = [a, b].map(run => run.settings.targets.find(target => target.id === targetId));
      const recipes = [a, b].map((run, index) => settleRecipe(run.settings, run.side, targets[index]));
      if (![a, b].every((run, index) => settlementMatches([ac, bc][index], run.settings, run.side, targets[index]))
        || settingsHash(recipes[0]) !== settingsHash(recipes[1])) result.state = 'incompatible';
    } catch { result.state = 'incompatible'; }
  }
  const snapshots = [];
  for (const [index, run, side] of [[indexes[0], a, 'a'], [indexes[1], b, 'b']]) {
    if (index?.state !== 'captured') { snapshots.push(null); continue; }
    try {
      const stored = await readSidecar(join(runsRoot, run.id), index.path);
      if (!index.path.endsWith('.json.gz')) throw new Error('Content storage compression is missing.');
      const body = gunzipSync(stored, { maxOutputLength: 2 * 1024 * 1024 });
      const snapshot = validateContentSnapshot(JSON.parse(body));
      const src = `runs/${run.id}/${index.path.slice(0, -3)}`;
      await mkdir(dirname(join(output, src)), { recursive: true }); await writeFile(join(output, src), body); snapshots.push(snapshot);
      result[side] = { kind: 'content', src, tool: index.tool, version: index.version, settingsHash: index.settingsHash, browserVersion: index.browserVersion, bytes: body.length };
    } catch { snapshots.push(null); result.state = 'failed'; result.diagnostic = 'Content snapshot is missing, invalid, or exceeds its limit.'; }
  }
  if (result.state === 'complete' && snapshots.every(Boolean)) {
    const checks = policy(b).checks;
    // R7.8: the expected strings come from the target in run B, as the selected checks do. Only `expect-text` reads the DOM body.
    const target = b.settings.targets.find(item => item.id === targetId);
    const expectText = target?.expectText;
    // R7.9: a selector target holds a fragment. The heading outline of a fragment has no h1 rule.
    const fragment = Boolean(target?.selector);
    const html = async (index, run) => {
      if (!checks.includes('expect-text') || typeof index.bodyPath !== 'string' || !index.bodyPath.endsWith('.body.html.gz')) return undefined;
      try { return gunzipSync(await readSidecar(join(runsRoot, run.id), index.bodyPath), { maxOutputLength: 2 * 1024 * 1024 }).toString('utf8'); } catch { return undefined; }
    };
    // R6.53: the machine readability checks read the stored html artifact of the same run and cell.
    const server = async (run, capture) => needsServerHtml(checks) ? { serverHtml: await serverHtml({ run, capture, expectStatus: target?.expectStatus, runsRoot }), ...pageLocation(run, targetId) } : {};
    const detail = compareContentSnapshots(...snapshots, { checks, expectedLanguage: policy(b).expectedLanguage, expectText, fragment,
      htmlA: await html(indexes[0], a), htmlB: await html(indexes[1], b), serverA: await server(a, ac), serverB: await server(b, bc),
      targetId, viewportId, sideA: a.side, sideB: b.side, responsesA: responses(a, viewportId), responsesB: responses(b, viewportId) });
    const src = `diff/content/${targetId}/${viewportId}.json`;
    await mkdir(dirname(join(output, src)), { recursive: true }); await writeFile(join(output, src), JSON.stringify(detail));
    // Lines that exist on one side only (R11.4: `summary` counts the targets with a gap from this number).
    const lineGaps = detail.findings.reduce((sum, item) => sum + (item.checkId === 'text-difference' ? safeCount(item.evidence.onlyInACount) + safeCount(item.evidence.onlyInBCount) : 0), 0);
    result.diff = { kind: 'content', src, tool: 'test-kit-content-checks', version: CHECK_VERSION,
      ...comparatorIndex('content', {}, policy(b)), changed: detail.changed, incomplete: detail.incomplete, checks: checks.length, ...(lineGaps ? { lineGaps } : {}) };
    if (detail.incomplete || !checks.length) { result.state = 'missing'; result.diagnostic = detail.incomplete ? 'Content checks have unknown or incomplete evidence.' : 'No content checks are selected.'; }
    return { artifact: result, findings: detail.findings };
  }
  result.diagnostic ??= result.state === 'incompatible' ? 'Content settings, extractor versions, or check policies differ.' : 'Requested content evidence is incomplete.';
  return { artifact: result, findings: [] };
}
