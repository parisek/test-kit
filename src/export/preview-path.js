// The path of a Home thumbnail (R10.13, #391). Pure: the index writer and the viewer share it (R4.4).
// A relative PNG path inside the report directory: segments of [A-Za-z0-9_.-], no empty, `.` or `..` segment.
export function previewPathOk(src) {
  if (typeof src !== 'string' || src.length > 512 || !src.endsWith('.png')) return false;
  return src.split('/').every(part => /^[A-Za-z0-9_.-]+$/.test(part) && part !== '.' && part !== '..');
}

// R10.13: the point of a thumbnail that shows the change, in whole percent of the difference image. It is the
// centre of the region with the most changed pixels (the first on a tie). The canvas is the larger width and height
// of the two screenshots, as the comparison pads them. Null when the size or the regions are not usable.
export function previewFocus(diff) {
  const a = diff?.size?.a, b = diff?.size?.b;
  const ok = (n) => Number.isInteger(n) && n > 0;
  if (!ok(a?.width) || !ok(a?.height) || !ok(b?.width) || !ok(b?.height) || !Array.isArray(diff.regions)) return null;
  const width = Math.max(a.width, b.width), height = Math.max(a.height, b.height);
  let best = null;
  for (const region of diff.regions) {
    const { x, y, width: w, height: h, pixels } = region ?? {};
    if (![x, y, w, h, pixels].every((n) => Number.isInteger(n) && n >= 0) || w < 1 || h < 1 || x + w > width || y + h > height) continue;
    if (!best || pixels > best.pixels) best = { x, y, w, h, pixels };
  }
  if (!best) return null;
  return { x: Math.round(100 * (best.x + best.w / 2) / width), y: Math.round(100 * (best.y + best.h / 2) / height) };
}
