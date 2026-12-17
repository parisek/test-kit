// The `consent` log of one cell (R6.60 to R6.62). Pure: the capture passes plain values (a URL, a resource type, the
// decision of the request policy, a monotonic time) and this file keeps the bounded groups. No DOM, no file system (R4.4).
import { cleanText, originOf } from '../layers/text.js';
import { isLocalUrl } from '../capture/helpers.js';

export const CONSENT_VERSION = '1.0.0';
export const DEFAULT_WAIT_MS = 3000;
export const MAX_WAIT_MS = 10_000;
export const MAX_GROUPS = 200;
export const MAX_COOKIES = 200;
export const MAX_NAME = 200;
export const MAX_DOMAIN = 253;
export const AFTER_MS = 3000;
export const FIND_MS = 5000;
// R6.62 and section 6: the consent step has the rest of the window plus 8000 ms (the wait for the button and the window
// after the click), and it starts only when its limit plus 1000 ms of the cell deadline remain.
export const STEP_EXTRA_MS = 8000;
export const STEP_MARGIN_MS = 1000;
export const OUTCOMES = Object.freeze(['loaded', 'allowed', 'dropped']);
export const ACTIONS = Object.freeze(['none', 'clicked', 'not-found', 'failed']);
export const SAME_SITE = Object.freeze(['Strict', 'Lax', 'None']);

export const cookieBarSettings = config => ({ accept: config.cookieBar?.accept ?? null, waitMs: config.cookieBar?.waitMs ?? DEFAULT_WAIT_MS });

// R6.61: `party` is `first` for the own origin and, on a local side, for a local host (the test of R3.10).
export function partyOf(url, { origin, remote }) {
  const own = originOf(origin);
  if (originOf(url) === own) return 'first';
  return !remote && isLocalUrl(url) ? 'first' : 'third';
}

// `startedAt` is the monotonic time of the start of the navigation.
export function createConsentLog({ origin, remote, startedAt }) {
  return { origin, remote, startedAt, windowEnd: null, stage: 'before', before: new Map(), after: new Map(), lateRequests: 0, failure: null, popup: false, navigated: false };
}

// The load event: the window before consent ends `waitMs` later.
export function markLoaded(log, at, waitMs) { log.windowEnd = at + waitMs; }

function group(map, { url, resourceType, outcome, at }, log) {
  const origin = originOf(url);
  if (!origin) return;
  const type = cleanText(String(resourceType ?? 'other'), 40);
  const key = `${type}\u0000${origin}\u0000${outcome}`;
  const known = map.get(key);
  if (known) { known.count += 1; return; }
  map.set(key, { resourceType: type, origin, party: partyOf(url, log), outcome, count: 1, atMs: Math.max(0, Math.round(at - log.startedAt)) });
}

// One request that the route decided. The navigation of the cell is not a request of the window (R6.61).
export function recordConsentRequest(log, { url, resourceType, outcome, at }) {
  if (!OUTCOMES.includes(outcome)) return;
  if (log.stage === 'before' && log.windowEnd !== null && at > log.windowEnd) log.stage = 'late';
  if (log.stage === 'before') group(log.before, { url, resourceType, outcome, at }, log);
  else if (log.stage === 'late') log.lateRequests += 1;
  else if (log.stage === 'after') group(log.after, { url, resourceType, outcome, at }, log);
}

// R6.62: a write, a navigation to another origin or a failed click fails the consent artifact only. The first reason stays.
export function failConsent(log, reason) { log.failure ??= cleanText(String(reason), 300); }

const sorted = map => [...map.values()].sort((x, y) => x.atMs - y.atMs);
const bounded = (map, key, omitted) => {
  const list = sorted(map);
  const kept = list.slice(0, MAX_GROUPS);
  return { [key]: kept, [omitted]: list.slice(MAX_GROUPS).reduce((sum, item) => sum + item.count, 0) };
};

// R6.61: the cookies of the context at the end of the window. No value and no path.
export function consentCookies(cookies, origin) {
  let host = '';
  try { host = new URL(origin).hostname.toLowerCase(); } catch { /* No own host: nothing is first party. */ }
  const list = cookies.map(cookie => {
    const domain = cleanText(String(cookie?.domain ?? '').replace(/^\./, ''), MAX_DOMAIN).toLowerCase();
    return { name: cleanText(String(cookie?.name ?? ''), MAX_NAME), domain, firstParty: Boolean(host && domain && (host === domain || host.endsWith(`.${domain}`))),
      session: !(Number.isFinite(cookie?.expires) && cookie.expires > 0), sameSite: SAME_SITE.includes(cookie?.sameSite) ? cookie.sameSite : null,
      secure: cookie?.secure === true, httpOnly: cookie?.httpOnly === true };
  });
  return { cookies: list.slice(0, MAX_COOKIES), cookiesOmitted: Math.max(0, list.length - MAX_COOKIES) };
}

// The stored record. `action` is `none`, `clicked`, `not-found` or `failed`.
export function consentRecord(log, { waitMs, sweep, cookies, action }) {
  return {
    waitMs, sweep: sweep === true, ...bounded(log.before, 'requests', 'requestsOmitted'), lateRequests: log.lateRequests,
    ...consentCookies(cookies, log.origin), action,
    ...(action === 'clicked' ? bounded(log.after, 'after', 'afterOmitted') : {}),
    ...(action === 'clicked' ? { navigated: log.navigated, popup: log.popup } : {}),
  };
}
