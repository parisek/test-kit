import test from 'node:test';
import assert from 'node:assert/strict';
import { ariaRecord, cleanSnapshot, controlsOf, MAX_CONTROLS } from '../../src/aria/collect.js';
import { readAria, compareAria, answerAria, changedLines, MAX_NAME_FINDINGS } from '../../src/aria/layer.js';
import { LAYERS } from '../../src/layers/index.js';
import { settingsHash } from '../../src/config/settings.js';

const yaml = `- heading "T" [level=1]
- link "Go \\"home\\"":
  - /url: /x?token=secret
- button
- button "Save": x
- checkbox
- textbox "Mail"
- switch "S" [checked]
- combobox:
  - option "A" [selected]
- paragraph: see https://example-site.net/p?token=secret
- tab ""`;

test('the aria record drops /url lines, reduces URLs, cleans control characters and lists the controls (R6.71)', () => {
  const record = ariaRecord([yaml]);
  assert.doesNotMatch(record.snapshot, /\/url:|secret|\/p\b/);
  assert.match(record.snapshot, /paragraph: see https:\/\/example-site\.net$/m);
  assert.deepEqual(record.controls, [{ role: 'link', name: 'Go "home"' }, { role: 'button', name: null }, { role: 'button', name: 'Save' }, { role: 'checkbox', name: null },
    { role: 'textbox', name: 'Mail' }, { role: 'switch', name: 'S' }, { role: 'combobox', name: null }, { role: 'tab', name: null }]);
  assert.equal(record.controlsOmitted, 0);
  assert.equal(cleanSnapshot('- text: a\u0007b\r\n- text: c'), '- text: a b\n- text: c');
  // Playwright wraps a line in single quotes when the name needs YAML quoting.
  assert.deepEqual(controlsOf(`- 'button "Save: now"'\n- 'button "a ''b''"': x\n- 'link "#tag"':`).controls, [{ role: 'button', name: 'Save: now' }, { role: 'button', name: "a 'b'" }, { role: 'link', name: '#tag' }]);
  assert.equal(controlsOf(`- button "${'x'.repeat(300)}"`).controls[0].name.length, 200);
  const many = controlsOf(Array.from({ length: MAX_CONTROLS + 2 }, () => '- button "a"').join('\n'));
  assert.equal(many.controls.length, MAX_CONTROLS); assert.equal(many.controlsOmitted, 2);
  assert.throws(() => cleanSnapshot('- text: ' + 'x'.repeat(1024 * 1024)), error => /1 MiB/.test(error.layerMessage));
  assert.equal(ariaRecord(['- button "A"', '- button "B"']).controls.length, 2, 'The snapshots of several roots join.');
});

const record = (snapshot, controls = controlsOf(snapshot)) => ({ snapshot, ...controls });

test('control-names warns for each unnamed control of run B, then cuts at 50; aria-change gives one finding with lines (R6.72)', () => {
  const a = record('- button "A"\n- link "Home"');
  const b = record('- button\n- link "Home"\n- navigation:\n  - link "New"');
  const result = compareAria(a, b);
  assert.deepEqual(result.findings.map(item => [item.checkId, item.message]), [['control-names', 'A button has no accessible name.'],
    ['aria-change', 'The accessibility tree differs: 1 lines only in A, 3 only in B.']]);
  assert.deepEqual(result.findings[1].evidence.onlyInA, ['- button "A"']);
  assert.equal(result.changed, true);
  assert.deepEqual(compareAria(a, a).findings, []);
  const many = record(Array.from({ length: MAX_NAME_FINDINGS + 5 }, () => '- button').join('\n'));
  const cut = compareAria(many, many).findings;
  assert.equal(cut.length, MAX_NAME_FINDINGS + 1);
  assert.deepEqual(cut.at(-1).evidence, { truncated: true });
  const long = record(Array.from({ length: 30 }, (_, index) => `- text: ${'y'.repeat(300)}${index}`).join('\n'));
  const evidence = compareAria(record('- text: z'), long).findings[0].evidence;
  assert.equal(evidence.onlyInB.length, 20); assert.equal(evidence.onlyInBCount, 30);
  assert.ok(evidence.onlyInB.every(line => line.length <= 200));
  assert.deepEqual(changedLines(record('a\na\nb'), record('a\nb\nb')), { onlyInA: ['a'], onlyInB: ['b'] });
  const answer = answerAria(a, b, {}, 1);
  assert.equal(answer.lines.onlyInB.length, 1); assert.equal(answer.lines.onlyInBOmitted, 2);
  assert.deepEqual(answer.unnamed.b.controls, [{ role: 'button', name: null }]);
  assert.equal(answerAria(a, { ...b, controlsOmitted: 8 }, {}, 1).unnamed.b.controlsNotRead, 8);
});

test('the aria reader refuses the top level and counts a malformed control (R6.73)', () => {
  for (const value of [null, { snapshot: 1, controls: [], controlsOmitted: 0 }, { snapshot: 'a\u0001', controls: [], controlsOmitted: 0 },
    { snapshot: '- paragraph: https://example-site.net/p?x=1', controls: [], controlsOmitted: 0 }, { snapshot: '', controls: new Array(1001).fill(null), controlsOmitted: 0 },
    { snapshot: '- /url: /private?token=x', controls: [], controlsOmitted: 0 }, { snapshot: 'x'.repeat(1024 * 1024 + 1), controls: [], controlsOmitted: 0 },
    { snapshot: '', controls: [], controlsOmitted: '1' }, { snapshot: '', controls: [], controlsOmitted: -1 }])
    assert.throws(() => readAria(value), error => error.code === 'LAYER_SHAPE');
  const read = readAria({ snapshot: '- button', controls: [{ role: 'button', name: null }, { role: 'heading', name: 'x' }, { role: 'link', name: '' }, { role: 'link', name: 'x'.repeat(201) }], controlsOmitted: 0 });
  assert.deepEqual(read.controls, [{ role: 'button', name: null }]);
  assert.equal(read.controlsOmitted, 3);
  assert.equal(readAria({ snapshot: '', controls: [{ role: 'link', name: 'x'.repeat(200) }], controlsOmitted: 0 }).controls.length, 1);
});

test('the aria settings hash binds the Playwright version, so another version is incompatible (R6.71, R6.72)', () => {
  const settings = version => settingsHash(LAYERS.aria.settings({}, 'local', { playwrightVersion: version }));
  assert.notEqual(settings('1.65.1'), settings('1.66.0'));
  assert.equal(settings('1.65.1'), settings('1.65.1'));
});

test('the aria read never runs past the cell deadline (section 6)', async () => {
  const { readAria: read } = await import('../../src/capture/aria.js');
  let asked;
  const page = { locator: () => ({ first: () => ({ count: async () => 1, ariaSnapshot: async ({ timeout }) => { asked = timeout; return '- button "a"'; } }) }) };
  await read(page, { id: 'home' }, () => 3000);
  assert.equal(asked, 2000);
  await assert.rejects(read(page, { id: 'home' }, () => 900), error => /no time left in the cell/.test(error.layerMessage));
  const slow = { locator: () => ({ first: () => ({ count: async () => 1, ariaSnapshot: async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); } }) }) };
  await assert.rejects(read(slow, { id: 'home' }, () => 9000), error => /reached its time limit/.test(error.layerMessage));
});
