import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adaptReport } from '../../../src/report/model.js';
import { collectedText, decisionGroup, itemLink, linesText, plainId, reportArgument } from './commands.js';

const raw = JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8'));
const report = adaptReport(raw);
const PAGE = 'http://127.0.0.1:3000/store/';
const opts = { source: `${PAGE}reports/rep2/report.json`, page: `${PAGE}#r-rep2`, reportId: 'rep2' };
const shot = { targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' };
const action = (group, id) => group.groups.flatMap((g) => g.actions).find((a) => a.id === id);
const HASH = `sha256:${'a'.repeat(64)}`;

describe('Decision group (R10.40, R10.41)', () => {
	it('offers Known difference, Fix, Pass on and Noise for a screenshot difference, with keys 1 to 4', () => {
		const group = decisionGroup(report, shot, opts);
		expect(group.groups.map((g) => [g.label, g.actions.map((a) => a.label)])).toEqual([
			['This is OK', ['Known difference…']], ['This is not OK', ['Fix']], ['Not sure yet', ['Pass on', 'Noise or unstable']],
		]);
		expect(action(group, 'known').lines).toEqual(['test-kit record-known reports/rep2/report.json --config FILE --target home --viewport desktop --artifact screenshot --cause ID --reason TEXT']);
		expect(action(group, 'fix').lines).toEqual([`${PAGE}#r-rep2/evidence/home/desktop/screenshot`]);
		expect(action(group, 'noise').lines).toEqual(['test-kit run --config FILE --target home --viewport desktop']);
		expect(group.keys).toEqual({ 1: 'known', 2: 'fix', 3: 'pass', 4: 'noise' });
	});
	it('offers Allowlist entry for an absolute finding, one line per finding with its fingerprint (R9.12)', () => {
		const content = { targetId: 'home', viewportId: 'desktop', artifact: 'content' };
		const plain = decisionGroup(report, content, opts);
		const allowed = action(plain, 'allowed');
		expect(allowed.lines).toEqual([]);
		expect(allowed.reason).toMatch(/no finding of this item has an evidence fingerprint/i);
		expect(plain.groups[0].note).toMatch(/absolute finding uses the allowlist/);
		expect(plain.keys[1], 'no action with lines: key 1 does nothing').toBeNull();
		const withPrint = { ...report, findings: report.findings.map((f) => (f.checkId ? { ...f, evidenceFingerprint: HASH } : f)) };
		const group = decisionGroup(withPrint, content, opts);
		expect(action(group, 'allowed').lines).toEqual([`test-kit record-allowed reports/rep2/report.json --config FILE --target home --check heading-outline --viewport desktop --fingerprint ${HASH} --reason TEXT --owner TEXT`]);
		expect(group.keys[1]).toBe('allowed');
	});
	it('copies no allowlist line for a budget finding (R9.12: never explained)', () => {
		const content = { targetId: 'home', viewportId: 'desktop', artifact: 'content' };
		const budget = { ...report, findings: report.findings.map((f) => (f.checkId ? { ...f, checkId: 'lighthouse-budget', evidenceFingerprint: HASH } : f)) };
		const group = decisionGroup(budget, content, opts);
		const allowed = action(group, 'allowed');
		if (allowed) expect(allowed.lines).toEqual([]);
		expect(group.groups.flatMap((g) => g.actions).flatMap((a) => a.lines).some((line) => line.includes('record-allowed'))).toBe(false);
	});
	it('offers Record decision report-only and implement for a layout difference, part and property in single quotes (R9.14)', () => {
		const findings = [
			{ id: 'l1', targetId: 'home', viewportId: 'desktop', artifact: 'layout', part: 'card[2]', property: 'layout.padding[0]' },
			{ id: 'l2', targetId: 'home', viewportId: 'desktop', artifact: 'layout', part: "x';rm", property: 'part' },
		];
		const group = decisionGroup({ ...report, findings }, { targetId: 'home', viewportId: 'desktop', artifact: 'layout' }, opts);
		expect(action(group, 'decision-ok').lines).toEqual(["test-kit record-decision reports/rep2/report.json --config FILE --target home --viewport desktop --part 'card[2]' --property 'layout.padding[0]' --decision report-only --reason TEXT --owner TEXT"]);
		expect(action(group, 'decision-fix').lines[0]).toContain('--decision implement');
		expect(action(group, 'known'), 'record-known refuses layout').toBeUndefined();
		expect(group.keys[1]).toBe('decision-ok');
	});
	it('copies no command for a value that is not a plain id, and says why', () => {
		const odd = { targetId: '-rf', viewportId: 'desktop', artifact: 'screenshot' };
		const findings = [{ id: 'x', targetId: '-rf', viewportId: 'desktop', artifact: 'screenshot' }];
		const group = decisionGroup({ ...report, findings }, odd, opts);
		expect(action(group, 'known').lines).toEqual([]);
		expect(action(group, 'known').reason).toMatch(/not a plain id/);
		expect(action(group, 'noise').lines).toEqual([]);
		for (const value of ['-x', '', 'a b', 'a;b', '$(x)', 'a'.repeat(161), 7]) expect(plainId(value)).toBeNull();
		expect(plainId('@project')).toBe('@project');
	});
	it('uses REPORT unless the report path is a plain relative path of the page', () => {
		expect(reportArgument(`${PAGE}reports/rep2/report.json`, `${PAGE}#x`)).toBe('reports/rep2/report.json');
		expect(reportArgument(`${PAGE}report.json`, `${PAGE}`)).toBe('report.json');
		expect(reportArgument('https://example.com/store/report.json', PAGE)).toBe('REPORT');
		expect(reportArgument(`${PAGE}a%20b/report.json`, PAGE)).toBe('REPORT');
		expect(reportArgument(null, PAGE)).toBe('REPORT');
	});
	it('builds the link of an item next to an adjacent report, and none for a bad id', () => {
		expect(itemLink(shot, { adjacent: true, page: 'http://127.0.0.1:3000/out/#evidence' })).toBe('http://127.0.0.1:3000/out/#evidence/home/desktop/screenshot');
		expect(itemLink({ targetId: 'a/b', viewportId: 'desktop', artifact: 'screenshot' }, { reportId: 'rep2', page: PAGE })).toBeNull();
	});
	it('gives a link that is safe to paste into a shell, or none', () => {
		const page = 'http://127.0.0.1:3000/out/';
		expect(itemLink(shot, { adjacent: true, page: `${page}?x=$(touch%20y);z#r-1` })).toBe(`${page}#evidence/home/desktop/screenshot`);
		expect(itemLink(shot, { adjacent: true, page: `${page}?q='\`id\`'` })).toBe(`${page}#evidence/home/desktop/screenshot`);
		expect(itemLink(shot, { adjacent: true, page: 'http://127.0.0.1:3000/a$(id)/' })).toBeNull();
		expect(itemLink(shot, { adjacent: true, page: "http://127.0.0.1:3000/a'b/" })).toBeNull();
		expect(itemLink(shot, { adjacent: true, page: 'file:///tmp/out/index.html' })).toBeNull();
		expect(itemLink(shot, { adjacent: true, page: 'not a url' })).toBeNull();
		expect(itemLink({ ...shot, targetId: 'a&b' }, { adjacent: true, page })).toBe(`${page}#evidence/a%26b/desktop/screenshot`);
		expect(itemLink({ ...shot, targetId: "it's" }, { adjacent: true, page })).toBeNull();
		for (const viewport of ['a(b)', 'a*b', 'a!b']) expect(itemLink({ ...shot, viewportId: viewport }, { adjacent: true, page })).toBeNull();
	});
	it('counts lines and the Collected tray by kind', () => {
		expect([linesText(1), linesText(3)]).toEqual(['1 line', '3 lines']);
		expect(collectedText([{ kind: 'record-known', lines: ['a'] }, { kind: 'link', lines: ['b'] }, { kind: 'link', lines: ['c'] }])).toBe('1 record-known · 2 link');
	});
});
