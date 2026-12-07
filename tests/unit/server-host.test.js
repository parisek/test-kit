// R10.19: the report server and the history server answer only a loopback Host with their own port (DNS rebinding, #425).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loopbackHostMatches } from '../../src/server/host.js';
import { serve } from '../../src/server/serve.js';
import { startHistory } from '../../src/history/index.js';

test('a loopback name with the bound port matches, and nothing else', () => {
  for (const host of ['127.0.0.1:8080', 'localhost:8080', 'LOCALHOST:8080', '[::1]:8080']) assert.equal(loopbackHostMatches({ host }, 8080), true, host);
  for (const host of [undefined, '', '127.0.0.1', 'localhost', '127.0.0.1:8081', 'localhost:80800', 'evil.example:8080', 'example-site.com', '127.0.0.2:8080', '[::1]', '::1:8080', 'user@127.0.0.1:8080', '127.0.0.1:8080/x', ' 127.0.0.1:8080', 'localhost.:8080', '0.0.0.0:8080']) {
    assert.equal(loopbackHostMatches({ host }, 8080), false, String(host));
  }
  assert.equal(loopbackHostMatches({}, 8080), false);
  assert.equal(loopbackHostMatches(undefined, 8080), false);
  assert.equal(loopbackHostMatches({ host: '127.0.0.1:0' }, 0), false);
});

function get(origin, path, host) {
  const url = new URL(path, origin);
  return new Promise((accept, reject) => {
    const req = http.request(url, { headers: { host: host ?? url.host } }, (res) => {
      res.resume();
      res.on('end', () => accept({ status: res.statusCode, location: res.headers.location }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('a plain serve refuses a foreign Host with 400 and answers the loopback names', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'test-kit-host-'));
  const reportPath = join(dir, 'report.json');
  await writeFile(reportPath, JSON.stringify({ schemaVersion: 1, rows: [] }));
  const server = await serve({ reportPath });
  try {
    const port = new URL(server.origin).port;
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]) assert.equal((await get(server.origin, '/report.json', host)).status, 200, host);
    for (const host of ['rebind.example:' + port, `127.0.0.1:${Number(port) + 1}`, 'localhost']) {
      assert.equal((await get(server.origin, '/report.json', host)).status, 400, host);
      assert.equal((await get(server.origin, '/', host)).status, 400, host);
    }
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('the history server refuses a foreign Host with 400 before it lists or starts anything', async () => {
  const root = await mkdtemp(join(tmpdir(), 'test-kit-host-'));
  const history = await startHistory({ root });
  try {
    const port = new URL(history.origin).port;
    assert.equal((await get(history.origin, '/')).status, 200);
    assert.equal((await get(history.origin, '/', `localhost:${port}`)).status, 200);
    assert.equal((await get(history.origin, '/', `rebind.example:${port}`)).status, 400);
    assert.equal((await get(history.origin, '/report/abc', `rebind.example:${port}`)).status, 400);
    assert.equal((await get(history.origin, '/run/abc', `rebind.example:${port}`)).status, 400);
  } finally {
    await history.close();
    await rm(root, { recursive: true, force: true });
  }
});
