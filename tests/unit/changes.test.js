import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { layoutOmitted, reportChanges } from '../../src/report/changes.js';
import { findingIsExplained } from '../../src/report/classify.js';
import { runItems } from '../../src/report/run-items.js';
import { validateReport } from '../../src/report/model.js';
import { queryChanges } from '../../src/query/changes.js';
import { outputBytes } from '../../src/query/bound.js';
import { dispatch, parseCommand } from '../../src/cli/run.js';

const FIXTURE = JSON.parse(readFileSync(new URL('../fixtures/reports/v4.json', import.meta.url), 'utf8'));
const done = (more = {}) => ({ state: 'complete', ...more });
const row = (id, artifacts, more = {}) => ({ id, state: 'complete', artifacts: Object.fromEntries(artifacts.map((kind) => [kind, done(kind === 'content' ? { diff: { checks: 1 } } : {})])), ...more });
const entry = (id, viewports, more = {}) => ({ id, kind: 'page', title: id, path: `/${id}`, viewports, ...more });
let serial = 0;
const finding = (targetId, viewportId, artifact, more = {}) => ({ id: `f${serial += 1}`, targetId, viewportId, artifact, message: `${artifact} differs.`, ...more });
const report = (entries, findings, more = {}) => ({ schemaVersion: 4, entries, findings, causes: [], checks: {}, pair: { aRunId: 'a', bRunId: 'b', key: 'k', kind: 'update' }, meta: {}, ...more });
const ids = (change) => change.parts.flatMap((part) => part.findings.map((each) => each.id));

test('R10.91 rule 1: the appearance of a target is one change over its viewports, and names each part', () => {
	const kinds = ['screenshot', 'html', 'content'];
	const findings = ['desktop', 'mobile'].flatMap((viewport) => [finding('home', viewport, 'screenshot'), finding('home', viewport, 'html'), finding('home', viewport, 'content', { checkId: 'text-difference' })]);
	const other = finding('about', 'desktop', 'screenshot');
	const changes = reportChanges(report([entry('home', [row('desktop', kinds), row('mobile', kinds)]), entry('about', [row('desktop', kinds)])], [...findings, other]));
	assert.deepEqual(changes.map(({ kind, targetId, count }) => [kind, targetId, count]), [['appearance', 'home', 6], ['appearance', 'about', 1]]);
	assert.deepEqual(changes[0].parts.map((part) => [part.artifact, part.findings.length, part.cells.map((cell) => cell.viewportId)]), kinds.map((kind) => [kind, 2, ['desktop', 'mobile']]));
	assert.equal(changes[0].properties, null);
});

test('R10.91 rule 2: a layout part of a target is one change over its properties and viewports', () => {
	const layout = (target, viewport, part, property) => finding(target, viewport, 'layout', { checkId: 'layout', part, property });
	const cells = [row('desktop', ['layout']), row('mobile', ['layout'])];
	const changes = reportChanges(report([entry('home', cells), entry('about', cells)], [layout('home', 'desktop', 'heading', 'gap'), layout('home', 'desktop', 'logo', 'gap'),
		layout('home', 'mobile', 'heading', 'color'), layout('home', 'mobile', 'heading', 'gap'), layout('about', 'mobile', 'heading', 'gap')]));
	assert.deepEqual(changes.map(({ kind, targetId, layoutPart, properties, count }) => [kind, targetId, layoutPart, properties, count]),
		[['design', 'home', 'heading', ['gap', 'color'], 3], ['design', 'home', 'logo', ['gap'], 1], ['design', 'about', 'heading', ['gap'], 1]]);
	// A finding of an older report names no part: rule 3 takes it.
	const [old] = reportChanges(report([entry('home', cells)], [layout('home', 'desktop', undefined, undefined)]));
	assert.deepEqual([old.kind, old.check, old.layoutPart], ['check', 'layout', null]);
});

test('R10.91 rule 3: the same check with exactly the same message is one change over targets and viewports', () => {
	const cells = [row('desktop', ['content', 'status']), row('mobile', ['content', 'status'])];
	const link = (target, viewport, message = 'A link is broken.') => finding(target, viewport, 'content', { checkId: 'internal-links', message });
	const findings = [link('home', 'desktop'), link('home', 'mobile'), link('about', 'desktop'), link('about', 'mobile', 'A link is broken'),
		finding('about', 'desktop', 'status', { message: 'A link is broken.' }), finding('about', 'mobile', 'content', { checkId: 'status', message: 'A link is broken.' }), finding('about', 'mobile', 'content', { checkId: 'internal-links', message: 7 })];
	const changes = reportChanges(report([entry('home', cells), entry('about', cells)], findings));
	assert.deepEqual(changes.map(({ kind, check, message, targetId, count }) => [kind, check, message, targetId, count]), [
		['check', 'internal-links', 'A link is broken.', null, 3], ['check', 'status', 'A link is broken.', null, 1],
		['check', 'internal-links', 'A link is broken', null, 1], ['check', 'status', 'A link is broken.', null, 1], ['check', 'internal-links', null, null, 1]]);
	// An empty message is not an absent one.
	assert.deepEqual(reportChanges(report([entry('home', cells)], [link('home', 'desktop', ''), link('home', 'mobile', null)])).map(({ message, count }) => [message, count]), [['', 1], [null, 1]]);
	// Two messages that are not text are not the same message, and none of them is shown.
	assert.deepEqual(reportChanges(report([entry('home', cells)], [7, { a: 1 }, 7, undefined].map((message) => link('home', 'desktop', message)))).map(({ message, count }) => [message, count]), [[null, 2], [null, 1], ['A link is broken.', 1]]);
	// A deep message does not stop the query.
	const deep = JSON.parse(`${'['.repeat(20000)}${']'.repeat(20000)}`);
	assert.deepEqual(reportChanges(report([entry('home', cells)], [deep, deep].map((message) => link('home', 'desktop', message)))).map(({ message, count }) => [message, count]), [[null, 1], [null, 1]]);
});

test('R10.91: each finding to decide is in exactly one change, and no other finding is in one', () => {
	const kinds = ['screenshot', 'html', 'content', 'layout'];
	const known = { id: 'known', known: true };
	const findings = [finding('home', 'desktop', 'screenshot'), finding('home', 'desktop', 'html', { causeId: 'known' }), finding('home', null, 'html'), finding('home', 'mobile', 'content', { checkId: 'text-difference' }),
		finding('home', 'desktop', 'content', { checkId: 'x', causeId: 'known' }), finding('home', 'desktop', 'content', { checkId: 'x' }), finding('home', null, 'lint', { checkId: 'rule' }),
		finding('home', 'mobile', 'layout', { checkId: 'layout', part: 'p', property: 'gap' }), finding('ref', 'desktop', 'screenshot'), finding('late', 'desktop', 'content', { checkId: 'x' }), finding('late', 'desktop', 'screenshot')];
	const value = report([entry('home', [row('desktop', kinds), row('mobile', kinds)]), entry('ref', [row('desktop', kinds)], { judge: 'oracle' }),
		entry('late', [{ id: 'desktop', state: 'failed', artifacts: { content: { state: 'failed' }, screenshot: { state: 'failed' } } }])], findings, { causes: [known], checks: { x: { basis: 'relative' } } });
	const items = runItems(value), changes = reportChanges(value, items);
	const expected = [...new Set(items.toDecide.flatMap((item) => item.findings).filter((each) => !findingIsExplained(value, each)).map((each) => each.id))];
	const listed = changes.flatMap(ids);
	assert.deepEqual([...listed].sort(), [...expected].sort());
	assert.equal(new Set(listed).size, listed.length);
	assert.equal(changes.reduce((sum, change) => sum + change.count, 0), listed.length);
	// The spread finding counts once and names both cells. The explained and the oracle findings stay out, and so does a
	// screenshot finding of a failed screenshot (R8.12).
	assert.equal(changes[0].parts.find((part) => part.artifact === 'html').findings.length, 1);
	assert.deepEqual(changes[0].parts.find((part) => part.artifact === 'html').cells.map((cell) => cell.viewportId), ['desktop', 'mobile']);
	for (const index of [1, 4, 8, 10]) assert.ok(!listed.includes(findings[index].id), `finding ${index}`);
	assert.ok(listed.includes(findings[9].id));
});

test('R10.91: a change takes the place of its first item, and a report without a finding has none', () => {
	const cells = [row('desktop', ['screenshot', 'content'])];
	const findings = [finding('b', 'desktop', 'screenshot'), finding('b', 'desktop', 'content', { checkId: 'x', message: 'm' }), finding('a', 'desktop', 'content', { checkId: 'x', message: 'm' })];
	const changes = reportChanges(report([entry('a', cells), entry('b', cells)], findings));
	assert.deepEqual(changes.map((change) => change.kind), ['check', 'appearance']);
	assert.deepEqual(reportChanges(report([entry('a', cells)], [])), []);
});

test('R9.13, R10.91: differences without a finding are listed once for each layout cell', () => {
	const cell = (id, findingsOmitted) => ({ id, state: 'complete', artifacts: { layout: done({ diff: { findingsOmitted } }) } });
	assert.deepEqual(layoutOmitted(report([entry('home', [cell('desktop', 4), cell('mobile', 0)]), entry('about', [cell('desktop', 'many'), cell('mobile', 2)])], [])),
		[{ targetId: 'home', viewportId: 'desktop', count: 4 }, { targetId: 'about', viewportId: 'mobile', count: 2 }]);
});

// A valid report file: the fixture with `targets` copies of its page and one finding of a check on each copy.
async function withReport(change, run) {
	const root = await mkdtemp(join(tmpdir(), 'changes-'));
	try {
		const value = structuredClone(FIXTURE);
		change(value);
		assert.deepEqual(validateReport(value), []);
		const path = join(root, 'report.json');
		await writeFile(path, JSON.stringify(value));
		return await run(path, value);
	} finally { await rm(root, { recursive: true, force: true }); }
}
const many = (count, message = (index) => `Message ${index}`) => (value) => {
	const home = value.entries.find((each) => each.id === 'home');
	value.entries = Array.from({ length: count }, (_, index) => ({ ...structuredClone(home), id: `page-${index}` }));
	value.findings = value.entries.map((each, index) => ({ id: `text-${index}`, targetId: each.id, viewportId: 'desktop', artifact: 'content', checkId: 'heading-outline', runId: value.pair.bRunId, layer: 'package', message: message(index) }));
	for (const key of ['known_diffs', 'delta', 'allowlist', 'decisions', 'standing', 'components', 'layout']) delete value[key];
	value.causes = [];
};

test('R11.34: the answer names the changes, their parts and the counts of the rest', async () => {
	await withReport(many(3, () => 'Same message.'), async (path) => {
		const answer = await queryChanges(path);
		assert.deepEqual(Object.keys(answer), ['changes', 'changesOmitted', 'layoutOmitted', 'layoutOmittedLeftOut', 'notMeasured', 'next']);
		assert.deepEqual(answer.changes, [{ kind: 'check', check: 'heading-outline', message: 'Same message.', targetId: null, layoutPart: null, properties: null, count: 3,
			parts: [{ artifact: 'content', count: 3, findings: [0, 1, 2].map((index) => ({ target: `page-${index}`, viewport: 'desktop', id: `text-${index}` })), findingsLeftOut: 0 }] }]);
		assert.equal(answer.next[0], 'query REPORT --target page-0 --viewport desktop --artifact content');
		const cut = await queryChanges(path, { maxTargets: 2 });
		assert.deepEqual([cut.changes[0].count, cut.changes[0].parts[0].findings.length, cut.changes[0].parts[0].findingsLeftOut], [3, 2, 1]);
		await assert.rejects(queryChanges(path, { maxTargets: 0 }), /maxTargets/);
	});
	await withReport((value) => { many(1)(value); value.findings = []; }, async (path) => {
		const answer = await queryChanges(path);
		assert.deepEqual([answer.changes, answer.changesOmitted], [[], 0]);
		assert.match(answer.next[0], /^No finding to decide/);
	});
});

test('R11.2, R11.34: a hostile report stays under the limit, and each cut is counted', async () => {
	await withReport((value) => { many(1000, (index) => `${index} ${'<b>\u0001'.repeat(200)}`)(value); }, async (path) => {
		const answer = await queryChanges(path, { maxTargets: 1000 });
		assert.ok(outputBytes(answer) <= 60000);
		assert.ok(answer.changes.length > 0);
		assert.equal(answer.changes.length + answer.changesOmitted, 1000);
		assert.ok(answer.changes.every((change) => change.messageTruncated && change.message.length === 300));
		// Fewer findings come first: no change is left out while a part still lists a finding.
		assert.ok(answer.changes.every((change) => change.parts[0].findingsLeftOut === 1 && change.parts[0].findings.length === 0));
	});
	// Many cells without a finding, in reports with few and with many changes, for several lengths of an ID.
	const cells = (count, message, length) => (value) => {
		many(count, message)(value);
		value.entries.forEach((each, index) => {
			each.id = `${'p'.repeat(length)}-${index}`;
			value.findings[index].targetId = each.id;
			each.viewports[0].artifacts.layout = { ...each.viewports[0].artifacts.content, diff: { ...each.viewports[0].artifacts.content.diff, findingsOmitted: 5 }, scope: undefined };
		});
	};
	for (const length of [1, 40, 120, 190]) {
		for (const [message, changes] of [[() => 'Same message.', 1], [(index) => `Message ${index % 5}`, 5], [(index) => `Message ${index}`, 400]]) {
			await withReport(cells(400, message, length), async (path) => {
				const answer = await queryChanges(path, { maxTargets: 1000, limit: 12000 });
				const listed = answer.changes.flatMap((change) => change.parts).reduce((sum, part) => sum + part.findings.length, 0);
				assert.ok(outputBytes(answer) <= 12000);
				assert.equal(answer.layoutOmitted.length + answer.layoutOmittedLeftOut, 400);
				assert.ok(answer.layoutOmitted.length > 0 && answer.layoutOmittedLeftOut > 0);
				assert.equal(answer.changes.length + answer.changesOmitted, changes);
				if (changes < 400) assert.ok(answer.changesOmitted === 0 && listed > 0, `${length}, ${changes}`);
				else assert.ok(answer.changes.length > 1 && answer.changesOmitted > 0 && listed === 0, `${length}, ${changes}`);
			});
		}
	}
	// The cells alone fit with a few bytes to spare: the changes still do not leave the answer.
	await withReport(cells(400, (index) => `Message ${index % 5}`, 14), async (path) => {
		const full = await queryChanges(path, { maxTargets: 1000, limit: 10_000_000 });
		const limit = outputBytes({ ...full, changes: [], changesOmitted: 5 }) + 20;
		const answer = await queryChanges(path, { maxTargets: 1000, limit });
		assert.ok(outputBytes(answer) <= limit);
		assert.deepEqual([answer.changes.length, answer.changesOmitted], [5, 0]);
	});
});

test('R11.2, R11.34: a long ID carries a flag, a long list of properties is cut, and gaps are counted', async () => {
	const part = (index) => ({ id: `layout-${index}`, targetId: 'page-0', viewportId: 'desktop', artifact: 'layout', checkId: 'layout', layer: 'package', severity: 'warning', message: 'm', part: 'heading', property: `paint.p${'x'.repeat(index)}` });
	await withReport((value) => {
		many(1)(value);
		value.findings = Array.from({ length: 60 }, (_, index) => part(index));
		value.findings[0].id = 'x'.repeat(300);
		value.checks = { ...value.checks, layout: { basis: 'relative', layer: 'package', title: 'Layout' } };
		value.entries.push({ ...structuredClone(value.entries[0]), id: 'late', viewports: [{ id: 'desktop', state: 'failed', error: 'No answer.' }] });
	}, async (path) => {
		const answer = await queryChanges(path);
		const [change] = answer.changes;
		assert.deepEqual([change.kind, change.layoutPart, change.properties.length, change.propertiesOmitted], ['design', 'heading', 50, 10]);
		assert.equal(change.parts[0].findings[0].idTruncated, true);
		assert.equal(change.parts[0].findings[1].idTruncated, undefined);
		assert.ok(answer.notMeasured > 0);
		assert.equal(answer.notMeasured, runItems(JSON.parse(readFileSync(path, 'utf8'))).notMeasured.length);
		// The layout artifact is not in the index, so no query command can read it (R11.5).
		assert.deepEqual(answer.next, ['Open the report in the viewer with test-kit serve.']);
	});
	// A finding without a viewport on a target without that artifact: `query` needs a viewport for `content`.
	await withReport((value) => { many(1)(value); value.findings[0].viewportId = null; value.entries[0].artifacts = { content: structuredClone(value.entries[0].viewports[0].artifacts.content) }; delete value.entries[0].viewports[0].artifacts.content; }, async (path) => {
		assert.deepEqual((await queryChanges(path)).next, ['Open the report in the viewer with test-kit serve.']);
	});
});

test('R11.34: a message is cut at 300 characters, and never inside one', async () => {
	const messages = ['', `${'x'.repeat(298)}😀y`, `${'x'.repeat(298)}😀yz`, '😀'.repeat(300), '😀'.repeat(301)];
	await withReport(many(messages.length, (index) => messages[index]), async (path) => {
		const { changes } = await queryChanges(path);
		assert.deepEqual(changes.map(({ message, messageTruncated }) => [message, messageTruncated]), [['', undefined], [messages[1], undefined], [`${'x'.repeat(298)}😀…`, true], [messages[3], undefined], [`${'😀'.repeat(299)}…`, true]]);
	});
});

test('R11.2: a cut property of a design change carries the flag', async () => {
	const property = (length) => (value) => {
		many(1)(value);
		Object.assign(value.findings[0], { artifact: 'layout', checkId: 'layout', part: 'heading', property: `paint.${'p'.repeat(length - 6)}` });
		value.checks = { ...value.checks, layout: { basis: 'relative', layer: 'package', title: 'Layout' } };
		delete value.findings[0].runId;
	};
	for (const [length, flag] of [[200, undefined], [201, true]]) {
		await withReport(property(length), async (path) => {
			const [change] = (await queryChanges(path)).changes;
			assert.deepEqual([change.kind, change.idTruncated, change.properties[0].length], ['design', flag, 200]);
		});
	}
});

test('R11.34: the command line takes --changes with --max-targets only', async () => {
	assert.deepEqual(parseCommand(['query', 'r.json', '--changes', '--max-targets', '5']).options.maxTargets, 5);
	for (const more of [['--target', 'home'], ['--near'], ['--max-lines', '4'], ['--store', 's']]) assert.throws(() => parseCommand(['query', 'r.json', '--changes', ...more]), /query --/);
	await withReport(many(2), async (path) => {
		const { output, exitCode } = await dispatch(parseCommand(['query', path, '--changes', '--max-targets', '1']));
		assert.deepEqual([exitCode, output.changes.length, output.changesOmitted], [0, 1, 1]);
	});
});
