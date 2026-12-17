// R6.78, R6.79: the cause of a failed behavior step, its bounds, and where a reader sees it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { failureFromError, readFailure, keepFailure, factsHelper, PREVIEW_CHARS } from '../../src/behavior/failure.js';
import { validateBehaviorSnapshot } from '../../src/behavior/snapshot.js';
import { compareBehavior, validateBehaviorComparison } from '../../src/behavior/compare.js';
import { queryArtifact } from '../../src/query/artifact.js';

// Messages in the form that Playwright 1.65 prints (recorded in Chromium, shortened).
const dim = line => `\u001b[2m${line}\u001b[22m`;
const message = (header, lines) => [header, 'Call log:', ...lines.map(dim)].join('\n');
const timeoutHeader = 'locator.click: Timeout 1500ms exceeded.';
const waiting = ["  - waiting for locator('#a')", '    - locator resolved to <button id="a">A</button>', '  - attempting click action', '    2 × waiting for element to be visible, enabled and stable'];

test('the call log names the cause of a failed action (R6.78)', () => {
  const covered = message(timeoutHeader, [...waiting, '      - element is visible, enabled and stable', '      - <div id="cover" class="bar">…</div> intercepts pointer events', '    - retrying click action']);
  assert.deepEqual(failureFromError(covered), { cause: 'intercepted', covering: '<div id="cover" class="bar">…</div>' });
  assert.deepEqual(failureFromError(message(timeoutHeader, [...waiting, '      - element is not visible', '    - retrying click action'])), { cause: 'not-visible' });
  assert.deepEqual(failureFromError(message(timeoutHeader, [...waiting, '      - element is not enabled'])), { cause: 'not-enabled' });
  assert.deepEqual(failureFromError(message(timeoutHeader, [...waiting, '      - element is outside of the viewport'])), { cause: 'outside-viewport' });
  assert.deepEqual(failureFromError(message(timeoutHeader, ["  - waiting for locator('#d')", '    7 × locator resolved to <button id="d">D</button>', '    - element was detached from the DOM, retrying'])), { cause: 'detached' });
  assert.deepEqual(failureFromError(message('elementHandle.click: Element is not attached to the DOM', ['  - attempting click action'])), { cause: 'detached' });
  // The hit element inside another element: the preview of the hit element.
  assert.deepEqual(failureFromError(message(timeoutHeader, ['  - <span>…</span> from <div class="modal">…</div> subtree intercepts pointer events'])), { cause: 'intercepted', covering: '<span>…</span>' });
});

test('the latest cause wins, a named cause wins over timeout, and the step timer gives timeout only', () => {
  const changed = message(timeoutHeader, [...waiting, '      - element is not visible', '      - <div>…</div> intercepts pointer events']);
  assert.equal(failureFromError(changed).cause, 'intercepted');
  assert.equal(failureFromError(message(timeoutHeader, [...waiting, '      - <div>…</div> intercepts pointer events', '      - element is not enabled'])).cause, 'not-enabled');
  assert.deepEqual(failureFromError(message(timeoutHeader, waiting)), { cause: 'timeout' });
  assert.deepEqual(failureFromError('Disclosure does not expand.'), { cause: 'other' });
  assert.deepEqual(failureFromError(undefined), { cause: 'other' });
  // The step timer fired: no `covering`, even when a call log exists.
  assert.deepEqual(failureFromError(changed, { timedOut: true }), { cause: 'timeout' });
  // Text of the page cannot name a cause outside the call log.
  assert.equal(failureFromError('element is not visible\n<div> intercepts pointer events').cause, 'other');
});

test('covering is cut to 200 characters with ANSI sequences removed first', () => {
  const long = `<div class="${'x'.repeat(400)}">…</div>`;
  const out = failureFromError(message(timeoutHeader, [`      - \u001b[31m${long} intercepts pointer events`]));
  assert.equal(out.covering.length, PREVIEW_CHARS);
  assert.equal(out.covering.includes('\u001b'), false);
  assert.ok(readFailure(out));
});

const box = { x: 1, y: 2, width: 30, height: 40 };
test('a reader accepts failure only within the bounds of R6.78 (R6.79)', () => {
  for (const good of [{ cause: 'timeout' }, { cause: 'intercepted', covering: '<div>…</div>' }, { cause: 'other', target: { box, top: 'div#x.a.b.c', inside: false } },
    { cause: 'outside-viewport', target: { box, top: null, inside: null } }, { cause: 'intercepted', target: { box, top: 'iframe', inside: false, inFrame: true } }]) assert.equal(readFailure(good), good);
  for (const bad of [null, 'timeout', [], { cause: 'slow' }, { cause: 'timeout', extra: 1 }, { cause: 'timeout', covering: '<div>' }, { cause: 'intercepted', covering: 'x'.repeat(201) },
    { cause: 'intercepted', covering: 7 }, { cause: 'other', target: { box: { ...box, width: -1 }, top: 'div', inside: true } }, { cause: 'other', target: { box: { x: 1, y: 2, width: 3 }, top: 'div', inside: true } },
    { cause: 'other', target: { box: { ...box, z: 1 }, top: 'div', inside: true } }, { cause: 'other', target: { box, top: 'x'.repeat(201), inside: true } }, { cause: 'other', target: { box, top: 'div', inside: 'yes' } },
    { cause: 'other', target: { box, top: null, inside: true } }, { cause: 'other', target: { box, top: 'div', inside: null } }, { cause: 'other', target: { box, top: 'iframe', inside: false, inFrame: false } },
    { cause: 'other', target: { box, top: null, inside: null, inFrame: true } }, { cause: 'other', target: { box, top: '', inside: true } }, { cause: 'other', target: { box, top: 'div', inside: true, html: '<b>' } }]) assert.equal(readFailure(bad), undefined, JSON.stringify(bad));
  assert.equal(keepFailure({ state: 'complete', failure: { cause: 'timeout' } }).failure, undefined);
  assert.deepEqual(keepFailure({ state: 'failed', failure: { cause: 'timeout' } }).failure, { cause: 'timeout' });
  assert.equal(keepFailure({ state: 'failed', failure: { cause: 'slow' } }).failure, undefined);
});

const snapshot = steps => {
  const settings = { contracts: [{ name: 'menu', origin: 'project' }] };
  return { tool: 'test-kit-behavior', version: '2', settings, settingsHash: createHash('sha256').update(JSON.stringify(settings)).digest('hex'), state: steps.some(step => step.state === 'failed') ? 'failed' : 'complete', steps };
};
const failedStep = failure => ({ id: 'menu-1', title: 'menu: instance 1', contract: 'menu', state: 'failed', result: null, error: 'locator.click: Timeout 1000ms exceeded.', failure, evidence: {} });

test('the snapshot reader keeps a valid failure and drops an invalid one as a whole', () => {
  const valid = { cause: 'intercepted', covering: '<div>…</div>', target: { box, top: 'div#bar', inside: false } };
  assert.deepEqual(validateBehaviorSnapshot(snapshot([failedStep(valid)])).steps[0].failure, valid);
  const invalid = validateBehaviorSnapshot(snapshot([failedStep({ cause: 'intercepted', covering: 'x'.repeat(300) })]));
  assert.equal(invalid.steps[0].state, 'failed');
  assert.equal(Object.hasOwn(invalid.steps[0], 'failure'), false);
  const complete = validateBehaviorSnapshot(snapshot([{ id: 'menu-1', title: 'menu: instance 1', contract: 'menu', state: 'complete', result: { open: true }, failure: { cause: 'timeout' } }]));
  assert.equal(Object.hasOwn(complete.steps[0], 'failure'), false);
});

test('failure enters no hash and no comparison (R6.79)', () => {
  const a = snapshot([failedStep({ cause: 'intercepted', covering: '<div id="a">…</div>' })]);
  const b = snapshot([failedStep({ cause: 'timeout' })]);
  const plain = snapshot([{ ...failedStep(undefined) }]);
  delete plain.steps[0].failure;
  assert.equal(a.settingsHash, plain.settingsHash);
  assert.deepEqual(compareBehavior(a, b).steps.map(step => step.state), compareBehavior(plain, plain).steps.map(step => step.state));
  const sameResult = { state: 'complete', result: { open: true } };
  const detail = { state: 'complete', changed: false, steps: [{ id: 'menu-1', title: 'menu', state: 'same', resultA: { ...sameResult, failure: { cause: 'timeout' } }, resultB: sameResult }] };
  assert.equal(Object.hasOwn(validateBehaviorComparison(detail).steps[0].resultA, 'failure'), false, 'a complete result keeps no failure');
});

test('query --artifact behavior returns failure on the failed step (R6.79)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'behavior-facts-'));
  try {
    const report = JSON.parse(await readFile(new URL('../fixtures/agent-interface/report.json', import.meta.url), 'utf8'));
    report.pair.key = 'sha256:' + 'a'.repeat(64);
    const prov = { tool: 'example', version: '1', settingsHash: 'sha256:x' };
    report.entries[2].viewports[0].artifacts = { behavior: { state: 'failed', a: { ...prov, src: 'a/x.json' }, b: { ...prov, src: 'b/x.json' }, diff: { ...prov, src: 'diff/x.json', changed: true } } };
    const failure = { cause: 'intercepted', covering: '<div id="bar">…</div>', target: { box, top: 'div#bar', inside: false } };
    const stepA = { state: 'complete', result: { open: true } };
    const stepB = { ...failedStep(failure) };
    const broken = { ...failedStep({ cause: 'intercepted', covering: 'x'.repeat(201) }) };
    const diff = { state: 'failed', changed: true, steps: [{ id: 'menu-1', title: 'menu', contract: 'menu', state: 'failed', resultA: stepA, resultB: stepB }, { id: 'menu-2', title: 'menu', contract: 'menu', state: 'failed', resultA: stepA, resultB: broken }] };
    await mkdir(join(dir, 'diff'));
    await writeFile(join(dir, 'diff/x.json'), JSON.stringify(diff));
    await writeFile(join(dir, 'report.json'), JSON.stringify(report));
    const out = await queryArtifact(join(dir, 'report.json'), { target: 'three', viewport: 'desktop', artifact: 'behavior' });
    assert.deepEqual(out.diff.steps[0].resultB.failure, failure);
    assert.equal(Object.hasOwn(out.diff.steps[1].resultB, 'failure'), false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('facts.at only reads and survives a locator without a match or a closed page', async () => {
  const calls = [];
  const element = { first() { return this; }, count: async () => 1, evaluate: async (fn, limit, options) => { calls.push(options); return { box: { x: 1.234, y: 2, width: 3, height: 4 }, top: 'button#a', inside: true }; } };
  const helper = factsHelper({ timeoutMs: 500 });
  assert.equal(helper.target(), undefined);
  assert.deepEqual(await helper.facts.at(element), { box: { x: 1.23, y: 2, width: 3, height: 4 }, top: 'button#a', inside: true });
  assert.deepEqual(calls, [{ timeout: 500 }]);
  assert.equal(helper.target().top, 'button#a');
  // The last call of a step wins (R6.78): a later call without a valid read clears the earlier target.
  const misses = [
    { first() { return this; }, count: async () => 0 },
    { first() { throw new Error('Target page, context or browser has been closed'); } },
    { first() { return this; }, count: async () => 1, evaluate: async () => ({ box: { x: NaN }, top: 'div', inside: true }) }
  ];
  for (const miss of misses) {
    await helper.facts.at(element);
    assert.equal(helper.target().top, 'button#a');
    assert.equal(await helper.facts.at(miss), null);
    assert.equal(helper.target(), undefined, 'a call without a valid read clears the target');
  }
  assert.equal(Object.isFrozen(helper.facts), true);
});
