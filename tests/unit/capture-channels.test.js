// R3.13, #423: the browser switches and the init script of a capture. Pure: no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { capture } from '../../src/capture/index.js';
import { captureChromiumArgs, hasRelativeCssReference, CAPTURE_REMOVED_GLOBALS, CAPTURE_GLOBALS_SCRIPT } from '../../src/capture/helpers.js';

const flag = (args, name) => args.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);

test('a local side bypasses the proxy for loopback and DDEV hosts only', () => {
  const args = captureChromiumArgs(4000, { origin: 'http://127.0.0.1:8080' });
  assert.equal(flag(args, 'proxy-server'), 'http://127.0.0.1:4000');
  assert.equal(flag(args, 'proxy-bypass-list'), '<-loopback>;localhost;*.localhost;127.0.0.1/8;[::1];*.ddev.site');
  // Every loopback IP literal resolves, not only 127.0.0.1: a permitted redirect to 127.0.0.2 must work (R3.10).
  assert.equal(flag(args, 'host-resolver-rules'), 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE *.ddev.site, EXCLUDE 127.*, EXCLUDE [::1], EXCLUDE ::1');
  assert.equal(flag(args, 'force-webrtc-ip-handling-policy'), 'disable_non_proxied_udp');
});

test('a remote side bypasses the proxy for its own origin only, not for the allowed origins', () => {
  const args = captureChromiumArgs(4000, { origin: 'https://www.example.com', remote: true,
    allowOrigins: [{ origin: 'https://fonts.example.net', types: ['font'] }] });
  // Each entry names its port, the default one too: an entry without a port matches every port of the host.
  // An allowed origin is a third party: capture follows a redirect to it in Node with the checks of R3.9 (Codex review of #510).
  assert.equal(flag(args, 'proxy-bypass-list'), '<-loopback>;https://www.example.com:443');
  assert.equal(flag(args, 'host-resolver-rules'), 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE www.example.com');
  const local = captureChromiumArgs(4000, { origin: 'http://127.0.0.1:8080', allowOrigins: [{ origin: 'https://fonts.example.net', types: ['font'] }] });
  assert.doesNotMatch(args.concat(local).join(' '), /fonts\.example\.net/);
  // A loopback origin keeps its port, so another loopback port still goes to the proxy.
  const loopback = captureChromiumArgs(4000, { origin: 'http://127.0.0.2:8080', remote: true });
  assert.equal(flag(loopback, 'proxy-bypass-list'), '<-loopback>;http://127.0.0.2:8080');
  assert.match(flag(loopback, 'host-resolver-rules'), /, EXCLUDE 127\.0\.0\.2$/);
  assert.equal(flag(captureChromiumArgs(4000, { origin: 'http://under_score.example', remote: true }), 'proxy-bypass-list'), '<-loopback>;http://under_score.example:80');
  assert.match(flag(captureChromiumArgs(4000, { origin: 'http://[::1]:8080', remote: true }), 'host-resolver-rules'), /, EXCLUDE \[::1\], EXCLUDE ::1$/);
});

test('a value that is not a plain origin never reaches a switch: the capture refuses it', () => {
  for (const origin of ['not a url', 'javascript:alert(1)', 'http://a,b.example', 'http://a;b.example', null]) {
    assert.throws(() => captureChromiumArgs(4000, { origin, remote: true }), /not a plain HTTP origin/, String(origin));
  }
  for (const port of [0, 65536, 1.5, '4000', undefined]) assert.throws(() => captureChromiumArgs(port, { origin: 'http://127.0.0.1' }), /TCP port/);
});

test('the init script removes WebRTC, WebTransport, WebSocketStream, fetchLater and SharedWorker', () => {
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport', 'WebSocketStream', 'fetchLater', 'SharedWorker']) {
    assert.ok(CAPTURE_REMOVED_GLOBALS.includes(name), name);
  }
  const scope = { RTCPeerConnection: function () {}, fetchLater: () => {} };
  new Function('globalThis', CAPTURE_GLOBALS_SCRIPT)(scope);
  assert.equal(scope.RTCPeerConnection, undefined);
  assert.equal(scope.fetchLater, undefined);
  assert.throws(() => { 'use strict'; Object.defineProperty(scope, 'fetchLater', { value: 1 }); }, TypeError);
});

test('capture refuses an origin that could split a switch before a run directory or a browser exists', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'test-kit-channels-'));
  try {
    const configPath = join(directory, 'config.json');
    await writeFile(configPath, JSON.stringify({ schemaVersion: 1, sides: { production: { origin: 'http://a,b.example', remote: true } },
      targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 400, height: 300 }], checks: [], runsRoot: 'runs' }));
    let started = false;
    await assert.rejects(capture({ configPath, side: 'production' }, { playwright: async () => { started = true; throw new Error('no browser'); } }), /not a plain HTTP origin/);
    assert.equal(started, false);
    assert.deepEqual(await readdir(directory), ['config.json']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('a stylesheet with a relative reference is found, so it cannot lose a font in silence (R3.13)', () => {
  for (const text of ['a{src:url(f.woff2)}', 'a{src:url("/f.woff2")}', "@import 'x.css';", 'a{src:url( ../f )}', 'a{src:url( "f.woff2")}', '@import "  x.css";',
    '@import"x.css";', "@import'x.css';", '@import/**/"x.css";', 'a{src:\\75 rl(f.woff2)}', 'a{b:image-set("x.png" 1x)}',
    'a{b:url("\'x")}', 'a{src:url(//h.example/f)}', 'a{src:url("//x.example/f")}', 'a{content:"/*"} a{src:url(f.woff2)} a{content:"*/"}', 'a{b:URL(x)}']) assert.equal(hasRelativeCssReference(text), true, text);
  for (const text of ['a{src:url(https://x.example/f)}', 'a{src:url(data:font/woff2;base64,AA)}', 'a{b:url(#m)}', '@import url("https://x.example/a.css");', 'a{}',
    'a{src:url( "https://x.example/f")}', 'a{src:url(\n https://x.example/f)}', 'a{b:url( #m)}', '@import url(  data:x);', '@import " https://x.example/a.css";',
    'a{b:url()}', 'a{b:url("")}', 'a{content:"\\f101"}', 'a{b:image-set("https://h.example/x.png" 1x, url(https://h.example/y.png) 2x)}',
    'a{src:local("X"),url(https://h.example/f) format("woff2")}']) assert.equal(hasRelativeCssReference(text), false, text);
});

test('the CSS check stays linear on long hostile input', () => {
  for (const text of ['image-set(x '.repeat(100000), 'url(/**/'.repeat(100000), '@import/**/'.repeat(100000), '/*'.repeat(500000)]) {
    const start = Date.now();
    hasRelativeCssReference(text);
    assert.ok(Date.now() - start < 2000, text.slice(0, 20));
  }
});
