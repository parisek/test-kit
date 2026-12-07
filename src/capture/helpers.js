import { NETWORK_GLOBALS } from '../design/claude-design-refs.js';

export function isLocalUrl(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
  const host = url.hostname;
  return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]'
    || /^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(host) || host.endsWith('.ddev.site');
}

export function createRunId(date, pid, sha) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime()) || !Number.isInteger(pid) || pid < 1 || !/^[a-f0-9]{7,40}$/.test(sha)) throw new Error('Invalid run identity');
  return `${date.toISOString().replace(/[:.]/g, '-')}-${pid}-${sha}`;
}

export function assertImageBounds(width, height, deviceScaleFactor = 1) {
  if (![width, height, deviceScaleFactor].every(value => Number.isFinite(value) && value > 0)
    || height > 30000 || Math.ceil(width * deviceScaleFactor) * Math.ceil(height * deviceScaleFactor) > 40_000_000) {
    throw new Error('Screenshot exceeds the height or pixel limit');
  }
}

export function targetPath(target, side) {
  return target.paths && Object.hasOwn(target.paths, side) ? target.paths[side] : target.path;
}

export function ddevMatchesOrigin(description, origin) {
  const raw = description?.raw;
  if (!raw || typeof raw !== 'object') return false;
  const expected = new URL(origin).hostname;
  return ['primary_url', 'httpurl', 'httpsurl'].some(key => {
    try { return typeof raw[key] === 'string' && new URL(raw[key]).hostname === expected; }
    catch { return false; }
  });
}

// Return null when DDEV reports the project as running.
// Return a message for any other status. A stopped project still describes
// its URLs, but the router answers 404 on every page.
export function ddevStatusProblem(description) {
  const status = description?.raw?.status;
  if (status === 'running') return null;
  const shown = typeof status === 'string' && /^[\w .-]{1,40}$/.test(status) ? ` (status: ${status})` : '';
  return `The DDEV project is not running${shown}. Run ddev start.`;
}

export function isOwnOrigin(value, origin) {
  let url;
  try { url = new URL(value); } catch { return false; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
  return url.origin === origin;
}

// Decide what a capture does with one request.
// allow: let it through. block: fail the capture. drop: abort it, keep the capture.
// A local side allows local GET and HEAD and blocks the rest (R3.10: `thirdParty: "drop"` drops a frame or
// subresource of another origin).
// A remote side blocks every method except GET and HEAD, to any origin: an
// attempted write is a finding, not noise. It allows GET and HEAD to its own
// origin and drops a GET or HEAD to another origin (a frame or a subresource).
// A top-level navigation to another origin fails the capture.
// R3.5: a remote side with `challenge: 'cloudflare'` also allows a POST that is not a
// navigation (fetch, XHR, beacon) to the challenge path of its own origin.
// R3.10: a side with `thirdParty` set to "drop" drops, and with "block" blocks, a GET or HEAD frame or
// subresource of another origin. Unset keeps the default of the side. A top-level navigation and every
// non-read method still block.
// R3.9: a side (local or remote) with `allowOrigins` also allows a GET or HEAD subresource of a
// named origin, when the resource type is in the list of that origin. A navigation never qualifies.
export function requestPolicy({ url, method, topLevel, navigation = topLevel, resourceType, origin, remote, challenge, allowOrigins, thirdParty }) {
  const read = ['GET', 'HEAD'].includes(method);
  // R3.10: the mode for a GET or HEAD frame or subresource of another origin. A local side blocks it
  // unless `thirdParty` is "drop". A remote side drops it unless `thirdParty` is "block".
  const drop = thirdParty === 'drop' || (remote && thirdParty !== 'block');
  const other = topLevel || !drop ? 'block' : 'drop';
  if (!remote) {
    if (!read) return 'block';
    return isLocalUrl(url) || (!navigation && isAllowedOriginRequest({ url, resourceType, allowOrigins })) ? 'allow' : other;
  }
  if (!read) return challenge === 'cloudflare' && isChallengeRequest({ url, method, navigation, origin }) ? 'allow' : 'block';
  if (isOwnOrigin(url, origin)) return 'allow';
  if (!navigation && isAllowedOriginRequest({ url, resourceType, allowOrigins })) return 'allow';
  return other;
}

// R3.8: the one entry of the request handler. It decides with requestPolicy and counts an
// aborted request that keeps the capture ('drop') in the log, so the two cannot drift apart.
export function decideRequest(log, args) {
  const decision = requestPolicy(args);
  if (decision === 'drop') recordDropped(log, { url: args.url, resourceType: args.resourceType });
  return decision;
}

// R3.9: the origin must match exactly: HTTPS, no credentials, same scheme, host and port.
// The resource type must be in the list of that entry. The list holds `stylesheet` and `font` only.
export const ALLOW_ORIGIN_TYPES = Object.freeze(['stylesheet', 'font']);
export function isAllowedOriginRequest({ url, resourceType, allowOrigins }) {
  if (!Array.isArray(allowOrigins) || typeof resourceType !== 'string' || !ALLOW_ORIGIN_TYPES.includes(resourceType)) return false;
  return allowOrigins.some(entry => entry && typeof entry.origin === 'string' && entry.origin.startsWith('https://')
    && Array.isArray(entry.types) && entry.types.includes(resourceType) && isOwnOrigin(url, entry.origin));
}

// R3.9: a redirect of a subresource may lead to an allowed origin, for the same resource type.
// A redirect of a navigation never does.
export function redirectToAllowedOrigin({ url, navigation, resourceType, allowOrigins }) {
  return !navigation && isAllowedOriginRequest({ url, resourceType, allowOrigins });
}

// R3.9: a redirect that starts at an allowed origin must end at an allowed origin for the same
// type. The own origin does not qualify: an origin that is not on the list fails the capture.
// Any other redirect keeps the rule of its side: the permitted URL, or an allowed origin.
export function redirectPermitted({ from, to, ownTarget, navigation, resourceType, allowOrigins }) {
  const target = redirectToAllowedOrigin({ url: to, navigation, resourceType, allowOrigins });
  if (!navigation && isAllowedOriginRequest({ url: from, resourceType, allowOrigins })) return target;
  return ownTarget || target;
}

// R3.7: name the first request the capture blocks, so a person can find the cause.
// Origin, method, resource type and kind only: no path, query string or fragment.
// The values come from the page, so the helper strips control characters and bounds each part.
// A subresource or a frame is not a navigation, and the text says which one it was.
function clean(value, max) {
  return String(value ?? '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, max);
}
export function describeBlockedRequest({ url, method, resourceType, topLevel, navigation = topLevel, redirect = false, failure = null }) {
  let origin = 'unknown origin';
  try {
    const parsed = new URL(url);
    if (parsed.origin !== 'null') origin = parsed.origin;
    else if (parsed.protocol) origin = parsed.protocol;
  } catch { /* An unparsable URL stays unknown. */ }
  const kind = navigation ? (topLevel ? 'top-level navigation' : 'frame navigation') : 'subresource';
  return {
    origin: clean(origin, 100) || 'unknown origin',
    method: clean(method, 10).toUpperCase() || 'unknown',
    resourceType: clean(resourceType, 20) || 'unknown',
    kind, redirect: redirect === true, ...(failure ? { failure: clean(failure, 20) } : {}),
  };
}

// R13.13, #348: with --ddev the side origin is the direct port of the web container. A site
// that redirects to its canonical URL leaves that origin, and the next hop can reach another
// server, for example the DDEV router on port 80. Returns the target origin of a top-level
// redirect that leaves the side origin, else null.
export function redirectLeavesOrigin({ from, location, origin }) {
  let target;
  try { target = new URL(location, from); } catch { return null; }
  if (!/^https?:$/.test(target.protocol)) return null;
  return target.origin === new URL(origin).origin ? null : target.origin;
}

export function originBoundMessage(target) {
  return `The page redirects from the DDEV origin to ${clean(target, 100) || 'another origin'}. --ddev captures the direct port of the web container, so the redirect leaves it. Capture without --ddev.`;
}

export function blockedRequestMessage(blocked) {
  const base = 'A request leaves the local environment or submits data.';
  if (!blocked) return base;
  const { origin, method, resourceType, kind, redirect, failure } = blocked;
  // R3.9: a request to an allowed origin failed. The text names the origin, the type and the class of the error.
  if (failure) return `A request to an allowed origin (allowOrigins) failed (${failure}): ${origin}, ${resourceType}.`;
  return `${base} First blocked request: ${method} ${origin}, ${resourceType}, ${kind}${redirect ? ', redirect target' : ''}.`;
}

// The challenge path of Cloudflare JavaScript detection. Plain path characters only: no
// percent escape, so no encoded separator can reach another route after decoding.
const CLOUDFLARE_CHALLENGE = /^\/cdn-cgi\/challenge-platform\/[A-Za-z0-9._~:+=-]+(?:\/[A-Za-z0-9._~:+=-]+)*$/;
function isChallengeRequest({ url, method, navigation, origin }) {
  if (method !== 'POST' || navigation || !isOwnOrigin(url, origin)) return false;
  return CLOUDFLARE_CHALLENGE.test(new URL(url).pathname);
}

// R3.6: a sign that the edge in front of a remote side challenges or limits the capture.
// Cloudflare marks a challenge with `cf-mitigated`. A 403 or 429 on the page itself is a
// firewall block or a rate limit. More requests could turn it into a longer ban.
export function edgeStop({ status, headers, main }) {
  if (headers && Object.hasOwn(headers, 'cf-mitigated')) return `cf-mitigated: ${String(headers['cf-mitigated']).slice(0, 40)}`;
  if (main && (status === 403 || status === 429)) return `HTTP ${status}`;
  return null;
}

// R3.4: a remote side may name itself. Like the certificate option, the User-Agent stays out of
// the settings hash, and run.settings records it. Without the key, Playwright sends its default.
export function userAgentOption(side) {
  return side.remote === true && Object.hasOwn(side, 'userAgent') ? { userAgent: side.userAgent } : {};
}

// R3.8: count the requests a remote side aborts, per resource type and origin.
// The record keeps no path, query string or fragment. The page supplies the values,
// so the helpers strip control characters and bound each part and the list.
export const DROPPED_LIMIT = 50;
export function createDroppedLog() { return { counts: new Map(), omitted: 0 }; }
export function recordDropped(log, { url, resourceType }) {
  // Only an http(s) origin is a record. The reader drops the rest (data:, blob:), so they must not use a slot.
  let protocol = '';
  try { protocol = new URL(url).protocol; } catch { /* An unparsable URL is no record. */ }
  if (protocol !== 'http:' && protocol !== 'https:') return;
  const { origin, resourceType: type } = describeBlockedRequest({ url, method: 'GET', resourceType });
  const key = `${type}\n${origin}`;
  if (log.counts.has(key)) log.counts.set(key, log.counts.get(key) + 1);
  else if (log.counts.size < DROPPED_LIMIT) log.counts.set(key, 1);
  else log.omitted += 1;
}
// Return the fields to spread into a capture result. An empty log adds nothing.
export function droppedFields(log) {
  if (!log.counts.size && !log.omitted) return {};
  const dropped = [...log.counts].map(([key, count]) => {
    const [resourceType, origin] = key.split('\n');
    return { resourceType, origin, count };
  }).sort((a, b) => a.resourceType.localeCompare(b.resourceType) || a.origin.localeCompare(b.origin));
  return { dropped, ...(log.omitted ? { droppedOmitted: log.omitted } : {}) };
}

// R3.9: any failed fetch of an allowed origin fails the capture, so no page renders in a fallback font
// without a warning. The pattern only labels the message: it never decides whether the capture fails.
export function isCertificateError(error) {
  return /certificate|self[- ]signed|CERT_|unable to verify/i.test(String(error?.message ?? error));
}
export function allowedOriginFailure({ url, method, resourceType, allowOrigins, error }) {
  if (!isAllowedOriginRequest({ url, resourceType, allowOrigins })) return null;
  return describeBlockedRequest({ url, method, resourceType, topLevel: false, navigation: false, failure: isCertificateError(error) ? 'certificate' : 'request failed' });
}

// R3.9: an HTTP error answer of an allowed origin (below 200 or 400 and above) also fails the capture.
// A 2xx and a 3xx answer pass: a redirect keeps the rule of its own (redirectPermitted).
// R3.13: capture follows a redirect to an allowed origin in Node, and the browser gets the final answer under the first
// URL of the chain. A relative reference in that stylesheet then resolves against that first URL, so a font of the
// allowed origin goes missing in silence. Such a stylesheet fails the capture instead (R3.9). The check fails closed:
// - CSS escapes are decoded first, so `\75 rl(` is `url(`;
// - a reference is absolute only with a scheme (`https:`, `data:`) or as a fragment (`#id`); `//host` counts as
//   relative, because the browser gives it the scheme of the first URL;
// - each `url(`, each `@import` (also without white space: `@import"x.css"`) and each bare string in `image-set(`
//   must be absolute; an empty `url()` passes;
// - the check runs twice, on the text with its comments removed and on the text as it is, so a comment cannot hide a
//   reference and a `/*` in a string cannot hide one either. A comment between the parts may then fail a good
//   stylesheet: that fails closed;
// - an `image-set(` with no `;` or `}` in the next 4096 characters fails closed too, so the check stays linear.
const CSS_ABSOLUTE = String.raw`(?:[a-z][a-z0-9+.-]*:|#)`;
const CSS_URL_OK = new RegExp(String.raw`\s*(?:\)|(["'])\s*(?:${CSS_ABSOLUTE}|\1)|${CSS_ABSOLUTE})`, 'iy');
const CSS_IMPORT_OK = new RegExp(String.raw`\s*(?:url\(|["']\s*${CSS_ABSOLUTE})`, 'iy');
const CSS_STRING_OK = new RegExp(String.raw`^\s*${CSS_ABSOLUTE}`, 'i');
const IMAGE_SET_SPAN = 4096;
function decodeCssEscapes(text) {
  return text.replace(/\\(?:([0-9a-f]{1,6})[ \t\n\r\f]?|\r\n|[\n\r\f]|([\s\S]))/gi, (_, hex, other) => {
    if (hex) { const code = parseInt(hex, 16); return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '�'; }
    return other ?? '';
  });
}
function followedBy(css, pattern, sticky) {
  for (const match of css.matchAll(pattern)) {
    sticky.lastIndex = match.index + match[0].length;
    if (!sticky.test(css)) return false;
  }
  return true;
}
function imageSetsAbsolute(css) {
  for (const match of css.matchAll(/image-set\(/gi)) {
    const from = match.index + match[0].length;
    const window = css.slice(from, from + IMAGE_SET_SPAN);
    const stop = window.search(/[;}]/);
    if (stop < 0) return false;
    for (const string of window.slice(0, stop).matchAll(/(url\(\s*)?(["'])([^"']*)\2/gi)) if (!string[1] && !CSS_STRING_OK.test(string[3])) return false;
  }
  return true;
}
function cssAbsolute(css) {
  return followedBy(css, /url\(/gi, CSS_URL_OK) && followedBy(css, /@import/gi, CSS_IMPORT_OK) && imageSetsAbsolute(css);
}
export function hasRelativeCssReference(text) {
  if (typeof text !== 'string') return false;
  const css = decodeCssEscapes(text);
  return !cssAbsolute(css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ')) || !cssAbsolute(css);
}

export function allowedOriginStatusFailure({ url, method, resourceType, allowOrigins, status }) {
  if (!isAllowedOriginRequest({ url, resourceType, allowOrigins })) return null;
  if (!Number.isInteger(status) || (status >= 200 && status < 400)) return null;
  return describeBlockedRequest({ url, method, resourceType, topLevel: false, navigation: false, failure: `HTTP ${status}` });
}

// R3.13: the globals a capture removes from every frame before a page script runs. These channels do not pass the
// context route: WebRTC, WebTransport and WebSocketStream (the `claude-design` list), and `fetchLater` and
// `SharedWorker`, which a page could aim at a host the proxy bypasses (measured 2026-12-06: a shared-worker POST to
// the own origin of a remote side arrived). A dedicated worker stays: its HTTP requests pass the route. Each name becomes `undefined`, not writable and
// not configurable. It is a string, so this file stays free of DOM code.
export const CAPTURE_REMOVED_GLOBALS = Object.freeze([...NETWORK_GLOBALS, 'fetchLater', 'SharedWorker']);
export const CAPTURE_GLOBALS_SCRIPT = `(() => {
  for (const name of ${JSON.stringify(CAPTURE_REMOVED_GLOBALS)}) {
    try { Object.defineProperty(globalThis, name, { value: undefined, writable: false, configurable: false, enumerable: false }); } catch {}
  }
})();`;

// R3.13, #423: the Chromium switches of a capture. Every request that the context route allows goes out through
// `route.fetch` in Node and returns through `route.fulfill`, so the browser needs no connection for it. One exception:
// Playwright routes only the first URL of a redirect, so the browser follows a permitted redirect itself (measured
// 2026-12-06, Playwright 1.65: the route saw `/a` only and the browser asked the network for `/b`). The proxy closes
// every connection at once. The bypass list names the own hosts that a redirect may reach (R3.3, R3.10): on a local
// side the loopback and DDEV hosts, on a remote side its own origin. An `allowOrigins` origin is a third party: it is
// not on the list, and capture follows a redirect to it in Node with the checks of R3.9 (see the route handler).
// `<-loopback>` removes the implicit loopback bypass of Chromium, so only these entries skip the proxy. A channel that
// the route does not see (a shared worker, a worker WebSocket, a speculation-rules prefetch, `fetchLater`,
// `WebSocketStream`, WebRTC TURN over TCP, WebTransport) reaches no other host. A host name outside the list never
// resolves, and WebRTC uses no direct UDP. The port comes from the caller's own proxy.
const LOCAL_BYPASS = Object.freeze(['localhost', '*.localhost', '127.0.0.1/8', '[::1]', '*.ddev.site']);
// The host resolver rules match a host as text, so an IP literal needs its own EXCLUDE too: `MAP *` maps
// `127.0.0.2` as well (measured 2026-12-06: a redirect on a `127.0.0.2` side failed until `EXCLUDE 127.0.0.2`).
const LOCAL_NAMES = Object.freeze(['localhost', '*.localhost', '*.ddev.site', '127.*', '[::1]', '::1']);
const SAFE_ORIGIN = /^https?:\/\/(?:[a-z0-9._-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?$/;
const DEFAULT_PORT = Object.freeze({ 'http:': '80', 'https:': '443' });
export function captureChromiumArgs(proxyPort, side) {
  if (!Number.isSafeInteger(proxyPort) || proxyPort < 1 || proxyPort > 65535) throw new Error('A browser port must be a TCP port number.');
  const origins = [...(side?.remote === true ? [side.origin] : [])].map(value => {
    let url = null;
    try { url = new URL(value); } catch { /* Refused below. */ }
    // A bypass switch takes only a plain origin. The configuration already checks each value, so this is a second guard.
    if (!url || !SAFE_ORIGIN.test(url.origin)) throw new Error('A side origin is not a plain HTTP origin. Capture cannot guard it.');
    return url;
  });
  // A bypass entry without a port matches every port of the host, so each entry names its port, the default one too.
  const bypass = [...(side?.remote === true ? [] : LOCAL_BYPASS), ...origins.map(url => `${url.protocol}//${url.hostname}:${url.port || DEFAULT_PORT[url.protocol]}`)];
  // An IPv6 literal goes in with and without its brackets, as the local list does for the loopback address.
  const names = [...(side?.remote === true ? [] : LOCAL_NAMES), ...origins.flatMap(url => url.hostname.startsWith('[') ? [url.hostname, url.hostname.slice(1, -1)] : [url.hostname])];
  return [`--host-resolver-rules=${['MAP * ~NOTFOUND', 'EXCLUDE 127.0.0.1', ...[...new Set(names)].map(name => `EXCLUDE ${name}`)].join(', ')}`,
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    `--proxy-server=http://127.0.0.1:${proxyPort}`, `--proxy-bypass-list=${['<-loopback>', ...new Set(bypass)].join(';')}`];
}
