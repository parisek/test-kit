// Explicit browser check of the `aria` artifact (R6.71 to R6.73, #534). A synthetic page whose markup the server changes
// between two captures.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture } from '../../../src/capture/index.js';
import { compareRuns } from '../../../src/compare/runs.js';
import { queryArtifact } from '../../../src/query/artifact.js';
import { createRequire } from 'node:module';
import { settingsHash } from '../../../src/config/settings.js';
import { LAYERS } from '../../../src/layers/index.js';

const directory = await mkdtemp(join(tmpdir(), 'test-kit-aria-'));
let variant = 'first';
const page = () => `<!doctype html><html lang="en"><head><title>Example site</title></head><body>
<h1>Example site</h1><a href="/private/path?token=secret">Home</a><button></button><button>Save</button>
<p>See https://example-site.net/private?token=secret</p>
<div class="card"><input type="checkbox"><label>Mail <input type="email"></label></div><div class="card"><button>Second card</button></div>
${variant === 'second' ? '<nav><a href="/x">Contact</a></nav>' : ''}</body></html>`;
const site = createServer((request, response) => { response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); response.end(page()); });
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
try {
  const configPath = join(directory, 'config.json');
  const config = { schemaVersion: 1, sides: { local: { origin: `http://127.0.0.1:${site.address().port}`, settle: { disableMotion: true } } },
    targets: [{ id: 'home', kind: 'page', path: '/' }, { id: 'card', kind: 'component', path: '/', selector: '.card' }],
    viewports: [{ id: 'wide', width: 1024, height: 768 }], artifacts: ['screenshot', 'aria'], runsRoot: 'runs' };
  await writeFile(configPath, JSON.stringify(config));
  const runsRoot = join(directory, 'runs');
  const first = await capture({ configPath, side: 'local' });
  variant = 'second';
  const second = await capture({ configPath, side: 'local' });
  const home = first.run.captures.find(item => item.targetId === 'home').artifacts.aria;
  assert.equal(home.state, 'captured', JSON.stringify(home));
  const stored = JSON.parse(await readFile(join(first.runDir, home.path), 'utf8'));
  assert.doesNotMatch(stored.snapshot, /\/url:|secret|private/, 'No link target and no URL path is stored.');
  assert.match(stored.snapshot, /- link "Home"/);
  assert.deepEqual(stored.controls, [{ role: 'link', name: 'Home' }, { role: 'button', name: null }, { role: 'button', name: 'Save' }, { role: 'checkbox', name: null }, { role: 'textbox', name: 'Mail' }, { role: 'button', name: 'Second card' }]);
  const card = JSON.parse(await readFile(join(first.runDir, first.run.captures.find(item => item.targetId === 'card').artifacts.aria.path), 'utf8'));
  assert.deepEqual(card.controls.map(control => control.role), ['checkbox', 'textbox'], 'A selector target reads the first match only.');
  assert.ok(first.run.tools.some(tool => tool.artifact === 'aria' && tool.name === 'test-kit-aria'));
  // R6.71, R6.72: the settings hash of the entry binds the Playwright version of the capture.
  const playwrightVersion = createRequire(import.meta.url)('playwright/package.json').version;
  const layerHash = settingsHash({ artifact: 'aria', version: LAYERS.aria.version, settings: { playwright: playwrightVersion }, browser: first.run.captureSettings.browser });
  assert.equal(home.settingsHash, settingsHash({ layer: layerHash, scope: null }));
  // The scope enters the hash too, so a component snapshot never compares with a page snapshot (R8.9).
  assert.equal(first.run.captures.find(item => item.targetId === 'card').artifacts.aria.settingsHash, settingsHash({ layer: layerHash, scope: '.card' }));

  const report = (await compareRuns({ runsRoot, runA: first.run.id, runB: second.run.id, outputDir: join(directory, 'out') })).report;
  const index = report.entries.find(entry => entry.id === 'home').viewports[0].artifacts.aria;
  assert.equal(index.state, 'complete', index.diagnostic);
  const homeFindings = report.findings.filter(item => item.targetId === 'home');
  assert.deepEqual(homeFindings.filter(item => item.checkId === 'control-names').map(item => item.message), ['A button has no accessible name.', 'A checkbox has no accessible name.']);
  const change = homeFindings.find(item => item.checkId === 'aria-change');
  assert.ok(change, 'The added navigation changes the tree.');
  assert.ok(report.findings.filter(item => item.targetId === 'card').every(item => item.checkId !== 'aria-change'), 'The card did not change.');
  const reportPath = join(directory, 'out', 'report.json');
  await writeFile(reportPath, JSON.stringify(report));
  const answer = await queryArtifact(reportPath, { target: 'home', viewport: 'wide', artifact: 'aria', maxLines: 2 });
  assert.equal(answer.facts.changed, true);
  assert.ok(answer.facts.lines.onlyInB.some(line => line.includes('navigation')));
  assert.equal(answer.facts.unnamed.b.controls.length, 2);
  // A selector that matches nothing fails aria at once, and the cell keeps its other artifacts (section 6).
  await writeFile(configPath, JSON.stringify({ ...config, targets: [{ id: 'gone', kind: 'component', path: '/', selector: '.missing' }], artifacts: ['aria', 'console'], screenshot: { timeoutMs: 6000 } }));
  const gone = (await capture({ configPath, side: 'local' })).run.captures[0];
  assert.equal(gone.state, 'captured', JSON.stringify(gone.error));
  assert.equal(gone.artifacts.aria.state, 'failed');
  assert.match(gone.artifacts.aria.error.message, /matches no element/);
  assert.equal(gone.artifacts.console.state, 'captured');
  console.log('aria artifact check passed');
} finally {
  site.close();
  await rm(directory, { recursive: true, force: true });
}
