// Explicit browser integration check. npm test does not discover this file.
// R11.50 to R11.52: a real capture reads robots.txt and llms.txt once per run, before the first cell, and
// the comparison, the query and the summary read them. The settings hash of the cells stays the same.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture } from '../../src/capture/index.js';
import { compareRuns } from '../../src/compare/runs.js';
import { querySiteFiles } from '../../src/query/site-files.js';
import { summarizeReport } from '../../src/query/summary.js';
import { serve } from '../../src/server/serve.js';
import { chromium } from '@playwright/test';

const start = async files => {
  const log = [];
  const server = createServer((request, response) => {
    log.push(`${request.method} ${request.url}`);
    if (Object.hasOwn(files, request.url)) { response.writeHead(200, { 'content-type': 'text/plain' }); response.end(files[request.url]); return; }
    if (request.url === '/') { response.writeHead(200, { 'content-type': 'text/html' }); response.end('<!doctype html><html lang="en"><title>Example site</title><h1>Example site</h1></html>'); return; }
    response.writeHead(404); response.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${server.address().port}`, log, close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }) };
};

const directory = await mkdtemp(join(tmpdir(), 'test-kit-site-files-'));
const a = await start({ '/robots.txt': 'User-agent: *\nDisallow: /admin\n' });
const b = await start({ '/robots.txt': 'User-agent: *\nDisallow: /\n', '/llms.txt': '# Example site\n' });
let viewer, browser;
try {
  const configPath = join(directory, 'config.json');
  const config = { schemaVersion: 1, sides: { a: { origin: a.origin }, b: { origin: b.origin } }, targets: [{ id: 'home', kind: 'page', path: '/' }],
    viewports: [{ id: 'desktop', width: 800, height: 600 }], artifacts: ['screenshot', 'site-files'], runsRoot: 'runs' };
  await writeFile(configPath, JSON.stringify(config));
  const runA = await capture({ configPath, side: 'a' });
  const runB = await capture({ configPath, side: 'b' });
  assert.deepEqual(a.log.slice(0, 3), ['GET /robots.txt', 'GET /llms.txt', 'GET /'], 'one GET for each file, before the first cell');
  assert.equal(a.log.filter(line => line.endsWith('.txt')).length, 2, 'once per run');
  assert.equal(runA.run.siteFiles.files.robots.state, 'found');
  assert.equal(runA.run.siteFiles.files.llms.state, 'absent');
  assert.equal(await readFile(join(runA.runDir, 'site-files/robots.txt'), 'utf8'), 'User-agent: *\nDisallow: /admin\n');
  assert.equal(runA.run.state, 'complete');
  assert.equal(runA.run.settings.artifacts.includes('site-files'), false, 'the cells do not see the artifact');
  // The settings hash of a run with site files equals the hash of a run without them.
  await writeFile(configPath, JSON.stringify({ ...config, artifacts: ['screenshot'] }));
  const plain = await capture({ configPath, side: 'a' });
  assert.equal(plain.run.settingsHash, runA.run.settingsHash);
  assert.equal(plain.run.siteFiles, undefined);
  const { report, reportPath } = await compareRuns({ runsRoot: join(directory, 'runs'), runA: runA.run.id, runB: runB.run.id, outputDir: join(directory, 'out') });
  const ids = report.findings.filter(finding => finding.artifact === 'site-files').map(finding => finding.id).sort();
  assert.deepEqual(ids, ['robots-blocks-all-b', 'site-files-llms', 'site-files-robots']);
  const answer = await querySiteFiles(reportPath);
  assert.deepEqual(answer.files.map(file => [file.file, file.a.state, file.b.state]), [['robots.txt', 'found', 'found'], ['llms.txt', 'absent', 'found']]);
  assert.deepEqual(summarizeReport(report).siteFiles, { changed: 2, absent: 1 });
  // The viewer shows the report with the project entry without a page error.
  viewer = await serve({ reportPath });
  // The viewer does not show site files yet, so the server serves none of their files.
  assert.equal((await fetch(`${viewer.origin}/runs/${runB.run.id}/site-files/robots.txt`)).status, 404, 'the raw body is not served');
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(viewer.origin);
  await page.waitForLoadState('networkidle');
  assert.deepEqual(errors, []);
  assert.equal(await page.locator('text=Report cannot be shown').count(), 0);
  console.log('Site files: one GET per file before the first cell, stored bodies, same cell hash, findings, query and summary verified.');
} finally { await browser?.close(); await viewer?.close(); await a.close(); await b.close(); await rm(directory, { recursive: true, force: true }); }
