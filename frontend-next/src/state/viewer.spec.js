import { describe, expect, it } from 'vitest';
import { createViewer, screenOf } from './viewer.js';

describe('action list (R10.7)', () => {
	it('maps every hash to a navigation item; an unknown hash opens Runs (R10.26)', () => {
		expect(screenOf('')).toBe('runs');
		expect(screenOf('#tests')).toBe('tests');
		expect(screenOf('#page/home')).toBe('tests');
		expect(screenOf('#live')).toBe('live');
		expect(screenOf('#javascript:alert(1)')).toBe('runs');
		expect(screenOf('#r-report/evidence')).toBe('runs');
		expect(screenOf(undefined)).toBe('runs');
	});
	it('keeps the route and its notice in state', () => {
		const { state, dispatch } = createViewer({ hash: '#bogus' });
		expect(state.route).toMatchObject({ screen: 'runs' });
		expect(state.route.notice).toMatch(/Runs opens instead/);
		dispatch('hash', '#run/run-1');
		expect(state.route).toMatchObject({ screen: 'run', runId: 'run-1', notice: null });
		const one = createViewer({ hash: '#runs', adjacent: true });
		expect(one.state.route).toMatchObject({ screen: 'report' });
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
