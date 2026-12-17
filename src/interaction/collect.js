// The `interaction` record of one cell (R6.74 to R6.77). Pure: the browser part passes the raw results of the four probes,
// and this file cleans and bounds them. No DOM, no file system (R4.4).
import { cleanText, originsOnly } from '../layers/text.js';
import { CONTROL_ROLES } from '../aria/collect.js';

export const INTERACTION_VERSION = '1.0.0';
export const PROBES = Object.freeze(['keyboard', 'zoom', 'reflow', 'motion']);
export const STATES = Object.freeze(['complete', 'failed', 'skipped']);
export const MAX_PRESSES = 200;
export const TRAP_PRESSES = 3;
export const MAX_UNREACHABLE = 50;
export const MAX_CLIPPED = 50;
export const MAX_ANIMATIONS = 20;
export const MAX_NAME = 200;
export const MAX_SELECTOR = 300;
export const MAX_ROLE = 40;
export const REFLOW_WIDTH = 320;
// Section 6, "New layers": all probes together have 10000 ms, and they start only when 11000 ms of the cell remain.
export const PROBE_LIMIT_MS = 10_000;
export const STEP_MARGIN_MS = 1000;
export { CONTROL_ROLES };

// Untrusted page text: control characters become spaces, a URL keeps its origin only, and the value is cut (R12.4).
const text = (value, max) => cleanText(originsOnly(cleanText(String(value ?? ''), max * 4)), max);
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const reason = value => cleanText(String(value ?? 'The probe failed.'), 300);

// `visible` is null for a stop that the probe cannot see into (section 6: an unmeasured value is null).
const stop = item => ({ role: text(item?.role, MAX_ROLE) || 'generic', name: text(item?.name, MAX_NAME), visible: item?.visible === null ? null : item?.visible === true });
const control = item => ({ role: text(item?.role, MAX_ROLE) || 'generic', name: text(item?.name, MAX_NAME) });

function keyboard(raw) {
  const focus = (Array.isArray(raw.focus) ? raw.focus : []).slice(0, MAX_PRESSES).map(stop);
  const list = Array.isArray(raw.unreachable) ? raw.unreachable : null;
  return { state: 'complete', stops: focus.length, capped: raw.capped === true, trap: raw.trap === true, focus,
    unreachable: list ? list.slice(0, MAX_UNREACHABLE).map(control) : null,
    unreachableOmitted: list ? Math.max(count(raw.unreachableCount), list.length) - Math.min(list.length, MAX_UNREACHABLE) : 0 };
}

function overflow(raw) {
  const clipped = (Array.isArray(raw.clipped) ? raw.clipped : []).map(selector => text(selector, MAX_SELECTOR)).filter(Boolean);
  const total = Math.max(count(raw.clippedCount), clipped.length);
  return { state: 'complete', width: count(raw.width), height: count(raw.height), overflowX: raw.overflowX === true,
    clipped: clipped.slice(0, MAX_CLIPPED), clippedOmitted: total - Math.min(clipped.length, MAX_CLIPPED) };
}

function motion(raw) {
  const list = Array.isArray(raw.animations) ? raw.animations : [];
  const animations = list.slice(0, MAX_ANIMATIONS).map(item => ({ name: text(item?.name, MAX_NAME),
    iterations: item?.iterations === null ? null : count(item?.iterations), durationMs: count(Math.round(Number(item?.durationMs))) }));
  return { state: 'complete', count: Math.max(count(raw.count), list.length), animations, animationsOmitted: Math.max(0, Math.max(count(raw.count), list.length) - animations.length) };
}

const BUILD = { keyboard, zoom: overflow, reflow: overflow, motion };

// `raw[probe]` is the result of a probe, `{ error }` for a failed one, or absent when the probe did not run.
export function interactionRecord(raw, notRun = 'The probes reached their time limit.') {
  return Object.fromEntries(PROBES.map(probe => {
    const value = raw?.[probe];
    if (value === undefined) return [probe, { state: 'failed', reason: reason(notRun) }];
    if (value?.error !== undefined) return [probe, { state: 'failed', reason: reason(value.error) }];
    return [probe, BUILD[probe](value)];
  }));
}

// R6.62: after a navigation of the consent action the probes would read another document.
export const skippedRecord = why => Object.fromEntries(PROBES.map(probe => [probe, { state: 'skipped', reason: reason(why) }]));
