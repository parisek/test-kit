// The `console` artifact in a report (R6.65 to R6.67): the reader of a stored record, the two checks, the answer of
// `query` and the count of `summary`. Pure: no DOM, no file system (R4.4).
import { CONSOLE_VERSION, ITEM_KINDS, ERROR_KINDS, MAX_ITEMS, MAX_TEXT } from './collect.js';
import { boundedText, isOrigin, isCount, isPlain, LayerShapeError } from '../layers/shape.js';
import { originsOnly } from '../layers/text.js';

const isError = item => ERROR_KINDS.includes(item.kind);

// R6.67: the reader refuses the whole file when the top level is outside its bounds. A malformed item is left out and
// counted in `itemsOmitted`.
export function readConsole(value) {
  if (!isPlain(value) || !Array.isArray(value.items) || value.items.length > MAX_ITEMS || !isCount(value.itemsOmitted) || !isCount(value.policyOmitted))
    throw new LayerShapeError('The top level is outside the bounds of R6.65.');
  const items = [];
  const seen = new Set();
  let malformed = 0;
  for (const item of value.items) {
    // Equal kind and text are one item (R6.65), so a second item with them is malformed.
    const key = isPlain(item) ? `${item.kind}\u0000${item.text}` : null;
    if (isPlain(item) && ITEM_KINDS.includes(item.kind) && boundedText(item.text, MAX_TEXT) && (item.source === null || isOrigin(item.source))
      && isCount(item.count) && item.count >= 1 && !seen.has(key)
      // Every URL in a text is reduced to its origin (R6.65), so a stored text with a path or a query string is malformed.
      && originsOnly(item.text) === item.text) { seen.add(key); items.push({ kind: item.kind, text: item.text, source: item.source, count: item.count }); }
    else malformed += 1;
  }
  return { items, itemsOmitted: value.itemsOmitted + malformed, policyOmitted: value.policyOmitted };
}

// R6.66: for the match of `console-change` the own origin of each side reads as `<own>`, so a local and a remote side compare.
// The origin matches only as a whole: the next character may not continue a host or a port. A default port in the text
// (`:443`) is read as the origin without it.
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const own = (text, origin) => {
  if (typeof origin !== 'string' || !origin) return text;
  const port = origin.startsWith('https:') ? '(?::443)?' : origin.startsWith('http:') ? '(?::80)?' : '';
  return text.replace(new RegExp(`${escape(origin)}${port}(?![A-Za-z0-9.:-])`, 'gi'), '<own>');
};
const key = (item, origin) => `${item.kind}\u0000${own(item.text, origin)}`;
const evidence = item => ({ kind: item.kind, text: item.text, source: item.source });
const message = (prefix, item) => `${prefix} ${item.kind}: ${item.text || '(no text)'}`;

// `origins` holds the own origin of side A and side B. Returns the findings of both checks and the comparison detail.
export function compareConsole(a, b, origins) {
  const seenA = new Set(a.items.map(item => key(item, origins.a)));
  const seenB = new Set(b.items.map(item => key(item, origins.b)));
  const added = b.items.filter(item => isError(item) && !seenA.has(key(item, origins.b)));
  const gone = a.items.filter(item => isError(item) && !seenB.has(key(item, origins.a)));
  const findings = [
    // The message and the evidence hold the kind and the text, never the count, so the fingerprint stays equal across runs (R9.12).
    ...b.items.filter(isError).map(item => ({ checkId: 'console-errors', basis: 'absolute', severity: 'warning', message: message('Console', item), evidence: evidence(item) })),
    ...added.map(item => ({ checkId: 'console-change', basis: 'relative', severity: 'warning', message: message('New console', item), evidence: evidence(item) })),
  ];
  const changed = seenA.size !== seenB.size || [...seenA].some(item => !seenB.has(item));
  return { changed, detail: { added: added.map(evidence), gone: gone.map(evidence) }, findings, counts: { errors: b.items.filter(isError).length } };
}

// R6.67: `query --artifact console`: the items of both sides and the new errors, each list bounded by --max-lines.
export function answerConsole(a, b, origins, maxLines) {
  const side = record => ({ items: record.items.slice(0, maxLines), itemsOmitted: record.itemsOmitted + Math.max(0, record.items.length - maxLines), policyOmitted: record.policyOmitted });
  const { detail } = compareConsole(a, b, origins);
  return { a: side(a), b: side(b), added: detail.added.slice(0, maxLines), addedOmitted: Math.max(0, detail.added.length - maxLines) };
}

export const consoleLayer = Object.freeze({
  kind: 'console', version: CONSOLE_VERSION, checks: Object.freeze(['console-errors', 'console-change']),
  settings: () => ({}),
  read: readConsole, compare: compareConsole, answer: answerConsole,
  // The lists of the answer, for the byte bound of R11.2.
  lists: answer => [{ owner: answer.a, key: 'items', counter: 'itemsOmitted' }, { owner: answer.b, key: 'items', counter: 'itemsOmitted' }, { owner: answer, key: 'added', counter: 'addedOmitted' }],
});
