// Explicit browser check of the `consent` artifact (R6.60 to R6.64, #531). A synthetic page with a third-party script,
// a cookie and a cookie bar. Nothing leaves the machine: the route drops the third-party request.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture } from '../../../src/capture/index.js';
import { compareRuns } from '../../../src/compare/runs.js';
import { queryArtifact } from '../../../src/query/artifact.js';
import { summarizeReport } from '../../../src/query/summary.js';

const directory = await mkdtemp(join(tmpdir(), 'test-kit-consent-'));
const writes = [];
const bar = action => `<div id="bar"><button id="accept" onclick="${action}">Accept</button></div>`;
const pages = {
  '/': `<script src="https://tracker.example-site.net/t.js?id=secret"></script><img src="/logo.png">${bar("fetch('/consented.json?token=secret')")}`,
  '/write': bar("fetch('/consent', { method: 'POST', body: 'x' })"),
  '/popup': bar("window.open('/next')"),
  '/away': bar("location.href = '/next'"),
  '/push': bar("history.pushState({}, '', '/pushed'); setTimeout(() => fetch('/late.json'), 300)"),
  '/later': bar("setTimeout(() => { location.href = '/hop'; }, 50)"),
  '/onward': bar("location.href = '/posting'"),
  '/again': bar("location.href = '/rich'"),
  '/redir': bar("location.href = '/hop'"),
  '/leave': bar("location.href = 'https://elsewhere.example-site.net/x?token=secret'"),
  '/none': '<p>No bar</p>',
  '/timer': `<script>addEventListener('load', () => setTimeout(() => fetch('/beacon', { method: 'POST', body: 'x' }), 1200));</script>${bar('')}`,
};
const site = createServer((request, response) => {
  const path = new URL(request.url, 'http://x').pathname;
  if (request.method !== 'GET') { writes.push(path); response.writeHead(204); response.end(); return; }
  if (path === '/posting') { response.writeHead(200, { 'Content-Type': 'text/html' }); response.end("<script>fetch('/save', { method: 'POST', body: 'x' })</script>"); return; }
  if (path === '/rich') { response.writeHead(200, { 'Content-Type': 'text/html' }); response.end("<img src=\"/logo.png\"><img src=\"https://ads.example-site.net/a.png\"><script>fetch('/data.json')</script>"); return; }
  if (path === '/hop') { response.writeHead(302, { Location: 'https://elsewhere.example-site.net/x' }); response.end(); return; }
  if (pages[path] !== undefined) {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'visit=secret-value; Path=/private; HttpOnly' });
    response.end(`<!doctype html><html lang="en"><head><title>Example site</title></head><body><h1>Example site</h1>${pages[path]}</body></html>`);
    return;
  }
  response.writeHead(200, { 'Content-Type': path.endsWith('.png') ? 'image/png' : 'application/json' });
  response.end(path.endsWith('.png') ? Buffer.from('89504e470d0a1a0a', 'hex') : '{}');
});
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
try {
  const origin = `http://127.0.0.1:${site.address().port}`;
  const configPath = join(directory, 'config.json');
  const base = { schemaVersion: 1, sides: { local: { origin, settle: { disableMotion: true } } },
    targets: Object.keys(pages).filter(path => path !== '/timer').map(path => ({ id: path === '/' ? 'home' : path.slice(1), kind: 'page', path })),
    viewports: [{ id: 'wide', width: 1024, height: 768 }], artifacts: ['screenshot', 'consent'], runsRoot: 'runs', cookieBar: { accept: '#accept', waitMs: 300 } };
  // R6.60: without thirdParty: "drop" the run fails before any run directory exists.
  await writeFile(configPath, JSON.stringify(base));
  await assert.rejects(capture({ configPath, side: 'local' }), /thirdParty: "drop"/);
  await assert.rejects(readdir(join(directory, 'runs')), { code: 'ENOENT' });
  const config = { ...base, sides: { local: { ...base.sides.local, thirdParty: 'drop' } } };
  await writeFile(configPath, JSON.stringify(config));
  const runsRoot = join(directory, 'runs');
  const first = await capture({ configPath, side: 'local' });
  const second = await capture({ configPath, side: 'local' });
  const cell = id => first.run.captures.find(item => item.targetId === id);
  const record = async id => JSON.parse(await readFile(join(first.runDir, cell(id).artifacts.consent.path), 'utf8'));

  const home = cell('home');
  assert.equal(home.state, 'captured');
  assert.equal(home.artifacts.consent.state, 'captured', JSON.stringify(home.artifacts.consent));
  const stored = await record('home');
  assert.doesNotMatch(JSON.stringify(stored), /secret|private|\/t\.js|logo/, 'No path, query or cookie value is stored.');
  const groups = stored.requests.map(({ resourceType, origin: o, party, outcome }) => [resourceType, o, party, outcome].join(' ')).sort();
  assert.deepEqual(groups, [`image ${origin} first loaded`, 'script https://tracker.example-site.net third dropped']);
  assert.ok(stored.requests.every((group, at) => at === 0 || stored.requests[at - 1].atMs <= group.atMs), 'Groups are sorted by atMs.');
  assert.deepEqual(stored.cookies, [{ name: 'visit', domain: '127.0.0.1', firstParty: true, session: true, sameSite: 'Lax', secure: false, httpOnly: true }]);
  assert.equal(stored.action, 'clicked');
  assert.deepEqual(stored.after.map(group => [group.resourceType, group.origin]), [['fetch', origin]]);
  assert.equal(stored.navigated, false);
  assert.equal(stored.popup, false);

  // R6.62: a write of the click fails consent only; the route aborts it, so the server sees no write.
  assert.equal(cell('write').state, 'captured');
  assert.equal(cell('write').artifacts.consent.state, 'failed');
  assert.match(cell('write').artifacts.consent.error.message, /writes data/);
  assert.deepEqual(writes, []);
  // A popup of the click is closed and recorded; a same-origin navigation ends the window.
  assert.equal(cell('popup').state, 'captured');
  assert.equal((await record('popup')).popup, true);
  assert.equal(cell('away').state, 'captured');
  assert.equal((await record('away')).navigated, true);
  // R6.62: the navigation ends the after window, so the requests of the new document are no after groups.
  assert.equal(cell('again').artifacts.consent.state, 'captured', JSON.stringify(cell('again').artifacts.consent));
  const again = await record('again');
  assert.equal(again.navigated, true);
  assert.deepEqual(again.after, []);
  // R6.62: a navigation to another origin fails consent only, with the reason, and the record stays.
  assert.equal(cell('leave').state, 'captured');
  assert.equal(cell('leave').artifacts.consent.state, 'failed');
  assert.match(cell('leave').artifacts.consent.error.message, /navigates to another origin/);
  assert.equal((await record('leave')).action, 'clicked');
  // The same holds for a redirect of the click navigation that leaves the side.
  assert.equal(cell('redir').state, 'captured');
  assert.equal(cell('redir').artifacts.consent.state, 'failed', JSON.stringify(cell('redir').artifacts.consent));
  assert.match(cell('redir').artifacts.consent.error.message, /navigates to another origin/);
  // A later navigation of the click that redirects away, and a write of the page that the click opened, fail consent
  // only: the request is judged by the consent state at its start (R6.62).
  for (const id of ['later', 'onward']) {
    assert.equal(cell(id).state, 'captured', `${id}: ${JSON.stringify(cell(id).error)}`);
    assert.equal(cell(id).artifacts.consent.state, 'failed', `${id}: ${JSON.stringify(cell(id).artifacts.consent)}`);
  }
  assert.match(cell('later').artifacts.consent.error.message, /navigates to another origin/);
  assert.match(cell('onward').artifacts.consent.error.message, /writes data/);
  assert.deepEqual(writes, []);
  // A same-document URL change is no navigation: the after window keeps its requests (R6.62).
  const push = await record('push');
  assert.equal(push.navigated, false);
  assert.deepEqual(push.after.map(group => group.resourceType), ['fetch']);
  assert.equal(cell('none').artifacts.consent.state, 'captured');
  assert.equal((await record('none')).action, 'not-found');

  // Without accept the step reads the window and records action none (R6.62).
  const plainPath = join(directory, 'plain.json');
  await writeFile(plainPath, JSON.stringify({ ...config, targets: [{ id: 'home', kind: 'page', path: '/' }], cookieBar: { waitMs: 300 } }));
  const plain = (await capture({ configPath: plainPath, side: 'local' })).run;
  assert.equal(plain.captures[0].artifacts.consent.state, 'captured', JSON.stringify(plain.captures[0].artifacts.consent));
  assert.equal(JSON.parse(await readFile(join(runsRoot, plain.id, plain.captures[0].artifacts.consent.path), 'utf8')).action, 'none');
  // R3.3, R3.10: a write that the page sends before the click, during the wait for the window end, still fails the cell.
  await writeFile(plainPath, JSON.stringify({ ...config, targets: [{ id: 'timer', kind: 'page', path: '/timer' }], artifacts: ['consent'], cookieBar: { accept: '#accept', waitMs: 3000 } }));
  const timer = (await capture({ configPath: plainPath, side: 'local' })).run.captures[0];
  assert.equal(timer.state, 'failed', JSON.stringify(timer));
  assert.equal(timer.error.code, 'LOCAL_NAVIGATION_REQUIRED');
  assert.deepEqual(writes, []);
  const report = (await compareRuns({ runsRoot, runA: first.run.id, runB: second.run.id, outputDir: join(directory, 'out') })).report;
  const index = report.entries.find(entry => entry.id === 'home').viewports[0].artifacts.consent;
  assert.equal(index.state, 'complete', index.diagnostic);
  const findings = report.findings.filter(item => item.checkId === 'consent-requests');
  assert.deepEqual(findings.map(item => [item.targetId, item.message]), [['home', 'Before consent: a script request to https://tracker.example-site.net.']]);
  assert.ok(findings[0].evidenceFingerprint, 'An absolute finding has a fingerprint.');
  const reportPath = join(directory, 'out', 'report.json');
  await writeFile(reportPath, JSON.stringify(report));
  const answer = await queryArtifact(reportPath, { target: 'home', viewport: 'wide', artifact: 'consent', maxLines: 5 });
  assert.equal(answer.facts.b.action, 'clicked');
  assert.ok(answer.facts.b.notes.some(note => note.includes('first request of each chain')));
  assert.deepEqual(summarizeReport(report).consent, { cells: 1, thirdPartyOrigins: 1 });
  console.log('consent artifact check passed');
} finally {
  site.close();
  await rm(directory, { recursive: true, force: true });
}
