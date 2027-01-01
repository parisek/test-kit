import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, crc32 } from 'node:zlib';
import { checkPng, PIXEL_LIMIT } from '../../src/artifacts/png.js';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pngOf = chunks => Buffer.concat([SIGNATURE, ...chunks.map(([type, data]) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
})]);
const ihdr = (width, height, { interlaced = false, depth = 8, colorType = 6 } = {}) => {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0); data.writeUInt32BE(height, 4); data[8] = depth; data[9] = colorType; data[12] = interlaced ? 1 : 0;
  return ['IHDR', data];
};
const idat = bytes => ['IDAT', deflateSync(Buffer.alloc(bytes))];
const end = ['IEND', Buffer.alloc(0)];

// #726: `pngjs` inflates an interlaced file without a maximum.
test('#726: an interlaced PNG with more data than its size allows is refused before the decode', () => {
  const bomb = pngOf([ihdr(1, 1, { interlaced: true }), idat(20_000_000), end]);
  assert.ok(bomb.length < 30_000, 'the file is small');
  assert.throws(() => checkPng(bomb), /more image data than its size allows/);
  assert.throws(() => checkPng(pngOf([ihdr(1, 1, { interlaced: true }), ['IDAT', Buffer.from('no zlib data')], end])), /cannot be read/);
});

test('#726: a valid interlaced PNG still passes, and pngjs decodes it', async t => {
  // The rows of the seven Adam7 passes of an 8 x 8 image in RGBA: 15 rows with one filter byte each, and 64 pixels of 4 bytes.
  const valid = pngOf([ihdr(8, 8, { interlaced: true }), idat(15 + 64 * 4), end]);
  assert.doesNotThrow(() => checkPng(valid));
  // Passes that hold no pixel have no row: 1 x 1 is one row of one pixel.
  assert.doesNotThrow(() => checkPng(pngOf([ihdr(1, 1, { interlaced: true }), idat(5), end])));
  let PNG;
  try { ({ PNG } = await import('pngjs')); } catch { t.skip('pngjs is not installed'); return; }
  const image = PNG.sync.read(valid);
  assert.deepEqual([image.width, image.height, image.data.length], [8, 8, 256]);
});

test('#726: a second header, a large palette and a large canvas are refused', () => {
  assert.throws(() => checkPng(pngOf([ihdr(1, 1), ihdr(10_000, 10_000), idat(5), end])), /more than one IHDR/);
  assert.throws(() => checkPng(pngOf([ihdr(10_000, 10_000), idat(5), end])), /exceeds the pixel limit/);
  assert.equal(PIXEL_LIMIT, 40_000_000);
  // `pngjs` makes one array for each palette entry.
  const palette = size => ['PLTE', Buffer.alloc(size)];
  assert.throws(() => checkPng(pngOf([ihdr(1, 1, { colorType: 3 }), palette(769), idat(2), end])), /palette is not valid/);
  assert.throws(() => checkPng(pngOf([ihdr(1, 1, { colorType: 3 }), palette(3), palette(3), idat(2), end])), /palette is not valid/);
  assert.doesNotThrow(() => checkPng(pngOf([ihdr(1, 1, { colorType: 3 }), palette(768), idat(2), end])));
});
