import { describe, expect, it } from 'vitest';
import { createViewer, screenOf } from './viewer.js';

describe('action list (R10.7)', () => {
	it('opens Runs for an empty hash and names no screen for an unknown one', () => {
		expect(screenOf('')).toBe('runs');
		expect(screenOf('#tests')).toBe('tests');
		expect(screenOf('#live')).toBe('live');
		expect(screenOf('#javascript:alert(1)')).toBe(null);
		expect(screenOf('#r-report/evidence')).toBe(null);
		expect(screenOf(undefined)).toBe('runs');
	});
	it('changes state only through dispatch', () => {
		const stored = new Map();
		const storage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) };
		const { state, dispatch } = createViewer({ storage, hash: '#tests' });
		expect(state).toMatchObject({ theme: 'light', screen: 'tests' });
		dispatch('theme');
		expect(state.theme).toBe('dark');
		expect(stored.get('test-kit-theme')).toBe('dark');
		dispatch('hash', '#live');
		expect(state.screen).toBe('live');
		dispatch('unknown');
		expect(state).toMatchObject({ theme: 'dark', screen: 'live' });
	});
});
