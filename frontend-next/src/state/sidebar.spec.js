import { describe, expect, it } from 'vitest';
import { SIDEBAR_KEY, readSidebar, writeSidebar } from './sidebar.js';

const memory = (entries = {}) => {
	const data = new Map(Object.entries(entries));
	return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
};
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };

describe('the components panel setting (R10.72, R10.28, R10.9)', () => {
	it('uses the key and the values of the 1.x side list', () => {
		expect(SIDEBAR_KEY).toBe('test-kit-sidebar');
		const storage = memory();
		writeSidebar(storage, false);
		expect([storage.getItem('test-kit-sidebar'), readSidebar(storage)]).toEqual(['hidden', false]);
		writeSidebar(storage, true);
		expect([storage.getItem('test-kit-sidebar'), readSidebar(storage, true)]).toEqual(['visible', true]);
	});
	it('starts shown, and hidden in a narrow window, when no choice is stored', () => {
		expect([readSidebar(memory()), readSidebar(memory(), true), readSidebar(undefined, true)]).toEqual([true, false, false]);
	});
	it('works with blocked storage', () => {
		expect(readSidebar(blocked)).toBe(true);
		expect(() => writeSidebar(blocked, false)).not.toThrow();
	});
});
