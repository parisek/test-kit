import { describe, expect, it } from 'vitest';
import { canvasOf, isSyncKey, regionBox, regionsLeftOut, sameSize, regionText, regionsOf, syncedScroll, zoomWidth } from './compare-model.js';

describe('compare model (R10.31)', () => {
	it('keeps only drawable areas, at most 50', () => {
		const regions = regionsOf({ regions: [{ x: 1, y: 2, w: 3, h: 4, pixels: 9 }, { x: -1, y: 0, width: 1, height: 1 }, 'x', null, { x: 0, y: 0, width: 1, height: Number.NaN }] });
		expect(regions).toEqual([{ x: 1, y: 2, width: 3, height: 4, unit: 'px', pixels: 9 }]);
		expect(regionsOf({ regions: [{ x: 0, y: 0, width: 1, height: 1, unit: '<b>' }, { x: 0, y: 0, width: 1, height: 1, unit: 'css' }] })).toEqual([{ x: 0, y: 0, width: 1, height: 1, unit: 'css', pixels: null }]);
		expect(regionsOf({ regions: Array.from({ length: 60 }, () => ({ x: 0, y: 0, width: 1, height: 1 })) })).toHaveLength(50);
		expect(regionsOf(null)).toEqual([]);
		expect(regionsLeftOut({ regions: [{ x: 1, y: 2, w: 3, h: 4 }, null, ...Array.from({ length: 55 }, () => ({ x: 0, y: 0, width: 1, height: 1 }))] })).toBe(8);
		expect(regionsLeftOut(null)).toBe(0);
	});
	it('names an area in words and places it in percent of the image', () => {
		const region = { x: 10, y: 20, width: 30, height: 40, unit: 'px', pixels: 5 };
		expect(regionText(region, 0)).toBe('Area 1: from the left 10 px, from the top 20 px, 30 × 40 px, 5 changed pixels');
		expect(regionText({ ...region, pixels: null }, 1)).toBe('Area 2: from the left 10 px, from the top 20 px, 30 × 40 px');
		expect(regionBox(region, { width: 100, height: 200 })).toEqual({ left: '10%', top: '10%', width: '30%', height: '20%' });
		expect(regionBox(region, null)).toBeNull();
		expect(regionBox({ ...region, unit: 'css' }, { width: 100, height: 200 })).toBeNull();
		expect(regionBox({ ...region, x: 90 }, { width: 100, height: 200 })).toBeNull();
	});
	it('takes the larger width and height as the canvas', () => {
		const sizes = { a: { width: 390, height: 1000 }, b: { width: 400, height: 900 } };
		expect(canvasOf(sizes)).toEqual({ width: 400, height: 1000 });
		expect(canvasOf(null)).toBeNull();
		expect(sameSize(sizes)).toBe(false);
		expect(sameSize({ a: sizes.a, b: sizes.a })).toBe(true);
		expect(sameSize(null)).toBe(false);
	});
	it('sizes the image by zoom level', () => {
		expect(zoomWidth('fit', 390)).toBe('100%');
		expect(zoomWidth('100', 390)).toBe('390px');
		expect(zoomWidth('200', 390)).toBe('780px');
		expect(zoomWidth('200', null)).toBe('100%');
	});
	it('scrolls the other frame to the same ratio of its height', () => {
		expect(syncedScroll({ scrollTop: 50, scrollHeight: 200, clientHeight: 100 }, { scrollHeight: 400, clientHeight: 100 })).toBe(150);
		expect(syncedScroll({ scrollTop: 0, scrollHeight: 100, clientHeight: 100 }, { scrollHeight: 400, clientHeight: 100 })).toBe(0);
	});
	it('reads the key s only without a modifier and outside form controls and frames (R10.31)', () => {
		const div = { tagName: 'DIV' };
		expect(isSyncKey({ key: 's', target: div })).toBe(true);
		expect(isSyncKey({ key: 'S', target: div }), 'Caps Lock').toBe(true);
		expect(isSyncKey({ key: 'S', target: div, shiftKey: true })).toBe(false);
		expect(isSyncKey({ key: 's', target: div, ctrlKey: true })).toBe(false);
		expect(isSyncKey({ key: 's', target: div, repeat: true })).toBe(false);
		for (const tagName of ['INPUT', 'SELECT', 'TEXTAREA', 'IFRAME']) expect(isSyncKey({ key: 's', target: { tagName } })).toBe(false);
		expect(isSyncKey({ key: 's', target: { tagName: 'BUTTON' } }), 'a mode or zoom button keeps the key s (R10.29)').toBe(true);
		expect(isSyncKey({ key: 's', target: { tagName: 'DIV', isContentEditable: true } })).toBe(false);
	});
});
