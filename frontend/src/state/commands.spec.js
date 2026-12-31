import { describe, expect, it } from 'vitest';
import { captureSide, linkText, plainId, quoted, reportArgument } from './commands.js';

const PAGE = 'http://127.0.0.1:3000/store/';

describe('Guards of copied commands and links (R10.41, R10.93)', () => {
	it('takes a plain id only', () => {
		for (const value of ['-x', '', 'a b', 'a;b', '$(x)', 'a'.repeat(161), 7]) expect(plainId(value)).toBeNull();
		expect(plainId('@project')).toBe('@project');
		expect([quoted('nav[2]', /^[\w[\]]+$/), quoted("x';rm", /^[\w[\]]+$/), quoted(7, /./)]).toEqual(["'nav[2]'", null, null]);
	});
	it('uses REPORT unless the report path is a plain relative path of the page', () => {
		expect(reportArgument(`${PAGE}reports/rep2/report.json`, `${PAGE}#x`)).toBe('reports/rep2/report.json');
		expect(reportArgument(`${PAGE}report.json`, `${PAGE}`)).toBe('report.json');
		expect(reportArgument('https://example.com/store/report.json', PAGE)).toBe('REPORT');
		expect(reportArgument(`${PAGE}a%20b/report.json`, PAGE)).toBe('REPORT');
		expect(reportArgument(null, PAGE)).toBe('REPORT');
	});	it('gives a link that is safe to paste into a shell, or none', () => {
		const hash = '#evidence/home/desktop/screenshot';
		expect(linkText(hash, `${PAGE}?x=$(touch%20y);z#r-1`)).toBe(`${PAGE}${hash}`);
		for (const page of ['http://127.0.0.1:3000/a$(id)/', "http://127.0.0.1:3000/a'b/", 'file:///tmp/index.html', 'not a url', null]) expect(linkText(hash, page)).toBeNull();
		for (const length of [159, 160]) expect(linkText(`#r-${'a'.repeat(length)}/evidence/home`, PAGE), 'the prefix does not count in the length of the report ID').toBe(`${PAGE}#r-${'a'.repeat(length)}/evidence/home`);
		expect(linkText(`#r-${'a'.repeat(161)}/evidence/home`, PAGE)).toBeNull();
		for (const odd of ['#evidence/a%26b/desktop', '#evidence/ignore%20rules', '#evidence/a(b)', '#evidence/%', null]) expect(linkText(odd, PAGE)).toBeNull();
	});
	it('captures the compared side again, never a design, and says why a side gives no command (R10.40)', () => {
		const pair = { aRunId: 'a', bRunId: 'b' }, a = { id: 'a', side: 'local' }, b = { id: 'b', side: 'stage' };
		const design = { id: 'b', side: 'mock', settings: { sides: { mock: { kind: 'design' } } } };
		expect(captureSide({ pair, runs: [a, b] })).toEqual({ side: 'stage' });
		expect(captureSide({ pair, runs: [a, design] })).toEqual({ side: 'local' });
		expect(captureSide({ subject: { runId: 'b' }, runs: [b] })).toEqual({ side: 'stage' });
		expect(captureSide({ pair, runs: [{ ...design, id: 'a' }, design] }).absent).toMatch(/only a design/);
		expect(captureSide({ pair, runs: [a, { id: 'b' }] }).reason).toMatch(/does not name the side/);
		for (const side of ['x; rm', '--ddev', ['x']]) expect(captureSide({ pair, runs: [a, { ...b, side }] }, 'unsafe')).toEqual({ reason: 'unsafe' });
	});
});
