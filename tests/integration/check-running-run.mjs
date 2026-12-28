// Explicit browser integration check (R10.24, R10.13, R10.16, #574): while a command captures, `index.json` of the store
// lists the running run with its progress file, and the shipped viewer shows it in the header (R10.22). After the command
// neither does.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { chromium } from '@playwright/test';
import { run as cli } from '../../src/cli/run.js';
import { runWorkflow } from '../../src/workflow/index.js';
import { acceptProgress } from '../../src/capture/progress.js';

const directory = await realpath(await mkdtemp(join(tmpdir(), 'test-kit-running-')));
const store = join(directory, 'test-kit');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
// A plain static server of the store, as a project uses it.
const files = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const name = path === '/' ? 'index.html' : path.slice(1);
  try {
    const body = await readFile(join(store, name));
    response.setHeader('Content-Type', TYPES[extname(name)] ?? 'application/octet-stream');
    response.end(body);
  } catch { response.statusCode = 404; response.end(); }
});
let browser;
// The text of the run chip in a fresh page of the viewer, or null when the loaded header has none.
async function chip(running) {
  const page = await browser.newPage();
  try {
    await page.goto(`http://127.0.0.1:${files.address().port}/#runs`);
    await page.locator('nav a').first().waitFor();
    if (running) return await page.locator('[data-run-chip]').textContent({ timeout: 10000 });
    await page.locator('[data-run-chip]').waitFor({ state: 'detached' });
    await page.waitForLoadState('networkidle');
    return await page.locator('[data-run-chip]').count() ? 'shown' : null;
  } finally { await page.close(); }
}
let seen = [];
// The page answers only after the check read the index, so the run is running for certain.
const site = createServer(async (request, response) => {
  if (request.url === '/') {
    try {
      const { runs } = await json(join(store, 'index.json'));
      const row = runs.find(item => item.progress !== null) ?? null;
      seen.push({ runs, row, progress: row && acceptProgress(await json(join(store, row.progress)), row.id), chip: seen.length ? null : await chip(true) });
    } catch (error) { seen.push({ error }); }
  }
  response.setHeader('Content-Type', 'text/html');
  response.end('<!doctype html><title>Example site</title><h1>Example site</h1>');
});
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
await new Promise(resolve => files.listen(0, '127.0.0.1', resolve));
try {
  browser = await chromium.launch();
  const configPath = join(directory, 'test-kit.config.json');
  await writeFile(configPath, JSON.stringify({ schemaVersion: 1, sides: { local: { origin: `http://127.0.0.1:${site.address().port}` } },
    targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'small', width: 300, height: 200 }] }));
  for (const argv of [['run'], ['before'], ['after'], ['capture', '--side', 'local']]) {
    seen = [];
    const out = [], err = [];
    const code = await cli([...argv, '--config', configPath], { out: { write: value => out.push(value) }, err: { write: value => err.push(value) } }, '0.0.0');
    assert.equal(code, 0, `${argv[0]} succeeds: ${err.join('')}`);
    const { id } = JSON.parse(out.join(''));
    const during = seen[0];
    assert.ifError(during?.error);
    assert.equal(during.row?.id, id, `${argv[0]}: the index lists the running run (R10.24)`);
    assert.equal(during.row.path, `runs/${id}/run.json`);
    assert.equal(during.runs.filter(item => item.progress !== null).length, 1, 'at most one run has a progress (R10.13)');
    assert.deepEqual([during.progress?.command, during.progress?.state], [argv[0], 'running']);
    assert.match(during.chip, /^Run .+ · 0 %$/, `${argv[0]}: the viewer shows the running run (R10.22, R10.24)`);
    assert.equal(await chip(false), null, `${argv[0]}: the viewer shows no ended run in the header`);
    const after = await json(join(store, 'index.json'));
    assert.ok(after.runs.some(item => item.id === id) && after.runs.every(item => item.progress === null), `${argv[0]}: an ended run has no progress in the index`);
  }
  // R6.44, R10.24: the comparison of `after` fails after the capture ended. A page that waits for the report shows it.
  const page = await browser.newPage();
  let failedId;
  await assert.rejects(runWorkflow('after', { config: configPath }, { warn: () => {}, compareRuns: async ({ runB }) => {
    failedId = runB;
    await page.goto(`http://127.0.0.1:${files.address().port}/#run/${runB}`);
    await page.locator('[data-report-wait=waiting]').waitFor();
    throw new Error('comparison stopped');
  } }), /comparison stopped/);
  await page.locator('[data-state=run-failed]').waitFor({ timeout: 15000 });
  assert.match(await page.locator('[data-state=run-failed]').textContent(), /Every cell ended/);
  assert.equal((await json(join(store, 'runs', failedId, 'run.json'))).state, 'complete');
  await page.close();
  const { reports } = await json(join(store, 'index.json'));
  assert.deepEqual(reports.map(row => row.title), ['local: before → after'], 'a pair of one side names its runs (#565)');
  console.log('running run: run, before, after and capture list it in index.json and in the viewer while they capture, and a failed comparison ends the wait');
} finally {
  await browser?.close();
  files.closeAllConnections();
  await new Promise(resolve => files.close(resolve));
  site.closeAllConnections();
  await new Promise(resolve => site.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
