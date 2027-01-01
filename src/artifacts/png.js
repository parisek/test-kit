// The checks of an untrusted PNG before a decoder allocates memory (#726, R11.10). Pure (R4.4).
import { inflateSync } from 'node:zlib';

export const PIXEL_LIMIT = 40_000_000;
// `pngjs` decodes 16-bit samples into two bytes each, so such an image takes twice the memory for each pixel (#738).
const DEEP_PIXEL_LIMIT = PIXEL_LIMIT / 2;
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// The height limit of a capture and of a design image (`assertImageBounds`). `pngjs` makes one buffer for each row.
const MAX_HEIGHT = 30_000;
// A usual encoder writes chunks of 8 KB or more, so the largest allowed file holds about 10,000.
const MAX_CHUNKS = 100_000;
const MAX_PALETTE_BYTES = 768;
// Some encoders add bytes after the last row. They cost no memory worth a refusal.
const SPARE_BYTES = 65_536;
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
// The bit depths that PNG defines for each color type. `pngjs` inflates an interlaced file before it refuses another one,
// and an invalid depth would raise the size limit of that data (#738).
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
// The seven passes of Adam7 as [first column, first row, column step, row step].
const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

// The first chunk must be IHDR, and no later chunk may be IHDR: a decoder can take its size from a second header.
function readChunks(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 33 || !bytes.subarray(0, 8).equals(SIGNATURE)) throw new Error('The image is not a PNG.');
  let header = null, palettes = 0, chunks = 0;
  const data = [];
  for (let at = 8; at + 8 <= bytes.length;) {
    const length = bytes.readUInt32BE(at), type = bytes.toString('latin1', at + 4, at + 8);
    if (++chunks > MAX_CHUNKS) throw new Error('The PNG has too many chunks.');
    if (header === null && (type !== 'IHDR' || length !== 13)) throw new Error('The PNG does not start with one IHDR chunk.');
    if (type === 'IHDR' && header !== null) throw new Error('The PNG has more than one IHDR chunk.');
    if (type === 'IHDR') header = { width: bytes.readUInt32BE(at + 8), height: bytes.readUInt32BE(at + 12), depth: bytes[at + 16], colorType: bytes[at + 17], interlaced: bytes[at + 20] !== 0 };
    // `pngjs` makes one array for each palette entry and adds a second palette to the first.
    if (type === 'PLTE' && (length > MAX_PALETTE_BYTES || ++palettes > 1)) throw new Error('The PNG palette is not valid.');
    if (type === 'IDAT' && header.interlaced) data.push(bytes.subarray(at + 8, at + 8 + length));
    if (type === 'IEND') break;
    at += 12 + length;
  }
  return { ...header, data };
}

export function pngPixels(bytes) {
  const { width, height } = readChunks(bytes);
  return width * height;
}

function interlacedBytes({ width, height, depth, colorType }) {
  const bits = depth * CHANNELS[colorType];
  let total = 0;
  for (const [x, y, dx, dy] of PASSES) {
    const columns = Math.ceil((width - x) / dx), rows = Math.ceil((height - y) / dy);
    if (columns > 0 && rows > 0) total += rows * (1 + Math.ceil(columns * bits / 8));
  }
  return total;
}

// Throws for a PNG that a decoder must not read. `pngjs` inflates an interlaced file without a maximum, so the image
// data of such a file is inflated here first, with the size that its header allows. A design PNG can be interlaced.
export function checkPng(bytes) {
  const png = readChunks(bytes);
  if (!png.width || !png.height) throw new Error('The PNG has no pixels.');
  if (!DEPTHS[png.colorType]?.includes(png.depth)) throw new Error('The PNG has an invalid bit depth or color type.');
  if (png.height > MAX_HEIGHT) throw new Error(`The PNG is higher than ${MAX_HEIGHT} pixels.`);
  if (png.width * png.height > PIXEL_LIMIT) throw new Error('PNG exceeds the pixel limit.');
  if (png.depth > 8 && png.width * png.height > DEEP_PIXEL_LIMIT) throw new Error('The PNG has 16 bits for each sample and exceeds the pixel limit of 20 million. Export it with 8 bits.');
  if (!png.interlaced) return;
  try { inflateSync(Buffer.concat(png.data), { maxOutputLength: interlacedBytes(png) + SPARE_BYTES }); }
  catch (error) { throw new Error(error?.code === 'ERR_BUFFER_TOO_LARGE' ? 'The PNG holds more image data than its size allows.' : 'The PNG image data cannot be read.'); }
}
