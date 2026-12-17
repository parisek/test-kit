// The `security` artifact in a report (R6.68 to R6.70): the reader, the check `security-headers`, the relative lists and
// the query answer. Pure (R4.4). The check never judges the content of a policy.
import { SECURITY_VERSION, HEADERS, MAX_VALUE, MAX_COOKIES, MAX_NAME, MAX_DOMAIN, MAX_MIXED, SAME_SITE, MIXED_ATTRIBUTES, REQUEST_ELEMENT, firstParty } from './collect.js';
import { boundedText, isOrigin, isCount, isPlain, LayerShapeError } from '../layers/shape.js';

const nullableText = (value, max) => value === null || boundedText(value, max);
const ELEMENTS = [...Object.keys(MIXED_ATTRIBUTES), REQUEST_ELEMENT];

// R6.70: the reader refuses the whole file when the top level is outside R6.68. A malformed cookie or group is left out
// and counted in its omitted count.
export function readSecurity(value) {
  if (!isPlain(value) || typeof value.https !== 'boolean' || !isPlain(value.headers) || !HEADERS.every(name => nullableText(value.headers[name], MAX_VALUE))
    || Object.keys(value.headers).some(name => !HEADERS.includes(name)) || !nullableText(value.metaCsp, MAX_VALUE)
    || !(value.cookies === null || (Array.isArray(value.cookies) && value.cookies.length <= MAX_COOKIES)) || !isCount(value.cookiesOmitted)
    || !Array.isArray(value.mixed) || value.mixed.length > MAX_MIXED || !isCount(value.mixedOmitted))
    throw new LayerShapeError('The top level is outside the bounds of R6.68.');
  let cookiesOmitted = value.cookiesOmitted;
  let mixedOmitted = value.mixedOmitted;
  // Section 6 counts a malformed item in the omitted count of its list; R6.70 also names `malformed`. Both hold it.
  let malformed = 0;
  const cookies = value.cookies === null ? null : value.cookies.flatMap(cookie => {
    if (isPlain(cookie) && boundedText(cookie.name, MAX_NAME) && boundedText(cookie.domain, MAX_DOMAIN) && typeof cookie.secure === 'boolean'
      && typeof cookie.httpOnly === 'boolean' && (cookie.sameSite === null || SAME_SITE.includes(cookie.sameSite)))
      return [{ name: cookie.name, domain: cookie.domain, secure: cookie.secure, httpOnly: cookie.httpOnly, sameSite: cookie.sameSite }];
    cookiesOmitted += 1;
    malformed += 1;
    return [];
  });
  const seen = new Set();
  const mixed = value.mixed.flatMap(group => {
    const key = isPlain(group) ? `${group.element}\u0000${group.origin}` : null;
    if (isPlain(group) && ELEMENTS.includes(group.element) && isOrigin(group.origin) && group.origin.startsWith('http:') && isCount(group.count) && group.count >= 1 && !seen.has(key)) {
      seen.add(key);
      return [{ element: group.element, origin: group.origin, count: group.count }];
    }
    mixedOmitted += 1;
    malformed += 1;
    return [];
  });
  return { https: value.https, headers: Object.fromEntries(HEADERS.map(name => [name, value.headers[name]])), metaCsp: value.metaCsp, cookies, cookiesOmitted, mixed, mixedOmitted, malformed };
}

const HTTPS_RULE = 'rule for a page served over https';
// R6.69: the findings of run B. `origin` is the own origin of run B, for the first-party rule of R6.61.
export function securityFindings(record, origin) {
  const findings = [];
  const add = (message, evidence) => findings.push({ checkId: 'security-headers', basis: 'absolute', severity: 'warning', message, evidence });
  if (record.https) {
    if (record.headers['strict-transport-security'] === null) add(`The header Strict-Transport-Security is absent (${HTTPS_RULE}).`, { header: 'strict-transport-security' });
    for (const cookie of record.cookies ?? []) if (!cookie.secure && firstParty(cookie.domain, origin))
      add(`The first-party cookie ${cookie.name} has no Secure flag (${HTTPS_RULE}).`, { cookie: cookie.name, domain: cookie.domain });
    // The count stays out of the evidence, so the fingerprint stays equal across runs.
    for (const group of record.mixed) add(`Mixed content: ${group.element} from ${group.origin} (${HTTPS_RULE}).`, { element: group.element, origin: group.origin });
  }
  if (record.headers['content-security-policy'] === null && record.metaCsp === null) add('No Content-Security-Policy: no header and no meta element.', { header: 'content-security-policy' });
  const nosniff = record.headers['x-content-type-options'];
  if (nosniff === null || nosniff.trim().toLowerCase() !== 'nosniff') add('The header X-Content-Type-Options is not nosniff.', { header: 'x-content-type-options' });
  return findings;
}

// R6.70: the headers whose value differs, and the cookie names whose flags differ. Evidence only, never a finding.
export function securityDiff(a, b) {
  const headers = HEADERS.filter(name => a.headers[name] !== b.headers[name]);
  // A cookie is its name and domain, so two cookies of one name on two domains stay apart. A changed one is named once.
  const flags = list => new Map((list ?? []).map(cookie => [`${cookie.name}\u0000${cookie.domain}`, JSON.stringify([cookie.secure, cookie.httpOnly, cookie.sameSite])]));
  const fa = flags(a.cookies), fb = flags(b.cookies);
  const cookies = a.cookies === null || b.cookies === null ? [] : [...new Set([...fa.keys()].filter(key => fb.has(key) && fa.get(key) !== fb.get(key)).map(key => key.split('\u0000')[0]))].sort();
  return { headers, cookies: cookies.slice(0, MAX_COOKIES) };
}

export function compareSecurity(a, b, origins) {
  const detail = securityDiff(a, b);
  const findings = securityFindings(b, origins.b);
  // R6.69: a cookie list that could not be read gives no cookie finding and makes the check missing (R8.7).
  const incomplete = b.https && b.cookies === null ? 'The cookies of run B could not be read, so the cookie rule did not run.' : null;
  return { changed: detail.headers.length > 0 || detail.cookies.length > 0, detail, findings, counts: { findings: findings.length }, ...(incomplete ? { incomplete } : {}) };
}

export function answerSecurity(a, b, origins, maxLines) {
  const side = record => ({ ...record, cookies: record.cookies === null ? null : record.cookies.slice(0, maxLines),
    cookiesOmitted: record.cookiesOmitted + Math.max(0, (record.cookies?.length ?? 0) - maxLines),
    mixed: record.mixed.slice(0, maxLines), mixedOmitted: record.mixedOmitted + Math.max(0, record.mixed.length - maxLines) });
  return { a: side(a), b: side(b), diff: securityDiff(a, b) };
}

export const securityLayer = Object.freeze({
  kind: 'security', version: SECURITY_VERSION, checks: Object.freeze(['security-headers']),
  settings: () => ({}),
  read: readSecurity, compare: compareSecurity, answer: answerSecurity,
  lists: answer => [{ owner: answer.a, key: 'cookies', counter: 'cookiesOmitted' }, { owner: answer.b, key: 'cookies', counter: 'cookiesOmitted' },
    { owner: answer.a, key: 'mixed', counter: 'mixedOmitted' }, { owner: answer.b, key: 'mixed', counter: 'mixedOmitted' }],
});
