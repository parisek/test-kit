// The console log of one cell (R6.65). Pure: the capture passes plain values from the browser events, and this file
// keeps the bounded items. No DOM, no file system (R4.4).
import { cleanText, messageText, originOf, originsOnly } from '../layers/text.js';

export const CONSOLE_VERSION = '1.0.0';
export const MAX_ITEMS = 100;
export const MAX_TEXT = 500;
export const ITEM_KINDS = Object.freeze(['error', 'warning', 'pageerror', 'requestfailed']);
// The kinds that give a finding (R6.66). A warning is a fact.
export const ERROR_KINDS = Object.freeze(['error', 'pageerror', 'requestfailed']);
// The distinct items and the aborted URLs that the log tracks. Beyond these bounds each further item counts as omitted.
const MAX_DISTINCT = 10_000;
const MAX_ABORTED = 10_000;
// Chromium reports a request that a route aborts with `blockedbyclient` as `net::ERR_BLOCKED_BY_CLIENT`, with a suffix
// such as `.Inspector` (measured in Chromium 159, Playwright 1.65, 2026-12-16).
const BLOCKED = 'net::ERR_BLOCKED_BY_CLIENT';

export function createConsoleLog() {
  return { items: new Map(), sequence: 0, overflow: 0, pending: [], aborted: new Set(), policyOmitted: 0 };
}

function add(log, { kind, text, source }, sequence = log.sequence++) {
  const key = `${kind}\u0000${text}`;
  const known = log.items.get(key);
  if (known) { known.count += 1; known.sequence = Math.min(known.sequence, sequence); return; }
  if (log.items.size >= MAX_DISTINCT) { log.overflow += 1; return; }
  log.items.set(key, { kind, text, source, count: 1, sequence });
}

// A console message of type `error` or `warning`. `url` is `message.location().url`.
export function recordConsoleMessage(log, { type, text, url }) {
  if (type !== 'error' && type !== 'warning') return;
  const item = { kind: type, text: messageText(text, MAX_TEXT) ?? '', source: originOf(url) };
  // R6.65: the browser also reports a request that the policy aborted as a console message. It is left out when its
  // location is an aborted request. The aborted list is known only at the end, so the message waits.
  if (typeof text === 'string' && text.includes(BLOCKED) && typeof url === 'string' && log.pending.length < MAX_DISTINCT) {
    log.pending.push({ item, url, sequence: log.sequence++ });
    return;
  }
  add(log, item);
}

// The line start of a stack frame. Only spaces and tabs: `\s` also matches a line end, and a message of blank lines then
// takes quadratic time (#676).
const FRAME = /^[ \t]+at\s/m;

// An uncaught page error. The source is the origin of the first URL of the stack.
// V8 starts the stack with the name and the message, so a URL in the message is skipped: the search starts at the first
// frame line (`    at ...`).
export function recordPageError(log, { message, stack }) {
  const start = typeof stack === 'string' ? stack.search(FRAME) : -1;
  const first = start >= 0 ? stack.slice(start).match(/\bhttps?:\/\/[^\s)]+/i)?.[0] ?? null : null;
  add(log, { kind: 'pageerror', text: messageText(message, MAX_TEXT) ?? '', source: originOf(first) });
}

// A failed request. A request that the policy aborted (R3.8) is not a failed request here.
export function recordRequestFailed(log, { url, errorText }) {
  if (typeof errorText === 'string' && errorText.startsWith(BLOCKED)) {
    if (typeof url === 'string' && log.aborted.size < MAX_ABORTED) log.aborted.add(url);
    return;
  }
  // The request URL is known apart from the text, so the text takes its origin directly (no URL search).
  const source = originOf(url);
  add(log, { kind: 'requestfailed', text: cleanText(`${typeof errorText === 'string' ? originsOnly(errorText) : 'failed'} ${source ?? '(no origin)'}`, MAX_TEXT), source });
}

// The stored record: at most 100 items in the order of the first occurrence, with the omitted counts.
export function consoleRecord(log) {
  let policyOmitted = log.policyOmitted;
  for (const { item, url, sequence } of log.pending) {
    if (log.aborted.has(url)) policyOmitted += 1;
    else add(log, item, sequence);
  }
  log.pending = [];
  log.policyOmitted = policyOmitted;
  const all = [...log.items.values()].sort((x, y) => x.sequence - y.sequence);
  return {
    items: all.slice(0, MAX_ITEMS).map(({ kind, text, source, count }) => ({ kind, text: cleanText(text, MAX_TEXT), source, count })),
    itemsOmitted: Math.max(0, all.length - MAX_ITEMS) + log.overflow,
    policyOmitted,
  };
}
