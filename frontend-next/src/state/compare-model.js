// Pure model of the screenshot comparison (R10.31, R4.4): modes, zoom, changed areas, blink and sync scroll.
// `diff.regions` is untrusted report data: only finite, non-negative numbers are drawn, at most 50 areas.

export const MODE_LIST = [
	{ id: 'side-by-side', label: 'Side by side' },
	{ id: 'slider', label: 'Slider' },
	{ id: 'difference', label: 'Difference' },
	{ id: 'blink', label: 'Blink' },
];
export const ZOOMS = [{ id: 'fit', label: 'Fit' }, { id: '100', label: '100 %' }, { id: '200', label: '200 %' }];
// R10.31: Blink switches the images at most twice per second.
export const BLINK_MS = 500;
export const MAX_REGIONS = 50;

const number = (value) => Number.isFinite(value) && value >= 0;

// The changed areas of `diff.regions` that can be drawn, in report order.
export function regionsOf(diff) {
	const entries = diff?.regions;
	if (!Array.isArray(entries)) return [];
	return entries.slice(0, MAX_REGIONS).flatMap((region) => {
		if (!region || typeof region !== 'object' || Array.isArray(region)) return [];
		const box = { x: region.x, y: region.y, width: region.width ?? region.w, height: region.height ?? region.h };
		if (![box.x, box.y, box.width, box.height].every(number)) return [];
		const unit = region.unit === undefined ? 'px' : region.unit;
		if (typeof unit !== 'string' || !/^[a-z%]{1,8}$/.test(unit)) return [];
		return [{ ...box, unit, pixels: Number.isSafeInteger(region.pixels) && region.pixels >= 0 ? region.pixels : null }];
	});
}

// The areas of `diff.regions` that the list leaves out: past the limit of 50 or not readable (principle 9).
export function regionsLeftOut(diff) {
	const entries = diff?.regions;
	return Array.isArray(entries) ? entries.length - regionsOf(diff).length : 0;
}

// One changed area in words (R10.31: the legend names each area in words, never by color only).
export function regionText(region, index) {
	const pixels = region.pixels === null ? '' : `, ${region.pixels} changed pixels`;
	const u = region.unit;
	return `Area ${index + 1}: from the left ${region.x} ${u}, from the top ${region.y} ${u}, ${region.width} × ${region.height} ${u}${pixels}`;
}

// The comparison canvas: the larger width and the larger height of A and B (R8.18, as for `preview.focus`).
export function canvasOf(sizes) {
	if (!sizes) return null;
	return { width: Math.max(sizes.a.width, sizes.b.width), height: Math.max(sizes.a.height, sizes.b.height) };
}

// The box of an area in percent of the canvas, or null when the area cannot be drawn: no canvas, a unit other
// than px, or an area that leaves the canvas. The list in words still names such an area.
export function regionBox(region, canvas) {
	if (!canvas || region.unit !== 'px') return null;
	if (region.x + region.width > canvas.width || region.y + region.height > canvas.height) return null;
	const pct = (value, total) => `${(100 * value) / total}%`;
	return { left: pct(region.x, canvas.width), top: pct(region.y, canvas.height), width: pct(region.width, canvas.width), height: pct(region.height, canvas.height) };
}

// Marks fit A and B only when both have the size of the canvas; the Difference image always has it.
export const sameSize = (sizes) => Boolean(sizes) && sizes.a.width === sizes.b.width && sizes.a.height === sizes.b.height;

// The CSS width of an image at a zoom level: Fit uses the column, 100 % and 200 % the recorded pixel width.
export function zoomWidth(zoom, width) {
	if (zoom === 'fit' || !(width > 0)) return '100%';
	return `${width * (zoom === '200' ? 2 : 1)}px`;
}

// R10.31 sync scroll: the scroll position of the other frame at the same ratio of its height.
export function syncedScroll(from, to) {
	const range = from.scrollHeight - from.clientHeight;
	const other = to.scrollHeight - to.clientHeight;
	if (!(range > 0) || !(other > 0)) return 0;
	return Math.round((from.scrollTop / range) * other);
}

// R10.31 key s: toggles sync scroll. WCAG 2.1.4: the key acts only while the focus is inside the comparison, and never
// in a form control or a frame (PRODUCT.md, the space bar rule of R10.17), never with a modifier and never on repeat.
export function isSyncKey(event) {
	if (!event || event.key !== 's' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
	const target = event.target;
	if (target?.isContentEditable) return false;
	return !['INPUT', 'SELECT', 'TEXTAREA', 'IFRAME'].includes(target?.tagName);
}
