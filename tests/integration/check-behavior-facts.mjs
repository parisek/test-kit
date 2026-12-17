// R6.78: behavior facts in a real browser. A covered button gives `intercepted` with the preview of the covering
// element, `facts.at` names the element on top, and the step timer gives `timeout` without `covering`.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { runBehavior } from '../../src/behavior/index.js';
import { validateBehaviorSnapshot } from '../../src/behavior/snapshot.js';
const page = `<style>#bar{position:fixed;left:0;top:0;width:100%;height:120px;background:#eee;z-index:5}</style>
<button id="open" style="position:absolute;top:40px;left:40px">Open</button>
<div id="bar" class="consent bar wide extra" data-x="\u001b[31m">Cookie bar <b>accept</b></div>
<button id="hidden" style="display:none">Hidden</button>
<button id="free" style="position:absolute;top:300px;left:40px">Free</button>
<iframe srcdoc="<p>frame</p>" style="position:absolute;top:400px;left:0;width:300px;height:100px;z-index:5"></iframe>
<button id="framed" style="position:absolute;top:420px;left:40px">Framed</button>`;
const server = createServer((request, response) => { response.setHeader('Content-Type', 'text/html'); response.end(page); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const directory = await mkdtemp(join(tmpdir(), 'test-kit-behavior-facts-'));
const browser = await chromium.launch({ headless: true });
const clicks = { name: 'clicks', detect: async page => ['#open', '#hidden', '#free', '#framed'].map(selector => page.locator(selector)),
  run: async (page, button, facts) => { const seen = await facts.at(button); await button.click({ timeout: 700 }); return { seen: seen?.inside ?? null }; } };
const twoArguments = { name: 'two-arguments', detect: async page => [page.locator('#free')], run: async (page, button) => { await button.click(); return { clicked: true }; } };
try {
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const tab = await context.newPage();
  await tab.goto(origin);
  const result = await runBehavior({ page: tab, contracts: [clicks, twoArguments], projectName: 'desktop-1280', artifactDir: join(directory, 'a'), relativeDir: 'behavior/a', timeoutMs: 5000 });
  const step = id => result.steps.find(item => item.id === id);
  const covered = step('clicks-1');
  assert.equal(covered.state, 'failed');
  assert.equal(covered.failure.cause, 'intercepted');
  assert.match(covered.failure.covering, /^<div id="bar" data-x="" class="consent bar wide extra">/);
  assert.equal(covered.failure.covering.includes('\u001b'), false, 'ANSI sequences are removed, also from attribute text');
  assert.deepEqual({ top: covered.failure.target.top, inside: covered.failure.target.inside }, { top: 'div#bar.consent.bar.wide', inside: false });
  assert.ok(covered.failure.target.box.width > 0);
  assert.equal(step('clicks-2').failure.cause, 'not-visible');
  // A hidden match has an empty box at 0,0: the element there is the cookie bar, not the match.
  assert.deepEqual(step('clicks-2').failure.target, { box: { x: 0, y: 0, width: 0, height: 0 }, top: 'div#bar.consent.bar.wide', inside: false });
  assert.equal(step('clicks-3').state, 'complete');
  assert.equal(step('clicks-3').failure, undefined);
  assert.deepEqual(step('clicks-3').result, { seen: true });
  const framed = step('clicks-4');
  assert.equal(framed.failure.cause, 'intercepted');
  assert.match(framed.failure.covering, /^<iframe /);
  assert.equal(framed.failure.target.top, 'iframe');
  assert.equal(framed.failure.target.inFrame, true);
  assert.deepEqual(step('two-arguments-1').result, { clicked: true }, 'a contract with two arguments is not affected');
  assert.equal(step('two-arguments-1').failure, undefined);
  // The stored snapshot keeps `failure`, and the reader accepts it.
  const stored = validateBehaviorSnapshot(JSON.parse(await readFile(join(directory, 'a', 'results.json'), 'utf8')));
  assert.equal(stored.steps.find(item => item.id === 'clicks-1').failure.cause, 'intercepted');
  await context.close();

  // The step timer ends a covered click without an action timeout: `timeout`, no `covering`.
  const timedContext = await browser.newContext();
  const timedPage = await timedContext.newPage();
  await timedPage.goto(origin);
  const slow = { name: 'slow', detect: async page => [page.locator('#open')], run: async (page, button, facts) => { await facts.at(button); await button.click(); } };
  const timed = await runBehavior({ page: timedPage, contracts: [slow], projectName: 'desktop-1280', artifactDir: join(directory, 'b'), relativeDir: 'behavior/b', timeoutMs: 800 });
  const timedStep = timed.steps.find(item => item.id === 'slow-1');
  assert.equal(timedStep.failure.cause, 'timeout');
  assert.equal(timedStep.failure.covering, undefined);
  assert.equal(timedStep.failure.target.top, 'div#bar.consent.bar.wide');
  console.log('Behavior facts: intercepted with covering, not-visible, frame cover, timer timeout and facts.at verified.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); await rm(directory, { recursive: true, force: true }); }
