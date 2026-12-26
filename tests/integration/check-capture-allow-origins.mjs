// Browser check for `allowOrigins` on a local side (R3.9, issue #251).
// A local side loads a stylesheet and a font from a named third-party HTTPS origin.
// The capture verifies the certificate of that origin although the local context ignores errors.
// The script runs itself twice: once with the test certificate trusted, once without it.
// A loopback host counts as local, so the third-party origins use a non-loopback address of this machine.
// A machine without one skips the check. The trusted run adds the test certificate with NODE_EXTRA_CA_CERTS.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { execFileSync, execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir, networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SKIPPED } from '../../scripts/process/integration-checks.mjs';

const ADDRESS = Object.values(networkInterfaces()).flat().find(item => item && item.family === 'IPv4' && !item.internal)?.address;
const here = fileURLToPath(import.meta.url);

if (process.env.ALLOW_ORIGINS_CHILD) {
  const { capture } = await import('../../src/capture/index.js');
  const trusted = process.env.ALLOW_ORIGINS_CHILD === 'trusted';
  const { key, cert, directory } = JSON.parse(process.env.ALLOW_ORIGINS_PARAMS);
  const hits = [];
  const tls = { key: readFileSync(key), cert: readFileSync(cert) };
  const otherHost = createSecureServer(tls, (request, response) => { hits.push(`other${request.url}`); response.setHeader('Content-Type', 'text/css'); response.end(''); });
  await new Promise(resolve => otherHost.listen(0, '0.0.0.0', resolve));
  const otherOrigin = `https://${ADDRESS}:${otherHost.address().port}`;
  const cookies = [];
  const referers = [];
  let ownHops = 0;
  const afters = [];
  const fontHost = createSecureServer(tls, (request, response) => {
    hits.push(`font${request.url}`);
    if (request.headers.cookie) cookies.push(`${request.url} ${request.headers.cookie}`);
    if (['/hop.css', '/l1.css', '/nothing.css'].includes(request.url)) referers.push(request.headers.referer);
    const loop = request.url.match(/^\/l(\d+)\.css$/);
    if (loop) { response.writeHead(302, { Location: `/l${Number(loop[1]) + 1}.css` }); response.end(); return; }
    if (request.url === '/missing.css') { response.setHeader('Content-Type', 'text/css'); response.end(`@font-face{font-family:Ex;src:url(https://${ADDRESS}:${fontHost.address().port}/gone.woff2)}`); return; }
    // A cookie of the allowed origin in the page context. A hop through that context would send it back (R3.13).
    if (request.url === '/jar.css') { response.writeHead(200, { 'Content-Type': 'text/css', 'Set-Cookie': 'jar=page; SameSite=None; Secure; Path=/' }); response.end(''); return; }
    if (request.url === '/jarend.css') { response.setHeader('Content-Type', 'text/css'); response.end(''); return; }
    if (request.url === '/cookie.woff2') { response.writeHead(200, { 'Content-Type': 'font/woff2', 'Access-Control-Allow-Origin': '*', 'Set-Cookie': 'tp=third; Path=/' }); response.end(Buffer.alloc(32)); return; }
    if (request.url === '/rel.css') { response.setHeader('Content-Type', 'text/css'); response.end('@font-face{font-family:Ex;src:url(f.woff2)}'); return; }
    if (request.url === '/seven.css') { response.setHeader('Content-Type', 'text/css'); response.end(''); return; }
    if (request.url === '/a.css') { response.setHeader('Content-Type', 'text/css'); response.end(`@font-face{font-family:Ex;src:url(https://${ADDRESS}:${fontHost.address().port}/f.woff2)}`); return; }
    // R3.13: a chain on the allowed origin, and a redirect back to the own side, which R3.9 refuses.
    if (request.url === '/hop.css') { response.writeHead(302, { Location: '/a.css' }); response.end(); return; }
    if (request.url === '/back.css') { response.writeHead(302, { Location: `http://127.0.0.1:${local.address().port}/x.css` }); response.end(); return; }
    if (request.url === '/r.css') { response.writeHead(302, { Location: `${otherOrigin}/a.css` }); response.end(); return; }
    if (request.url === '/f.woff2') { response.setHeader('Content-Type', 'font/woff2'); response.end(Buffer.alloc(32)); return; }
    response.statusCode = 404; response.end();
  });
  await new Promise(resolve => fontHost.listen(0, '0.0.0.0', resolve));
  const fontOrigin = `https://${ADDRESS}:${fontHost.address().port}`;
  const local = createServer((request, response) => {
    // The own side sets a cookie for every path. A hop to the allowed origin must not carry it (R3.13).
    const redirects = { '/go.css': `${fontOrigin}/hop.css`, '/own-own.css': '/own-own2.css', '/own-own2.css': `${fontOrigin}/a.css`,
      '/round.css': `${fontOrigin}/back.css`, '/long.css': `${fontOrigin}/l1.css`, '/lost.css': `${fontOrigin}/nothing.css`,
      // Seven own hops, then the allowed origin: the own limit is the 20 hops of Chromium, not the 5 hops of allowed origins.
      ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(n => [`/o${n}.css`, `/o${n + 1}.css`])), '/o7.css': `${fontOrigin}/seven.css`,
      // The allowed stylesheet has a relative font URL, which the browser would resolve against the own side.
      '/torel.css': `${fontOrigin}/rel.css`,
      // A font of the allowed origin that sets a cookie: the browser must not file it under the own side.
      '/gofont.woff2': `${fontOrigin}/cookie.woff2`,
      '/gone-font.woff2': `${fontOrigin}/gone2.woff2`,
      '/jarhop.css': `${fontOrigin}/jarend.css`,
      // A chain that stays on the own side.
      '/p1.css': '/p2.css', '/p2.css': '/p3.css' };
    if (request.url === '/p2.css') ownHops += 1;
    if (request.url.startsWith('/after.png')) { afters.push(request.url); response.statusCode = 404; response.end(); return; }
    if (redirects[request.url]) { response.writeHead(302, { Location: redirects[request.url], 'Set-Cookie': 'sid=own-secret; Path=/' }); response.end(); return; }
    if (request.url === '/x.css') { hits.push('own/x.css'); response.setHeader('Content-Type', 'text/css'); response.end(''); return; }
    const bodies = {
      // R3.13 (Codex review of #510): an own stylesheet that redirects to the allowed origin. The allowed origin is not on
      // the bypass list of the browser, so capture follows the hops in Node with the checks of R3.9.
      '/via-own': `<link rel="stylesheet" href="/go.css"><p style="font-family:Ex,serif">Hello</p>`,
      '/back': `<link rel="stylesheet" href="${fontOrigin}/back.css">`,
      // A chain on the own side that ends at the allowed origin: the browser cannot follow the second hop itself.
      '/own-own': `<link rel="stylesheet" href="/own-own.css">`,
      // own -> allowed -> own: the hop back from the allowed origin is refused inside the chain.
      '/round': `<link rel="stylesheet" href="/round.css">`,
      // A chain longer than 5 hops fails the capture.
      '/long': `<link rel="stylesheet" href="/long.css">`,
      // A chain that ends with an HTTP error on the allowed origin fails the capture.
      '/lost': `<link rel="stylesheet" href="/lost.css">`,
      '/own-seven': `<link rel="stylesheet" href="/o1.css">`,
      '/own-only': `<link rel="stylesheet" href="/p1.css">`,
      '/torel': `<link rel="stylesheet" href="/torel.css"><p style="font-family:Ex,serif">Hello</p>`,
      // A font chain that ends with a 404 on the allowed origin fails the capture (R3.9).
      '/fontlost': `<style>@font-face{font-family:L;src:url(/gone-font.woff2)}</style><p style="font-family:L">Hello</p><script>document.fonts.load('16px L').catch(() => {})</script>`,
      // The page context gets a cookie of the allowed origin first, then an own stylesheet redirects there.
      '/jar': `<link rel="stylesheet" href="${fontOrigin}/jar.css" onload="const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/jarhop.css'; document.head.append(l)">`,
      '/fontcookie': `<style>@font-face{font-family:Q;src:url(/gofont.woff2)}</style><p style="font-family:Q">Hello</p><script>document.fonts.load('16px Q').catch(() => {}).then(() => { new Image().src = '/after.png?c=' + encodeURIComponent(document.cookie); })</script>`,
      '/': '',
      '/font': `<link rel="stylesheet" href="${fontOrigin}/a.css"><p style="font-family:Ex,serif">Hello</p>`,
      '/redirect': `<link rel="stylesheet" href="${fontOrigin}/r.css">`,
      '/missing': `<link rel="stylesheet" href="${fontOrigin}/missing.css"><p style="font-family:Ex,serif">Hello</p>`,
      '/script': `<script src="${fontOrigin}/a.js"></script>`,
      '/other': `<link rel="stylesheet" href="${otherOrigin}/a.css">`,
    };
    response.setHeader('Content-Type', 'text/html'); response.setHeader('Set-Cookie', 'sid=own-secret; Path=/'); response.end(`<!doctype html><body><h1>Example site</h1>${bodies[request.url] ?? ''}</body>`);
  });
  await new Promise(resolve => local.listen(0, '127.0.0.1', resolve));
  try {
    const targets = ['home', 'font', 'redirect', 'script', 'other', 'missing', 'via-own', 'back', 'own-own', 'round', 'long', 'lost', 'own-seven', 'own-only', 'torel', 'fontcookie', 'fontlost', 'jar'].map(id => ({ id, kind: 'page', title: id, path: id === 'home' ? '/' : `/${id}` }));
    const base = { schemaVersion: 1, targets, viewports: [{ id: 'desktop', width: 400, height: 300 }], artifacts: ['screenshot', 'status'], checks: [], runsRoot: 'runs', screenshot: { timeoutMs: 5000 } };
    const side = (list, remote) => ({ local: { origin: `http://127.0.0.1:${local.address().port}`, settle: { waitMs: 100 }, ...(remote ? { remote: true } : {}), ...(list ? { allowOrigins: list } : {}) } });
    const configPath = join(directory, `config-${process.env.ALLOW_ORIGINS_CHILD}.json`);
    const run = async (list, remote = false) => {
      await writeFile(configPath, JSON.stringify({ ...base, sides: side(list, remote) }));
      const { run: result } = await capture({ configPath, side: 'local' });
      return id => result.captures.find(row => row.targetId === id);
    };
    // Without the list a local side blocks the request, as before.
    const plain = await run(null);
    assert.equal(plain('font').state, 'failed');
    assert.equal(plain('font').error.code, 'LOCAL_NAVIGATION_REQUIRED');
    assert.equal(hits.length, 0, 'no request reaches the font host without the list');
    assert.equal(ownHops, 1, 'without the list, only the browser requests an own redirect hop: capture does not look ahead');
    const row = await run([{ origin: fontOrigin, types: ['stylesheet', 'font'] }]);
    assert.equal(row('home').state, 'captured');
    // With the list, the look-ahead and then the browser request each own hop of a chain that stays on the own side.
    assert.equal(ownHops, 3, 'an own chain goes back to the browser, which follows it itself');
    assert.equal(row('own-only').state, 'captured');
    assert.equal(row('script').state, 'failed', 'a script is not on the list of types');
    assert.equal(row('other').state, 'failed', 'an origin that is not named stays blocked');
    if (trusted) {
      assert.equal(row('font').state, 'captured', JSON.stringify(row('font')));
      assert.ok(hits.includes('font/a.css') && hits.includes('font/f.woff2'), `the stylesheet and the font load: ${hits}`);
      assert.equal(row('missing').state, 'failed', 'a 404 font of an allowed origin fails the capture');
      assert.match(row('missing').error.message, /allowed origin \(allowOrigins\) failed \(HTTP 404\)/);
      assert.equal(row('redirect').state, 'failed', 'a redirect to an origin that is not named fails the capture');
      assert.equal(row('redirect').error.code, 'LOCAL_NAVIGATION_REQUIRED');
      assert.ok(!hits.some(hit => hit.startsWith('other')), 'the redirect target receives no request');
      assert.equal(row('via-own').state, 'captured', JSON.stringify(row('via-own')));
      assert.ok(hits.includes('font/hop.css'), `capture follows the chain on the allowed origin: ${hits}`);
      assert.equal(row('back').state, 'failed', 'a redirect from an allowed origin back to the own side fails the capture');
      assert.equal(row('round').state, 'failed', 'a chain own -> allowed -> own fails the capture');
      assert.ok(!hits.includes('own/x.css'), 'the own side receives no request from that redirect');
      assert.equal(row('own-own').state, 'captured', JSON.stringify(row('own-own')));
      assert.equal(hits.filter(hit => hit === 'font/a.css').length >= 2, true, `the own chain reaches the allowed origin: ${hits}`);
      assert.equal(row('long').state, 'failed', 'a chain longer than 5 hops fails the capture');
      assert.match(row('long').error.message, /failed \(too many redirects\)/);
      assert.ok(!hits.includes('font/l6.css'), `capture stops after 5 hops: ${hits}`);
      assert.deepEqual(cookies.filter(entry => entry.includes('own-secret')), [], 'no cookie of the own side reaches the allowed origin');
      assert.equal(row('lost').state, 'failed', 'a 404 at the end of a chain on the allowed origin fails the capture');
      assert.match(row('lost').error.message, /failed \(HTTP 404\)/);
      assert.equal(row('own-seven').state, 'captured', JSON.stringify(row('own-seven')));
      assert.ok(hits.includes('font/seven.css'), `the long own chain reaches the allowed origin: ${hits}`);
      const ownOrigin = `http://127.0.0.1:${local.address().port}/`;
      // The stylesheet imports the final URL, so its relative font URL resolves against the allowed origin.
      assert.equal(row('torel').state, 'captured', JSON.stringify(row('torel')));
      assert.ok(hits.filter(hit => hit === 'font/rel.css').length === 2 && hits.filter(hit => hit === 'font/f.woff2').length >= 2, `the relative font loads from the allowed origin: ${hits}`);
      assert.equal(row('fontcookie').state, 'captured', JSON.stringify(row('fontcookie')));
      assert.ok(hits.includes('font/cookie.woff2'), `the font chain reaches the allowed origin: ${hits}`);
      assert.ok(afters.length >= 1 && afters.every(value => !value.includes('tp')), `no cookie of the allowed origin lands on the own side: ${afters}`);
      assert.equal(row('fontlost').state, 'failed', 'a 404 at the end of a font chain fails the capture');
      assert.match(row('fontlost').error.message, /failed \(HTTP 404\).*, font\.$/);
      // A remote side has no verifying context. Its hops still go out through a context of their own.
      cookies.length = 0;
      hits.length = 0;
      const remoteRow = await run([{ origin: fontOrigin, types: ['stylesheet', 'font'] }], true);
      assert.ok(hits.includes('font/jarend.css'), `the remote jar chain reaches the allowed origin: ${hits}`);
      assert.equal(remoteRow('jar').state, 'captured', JSON.stringify(remoteRow('jar')));
      // The hop goes out without the cookie; the import that follows is a browser request and may carry it, as after a redirect.
      assert.ok(cookies.filter(entry => entry.startsWith('/jarend.css')).length < hits.filter(hit => hit === 'font/jarend.css').length, `a hop does not carry a cookie of the page context: ${cookies}`);
      assert.ok(cookies.some(entry => entry.includes('jar=page')), `the page context holds the cookie, so the check can fail: ${cookies}`);
      assert.ok(referers.length >= 3 && referers.every(value => value === ownOrigin), `a hop sends the own origin as Referer, no path: ${referers}`);
    } else {
      assert.equal(hits.length, 0, `the capture verifies the certificate, so no request completes: ${hits}`);
      assert.equal(row('font').state, 'failed', 'a certificate failure of an allowed origin fails the capture');
      assert.match(row('font').error.message, /allowed origin \(allowOrigins\) failed \(certificate\)/);
      assert.ok(row('font').error.message.includes(fontOrigin) && row('font').error.message.includes('stylesheet'), row('font').error.message);
      // R3.13: the certificate check also holds for a redirect from the own side to the allowed origin.
      assert.equal(row('via-own').state, 'failed', 'a redirect to an allowed origin with a bad certificate fails the capture');
      assert.match(row('via-own').error.message, /allowed origin \(allowOrigins\) failed \(certificate\)/);
      // A remote side verifies certificates in its own context. The hops that capture follows in Node verify them too.
      const remoteRow = await run([{ origin: fontOrigin, types: ['stylesheet', 'font'] }], true);
      assert.equal(remoteRow('via-own').state, 'failed', 'a remote side also fails on a bad certificate of a redirect hop');
      // The stylesheet hop itself fails, not only the font that the stylesheet would load next.
      assert.match(remoteRow('via-own').error.message, /allowed origin \(allowOrigins\) failed \(certificate\): .*, stylesheet\.$/);
      // A font has no import after it: only the certificate check of the hop itself stops it (R3.13).
      assert.equal(remoteRow('fontcookie').state, 'failed', 'a redirected font with a bad certificate fails on a remote side');
      assert.match(remoteRow('fontcookie').error.message, /allowed origin \(allowOrigins\) failed \(certificate\): .*, font\.$/);
    }
    console.log(`Local side with allowOrigins (${process.env.ALLOW_ORIGINS_CHILD} certificate) passes.`);
  } finally {
    await new Promise(resolve => { local.close(resolve); local.closeAllConnections(); });
    await new Promise(resolve => { fontHost.close(resolve); fontHost.closeAllConnections(); });
    await new Promise(resolve => { otherHost.close(resolve); otherHost.closeAllConnections(); });
  }
  process.exit(0);
}

if (!ADDRESS) { console.log('allowOrigins check skipped: no non-loopback IPv4 address.'); process.exit(SKIPPED); }
const directory = await mkdtemp(join(tmpdir(), 'test-kit-allow-'));
try {
  const key = join(directory, 'key.pem');
  const cert = join(directory, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=example-site',
    '-addext', `subjectAltName=IP:${ADDRESS}`], { stdio: 'ignore' });
  for (const mode of ['trusted', 'untrusted']) {
    const env = { ...process.env, ALLOW_ORIGINS_CHILD: mode, ALLOW_ORIGINS_PARAMS: JSON.stringify({ key, cert, directory }), ...(mode === 'trusted' ? { NODE_EXTRA_CA_CERTS: cert } : {}) };
    if (mode === 'untrusted') delete env.NODE_EXTRA_CA_CERTS;
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [here], { env, timeout: 120000 });
      process.stdout.write(stdout);
    } catch (error) { process.stderr.write(`${mode} run failed:\n${error.stderr}\n${error.stdout ?? ''}`); throw error; }
  }
  console.log('allowOrigins passes: a local side loads a stylesheet and a font from a named origin, verifies its certificate, and fails on a redirect to an origin that is not named.');
} finally {
  await rm(directory, { recursive: true, force: true });
}
