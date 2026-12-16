// The `interaction` artifact in a report (R6.74 to R6.77): the reader, the check `interaction`, the query answer. Pure (R4.4).
import { INTERACTION_VERSION, PROBES, STATES, MAX_PRESSES, MAX_UNREACHABLE, MAX_CLIPPED, MAX_ANIMATIONS, MAX_NAME, MAX_SELECTOR, MAX_ROLE } from './collect.js';
import { boundedText, isCount, isPlain, LayerShapeError } from '../layers/shape.js';
import { originsOnly } from '../layers/text.js';

export const MAX_FOCUS_FINDINGS = 20;

// A malformed item is left out, counted in the omitted count of its list (section 6) and in `malformed`.
const items = (owner, key, counter, valid, malformed) => owner[key].filter(item => {
  if (valid(item)) return true;
  malformed.count += 1;
  if (counter) owner[counter] += 1;
  return false;
});
const plainText = (value, max) => boundedText(value, max) && originsOnly(value) === value;
const isStop = item => isPlain(item) && plainText(item.role, MAX_ROLE) && item.role !== '' && plainText(item.name, MAX_NAME) && typeof item.visible === 'boolean';
const isControl = item => isPlain(item) && plainText(item.role, MAX_ROLE) && item.role !== '' && plainText(item.name, MAX_NAME);
const isAnimation = item => isPlain(item) && boundedText(item.name, MAX_NAME) && (item.iterations === null || isCount(item.iterations)) && isCount(item.durationMs);

function probe(name, value, malformed) {
  if (!isPlain(value) || !STATES.includes(value.state)) throw new LayerShapeError(`The ${name} probe is outside the bounds of R6.74.`);
  if (value.state !== 'complete') {
    if (!boundedText(value.reason, 300)) throw new LayerShapeError(`The ${name} probe has no bounded reason.`);
    return { state: value.state, reason: value.reason };
  }
  if (name === 'keyboard') {
    if (!Array.isArray(value.focus) || value.focus.length > MAX_PRESSES || !isCount(value.stops, MAX_PRESSES) || typeof value.capped !== 'boolean' || typeof value.trap !== 'boolean'
      || !(value.unreachable === null || (Array.isArray(value.unreachable) && value.unreachable.length <= MAX_UNREACHABLE)) || !isCount(value.unreachableOmitted))
      throw new LayerShapeError('The keyboard probe is outside the bounds of R6.75.');
    const result = { state: 'complete', stops: value.stops, capped: value.capped, trap: value.trap, focus: [...value.focus], focusOmitted: 0,
      unreachable: value.unreachable === null ? null : [...value.unreachable], unreachableOmitted: value.unreachableOmitted };
    result.focus = items(result, 'focus', 'focusOmitted', isStop, malformed);
    if (result.unreachable) result.unreachable = items(result, 'unreachable', 'unreachableOmitted', isControl, malformed);
    return result;
  }
  if (name === 'motion') {
    if (!isCount(value.count) || !Array.isArray(value.animations) || value.animations.length > MAX_ANIMATIONS || !isCount(value.animationsOmitted))
      throw new LayerShapeError('The motion probe is outside the bounds of R6.77.');
    const result = { state: 'complete', count: value.count, animations: [...value.animations], animationsOmitted: value.animationsOmitted };
    result.animations = items(result, 'animations', 'animationsOmitted', isAnimation, malformed);
    return result;
  }
  if (!isCount(value.width) || !isCount(value.height) || typeof value.overflowX !== 'boolean' || !Array.isArray(value.clipped) || value.clipped.length > MAX_CLIPPED || !isCount(value.clippedOmitted))
    throw new LayerShapeError(`The ${name} probe is outside the bounds of R6.76.`);
  const result = { state: 'complete', width: value.width, height: value.height, overflowX: value.overflowX, clipped: [...value.clipped], clippedOmitted: value.clippedOmitted };
  result.clipped = items(result, 'clipped', 'clippedOmitted', item => plainText(item, MAX_SELECTOR) && item !== '', malformed);
  return result;
}

export function readInteraction(value) {
  if (!isPlain(value) || Object.keys(value).some(key => !PROBES.includes(key))) throw new LayerShapeError('The top level is outside the bounds of R6.74.');
  const malformed = { count: 0 };
  const record = Object.fromEntries(PROBES.map(name => [name, probe(name, value[name], malformed)]));
  record.malformed = malformed.count;
  return record;
}

const label = item => item.name ? `${item.role} "${item.name}"` : `${item.role} without a name`;

// R6.77: the absolute check `interaction` on run B. A probe that is not `complete` on either side gives no finding and
// makes the artifact not `complete` (it reads `missing`, R8.7). A `skipped` probe (R6.62) reads the same way.
export function compareInteraction(a, b) {
  // A probe that is not complete gives no finding and makes the artifact not complete (it reads `missing`, R8.7). The
  // complete probes of run B keep their findings.
  const open = PROBES.filter(name => a[name].state !== 'complete' || b[name].state !== 'complete');
  const done = name => b[name].state === 'complete';
  const findings = [];
  const add = (message, evidence) => findings.push({ checkId: 'interaction', basis: 'absolute', severity: 'warning', message, evidence });
  const keys = done('keyboard') ? b.keyboard : { trap: false, focus: [] };
  if (keys.trap) add('A keyboard trap: focus stays on one element for 3 presses of Tab.', { probe: 'keyboard', trap: true });
  const hidden = keys.focus.filter(stop => !stop.visible);
  // A repeated stop (the same role and name) gives one finding, so the message and the fingerprint stay stable.
  const seen = new Set();
  const unique = hidden.filter(stop => { const key = `${stop.role}\u0000${stop.name}`; if (seen.has(key)) return false; seen.add(key); return true; });
  for (const stop of unique.slice(0, MAX_FOCUS_FINDINGS))
    add(`No visible focus style on ${label(stop)}. The probe reads outline and box-shadow only; a background, border or underline style reads as not visible.`, { probe: 'keyboard', role: stop.role, name: stop.name });
  // The message holds no count, so its fingerprint stays equal when the count changes.
  if (unique.length > MAX_FOCUS_FINDINGS) add(`More than ${MAX_FOCUS_FINDINGS} focus stops have no visible focus style. The list is cut.`, { probe: 'keyboard', truncated: true });
  if (done('zoom') && b.zoom.overflowX) add('The page scrolls sideways at 200 % zoom (half the viewport, WCAG 1.4.4, approximation).', { probe: 'zoom' });
  if (done('reflow') && b.reflow.overflowX) add('The page scrolls sideways at 320 CSS px (WCAG 1.4.10, approximation).', { probe: 'reflow' });
  const infinite = done('motion') ? b.motion.animations.filter(item => item.iterations === null) : [];
  for (const animation of infinite)
    add(`An infinite animation runs with reduced motion: ${animation.name || 'no name'}.`, { probe: 'motion', name: animation.name });
  const counts = { trap: keys.trap ? 1 : 0, hiddenFocus: hidden.length, overflow: Number(done('zoom') && b.zoom.overflowX) + Number(done('reflow') && b.reflow.overflowX), infinite: infinite.length };
  return { changed: false, detail: {}, findings, counts,
    ...(open.length ? { incomplete: `The ${open.join(', ')} probe${open.length > 1 ? 's are' : ' is'} not complete: ${b[open[0]].reason ?? a[open[0]].reason}` } : {}) };
}

export function interactionNotes(record) {
  const notes = ['The probes approximate WCAG 1.4.4, 1.4.10 and 2.4.7 and do not prove them.',
    '`visible` reads outline and box-shadow only: a focus style made with a background, a border or an underline reads false.',
    'A script that read prefers-reduced-motion at load does not see the change of the motion probe.'];
  if (record.keyboard.state === 'complete' && record.keyboard.unreachable?.length)
    notes.push('`unreachable` is a hint: a radio group, a roving tabindex and a disabled control are reached by arrow keys or not at all by design.');
  return notes;
}

// The facts of both sides, each list bounded by --max-lines.
export function answerInteraction(a, b, origins, maxLines) {
  const side = record => {
    const result = structuredClone(record);
    const cut = (owner, key, counter) => { if (owner.state === 'complete' && Array.isArray(owner[key])) { owner[counter] = (owner[counter] ?? 0) + Math.max(0, owner[key].length - maxLines); owner[key] = owner[key].slice(0, maxLines); } };
    cut(result.keyboard, 'focus', 'focusOmitted');
    cut(result.keyboard, 'unreachable', 'unreachableOmitted');
    cut(result.zoom, 'clipped', 'clippedOmitted');
    cut(result.reflow, 'clipped', 'clippedOmitted');
    cut(result.motion, 'animations', 'animationsOmitted');
    result.notes = interactionNotes(record);
    return result;
  };
  return { a: side(a), b: side(b) };
}

export const interactionLayer = Object.freeze({
  kind: 'interaction', version: INTERACTION_VERSION, checks: Object.freeze(['interaction']),
  settings: () => ({}),
  read: readInteraction, compare: compareInteraction, answer: answerInteraction,
  lists: answer => ['a', 'b'].flatMap(side => [{ owner: answer[side].keyboard, key: 'focus', counter: 'focusOmitted' }, { owner: answer[side].keyboard, key: 'unreachable', counter: 'unreachableOmitted' },
    { owner: answer[side].zoom, key: 'clipped', counter: 'clippedOmitted' }, { owner: answer[side].reflow, key: 'clipped', counter: 'clippedOmitted' },
    { owner: answer[side].motion, key: 'animations', counter: 'animationsOmitted' }]),
});
