import test from 'node:test';
import assert from 'node:assert/strict';
import { interactionRecord, skippedRecord, MAX_CLIPPED, MAX_ANIMATIONS, MAX_UNREACHABLE } from '../../src/interaction/collect.js';
import { readInteraction, compareInteraction, answerInteraction, MAX_FOCUS_FINDINGS } from '../../src/interaction/layer.js';
import { runInteraction } from '../../src/capture/interaction.js';
import { normalizeConfig } from '../../src/config/normalize.js';

const raw = {
  keyboard: { focus: [{ role: 'link', name: 'Home https://example-site.net/p?x=1', visible: true }, { role: 'button', name: 'Save\u0007', visible: false }], trap: false, capped: false,
    unreachable: [{ role: 'button', name: 'Fake' }], unreachableCount: 1 },
  zoom: { width: 512, height: 384, overflowX: false, clipped: [], clippedCount: 0 },
  reflow: { width: 320, height: 768, overflowX: true, clipped: ['#a'], clippedCount: 1 },
  motion: { count: 2, animations: [{ name: 'spin', iterations: null, durationMs: 1000.4 }, { name: 'fade', iterations: 1, durationMs: 200 }] },
};

test('the interaction record cleans and bounds the probes (R6.74 to R6.77)', () => {
  const record = interactionRecord(raw);
  assert.deepEqual(record.keyboard.focus, [{ role: 'link', name: 'Home https://example-site.net', visible: true }, { role: 'button', name: 'Save ', visible: false }]);
  assert.equal(record.keyboard.stops, 2);
  assert.equal(record.motion.animations[0].durationMs, 1000);
  const big = interactionRecord({ ...raw, reflow: { ...raw.reflow, clipped: Array(MAX_CLIPPED + 3).fill('#x'), clippedCount: 80 },
    motion: { count: 30, animations: Array(30).fill({ name: 'a', iterations: 1, durationMs: 1 }) },
    keyboard: { ...raw.keyboard, unreachable: Array(MAX_UNREACHABLE).fill({ role: 'button', name: 'x' }), unreachableCount: 70 } });
  assert.equal(big.reflow.clipped.length, MAX_CLIPPED);
  assert.equal(big.reflow.clippedOmitted, 30);
  assert.equal(big.motion.animations.length, MAX_ANIMATIONS);
  assert.equal(big.motion.animationsOmitted, 10);
  assert.equal(big.keyboard.unreachableOmitted, 20);
  const partial = interactionRecord({ keyboard: raw.keyboard, zoom: { error: 'The zoom probe failed.' } });
  assert.equal(partial.zoom.state, 'failed');
  assert.equal(partial.reflow.reason, 'The probes reached their time limit.');
  assert.equal(readInteraction(JSON.parse(JSON.stringify(record))).malformed, 0);
  assert.equal(readInteraction(skippedRecord('the consent action navigated')).keyboard.state, 'skipped');
});

test('the reader refuses a bad top level and counts malformed items', () => {
  const record = JSON.parse(JSON.stringify(interactionRecord(raw)));
  for (const bad of [null, { ...record, extra: {} }, { ...record, zoom: { state: 'done' } }, { ...record, zoom: { state: 'failed' } }, { ...record, keyboard: { ...record.keyboard, focus: {} } }])
    assert.throws(() => readInteraction(bad), { code: 'LAYER_SHAPE' });
  record.keyboard.focus.push({ role: '', name: 'x', visible: true }, { role: 'link', name: 'x'.repeat(201), visible: true });
  record.motion.animations.push({ name: 'x', iterations: -1, durationMs: 1 });
  record.keyboard.focus.push({ role: 'link', name: 'see https://example-site.net/private', visible: true });
  const read = readInteraction(record);
  assert.equal(read.malformed, 4);
  assert.equal(read.keyboard.focusOmitted, 3, 'A malformed stop counts in the omitted count of its list.');
  assert.equal(read.motion.animationsOmitted, 1);
});

test('the check gives warnings for a trap, hidden focus, overflow and infinite animations, and none when a probe is open (R6.77)', () => {
  const a = readInteraction(JSON.parse(JSON.stringify(interactionRecord(raw))));
  const b = readInteraction(JSON.parse(JSON.stringify(interactionRecord({ ...raw, keyboard: { ...raw.keyboard, trap: true } }))));
  const result = compareInteraction(a, b);
  assert.deepEqual(result.findings.map(item => item.evidence.probe), ['keyboard', 'keyboard', 'reflow', 'motion']);
  assert.ok(result.findings.every(item => item.basis === 'absolute' && item.severity === 'warning'));
  assert.match(result.findings[1].message, /button "Save ".*outline and box-shadow only/);
  assert.deepEqual(result.counts, { trap: 1, hiddenFocus: 1, overflow: 1, infinite: 1 });
  const many = readInteraction(JSON.parse(JSON.stringify(interactionRecord({ ...raw, keyboard: { ...raw.keyboard, focus: Array.from({ length: 30 }, (_, i) => ({ role: 'link', name: `L${i}`, visible: false })) } }))));
  const truncated = compareInteraction(a, many).findings.filter(item => item.evidence.probe === 'keyboard');
  assert.equal(truncated.length, MAX_FOCUS_FINDINGS + 1);
  assert.equal(truncated.at(-1).evidence.truncated, true);
  assert.match(truncated.at(-1).message, /^More than 20 focus stops/, 'The message holds no count, so the fingerprint stays.');
  // A probe that is not complete makes the artifact incomplete; the complete probes of B keep their findings.
  const partial = readInteraction(JSON.parse(JSON.stringify(interactionRecord({ ...raw, zoom: { error: 'The zoom probe failed.' } }))));
  const mixed = compareInteraction(a, partial);
  assert.match(mixed.incomplete, /zoom probe is not complete/);
  assert.deepEqual(mixed.findings.map(item => item.evidence.probe), ['keyboard', 'reflow', 'motion']);
  const open = compareInteraction(a, readInteraction(skippedRecord('the consent action navigated')));
  assert.match(open.incomplete, /keyboard, zoom, reflow, motion probes are not complete: the consent action navigated/);
  assert.deepEqual(open.findings, []);
  const answer = answerInteraction(a, b, {}, 1);
  assert.equal(answer.b.keyboard.focus.length, 1);
  assert.equal(answer.b.keyboard.focusOmitted, 1);
  assert.equal(answer.b.motion.animationsOmitted, 1);
  assert.equal(a.keyboard.focus.length, 2, 'The answer does not change the record.');
});

test('interaction and behavior cannot run together', () => {
  const base = { schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8080' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'wide', width: 800, height: 600 }] };
  assert.throws(() => normalizeConfig({ ...base, artifacts: ['interaction', 'behavior'], behavior: { source: 'contracts' } }), /interaction and behavior/);
  assert.deepEqual(normalizeConfig({ ...base, artifacts: ['interaction'] }).artifacts, ['interaction']);
});

// A fake page: the keyboard probe never ends, and the clean-up never answers (a blocked main thread).
const stuckPage = () => ({
  evaluate: async (fn, arg) => (arg?.method === 'remove' ? new Promise(() => {}) : arg?.method === 'start' ? undefined : undefined),
  keyboard: { press: () => new Promise(() => {}) },
  setViewportSize: async () => {}, emulateMedia: async () => {},
});

test('the probes stop at their limit, keep finished probes and do not wait for a blocked page (section 6)', async () => {
  const started = performance.now();
  const { record, failure } = await runInteraction({ page: stuckPage(), viewport: { width: 800, height: 600 }, left: () => 30000, limitMs: 50 });
  assert.ok(performance.now() - started < 2000);
  assert.equal(failure, 'The interaction step reached its time limit of 50 ms.');
  assert.deepEqual(record.keyboard, { state: 'failed', reason: 'The probes reached their time limit.' });
  await assert.rejects(runInteraction({ page: stuckPage(), viewport: { width: 800, height: 600 }, left: () => 10500 }), error => /no time left in the cell/.test(error.layerMessage));
});

test('each focus stop without a visible style gives a finding, and an unmeasured stop gives none (R6.77)', () => {
  const a = readInteraction(JSON.parse(JSON.stringify(interactionRecord(raw))));
  const focus = [{ role: 'button', name: 'Close', visible: false }, { role: 'button', name: 'Close', visible: false }, { role: 'iframe', name: '', visible: null }];
  const b = readInteraction(JSON.parse(JSON.stringify(interactionRecord({ ...raw, keyboard: { ...raw.keyboard, focus } }))));
  assert.equal(b.keyboard.focus[2].visible, null);
  assert.equal(compareInteraction(a, b).findings.filter(item => item.evidence.probe === 'keyboard').length, 2);
});
