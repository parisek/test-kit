import { describe, expect, it, vi } from 'vitest';
import { sidecarReader } from './sidecar.js';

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
		expect(large).toEqual({ read: 0, max: 1000, over: false });
		await expect(sidecarReader(BASE, { fetch: answer('{}', { headers: { 'content-length': '101' } }) })('a.json', { maxBytes: 100, budget: budgetOf() })).rejects.toThrow('size');
		const spent = budgetOf(50);
		await expect(sidecarReader(BASE, { fetch: answer(`"${'x'.repeat(60)}"`) })('a.json', { maxBytes: 100, budget: spent })).rejects.toThrow('bound');
		expect(spent.over).toBe(true);
	});
	it('rejects a missing file and a file that is not JSON', async () => {
		await expect(sidecarReader(BASE, { fetch: answer('no', { status: 404 }) })('a.json', { maxBytes: 100, budget: budgetOf() })).rejects.toThrow('missing');
		await expect(sidecarReader(BASE, { fetch: answer('<p>') })('a.json', { maxBytes: 100, budget: budgetOf() })).rejects.toThrow();
	});
});
