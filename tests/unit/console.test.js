import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createConsoleLog, recordConsoleMessage, recordPageError, recordRequestFailed, consoleRecord, MAX_ITEMS, CONSOLE_VERSION } from '../../src/console/collect.js';
import { readConsole, compareConsole, answerConsole } from '../../src/console/layer.js';
import { cleanText, originOf, messageText } from '../../src/layers/text.js';
import { compareLayerArtifact } from '../../src/layers/compare.js';
import { LAYERS, LAYER_KINDS } from '../../src/layers/index.js';
import { LAYER_ARTIFACTS, LAYER_CHECKS, ARTIFACT_KINDS } from '../../src/report/catalog.js';
import { layerTotals } from '../../src/report/layers.js';
import { normalizeConfig } from '../../src/config/normalize.js';
import { entryProblem } from '../../src/capture/keep.js';
import { settingsHash } from '../../src/config/settings.js';
import { parseCommand } from '../../src/cli/run.js';
import { validateReport, SCHEMA_VERSION } from '../../src/report/model.js';

test('untrusted text: control characters become spaces, URLs keep the origin only (section 6, "New layers")', () => {
  assert.equal(cleanText('a\u0000b\nc\u0085d\u007f', 100), 'a b c d ');
  assert.equal(cleanText('abcdef', 3), 'abc');
  assert.equal(cleanText(7, 3), null);
  assert.equal(originOf('https://Example-Site.net:8443/a/b?c=d#e'), 'https://example-site.net:8443');
  assert.equal(originOf('data:text/plain,x'), null);
  assert.equal(originOf('/relative'), null);
  assert.equal(messageText('Failed http://127.0.0.1:8080/private?token=secret#x and https://example-site.net/y.', 500), 'Failed http://127.0.0.1:8080 and https://example-site.net');
  // Brackets, parentheses, an IPv6 host, user info and an invalid port: no path, query or user info stays (R6.65, R12.4).
  for (const [input, output] of [
    ['x http://[::1]:8080/private/api?token=secret y', 'x http://[::1]:8080 y'],
    ['https://host.example-site.net/a?q=(x)&token=secret', 'https://host.example-site.net'],
    ['http://host.example-site.net/a(b)?token=secret', 'http://host.example-site.net'],
    ['(see https://host.example-site.net/a[1]?token=secret)', '(see https://host.example-site.net'],
    ['http://user:secret@host.example-site.net:99999/x', 'http://host.example-site.net:99999'],
    ['WSS://Host.Example-Site.net/socket?token=secret', 'wss://host.example-site.net'],
    ['Not allowed to load local resource: file:///home/someone/private/a.png', 'Not allowed to load local resource: file://'],
    ['fetch //cdn.example-site.net/a.js?token=secret', 'fetch //cdn.example-site.net'],
    ['x_https://example-site.net/p?token=secret', 'x_https://example-site.net'],
    ['https://example-site.net;jsessionid=secret/x', 'https://example-site.net'],
    ['chrome-extension://abcdef/private.js', 'chrome-extension://abcdef'],
    ['x //)https://host.example-site.net/private?token=secret', 'x //)https://host.example-site.net'],
    ['err ////https://host.example-site.net/p?token=secret', 'err ////https:'],
    ["Loading the image 'https://host.example-site.net/it's/private.png?token=secret' violates", "Loading the image 'https://host.example-site.net violates"],
    ['`https://host.example-site.net/private?token=secret`', '`https://host.example-site.net'],
    ['https://admin:hunter;secret@host.example-site.net/x', 'https://host.example-site.net'],
    ["https://admin:it's;secret@host.example-site.net/x", 'https://host.example-site.net'],
    ['https://user:secret?x@host.example-site.net/private', 'https://user'],
    ['{"u":"https:\\/\\/host.example-site.net\\/private?token=secret"}', '{"u":"https://host.example-site.net"}'],
    ['https:\\\\host.example-site.net\\private?token=secret', 'https://host.example-site.net'],
    ['http://[::1]:secret/private', 'http://[::1]'],
    ["Loading the image 'data:image/png;base64,c2VjcmV0?token=secret' violates the directive \"img-src 'self'\"", "Loading the image 'data:' violates the directive \"img-src 'self'\""],
    ['Not allowed to load blob:https://host.example-site.net/private-uuid', 'Not allowed to load blob:'],
    ['JAVASCRIPT:alert(secret)', 'javascript:'],
    ['open about:blank#secret and mailto:x@example-site.net?subject=secret', 'open about: and mailto:'],
    ['the field data: 5 rows', 'the field data: 5 rows'],
    ['Not allowed to navigate top frame to data URL: data:text/html,<p>Download token secret</p> and more', 'Not allowed to navigate top frame to data URL: data:'],
    ['javascript:void(fetch("/x?token=secret"))', 'javascript:'],
    ["Loading the image 'data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><text>secret</text></svg>' violates the directive \"img-src 'self'\"", "Loading the image 'data:' violates the directive \"img-src 'self'\""],
    ["Loading the image 'data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3e%3cpath d='secret'/%3e%3c/svg%3e' violates the directive", "Loading the image 'data:' violates the directive"],
    ["src=\"data:image/svg+xml,<svg viewBox='0 0 1 1'><text>secret</text></svg>\" is broken", 'src="data:'],
  ]) {
    assert.equal(messageText(input, 500), output, input);
    assert.doesNotMatch(messageText(input, 500), /secret|private/);
  }
});

test('the console log keeps error and warning messages, page errors and failed requests, bounded (R6.65)', () => {
  const log = createConsoleLog();
  recordConsoleMessage(log, { type: 'log', text: 'not kept', url: 'http://127.0.0.1:1/' });
  recordConsoleMessage(log, { type: 'error', text: 'Broken http://127.0.0.1:1/a?b=c', url: 'http://127.0.0.1:1/app.js?v=1' });
  recordConsoleMessage(log, { type: 'error', text: 'Broken http://127.0.0.1:1/a?b=c', url: 'http://127.0.0.1:1/app.js?v=1' });
  recordConsoleMessage(log, { type: 'warning', text: 'Careful\nnow', url: '' });
  recordPageError(log, { message: 'x is not defined', stack: 'ReferenceError: x is not defined\n    at http://127.0.0.1:1/app.js:1:2' });
  recordRequestFailed(log, { url: 'http://127.0.0.1:1/api?token=secret', errorText: 'net::ERR_CONNECTION_RESET' });
  const record = consoleRecord(log);
  assert.deepEqual(record, { items: [
    { kind: 'error', text: 'Broken http://127.0.0.1:1', source: 'http://127.0.0.1:1', count: 2 },
    { kind: 'warning', text: 'Careful now', source: null, count: 1 },
    { kind: 'pageerror', text: 'x is not defined', source: 'http://127.0.0.1:1', count: 1 },
    { kind: 'requestfailed', text: 'net::ERR_CONNECTION_RESET http://127.0.0.1:1', source: 'http://127.0.0.1:1', count: 1 },
  ], itemsOmitted: 0, policyOmitted: 0 });
  // A URL in the message of a page error is not its source: the source comes from the first stack frame.
  const thrown = createConsoleLog();
  recordPageError(thrown, { message: 'Load failed for https://third.example-site.net/x?token=secret', stack: 'Error: Load failed for https://third.example-site.net/x?token=secret\n    at http://127.0.0.1:9/:1:31' });
  recordPageError(thrown, { message: 'no frame', stack: 'Error: no frame https://third.example-site.net/y' });
  recordRequestFailed(thrown, { url: 'http://[::1]:8080/private?token=secret', errorText: 'net::ERR_CONNECTION_REFUSED' });
  assert.deepEqual(consoleRecord(thrown).items.map(item => [item.text, item.source]), [
    ['Load failed for https://third.example-site.net', 'http://127.0.0.1:9'], ['no frame', null], ['net::ERR_CONNECTION_REFUSED http://[::1]:8080', 'http://[::1]:8080']]);
  // #676: a message of blank lines costs linear time. The quadratic search took over a minute for this size.
  const blank = createConsoleLog(), started = performance.now();
  recordPageError(blank, { message: 'x', stack: `Error: ${'\n '.repeat(200_000)}x\n\tat http://127.0.0.1:9/:1:1` });
  assert.ok(performance.now() - started < 5000);
  assert.equal(consoleRecord(blank).items[0].source, 'http://127.0.0.1:9');
  const long = createConsoleLog();
  recordConsoleMessage(long, { type: 'error', text: 'x'.repeat(900), url: null });
  assert.equal(consoleRecord(long).items[0].text.length, 500);
  const many = createConsoleLog();
  for (let index = 0; index < MAX_ITEMS + 7; index += 1) recordConsoleMessage(many, { type: 'error', text: `e${index}`, url: null });
  const bounded = consoleRecord(many);
  assert.equal(bounded.items.length, MAX_ITEMS);
  assert.equal(bounded.items[0].text, 'e0');
  assert.equal(bounded.itemsOmitted, 7);
});

test('a request that the policy aborts is no failed request, and its console message counts in policyOmitted (R6.65)', () => {
  const log = createConsoleLog();
  // The console message can come before the request event. The decision waits for the end of the window.
  recordConsoleMessage(log, { type: 'error', text: 'Failed to load resource: net::ERR_BLOCKED_BY_CLIENT.Inspector', url: 'https://third.example-site.net/p.png?x=1' });
  recordRequestFailed(log, { url: 'https://third.example-site.net/p.png?x=1', errorText: 'net::ERR_BLOCKED_BY_CLIENT.Inspector' });
  // The same text for a URL that the policy did not abort (an extension, for example) stays an item.
  recordConsoleMessage(log, { type: 'error', text: 'Failed to load resource: net::ERR_BLOCKED_BY_CLIENT', url: 'https://other.example-site.net/q.js' });
  const record = consoleRecord(log);
  assert.equal(record.policyOmitted, 1);
  assert.deepEqual(record.items, [{ kind: 'error', text: 'Failed to load resource: net::ERR_BLOCKED_BY_CLIENT', source: 'https://other.example-site.net', count: 1 }]);
});

test('the console reader refuses the top level and counts a malformed item as omitted (R6.67)', () => {
  for (const value of [null, [], { items: {} }, { items: [], itemsOmitted: -1, policyOmitted: 0 }, { items: new Array(101).fill(null), itemsOmitted: 0, policyOmitted: 0 }])
    assert.throws(() => readConsole(value), error => error.code === 'LAYER_SHAPE');
  const good = { kind: 'error', text: 'ok', source: null, count: 1 };
  const read = readConsole({ items: [good, { ...good, kind: 'log' }, { ...good, text: 'a\nb' }, { ...good, text: 'x'.repeat(501) }, { ...good, source: 'https://e.example/p' }, { ...good, count: 0 }], itemsOmitted: 2, policyOmitted: 3 });
  assert.deepEqual(read, { items: [good], itemsOmitted: 7, policyOmitted: 3 });
  // A stored text that still holds a URL path or query string is malformed (R6.65, R6.67).
  assert.deepEqual(readConsole({ items: [good, { ...good, text: 'leak https://a.example-site.net/private?token=secret' }], itemsOmitted: 0, policyOmitted: 0 }), { items: [good], itemsOmitted: 1, policyOmitted: 0 });
  // Equal kind and text are one item, so a second one is malformed.
  assert.deepEqual(readConsole({ items: [good, { ...good, count: 4 }], itemsOmitted: 0, policyOmitted: 0 }), { items: [good], itemsOmitted: 1, policyOmitted: 0 });
});

const record = items => ({ items, itemsOmitted: 0, policyOmitted: 0 });
const item = (kind, text, source = null) => ({ kind, text, source, count: 1 });

test('console checks: every error of run B, and each error of B that run A lacks; the own origin matches as <own> (R6.66)', () => {
  const a = record([item('error', 'Boom at http://127.0.0.1:8080'), item('warning', 'old warning')]);
  const b = record([item('error', 'Boom at https://example-site.net'), item('pageerror', 'x is not defined'), item('warning', 'new warning'), item('requestfailed', 'net::ERR_FAILED https://example-site.net')]);
  const result = compareConsole(a, b, { a: 'http://127.0.0.1:8080', b: 'https://example-site.net' });
  assert.deepEqual(result.findings.filter(finding => finding.checkId === 'console-errors').map(finding => finding.message),
    ['Console error: Boom at https://example-site.net', 'Console pageerror: x is not defined', 'Console requestfailed: net::ERR_FAILED https://example-site.net']);
  assert.deepEqual(result.findings.filter(finding => finding.checkId === 'console-change').map(finding => finding.message),
    ['New console pageerror: x is not defined', 'New console requestfailed: net::ERR_FAILED https://example-site.net']);
  assert.ok(result.findings.every(finding => !('count' in finding.evidence)), 'The evidence holds no count, so the fingerprint stays equal across runs.');
  assert.equal(result.changed, true);
  assert.deepEqual(result.counts, { errors: 3 });
  // The own origin matches only as a whole host and port; a default port in the text reads as the origin.
  const hosts = compareConsole(record([item('error', 'x https://example-site.net:443'), item('error', 'y https://example-site.net.cdn.example')]),
    record([item('error', 'x http://127.0.0.1:8'), item('error', 'y http://127.0.0.1:8.cdn.example')]), { a: 'https://example-site.net', b: 'http://127.0.0.1:8' });
  assert.deepEqual(hosts.findings.filter(finding => finding.checkId === 'console-change').map(finding => finding.message), ['New console error: y http://127.0.0.1:8.cdn.example']);
  assert.deepEqual(compareConsole(a, a, { a: 'x', b: 'x' }).findings.map(finding => finding.checkId), ['console-errors']);
  assert.equal(compareConsole(a, a, { a: 'x', b: 'x' }).changed, false);
  const answer = answerConsole(a, b, { a: 'http://127.0.0.1:8080', b: 'https://example-site.net' }, 1);
  assert.equal(answer.b.items.length, 1);
  assert.equal(answer.b.itemsOmitted, 3);
  assert.equal(answer.added.length, 1);
  assert.equal(answer.addedOmitted, 1);
});

test('the console artifact is opt-in, never kept, and the catalog and the registry agree (R5.1, R5.13)', () => {
  const base = { schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8080' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'phone', width: 400, height: 800 }] };
  assert.deepEqual(normalizeConfig(base).artifacts, ['screenshot']);
  assert.deepEqual(normalizeConfig({ ...base, artifacts: ['screenshot', 'console'] }).artifacts, ['screenshot', 'console']);
  assert.deepEqual(LAYER_KINDS, LAYER_ARTIFACTS);
  assert.ok(LAYER_ARTIFACTS.every(kind => ARTIFACT_KINDS.includes(kind)));
  for (const [kind, layer] of Object.entries(LAYERS)) for (const id of layer.checks) assert.equal(LAYER_CHECKS[id].artifact, kind);
  assert.equal(parseCommand(['capture', '--side', 'local', '--artifacts', 'screenshot,console']).options.artifacts, 'screenshot,console');
  assert.equal(parseCommand(['query', 'report.json', '--target', 'home', '--viewport', 'phone', '--artifact', 'console']).options.artifact, 'console');
  const target = { id: 'home', kind: 'page', path: '/' };
  const recipe = { version: 1, scope: { selector: null, box: 'border' }, settle: {} };
  const entry = { targetId: 'home', viewportId: 'phone', state: 'captured', statusCode: 200, finalPath: '/', settleHash: settingsHash({}), scopeHash: settingsHash(recipe.scope), recipe, artifacts: {} };
  assert.equal(entryProblem(entry, { settings: { targets: [target] } }, { target, viewport: { id: 'phone' }, requested: ['console'], provenance: {}, recipe, settleHash: settingsHash({}) }), 'layers');
});

async function pair(t, { valueA, valueB, tamper = false, versionB = CONSOLE_VERSION } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'test-kit-console-unit-'));
  const output = await mkdtemp(join(tmpdir(), 'test-kit-console-out-'));
  t.after(() => Promise.all([rm(root, { recursive: true, force: true }), rm(output, { recursive: true, force: true })]));
  const make = async (id, value, version) => {
    const bytes = Buffer.from(JSON.stringify(value));
    await mkdir(join(root, id, 'console/home'), { recursive: true });
    await writeFile(join(root, id, 'console/home/phone.json'), tamper && id === 'b' ? Buffer.concat([bytes, Buffer.from(' ')]) : bytes);
    const run = { id, side: 'local', settings: { sides: { local: { origin: 'http://127.0.0.1:1' } }, viewports: [{ id: 'phone', width: 400, height: 800 }], targets: [{ id: 'home', kind: 'page', path: '/' }] }, captureSettings: { browser: { name: 'chromium' } } };
    const capture = { targetId: 'home', viewportId: 'phone', state: 'captured', artifacts: { console: { kind: 'console', tool: 'test-kit-console', version, browserVersion: '1', settingsHash: 'sha256:x', state: 'captured',
      path: 'console/home/phone.json', bytes: bytes.length, sha256: 'sha256:' + createHash('sha256').update(bytes).digest('hex') } } };
    return { run, capture };
  };
  const a = await make('a', valueA ?? record([item('error', 'old')]), CONSOLE_VERSION);
  const b = await make('b', valueB ?? record([item('error', 'old'), item('error', 'new')]), versionB);
  return compareLayerArtifact({ kind: 'console', a: a.run, b: b.run, ac: a.capture, bc: b.capture, runsRoot: root, output, targetId: 'home', viewportId: 'phone' });
}

test('compareLayerArtifact writes the index at viewport scope with a, b, diff and scope.checks (section 6, "New layers")', async t => {
  const { artifact, findings } = await pair(t);
  assert.equal(artifact.state, 'complete');
  assert.deepEqual(artifact.scope, { checks: ['console-errors', 'console-change'] });
  assert.equal(artifact.a.src, 'runs/a/console/home/phone.json');
  assert.equal(artifact.diff.src, 'diff/console/home/phone.json');
  assert.deepEqual(artifact.diff.counts, { errors: 2 });
  assert.deepEqual(findings.map(finding => [finding.checkId, finding.runId ?? null, Boolean(finding.evidenceFingerprint)]),
    [['console-errors', 'b', true], ['console-errors', 'b', true], ['console-change', null, false]]);
  const report = { schemaVersion: SCHEMA_VERSION, meta: { title: 't', generated: new Date(0).toISOString(), matchBelow: 3, primaryViewport: 'phone', viewports: [{ id: 'phone', width: 400, height: 800 }] },
    runs: [{ id: 'a' }, { id: 'b' }], pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, causes: [], rules: {},
    checks: Object.fromEntries(['console-errors', 'console-change'].map(id => [id, { basis: LAYER_CHECKS[id].basis, layer: 'package', title: LAYER_CHECKS[id].title }])),
    entries: [{ id: 'home', kind: 'page', title: 'home', path: '/', artifacts: {}, viewports: [{ id: 'phone', state: 'complete', availability: { a: 'ok', b: 'ok' }, artifacts: { console: artifact } }] }], findings };
  assert.deepEqual(validateReport(report), []);
  assert.deepEqual(layerTotals(report), { console: { cells: 1, errors: 2 } });
  assert.deepEqual(layerTotals({ entries: [] }), {});
});

test('compareLayerArtifact: a changed file fails, a bad top level fails with the run named, another version is incompatible', async t => {
  assert.equal((await pair(t, { tamper: true })).artifact.state, 'failed');
  const refused = await pair(t, { valueB: { items: 'x' } });
  assert.equal(refused.artifact.state, 'failed');
  assert.match(refused.artifact.diagnostic, /console file of run b is invalid/);
  assert.equal(refused.findings.length, 0);
  assert.equal((await pair(t, { versionB: '9.9.9' })).artifact.state, 'incompatible');
});

test('storeLayer fails the artifact alone: over 2 MiB, a page that left its side, a read error (section 6, "New layers")', async t => {
  const { storeLayer } = await import('../../src/layers/store.js');
  const { readdir } = await import('node:fs/promises');
  const runDir = await mkdtemp(join(tmpdir(), 'test-kit-layer-store-'));
  t.after(() => rm(runDir, { recursive: true, force: true }));
  const provenance = { tool: 'test-kit-console', version: CONSOLE_VERSION, browserVersion: '1', settingsHash: 'sha256:x' };
  const base = { kind: 'console', provenance, runDir, targetId: 'home', viewportId: 'phone' };
  const ok = await storeLayer({ ...base, read: () => record([]) });
  assert.equal(ok.state, 'captured');
  assert.equal(ok.path, 'console/home/phone.json');
  for (const options of [{ read: () => ({ text: 'x'.repeat(2 * 1024 * 1024) }) }, { read: () => record([]), valid: () => false }, { read: () => { throw new Error('secret page text'); } }]) {
    await rm(join(runDir, 'console'), { recursive: true, force: true });
    const failed = await storeLayer({ ...base, ...options });
    assert.equal(failed.state, 'failed');
    assert.equal(failed.error.code, 'CONSOLE_CAPTURE_FAILED');
    assert.doesNotMatch(failed.error.message, /secret/);
    assert.equal(failed.path, undefined);
    assert.deepEqual(await readdir(runDir), [], 'A failed step leaves no file.');
  }
});

test('query --artifact console names the run of a refused file and quotes no stored text', async t => {
  const { queryArtifact } = await import('../../src/query/artifact.js');
  const { artifact, findings } = await pair(t);
  const root = await mkdtemp(join(tmpdir(), 'test-kit-console-query-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const report = { schemaVersion: SCHEMA_VERSION, meta: { title: 't', generated: new Date(0).toISOString(), matchBelow: 3, primaryViewport: 'phone', viewports: [{ id: 'phone', width: 400, height: 800 }] },
    runs: [{ id: 'a' }, { id: 'b' }], pair: { kind: 'update', aRunId: 'a', bRunId: 'b' }, causes: [], rules: {},
    checks: Object.fromEntries(['console-errors', 'console-change'].map(id => [id, { basis: LAYER_CHECKS[id].basis, layer: 'package', title: LAYER_CHECKS[id].title }])),
    entries: [{ id: 'home', kind: 'page', title: 'home', path: '/', artifacts: {}, viewports: [{ id: 'phone', state: 'complete', availability: { a: 'ok', b: 'ok' }, artifacts: { console: artifact } }] }], findings };
  await writeFile(join(root, 'report.json'), JSON.stringify(report));
  await mkdir(join(root, 'runs/a/console/home'), { recursive: true });
  await mkdir(join(root, 'runs/b/console/home'), { recursive: true });
  await writeFile(join(root, artifact.a.src), JSON.stringify(record([item('error', 'old')])));
  await writeFile(join(root, artifact.b.src), '{"items": "secret page text');
  await assert.rejects(queryArtifact(join(root, 'report.json'), { target: 'home', viewport: 'phone', artifact: 'console' }),
    error => /console file of run B \(b\)/.test(error.message) && !/secret/.test(error.message));
  await writeFile(join(root, artifact.b.src), JSON.stringify(record([item('error', 'old'), item('error', 'new')])));
  const answer = await queryArtifact(join(root, 'report.json'), { target: 'home', viewport: 'phone', artifact: 'console' });
  assert.deepEqual(answer.facts.added, [{ kind: 'error', text: 'new', source: null }]);
});

// compareRuns loads pngjs and pixelmatch. The plain unit job installs no dependency, so it skips this test.
const runTools = await Promise.all([import('pngjs'), import('../../src/compare/runs.js'), import('../../src/config/index.js'), import('../../src/config/settings.js')]).catch(() => null);
test('compareRuns: a selected console artifact that is not complete makes the cell incomplete (R8.7)', { skip: !runTools && 'pngjs is not installed' }, async t => {
  const [{ PNG }, { compareRuns }, { normalizeConfig, settingsHash }, { screenshotScope, settleRecipe }] = runTools;
  const dir = await mkdtemp(join(tmpdir(), 'test-kit-console-runs-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const image = new PNG({ width: 20, height: 10 }); image.data.fill(255);
  const fake = async (id, artifacts) => {
    const config = normalizeConfig({ schemaVersion: 1, sides: { local: { origin: 'http://localhost:8080' } }, targets: [{ id: 'home', kind: 'page', path: '/' }],
      viewports: [{ id: 'desktop', width: 20, height: 10 }], runsRoot: 'runs', artifacts });
    const runDir = join(dir, 'runs', id);
    await mkdir(join(runDir, 'screenshots', 'home'), { recursive: true });
    await writeFile(join(runDir, 'screenshots/home/desktop.png'), PNG.sync.write(image));
    const row = config.targets[0];
    await writeFile(join(runDir, 'run.json'), JSON.stringify({ schemaVersion: 2, id, side: 'local', label: id, at: '2026-11-17T10:00:00.000Z', state: 'complete', settings: config, settingsHash: 'sha256:abc',
      captureSettings: {}, tools: [{ name: 'playwright', version: '1.0.0', settingsHash: 'sha256:abc' }],
      captures: [{ targetId: 'home', viewportId: 'desktop', settleHash: settingsHash(settleRecipe(config, 'local', row)), scopeHash: settingsHash(screenshotScope(row, 'local')), state: 'captured',
        path: 'screenshots/home/desktop.png', statusCode: 200, finalPath: '/', width: 20, height: 10, deviceScaleFactor: 1, artifacts: {} }] }));
  };
  const runA = '2026-11-17T10-00-00-000Z-1-aaaaaa1';
  const runB = '2026-11-17T10-00-00-000Z-1-bbbbbb1';
  await fake(runA, ['screenshot', 'console']);
  await fake(runB, ['screenshot', 'console']);
  const { report } = await compareRuns({ runsRoot: join(dir, 'runs'), runA, runB, outputDir: join(dir, 'report') });
  const cell = report.entries[0].viewports[0];
  assert.notEqual(cell.artifacts.console.state, 'complete');
  assert.equal(cell.artifacts.screenshot.state, 'complete');
  assert.equal(cell.state, cell.artifacts.console.state);
});
