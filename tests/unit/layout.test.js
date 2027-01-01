import test from 'node:test';
import assert from 'node:assert/strict';
import { colour, length, firstFamily, normaliseRecord, tokenTable, tokenFor, TOKEN_FAMILIES, LAYOUT_VERSION, MAX_COLOUR_TEXT, MAX_NUMBER, radius } from '../../src/layout/record.js';
import { compareLayout, compareRecords, sameValue, sameToken, differenceMessage } from '../../src/layout/compare.js';
import { normalizeLayoutParts, normalizeLayoutConfig, partsForSide } from '../../src/layout/declaration.js';
import { normalizeConfig } from '../../src/config/normalize.js';
import { validateLayoutSnapshot, INVALID_LAYOUT } from '../../src/layout/snapshot.js';
import { layoutSnapshot } from '../../src/layout/extract.js';

const raw = (changes = {}) => ({
  rect: { width: 320.25, height: 48 }, display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', justifyContent: 'space-between', alignItems: 'center',
  rowGap: 'normal', columnGap: '16px', paddingTop: '8px', paddingRight: '12px', paddingBottom: '8px', paddingLeft: '12px',
  fontFamily: '"Example Sans", Arial, sans-serif', fontSize: '20px', fontWeight: '600', lineHeight: '28px', letterSpacing: 'normal',
  color: 'oklch(0 0 0)', backgroundColor: 'rgb(255, 255, 255)', borderTopWidth: '0px', borderTopColor: 'rgb(1, 2, 3)', borderTopLeftRadius: '8px', ...changes,
});
const table = tokenTable([
  { name: '--spacing-4', length: '16px', colour: null },
  { name: '--text-xl', length: '20px', colour: null },
  { name: '--radius-md', length: '8px', colour: null },
  { name: '--size-20', length: '20px', colour: null },
  { name: '--color-ink', length: null, colour: 'oklab(0 0 0)' },
  { name: '--color-white', length: null, colour: 'rgb(255 255 255)' },
  { name: 'not-a-property', length: '1px', colour: null },
]);

test('colour normalisation reads hex, rgb, rgba, space syntax, oklab and oklch', () => {
  assert.equal(colour('#FFF'), '#ffffff');
  assert.equal(colour('#ff000080'), '#ff000080');
  assert.equal(colour('#ff0000ff'), '#ff0000');
  assert.equal(colour('rgb(255, 0, 0)'), '#ff0000');
  assert.equal(colour('rgba(0, 0, 255, 0.5)'), '#0000ff80');
  assert.equal(colour('rgb(0 128 0 / 50%)'), '#00800080');
  assert.equal(colour('rgba(0, 0, 0, 0)'), '#00000000');
  assert.equal(colour('transparent'), '#00000000');
  // OKLab anchors: white, black and sRGB red.
  assert.equal(colour('oklch(1 0 0)'), '#ffffff');
  assert.equal(colour('oklch(0 0 0)'), '#000000');
  assert.equal(colour('oklab(0.627955 0.224863 0.125846)'), '#ff0000');
  assert.equal(colour('oklab(62.7955% 0.224863 0.125846)'), '#ff0000');
  // The same red in polar form: chroma sqrt(a² + b²), hue atan2(b, a).
  assert.equal(colour('oklch(0.627955 0.257683 29.2339)'), '#ff0000');
  assert.equal(colour('oklch(1 0 0 / 0.5)'), '#ffffff80');
  assert.equal(colour('oklch(1 0 none)'), '#ffffff');
  for (const value of ['', '   ', 'a\u0000b', null, 7]) assert.equal(colour(value), null, String(value));
});

test('every colour path gives one normal form: an alpha byte of ff is dropped (R6.14)', () => {
  const red = ['#f00', '#f00f', '#FF0000', '#ff0000ff', 'rgb(255, 0, 0)', 'rgba(255, 0, 0, 1)', 'rgba(255, 0, 0, 0.999)', 'rgb(255 0 0 / 1)',
    'rgb(255 0 0 / 0.999)', 'rgb(255 0 0 / 100%)', 'rgb(255 0 0 / 99.9%)', 'rgb(100% 0% 0%)', 'oklab(0.627955 0.224863 0.125846 / 1)',
    'oklab(0.627955 0.224863 0.125846 / 0.999)', 'oklch(0.627955 0.257683 29.2339 / 100%)', 'oklch(0.627955 0.257683 29.2339 / 0.999)'];
  for (const value of red) assert.equal(colour(value), '#ff0000', value);
  const half = ['#ff000080', '#f008', 'rgba(255, 0, 0, 0.5)', 'rgb(255 0 0 / 50%)', 'oklab(0.627955 0.224863 0.125846 / 0.5)', 'oklch(0.627955 0.257683 29.2339 / 50%)'];
  for (const value of half) assert.match(colour(value), /^#ff0000(80|88)$/, value);
  assert.equal(colour('#f008'), '#ff000088');
  assert.equal(colour('rgb(255 0 0 / 0.998)'), '#ff0000fe', 'An alpha below the last byte keeps its byte.');
  // The normal form is stable: the reader gives a normal colour back unchanged.
  for (const value of [...red, ...half, 'transparent']) assert.equal(colour(colour(value)), colour(value), value);
});

test('a colour that the reader does not convert keeps its bounded lowercase text, so a change still shows (R6.14, R6.15)', () => {
  assert.equal(colour('  Color(Display-P3 1 0 0)  '), 'color(display-p3 1 0 0)');
  assert.equal(colour('color(srgb 1 0 0)'), 'color(srgb 1 0 0)');
  for (const value of ['red', 'rgb(1, 2)', 'oklch(a b c)', '#12345']) assert.equal(colour(value), value);
  assert.equal(colour('color(srgb ' + '1 '.repeat(300) + ')').length, MAX_COLOUR_TEXT);
  const p3 = normaliseRecord(raw({ color: 'color(display-p3 1 0 0)' }), table);
  const srgb = normaliseRecord(raw({ color: 'color(srgb 1 0 0)' }), table);
  assert.deepEqual(compareRecords('card', p3, srgb), [{ part: 'card', property: 'paint.color', kind: 'differs', a: 'color(display-p3 1 0 0)', b: 'color(srgb 1 0 0)' }]);
  assert.deepEqual(compareRecords('card', p3, structuredClone(p3)), []);
  // The stored file keeps the text, and the reader accepts it.
  assert.equal(validateLayoutSnapshot(snapshot([part('card', [p3])])).parts[0].records[0].paint.color, 'color(display-p3 1 0 0)');
});

test('lengths, families and line-height ratios normalise to CSS px', () => {
  assert.equal(length('16px'), 16);
  assert.equal(length('0.333333px'), 0.333);
  assert.equal(length('normal'), null);
  assert.equal(length('normal', { normal: 0 }), 0);
  assert.equal(length('50%'), null);
  assert.equal(length('auto'), null);
  assert.equal(firstFamily('"Example Sans", Arial'), 'Example Sans');
  assert.equal(firstFamily("'Mono', monospace"), 'Mono');
  const record = normaliseRecord(raw(), table);
  assert.deepEqual(record, {
    box: { width: 320.25, height: 48 },
    layout: { display: 'flex', direction: 'row', wrap: 'nowrap', justify: 'space-between', align: 'center', gap: 16, padding: [8, 12, 8, 12] },
    type: { family: 'Example Sans', size: 20, weight: 600, lineHeight: 1.4, letterSpacing: 0 },
    paint: { color: '#000000', background: '#ffffff', borderWidth: 0, borderColor: null, radius: 8 },
    tokens: { 'layout.gap': '--spacing-4', 'type.size': '--text-xl', 'paint.radius': '--radius-md', 'paint.color': '--color-ink', 'paint.background': '--color-white' },
  });
  // A block box has no flex or grid keys. A column flex box reads row-gap. A border colour needs a border.
  const block = normaliseRecord(raw({ display: 'block' }), table);
  assert.deepEqual([block.layout.direction, block.layout.wrap, block.layout.justify, block.layout.align, block.layout.gap], [null, null, null, null, null]);
  assert.equal(normaliseRecord(raw({ flexDirection: 'column', rowGap: '24px' })).layout.gap, 24);
  assert.equal(normaliseRecord(raw({ display: 'grid', columnGap: '32px' })).layout.gap, 32);
  assert.equal(normaliseRecord(raw({ borderTopWidth: '2px' })).paint.borderColor, '#010203');
  assert.equal(normaliseRecord(raw({ lineHeight: 'normal' })).type.lineHeight, null);
});

test('a token counts only when its value equals the record value and its name fits the property family', () => {
  // --size-20 also computes to 20px, but its name is no font-size name, so the font size takes --text-xl.
  assert.equal(tokenFor('type.size', 20, table), '--text-xl');
  // 20px is no spacing step here: --text-xl and --size-20 have the value, and neither name fits the gap family.
  assert.equal(tokenFor('layout.gap', 20, table), null);
  assert.equal(tokenFor('layout.gap', 16, table), '--spacing-4');
  // A length token never names a colour, and a colour token never names a length.
  assert.equal(tokenFor('paint.color', '#ffffff', table), '--color-white');
  assert.equal(tokenFor('paint.radius', 16, table), null);
  assert.equal(tokenFor('box.width', 320, table), null);
  assert.ok(table.every(item => item.name.startsWith('--')), 'A name that is no custom property is left out.');
  // Several names with one value: the first in sorted order wins.
  const two = tokenTable([{ name: '--spacing-b', length: '4px' }, { name: '--spacing-a', length: '4px' }]);
  assert.equal(tokenFor('layout.gap', 4, two), '--spacing-a');
  for (const [property, family] of Object.entries(TOKEN_FAMILIES)) assert.ok(family instanceof RegExp, property);
});

test('compare: tolerances, the token rule and aliases', () => {
  assert.equal(sameValue('layout.gap', 16, 17), true);
  assert.equal(sameValue('layout.gap', 16, 17.5), false);
  assert.equal(sameValue('box.width', 100, 101), true);
  assert.equal(sameValue('type.lineHeight', 1.4, 1.41), true);
  assert.equal(sameValue('type.lineHeight', 1.4, 1.42), false);
  assert.equal(sameValue('type.family', 'Example Sans', 'example sans'), false);
  assert.equal(sameValue('paint.color', '#000000', '#000001'), false);
  assert.equal(sameValue('layout.justify', 'start', 'flex-start'), false);
  assert.equal(sameValue('type.weight', 600, 601), false);
  assert.equal(sameValue('paint.borderColor', null, null), true);
  const a = normaliseRecord(raw(), table);
  const wider = tokenTable([{ name: '--spacing-4', length: '20px' }]);
  const b = normaliseRecord(raw({ columnGap: '20px' }), wider);
  // Both sides name --spacing-4, so the gap matches although the values differ.
  assert.deepEqual(compareRecords('card', a, b).filter(item => item.property === 'layout.gap'), []);
  const renamed = normaliseRecord(raw({ columnGap: '20px' }), tokenTable([{ name: '--gap-4', length: '20px' }]));
  assert.deepEqual(compareRecords('card', a, renamed).filter(item => item.property === 'layout.gap'),
    [{ part: 'card', property: 'layout.gap', kind: 'differs', a: 16, b: 20, tokenA: '--spacing-4', tokenB: '--gap-4' }]);
  assert.deepEqual(compareRecords('card', a, renamed, { '--spacing-4': '--gap-4' }).filter(item => item.property === 'layout.gap'), []);
  assert.equal(sameToken('--x', null), false);
  assert.equal(sameToken('--constructor', '--y', {}), false);
  assert.equal(sameToken('--a', '--b', { '--b': '--a' }), false, 'An alias maps side A to side B only.');
});

const snapshot = (parts) => ({ schemaVersion: 1, version: LAYOUT_VERSION, source: 'computed-style', parts });
const part = (id, records, repeat = false, count = records.length) => ({ id, repeat, count, records });

test('compare: per part match, differs, missing, and one count finding for a repeat', () => {
  const card = normaliseRecord(raw(), table);
  const a = snapshot([part('title', [card]), part('item', [card, card, card], true), part('gone', [card])]);
  const b = snapshot([part('title', [normaliseRecord(raw({ fontSize: '24px' }), table)]), part('item', [card, card, card, card], true), part('gone', [])]);
  const result = compareLayout(a, b);
  assert.deepEqual(result.parts, [{ id: 'title', state: 'differs' }, { id: 'item', state: 'differs' }, { id: 'gone', state: 'missing' }]);
  assert.deepEqual(result.differences.map(item => [item.part, item.property, item.kind]), [
    ['title', 'type.size', 'differs'], ['title', 'type.lineHeight', 'differs'], ['item', 'count', 'count'], ['gone', 'part', 'missing']]);
  assert.equal(result.differences.find(item => item.property === 'type.size').tokenA, '--text-xl');
  assert.deepEqual(result.counts, { parts: 3, match: 0, differs: 2, missing: 1, count: 1, differences: 4 });
  assert.equal(differenceMessage(result.differences[0]), 'Layout part title type.size: A 20 (--text-xl), B 24.');
  assert.equal(differenceMessage(result.differences[2]), 'Layout part item: count A 3, B 4.');
  const same = compareLayout(a, structuredClone(a));
  assert.equal(same.changed, false);
  assert.deepEqual(same.counts, { parts: 3, match: 3, differs: 0, missing: 0, count: 0, differences: 0 });
  // A repeat item that differs names its index.
  const changed = snapshot([part('title', [card]), part('item', [card, normaliseRecord(raw({ paddingTop: '20px' }), table), card], true), part('gone', [card])]);
  assert.deepEqual(compareLayout(a, changed).differences.map(item => item.part), ['item[1]']);
});

test('compare: a repeat with 0 matches on one side is a count difference, and missing only on both sides (R6.15)', () => {
  const card = normaliseRecord(raw(), table);
  const three = snapshot([part('item', [card, card, card], true)]), none = snapshot([part('item', [], true)]);
  for (const [a, b, countA, countB] of [[none, three, 0, 3], [three, none, 3, 0]]) {
    const result = compareLayout(a, b);
    assert.deepEqual(result.parts, [{ id: 'item', state: 'differs' }]);
    assert.deepEqual(result.differences, [{ part: 'item', property: 'count', kind: 'count', a: countA, b: countB }]);
    assert.deepEqual(result.counts, { parts: 1, match: 0, differs: 1, missing: 0, count: 1, differences: 1 });
  }
  const both = compareLayout(none, structuredClone(none));
  assert.deepEqual(both.parts, [{ id: 'item', state: 'missing' }]);
  assert.deepEqual(both.differences, [{ part: 'item', property: 'part', kind: 'missing', a: 'absent', b: 'absent' }]);
  // A part without repeat is missing when one side has no element.
  const single = compareLayout(snapshot([part('title', [card])]), snapshot([part('title', [])]));
  assert.deepEqual(single.parts, [{ id: 'title', state: 'missing' }]);
  assert.deepEqual(single.differences, [{ part: 'title', property: 'part', kind: 'missing', a: 'present', b: 'absent' }]);
});

test('declarations: 1 to 50 parts, unique safe IDs, bounded selectors, boolean repeat', () => {
  assert.deepEqual(normalizeLayoutParts({ parts: [{ id: 'card', selector: '.card', repeat: true }, { id: 'title', selector: 'h1', repeat: false }] }),
    { parts: [{ id: 'card', selector: '.card', repeat: true }, { id: 'title', selector: 'h1' }] });
  for (const value of [null, [], { parts: [] }, { parts: Array(51).fill(0).map((_, i) => ({ id: `p${i}`, selector: 'a' })) },
    { parts: [{ id: 'a', selector: 'a' }, { id: 'a', selector: 'b' }] }, { parts: [{ id: '../x', selector: 'a' }] }, { parts: [{ id: 'a', selector: '' }] },
    { parts: [{ id: 'a', selector: 'a\n' }] }, { parts: [{ id: 'a', selector: 'x'.repeat(2049) }] }, { parts: [{ id: 'a', selector: 'a', repeat: 'yes' }] },
    { parts: [{ id: 'a', selector: 'a', extra: 1 }] }, { parts: [{ id: 'a', selector: 'a' }], other: 1 }, { parts: [, { id: 'a', selector: 'a' }] }]) assert.throws(() => normalizeLayoutParts(value), String(JSON.stringify(value)).slice(0, 60));
  assert.deepEqual(normalizeLayoutConfig({}), {});
  assert.deepEqual(normalizeLayoutConfig({ aliases: { '--z': '--b', '--a': '--c' } }), { aliases: { '--a': '--c', '--z': '--b' } });
  for (const value of [null, { other: 1 }, { aliases: [] }, { aliases: { a: '--b' } }, { aliases: { '--a': 'b' } }, { aliases: { '--a': 7 } }]) assert.throws(() => normalizeLayoutConfig(value));
});

test('selectorBySide: a part may name its selector per side, validation is pure, and a side reads its own (#350, part C)', () => {
  const declared = normalizeLayoutParts({ parts: [{ id: 'card', selector: '.card', selectorBySide: { site: '.c', design: '[data-part=card]' }, repeat: true }, { id: 'title', selector: 'h1' }] }, ['site', 'design']);
  // The keys are sorted, so two equal maps give one stored form.
  assert.deepEqual(declared.parts[0], { id: 'card', selector: '.card', selectorBySide: { design: '[data-part=card]', site: '.c' }, repeat: true });
  assert.deepEqual(partsForSide(declared, 'design'), { parts: [{ id: 'card', selector: '[data-part=card]', repeat: true }, { id: 'title', selector: 'h1' }] });
  assert.deepEqual(partsForSide(declared, 'site').parts[0].selector, '.c');
  // A side that the map does not name falls back to the selector of the part.
  assert.deepEqual(partsForSide(declared, 'other').parts[0].selector, '.card');
  // `__proto__` and other inherited names are not entries of the map.
  assert.equal(partsForSide(normalizeLayoutParts({ parts: [{ id: 'a', selector: 'a', selectorBySide: { site: 'b' } }] }), 'toString').parts[0].selector, 'a');
  const part = selectorBySide => ({ parts: [{ id: 'a', selector: 'a', selectorBySide }] });
  for (const value of [null, [], 'x', {}, { '../x': 'a' }, { site: '' }, { site: 'a\n' }, { site: 'x'.repeat(2049) }, { site: 7 },
    Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`s${i}`, 'a']))]) assert.throws(() => normalizeLayoutParts(part(value)), JSON.stringify(value)?.slice(0, 60));
  // With the side list, an unknown side fails. Without it (a stored declaration), only the form of a key counts.
  assert.throws(() => normalizeLayoutParts(part({ elsewhere: 'a' }), ['site']), /unknown side elsewhere/);
  assert.deepEqual(normalizeLayoutParts(part({ elsewhere: 'a' })).parts[0].selectorBySide, { elsewhere: 'a' });
  const config = side => ({ schemaVersion: 1, sides: { site: { origin: 'http://127.0.0.1:1' } }, viewports: [{ id: 'wide', width: 800, height: 600 }],
    targets: [{ id: 'home', kind: 'page', path: '/', layout: part({ [side]: '.x' }) }] });
  assert.equal(normalizeConfig(config('site')).targets[0].layout.parts[0].selectorBySide.site, '.x');
  assert.throws(() => normalizeConfig(config('nowhere')), /unknown side nowhere/);
  // A declaration without the key normalises to the same object as before.
  assert.deepEqual(normalizeLayoutParts({ parts: [{ id: 'a', selector: 'a' }] }), { parts: [{ id: 'a', selector: 'a' }] });
});

test('a stored layout file is untrusted: any shape outside the bounds refuses the whole file', () => {
  const record = normaliseRecord(raw(), table);
  const good = snapshot([part('card', [record], true), part('title', [record])]);
  const copy = validateLayoutSnapshot(good);
  assert.deepEqual(copy, good);
  good.parts[0].records[0].box.width = 1;
  assert.notEqual(copy.parts[0].records[0].box.width, 1, 'The reader returns a copy.');
  const bad = [
    { ...good, version: '0.0.1' }, { ...good, source: 'dom' }, { ...good, extra: 1 }, { ...good, parts: [] },
    snapshot([part('a', [record]), part('a', [record])]),
    snapshot([part('a', [record, record])]),
    snapshot([part('a', [record], true, 2)]),
    snapshot([part('a', Array(51).fill(record), true)]),
    snapshot([{ ...part('a', [record]), count: -1 }]),
    snapshot([part('a', [{ ...record, paint: { ...record.paint, color: 'RED' } }])]),
    snapshot([part('a', [{ ...record, paint: { ...record.paint, color: '#ff0000ff' } }])]),
    snapshot([part('a', [{ ...record, paint: { ...record.paint, color: ' #ff0000' } }])]),
    snapshot([part('a', [{ ...record, paint: { ...record.paint, background: 'x'.repeat(201) } }])]),
    snapshot([part('a', [{ ...record, tokens: { 'box.width': '--x' } }])]),
    snapshot([part('a', [{ ...record, tokens: { 'paint.color': 'x' } }])]),
    snapshot([part('a', [{ ...record, box: { width: Infinity, height: 1 } }])]),
    snapshot([part('a', [{ ...record, type: { ...record.type, family: 'x'.repeat(201) } }])]),
    snapshot([part('a', [{ ...record, layout: { ...record.layout, padding: [1, 2, 3] } }])]),
    snapshot([part('a', [{ ...record, extra: {} }])]),
    JSON.parse('{"schemaVersion":1,"version":"1.0.0","source":"computed-style","parts":[{"id":"a","repeat":false,"count":1,"records":[{"box":{"width":1,"height":1},"layout":{"display":"block","direction":null,"wrap":null,"justify":null,"align":null,"gap":null,"padding":[0,0,0,0]},"type":{"family":null,"size":null,"weight":null,"lineHeight":null,"letterSpacing":null},"paint":{"color":null,"background":null,"borderWidth":null,"borderColor":null,"radius":null},"tokens":{"__proto__":"--x"}}]}]}'),
  ];
  for (const value of bad) assert.throws(() => validateLayoutSnapshot(value));
  // A repeat may count more elements than it stores: the first 50 are kept.
  assert.equal(validateLayoutSnapshot(snapshot([part('a', Array(50).fill(record), true, 80)])).parts[0].count, 80);
});

test('a radius above the bound is stored as the bound, so two fully rounded corners match (#384, R6.14)', () => {
  assert.equal(MAX_NUMBER, 1_000_000);
  assert.equal(radius('1000000px'), MAX_NUMBER);
  assert.equal(radius('999999.999px'), 999999.999, 'A radius at or below the bound keeps its 3 decimals.');
  assert.equal(radius('1000000.001px'), MAX_NUMBER);
  // `calc(infinity * 1px)` computes to 33554400px in Chromium.
  assert.equal(radius('33554400px'), MAX_NUMBER);
  assert.equal(radius('1e300px'), MAX_NUMBER);
  assert.equal(radius('1e400px'), null, 'A value that is not finite stays unmeasured.');
  assert.equal(radius('8px'), 8);
  // CSS has no negative radius, so only the upper bound applies: a negative value is not changed.
  assert.equal(radius('-2000000px'), -2000000);
  // Two radii above the bound have one stored form, so they compare equal, and the file validates.
  const full = normaliseRecord(raw({ borderTopLeftRadius: '33554400px' }), table);
  const other = normaliseRecord(raw({ borderTopLeftRadius: '2000000px' }), table);
  assert.equal(full.paint.radius, MAX_NUMBER);
  assert.deepEqual(compareRecords('pill', full, other), []);
  assert.deepEqual(validateLayoutSnapshot(snapshot([part('pill', [full])])).parts[0].records[0], full);
  // A radius token above the bound takes the same stored form, so it still names a fully rounded corner.
  assert.equal(normaliseRecord(raw({ borderTopLeftRadius: '33554400px' }), tokenTable([{ name: '--radius-full', length: '33554400px', colour: null }])).tokens['paint.radius'], '--radius-full');
});

test('only a radius takes the bound: every other number above it stays, and the reader refuses the file (#384, R6.14)', () => {
  // A length that is no radius keeps its value. Failed evidence never becomes a match (vision principle 1, R8.7).
  assert.equal(length('33554400px'), 33554400);
  const cases = [
    ['box.height', { rect: { width: 100, height: 1_200_000 } }],
    ['layout.gap', { columnGap: '2000000px' }],
    ['layout.padding[0]', { paddingTop: '2000000px' }],
    ['type.letterSpacing', { letterSpacing: '2000000px' }],
    ['paint.borderWidth', { borderTopWidth: '2000000px' }],
    ['box.width', { rect: { width: 1_200_000, height: 48 } }],
    ['type.size', { fontSize: '2000000px' }],
    ['type.weight', { fontWeight: '2000000' }],
    // A line height of 2000px over a font size of 0.001px is a ratio of 2000000.
    ['type.lineHeight', { fontSize: '0.001px', lineHeight: '2000px' }],
  ];
  for (const [property, changes] of cases) {
    const record = normaliseRecord(raw(changes), table);
    const [group, key] = property.replace(/\[\d\]$/, '').split('.');
    assert.ok(Math.abs([record[group][key]].flat()[0]) > MAX_NUMBER, `${property} is stored unbounded.`);
    assert.throws(() => validateLayoutSnapshot(snapshot([part('box', [record])])), new RegExp(`part box, property ${property.replace(/[[\]]/g, '\\$&')}, value`), property);
  }
  // Two box heights above the bound are not made equal: each record keeps its own value.
  const a = normaliseRecord(raw({ rect: { width: 100, height: 1_200_000 } }), table);
  const b = normaliseRecord(raw({ rect: { width: 100, height: 2_400_000 } }), table);
  assert.equal(a.box.height, 1_200_000);
  assert.notDeepEqual(compareRecords('box', a, b), []);
  // A token that is no radius keeps its length, so it never names a value it does not have.
  const tokens = tokenTable([{ name: '--spacing-huge', length: '33554400px', colour: null }, { name: '--radius-full', length: '33554400px', colour: null }]);
  assert.equal(tokens.find(item => item.name === '--spacing-huge').length, 33554400);
  assert.equal(tokenFor('layout.gap', MAX_NUMBER, tokens), null);
  assert.equal(tokenFor('paint.radius', MAX_NUMBER, tokens), '--radius-full');
  // A name that fits the radius family and another family takes the bound only for the radius.
  // For the gap and the size it keeps its own length, so it names no value it does not have.
  const both = tokenTable([{ name: '--gap-radius', length: '33554400px', colour: null }, { name: '--text-rounded', length: '33554400px', colour: null }]);
  assert.equal(tokenFor('layout.gap', MAX_NUMBER, both), null);
  assert.equal(tokenFor('type.size', MAX_NUMBER, both), null);
  assert.equal(tokenFor('layout.gap', 33554400, both), '--gap-radius');
  assert.equal(tokenFor('paint.radius', MAX_NUMBER, both), '--gap-radius');
});

test('known gap: the record reads only the top-left radius, so two boxes with another large corner can match (owner decision, 2026-11-11, #384)', () => {
  // When the corners overflow a side, CSS scales all radii of a box by one factor. In Chromium a 400x400 box with a
  // top-left radius of 3000000px renders differently from one with 2000000px when another corner, adjacent or opposite,
  // is large against the box (500000px or more). Both top-left radii store the bound.
  // This test pins the documented behaviour, so a change to it is deliberate.
  const a = normaliseRecord(raw({ borderTopLeftRadius: '3000000px' }), table);
  const b = normaliseRecord(raw({ borderTopLeftRadius: '2000000px' }), table);
  assert.equal(a.paint.radius, MAX_NUMBER);
  assert.deepEqual(compareRecords('pill', a, b), []);
});

test('a refused layout file names the part, the property and the value, and is still refused as a whole (#384, R6.14)', () => {
  const record = normaliseRecord(raw(), table);
  const refusal = value => { try { validateLayoutSnapshot(value); } catch (error) { return error; } assert.fail('The file was accepted.'); };
  const pill = { ...record, paint: { ...record.paint, radius: 33554400 } };
  const error = refusal(snapshot([part('text', [record]), part('pill', [pill])]));
  assert.equal(error.code, INVALID_LAYOUT);
  assert.equal(error.message, 'Invalid layout snapshot: part pill, property paint.radius, value 33554400 (the bound is 1000000).');
  // A repeat names the index of the record.
  assert.equal(refusal(snapshot([part('card', [record, pill], true)])).message,
    'Invalid layout snapshot: part card[1], property paint.radius, value 33554400 (the bound is 1000000).');
  assert.equal(refusal(snapshot([part('a', [{ ...record, layout: { ...record.layout, padding: [0, 0, -2e6, 0] } }])])).message,
    'Invalid layout snapshot: part a, property layout.padding[2], value -2000000 (the bound is 1000000).');
  // Text from the file never enters the message: a bad part ID gives its index, a bad value gives its type.
  assert.equal(refusal(snapshot([part('<script>', [record])])).message, 'Invalid layout snapshot: part at index 0 has an invalid shape.');
  assert.equal(refusal(snapshot([part('a', [{ ...record, paint: { ...record.paint, color: 'RED<b>' } }])])).message,
    'Invalid layout snapshot: part a, property paint.color, value a string.');
  assert.equal(refusal(snapshot([part('a', [{ ...record, paint: { ...record.paint, radius: {} } }])])).message,
    'Invalid layout snapshot: part a, property paint.radius, value an object.');
  assert.equal(refusal(snapshot([part('a', [{ ...record, paint: { ...record.paint, radius: true } }])])).message,
    'Invalid layout snapshot: part a, property paint.radius, value a boolean.');
  assert.equal(refusal(snapshot([part('a', [{ ...record, box: { width: Infinity, height: 1 } }])])).message,
    'Invalid layout snapshot: part a, property box.width, value Infinity.');
  assert.equal(refusal(snapshot([part('a', [{ ...record, extra: {} }])])).message, 'Invalid layout snapshot: part a, property record.');
  assert.equal(refusal({ schemaVersion: 2 }).message, 'Invalid layout snapshot.');
});

test('the snapshot builder turns raw page values into the stored shape', () => {
  const result = layoutSnapshot({ parts: [{ id: 'card', repeat: true, count: 2, raw: [raw(), raw({ columnGap: '8px' })] }],
    tokens: [{ name: '--spacing-2', length: '8px', colour: null }] });
  assert.equal(validateLayoutSnapshot(result).parts[0].records[1].tokens['layout.gap'], '--spacing-2');
  assert.equal(result.parts[0].records[0].tokens['layout.gap'], undefined);
});

// #725: the old number pattern tried each split of a run of digits, so the time grew with the square of its length.
test('#725: a long run of digits in a colour or a length takes linear time', () => {
	const cost = (size) => {
		const digits = '1'.repeat(size), start = process.cpuUsage();
		assert.equal(colour(`rgb(${digits}x 0 0)`).length, 200);
		assert.equal(length(`${digits}x`), null);
		const { user, system } = process.cpuUsage(start);
		return (user + system) / 1000;
	};
	// The old pattern needed about 40 seconds for each of the two values.
	assert.ok(cost(200_000) < 5000, 'the parse takes less than five seconds');
	for (const [text, expected] of [['12px', 12], ['-1.5px', -1.5], ['.5px', 0.5], ['1e2px', 100], ['1.px', null], ['.px', null], ['1.2.3px', null], ['--1px', null]]) assert.equal(length(text), expected, text);
});
