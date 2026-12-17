// Explicit browser check of the `console` artifact (R6.65 to R6.67, #532). The default unit suite does not capture pages.
// The page is synthetic: the server changes one script between two captures.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture } from '../../../src/capture/index.js';
import { compareRuns } from '../../../src/compare/runs.js';
import { queryArtifact } from '../../../src/query/artifact.js';
import { summarizeReport } from '../../../src/query/summary.js';
import { targetClass } from '../../../src/report/classify.js';

const directory = await mkdtemp(join(tmpdir(), 'test-kit-console-'));
let variant = 'first';
const page = () => `<!doctype html><html lang="en"><head><title>Example site</title></head><body><h1>Example site</h1>
<img src="https://third.example-site.net/pixel.png?token=secret" alt="">
<img src="/missing.png?token=secret" alt="">
<script>
console.error('Load failed for http://127.0.0.1:9/private/path?token=secret');
console.warn('A warning');
console.log('A log line is not stored');
console.error('Repeated'); console.error('Repeated');
${variant === 'second' ? "setTimeout(() => { throw new Error('Late failure'); }, 0);" : ''}
</script></body></html>`;
const site = createServer((request, response) => {
  if (request.url === '/') { response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); response.end(page()); return; }
  response.writeHead(404, { 'Content-Type': 'text/plain' }); response.end('Not found');
});
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
try {
  const origin = `http://127.0.0.1:${site.address().port}`;
  const configPath = join(directory, 'config.json');
  const config = { schemaVersion: 1, sides: { local: { origin, thirdParty: 'drop', settle: { disableMotion: true } } },
    targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'wide', width: 1024, height: 768 }], artifacts: ['screenshot', 'console'], runsRoot: 'runs' };
  await writeFile(configPath, JSON.stringify(config));
  const runsRoot = join(directory, 'runs');
  const first = await capture({ configPath, side: 'local' });
  const again = await capture({ configPath, side: 'local' });
  variant = 'second';
  const second = await capture({ configPath, side: 'local' });
  assert.equal(first.run.state, 'complete');
  const entry = first.run.captures[0].artifacts.console;
  assert.equal(entry.state, 'captured');
  assert.equal(entry.path, 'console/home/wide.json');
  assert.equal(entry.tool, 'test-kit-console');
  assert.match(entry.sha256, /^sha256:[a-f0-9]{64}$/);
  assert.ok(first.run.tools.some(tool => tool.artifact === 'console' && tool.name === 'test-kit-console'));
  const stored = JSON.parse(await readFile(join(first.runDir, entry.path), 'utf8'));
  assert.doesNotMatch(JSON.stringify(stored), /secret|private|pixel\.png|missing\.png/, 'No path or query string is stored.');
  const kinds = stored.items.map(item => `${item.kind}:${item.text}`);
  assert.ok(kinds.includes('error:Load failed for http://127.0.0.1:9'), kinds.join('\n'));
  assert.ok(kinds.includes('warning:A warning'));
  assert.ok(!kinds.some(text => text.includes('A log line')));
  assert.equal(stored.items.find(item => item.text === 'Repeated').count, 2);
  // The 404 of an own image is a console error and a failed request is absent: the browser loaded the 404 answer.
  assert.ok(kinds.some(text => text.startsWith('error:Failed to load resource: the server responded with a status of 404')));
  // The dropped third-party image is not a failed request, and its console message counts in policyOmitted (R6.65).
  assert.ok(!stored.items.some(item => item.source === 'https://third.example-site.net'), JSON.stringify(stored.items));
  assert.equal(stored.policyOmitted, 1);
  assert.equal(stored.itemsOmitted, 0);
  const second0 = JSON.parse(await readFile(join(second.runDir, second.run.captures[0].artifacts.console.path), 'utf8'));
  assert.ok(second0.items.some(item => item.kind === 'pageerror' && item.text === 'Late failure' && item.source === origin), JSON.stringify(second0.items));

  const same = await compareRuns({ runsRoot, runA: first.run.id, runB: again.run.id, outputDir: join(directory, 'same') });
  const sameIndex = same.report.entries[0].viewports[0].artifacts.console;
  assert.equal(sameIndex.state, 'complete');
  assert.equal(sameIndex.diff.changed, false);
  assert.deepEqual(sameIndex.scope.checks, ['console-errors', 'console-change']);
  assert.ok(same.report.findings.every(item => item.checkId !== 'console-change'));

  const changed = await compareRuns({ runsRoot, runA: first.run.id, runB: second.run.id, outputDir: join(directory, 'changed') });
  const report = changed.report;
  const index = report.entries[0].viewports[0].artifacts.console;
  assert.equal(index.state, 'complete');
  assert.equal(index.diff.changed, true);
  const added = report.findings.filter(item => item.checkId === 'console-change');
  assert.deepEqual(added.map(item => item.message), ['New console pageerror: Late failure']);
  const absolute = report.findings.filter(item => item.checkId === 'console-errors');
  assert.ok(absolute.length >= 3 && absolute.every(item => item.runId === second.run.id && /^sha256:/.test(item.evidenceFingerprint)));
  assert.equal(report.checks['console-errors'].basis, 'absolute');
  assert.equal(report.checks['console-change'].basis, 'relative');
  assert.equal(targetClass(report, report.entries[0]), 'unexplained');
  const reportPath = join(directory, 'changed', 'report.json');
  await writeFile(reportPath, JSON.stringify(report));
  const answer = await queryArtifact(reportPath, { target: 'home', viewport: 'wide', artifact: 'console', maxLines: 2 });
  assert.equal(answer.state, 'complete');
  assert.equal(answer.facts.b.items.length, 2);
  assert.ok(answer.facts.b.itemsOmitted >= 3);
  assert.deepEqual(answer.facts.added, [{ kind: 'pageerror', text: 'Late failure', source: origin }]);
  const summary = summarizeReport(report);
  assert.equal(summary.console.cells, 1);
  assert.equal(summary.console.errors, absolute.length);
  console.log('console artifact check passed');
} finally {
  site.close();
  await rm(directory, { recursive: true, force: true });
}
