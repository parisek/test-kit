import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { capture } from '../../src/capture/index.js';
import { compareRuns } from '../../src/compare/runs.js';
import { queryArtifact } from '../../src/query/artifact.js';
import { createServer } from 'node:http';
import { chromium } from '@playwright/test';
import { settlePage, countUnloadedLazyImages } from '../../src/capture/settle.js';
let imageRequests = 0, otherRequests = 0;
const requests = new Map();
const site = createServer((request, response) => {
  if (request.url === '/other') otherRequests++;
  requests.set(`${request.method} ${request.url}`, (requests.get(`${request.method} ${request.url}`) ?? 0) + 1);
  if (request.url === '/stalled.svg') { response.writeHead(200, { 'Content-Type': 'image/svg+xml' }); response.flushHeaders(); return; }
  if (request.url === '/image.svg') { imageRequests++; response.setHeader('Content-Type', 'image/svg+xml'); response.end('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="blue"/></svg>'); return; }
  if (request.url === '/broken.svg') { response.writeHead(404); response.end(); return; }
  response.setHeader('Content-Type', 'text/html');
  if (request.url === '/stalled') response.end('<!doctype html><style>body{height:2000px}img{position:absolute;top:1600px;width:40px;height:40px}</style><img loading="lazy" src="/stalled.svg">');
  else if (request.url === '/far') response.end('<!doctype html><title>Far</title><style>body{margin:0;height:6000px}img{position:absolute;top:5000px;width:40px;height:40px}</style><img id="far" loading="lazy" src="/image.svg">');
  else if (request.url === '/scoped') response.end('<!doctype html><title>Scoped</title><style>body{margin:0;height:7000px}div{position:absolute;left:0;width:60px;height:60px}img{width:40px;height:40px}#a{top:4000px}#b{top:4800px}#c{top:5600px}</style><div id="a"><img loading="lazy" src="/image.svg"></div><div id="b"><img loading="lazy" src="/image.svg"><img loading="lazy" src="/image.svg"></div><div id="c"><img loading="lazy" src="/image.svg"></div>');
  else if (request.url === '/hero') response.end('<!doctype html><title>Hero</title><style>body{margin:0;min-height:100vh}#hero{position:relative;width:400px;height:200px}#hero video,#hero .bg{position:absolute;inset:0;width:400px;height:200px;background:#333}#hero .half{position:absolute;left:0;top:0;width:200px;height:200px}#hero h1{position:relative;margin:0}</style><div id="hero"><div class="bg"></div><div class="half"></div><h1>Title</h1><a href="#">Button</a></div><p>Below</p>');
  else if (request.url === '/skip' || request.url === '/no-skip' || request.url === '/skip-important') response.end(`<!doctype html><title>Skip</title><style>body{margin:0}#skip{position:fixed;left:0;top:0;width:80px;height:40px;background:#f00}#tall{width:200px;height:900px;background:#eee}</style>${request.url === '/skip' ? '<a id="skip" href="#tall">Skip</a>' : request.url === '/skip-important' ? '<a id="skip" href="#tall" style="visibility: visible !important">Skip</a>' : ''}<div id="tall"></div>`);
  else if (request.url === '/fake-growth') response.end('<!doctype html><style>body{margin:0;height:1500px}img{width:40px;height:40px}</style><img src="/image.svg"><script>HTMLImageElement.prototype.decode=function(){throw new Error("Lazy-image page grows during settlement (1 px to 999 px).");};</script>');
  else if (request.url === '/odd-growth') response.end('<!doctype html><style>body{margin:0;height:1500px}</style><script>const real=Object.getOwnPropertyDescriptor(Element.prototype,"scrollHeight").get;Object.defineProperty(document.documentElement,"scrollHeight",{get(){return scrollY>0?2500.5:real.call(this);}});</script>');
  else if (request.url === '/tall') response.end('<!doctype html><style>body{height:30001px}</style>');
  else if (request.url === '/growing') response.end('<!doctype html><style>body{margin:0;height:1500px}</style><script>addEventListener("scroll",()=>{if(scrollY>0)document.body.style.height="2500px";});</script>');
  else response.end(`<!doctype html><title>Example site</title><style>body{margin:0;height:2000px}#shown,#focus-result,#hover-result{display:none}#focus:focus+#focus-result{display:block}#hover:hover #hover-result{display:block}img{position:absolute;top:1600px;width:40px;height:40px}</style><button id="open" onclick="document.querySelector('#shown').style.display='block'">Open</button><h1 id="shown">Revealed</h1><button id="focus">Focus</button><span id="focus-result">Focused</span><div id="hover">Hover<span id="hover-result">Hovered</span></div><a id="navigate" href="/other">Other page</a><a id="popup" target="_blank" href="/other">Popup</a><button id="blank" onclick="window.open('about:blank')">Blank popup</button><button id="submit" onclick="fetch('/submit',{method:'POST'}).catch(()=>{})">Submit</button><img id="lazy" loading="lazy" src="/image.svg"><img loading="lazy" src="/broken.svg">`);
});
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${site.address().port}`;
const browser = await chromium.launch();
const directory = await mkdtemp(join(tmpdir(), 'test-kit-capture-settlement-'));
try {
  const context = await browser.newContext({ viewport: { width: 500, height: 300 } });
  const page = await context.newPage(); page.setDefaultTimeout(500);
  await page.goto(origin);
  // R5.11: lazy images below the viewport are unloaded until the sweep runs. A count changes nothing on the page.
  await page.goto(`${origin}/far`);
  assert.equal(await countUnloadedLazyImages(page), 1, 'A lazy image far below the viewport is unloaded before the sweep.');
  assert.equal(await page.locator('#far').evaluate(image => image.loading), 'lazy', 'The count does not change the page.');
  await page.goto(origin);
  await settlePage({ page, recipe: { reveal: [{ action: 'hover', selector: '#hover' }], selectors: ['#hover-result'] } });
  await settlePage({ page, recipe: { reveal: [{ action: 'click', selector: '#open' }, { action: 'focus', selector: '#focus' }], selectors: ['#shown', '#focus-result'], waitMs: 0 } });
  assert.equal(await page.locator('#shown').isVisible(), true);
  assert.equal(page.url(), `${origin}/`);
  await page.evaluate(() => scrollTo(0, 100));
  const scrollBefore = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  await settlePage({ page, recipe: { lazyImages: true } });
  assert.deepEqual(await page.evaluate(() => ({ x: scrollX, y: scrollY })), scrollBefore);
  assert.equal(await page.locator('#lazy').evaluate(image => image.complete && image.naturalWidth === 40), true);
  assert.ok(imageRequests >= 1);
  assert.equal(await countUnloadedLazyImages(page), 0, 'The sweep leaves no unloaded lazy image.');
  await assert.rejects(settlePage({ page, recipe: { reveal: [{ action: 'click', selector: '#missing' }] } }));
  await assert.rejects(settlePage({ page, recipe: { selectors: ['#missing'] } }));
  await assert.rejects(settlePage({ page, recipe: {}, active: () => false }), /no longer active/);
  await page.goto(origin);
  await assert.rejects(settlePage({ page, recipe: { reveal: [{ action: 'click', selector: '#navigate' }] } }));
  await page.goto(`${origin}/tall`);
  await assert.rejects(settlePage({ page, recipe: { lazyImages: true } }), /height limit/);
  await page.goto(`${origin}/growing`);
  // #413: a page exception with the same words, thrown inside the sweep (image decode), is not a growth failure.
  await page.goto(`${origin}/fake-growth`);
  await assert.rejects(settlePage({ page, recipe: { lazyImages: true } }), error => error.code !== 'LAZY_PAGE_GROWS' && !/^Lazy-image page grows/.test(error.message));
  // #413: a growth signal without safe integer heights still fails the capture (fail closed).
  await page.goto(`${origin}/odd-growth`);
  await assert.rejects(settlePage({ page, recipe: { lazyImages: true } }), error => error.code === undefined && error.message === 'Lazy-image page grows during settlement.');
  await page.goto(`${origin}/growing`);
  await assert.rejects(settlePage({ page, recipe: { lazyImages: true } }), { code: 'LAZY_PAGE_GROWS', message: 'Lazy-image page grows during settlement (1500 px to 2500 px). Set settle.lazyImages only on targets with native lazy images.' }, 'The message names both heights (#413).');
  assert.equal(await page.evaluate(() => scrollY), 0, 'Failure restores the initial scroll position.');
  await page.setViewportSize({ width: 500, height: 10 });
  await assert.rejects(settlePage({ page, recipe: { lazyImages: true } }), /step limit/);
  await page.setViewportSize({ width: 500, height: 300 });
  await page.goto(`${origin}/stalled`, { waitUntil: 'domcontentloaded' });
  await assert.rejects(settlePage({ page, recipe: { lazyImages: true } }), /does not finish loading/);
  const settlementDirectory = await mkdtemp(join(tmpdir(), 'test-kit-settlement-'));
  try {
    const configPath = join(settlementDirectory, 'config.json');
    const config = { schemaVersion: 1, sides: { local: { origin } }, targets: [
      { id: 'revealed', kind: 'page', path: '/', settle: { reveal: [{ action: 'click', selector: '#open' }], selectors: ['#shown'] } },
      { id: 'other', kind: 'page', path: '/' }
    ], viewports: [{ id: 'wide', width: 500, height: 300 }], artifacts: ['screenshot','html','content'], checks: ['empty-title'], runsRoot: 'runs' };
    const save = () => writeFile(configPath, JSON.stringify(config));
    await save();
    const a = await capture({ configPath, side: 'local' }), b = await capture({ configPath, side: 'local' });
  assert.equal(a.run.state, 'complete'); assert.equal(b.run.state, 'complete');
    const compare = (second, name) => compareRuns({ runsRoot: join(settlementDirectory, 'runs'), runA: a.run.id, runB: second.run.id, outputDir: join(settlementDirectory, name) });
    const same = await compare(b, 'same');
    assert.ok(same.report.entries.every(entry => entry.viewports[0].state === 'complete'));
    assert.ok(same.report.entries.every(entry => entry.viewports[0].ratio === 0));
    config.targets[0].settle.waitMs = 1;
    await save(); const changed = await capture({ configPath, side: 'local' });
    const result = await compare(changed, 'changed');
    const row = result.report.entries.find(entry => entry.id === 'revealed').viewports[0];
    assert.equal(row.artifacts.screenshot.state, 'incompatible'); assert.equal(row.artifacts.content.state, 'incompatible');
    assert.equal(row.artifacts.html.state, 'complete');
    assert.equal(result.report.entries.find(entry => entry.id === 'other').viewports[0].state, 'complete');
    assert.equal(result.report.runs[0].settings.targets[0].settle.reveal[0].selector, '#open');
    for (const selector of ['#navigate', '#popup', '#blank']) {
      otherRequests = 0;
      config.targets = [{ id: 'navigation', kind: 'page', path: '/', settle: { reveal: [{ action: 'click', selector }] } }];
      await save(); const failed = await capture({ configPath, side: 'local' });
      assert.equal(failed.run.captures[0].state, 'failed', selector);
      assert.equal(failed.run.captures[0].error.code, 'SETTLEMENT_NAVIGATION_REQUIRED', selector);
      assert.equal(otherRequests, 0, 'Settlement does not fetch a second page.');
    }
    // R5.10: a reveal step with no match fails the capture. Capture does not skip the step or save a screenshot.
    config.screenshot = { timeoutMs: 1000 };
    config.targets = [{ id: 'missing', kind: 'page', path: '/', settle: { reveal: [{ action: 'click', selector: '#does-not-exist' }] } }, { id: 'sibling', kind: 'page', path: '/' }];
    await save(); const missing = await capture({ configPath, side: 'local' });
    const missingEntry = missing.run.captures.find(entry => entry.targetId === 'missing');
    assert.equal(missingEntry.state, 'failed'); assert.equal(missingEntry.path, undefined);
    assert.equal(missing.run.captures.find(entry => entry.targetId === 'sibling').state, 'captured', 'A failed reveal does not fail another target.');
    assert.equal(missing.run.captures.find(entry => entry.targetId === 'sibling').recipe.settle.reveal, undefined);
  } finally { await rm(settlementDirectory, { recursive: true, force: true }); }
  await context.close();
  const configPath = join(directory, 'config.json');
  const config = { schemaVersion: 1, sides: { local: { origin, settle: { waitMs: 1, selectors: ['body'], reveal: [{ action: 'hover', selector: '#hover' }] } } },
    targets: [{ id: 'revealed', kind: 'page', path: '/', settle: { selectors: ['#shown'], reveal: [{ action: 'click', selector: '#open' }], waitMs: 2, lazyImages: true }, settleBySide: { local: { waitMs: 3 } } },
      { id: 'sibling', kind: 'page', path: '/', settle: { selectors: [], reveal: [] } },
      { id: 'far', kind: 'page', path: '/far', settle: { selectors: [], reveal: [] } }],
    viewports: [{ id: 'wide', width: 500, height: 300 }], artifacts: ['screenshot', 'content'], checks: ['heading-outline', 'empty-alt'], runsRoot: 'runs' };
  await writeFile(configPath, JSON.stringify(config));
  const a = await capture({ configPath, side: 'local' });
  const b = await capture({ configPath, side: 'local' });
  assert.equal(a.run.state, 'complete'); assert.equal(b.run.state, 'complete');
  const contentIndex = a.run.captures[0].artifacts.content;
  const snapshot = JSON.parse(gunzipSync(await readFile(join(a.runDir, contentIndex.path))));
  assert.ok(snapshot.text.includes('Revealed'), 'Content follows the reveal before extraction.');
  assert.ok(snapshot.headings.some(heading => heading.level === 1 && heading.text === 'Revealed'));
  const settledBody = gunzipSync(await readFile(join(a.runDir, contentIndex.bodyPath))).toString();
  assert.match(settledBody, /id="lazy" loading="eager"/);
  const siblingBody = gunzipSync(await readFile(join(a.runDir, a.run.captures[1].artifacts.content.bodyPath))).toString();
  assert.match(siblingBody, /id="lazy" loading="lazy"/, 'Sibling does not inherit target lazy-image mutation.');
  assert.equal(Object.hasOwn(a.run.captures[0], 'warnings'), false, 'A target with lazyImages on stores no warning.');
  assert.deepEqual(a.run.captures[2].warnings, [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 1 }], 'A target with lazyImages off stores the count of unloaded lazy images.');
  // R5.11, #329: a selector target counts only the lazy images inside the selected elements, each image once.
  const scopedConfig = { ...config, targets: [
    { id: 'page', kind: 'page', path: '/scoped', settle: { selectors: [], reveal: [] } },
    { id: 'one', kind: 'page', path: '/scoped', selector: '#a', settle: { selectors: [], reveal: [] } },
    { id: 'list', kind: 'page', path: '/scoped', selector: ['#a', '#b'], settle: { selectors: [], reveal: [] } },
    { id: 'overlap', kind: 'page', path: '/scoped', selector: ['#b', '#b img'], settle: { selectors: [], reveal: [] } },
    { id: 'swept', kind: 'page', path: '/scoped', selector: '#a', settle: { selectors: [], reveal: [], lazyImages: true } },
    { id: 'many', kind: 'page', path: '/scoped', selector: 'img', settle: { selectors: [], reveal: [], lazyImages: true } },
    { id: 'picked', kind: 'page', path: '/scoped', selector: '#b img:nth-of-type(2)', settle: { selectors: [], reveal: [], lazyImages: true } }], artifacts: ['screenshot'], checks: [] };
  await writeFile(configPath, JSON.stringify(scopedConfig));
  const scoped = await capture({ configPath, side: 'local' });
  const warningsOf = id => scoped.run.captures.find(entry => entry.targetId === id).warnings;
  assert.equal(scoped.run.state, 'complete');
  assert.deepEqual(warningsOf('page'), [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 4 }], 'A page target counts every lazy image.');
  assert.deepEqual(warningsOf('one'), [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 1 }], 'A selector target counts only the images inside the selected element.');
  assert.deepEqual(warningsOf('list'), [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 3 }], 'A selector list counts the images of every selected element.');
  // R5.17: `#b img` matches the two images of #b, so the overlap target also warns about the second match.
  assert.deepEqual(warningsOf('overlap'), [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 2 }, { code: 'SELECTOR_MULTIPLE_MATCHES', count: 2 }], 'An image inside two matches counts once.');
  assert.equal(warningsOf('swept'), undefined, 'A selector target with lazyImages on stores no warning.');
  assert.deepEqual(warningsOf('many'), [{ code: 'SELECTOR_MULTIPLE_MATCHES', count: 4 }], 'A selector with four matches stores the match count (R5.17).');
  assert.equal(warningsOf('picked'), undefined, 'A selector that picks one match stores no warning (R5.17).');
  // R5.18: masks that cover at least 95 % of the captured area warn; a partial mask does not.
  const settleOf = masks => ({ selectors: [], reveal: [], lazyImages: true, masks });
  await writeFile(configPath, JSON.stringify({ ...config, targets: [
    { id: 'covered', kind: 'page', path: '/hero', selector: '#hero', settle: settleOf(['#hero .bg']) },
    { id: 'halves', kind: 'page', path: '/hero', selector: '#hero', settle: settleOf(['#hero .half', '#hero h1', '#hero .bg']) },
    { id: 'partial', kind: 'page', path: '/hero', selector: '#hero', settle: settleOf(['#hero .half']) },
    { id: 'outside', kind: 'page', path: '/hero', selector: 'p', settle: settleOf(['#hero .bg']) },
    { id: 'unmasked', kind: 'page', path: '/hero', selector: '#hero', settle: settleOf([]) },
    { id: 'body', kind: 'page', path: '/hero', settle: settleOf(['body']) },
    { id: 'page-hero', kind: 'page', path: '/hero', settle: settleOf(['#hero .bg']) }], artifacts: ['screenshot'], checks: [] }));
  const masked = await capture({ configPath, side: 'local' });
  const maskedOf = id => masked.run.captures.find(entry => entry.targetId === id).warnings;
  assert.equal(masked.run.state, 'complete');
  assert.deepEqual(maskedOf('covered'), [{ code: 'MASK_COVERS_TARGET', count: 1 }], 'A mask over the whole selected box warns (R5.18).');
  assert.deepEqual(maskedOf('halves'), [{ code: 'MASK_COVERS_TARGET', count: 3 }], 'The count names every mask with a box in the captured area (R5.18).');
  assert.equal(maskedOf('partial'), undefined, 'A mask over half of the box stores no warning (R5.18).');
  assert.equal(maskedOf('outside'), undefined, 'A mask outside the selected box stores no warning (R5.18).');
  assert.equal(maskedOf('unmasked'), undefined, 'A target without masks stores no warning (R5.18).');
  assert.deepEqual(maskedOf('body'), [{ code: 'MASK_COVERS_TARGET', count: 1 }], 'A mask over the whole page warns on a page target (R5.18).');
  assert.equal(maskedOf('page-hero'), undefined, 'A mask over a part of the page stores no warning on a page target (R5.18).');
  // R5.21: hide removes the pixels of a fixed element over a target that is taller than the viewport.
  const hideOf = (path, hide) => ({ kind: 'page', path, selector: '#tall', settle: { selectors: [], reveal: [], ...(hide ? { hide } : {}) } });
  await writeFile(configPath, JSON.stringify({ ...config, targets: [
    { id: 'shown', ...hideOf('/skip') }, { id: 'hidden', ...hideOf('/skip', ['#skip']) }, { id: 'absent', ...hideOf('/no-skip') },
    { id: 'no-match', ...hideOf('/no-skip', ['#missing']) }, { id: 'important', ...hideOf('/skip-important', ['#skip']) }], artifacts: ['screenshot'], checks: [] }));
  const hid = await capture({ configPath, side: 'local' });
  assert.equal(hid.run.state, 'complete', 'A hide selector with no match does not fail the capture (R5.21).');
  const pngOf = id => readFile(join(hid.runDir, hid.run.captures.find(entry => entry.targetId === id).path));
  const [shownPng, hiddenPng, absentPng, noMatchPng, importantPng] = await Promise.all(['shown', 'hidden', 'absent', 'no-match', 'important'].map(pngOf));
  assert.deepEqual(importantPng, shownPng, 'An inline visibility: visible !important wins over hide (R5.21).');
  assert.notDeepEqual(shownPng, absentPng, 'The element screenshot paints the fixed element (R5.21).');
  assert.deepEqual(hiddenPng, absentPng, 'hide removes the pixels of the fixed element (R5.21).');
  assert.deepEqual(noMatchPng, absentPng, 'A hide selector with no match changes no pixel (R5.21).');
  // #413, R5.9: a stored growth failure names both heights and the setting.
  await writeFile(configPath, JSON.stringify({ ...config, targets: [{ id: 'growing', kind: 'page', path: '/growing', settle: { selectors: [], reveal: [], lazyImages: true } }], artifacts: ['screenshot'], checks: [] }));
  const grew = await capture({ configPath, side: 'local' });
  assert.equal(grew.run.state, 'partial');
  assert.deepEqual(grew.run.captures[0].error, { code: 'CAPTURE_SETTLEMENT_FAILED', message: 'Lazy-image page grows during settlement (1500 px to 2500 px). Set settle.lazyImages only on targets with native lazy images.' });
  await writeFile(configPath, JSON.stringify(config));
  const same = await compareRuns({ runsRoot: join(directory, 'runs'), runA: a.run.id, runB: b.run.id, outputDir: join(directory, 'report') });
  assert.equal(same.report.entries[0].viewports[0].ratio, 0);
  const contentQuery = await queryArtifact(same.reportPath, { target: 'revealed', viewport: 'wide', artifact: 'content' });
  assert.ok(contentQuery.diff.checks.length > 0); assert.ok(contentQuery.diff.findings.length > 0);
  const manifest = JSON.parse(await readFile(b.manifestPath));
  manifest.settings.targets[0].settle.reveal[0].selector = '#focus';
  manifest.settings.targets[0].settleBySide.local.waitMs = 4;
  await writeFile(b.manifestPath, JSON.stringify(manifest));
  const modified = await compareRuns({ runsRoot: join(directory, 'runs'), runA: a.run.id, runB: b.run.id, outputDir: join(directory, 'modified') });
  const changed = modified.report.entries[0].viewports[0];
  assert.equal(changed.artifacts.screenshot.state, 'incompatible'); assert.equal(changed.artifacts.content.state, 'incompatible');
  assert.equal(modified.report.entries[1].viewports[0].state, 'complete', 'One target recipe change does not invalidate its sibling.');
  const beforeNavigation = requests.get('GET /other') ?? 0;
  config.targets = [{ id: 'navigation', kind: 'page', path: '/', settle: { reveal: [{ action: 'click', selector: '#navigate' }], selectors: [], waitMs: 0 } }];
  config.artifacts = ['screenshot']; config.checks = [];
  await writeFile(configPath, JSON.stringify(config));
  const navigation = await capture({ configPath, side: 'local' });
  assert.equal(navigation.run.captures[0].state, 'failed');
  assert.equal(requests.get('GET /other') ?? 0, beforeNavigation, 'Reveal navigation is blocked before server access.');
  const beforePost = requests.get('POST /submit') ?? 0;
  config.targets[0].settle.reveal[0].selector = '#submit';
  await writeFile(configPath, JSON.stringify(config));
  const submission = await capture({ configPath, side: 'local' });
  assert.equal(submission.run.captures[0].state, 'failed');
  assert.equal(requests.get('POST /submit') ?? 0, beforePost, 'Reveal submissions are blocked before server access.');
  console.log('Settlement: click/hover/focus, lazy-image readiness, broken image, scroll restoration and bounded failures pass.');
} finally { await browser.close(); await new Promise(resolve => site.close(resolve)); await rm(directory, { recursive: true, force: true }); }
