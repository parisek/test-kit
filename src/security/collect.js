// The `security` record of one cell (R6.68). Pure: the capture passes plain values that it read from the navigation
// response, the browser context and the settled DOM. No DOM, no file system (R4.4).
import { cleanText, originOf } from '../layers/text.js';

export const SECURITY_VERSION = '1.0.0';
export const HEADERS = Object.freeze(['strict-transport-security', 'content-security-policy', 'content-security-policy-report-only',
  'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy']);
export const MAX_VALUE = 2000;
export const MAX_COOKIES = 100;
export const MAX_NAME = 200;
export const MAX_DOMAIN = 253;
export const MAX_MIXED = 50;
export const SAME_SITE = Object.freeze(['Strict', 'Lax', 'None']);
// The subresource attributes of the settled DOM that R6.68 reads, as `tag attribute`.
export const MIXED_ATTRIBUTES = Object.freeze({ img: 'src', script: 'src', iframe: 'src', video: 'src', audio: 'src', source: 'src', embed: 'src', link: 'href', object: 'data' });
// A request of the cell is grouped under this element name.
export const REQUEST_ELEMENT = 'request';

const value = text => typeof text === 'string' ? cleanText(text, MAX_VALUE) : null;

// `headers`: the lowercase headers of the navigation response. `cookies`: the list of `context.cookies()`, or null when
// it could not be read. `dom`: { metaCsp, urls: [{ element, url }] }. `requests`: the URLs of the cell requests.
export function securityRecord({ url, headers, cookies, dom, requests }) {
  let https = false;
  try { https = new URL(url).protocol === 'https:'; } catch { /* An unreadable URL is not https. */ }
  const header = Object.fromEntries(HEADERS.map(name => [name, value(headers?.[name])]));
  let cookieList = null;
  let cookiesOmitted = 0;
  if (Array.isArray(cookies)) {
    cookieList = cookies.slice(0, MAX_COOKIES).map(cookie => ({ name: cleanText(String(cookie?.name ?? ''), MAX_NAME), domain: cleanText(String(cookie?.domain ?? ''), MAX_DOMAIN),
      secure: cookie?.secure === true, httpOnly: cookie?.httpOnly === true, sameSite: SAME_SITE.includes(cookie?.sameSite) ? cookie.sameSite : null }));
    cookiesOmitted = Math.max(0, cookies.length - MAX_COOKIES);
  }
  // Mixed content exists only on a page served over https (R6.68).
  const groups = new Map();
  const add = (element, href) => {
    let parsed;
    try { parsed = new URL(href); } catch { return; }
    if (parsed.protocol !== 'http:') return;
    const origin = originOf(href);
    if (!origin) return;
    const key = `${element}\u0000${origin}`;
    const known = groups.get(key);
    if (known) known.count += 1; else groups.set(key, { element, origin, count: 1 });
  };
  if (https) {
    for (const item of dom?.urls ?? []) if (Object.hasOwn(MIXED_ATTRIBUTES, item?.element) && typeof item.url === 'string') add(item.element, item.url);
    for (const href of requests ?? []) if (typeof href === 'string') add(REQUEST_ELEMENT, href);
  }
  const mixed = [...groups.values()];
  return { https, headers: header, metaCsp: value(dom?.metaCsp), cookies: cookieList, cookiesOmitted,
    mixed: mixed.slice(0, MAX_MIXED), mixedOmitted: Math.max(0, mixed.length - MAX_MIXED) };
}

// R6.61: a cookie is first party when the host of the own origin equals its domain or ends with `.` and the domain.
export function firstParty(domain, origin) {
  let host;
  try { host = new URL(origin).hostname.toLowerCase(); } catch { return false; }
  const bare = String(domain).replace(/^\./, '').toLowerCase();
  return Boolean(bare) && (host === bare || host.endsWith(`.${bare}`));
}
