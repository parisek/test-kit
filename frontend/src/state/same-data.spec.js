import { describe, expect, it } from 'vitest';
import { sameData } from './same-data.js';

describe('sameData', () => {
	it('compares the data and not the objects', () => {
		const data = { a: [1, 'x', null, { b: true }], c: {} };
		expect(sameData(data, structuredClone(data))).toBe(true);
		for (const other of [{ a: [1, 'x', null, { b: false }], c: {} }, { a: [1, 'x', null, { b: true }] }, { a: [1, 'x', null, { b: true }], c: [] }, { a: [1, 'x', null, { b: true }], d: {} }, null, 'x']) expect(sameData(data, other)).toBe(false);
	});
	it('compares a value nested without a limit', () => {
		const nested = (end) => { let value = end; for (let i = 0; i < 100000; i++) value = [value]; return value; };
		expect(sameData(nested(1), nested(1))).toBe(true);
		expect(sameData(nested(1), nested(2))).toBe(false);
	});
});
