// Pure text rules for the capture artifacts of 1.9 (section 6, "New layers"). No DOM, no file system (R4.4).
// Text from the page or the server is untrusted: C0 and C1 control characters become spaces, and each value is cut to
// its bound. No value keeps a URL path, a query string or a fragment, apart from those that a requirement names (R12.4).

// C0 (U+0000 to U+001F), DEL and C1 (U+0080 to U+009F).
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

// One line of untrusted text: every control character, a line break included, becomes a space. Then the cut.
export function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  return value.replace(CONTROL, ' ').slice(0, max);
}

// The origin of a URL: scheme, host and port, at most `max` characters. Anything else (a data: URL, a relative or bad
// URL, an opaque origin) gives null.
export function originOf(value, max = 300) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value);
    if (!/^(https?|wss?):$/.test(url.protocol) || url.origin === 'null') return null;
    return url.origin.length <= max ? url.origin : null;
  } catch { return null; }
}

// Every URL in a text, reduced to its origin (R6.65). A URL is `<scheme>://...` with any scheme (`http`, `file`,
// `chrome-extension`, ...), the escaped forms `<scheme>:\/\/...` (JSON) and `<scheme>:\\...`, or a protocol-relative
// `//host...`. It runs to the next white space, double quote or angle bracket. A single quote and a backtick do not end
// it: a URL path can hold them, and Chromium puts URLs in single quotes. Brackets and parentheses stay inside it, so a
// query string such as `?q=(x)&token=y` goes with the path. The origin is read from the authority by hand, so an
// invalid URL, an IPv6 host and user info are handled too: the authority ends at `/`, `?`, `#` or `\`; the user info up
// to the last `@` goes; then the host ends at `;`, a quote or a backtick, and a port that is not digits goes. The host
// and the port stay; the path, the query string, the fragment and any `;` parameter go. A `file:` URL keeps `file://`
// only. A part of a URL after a white space is text, not URL.
// A protocol-relative reference needs a host start after the slashes (`a // b` and `///` are text), so the scan goes on.
const URL_IN_TEXT = /(?<![A-Za-z0-9+.-])(?:([A-Za-z][A-Za-z0-9+.-]*:)(\/\/|\\\/\\\/|\\\\)|\/\/(?=[A-Za-z0-9[]))[^\s"<>]*/g;
function reduceUrl(match, scheme = '', separator = '//') {
  const rest = match.slice(scheme.length + separator.length);
  const authority = rest.split(/[/?#\\]/, 1)[0];
  const host = authority.slice(authority.lastIndexOf('@') + 1).split(/[;'`]/, 1)[0];
  const [, name, port = ''] = /^(\[[^\]]*\]?|[^:]*)(.*)$/.exec(host);
  return `${scheme.toLowerCase()}//${(/^(:\d*)?$/.test(port) ? name + port : name).toLowerCase()}`;
}
// A URL with an opaque origin (`data:`, `blob:`, `javascript:`, `about:`, `mailto:`, `tel:`, `filesystem:`) has no
// host to keep: it is reduced to its scheme, also its payload and any `?` or `#` part. It runs to the next white space,
// double quote or angle bracket, like any other URL; a quote right after the colon ends it, so the closing quote of a
// quoted URL stays. A `blob:` URL goes whole, its inner origin included.
const OPAQUE_URL = /(?<![A-Za-z0-9+.-])(data|blob|javascript|about|mailto|tel|filesystem):(?:[^\s"<>'`][^\s"<>]*)?/gi;
// The payload of a quoted opaque URL can hold white space and quotes (an SVG `data:` image). Chromium writes such a URL
// in single quotes and goes on with ` violates` in its CSP message. So a quoted opaque URL runs to its quote before
// ` violates`, or else to the end of the text; the text after it is lost, but no payload stays.
const QUOTED_OPAQUE = /(['"`])(data|blob|javascript|about|mailto|tel|filesystem):[\s\S]*?(?:(\1)(?=\s+violates\b)|$)/gi;
// An unquoted `data:` or `javascript:` URL with a payload runs to the end of the text, because its payload can hold
// white space (Chromium: "Not allowed to navigate top frame to data URL: data:<p>a b</p>"). `data: 5 rows` is text.
const OPEN_PAYLOAD = /(?<![A-Za-z0-9+.-])(data|javascript):[^\s"'`][\s\S]*$/i;
export function originsOnly(text) {
  return text.replace(QUOTED_OPAQUE, (match, quote, scheme, close = '') => `${quote}${scheme.toLowerCase()}:${close}`)
    .replace(OPEN_PAYLOAD, (match, scheme) => `${scheme.toLowerCase()}:`)
    .replace(OPAQUE_URL, (match, scheme) => `${scheme.toLowerCase()}:`).replace(URL_IN_TEXT, reduceUrl);
}

// The bounded text of a message: URLs reduced to their origin first, then control characters and the cut.
// The cut can end a text inside ` violates` after a quoted opaque URL, so the rules run once more on the cut text: a
// reader then reads the same text again.
export function messageText(value, max) {
  if (typeof value !== 'string') return null;
  return originsOnly(cleanText(originsOnly(value), max));
}

// True for text that a reader accepts: a string of at most `max` characters without a control character.
export const boundedText = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(value);

// True for a stored origin: scheme, host and port only, at most 300 characters.
export const isOrigin = value => typeof value === 'string' && value.length <= 300 && originOf(value) === value;

export const isCount = (value, max = 1_000_000_000) => Number.isSafeInteger(value) && value >= 0 && value <= max;
export const isPlain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
