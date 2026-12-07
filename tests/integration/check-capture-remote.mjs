// Explicit browser regression checks for a remote side: read-only capture of its own origin.
// The server listens on loopback. `remote: true` makes the side behave as a deployed site:
// only its own origin is allowed, a request to any other origin is dropped.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { createServer as createTcpServer } from 'node:net';
import { createSocket } from 'node:dgram';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { capture } from '../../src/capture/index.js';

let submissions = 0;
const agents = [];
const challenges = [];
const server = createServer((request, response) => {
  if (request.method === 'POST' && request.url.startsWith('/cdn-cgi/challenge-platform/')) {
    challenges.push(request.url);
    if (request.url.endsWith('/redirect')) { response.writeHead(307, { Location: '/submit' }); response.end(); return; }
    response.end('ok'); return;
  }
  if (request.method === 'POST') submissions++;
  agents.push({ url: request.url, agent: request.headers['user-agent'] });
  if (request.url === '/challenged') { response.writeHead(403, { 'cf-mitigated': 'challenge', 'Content-Type': 'text/html' }); response.end('<h1>Just a moment</h1>'); return; }
  if (request.url === '/limited') { response.writeHead(429); response.end(); return; }
  if (request.url === '/challenged.css') { response.writeHead(403, { 'cf-mitigated': 'challenge' }); response.end(); return; }
  if (request.url === '/pixel.css') { response.setHeader('Content-Type', 'text/css'); response.end('h1{color:#123}'); return; }
  if (request.url === '/external-redirect') {
    response.writeHead(302, { Location: 'https://example.invalid/' }); response.end(); return;
  }
  response.setHeader('Content-Type', 'text/html');
  const bodies = {
    '/script': '<script src="https://example.invalid/tag.js"></script>',
    '/beacon': '<script>fetch("https://example.invalid/b",{method:"POST"}).catch(()=>{})</script>',
    '/frame': '<iframe src="https://example.invalid/"></iframe>',
    '/post': '<script>fetch("/submit",{method:"POST"}).catch(()=>{})</script>',
    '/popup': '<script>window.open("https://example.invalid/")</script>',
    '/asset-challenged': '<link rel="stylesheet" href="/challenged.css">',
    '/agent': '<link rel="stylesheet" href="/pixel.css">',
    '/behavior-edge': '<button onclick="fetch(\'/challenged.css\').catch(()=>{})">Open</button>',
    '/challenge-redirect': '<script>fetch("/cdn-cgi/challenge-platform/h/b/redirect",{method:"POST",body:"x"}).catch(()=>{})</script>',
    '/challenge-encoded': '<script>fetch("/cdn-cgi/challenge-platform/..%2fsubmit",{method:"POST",body:"x"}).catch(()=>{})</script>',
    '/challenge-form': '<iframe name="f"></iframe><form target="f" method="post" action="/cdn-cgi/challenge-platform/h/b/form"></form><script>document.forms[0].submit()</script>',
    '/challenge': '<script>fetch("/cdn-cgi/challenge-platform/h/b/jsd/oneshot/example",{method:"POST",body:"x"}).then(r=>r.text()).then(t=>{document.title=t}).catch(()=>{})</script>',
  };
  response.end(`<!doctype html><body><h1>Example site</h1>${bodies[request.url] ?? ''}</body>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const directory = await mkdtemp(join(tmpdir(), 'test-kit-remote-'));
try {
  const origin = `http://127.0.0.1:${server.address().port}`;
  const targets = ['home', 'script', 'frame', 'post', 'beacon', 'external-redirect', 'popup'].map(id => ({ id, kind: 'page', title: id, path: id === 'home' ? '/' : `/${id}` }));
  const base = { schemaVersion: 1, targets, viewports: [{ id: 'desktop', width: 400, height: 300 }],
    artifacts: ['screenshot', 'status'], checks: [], runsRoot: 'runs', screenshot: { timeoutMs: 2500 } };
  const configPath = join(directory, 'config.json');
  await writeFile(configPath, JSON.stringify({ ...base, sides: { production: { origin, remote: true, settle: { waitMs: 100 } } } }));
  const remote = await capture({ configPath, side: 'production' });
  const state = id => remote.run.captures.find(row => row.targetId === id).state;
  for (const id of ['home', 'script', 'frame']) assert.equal(state(id), 'captured', `${id}: ${JSON.stringify(remote.run.captures)}`);
  for (const id of ['post', 'beacon', 'external-redirect', 'popup']) assert.equal(state(id), 'failed', `${id}: ${JSON.stringify(remote.run.captures)}`);
  // R3.8: the capture records the requests it aborts and keeps, per type and origin, and nothing for a clean page.
  const row = id => remote.run.captures.find(item => item.targetId === id);
  assert.deepEqual(row('script').dropped, [{ resourceType: 'script', origin: 'https://example.invalid', count: 1 }], JSON.stringify(row('script')));
  assert.deepEqual(row('frame').dropped, [{ resourceType: 'document', origin: 'https://example.invalid', count: 1 }], JSON.stringify(row('frame')));
  assert.equal(Object.hasOwn(row('home'), 'dropped'), false);
  assert.doesNotMatch(JSON.stringify(row('script')), /tag\.js/);
  assert.equal(remote.run.settings.sides.production.remote, true);
  assert.equal(submissions, 0);

  // R3.13, #423: the channels that the context route does not see. A second loopback server on another port is another
  // origin for this remote side, a TCP listener stands for a TURN server and a UDP listener for a WebTransport server.
  // Measured 2026-12-06 on main before R3.13 (Chromium of Playwright 1.65): a WebSocket from a dedicated worker that the
  // site serves (1 connection; its fetch and EventSource pass the route), a shared worker's channels, a speculation-rules
  // prefetch (the GET arrived), `fetchLater`, `WebSocketStream` and WebRTC TURN over TCP reached the listeners, and every
  // capture passed. With the init script alone, the worker WebSocket and the prefetch still arrived; with both guards,
  // nothing did. A worker made from a `blob:` URL does not start in a capture, so the worker script is a file of the site,
  // and the page marks that it ran. Every listener must see 0.
  const paths = [];
  let probeConnections = 0;
  const probe = createServer((request, response) => { paths.push(`${request.method} ${request.url}`); response.end('probe'); });
  probe.on('connection', () => { probeConnections++; });
  probe.on('upgrade', (request, socket) => { paths.push(`UPGRADE ${request.url}`); socket.destroy(); });
  let turnConnections = 0;
  const turn = createTcpServer(socket => { turnConnections++; socket.on('error', () => {}); socket.destroy(); });
  let datagrams = 0;
  const quic = createSocket('udp4');
  quic.on('message', () => { datagrams++; });
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  await new Promise(resolve => turn.listen(0, '127.0.0.1', resolve));
  await new Promise(resolve => quic.bind(0, '127.0.0.1', resolve));
  try {
    const other = `http://127.0.0.1:${probe.address().port}`;
    const socketUrl = `ws://127.0.0.1:${probe.address().port}`;
    const channels = tag => `fetch('${other}/${tag}-fetch').catch(() => {});
try { const socket = new WebSocket('${socketUrl}/${tag}-socket'); socket.onerror = () => {}; } catch {}
try { const source = new EventSource('${other}/${tag}-events'); source.onerror = () => source.close(); } catch {}`;
    const blob = text => `URL.createObjectURL(new Blob([${JSON.stringify(text)}], { type: 'text/javascript' }))`;
    const transport = `try { const session = new WebTransport('https://127.0.0.1:${quic.address().port}/probe'); session.ready.catch(() => {}); session.closed.catch(() => {}); } catch {}`;
    const relay = `turn:127.0.0.1:${turn.address().port}?transport=tcp`;
    // The dedicated worker posts a message after it opened its channels, so the check knows that it ran.
    const workerScript = `${channels('worker')}\n${transport}\npostMessage('ran');`;
    const scripts = {
      workers: `const worker = new Worker('/worker.js'); worker.onmessage = () => { document.querySelector('h1').dataset.worker = 'ran'; };
try { new SharedWorker('/shared.js'); } catch {}`,
      // A shared worker could reach the own origin, a host the proxy bypasses, so the init script removes it.
      // Measured 2026-12-06: with the proxy alone, this POST arrived. A shared worker is a site file, as a `blob:` one does not start.
      own: `try { new SharedWorker('/shared-own.js'); } catch {}`,
      later: `try { fetchLater('${other}/fetch-later', { activateAfter: 0 }); } catch {}
try { const popup = window.open(''); popup.fetch('${other}/popup-fetch').catch(() => {}); } catch {}`,
      sockets: `try { const stream = new WebSocketStream('${socketUrl}/stream'); stream.opened.catch(() => {}); } catch {}
(async () => { if (typeof RTCPeerConnection !== 'function') return;
  const peer = new RTCPeerConnection({ iceServers: [{ urls: '${relay}', username: 'user', credential: 'secret' }], iceTransportPolicy: 'relay' });
  peer.createDataChannel('probe'); await peer.setLocalDescription(await peer.createOffer()); })();
${transport}
const frame = document.createElement('iframe'); document.body.append(frame);
// The page marks itself only when the init script removed the interfaces in the page and in the frame.
const gone = scope => ['RTCPeerConnection', 'WebTransport', 'WebSocketStream', 'fetchLater', 'SharedWorker'].every(name => scope[name] === undefined);
if (gone(window) && gone(frame.contentWindow)) document.querySelector('h1').dataset.guarded = 'yes';`,
    };
    let ownWrites = 0;
    const channelServer = createServer((request, response) => {
      if (request.method !== 'GET') ownWrites++;
      // R3.10: a redirect on the own origin. The browser follows it itself, through the bypass of the proxy.
      if (request.url === '/old') { response.writeHead(301, { Location: '/new' }); response.end(); return; }
      const files = { '/worker.js': workerScript, '/shared.js': channels('shared'), '/shared-own.js': "fetch('/submit', { method: 'POST', body: 'x' }).catch(() => {});" };
      if (Object.hasOwn(files, request.url)) { response.setHeader('Content-Type', 'text/javascript'); response.end(files[request.url]); return; }
      response.setHeader('Content-Type', 'text/html');
      const id = request.url.slice(1);
      const extra = id === 'prefetch'
        ? `<script type="speculationrules">${JSON.stringify({ prefetch: [{ source: 'list', urls: [`${other}/prefetch`] }] })}</script>`
        : `<script>${scripts[id] ?? ''}</script>`;
      response.end(`<!doctype html><body><h1>Example site</h1>${extra}</body>`);
    });
    await new Promise(resolve => channelServer.listen(0, '127.0.0.1', resolve));
    try {
      const channelTargets = ['workers', 'own', 'later', 'sockets', 'prefetch', 'old'].map(id => ({ id, kind: 'page', title: id, path: `/${id}` }));
      await writeFile(configPath, JSON.stringify({ ...base, artifacts: ['screenshot', 'content'], targets: channelTargets,
        sides: { production: { origin: `http://127.0.0.1:${channelServer.address().port}`, remote: true, settle: { waitMs: 800 } } } }));
      const guarded = await capture({ configPath, side: 'production' });
      await new Promise(resolve => setTimeout(resolve, 800));
      for (const row of guarded.run.captures) assert.equal(row.state, 'captured', JSON.stringify(row));
      // The content artifact stores the DOM after settlement, so it holds the marks the page scripts set.
      const dom = id => gunzipSync(readFileSync(join(guarded.runDir, guarded.run.captures.find(row => row.targetId === id).artifacts.content.bodyPath))).toString('utf8');
      assert.match(dom('sockets'), /data-guarded="yes"/, 'The init script removes the interfaces in the page and in a frame.');
      assert.match(dom('workers'), /data-worker="ran"/, 'The dedicated worker runs, so its channels are tried.');
      assert.equal(probeConnections, 0, `No connection reaches another origin: ${paths.join(', ')}.`);
      assert.equal(turnConnections, 0, 'No WebRTC connection reaches a TURN server.');
      assert.equal(datagrams, 0, 'No WebTransport datagram reaches another port.');
      assert.equal(ownWrites, 0, 'No shared-worker POST reaches the own origin.');
      assert.equal(guarded.run.captures.find(row => row.targetId === 'old').finalPath, '/new');
      // An IP literal other than 127.0.0.1 resolves too, so a permitted redirect there works on both kinds of side.
      await new Promise(resolve => { channelServer.close(resolve); channelServer.closeAllConnections(); });
      await new Promise(resolve => channelServer.listen(0, '127.0.0.2', resolve));
      for (const remote of [true, false]) {
        await writeFile(configPath, JSON.stringify({ ...base, artifacts: ['screenshot'], targets: [{ id: 'old', kind: 'page', title: 'old', path: '/old' }],
          sides: { other: { origin: `http://127.0.0.2:${channelServer.address().port}`, ...(remote ? { remote: true } : {}), settle: { waitMs: 0 } } } }));
        const moved = await capture({ configPath, side: 'other' });
        assert.equal(moved.run.captures[0].state, 'captured', `${remote ? 'remote' : 'local'}: ${JSON.stringify(moved.run.captures)}`);
        assert.equal(moved.run.captures[0].finalPath, '/new');
      }
    } finally {
      await new Promise(resolve => { channelServer.close(resolve); channelServer.closeAllConnections(); });
    }
  } finally {
    await new Promise(resolve => { probe.close(resolve); probe.closeAllConnections(); });
    await new Promise(resolve => turn.close(resolve));
    await new Promise(resolve => quic.close(resolve));
  }

  // R3.4: without userAgent the capture sends the Playwright default. With it, every request sends the value.
  const named = 'Mozilla/5.0 (X11; Linux x86_64) example test-kit/1.0';
  const agentBase = { ...base, targets: [{ id: 'agent', kind: 'page', title: 'agent', path: '/agent' }] };
  agents.length = 0;
  await writeFile(configPath, JSON.stringify({ ...agentBase, sides: { production: { origin, remote: true, settle: { waitMs: 100 } } } }));
  const plain = await capture({ configPath, side: 'production' });
  assert.equal(plain.run.captures[0].state, 'captured');
  assert.ok(agents.length >= 2 && agents.every(row => /HeadlessChrome/.test(row.agent)), JSON.stringify(agents));
  agents.length = 0;
  await writeFile(configPath, JSON.stringify({ ...agentBase, sides: { production: { origin, remote: true, userAgent: named, settle: { waitMs: 100 } } } }));
  const custom = await capture({ configPath, side: 'production' });
  assert.equal(custom.run.captures[0].state, 'captured');
  assert.deepEqual([...new Set(agents.map(row => row.url))].sort(), ['/agent', '/pixel.css']);
  assert.ok(agents.every(row => row.agent === named), JSON.stringify(agents));
  assert.equal(custom.run.settings.sides.production.userAgent, named);
  assert.equal(custom.run.settingsHash, plain.run.settingsHash, 'the User-Agent must not enter the capture settings hash');

  // R3.5: without challenge the challenge POST fails the capture. With challenge cloudflare it passes,
  // and every other POST still fails.
  const challengeBase = { ...base, targets: ['challenge', 'post', 'challenge-redirect', 'challenge-encoded', 'challenge-form'].map(id => ({ id, kind: 'page', title: id, path: `/${id}` })) };
  await writeFile(configPath, JSON.stringify({ ...challengeBase, sides: { production: { origin, remote: true, settle: { waitMs: 300 } } } }));
  const strictChallenge = await capture({ configPath, side: 'production' });
  assert.equal(strictChallenge.run.captures.find(row => row.targetId === 'challenge').state, 'failed');
  assert.equal(challenges.length, 0);
  await writeFile(configPath, JSON.stringify({ ...challengeBase, sides: { production: { origin, remote: true, challenge: 'cloudflare', settle: { waitMs: 300 } } } }));
  const passed = await capture({ configPath, side: 'production' });
  assert.equal(passed.run.captures.find(row => row.targetId === 'challenge').state, 'captured', JSON.stringify(passed.run.captures));
  // A redirect of the allowed POST, an encoded separator and a form POST into a frame still fail.
  for (const id of ['post', 'challenge-redirect', 'challenge-encoded', 'challenge-form']) assert.equal(passed.run.captures.find(row => row.targetId === id).state, 'failed', id);
  assert.deepEqual(challenges, ['/cdn-cgi/challenge-platform/h/b/jsd/oneshot/example', '/cdn-cgi/challenge-platform/h/b/redirect']);
  assert.equal(passed.run.settings.sides.production.challenge, 'cloudflare');
  assert.equal(passed.run.settingsHash, strictChallenge.run.settingsHash, 'challenge must not enter the capture settings hash');
  assert.equal(submissions, 0);

  // R3.6: a challenge or a rate limit stops the run. No later target sends a request.
  for (const [stop, reason] of [['challenged', /cf-mitigated: challenge/], ['limited', /HTTP 429/], ['asset-challenged', /cf-mitigated: challenge/]]) {
    agents.length = 0;
    const stopBase = { ...base, targets: ['home', stop, 'agent'].map(id => ({ id, kind: 'page', title: id, path: id === 'home' ? '/' : `/${id}` })) };
    await writeFile(configPath, JSON.stringify({ ...stopBase, sides: { production: { origin, remote: true, settle: { waitMs: 100 } } } }));
    const halted = await capture({ configPath, side: 'production' });
    const row = id => halted.run.captures.find(item => item.targetId === id);
    assert.equal(row('home').state, 'captured', stop);
    assert.equal(row(stop).error?.code, 'REMOTE_EDGE_STOP', `${stop}: ${JSON.stringify(row(stop))}`);
    assert.match(row(stop).error.message, reason);
    assert.equal(row('agent').error?.code, 'RUN_STOPPED', stop);
    assert.equal(halted.run.state, 'partial');
    assert.ok(!agents.some(item => item.url === '/agent' || item.url === '/pixel.css'), `${stop}: ${JSON.stringify(agents)}`);
  }

  // R3.6: an edge response during behavior also stops the run.
  agents.length = 0;
  await writeFile(join(directory, 'package.json'), '{"type":"module"}');
  await writeFile(join(directory, 'package-lock.json'), '{"packages":{}}');
  await mkdir(join(directory, 'contracts'), { recursive: true });
  await writeFile(join(directory, 'contracts', 'edge.contract.js'), "export const name='edge';export async function detect(page){return page.locator('button').all();}export async function run(page,button){await Promise.all([page.waitForResponse(r=>r.url().endsWith('/challenged.css')),button.click()]);return {clicked:true};}");
  const behaviorBase = { ...base, artifacts: ['screenshot', 'status', 'behavior'], behavior: { source: 'contracts', projects: { desktop: 'desktop-1280' } },
    targets: ['behavior-edge', 'agent'].map(id => ({ id, kind: 'page', title: id, path: `/${id}` })) };
  await writeFile(configPath, JSON.stringify({ ...behaviorBase, sides: { production: { origin, remote: true, settle: { waitMs: 100 } } } }));
  const duringBehavior = await capture({ configPath, side: 'production' });
  const behaviorRow = id => duringBehavior.run.captures.find(item => item.targetId === id);
  assert.equal(behaviorRow('behavior-edge').error?.code, 'REMOTE_EDGE_STOP', JSON.stringify(behaviorRow('behavior-edge')));
  assert.equal(behaviorRow('agent').error?.code, 'RUN_STOPPED');
  assert.ok(!agents.some(item => item.url === '/agent'), JSON.stringify(agents));

  // The same page on a local side still fails: a request that leaves the local environment blocks the capture.
  await writeFile(configPath, JSON.stringify({ ...base, sides: { local: { origin, settle: { waitMs: 100 } } } }));
  const local = await capture({ configPath, side: 'local' });
  for (const id of ['script', 'frame']) assert.equal(local.run.captures.find(row => row.targetId === id).state, 'failed', id);
  // A remote side verifies certificates. A local side ignores them for self-signed DDEV certificates.
  const key = join(directory, 'key.pem');
  const cert = join(directory, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
  const secure = createSecureServer({ key: readFileSync(key), cert: readFileSync(cert) }, (_request, response) => {
    response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><body><h1>Example site</h1>');
  });
  await new Promise(resolve => secure.listen(0, '127.0.0.1', resolve));
  try {
    const secureOrigin = `https://127.0.0.1:${secure.address().port}`;
    const tls = { ...base, targets: [targets[0]], artifacts: ['status'] };
    await writeFile(configPath, JSON.stringify({ ...tls, sides: { production: { origin: secureOrigin, remote: true } } }));
    const strict = await capture({ configPath, side: 'production' });
    assert.equal(strict.run.captures[0].state, 'failed', 'a remote side must reject a self-signed certificate');
    await writeFile(configPath, JSON.stringify({ ...tls, sides: { local: { origin: secureOrigin } } }));
    const lenient = await capture({ configPath, side: 'local' });
    assert.equal(lenient.run.captures[0].state, 'captured', 'a local side must accept a self-signed certificate');
  } finally {
    await new Promise(resolve => { secure.close(resolve); secure.closeAllConnections(); });
  }
  console.log('Remote side passes: own origin read, side channels guarded (R3.13), third party dropped, submission, off-origin write, redirect and popup blocked, User-Agent sent when set, challenge POST passed only when set, edge stop ends the run, local side unchanged, certificates verified.');
} finally {
  await rm(directory, { recursive: true, force: true });
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
}
