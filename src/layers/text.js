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
// `chrome-extension`, ...) or a protocol-relative `//host...`. It runs to the next white space, quote, backtick or angle
// bracket: brackets and parentheses stay inside it, so a query string such as `?q=(x)&token=y` goes with the path. The
// origin is read from the authority by hand, so an invalid URL, an IPv6 host and user info are handled too: the user info
// goes, the host and the port stay, and the path, the query string, the fragment and any `;` parameter go. A `file:` URL
// keeps `file://` only. A part of a URL after a white space is text, not URL.
const URL_IN_TEXT = /(?<![A-Za-z0-9+.-])([A-Za-z][A-Za-z0-9+.-]*:)?\/\/[^\s"'<>`]*/g;
function reduceUrl(match, scheme = '') {
  // A protocol-relative reference needs a host after the slashes; `a // b` or `///` is text.
  if (!scheme && !/^\/\/[A-Za-z0-9[]/.test(match)) return match;
  const rest = match.slice(scheme.length + 2);
  const authority = rest.split(/[/?#\\;]/, 1)[0];
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  return `${scheme.toLowerCase()}//${host.toLowerCase()}`;
}
export function originsOnly(text) {
  return text.replace(URL_IN_TEXT, reduceUrl);
}

// The bounded text of a message: URLs reduced to their origin first, then control characters and the cut.
export function messageText(value, max) {
  if (typeof value !== 'string') return null;
  return cleanText(originsOnly(value), max);
}

// True for text that a reader accepts: a string of at most `max` characters without a control character.
export const boundedText = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(value);

// True for a stored origin: scheme, host and port only, at most 300 characters.
export const isOrigin = value => typeof value === 'string' && value.length <= 300 && originOf(value) === value;

export const isCount = (value, max = 1_000_000_000) => Number.isSafeInteger(value) && value >= 0 && value <= max;
export const isPlain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
