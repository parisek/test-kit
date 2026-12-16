// The `aria` artifact in a report (R6.71 to R6.73): the reader, `control-names`, `aria-change` and the query answer.
// Pure (R4.4).
import { ARIA_VERSION, MAX_SNAPSHOT_BYTES, MAX_CONTROLS, MAX_NAME, CONTROL_ROLES, URL_LINE } from './collect.js';
import { boundedText, isCount, isPlain, LayerShapeError } from '../layers/shape.js';
import { originsOnly } from '../layers/text.js';

// R8.14: at most 50 findings of `control-names` in a cell, then one finding that says the list is cut.
export const MAX_NAME_FINDINGS = 50;
// R6.72: the evidence of `aria-change` holds at most 20 lines of 200 characters on each side, as R7.5 keeps text lines.
export const MAX_LINES = 20;
export const MAX_LINE = 200;

// R6.73: the snapshot is text of at most 1 MiB with no control character and no URL path; `controls` within R6.71.
export function readAria(value) {
  if (!isPlain(value) || typeof value.snapshot !== 'string' || Buffer.byteLength(value.snapshot) > MAX_SNAPSHOT_BYTES
    || value.snapshot.split('\n').some(line => /[\u0000-\u001f\u007f-\u009f]/.test(line) || originsOnly(line) !== line || URL_LINE.test(line))
    || !Array.isArray(value.controls) || value.controls.length > MAX_CONTROLS || !isCount(value.controlsOmitted))
    throw new LayerShapeError('The top level is outside the bounds of R6.71.');
  let controlsOmitted = value.controlsOmitted;
  const controls = value.controls.flatMap(control => {
    if (isPlain(control) && CONTROL_ROLES.includes(control.role) && (control.name === null || (boundedText(control.name, MAX_NAME) && control.name !== ''))) return [{ role: control.role, name: control.name }];
    controlsOmitted += 1;
    return [];
  });
  return { snapshot: value.snapshot, controls, controlsOmitted };
}

// The lines on one side only, as a multiset difference in the order of each side.
export function changedLines(a, b) {
  const count = lines => lines.reduce((map, line) => map.set(line, (map.get(line) ?? 0) + 1), new Map());
  const only = (lines, other) => { const left = count(other); return lines.filter(line => { const n = left.get(line) ?? 0; if (n) { left.set(line, n - 1); return false; } return true; }); };
  const la = a.snapshot.split('\n'), lb = b.snapshot.split('\n');
  return { onlyInA: only(la, lb), onlyInB: only(lb, la) };
}

const cut = lines => lines.slice(0, MAX_LINES).map(line => line.slice(0, MAX_LINE));

export function compareAria(a, b) {
  const findings = [];
  const unnamed = b.controls.filter(control => control.name === null);
  // The role and the place in the list of unnamed controls of the same role, so equal pages give equal fingerprints.
  for (const control of unnamed.slice(0, MAX_NAME_FINDINGS))
    findings.push({ checkId: 'control-names', basis: 'absolute', severity: 'warning', message: `A ${control.role} has no accessible name.`, evidence: { role: control.role } });
  if (unnamed.length > MAX_NAME_FINDINGS)
    findings.push({ checkId: 'control-names', basis: 'absolute', severity: 'warning', message: `${unnamed.length - MAX_NAME_FINDINGS} more controls have no accessible name.`, evidence: { truncated: true } });
  const lines = changedLines(a, b);
  const changed = a.snapshot !== b.snapshot;
  if (changed) findings.push({ checkId: 'aria-change', basis: 'relative', severity: 'warning',
    message: `The accessibility tree differs: ${lines.onlyInA.length} lines only in A, ${lines.onlyInB.length} only in B.`,
    evidence: { onlyInA: cut(lines.onlyInA), onlyInB: cut(lines.onlyInB), onlyInACount: lines.onlyInA.length, onlyInBCount: lines.onlyInB.length } });
  return { changed, detail: { onlyInA: cut(lines.onlyInA), onlyInB: cut(lines.onlyInB), onlyInACount: lines.onlyInA.length, onlyInBCount: lines.onlyInB.length },
    findings, counts: { unnamed: unnamed.length } };
}

// R6.73: the changed lines and the controls without a name, bounded by --max-lines.
export function answerAria(a, b, origins, maxLines) {
  const lines = changedLines(a, b);
  const unnamed = record => record.controls.filter(control => control.name === null);
  const list = (items, key) => ({ [key]: items.slice(0, maxLines), [`${key}Omitted`]: Math.max(0, items.length - maxLines) });
  return { changed: a.snapshot !== b.snapshot, lines: { ...list(lines.onlyInA.map(line => line.slice(0, MAX_LINE)), 'onlyInA'), ...list(lines.onlyInB.map(line => line.slice(0, MAX_LINE)), 'onlyInB') },
    // `controlsNotRead` is the stored count of controls that the writer or the reader left out, so the list can be short.
    unnamed: { a: { ...list(unnamed(a), 'controls'), controlsNotRead: a.controlsOmitted }, b: { ...list(unnamed(b), 'controls'), controlsNotRead: b.controlsOmitted } } };
}

export const ariaLayer = Object.freeze({
  kind: 'aria', version: ARIA_VERSION, checks: Object.freeze(['control-names', 'aria-change']),
  // R6.71: the snapshot format belongs to Playwright, so the settings hash binds its version.
  settings: (config, side, { playwrightVersion } = {}) => ({ playwright: playwrightVersion ?? null }),
  read: readAria, compare: compareAria, answer: answerAria,
  lists: answer => [{ owner: answer.lines, key: 'onlyInA', counter: 'onlyInAOmitted' }, { owner: answer.lines, key: 'onlyInB', counter: 'onlyInBOmitted' },
    { owner: answer.unnamed.a, key: 'controls', counter: 'controlsOmitted' }, { owner: answer.unnamed.b, key: 'controls', counter: 'controlsOmitted' }],
});
