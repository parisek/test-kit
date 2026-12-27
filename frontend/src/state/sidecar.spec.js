import { describe, expect, it, vi } from 'vitest';
import { layerReader, sidecarReader } from './sidecar.js';

const BASE = 'http://127.0.0.1:4173/reports/rep1/report.json';
const budgetOf = (max = 1000) => ({ read: 0, max, over: false });
const answer = (text, init) => vi.fn(async () => new Response(text, init));

describe('sidecar reader (R10.81, R10.86)', () => {
	it('reads a file of the report folder from the page origin and counts its bytes', async () => {
		const fetch = answer('{"a":"č"}');
		const budget = budgetOf();
		expect(await sidecarReader(BASE, { fetch })('runs/b/a11y/home.json', { maxBytes: 100, budget })).toEqual({ a: 'č' });
		expect(fetch.mock.calls[0][0]).toBe('http://127.0.0.1:4173/reports/rep1/runs/b/a11y/home.json');
		expect(fetch.mock.calls[0][1].redirect).toBe('error');
		expect(budget).toEqual({ read: 10, max: 1000, over: false });
	});
	it('requests nothing for a path outside the folder', async () => {
		const fetch = answer('{}');
		for (const src of ['../rep2/a.json', '/a.json', 'https://x.example/a.json', '//x.example/a.json', 'a\\b.json', 'a/../b.json', 'a%2f..%2fb.json', 'a.json?x', null]) {
			await expect(sidecarReader(BASE, { fetch })(src, { maxBytes: 100, budget: budgetOf() }), String(src)).rejects.toThrow('unsafe path');
		}
		expect(fetch).not.toHaveBeenCalled();
	});
	it('stops at the size of one file, and at the budget of the view', async () => {
		const large = budgetOf();
		await expect(sidecarReader(BASE, { fetch: answer(`"${'x'.repeat(100)}"`) })('a.json', { maxBytes: 100, budget: large })).rejects.toThrow('size');
		// The bytes of a refused file count: they came over the network.
		expect(large).toEqual({ read: 102, max: 1000, over: false });
		const named = budgetOf();
		await expect(sidecarReader(BASE, { fetch: answer('{}', { headers: { 'content-length': '101' } }) })('a.json', { maxBytes: 100, budget: named })).rejects.toThrow('size');
		expect(named.read).toBe(0);
		// Many refused files stop at the budget, and then no request goes out.
		const many = budgetOf(250);
		const fetch = answer(null);
		fetch.mockImplementation(async () => new Response(`"${'x'.repeat(100)}"`));
		for (let n = 0; n < 5; n += 1) await sidecarReader(BASE, { fetch })('a.json', { maxBytes: 100, budget: many }).catch(() => {});
		expect([many.over, fetch.mock.calls.length]).toEqual([true, 3]);
		const spent = budgetOf(50);
		await expect(sidecarReader(BASE, { fetch: answer(`"${'x'.repeat(60)}"`) })('a.json', { maxBytes: 100, budget: spent })).rejects.toThrow('bound');
		expect(spent.over).toBe(true);
	});
	it('rejects a missing file and a file that is not JSON', async () => {
		await expect(sidecarReader(BASE, { fetch: answer('no', { status: 404 }) })('a.json', { maxBytes: 100, budget: budgetOf() })).rejects.toThrow('missing');
		await expect(sidecarReader(BASE, { fetch: answer('<p>') })('a.json', { maxBytes: 100, budget: budgetOf() })).rejects.toThrow();
	});
});

describe('a second read of a layer after a failed read (R10.81, R10.82)', () => {
	const limits = (budget) => ({ maxBytes: 100, budget });
	const attempt = async (fetch, src = 'a.json', budget = budgetOf()) => {
		const reader = layerReader(sidecarReader(BASE, { fetch }), new Map());
		await reader.read(src, limits(budget)).catch(() => {});
		return reader.failed();
	};
	it('is worth it after a network or server error only', async () => {
		expect(await attempt(vi.fn(async () => { throw new TypeError('offline'); }))).toBe(true);
		expect(await attempt(answer('busy', { status: 503 }))).toBe(true);
		expect(await attempt(answer('{}'))).toBe(false);
		// The same file fails the same rule again: not served, not JSON, too large, an unsafe path, past the bound of the view.
		expect(await attempt(answer('no', { status: 404 }))).toBe(false);
		expect(await attempt(answer('<p>'))).toBe(false);
		expect(await attempt(answer(`"${'x'.repeat(100)}"`))).toBe(false);
		expect(await attempt(answer('{}'), '../a.json')).toBe(false);
		expect(await attempt(answer('{"a":1}'), 'a.json', budgetOf(3))).toBe(false);
	});
	it('takes a file that was read from the memory and counts its size in the bound', async () => {
		const known = new Map();
		const fetch = answer(null);
		fetch.mockImplementation(async () => new Response('{"a":1}'));
		const first = await layerReader(sidecarReader(BASE, { fetch }), known).read('a.json', limits(budgetOf()));
		const again = layerReader(sidecarReader(BASE, { fetch }), known);
		const budget = budgetOf(10);
		expect(await again.read('a.json', limits(budget))).toBe(first);
		expect([fetch.mock.calls.length, budget.read]).toEqual([1, 7]);
		await expect(again.read('a.json', limits(budget))).rejects.toThrow('bound');
		expect([budget.over, budget.read, again.failed()]).toEqual([true, 7, false]);
	});
});
