// Explicit browser check of the `interaction` artifact (R6.74 to R6.77, #535). Synthetic pages with a focus stop without a
// focus style, a control that Tab never reaches, a wide block, clipped text, an infinite animation and a keyboard trap.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture } from '../../../src/capture/index.js';
import { compareRuns } from '../../../src/compare/runs.js';
import { queryArtifact } from '../../../src/query/artifact.js';

const directory = await mkdtemp(join(tmpdir(), 'test-kit-interaction-'));
const pages = {
  '/': `<style>#plain:focus { outline: none; } @keyframes spin { to { transform: rotate(1turn); } } .spin { animation: spin 1s infinite; width: 10px; height: 10px; }</style>
<a href="/a?token=secret">Home</a><button id="plain">Plain https://example-site.net/private</button><div role="button">Fake</div>
<div style="width: 400px">Wide block</div><div id="clip" style="width: 60px; overflow: hidden; white-space: nowrap">A long text that is cut</div><div class="spin"></div>`,
  '/trap': `<a href="/x">Before</a><input id="trap" aria-label="Trap" onkeydown="if (event.key === 'Tab') event.preventDefault()"><a href="/y">After</a>`,
  '/opaque': `<a href="/a">First</a><iframe sandbox="allow-scripts" srcdoc="<a href='#1'>1</a><a href='#2'>2</a><a href='#3'>3</a><a href='#4'>4</a>"></iframe>
<x-closed></x-closed><x-closed tabindex="0"></x-closed><script>customElements.define('x-closed', class extends HTMLElement { constructor() { super(); const root = this.attachShadow({ mode: 'closed' });
root.innerHTML = '<button>a</button><button>b</button><button>c</button><button>d</button>'; } });</script>
<div id="plain-host"></div><script>document.getElementById('plain-host').attachShadow({ mode: 'closed' }).innerHTML = '<button>e</button><button>f</button><button>g</button>';</script><a href="/z">Last</a>`,
  '/fields': `<style>a { outline: 2px solid transparent; transition: outline-color 0.3s; } a:focus-visible { outline-color: blue; }</style>
<a href="/x">Ring</a><input type="date" aria-label="Day"><input type="time" aria-label="Hour"><a href="/y">After</a>`,
  '/offcanvas': `<style>body { overflow-x: hidden; margin: 0; } .menu { position: absolute; left: 100%; width: 300px; }</style>
<a href="/x" style="outline: 2px solid red">Always</a><nav class="menu">Menu</nav>`,
  '/focuspost': `<input aria-label="Post" onfocus="fetch('/save', { method: 'POST', body: 'x' })">`,
  '/box': `<a href="/x">Before</a><my-box tabindex="0" aria-label="Box" onkeydown="if (event.key === 'Tab') event.preventDefault()">Box</my-box><a href="/y">After</a>`,
  '/away': `<button id="go" onclick="location.href = '/next'">Accept</button>`,
  '/leave': `<button id="go" onclick="location.href = 'https://elsewhere.example-site.net/'">Accept</button>`,
  '/next': '<p>Next</p>',
};
const site = createServer((request, response) => {
  const path = new URL(request.url, 'http://x').pathname;
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(`<!doctype html><html lang="en"><head><title>Example site</title></head><body>${pages[path] ?? ''}</body></html>`);
});
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
try {
  const origin = `http://127.0.0.1:${site.address().port}`;
  const configPath = join(directory, 'config.json');
  const config = { schemaVersion: 1, sides: { local: { origin } }, targets: [{ id: 'home', kind: 'page', path: '/' }, { id: 'trap', kind: 'page', path: '/trap' }, { id: 'opaque', kind: 'page', path: '/opaque' }, { id: 'box', kind: 'page', path: '/box' }, { id: 'fields', kind: 'page', path: '/fields' }, { id: 'offcanvas', kind: 'page', path: '/offcanvas' }, { id: 'focuspost', kind: 'page', path: '/focuspost' }],
    viewports: [{ id: 'wide', width: 1024, height: 768 }], artifacts: ['screenshot', 'interaction'], runsRoot: 'runs' };
  await writeFile(configPath, JSON.stringify(config));
  const runsRoot = join(directory, 'runs');
  const started = performance.now();
  const first = await capture({ configPath, side: 'local' });
  const perRun = performance.now() - started;
  const second = await capture({ configPath, side: 'local' });
  const cell = id => first.run.captures.find(item => item.targetId === id);
  const home = cell('home').artifacts.interaction;
  assert.equal(home.state, 'captured', JSON.stringify(home));
  const record = JSON.parse(await readFile(join(first.runDir, home.path), 'utf8'));
  assert.doesNotMatch(JSON.stringify(record), /secret|private/);
  assert.deepEqual(record.keyboard.focus, [{ role: 'link', name: 'Home', visible: true }, { role: 'button', name: 'Plain https://example-site.net', visible: false }]);
  assert.equal(record.keyboard.trap, false);
  assert.equal(record.keyboard.capped, false);
  assert.deepEqual(record.keyboard.unreachable, [{ role: 'button', name: 'Fake' }]);
  assert.equal(record.zoom.width, 512);
  assert.equal(record.zoom.overflowX, false);
  assert.equal(record.reflow.width, 320);
  assert.equal(record.reflow.overflowX, true);
  assert.deepEqual(record.reflow.clipped, ['#clip']);
  assert.equal(record.motion.animations.filter(item => item.iterations === null).length, 1);
  const trap = JSON.parse(await readFile(join(first.runDir, cell('trap').artifacts.interaction.path), 'utf8'));
  assert.equal(trap.keyboard.trap, true);
  assert.deepEqual(trap.keyboard.focus.map(stop => stop.name), ['Before', 'Trap']);
  assert.equal(trap.keyboard.unreachable, null, 'A trap ends the probe, so no unreachable list.');

  // R6.75: a frame of another origin and a closed shadow root are one stop each and never a trap.
  const opaque = JSON.parse(await readFile(join(first.runDir, cell('opaque').artifacts.interaction.path), 'utf8'));
  assert.equal(opaque.keyboard.trap, false, JSON.stringify(opaque.keyboard));
  assert.equal(opaque.keyboard.focus.at(-1).name, 'Last');
  assert.equal(opaque.keyboard.focus.length, 6);
  assert.ok(opaque.keyboard.focus.slice(1, 5).every(stop => stop.visible === null), 'An opaque stop is not measured.');
  // Tab moves through the fields of a date or time input: no trap. A focus style with a transition reads visible.
  const fields = JSON.parse(await readFile(join(first.runDir, cell('fields').artifacts.interaction.path), 'utf8'));
  assert.equal(fields.keyboard.trap, false, JSON.stringify(fields.keyboard));
  assert.deepEqual(fields.keyboard.focus.map(stop => stop.name), ['Ring', 'Day', 'Hour', 'After']);
  assert.equal(fields.keyboard.focus[0].visible, true);
  // R6.76: a viewport with overflow-x hidden cannot scroll sideways. R6.75: a style that does not change on focus is not
  // a focus style.
  const offcanvas = JSON.parse(await readFile(join(first.runDir, cell('offcanvas').artifacts.interaction.path), 'utf8'));
  assert.equal(offcanvas.zoom.overflowX, false);
  assert.equal(offcanvas.reflow.overflowX, false);
  assert.deepEqual(offcanvas.keyboard.focus, [{ role: 'link', name: 'Always', visible: false }]);
  // R3.3, R3.10: a write that a probe causes fails the cell; the route aborts it.
  assert.equal(cell('focuspost').state, 'failed');
  assert.equal(cell('focuspost').error.code, 'LOCAL_NAVIGATION_REQUIRED');
  // A custom element without a shadow root that cancels Tab is a trap.
  const box = JSON.parse(await readFile(join(first.runDir, cell('box').artifacts.interaction.path), 'utf8'));
  assert.equal(box.keyboard.trap, true);
  assert.equal(typeof box.keyboard.focus[1].visible, 'boolean');
  const report = (await compareRuns({ runsRoot, runA: first.run.id, runB: second.run.id, outputDir: join(directory, 'out') })).report;
  const index = report.entries.find(entry => entry.id === 'home').viewports[0].artifacts.interaction;
  assert.equal(index.state, 'complete', index.diagnostic);
  const messages = id => report.findings.filter(item => item.targetId === id && item.checkId === 'interaction').map(item => item.message);
  assert.deepEqual(messages('home').map(message => message.split(':')[0].split('.')[0]), ['No visible focus style on button "Plain https', 'The page is wider than the viewport at 320 CSS px (WCAG 1', 'An infinite animation runs with reduced motion']);
  assert.ok(messages('trap').some(message => message.startsWith('A keyboard trap')));
  const reportPath = join(directory, 'out', 'report.json');
  await writeFile(reportPath, JSON.stringify(report));
  const answer = await queryArtifact(reportPath, { target: 'home', viewport: 'wide', artifact: 'interaction', maxLines: 1 });
  assert.equal(answer.facts.b.keyboard.focus.length, 1);
  assert.equal(answer.facts.b.keyboard.focusOmitted, 1);
  assert.ok(answer.facts.b.notes.some(note => note.includes('prefers-reduced-motion')));

  // R6.62: after a navigation of the consent action the probes are skipped, and the report reads the artifact as missing.
  const away = { ...config, sides: { local: { origin, thirdParty: 'drop' } }, targets: [{ id: 'away', kind: 'page', path: '/away' }, { id: 'leave', kind: 'page', path: '/leave' }], artifacts: ['screenshot', 'consent', 'interaction'], cookieBar: { accept: '#go', waitMs: 0 } };
  await writeFile(configPath, JSON.stringify(away));
  const third = await capture({ configPath, side: 'local' });
  const skipped = third.run.captures.find(item => item.targetId === 'away').artifacts.interaction;
  assert.equal(skipped.state, 'captured');
  const skippedRecord = JSON.parse(await readFile(join(third.runDir, skipped.path), 'utf8'));
  assert.deepEqual(skippedRecord.keyboard, { state: 'skipped', reason: 'the consent action navigated' });
  // A navigation to another origin that the route aborted also skips the probes (R6.62).
  const left = third.run.captures.find(item => item.targetId === 'leave');
  assert.equal(left.state, 'captured');
  assert.equal(left.artifacts.interaction.state, 'captured', JSON.stringify(left.artifacts.interaction));
  assert.equal(JSON.parse(await readFile(join(third.runDir, left.artifacts.interaction.path), 'utf8')).motion.state, 'skipped');
  console.log(`interaction artifact check passed (first run: ${Math.round(perRun)} ms)`);
} finally {
  site.close();
  await rm(directory, { recursive: true, force: true });
}
