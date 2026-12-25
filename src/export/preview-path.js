// The path of a Home thumbnail (R10.13, #391). Pure: the index writer and the viewer share it (R4.4).
// A relative PNG path inside the report directory: segments of [A-Za-z0-9_.-], no empty, `.` or `..` segment.
export function previewPathOk(src) {
  if (typeof src !== 'string' || src.length > 512 || !src.endsWith('.png')) return false;
  return src.split('/').every(part => /^[A-Za-z0-9_.-]+$/.test(part) && part !== '.' && part !== '..');
}

// R10.13: the point of a thumbnail that shows the change, in whole percent of the difference image. It is the
// centre of the topmost region with at least 10 % of the changed pixels of the largest region (the first on a tie):
// inserted content shifts the rest of a page down, so the largest region is often the shifted rest (#563). The canvas is the larger width and height
// of the two screenshots, as the comparison pads them. Null when the size or the regions are not usable.
export function previewFocus(diff) {
  const a = diff?.size?.a, b = diff?.size?.b;
  const ok = (n) => Number.isInteger(n) && n > 0;
  if (!ok(a?.width) || !ok(a?.height) || !ok(b?.width) || !ok(b?.height) || !Array.isArray(diff.regions)) return null;
  const width = Math.max(a.width, b.width), height = Math.max(a.height, b.height);
  const usable = [];
  for (const region of diff.regions) {
    const { x, y, width: w, height: h, pixels } = region ?? {};
    if (![x, y, w, h, pixels].every((n) => Number.isInteger(n) && n >= 0) || w < 1 || h < 1 || x + w > width || y + h > height) continue;
    usable.push({ x, y, w, h, pixels });
  }
  if (!usable.length) return null;
  const largest = usable.reduce((max, region) => Math.max(max, region.pixels), 0);
  const best = usable.filter((region) => region.pixels * 10 >= largest).reduce((top, region) => (region.y < top.y ? region : top));
  return { x: Math.round(100 * (best.x + best.w / 2) / width), y: Math.round(100 * (best.y + best.h / 2) / height) };
}
