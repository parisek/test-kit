import { describe, expect, it } from 'vitest';
import { axeFindings, gapArtifact, reduceAxeResults } from '../../../src/packs/a11y/index.js';
import { a11yRules, contrastText, contrastView } from './a11y-model.js';

const node = (target) => ({ target: [target], html: `<p id="${target}">`, any: [{ id: 'color-contrast', data: { fgColor: '#777777', bgColor: '#ffffff', contrastRatio: 4.2, expectedContrastRatio: '4.5:1', fontSize: '12.0pt (16px)', fontWeight: 'normal' } }] });
const rule = (id, nodes) => ({ id, impact: 'serious', help: `Help of ${id}`, helpUrl: 'https://dequeuniversity.com/rules/axe/4.12/x', nodes });
const stored = reduceAxeResults({ testEngine: { name: 'axe-core', version: '4.12.1' }, violations: [rule('color-contrast', [node('#a'), node('#b')]), rule('label', [node('#c')])], incomplete: [rule('aria-name', [node('#d')])], passes: [], inapplicable: [] }, { injected: 1, unreachable: 2 });
const findings = axeFindings(stored).map((row, i) => ({ ...row, id: `f${i}`, targetId: 'home', viewportId: 'desktop', artifact: 'a11y', checkId: 'a11y-axe' }));
const report = { schemaVersion: 4, entries: [{ id: 'home', viewports: [{ id: 'desktop', artifacts: {} }] }], checks: { 'a11y-axe': { basis: 'absolute', layer: 'package', title: 'Axe' } }, findings };

describe('Accessibility findings (R10.30, R9.9)', () => {
	it('groups the findings of the real pack by rule, and keeps what axe could not decide apart', () => {
		const { rules, review } = a11yRules(report, 'home', 'desktop');
		expect(rules.map((row) => [row.rule, row.nodes.length, row.facts, row.word])).toEqual([['color-contrast', 2, 'impact serious · 2 elements', 'unexplained'], ['label', 1, 'impact serious · 1 element', 'unexplained']]);
		expect(review.map((row) => row.rule)).toEqual(['aria-name', null]);
		expect(review[1].message).toContain('2 frames were not checked');
		expect(rules.flatMap((row) => row.nodes).length + review.length).toBe(findings.length);
	});
	it('calls a finding of an oracle target "oracle" (R11.6), and names the class of each element of a mixed rule', () => {
		const judged = { ...report, entries: [{ ...report.entries[0], judge: 'oracle' }] };
		expect(new Set(Object.values(a11yRules(judged, 'home', 'desktop')).flat().map((row) => `${row.status} ${row.word}`))).toEqual(new Set(['oracle oracle']));
		const print = `sha256:${'a'.repeat(64)}`;
		const mixed = { ...report, allowlist: [{ checkId: 'a11y-axe', targetId: 'home', fingerprint: print, status: 'active' }], findings: findings.map((row, i) => (i === 0 ? { ...row, evidenceFingerprint: print } : { ...row, evidenceFingerprint: undefined })) };
		const [first] = a11yRules(mixed, 'home', 'desktop').rules;
		expect([first.word, first.mixed, first.nodes.map((row) => row.explained)]).toEqual(['1 unexplained, 1 explained', true, [true, false]]);
	});
	it('keeps an axe run that did not happen apart from a rule that failed, with its reason (R8.7)', () => {
		const gaps = axeFindings(gapArtifact('missing', 'axe-core is not installed.')).map((row) => ({ ...row, id: 'g', targetId: 'home', viewportId: 'desktop', artifact: 'a11y', checkId: 'a11y-axe' }));
		const view = a11yRules({ ...report, findings: gaps }, 'home', 'desktop');
		expect([view.rules, view.review]).toEqual([[], []]);
		expect(view.gap).toMatchObject([{ reason: 'axe-core is not installed.', nodes: [] }]);
	});
	it('keeps the title and the place of each finding of a check of the project (R10.30)', () => {
		const row = (id, title, location, extra) => ({ id, targetId: 'home', viewportId: 'desktop', artifact: 'a11y', checkId: 'headings', title, location, ...extra });
		const own = { ...report, checks: { headings: { title: 'Headings' } }, findings: [
			row('a', 'Missing heading', { selector: '#hero' }), row('b', 'Skipped heading', { file: 'a.css', line: 3 }),
			// The same rule: two findings with their own words are two rows.
			row('c', 'One', { selector: '#c' }, { evidence: { ruleId: 'h', html: '<h3>' } }), row('d', 'Two', { selector: '#d' }, { evidence: { ruleId: 'h' } }), row('e', 'Three', { selector: '#e' }, { evidence: { selector: '#e' } }), row('f', 'Four', { file: 'a.css', line: 9 }, { evidence: { html: '<p>' } }),
		] };
		expect(a11yRules(own, 'home', 'desktop').rules.map(({ message, place }) => [message, place])).toEqual([['Missing heading', '#hero'], ['Skipped heading', 'a.css:3'], ['One', '#c'], ['Two', '#d'], ['Three', null], ['Four', 'a.css:9']]);
	});
	it('takes no finding of another viewport, and reads a finding without evidence', () => {
		expect(a11yRules(report, 'home', 'mobile')).toEqual({ rules: [], review: [], gap: [] });
		const bare = { ...report, findings: [{ id: 'x', targetId: 'home', viewportId: 'desktop', artifact: 'a11y', checkId: 'a11y-axe', evidence: 'text' }] };
		const own = { ...bare, checks: { 'heading-outline': { title: 'Heading outline' } }, findings: [{ ...bare.findings[0], checkId: 'heading-outline' }] };
		expect(a11yRules(own, 'home', 'desktop').rules).toMatchObject([{ check: 'Heading outline' }]);
		expect(a11yRules(bare, 'home', 'desktop').rules).toMatchObject([{ check: null, rule: null, nodes: [], facts: '', message: 'The check gives no message.' }]);
	});
});

describe('Contrast texts (R6.47, R6.48)', () => {
	it('reads the contrast data of the real pack', () => {
		const view = contrastView(stored);
		expect(view.sentence).toBe('2 texts below the limit, 0 at or above the limit.');
		expect(contrastText(view.below[0])).toBe('ratio 4.2:1 · limit 4.5:1 · #777777 on #ffffff · 16 px normal');
	});
	it('says nothing about a result without contrast data, and never counts an uncomputed ratio as a pass', () => {
		for (const value of [null, {}, { status: 'complete' }, { status: 'failed', contrast: stored.contrast }, { status: 'complete', contrast: { version: 2 } }]) expect(contrastView(value)).toBeNull();
		const pass = { ...stored.contrast.nodes[0], result: 'pass', ratio: null };
		const view = contrastView({ status: 'complete', contrast: { version: 1, omitted: 0, nodes: [pass] } });
		expect(view.undecided).toHaveLength(1);
		expect(view.sentence).toBe('0 texts below the limit, 1 undecided or without a ratio, 0 at or above the limit.');
	});
});
