// Real local captures exercise the Evidence screen (R10.30 to R10.35).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from '@playwright/test';
import { buildDemo } from '../../scripts/demo.mjs';
import { serve } from '../../src/server/serve.js';

const directory = await mkdtemp(join(tmpdir(), 'test-kit-workspace-'));
let server, browser;
try {
  const demo = await buildDemo({ outputRoot: directory });
  assert.deepEqual(demo.summary.counts, { unexplained: 4, explained: 1, match: 0, incomplete: 1, oracle: 0, unclassified: 0, total: 5 });
  server = await serve({ reportPath: demo.reportPath });
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const open = async (tab, place, kind) => {
    await tab.goto(`${server.origin}/#evidence/${place}/${kind}`);
    // A place to decide opens on the review screen, at the changed area. The whole images are one step away (R10.90, R10.94).
    if (kind === 'screenshot') {
      await tab.locator('[data-evidence=screenshot], [data-changed-area]').first().waitFor();
      if (await tab.locator('[data-changed-area]').count()) await tab.locator('[data-whole]').click();
    }
    const part = tab.locator(kind === 'screenshot' ? '[data-evidence=screenshot]' : `[data-detail=${kind}]`);
    await part.waitFor();
    await part.locator('[data-detail-loading]').waitFor({ state: 'detached' });
    return part;
  };
  const fits = tab => tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const at = title => {
    const entry = demo.report.entries.find(item => item.title === title);
    return entry.viewports.map(row => `${entry.id}/${row.id}`);
  };
  const [home] = at('Homepage'), [support] = at('Support page');
  const button = at('Primary button').find(place => place.endsWith('/mobile'));

  await page.goto(server.origin);
  await page.locator('[data-screen=review]').waitFor();
  assert.match(await (await open(page, home, 'behavior')).textContent(), /Disclosure does not open/);
  assert.match(await (await open(page, home, 'content')).textContent(), /The checks read the stored page/);
  // No simulated evidence type: the demo has no Lighthouse artifact, so Speed has no tab.
  assert.equal(await page.locator('[data-tab=lighthouse]').count(), 0);

  const shot = await open(page, home, 'screenshot');
  await page.waitForFunction(() => { const images = [...document.querySelectorAll('[data-evidence=screenshot] img')]; return images.length === 2 && images.every(image => image.naturalWidth > 0); });
  for (const mode of ['slider', 'difference', 'blink', 'side-by-side']) {
    await shot.locator(`[data-mode-link=${mode}]`).click();
    await page.locator(`[data-evidence=screenshot][data-view=${mode}] img`).first().waitFor();
    assert.equal(await shot.locator('img').count(), mode === 'difference' ? 1 : 2, mode);
  }
  assert.match(await (await open(page, home, 'html')).locator('[data-html-lines]').textContent(), /good ideas|better ideas/);
  assert.match(await (await open(page, home, 'status')).locator('[data-status-table]').textContent(), /200/);
  assert.match(await (await open(page, support, 'status')).locator('[data-status-error]').textContent(), /HTTP error/);

  // Images of another size have no Slider, and the screen says why (R10.31).
  await page.goto(`${server.origin}/#evidence/${button}/screenshot?mode=slider`);
  await page.locator('[data-mode-fallback]').waitFor();
  assert.match(await page.locator('[data-mode-fallback]').textContent(), /same size/);
  assert.equal(await page.locator('[data-evidence=screenshot]').getAttribute('data-view'), 'side-by-side');

  await Promise.all([390, 860, 1100, 1440].map(async width => {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const preview = await context.newPage();
    preview.on('pageerror', error => errors.push(error.message));
    for (const [place, kind] of [[home, 'behavior'], [home, 'content'], [home, 'html'], [home, 'status'], [button, 'screenshot']]) {
      await open(preview, place, kind);
      assert.equal(await fits(preview), true, `${kind} overflows at ${width}`);
      for (const summary of await preview.locator('[data-screen=evidence] summary, [data-screen=review] summary, [data-more] > button').all()) if (await summary.isVisible()) await summary.click();
      assert.equal(await fits(preview), true, `${kind} with open details overflows at ${width}`);
    }
    await context.close();
  }));
  assert.deepEqual(errors, []);
  console.log('The Evidence screen shows the real local screenshots, HTML, HTTP, content and behavior of the demo.');
} finally {
  await browser?.close();
  await server?.close();
  await rm(directory, { recursive: true, force: true });
}
