import { describe, expect, it } from 'vitest';
import { THEME_KEY, nextTheme, readTheme, writeTheme } from './theme.js';

const memory = () => {
	const map = new Map();
	return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};
const blocked = {
	getItem() { throw new Error('SecurityError'); },
	setItem() { throw new Error('SecurityError'); },
};

describe('theme (R10.28, R10.9)', () => {
	it('keeps the 1.x storage key', () => expect(THEME_KEY).toBe('test-kit-theme'));
	it('reads light unless dark is stored', () => {
		const s = memory();
		expect(readTheme(s)).toBe('light');
		s.setItem(THEME_KEY, 'dark');
		expect(readTheme(s)).toBe('dark');
		s.setItem(THEME_KEY, '<b>');
		expect(readTheme(s)).toBe('light');
	});
	it('works when storage is blocked or missing', () => {
		expect(readTheme(blocked)).toBe('light');
		expect(() => writeTheme(blocked, 'dark')).not.toThrow();
		expect(readTheme(undefined)).toBe('light');
	});
	it('toggles', () => {
		expect(nextTheme('light')).toBe('dark');
		expect(nextTheme('dark')).toBe('light');
	});
});
