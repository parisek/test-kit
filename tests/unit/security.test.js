import test from 'node:test';
import assert from 'node:assert/strict';
import { securityRecord, firstParty, HEADERS, MAX_MIXED, MAX_COOKIES } from '../../src/security/collect.js';
import { readSecurity, securityFindings, compareSecurity, answerSecurity } from '../../src/security/layer.js';
import { LAYERS } from '../../src/layers/index.js';
import { normalizeConfig } from '../../src/config/normalize.js';

const none = Object.fromEntries(HEADERS.map(name => [name, null]));

test('the security record keeps the seven headers, cookie flags and mixed content, bounded and without paths (R6.68)', () => {
  const record = securityRecord({ url: 'https://example-site.net/a?b=c',
    headers: { 'strict-transport-security': 'max-age=1\nx', 'x-frame-options': 'DENY', 'set-cookie': 'sid=secret', 'content-security-policy': 'x'.repeat(3000) },
    cookies: [{ name: 'sid', value: 'secret', domain: '.example-site.net', path: '/private', secure: false, httpOnly: true, sameSite: 'Lax' }, { name: 'n\u0001', domain: 'a', secure: true, httpOnly: false, sameSite: 'Weird' }],
    dom: { metaCsp: "default-src 'self'", urls: [{ element: 'img', url: 'http://cdn.example-site.net/p.png?token=secret' }, { element: 'img', url: 'http://cdn.example-site.net/q.png' },
      { element: 'script', url: 'https://ok.example-site.net/a.js' }, { element: 'marquee', url: 'http://x.example-site.net/' }] },
    requests: ['http://api.example-site.net/v1?token=secret', 'https://ok.example-site.net/'] });
  assert.equal(record.https, true);
  assert.deepEqual(Object.keys(record.headers), HEADERS);
  assert.equal(record.headers['strict-transport-security'], 'max-age=1 x');
  assert.equal(record.headers['content-security-policy'].length, 2000);
  assert.equal(record.headers['referrer-policy'], null);
  assert.equal(record.metaCsp, "default-src 'self'");
  assert.deepEqual(record.cookies, [{ name: 'sid', domain: '.example-site.net', secure: false, httpOnly: true, sameSite: 'Lax' }, { name: 'n ', domain: 'a', secure: true, httpOnly: false, sameSite: null }]);
  assert.deepEqual(record.mixed, [{ element: 'img', origin: 'http://cdn.example-site.net', count: 2 }, { element: 'request', origin: 'http://api.example-site.net', count: 1 }]);
  assert.doesNotMatch(JSON.stringify(record), /secret|private|set-cookie/);
  assert.equal(securityRecord({ url: 'https://e.example', headers: {}, cookies: null, dom: { urls: [], metaCsp: null }, requests: [] }).cookies, null, 'An unreadable list is null, never empty.');
  const http = securityRecord({ url: 'http://127.0.0.1:1/', headers: {}, cookies: [], dom: { urls: [{ element: 'img', url: 'http://x.example/' }], metaCsp: null }, requests: ['http://x.example/'] });
  assert.deepEqual(http.mixed, [], 'Mixed content exists only on an https page.');
  const many = securityRecord({ url: 'https://e.example', headers: {}, cookies: new Array(MAX_COOKIES + 3).fill({ name: 'a', domain: 'e.example' }), dom: { metaCsp: null, urls: [] },
    requests: Array.from({ length: MAX_MIXED + 4 }, (_, index) => `http://h${index}.example/`) });
  assert.equal(many.cookies.length, MAX_COOKIES); assert.equal(many.cookiesOmitted, 3);
  assert.equal(many.mixed.length, MAX_MIXED); assert.equal(many.mixedOmitted, 4);
});

test('first party follows R6.61: the own host equals the domain or ends with . and the domain', () => {
  assert.equal(firstParty('.example-site.net', 'https://www.example-site.net'), true);
  assert.equal(firstParty('example-site.net', 'https://example-site.net:8443'), true);
  assert.equal(firstParty('site.net', 'https://example-site.net'), false);
  assert.equal(firstParty('tracker.example', 'https://example-site.net'), false);
});

const base = (changes = {}) => ({ https: true, headers: { ...none }, metaCsp: null, cookies: [], cookiesOmitted: 0, mixed: [], mixedOmitted: 0, ...changes });

test('security-headers: HTTPS rules only on https, header rules on any page, never the content of a policy (R6.69)', () => {
  const open = base({ cookies: [{ name: 'sid', domain: 'example-site.net', secure: false, httpOnly: false, sameSite: null }, { name: 'ad', domain: 'tracker.example', secure: false, httpOnly: false, sameSite: null }],
    mixed: [{ element: 'img', origin: 'http://cdn.example', count: 3 }] });
  assert.deepEqual(securityFindings(open, 'https://example-site.net').map(item => item.message), [
    'The header Strict-Transport-Security is absent (rule for a page served over https).',
    'The first-party cookie sid has no Secure flag (rule for a page served over https).',
    'Mixed content: img from http://cdn.example (rule for a page served over https).',
    'No Content-Security-Policy: no header and no meta element.',
    'The header X-Content-Type-Options is not nosniff.']);
  assert.ok(securityFindings(open, 'https://example-site.net').every(item => !('count' in item.evidence)));
  assert.deepEqual(securityFindings({ ...open, https: false }, 'http://127.0.0.1:1').map(item => item.evidence.header), ['content-security-policy', 'x-content-type-options']);
  const good = base({ headers: { ...none, 'strict-transport-security': 'max-age=1', 'x-content-type-options': ' NoSniff ', 'content-security-policy': "script-src * 'unsafe-inline'" } });
  assert.deepEqual(securityFindings(good, 'https://example-site.net'), [], 'The check never judges the content of a policy.');
  assert.deepEqual(securityFindings({ ...good, headers: { ...good.headers, 'content-security-policy': null }, metaCsp: "default-src 'self'" }, 'https://example-site.net'), []);
  // A null cookie list gives no cookie finding and makes the check missing (R8.7).
  const unread = compareSecurity(base(), base({ cookies: null, headers: good.headers }), { a: 'https://example-site.net', b: 'https://example-site.net' });
  assert.deepEqual(unread.findings, []);
  assert.match(unread.incomplete, /cookies of run B could not be read/);
  assert.equal(compareSecurity(base(), base({ https: false, cookies: null, headers: good.headers }), { a: 'x', b: 'http://127.0.0.1:1' }).incomplete, undefined);
});

test('the relative lists name changed headers and cookie flags, and give no finding (R6.70)', () => {
  const a = base({ headers: { ...none, 'x-frame-options': 'DENY' }, cookies: [{ name: 'sid', domain: 'e', secure: false, httpOnly: false, sameSite: null }, { name: 'only-a', domain: 'e', secure: true, httpOnly: true, sameSite: null }] });
  const b = base({ headers: { ...none, 'x-frame-options': 'SAMEORIGIN' }, cookies: [{ name: 'sid', domain: 'e', secure: true, httpOnly: false, sameSite: null }] });
  const result = compareSecurity(a, b, { a: 'https://e', b: 'https://e' });
  assert.deepEqual(result.detail, { headers: ['x-frame-options'], cookies: ['sid'] });
  assert.equal(result.changed, true);
  assert.ok(result.findings.every(item => item.checkId === 'security-headers' && item.basis === 'absolute'));
  assert.equal(compareSecurity(a, a, { a: 'https://e', b: 'https://e' }).changed, false);
  assert.equal(answerSecurity(a, b, {}, 1).a.cookies.length, 1);
  assert.equal(answerSecurity(a, b, {}, 1).a.cookiesOmitted, 1);
});

test('the security reader refuses the top level and counts a malformed cookie or group (R6.70)', () => {
  for (const value of [null, { ...base(), https: 'yes' }, { ...base(), headers: { ...none, extra: 'x' } }, { ...base(), headers: { ...none, 'referrer-policy': 'a\nb' } },
    { ...base(), cookies: {} }, { ...base(), mixed: new Array(51).fill(null) }, { ...base(), metaCsp: 'x'.repeat(2001) }])
    assert.throws(() => readSecurity(value), error => error.code === 'LAYER_SHAPE');
  const read = readSecurity(base({ cookies: [{ name: 'ok', domain: 'e', secure: true, httpOnly: false, sameSite: 'Lax' }, { name: 'bad', domain: 'e', secure: 'yes', httpOnly: false, sameSite: null }],
    mixed: [{ element: 'img', origin: 'http://a.example', count: 1 }, { element: 'img', origin: 'http://a.example/p', count: 1 }, { element: 'img', origin: 'https://a.example', count: 1 }, { element: 'img', origin: 'http://a.example', count: 2 }] }));
  assert.equal(read.cookies.length, 1); assert.equal(read.cookiesOmitted, 1);
  assert.equal(read.mixed.length, 1); assert.equal(read.mixedOmitted, 3);
  assert.equal(read.malformed, 4);
  assert.equal(readSecurity(base({ cookies: null })).cookies, null);
});

test('the security artifact is opt-in and registered with its check', () => {
  const config = { schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8080' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'phone', width: 400, height: 800 }] };
  assert.deepEqual(normalizeConfig(config).artifacts, ['screenshot']);
  assert.deepEqual(normalizeConfig({ ...config, artifacts: ['security'] }).artifacts, ['security']);
  assert.deepEqual(LAYERS.security.checks, ['security-headers']);
});

test('two cookies of one name on two domains stay apart in the relative list (R6.70)', () => {
  const cookie = (domain, secure) => ({ name: 'sid', domain, secure, httpOnly: false, sameSite: null });
  const a = base({ cookies: [cookie('a.example-site.net', true), cookie('b.example-site.net', false)] });
  const b = base({ cookies: [cookie('b.example-site.net', false), cookie('a.example-site.net', true)] });
  assert.deepEqual(compareSecurity(a, b, { a: 'https://e', b: 'https://e' }).detail.cookies, []);
  assert.deepEqual(compareSecurity(a, base({ cookies: [cookie('a.example-site.net', false), cookie('b.example-site.net', false)] }), { a: 'https://e', b: 'https://e' }).detail.cookies, ['sid']);
});

test('an incomplete layer comparison makes the artifact missing and keeps its findings (R8.7)', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createHash } = await import('node:crypto');
  const { compareLayerArtifact } = await import('../../src/layers/compare.js');
  const root = await mkdtemp(join(tmpdir(), 'test-kit-layer-missing-'));
  try {
    const run = (id, record) => ({ id, side: 'live', settings: { sides: { live: { origin: 'https://example-site.net' } }, viewports: [{ id: 'wide', width: 800, height: 600 }] }, captureSettings: { browser: {} }, record });
    const entry = async (item) => {
      const bytes = Buffer.from(JSON.stringify(item.record));
      await mkdir(join(root, item.id, 'security', 'home'), { recursive: true });
      await writeFile(join(root, item.id, 'security', 'home', 'wide.json'), bytes);
      return { artifacts: { security: { kind: 'security', tool: 'test-kit-security', version: '1', browserVersion: '1', settingsHash: 'h', state: 'captured', path: 'security/home/wide.json',
        bytes: bytes.length, sha256: 'sha256:' + createHash('sha256').update(bytes).digest('hex') } } };
    };
    const a = run('a', base()), b = run('b', base({ cookies: null }));
    const result = await compareLayerArtifact({ kind: 'security', a, b, ac: await entry(a), bc: await entry(b), runsRoot: root, output: join(root, 'out'), targetId: 'home', viewportId: 'wide' });
    assert.equal(result.artifact.state, 'missing');
    assert.match(result.artifact.diagnostic, /cookies of run B could not be read/);
    assert.ok(result.findings.length > 0, 'The findings of the headers stay.');
    assert.ok(result.findings.every(item => item.runId === 'b' && item.evidenceFingerprint));
  } finally { await rm(root, { recursive: true, force: true }); }
});
