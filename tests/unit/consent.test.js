import test from 'node:test';
import assert from 'node:assert/strict';
import { createConsentLog, markLoaded, recordConsentRequest, failConsent, consentRecord, consentCookies, partyOf, MAX_GROUPS } from '../../src/consent/collect.js';
import { readConsent, compareConsent, answerConsent, consentNotes } from '../../src/consent/layer.js';
import { consentPlanProblem } from '../../src/consent/plan.js';
import { normalizeConfig } from '../../src/config/normalize.js';
import { layerTotals } from '../../src/report/layers.js';
import { LAYERS } from '../../src/layers/index.js';
import { LAYER_CHECKS } from '../../src/report/catalog.js';

const origin = 'http://127.0.0.1:8080';
const log = () => createConsentLog({ origin, remote: false, startedAt: 1000 });

test('the consent log groups the window, counts late requests and keeps after requests apart (R6.61, R6.62)', () => {
  const entry = log();
  recordConsentRequest(entry, { url: 'https://tracker.example-site.net/t.js?id=1', resourceType: 'script', outcome: 'dropped', at: 1100.4 });
  recordConsentRequest(entry, { url: 'https://tracker.example-site.net/u.js', resourceType: 'script', outcome: 'dropped', at: 1200 });
  recordConsentRequest(entry, { url: `${origin}/a.png`, resourceType: 'image', outcome: 'loaded', at: 1050 });
  recordConsentRequest(entry, { url: 'http://localhost:3000/x', resourceType: 'fetch', outcome: 'loaded', at: 1060 });
  recordConsentRequest(entry, { url: 'https://cdn.example-site.net/f.woff2', resourceType: 'font', outcome: 'allowed', at: 1070 });
  recordConsentRequest(entry, { url: `${origin}/x`, resourceType: 'fetch', outcome: 'blocked', at: 1080 });
  markLoaded(entry, 1500, 300);
  recordConsentRequest(entry, { url: `${origin}/late`, resourceType: 'fetch', outcome: 'loaded', at: 1900 });
  recordConsentRequest(entry, { url: `${origin}/late2`, resourceType: 'fetch', outcome: 'loaded', at: 1950 });
  entry.stage = 'after';
  recordConsentRequest(entry, { url: `${origin}/after`, resourceType: 'fetch', outcome: 'loaded', at: 2000 });
  entry.stage = 'closed';
  recordConsentRequest(entry, { url: `${origin}/closed`, resourceType: 'fetch', outcome: 'loaded', at: 2100 });
  const record = consentRecord(entry, { waitMs: 300, sweep: true, cookies: [], action: 'clicked' });
  assert.deepEqual(record.requests, [
    { resourceType: 'image', origin, party: 'first', outcome: 'loaded', count: 1, atMs: 50 },
    { resourceType: 'fetch', origin: 'http://localhost:3000', party: 'first', outcome: 'loaded', count: 1, atMs: 60 },
    { resourceType: 'font', origin: 'https://cdn.example-site.net', party: 'third', outcome: 'allowed', count: 1, atMs: 70 },
    { resourceType: 'script', origin: 'https://tracker.example-site.net', party: 'third', outcome: 'dropped', count: 2, atMs: 100 },
  ]);
  assert.equal(record.lateRequests, 2);
  assert.deepEqual(record.after, [{ resourceType: 'fetch', origin, party: 'first', outcome: 'loaded', count: 1, atMs: 1000 }]);
  assert.equal(record.sweep, true);
  assert.deepEqual(readConsent(JSON.parse(JSON.stringify(record))).malformed, 0);
  assert.equal(partyOf('http://localhost:1/x', { origin, remote: true }), 'third', 'A remote side counts only its own origin as first party.');
});

test('the groups and cookies are bounded, and no value or path is kept (R6.61)', () => {
  const entry = log();
  for (let index = 0; index < MAX_GROUPS + 5; index++) recordConsentRequest(entry, { url: `https://h${index}.example-site.net/p`, resourceType: 'script', outcome: 'dropped', at: 1000 + index });
  recordConsentRequest(entry, { url: 'https://h0.example-site.net/again', resourceType: 'script', outcome: 'dropped', at: 2000 });
  const cookies = [{ name: 'a\u0007b', value: 'secret', domain: '.example-site.net', path: '/private', expires: -1, httpOnly: true, secure: true, sameSite: 'None' },
    { name: 'c', value: 'secret', domain: 'other.example', path: '/', expires: 1e10, sameSite: 'Weird' }];
  const record = consentRecord(entry, { waitMs: 0, sweep: false, cookies, action: 'none' });
  assert.equal(record.requests.length, MAX_GROUPS);
  assert.equal(record.requestsOmitted, 5);
  assert.equal(record.requests[0].count, 2);
  assert.equal(record.after, undefined);
  assert.doesNotMatch(JSON.stringify(record), /secret|private/);
  const own = consentCookies(cookies, 'https://www.example-site.net');
  assert.deepEqual(own.cookies, [{ name: 'a b', domain: 'example-site.net', firstParty: true, session: true, sameSite: 'None', secure: true, httpOnly: true },
    { name: 'c', domain: 'other.example', firstParty: false, session: false, sameSite: null, secure: false, httpOnly: false }]);
  assert.equal(consentCookies(Array.from({ length: 205 }, () => ({ name: 'x' })), origin).cookiesOmitted, 5);
  failConsent(entry, 'first\u0000reason');
  failConsent(entry, 'second');
  assert.equal(entry.failure, 'first reason');
});

test('the reader refuses a bad top level and counts malformed items (R6.64)', () => {
  const good = { waitMs: 3000, sweep: false, requests: [{ resourceType: 'script', origin: 'https://t.example-site.net', party: 'third', outcome: 'dropped', count: 1, atMs: 5 }],
    requestsOmitted: 0, lateRequests: 0, cookies: [], cookiesOmitted: 0, action: 'none' };
  assert.equal(readConsent(good).malformed, 0);
  for (const bad of [{ ...good, waitMs: 10001 }, { ...good, action: 'maybe' }, { ...good, after: [] }, { ...good, action: 'clicked' }, null, { ...good, requests: {} }])
    assert.throws(() => readConsent(bad), { code: 'LAYER_SHAPE' });
  const read = readConsent({ ...good, requests: [...good.requests, good.requests[0], { ...good.requests[0], origin: 'https://t.example-site.net/path' }, { ...good.requests[0], party: 'x' }],
    cookies: [{ name: 'a', domain: '.x', firstParty: true, session: true, sameSite: null, secure: false, httpOnly: false }] });
  assert.equal(read.requests.length, 1);
  assert.equal(read.malformed, 4);
});

test('consent-requests gives one warning per third-party origin and type, with a stable message (R6.63)', () => {
  const group = (origin, resourceType, party = 'third', outcome = 'dropped', atMs = 1, count = 1) => ({ resourceType, origin, party, outcome, count, atMs });
  const record = requests => ({ waitMs: 3000, sweep: false, requests, requestsOmitted: 0, lateRequests: 0, cookies: [], cookiesOmitted: 0, action: 'not-found', malformed: 0 });
  const a = record([group(origin, 'image', 'first', 'loaded'), group('https://old.example-site.net', 'script')]);
  const b = record([group('https://t.example-site.net', 'script', 'third', 'dropped', 9, 4), group('https://t.example-site.net', 'script', 'third', 'allowed'), group('https://t.example-site.net', 'image')]);
  const result = compareConsent(a, b);
  assert.deepEqual(result.findings.map(item => item.message), ['Before consent: a script request to https://t.example-site.net.', 'Before consent: an image request to https://t.example-site.net.']);
  assert.ok(result.findings.every(item => item.severity === 'warning' && item.basis === 'absolute' && !/\d{2,}/.test(JSON.stringify(item.evidence).replace(/https:[^"]+/g, ''))));
  assert.deepEqual(result.detail.origins, { onlyA: [origin, 'https://old.example-site.net'].sort(), onlyB: ['https://t.example-site.net'], onlyAOmitted: 0, onlyBOmitted: 0 });
  assert.equal(result.changed, true);
  assert.deepEqual(compareConsent(a, record([])).findings, [], 'An empty window has no finding.');
  assert.match(consentNotes(b).join(' '), /bar may come from that script/);
  const answer = answerConsent(a, b, {}, 1);
  assert.equal(answer.b.requests.length, 1);
  assert.equal(answer.b.groupsOmitted, 2);
  assert.ok(LAYERS.consent.checks.every(id => LAYER_CHECKS[id]?.artifact === 'consent'));
});

test('summary counts cells and distinct third-party origins of complete consent artifacts (R6.64)', () => {
  const cell = (state, counts) => ({ artifacts: { consent: { state, diff: { counts } } } });
  const report = { entries: [{ id: 'a', viewports: [cell('complete', { thirdParty: 2, thirdPartyOrigins: ['https://t.example-site.net', 'https://u.example-site.net'] }), cell('complete', { thirdParty: 1, thirdPartyOrigins: ['https://t.example-site.net', 'bad/path'] })] },
    { id: 'b', viewports: [cell('missing', { thirdParty: 9, thirdPartyOrigins: ['https://v.example-site.net'] }), cell('complete', { thirdParty: 0, thirdPartyOrigins: [] })] }] };
  assert.deepEqual(layerTotals(report).consent, { cells: 2, thirdPartyOrigins: 2 });
  assert.equal(layerTotals(report, 'b').consent, undefined);
});

test('the configuration validates cookieBar and refuses consent or interaction with behavior (R6.60)', () => {
  const base = { schemaVersion: 1, sides: { local: { origin, thirdParty: 'drop' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'wide', width: 800, height: 600 }] };
  assert.deepEqual(normalizeConfig({ ...base, artifacts: ['consent'], cookieBar: { accept: '#ok', waitMs: 0 } }).cookieBar, { accept: '#ok', waitMs: 0 });
  assert.throws(() => normalizeConfig({ ...base, cookieBar: { waitMs: 10001 } }));
  assert.throws(() => normalizeConfig({ ...base, cookieBar: { accept: '' } }));
  assert.throws(() => normalizeConfig({ ...base, cookieBar: { other: 1 } }));
  assert.throws(() => normalizeConfig({ ...base, artifacts: ['consent', 'behavior'], behavior: { source: 'contracts' } }), /consent and behavior/);
  const config = normalizeConfig({ ...base, artifacts: ['consent'] });
  assert.equal(consentPlanProblem(config, 'local', config.targets), null);
  const block = normalizeConfig({ ...base, sides: { local: { origin } }, artifacts: ['consent'] });
  assert.match(consentPlanProblem(block, 'local', block.targets), /thirdParty: "drop".*no thirdParty key/);
  const remote = normalizeConfig({ ...base, sides: { live: { origin: 'https://www.example-site.net', remote: true, thirdParty: 'block' } }, artifacts: ['consent'] });
  assert.match(consentPlanProblem(remote, 'live', remote.targets), /thirdParty: "block"/);
  const reveal = normalizeConfig({ ...base, sides: { local: { origin, thirdParty: 'drop', settle: { reveal: [{ action: 'click', selector: '#more' }] } } }, artifacts: ['consent'] });
  assert.match(consentPlanProblem(reveal, 'local', reveal.targets), /target home: its settle recipe has reveal steps/);
  assert.equal(consentPlanProblem(normalizeConfig({ ...base, sides: { local: { origin } } }), 'local', []), null, 'Without consent nothing is checked (R5.1).');
});
