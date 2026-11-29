// The path of a Home thumbnail (R10.13, #391). Pure: the index writer and the viewer share it (R4.4).
// A relative PNG path inside the report directory: segments of [A-Za-z0-9_.-], no empty, `.` or `..` segment.
export function previewPathOk(src) {
  if (typeof src !== 'string' || src.length > 512 || !src.endsWith('.png')) return false;
  return src.split('/').every(part => /^[A-Za-z0-9_.-]+$/.test(part) && part !== '.' && part !== '..');
}
