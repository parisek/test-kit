import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCommand } from '../../../src/cli/run.js';
import { adaptReport } from '../../../src/report/model.js';
import { collectedText, decisionGroup, itemLink, linesText, plainId, reportArgument } from './commands.js';

const raw = JSON.parse(readFileSync(resolve(process.cwd(), '../tests/fixtures/reports/v4.json'), 'utf8'));
const HASH = `sha256:${'a'.repeat(64)}`;
const bare = adaptReport(raw);
// The producer gives a relative difference its evidence fingerprint; the fixture has none.
const report = { ...bare, findings: bare.findings.map((f) => (f.artifact === 'screenshot' ? { ...f, evidenceFingerprint: HASH } : f)) };
const PAGE = 'http://127.0.0.1:3000/store/';
const opts = { source: `${PAGE}reports/rep2/report.json`, page: `${PAGE}#r-rep2`, reportId: 'rep2' };
const shot = { targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' };
const action = (group, id) => group.groups.flatMap((g) => g.actions).find((a) => a.id === id);
const withState = (artifact, state) => ({ ...report, entries: report.entries.map((e) => ({ ...e, viewports: e.viewports.map((v) => ({ ...v, artifacts: { ...v.artifacts, [artifact]: { ...v.artifacts[artifact], state } } })) })) });

describe('Decision group (R10.40, R10.41)', () => {
	it('offers Known difference, Fix, Pass on and Noise for a screenshot difference, with keys 1 to 4', () => {
		const group = decisionGroup(report, shot, opts);
		expect(group.groups.map((g) => [g.label, g.actions.map((a) => a.label)])).toEqual([
			['This is OK', ['Known difference…']], ['This is not OK', ['Fix']], ['Not sure yet', ['Pass on', 'Noise or unstable']],
		]);
		expect(action(group, 'known').lines).toEqual(['test-kit record-known reports/rep2/report.json --config FILE --target home --viewport desktop --artifact screenshot --cause ID --reason TEXT']);
		expect(action(group, 'fix').lines).toEqual([`${PAGE}#r-rep2/evidence/home/desktop/screenshot`]);
		expect(action(group, 'noise').lines).toEqual(['test-kit run --config FILE --side local --target home --viewport desktop']);
		expect(group.keys).toEqual({ 1: 'known', 2: 'fix', 3: 'pass', 4: 'noise' });
	});
	it('captures the compared side again, never a design, and says why a side gives no command (R10.41)', () => {
		const noise = (change) => action(decisionGroup({ ...report, ...change }, shot, opts), 'noise');
		const line = (change) => noise(change).lines[0];
		const [a, b] = report.runs;
		const design = { ...b, side: 'mock', settings: { sides: { mock: { kind: 'design' } } } };
		expect(line({ runs: [a, { ...b, side: 'stage' }] })).toContain(' --side stage ');
		expect(line({ runs: [{ ...a, side: 'stage' }, design] })).toContain(' --side stage ');
		expect(line({ pair: undefined, subject: { runId: b.id }, runs: [{ ...b, side: 'stage' }] })).toContain(' --side stage ');
		const refused = [...['x; rm', '--ddev', ['x']].map((side) => [{ runs: [a, { ...b, side }] }, /not a plain id/]),
			...[null, undefined].map((side) => [{ runs: [a, { ...b, side }] }, /does not name the side/]),
			[{ runs: undefined }, /does not name the side/]];
		for (const [change, reason] of refused) {
			expect(noise(change).lines).toEqual([]);
			expect(noise(change).reason).toMatch(reason);
		}
		// R10.40: with designs only the action cannot apply, so it is absent, its group says why and key 4 does nothing.
		for (const change of [{ runs: [{ ...design, id: a.id }, design] }, { pair: undefined, subject: { runId: b.id }, runs: [design] }]) {
			const group = decisionGroup({ ...report, ...change }, shot, opts);
			expect(action(group, 'noise')).toBeUndefined();
			expect(group.groups[2].note).toMatch(/holds only a design/);
			expect(group.keys[4]).toBeNull();
		}
	});
	it('offers Allowlist entry for an absolute finding, one line per finding with its fingerprint (R9.12)', () => {
		const content = { targetId: 'home', viewportId: 'desktop', artifact: 'content' };
		const plain = decisionGroup(report, content, opts);
		// R10.40: an action that cannot apply is absent and its group says why.
		expect(action(plain, 'allowed')).toBeUndefined();
		expect(plain.groups[0].note).toMatch(/no finding of this item has one/);
		expect(plain.keys[1], 'no action with lines: key 1 does nothing').toBeNull();
		const withPrint = { ...report, findings: report.findings.map((f) => (f.checkId ? { ...f, evidenceFingerprint: HASH } : f)) };
		const group = decisionGroup(withPrint, content, opts);
		expect(action(group, 'allowed').lines).toEqual([`test-kit record-allowed reports/rep2/report.json --config FILE --target home --check heading-outline --viewport desktop --fingerprint ${HASH} --reason TEXT --owner TEXT`]);
		expect(group.keys[1]).toBe('allowed');
	});
	it('copies only lines that the command line of test-kit accepts', () => {
		const PART = 'nav[2]', PROPERTY = 'layout.padding[1]';
		const layout = { ...withState('layout', 'complete'), findings: [{ id: 'l1', targetId: 'home', viewportId: 'desktop', artifact: 'layout', part: PART, property: PROPERTY, designFingerprint: HASH }] };
		const allowed = { ...report, findings: report.findings.map((f) => (f.checkId ? { ...f, evidenceFingerprint: HASH } : f)) };
		const lines = [[report, 'screenshot'], [allowed, 'content'], [layout, 'layout']].flatMap(([of, artifact]) => decisionGroup(of, { ...shot, artifact }, opts).groups)
			.flatMap((g) => g.actions).filter((a) => a.kind !== 'link').flatMap((a) => a.lines);
		const parsed = lines.map((line) => {
			const [name, ...words] = line.split(' ');
			expect(name).toBe('test-kit');
			// What a shell does with the quotes of a layout part.
			return parseCommand(words.map((word) => word.replace(/^'(.*)'$/, '$1')));
		});
		expect([...new Set(parsed.map((entry) => entry.command))].sort()).toEqual(['record-allowed', 'record-decision', 'record-known', 'run']);
		expect(parsed.find((entry) => entry.command === 'record-decision').options).toMatchObject({ target: 'home', part: PART, property: PROPERTY });
	});
	it('says how many findings each record action covers when an item holds more (R7.3, R9.12)', () => {
		const content = { targetId: 'home', viewportId: 'desktop', artifact: 'content' };
		const base = report.findings.find((f) => f.checkId === 'heading-outline');
		const OTHER = `sha256:${'b'.repeat(64)}`;
		const absolute = { ...base, evidenceFingerprint: HASH }, relative = { ...base, id: 'text', checkId: 'text-difference', evidenceFingerprint: OTHER };
		const groupOf = (findings) => decisionGroup({ ...report, findings }, content, opts);
		const mixed = groupOf([absolute, relative]);
		expect(mixed.groups[0].actions.map((a) => [a.id, a.lines.length])).toEqual([['known', 1], ['allowed', 1]]);
		expect(mixed.groups[0].note).toBe('Known difference covers 1 of the 2 unexplained findings of this item: a difference between the two sides, not an absolute finding (R7.3). Allowlist entry covers 1 of the 2 unexplained findings of this item: an absolute finding with a fingerprint and no entry (R9.12). Record decision applies to a Design difference only (R9.14).');
		// R10.40: each absent action has its reason, and nothing else is left to say.
		expect(groupOf([relative, { ...relative, id: 'text-2' }]).groups.map((g) => g.note), 'one record covers both')
			.toEqual(['Record decision applies to a Design difference only (R9.14). Allowlist entry applies to an absolute finding only (R9.12).', 'Record decision applies to a Design difference only (R9.14).', null]);
		expect(groupOf([absolute, { ...absolute, id: 'bare', evidenceFingerprint: undefined }]).groups[0].note).toMatch(/^Allowlist entry covers 1 of the 2 /);
	});
	it('says why Known difference is absent for an item with absolute findings only, also without a fingerprint (R10.40)', () => {
		const bare = { ...report.findings.find((f) => f.checkId === 'heading-outline'), evidenceFingerprint: undefined };
		const group = decisionGroup({ ...report, findings: [bare] }, { targetId: 'home', viewportId: 'desktop', artifact: 'content' }, opts).groups[0];
		expect(group.actions).toEqual([]);
		expect(group.note).toMatch(/Known difference applies to a relative check only/);
	});
	it('says that Record decision leaves out the differences without a finding (R9.13)', () => {
		const diff = (extra) => ({ state: 'complete', diff: { kind: 'layout', ...extra } });
		const of = (extra, more = {}) => decisionGroup({ ...report, ...more, findings: [{ id: 'l1', targetId: 'home', viewportId: 'desktop', artifact: 'layout', part: 'hero', property: 'layout.width', designFingerprint: HASH, message: 'x' }],
			entries: report.entries.map((e) => ({ ...e, viewports: e.viewports.map((v) => ({ ...v, artifacts: { ...v.artifacts, layout: diff(extra) } })) })) }, { targetId: 'home', viewportId: 'desktop', artifact: 'layout' }, opts);
		const cut = of({ findingsOmitted: 150 });
		const ABSENT = 'Known difference does not apply to a Design difference: Record decision takes its place (R9.14). Allowlist entry applies to an absolute finding only (R9.12).';
		const omitted = '150 more differences have no finding in this report, so Record decision does not cover them.';
		expect(cut.groups.slice(0, 2).map((g) => g.note)).toEqual([`${omitted} ${ABSENT}`, omitted]);
		expect(action(cut, 'decision-ok').lines.length).toBe(1);
		expect(of({}).groups[0].note).toBe(ABSENT);
		const decisions = [{ targetId: 'home', viewportId: 'desktop', part: 'hero', property: 'layout.width', fingerprint: HASH }];
		expect(of({ findingsOmitted: 150 }, { decisions }).groups[0].note).toBe('Each finding of this item already has a decision, and 150 more differences have no finding in this report. Edit test-kit.decisions.json to change a decision (R9.14). ' + ABSENT);
		expect(of({}, { decisions }).groups[0].note).toMatch(/^Each difference of this item already has a decision\. /);
		expect(of({ findingsOmitted: 'many' }).groups[0].note).toBe(ABSENT);
	});
	it('copies no allowlist line for a budget finding (R9.12: never explained)', () => {
		const content = { targetId: 'home', viewportId: 'desktop', artifact: 'content' };
		const budget = { ...report, findings: report.findings.map((f) => (f.checkId ? { ...f, checkId: 'lighthouse-budget', evidenceFingerprint: HASH } : f)) };
		const group = decisionGroup(budget, content, opts);
		expect(action(group, 'allowed')).toBeUndefined();
		expect(group.groups[0].note).toMatch(/never a speed budget/);
		expect(group.groups.flatMap((g) => g.actions).flatMap((a) => a.lines).some((line) => line.includes('record-allowed'))).toBe(false);
	});
	it('offers Record decision report-only and implement for a layout difference, part and property in single quotes (R9.14)', () => {
		const findings = [
			{ id: 'l1', targetId: 'home', viewportId: 'desktop', artifact: 'layout', part: 'card[2]', property: 'layout.padding[0]', designFingerprint: HASH },
			{ id: 'l2', targetId: 'home', viewportId: 'desktop', artifact: 'layout', part: "x';rm", property: 'part', designFingerprint: HASH },
		];
		const layout = withState('layout', 'complete');
		const group = decisionGroup({ ...layout, findings }, { targetId: 'home', viewportId: 'desktop', artifact: 'layout' }, opts);
		expect(action(group, 'decision-ok').lines).toEqual(["test-kit record-decision reports/rep2/report.json --config FILE --target home --viewport desktop --part 'card[2]' --property 'layout.padding[0]' --decision report-only --reason TEXT --owner TEXT"]);
		expect(action(group, 'decision-fix').lines[0]).toContain('--decision implement');
		expect(action(group, 'known'), 'record-known refuses layout').toBeUndefined();
		expect(group.keys[1]).toBe('decision-ok');
		// R9.14: the CLI refuses a pair without a design run, a second decision for one design value, and an incomplete artifact.
		const item = { targetId: 'home', viewportId: 'desktop', artifact: 'layout' };
		const none = (value, note) => {
			const refused = decisionGroup(value, item, opts);
			expect([action(refused, 'decision-ok'), action(refused, 'decision-fix')]).toEqual([undefined, undefined]);
			expect([refused.groups[0].note, refused.groups[1].note]).toEqual([expect.stringMatching(note), expect.stringMatching(note)]);
			expect(refused.keys[1]).toBeNull();
		};
		none({ ...layout, findings: [{ ...findings[0], designFingerprint: undefined }] }, /needs a pair with a design run/);
		none({ ...layout, findings: [findings[0]], decisions: [{ targetId: 'home', viewportId: 'desktop', part: 'card[2]', property: 'layout.padding[0]', decision: 'implement', status: 'active', fingerprint: HASH }] }, /already has a decision/);
		none({ ...withState('layout', 'missing'), findings: [findings[0]] }, /not complete/);
	});
	it('offers no record command that the CLI is sure to refuse, and says why (R7.3, R9.7, R9.12)', () => {
		const group = (value, item) => decisionGroup(value, item, opts);
		const known = (value, item = shot) => [action(group(value, item), 'known'), group(value, item).groups[0].note];
		expect(known(withState('screenshot', 'missing'))).toEqual([undefined, expect.stringMatching(/not complete/)]);
		expect(known({ ...report, pair: null })).toEqual([undefined, expect.stringMatching(/one run has no known differences/)]);
		expect(known(bare)).toEqual([undefined, expect.stringMatching(/no evidence fingerprint/)]);
		expect(known({ ...report, findings: [{ id: 'n', targetId: 'home', viewportId: null, artifact: 'screenshot', evidenceFingerprint: HASH }] })).toEqual([undefined, expect.stringMatching(/belongs to one viewport/)]);
		const missing = withState('content', 'missing');
		const content = group({ ...missing, findings: missing.findings.map((f) => ({ ...f, evidenceFingerprint: HASH })) }, { targetId: 'home', viewportId: 'desktop', artifact: 'content' });
		expect(action(content, 'allowed')).toBeUndefined();
		expect(content.groups[0].note).toMatch(/not complete/);
		const both = { ...report, findings: report.findings.map((f) => ({ ...f, evidenceFingerprint: HASH })), allowlist: [{ checkId: 'heading-outline', targetId: 'home', fingerprint: HASH, status: 'expired' }] };
		const expired = group(both, { targetId: 'home', viewportId: 'desktop', artifact: 'content' });
		expect(action(expired, 'allowed')).toBeUndefined();
		expect(expired.groups[0].note).toMatch(/already has an entry/);
		const whole = group(report, { targetId: 'home', viewportId: null, artifact: 'lint' });
		expect(action(whole, 'noise')).toBeUndefined();
		expect(whole.groups[2].note).toMatch(/one viewport/);
	});
	it('copies no command for a value that is not a plain id, and says why', () => {
		const odd = { targetId: '-rf', viewportId: 'desktop', artifact: 'screenshot' };
		const findings = [{ id: 'x', targetId: '-rf', viewportId: 'desktop', artifact: 'screenshot', evidenceFingerprint: HASH }];
		const group = decisionGroup({ ...report, findings, entries: report.entries.map((e) => ({ ...e, id: '-rf' })) }, odd, opts);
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
	it('copies no link for a report that a person opened by its path (R10.10)', () => {
		for (const id of ['fix', 'pass']) {
			const link = (opened) => action(decisionGroup(report, shot, { source: opts.source, adjacent: true, page: PAGE, opened }), id);
			expect(link(false).lines).toHaveLength(1);
			expect(link(true)).toMatchObject({ lines: [], reason: expect.stringMatching(/opened by its path/) });
		}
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
		// Never the link of the cell for a finding that no link can name: it opens another result.
		const odd = { ...report, findings: [{ id: 'lint(1)', targetId: 'home', artifact: 'lint', checkId: 'tidy' }] };
		expect(itemLink({ targetId: 'home', viewportId: null, artifact: 'lint', findings: odd.findings }, { report: odd, adjacent: true, page })).toBeNull();
		const refused = decisionGroup(odd, { targetId: 'home', viewportId: null, artifact: 'lint', findings: odd.findings }, { ...opts, page });
		expect(action(refused, 'fix')).toMatchObject({ lines: [], reason: expect.stringMatching(/a character that the viewer does not copy/) });
		// A finding whose ID no link can hold leaves the next one.
		const next = { ...report, findings: ['x:y', 'ok'].map((id) => ({ id, targetId: 'home', artifact: 'lint', checkId: 'tidy' })) };
		expect(itemLink({ targetId: 'home', viewportId: null, artifact: 'lint', findings: next.findings }, { report: next, adjacent: true, page })).toMatch(/\/ok$/);
		// An ID that names another result first gives no link, and the action says why.
		const twice = { ...report, findings: [{ id: 'same', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot' }, { id: 'same', targetId: 'home', artifact: 'lint', checkId: 'tidy' }] };
		const lint = { targetId: 'home', viewportId: null, artifact: 'lint', findings: [twice.findings[1]] };
		expect(itemLink(lint, { report: twice, adjacent: true, page })).toBeNull();
		const group = decisionGroup(twice, lint, { ...opts, page });
		for (const id of ['fix', 'pass']) expect(action(group, id)).toMatchObject({ lines: [], reason: expect.stringMatching(/^No link names this result/) });
	});
	it('counts lines and the Collected tray by kind', () => {
		expect([linesText(1), linesText(3)]).toEqual(['1 line', '3 lines']);
		expect(collectedText([{ kind: 'record-known', lines: ['a'] }, { kind: 'link', lines: ['b'] }, { kind: 'link', lines: ['c'] }])).toBe('1 record-known · 2 link');
	});
});
