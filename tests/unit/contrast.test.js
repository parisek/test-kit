import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reduceAxeResults, mergeFrameResult, axeFindings } from '../../src/packs/a11y/axe.js';
import { readContrast, contrastFacts, fitContrast, contrastCounts, MAX_CONTRAST_NODES } from '../../src/packs/a11y/contrast.js';
import { contrastAnswer, fitContrastAnswer } from '../../src/query/contrast.js';

const check = (data) => ({ any: [{ id: 'color-contrast', data }], all: [], none: [] });
const node = (target, data) => ({ target, html: '<p>secret page text</p>', ...check(data) });
const data = (ratio, extra = {}) => ({ fgColor: '#777777', bgColor: '#FFFFFF', contrastRatio: ratio, fontSize: '12.0pt (16px)', fontWeight: 'normal', expectedContrastRatio: '4.5:1', ...extra });
const rule = (id, nodes, impact = 'serious') => ({ id, impact, help: 'Help', helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/color-contrast', nodes });
const axe = (parts = {}) => ({ testEngine: { version: '4.14.0' }, violations: [], incomplete: [], passes: [], inapplicable: [], ...parts });

test('the reducer keeps the contrast nodes of violations, incomplete and passes in order (R6.47)', () => {
	const artifact = reduceAxeResults(axe({
		violations: [rule('color-contrast', [node(['.b'], data(3.2)), node(['.a'], data(2.1, { fontSize: '18.0pt (24px)', fontWeight: 'bold', expectedContrastRatio: '3:1' }))])],
		incomplete: [{ id: 'color-contrast', impact: null, help: 'Help', helpUrl: null, nodes: [node(['.bg'], { fgColor: '#000', bgColor: null, contrastRatio: 0, fontSize: 'x', fontWeight: 'heavy', expectedContrastRatio: '7:1' })] }],
		passes: [rule('color-contrast', [node(['.ok'], data(12.6, { fgColor: 'rgba(0, 0, 0, 0.5)' }))]), rule('html-has-lang', [{ target: ['html'], html: '<html>' }])],
	}));
	assert.equal(artifact.status, 'complete');
	assert.deepEqual(artifact.contrast, { version: 1, omitted: 0, nodes: [
		{ result: 'violation', selector: '.a', ratio: 2.1, expected: 3, foreground: '#777777', background: '#ffffff', fontSizePx: 24, fontWeight: 'bold' },
		{ result: 'violation', selector: '.b', ratio: 3.2, expected: 4.5, foreground: '#777777', background: '#ffffff', fontSizePx: 16, fontWeight: 'normal' },
		{ result: 'incomplete', selector: '.bg', ratio: null, expected: null, foreground: '#000000', background: null, fontSizePx: null, fontWeight: null },
		{ result: 'pass', selector: '.ok', ratio: 12.6, expected: 4.5, foreground: '#00000080', background: '#ffffff', fontSizePx: 16, fontWeight: 'normal' },
	] });
	// No HTML and no page text in the key, and the findings stay the same.
	assert.ok(!JSON.stringify(artifact.contrast).includes('secret'));
	const { contrast, ...rest } = artifact;
	assert.deepEqual(axeFindings(artifact), axeFindings(rest));
	assert.deepEqual(artifact.counts, { passes: 2, violations: 1, incomplete: 1, inapplicable: 0 });
});

test('without the rule there is no contrast key; an inapplicable rule gives an empty list (R6.47)', () => {
	assert.equal(reduceAxeResults(axe({ passes: [rule('html-has-lang', [])] })).contrast, undefined);
	assert.deepEqual(reduceAxeResults(axe({ inapplicable: [{ id: 'color-contrast' }] })).contrast, { version: 1, nodes: [], omitted: 0 });
});

test('the frame merge keeps the contrast pass nodes with the frame chain and no other pass node (R6.47, R13.51)', () => {
	const top = axe({ passes: [rule('color-contrast', [node(['.top'], data(9))]), rule('html-has-lang', [])] });
	const frame = axe({ passes: [rule('color-contrast', [node(['.inner'], data(5))]), rule('region', [{ target: ['main'], html: '<main>' }])] });
	const merged = mergeFrameResult(top, ['iframe#x'], frame);
	assert.deepEqual(merged.passes.map((item) => item.id), ['color-contrast', 'html-has-lang', 'region']);
	assert.deepEqual(merged.passes[2], { id: 'region' });
	const artifact = reduceAxeResults(merged);
	assert.deepEqual(artifact.contrast.nodes.map((item) => item.selector), ['iframe#x .inner', '.top']);
	assert.equal(artifact.counts.passes, 3);
	// A contrast pass node that cannot be read is left out and never fails the frame.
	const odd = axe({ passes: [rule('color-contrast', [{ target: 'not-a-list', html: '' }, null, node(['.ok'], data(5))])] });
	assert.deepEqual(reduceAxeResults(mergeFrameResult(top, ['iframe#z'], odd)).contrast.nodes.map((item) => item.selector), ['iframe#z .ok', '.top']);
	// A frame keeps every pass node; the reducer caps them and counts the rest, as for the top document.
	const big = axe({ passes: [rule('color-contrast', Array.from({ length: 600 }, (_, index) => node([`.f${index}`], data(5))))] });
	assert.deepEqual(reduceAxeResults(mergeFrameResult(top, ['iframe#w'], big)).contrast.omitted, 101);
	// An unreadable node counts as omitted in a frame too, and a hole in a list never fails the artifact.
	assert.equal(reduceAxeResults(mergeFrameResult(top, ['iframe#v'], odd)).contrast.omitted, 2);
	assert.equal(reduceAxeResults(axe({ passes: [rule('color-contrast', [, node(['.h'], data(5))])] })).contrast.omitted, 1); // eslint-disable-line no-sparse-arrays
	// A frame pass of the rule that the top did not have is kept too.
	const second = mergeFrameResult(axe({ passes: [rule('html-has-lang', [])] }), ['iframe#y'], frame);
	assert.deepEqual(reduceAxeResults(second).contrast.nodes.map((item) => item.selector), ['iframe#y .inner']);
});

test('the list keeps 500 nodes and the sidecar bound removes nodes from the end (R6.47)', () => {
	const many = Array.from({ length: 520 }, (_, index) => node([`.n${index}`], data(4 + index / 1000)));
	const artifact = reduceAxeResults(axe({ passes: [rule('color-contrast', many)] }));
	assert.equal(artifact.contrast.nodes.length, MAX_CONTRAST_NODES);
	assert.equal(artifact.contrast.omitted, 20);
	const facts = { status: 'complete', contrast: contrastFacts({ pass: Array.from({ length: 10 }, () => ({ result: 'pass', selector: 'x'.repeat(300), ratio: 5, expected: 4.5, foreground: null, background: null, fontSizePx: null, fontWeight: null })) }) };
	fitContrast(facts, 1500);
	assert.ok(Buffer.byteLength(JSON.stringify(facts)) <= 1500);
	assert.equal(facts.contrast.nodes.length + facts.contrast.omitted, 10);
	// A node whose target cannot be read is counted, not kept.
	assert.equal(reduceAxeResults(axe({ passes: [rule('color-contrast', [{ target: [1], html: '' }])] })).contrast.omitted, 1);
});

test('plain selectors at the reducer limits stay under the 2 MiB sidecar bound (R6.47)', () => {
	const long = 'x'.repeat(300);
	const violations = Array.from({ length: 199 }, (_, index) => rule(`rule-${index}`, Array.from({ length: 3 }, () => ({ target: [long], html: long, failureSummary: long, any: [], all: [], none: [] }))));
	const contrast = Array.from({ length: 600 }, () => node([long], data(2)));
	const artifact = reduceAxeResults(axe({ violations: [...violations, rule('color-contrast', contrast)] }));
	assert.equal(artifact.status, 'complete');
	assert.ok(Buffer.byteLength(JSON.stringify(artifact)) < 2 * 1024 * 1024);
	assert.equal(artifact.contrast.nodes.length, MAX_CONTRAST_NODES);
});

test('the reducer fits the sidecar when escaped selectors pass 2 MiB (R6.47)', () => {
	// Control characters are escaped six times their length, so 500 violation nodes with such text pass the bound.
	const odd = '\u0001'.repeat(300);
	const artifact = reduceAxeResults(axe({ violations: [rule('color-contrast', Array.from({ length: 500 }, () => ({ ...node([odd], data(2)), html: odd, failureSummary: odd })))] }));
	assert.equal(artifact.status, 'complete');
	assert.ok(Buffer.byteLength(JSON.stringify(artifact)) <= 2 * 1024 * 1024);
	assert.ok(artifact.contrast.omitted > 0);
	assert.equal(artifact.contrast.nodes.length + artifact.contrast.omitted, 500);
});

test('readContrast accepts only the shape of R6.47 and counts a bad node (R6.48)', () => {
	const good = { result: 'pass', selector: '.a', ratio: 4.51, expected: 4.5, foreground: '#000000', background: '#ffffffcc', fontSizePx: 16.5, fontWeight: null };
	assert.deepEqual(readContrast({ version: 1, nodes: [good], omitted: 0 }).nodes, [good]);
	const bad = [{ ...good, ratio: 22 }, { ...good, ratio: 4.512 }, { ...good, expected: 7 }, { ...good, foreground: 'red' }, { ...good, extra: 1 }, { ...good, result: 'fail' }, null];
	assert.deepEqual(readContrast({ version: 1, nodes: [good, ...bad], omitted: 2 }), { version: 1, nodes: [good], omitted: 2 + bad.length });
	for (const value of [null, [], { version: 2, nodes: [], omitted: 0 }, { version: 1, nodes: [], omitted: -1 }, { version: 1, nodes: {}, omitted: 0 }, { version: 1, nodes: [], omitted: 0, x: 1 }]) assert.equal(readContrast(value), null);
	assert.deepEqual(contrastCounts([good, { ...good, result: 'violation', ratio: null }]), { violation: 1, incomplete: 0, pass: 1, unknownRatio: 1 });
});

test('the query reads the sidecar of run B, refuses a link and bounds the answer (R6.48)', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'tk-contrast-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const nodes = Array.from({ length: 30 }, (_, index) => ({ result: 'violation', selector: `.n${index}`, ratio: 2, expected: 4.5, foreground: '#777777', background: '#ffffff', fontSizePx: 16, fontWeight: 'normal' }));
	await mkdir(join(root, 'runs', 'b', 'a11y', 'home'), { recursive: true });
	await writeFile(join(root, 'runs/b/a11y/home/desktop.json'), JSON.stringify({ status: 'complete', contrast: { version: 1, nodes, omitted: 5 } }));
	const index = { evidence: { src: 'runs/b/a11y/home/desktop.json' } };
	const answer = await contrastAnswer(root, index, 10);
	assert.equal(answer.contrast.nodes.length, 10);
	assert.equal(answer.nodesOmitted, 25);
	assert.deepEqual(answer.counts, { violation: 30, incomplete: 0, pass: 0, unknownRatio: 0 });
	const result = { ...answer, contrast: { ...answer.contrast, nodes: [...answer.contrast.nodes] } };
	fitContrastAnswer(result, 600);
	assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 600 && result.nodesOmitted === 25 + 10 - result.contrast.nodes.length);
	// No key, an unsafe path or a link: contrast is null and names the pack.
	await writeFile(join(root, 'runs/b/a11y/home/old.json'), JSON.stringify({ status: 'complete' }));
	assert.equal((await contrastAnswer(root, { evidence: { src: 'runs/b/a11y/home/old.json' } }, 10)).contrast, null);
	assert.match((await contrastAnswer(root, { evidence: { src: '../x.json' } }, 10)).next, /capture --packs/);
	await symlink(join(root, 'runs/b/a11y/home/desktop.json'), join(root, 'runs/b/a11y/home/link.json'));
	assert.equal((await contrastAnswer(root, { evidence: { src: 'runs/b/a11y/home/link.json' } }, 10)).contrast, null);
});
