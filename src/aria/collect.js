// The `aria` record of one cell (R6.71). Pure: the capture passes the YAML text of the Playwright aria snapshot. No DOM,
// no file system (R4.4).
import { cleanText, originsOnly } from '../layers/text.js';

export const ARIA_VERSION = '1.0.0';
export const MAX_SNAPSHOT_BYTES = 1024 * 1024;
export const MAX_CONTROLS = 1000;
export const MAX_NAME = 200;
export const CONTROL_ROLES = Object.freeze(['button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'listbox', 'menuitem', 'tab', 'switch']);

// A line of the snapshot: `- role "name" [attributes]: text` or `- role [attributes]:`.
const NODE = /^\s*- ([a-z]+)(?: "((?:[^"\\]|\\.)*)")?(?=[\s:[]|$)/;
// Playwright writes the link target as a child line `- /url: ...` (R6.71 removes it).
export const URL_LINE = /^\s*- \/url:/;

export class AriaTooLarge extends Error {
  constructor() { super('The aria snapshot exceeds 1 MiB.'); this.layerMessage = 'The aria snapshot exceeds its limit of 1 MiB.'; }
}

// The stored text: no `/url:` line, every other URL reduced to its origin, control characters as spaces, line by line.
export function cleanSnapshot(text) {
  const lines = String(text).split(/\r\n|\n|\r/).filter(line => !URL_LINE.test(line)).map(line => cleanText(originsOnly(line), Infinity));
  const snapshot = lines.join('\n');
  if (Buffer.byteLength(snapshot) > MAX_SNAPSHOT_BYTES) throw new AriaTooLarge();
  return snapshot;
}

const unquote = value => { try { return JSON.parse(`"${value}"`); } catch { return value; } };

// The controls of a snapshot, in document order: `{ role, name }`, the name `null` when the control has none.
export function controlsOf(snapshot) {
  const all = [];
  for (const line of snapshot.split('\n')) {
    // Playwright wraps a line in single quotes when the name needs YAML quoting: `- 'button "Save: now"'` ('' is one ').
    const quoted = line.match(/^(\s*)- '((?:[^']|'')*)'(:.*)?$/);
    const match = (quoted ? `${quoted[1]}- ${quoted[2].replaceAll("''", "'")}` : line).match(NODE);
    if (!match || !CONTROL_ROLES.includes(match[1])) continue;
    const name = match[2] === undefined ? null : cleanText(unquote(match[2]), MAX_NAME);
    all.push({ role: match[1], name: name === '' ? null : name });
  }
  return { controls: all.slice(0, MAX_CONTROLS), controlsOmitted: Math.max(0, all.length - MAX_CONTROLS) };
}

// `texts` holds the snapshot of each scope root (the body, or the first match of each selector of the target).
export function ariaRecord(texts) {
  const snapshot = cleanSnapshot(texts.join('\n'));
  return { snapshot, ...controlsOf(snapshot) };
}
