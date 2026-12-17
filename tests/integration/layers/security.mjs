// Explicit browser check of the `security` artifact (R6.68 to R6.70, #533). A synthetic page on a local HTTPS side with a
// self-signed certificate and on a local HTTP side. The server changes its headers between two captures.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture } from '../../../src/capture/index.js';
import { compareRuns } from '../../../src/compare/runs.js';
import { queryArtifact } from '../../../src/query/artifact.js';

const directory = await mkdtemp(join(tmpdir(), 'test-kit-security-'));
const key = join(directory, 'key.pem'), cert = join(directory, 'cert.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=example-site',
  '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
let hardened = false;
const plain = createServer((request, response) => {
  if (request.url === '/') { response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); response.end('<!doctype html><html lang="en"><head><title>Example site</title></head><body><h1>Example site</h1></body></html>'); return; }
  response.writeHead(200, { 'Content-Type': 'image/png' }); response.end();
});
await new Promise(resolve => plain.listen(0, '127.0.0.1', resolve));
const httpOrigin = `http://127.0.0.1:${plain.address().port}`;
const secure = createSecureServer({ key: readFileSync(key), cert: readFileSync(cert) }, (request, response) => {
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': [`plain=1; Path=/${hardened ? '; Secure' : ''}`, 'safe=1; Path=/; Secure; HttpOnly; SameSite=Lax'],
    ...(hardened ? { 'Strict-Transport-Security': 'max-age=60', 'Content-Security-Policy': "default-src 'self'", 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } : {}) };
  response.writeHead(200, headers);
  response.end(`<!doctype html><html lang="en"><head><title>Example site</title></head><body><h1>Example site</h1>
${hardened ? '' : `<img src="${httpOrigin}/private/a.png?token=secret" alt="">`}</body></html>`);
});
await new Promise(resolve => secure.listen(0, '127.0.0.1', resolve));
try {
  const origin = `https://127.0.0.1:${secure.address().port}`;
  const configPath = join(directory, 'config.json');
  // The http: image is another origin of a local host, so the request policy loads it (R3.10).
  const config = { schemaVersion: 1, sides: { local: { origin, settle: { disableMotion: true } }, plain: { origin: httpOrigin, settle: { disableMotion: true } } },
    targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'wide', width: 1024, height: 768 }], artifacts: ['screenshot', 'security'], runsRoot: 'runs' };
  await writeFile(configPath, JSON.stringify(config));
  const runsRoot = join(directory, 'runs');
  const open = await capture({ configPath, side: 'local' });
  hardened = true;
  const closed = await capture({ configPath, side: 'local' });
  const entry = open.run.captures[0].artifacts.security;
  assert.equal(open.run.captures[0].state, 'captured', JSON.stringify(open.run.captures[0].error));
  assert.equal(entry.state, 'captured', JSON.stringify(entry));
  assert.equal(entry.tool, 'test-kit-security');
  const stored = JSON.parse(await readFile(join(open.runDir, entry.path), 'utf8'));
  assert.equal(stored.https, true);
  assert.equal(stored.headers['strict-transport-security'], null);
  assert.deepEqual(stored.cookies.map(cookie => [cookie.name, cookie.secure, cookie.httpOnly]).sort(), [['plain', false, false], ['safe', true, true]]);
  assert.ok(stored.mixed.some(group => group.element === 'img' && group.origin === httpOrigin), JSON.stringify(stored.mixed));
  assert.doesNotMatch(JSON.stringify(stored), /secret|private|a\.png/, 'No path or query string is stored.');
  const hardStored = JSON.parse(await readFile(join(closed.runDir, closed.run.captures[0].artifacts.security.path), 'utf8'));
  assert.equal(hardStored.headers['x-content-type-options'], 'nosniff');
  assert.equal(hardStored.headers['referrer-policy'], 'no-referrer');
  assert.deepEqual(hardStored.mixed, []);

  // Run B is the open page: every rule fires once.
  const report = (await compareRuns({ runsRoot, runA: closed.run.id, runB: open.run.id, outputDir: join(directory, 'opened') })).report;
  const index = report.entries[0].viewports[0].artifacts.security;
  assert.equal(index.state, 'complete', index.diagnostic);
  assert.deepEqual(index.scope.checks, ['security-headers']);
  const messages = report.findings.filter(item => item.checkId === 'security-headers').map(item => item.message);
  assert.ok(messages.some(text => /Strict-Transport-Security is absent/.test(text)));
  assert.ok(messages.some(text => /cookie plain has no Secure/.test(text)));
  assert.ok(!messages.some(text => /cookie safe/.test(text)));
  assert.ok(messages.some(text => text.startsWith('Mixed content: img from')));
  assert.ok(messages.some(text => /No Content-Security-Policy/.test(text)));
  assert.ok(messages.some(text => /X-Content-Type-Options is not nosniff/.test(text)));
  const reportPath = join(directory, 'opened', 'report.json');
  await writeFile(reportPath, JSON.stringify(report));
  const answer = await queryArtifact(reportPath, { target: 'home', viewport: 'wide', artifact: 'security' });
  assert.ok(answer.facts.diff.headers.includes('strict-transport-security'));
  // The hardened page as run B gives no finding.
  const fixed = (await compareRuns({ runsRoot, runA: open.run.id, runB: closed.run.id, outputDir: join(directory, 'fixed') })).report;
  assert.deepEqual(fixed.findings.filter(item => item.checkId === 'security-headers').map(item => item.message), []);

  // A local side over http: no HTTPS rule, the two header rules stay.
  const a = await capture({ configPath, side: 'plain' });
  const b = await capture({ configPath, side: 'plain' });
  const local = (await compareRuns({ runsRoot, runA: a.run.id, runB: b.run.id, outputDir: join(directory, 'plain') })).report;
  assert.deepEqual(local.findings.filter(item => item.checkId === 'security-headers').map(item => item.message).sort(),
    ['No Content-Security-Policy: no header and no meta element.', 'The header X-Content-Type-Options is not nosniff.']);
  console.log('security artifact check passed');
} finally {
  plain.close(); secure.close();
  await rm(directory, { recursive: true, force: true });
}
