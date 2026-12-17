// The `consent` artifact in a report (R6.63, R6.64): the reader, the check `consent-requests`, the list of new origins,
// the query answer and the counts of `summary`. Pure (R4.4).
import { CONSENT_VERSION, OUTCOMES, ACTIONS, SAME_SITE, MAX_GROUPS, MAX_COOKIES, MAX_NAME, MAX_DOMAIN, MAX_WAIT_MS, cookieBarSettings } from './collect.js';
import { boundedText, isOrigin, isCount, isPlain, LayerShapeError } from '../layers/shape.js';

const MAX_ORIGINS = 50;
const TYPE = 40;

// R6.64: a group or a cookie outside its bound is left out and counted in `malformed`, apart from the omitted counts.
function groups(list, malformed) {
  const seen = new Set();
  return list.flatMap(item => {
    const key = isPlain(item) ? `${item.resourceType}\u0000${item.origin}\u0000${item.outcome}` : null;
    if (isPlain(item) && boundedText(item.resourceType, TYPE) && item.resourceType !== '' && isOrigin(item.origin) && ['first', 'third'].includes(item.party)
      && OUTCOMES.includes(item.outcome) && isCount(item.count) && item.count >= 1 && isCount(item.atMs, 86_400_000) && !seen.has(key)) {
      seen.add(key);
      return [{ resourceType: item.resourceType, origin: item.origin, party: item.party, outcome: item.outcome, count: item.count, atMs: item.atMs }];
    }
    malformed.count += 1;
    return [];
  });
}

export function readConsent(value) {
  const bool = key => typeof value[key] === 'boolean';
  if (!isPlain(value) || !isCount(value.waitMs, MAX_WAIT_MS) || !bool('sweep') || !Array.isArray(value.requests) || value.requests.length > MAX_GROUPS
    || !isCount(value.requestsOmitted) || !isCount(value.lateRequests) || !Array.isArray(value.cookies) || value.cookies.length > MAX_COOKIES || !isCount(value.cookiesOmitted)
    || !ACTIONS.includes(value.action)
    || (value.action === 'clicked' ? !(Array.isArray(value.after) && value.after.length <= MAX_GROUPS && isCount(value.afterOmitted) && bool('navigated') && bool('popup')) : value.after !== undefined))
    throw new LayerShapeError('The top level is outside the bounds of R6.61 and R6.62.');
  const malformed = { count: 0 };
  const cookies = value.cookies.flatMap(cookie => {
    if (isPlain(cookie) && boundedText(cookie.name, MAX_NAME) && boundedText(cookie.domain, MAX_DOMAIN) && !cookie.domain.startsWith('.')
      && ['firstParty', 'session', 'secure', 'httpOnly'].every(key => typeof cookie[key] === 'boolean') && (cookie.sameSite === null || SAME_SITE.includes(cookie.sameSite)))
      return [{ name: cookie.name, domain: cookie.domain, firstParty: cookie.firstParty, session: cookie.session, sameSite: cookie.sameSite, secure: cookie.secure, httpOnly: cookie.httpOnly }];
    malformed.count += 1;
    return [];
  });
  const record = { waitMs: value.waitMs, sweep: value.sweep, requests: groups(value.requests, malformed), requestsOmitted: value.requestsOmitted, lateRequests: value.lateRequests,
    cookies, cookiesOmitted: value.cookiesOmitted, action: value.action };
  if (value.action === 'clicked') Object.assign(record, { after: groups(value.after, malformed), afterOmitted: value.afterOmitted, navigated: value.navigated, popup: value.popup });
  record.malformed = malformed.count;
  return record;
}

const thirdParty = record => record.requests.filter(group => group.party === 'third');
const originsOf = list => [...new Set(list.map(group => group.origin))].sort();

// R6.63: one `warning` for each third-party origin and resource type of the window on run B. The message and the
// evidence hold only the origin and the type, so the fingerprint stays equal across runs and an allowlist entry can
// explain it. Two outcomes of one origin and type give one finding.
export function compareConsent(a, b) {
  const seen = new Set();
  const findings = [];
  for (const group of thirdParty(b)) {
    const key = `${group.origin}\u0000${group.resourceType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({ checkId: 'consent-requests', basis: 'absolute', severity: 'warning', message: `Before consent: ${/^[aeiou]/.test(group.resourceType) ? 'an' : 'a'} ${group.resourceType} request to ${group.origin}.`,
      evidence: { origin: group.origin, resourceType: group.resourceType } });
  }
  const oa = originsOf(a.requests), ob = originsOf(b.requests);
  const onlyA = oa.filter(origin => !ob.includes(origin)), onlyB = ob.filter(origin => !oa.includes(origin));
  const third = originsOf(thirdParty(b));
  return { changed: onlyA.length > 0 || onlyB.length > 0,
    detail: { origins: { onlyA: onlyA.slice(0, MAX_ORIGINS), onlyB: onlyB.slice(0, MAX_ORIGINS), onlyAOmitted: Math.max(0, onlyA.length - MAX_ORIGINS), onlyBOmitted: Math.max(0, onlyB.length - MAX_ORIGINS) } },
    findings, counts: { thirdParty: thirdParty(b).length, thirdPartyOrigins: third.slice(0, MAX_ORIGINS) } };
}

// The notes that R6.61 and R6.62 ask the answer of `query` to carry.
export function consentNotes(record) {
  const notes = ['A dropped third-party script cannot set its own cookies or load more scripts, so the list holds the first request of each chain only.'];
  if (record.sweep) notes.push('The lazy-image sweep scrolled the page inside the window. A consent manager that takes a scroll as consent can end its bar early.');
  if (record.action === 'not-found' && record.requests.some(group => group.party === 'third' && group.outcome === 'dropped' && group.resourceType === 'script'))
    notes.push('No cookie bar was found. The window has a dropped third-party script, and the bar may come from that script.');
  return notes;
}

// R6.64: the facts of both sides, each list bounded by --max-lines. A cut of a list of groups counts groups in
// `groupsOmitted` (`afterGroupsOmitted`); the writer's `requestsOmitted` and `afterOmitted` count requests.
export function answerConsent(a, b, origins, maxLines) {
  const side = record => ({ ...record, requests: record.requests.slice(0, maxLines), groupsOmitted: Math.max(0, record.requests.length - maxLines),
    cookies: record.cookies.slice(0, maxLines), cookiesOmitted: record.cookiesOmitted + Math.max(0, record.cookies.length - maxLines),
    ...(record.after ? { after: record.after.slice(0, maxLines), afterGroupsOmitted: Math.max(0, record.after.length - maxLines) } : {}), notes: consentNotes(record) });
  return { a: side(a), b: side(b), origins: compareConsent(a, b).detail.origins };
}

export const consentLayer = Object.freeze({
  kind: 'consent', version: CONSENT_VERSION, checks: Object.freeze(['consent-requests']),
  // R6.60, R6.61: `cookieBar` enters the settings hash of this artifact only.
  settings: config => ({ cookieBar: cookieBarSettings(config) }),
  read: readConsent, compare: compareConsent, answer: answerConsent,
  lists: answer => ['a', 'b'].flatMap(side => [{ owner: answer[side], key: 'requests', counter: 'groupsOmitted' }, { owner: answer[side], key: 'cookies', counter: 'cookiesOmitted' },
    { owner: answer[side], key: 'after', counter: 'afterGroupsOmitted' }]),
});
