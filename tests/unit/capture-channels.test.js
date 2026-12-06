// R3.13, #423: the browser switches and the init script of a capture. Pure: no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureChromiumArgs, CAPTURE_REMOVED_GLOBALS, CAPTURE_GLOBALS_SCRIPT } from '../../src/capture/helpers.js';

const flag = (args, name) => args.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);

test('a local side bypasses the proxy for loopback and DDEV hosts only', () => {
  const args = captureChromiumArgs(4000, { origin: 'http://127.0.0.1:8080' });
  assert.equal(flag(args, 'proxy-server'), 'http://127.0.0.1:4000');
  assert.equal(flag(args, 'proxy-bypass-list'), '<-loopback>;localhost;*.localhost;127.0.0.1/8;[::1];*.ddev.site');
  assert.equal(flag(args, 'host-resolver-rules'), 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE *.ddev.site');
  assert.equal(flag(args, 'force-webrtc-ip-handling-policy'), 'disable_non_proxied_udp');
});

test('a remote side bypasses the proxy for its own origin and the allowed origins only', () => {
  const args = captureChromiumArgs(4000, { origin: 'https://www.example.com', remote: true,
    allowOrigins: [{ origin: 'https://fonts.example.net', types: ['font'] }] });
  assert.equal(flag(args, 'proxy-bypass-list'), '<-loopback>;https://www.example.com;https://fonts.example.net');
  assert.equal(flag(args, 'host-resolver-rules'), 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE www.example.com, EXCLUDE fonts.example.net');
  // A loopback origin keeps its port, so another loopback port still goes to the proxy.
  assert.equal(flag(captureChromiumArgs(4000, { origin: 'http://127.0.0.1:8080', remote: true }), 'proxy-bypass-list'), '<-loopback>;http://127.0.0.1:8080');
});

test('a value that is not a plain origin never reaches a switch', () => {
  const args = captureChromiumArgs(4000, { origin: 'https://www.example.com', remote: true,
    allowOrigins: [{ origin: 'not a url' }, { origin: 'javascript:alert(1)' }, null] });
  assert.equal(flag(args, 'proxy-bypass-list'), '<-loopback>;https://www.example.com');
  for (const port of [0, 65536, 1.5, '4000', undefined]) assert.throws(() => captureChromiumArgs(port, { origin: 'http://127.0.0.1' }), /TCP port/);
});

test('the init script removes WebRTC, WebTransport, WebSocketStream and fetchLater', () => {
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport', 'WebSocketStream', 'fetchLater']) {
    assert.ok(CAPTURE_REMOVED_GLOBALS.includes(name), name);
  }
  const scope = { RTCPeerConnection: function () {}, fetchLater: () => {} };
  new Function('globalThis', CAPTURE_GLOBALS_SCRIPT)(scope);
  assert.equal(scope.RTCPeerConnection, undefined);
  assert.equal(scope.fetchLater, undefined);
  assert.throws(() => { 'use strict'; Object.defineProperty(scope, 'fetchLater', { value: 1 }); }, TypeError);
});
