import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queryExceptions, nextCommand, MAX_SIDECAR_BYTES, MAX_SIDECARS_BYTES } from '../../src/query/exceptions.js';
import { exceptionFacts } from '../../src/report/exceptions.js';
import { parseCommand, dispatch } from '../../src/cli/run.js';
import { validateReport } from '../../src/report/model.js';

const FIXTURE = JSON.parse(readFileSync(new URL('../fixtures/reports/v4.json', import.meta.url), 'utf8'));
const B_RUN = FIXTURE.pair.bRunId;

// A target cloned from the fixture: one desktop row with a screenshot and a content artifact that selects both checks.
function target(id, { path = `/${id}`, kind = 'page', availability = 'ok', components = ['card'], contentState = 'complete', scope = true } = {}) {
	const entry = structuredClone(FIXTURE.entries[0]);
	entry.id = id; entry.title = id; entry.path = path; entry.kind = kind;
	const row = entry.viewports[0];
	row.availability = { a: 'ok', b: availability };
	row.components = { a: null, b: components === null ? { state: 'missing', items: [], diagnostic: 'Not measured.' } : { state: 'complete', items: components.map((item) => ({ id: item, count: 1 })) } };
	row.artifacts.content.state = contentState;
	if (!scope) delete row.artifacts.content.scope;
	return entry;
}
const outline = (targetId, extra = {}) => ({ id: `content-${targetId}-desktop-heading-outline-0`, targetId, viewportId: 'desktop', artifact: 'content', checkId: 'heading-outline', runId: B_RUN, layer: 'package', severity: 'warning', message: 'The page has no h1.', ...extra });
const pixels = (targetId, extra = {}) => ({ id: `${targetId}-desktop`, targetId, viewportId: 'desktop', artifact: 'screenshot', layer: 'package', message: 'Screenshot pixels differ.', ...extra });

function report(entries, findings, extra = {}) {
	const value = { ...structuredClone(FIXTURE), entries, findings, ...extra };
	delete value.delta;
	delete value.meta.componentsOmitted;
	return value;
}

async function written(value, files = {}) {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-exceptions-'));
	for (const [path, content] of Object.entries(files)) {
		await mkdir(join(dir, path, '..'), { recursive: true });
		await writeFile(join(dir, path), typeof content === 'string' ? content : JSON.stringify(content));
	}
	await writeFile(join(dir, 'report.json'), JSON.stringify(value));
	return { dir, path: join(dir, 'report.json') };
}

test('R9.23, R9.24, R9.25: the failing cells against the matching cells, with the facts that differ first', async () => {
	const entries = [
		target('blog-a', { path: '/blog/a', components: ['card', 'hero'] }), target('blog-b', { path: '/blog/b', components: ['card', 'hero'] }),
		target('shop-a', { path: '/shop/a' }), target('shop-b', { path: '/shop/b' }), target('home', { path: '/', kind: 'component', availability: 'http-error' }),
		target('broken', { path: '/blog/c', contentState: 'failed' }),
	];
	const value = report(entries, [outline('blog-a'), outline('blog-b'), outline('broken')]);
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value);
	try {
		const answer = await queryExceptions(path, { check: 'heading-outline' });
		assert.equal(answer.basis, 'absolute');
		assert.deepEqual(answer.counts, { failing: 2, explained: 0, matching: 3, unmeasured: 1 }, 'a cell whose artifact is not complete is unmeasured, also with a finding');
		assert.deepEqual(answer.failing, [{ targetId: 'blog-a', viewportId: 'desktop', findings: 1 }, { targetId: 'blog-b', viewportId: 'desktop', findings: 1 }]);
		assert.equal(answer.comparable, true);
		assert.deepEqual(answer.hiddenFacts, ['viewportId', 'viewportWidth', 'group'], 'facts with one value everywhere are hidden');
		assert.deepEqual(answer.facts[0].name, 'pathPrefix', 'the fact that separates the groups best comes first');
		assert.deepEqual(answer.facts[0].values, [{ value: '/blog', failing: 2, matching: 0 }, { value: '/shop', failing: 0, matching: 2 }, { value: '/', failing: 0, matching: 1 }]);
		const components = answer.facts.find((fact) => fact.name === 'components');
		assert.deepEqual(components.values, [{ value: 'card', failing: 2, matching: 3 }, { value: 'hero', failing: 2, matching: 0 }], 'a list fact counts each item');
		assert.deepEqual(answer.facts.find((fact) => fact.name === 'availabilityB').values, [{ value: 'ok', failing: 2, matching: 2 }, { value: 'http-error', failing: 0, matching: 1 }]);
		assert.equal(answer.stepsUnread, undefined, 'only a behavior check reads steps');
		assert.match(answer.note, /correlation/);
		assert.equal(answer.next[0], 'query REPORT --target blog-a --viewport desktop --artifact content');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.23, R11.6: the groups follow the shared classifier: a finding with no viewport, and an empty check set', async () => {
	const entries = [target('wide'), target('empty'), target('plain')];
	entries[1].viewports[0].artifacts.content.diff.checks = 0;
	const value = report(entries, [outline('wide', { viewportId: null })]);
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value);
	try {
		const answer = await queryExceptions(path, { check: 'heading-outline' });
		assert.deepEqual(answer.counts, { failing: 1, explained: 0, matching: 1, unmeasured: 1 }, 'a finding with no viewportId fails each viewport; a content artifact that ran no check is unmeasured, never matching');
		assert.deepEqual(answer.failing, [{ targetId: 'wide', viewportId: 'desktop', findings: 1 }]);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.23, R8.12, R6.1: an oracle target and a status cell with no finding are unmeasured, never matching', async () => {
	const entries = [target('judged'), target('judged-fail'), target('plain'), target('fails')];
	entries[0].judge = 'oracle'; entries[1].judge = 'oracle';
	for (const entry of entries) {
		const shot = structuredClone(entry.viewports[0].artifacts.screenshot);
		for (const side of ['a', 'b', 'diff']) { shot[side].kind = 'status'; shot[side].src = shot[side].src.replace(/screenshots|png$/g, (part) => part === 'png' ? 'json' : 'status'); }
		delete shot.diff.ratio; shot.diff.changed = false;
		entry.viewports[0].artifacts.status = shot;
	}
	const status = (targetId) => ({ id: `${targetId}-desktop-status`, targetId, viewportId: 'desktop', artifact: 'status', layer: 'package', severity: 'error', message: 'Status differs.' });
	const value = report(entries, [outline('judged-fail'), outline('fails'), status('fails')]);
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value);
	try {
		const outlined = await queryExceptions(path, { check: 'heading-outline' });
		assert.deepEqual(outlined.counts, { failing: 1, explained: 0, matching: 1, unmeasured: 2 }, 'an oracle target has the class oracle, with or without a finding');
		const statuses = await queryExceptions(path, { check: 'status' });
		assert.deepEqual(statuses.counts, { failing: 1, explained: 0, matching: 0, unmeasured: 3 }, 'equal status evidence is not a match');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.23, R9.9: a cell at target scope has viewportId null and counts only the findings with no viewport', async () => {
	const lint = (id) => ({ state: 'complete', scope: { checks: ['heading-outline'] }, evidence: { ...structuredClone(FIXTURE.entries[0].viewports[0].artifacts.screenshot.b), kind: 'lint', tool: 'eslint', src: `runs/${B_RUN}/lint/${id}.json` }, result: { violations: true, checks: 1 } });
	const entries = [target('lint-fail', { kind: 'component' }), target('lint-pass', { kind: 'component' })];
	entries[0].artifacts = { lint: lint('lint-fail') }; entries[1].artifacts = { lint: lint('lint-pass') };
	const lintFinding = (targetId) => ({ id: `lint-${targetId}`, targetId, artifact: 'lint', checkId: 'heading-outline', runId: B_RUN, layer: 'project', severity: 'warning', message: 'Lint.', location: { file: 'src/example-site/card.js', line: 1 } });
	const value = report(entries, [lintFinding('lint-fail'), outline('lint-pass', { viewportId: null })]);
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value);
	try {
		const answer = await queryExceptions(path, { check: 'heading-outline', maxTargets: 50 });
		const groups = (list) => list.map((cell) => `${cell.targetId}:${cell.viewportId}`).sort();
		assert.deepEqual(groups(answer.failing), ['lint-fail:null', 'lint-pass:desktop'], 'a content finding with no viewport fails its viewport cells, not the lint cell at target scope');
		assert.deepEqual(answer.counts, { failing: 2, explained: 0, matching: 2, unmeasured: 0 });
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.24: the sidecars of all cells together are read up to 64 MiB; each cell after the bound is unread', async () => {
	const count = Math.floor(MAX_SIDECARS_BYTES / MAX_SIDECAR_BYTES) + 2;
	const entries = [];
	const files = {};
	const body = JSON.stringify({ state: 'complete', changed: false, steps: [{ id: 'open', title: 'open', state: 'same', contract: 'menu', resultA: { state: 'complete' }, resultB: { state: 'complete' } }] });
	const padded = body + ' '.repeat(MAX_SIDECAR_BYTES - body.length);
	for (let index = 0; index < count; index += 1) {
		const id = `b${index}`;
		const entry = target(id);
		entry.viewports[0].artifacts.behavior = { state: 'complete', scope: { checks: ['behavior.menu'] },
			a: { src: `runs/a/behavior/${id}.json`, kind: 'behavior', tool: 'test-kit-behavior', version: '1', settingsHash: 'sha256:' + 'f'.repeat(64) },
			b: { src: `runs/b/behavior/${id}.json`, kind: 'behavior', tool: 'test-kit-behavior', version: '1', settingsHash: 'sha256:' + 'f'.repeat(64) },
			diff: { kind: 'behavior', src: `diff/behavior/${id}.json`, tool: 'test-kit-behavior-compare', version: '1', settingsHash: 'sha256:' + 'f'.repeat(64), changed: false, steps: 1 } };
		entries.push(entry);
		files[`diff/behavior/${id}.json`] = padded;
	}
	const value = report(entries, [], { checks: { ...FIXTURE.checks, 'behavior.menu': { basis: 'relative', layer: 'project', title: 'menu' } } });
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value, files);
	try {
		const answer = await queryExceptions(path, { check: 'behavior.menu' });
		assert.equal(answer.counts.matching, count);
		assert.equal(answer.stepsUnread, count - Math.floor(MAX_SIDECARS_BYTES / MAX_SIDECAR_BYTES), 'every cell after the bound counts as unread');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.25: next carries a report ID into a command line only when the ID is plain', async () => {
	const entries = [target('x$(touch pwn);echo', { path: '/a' }), target('plain', { path: '/b' })];
	const value = report(entries, [outline('x$(touch pwn);echo')]);
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value);
	try {
		const answer = await queryExceptions(path, { check: 'heading-outline' });
		assert.equal(answer.next[0], 'Open the failing target in the viewer with test-kit serve.');
		assert.ok(!answer.next.join(' ').includes('$('), 'no shell text from the report reaches a command line');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.25, R11.5: next names the query of each artifact that query reads, and the viewer for the rest', () => {
	assert.equal(nextCommand('home', 'desktop', 'console'), 'query REPORT --target home --viewport desktop --artifact console');
	assert.equal(nextCommand('@project', null, 'lint'), 'query REPORT --target @project --artifact lint');
	assert.equal(nextCommand('@project', null, 'site-files'), 'query REPORT --artifact site-files');
	assert.equal(nextCommand('home', 'desktop', 'screenshot'), 'Open the failing target in the viewer with test-kit serve.');
	assert.equal(nextCommand('-x', 'desktop', 'html'), 'Open the failing target in the viewer with test-kit serve.', 'an ID that reads as a flag is not plain');
});

test('R9.23: explained cells, a check with no comparison, an index without scope and the checkless comparisons', async () => {
	const entries = [target('one'), target('two'), target('three', { scope: false }), target('four', { scope: false })];
	const value = report(entries, [pixels('one', { causeId: 'known-shift' }), pixels('two', { checkId: null }), outline('three')], { causes: [{ id: 'known-shift', known: true, label: 'Known shift' }] });
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value);
	try {
		const shots = await queryExceptions(path, { check: 'screenshot', maxTargets: 1 });
		assert.equal(shots.basis, 'relative');
		assert.deepEqual(shots.counts, { failing: 1, explained: 1, matching: 2, unmeasured: 0 }, 'a checkless finding with checkId null fails like one without the key');
		assert.deepEqual(shots.explained, [{ targetId: 'one', viewportId: 'desktop', findings: 1 }]);
		assert.equal(shots.next[0], 'Open the failing target in the viewer with test-kit serve.', 'query --artifact does not read a screenshot');
		// A version 2 index makes no claim of selection: no finding there is unmeasured, a finding still fails.
		const outlined = await queryExceptions(path, { check: 'heading-outline' });
		assert.deepEqual(outlined.counts, { failing: 1, explained: 0, matching: 2, unmeasured: 1 });
		// Only matching cells: no share compares, so no fact is hidden.
		const text = await queryExceptions(path, { check: 'text-difference' });
		assert.deepEqual(text.counts, { failing: 0, explained: 0, matching: 2, unmeasured: 2 });
		assert.equal(text.comparable, false);
		assert.deepEqual(text.hiddenFacts, []);
		assert.equal(text.facts[0].name, 'viewportId', 'facts keep their fixed order');
		await assert.rejects(queryExceptions(path, { check: 'nope' }), /Unknown check\. The report knows: screenshot, html, status, heading-outline, text-difference\./);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.24: a behavior check reads the steps of each cell from its sidecar, with the file rules and bounds', async () => {
	const behaviorTarget = (id, src) => {
		const entry = target(id);
		entry.viewports[0].artifacts.behavior = { state: 'complete', scope: { checks: ['behavior.menu'] },
			a: { src: `runs/a/behavior/${id}.json`, kind: 'behavior', tool: 'test-kit-behavior', version: '1', settingsHash: 'sha256:' + 'f'.repeat(64) },
			b: { src: `runs/b/behavior/${id}.json`, kind: 'behavior', tool: 'test-kit-behavior', version: '1', settingsHash: 'sha256:' + 'f'.repeat(64) },
			diff: { kind: 'behavior', src, tool: 'test-kit-behavior-compare', version: '1', settingsHash: 'sha256:' + 'f'.repeat(64), changed: true, steps: 2 } };
		return entry;
	};
	const step = (id, state, contract = 'menu') => ({ id, title: id, state, contract, resultA: { state: 'complete' }, resultB: { state: 'complete' } });
	const sidecar = (steps) => ({ state: 'complete', changed: steps.some((item) => item.state !== 'same'), steps });
	const entries = [behaviorTarget('t1', 'diff/behavior/t1.json'), behaviorTarget('t2', 'diff/behavior/t2.json'), behaviorTarget('t3', 'diff/behavior/t3.json'), behaviorTarget('t4', 'diff/behavior/t4.json'), behaviorTarget('t5', 'diff/linked/t5.json')];
	const finding = (targetId, stepId) => ({ id: `behavior-${targetId}-desktop-${stepId}`, targetId, viewportId: 'desktop', artifact: 'behavior', checkId: 'behavior.menu', layer: 'project', causeId: null, message: `${stepId}: changed`, severity: 'warning' });
	const value = report(entries, [finding('t1', 'open'), finding('t2', 'open')], { checks: { ...FIXTURE.checks, 'behavior.menu': { basis: 'relative', layer: 'project', title: 'menu' } } });
	assert.deepEqual(validateReport(value), []);
	const { dir, path } = await written(value, {
		'diff/behavior/t1.json': sidecar([step('open', 'changed'), step('close', 'same'), step('other', 'changed', 'cart')]),
		'diff/behavior/t2.json': sidecar([step('open', 'changed')]),
		'diff/behavior/t3.json': sidecar([step('open', 'same')]),
		'outside.json': sidecar([step('open', 'same')]),
		'elsewhere/t5.json': sidecar([step('open', 'same')]),
	});
	try {
		await symlink(join(dir, 'outside.json'), join(dir, 'diff/behavior/t4.json'));
		await symlink(join(dir, 'elsewhere'), join(dir, 'diff/linked'));
		const answer = await queryExceptions(path, { check: 'behavior.menu' });
		assert.deepEqual(answer.counts, { failing: 2, explained: 0, matching: 3, unmeasured: 0 });
		assert.equal(answer.stepsUnread, 2, 'a sidecar that is a symbolic link, or under a linked folder, is not read');
		assert.equal(answer.facts[0].name, 'steps');
		assert.deepEqual(answer.facts[0].values, [{ value: 'open', failing: 2, matching: 0 }, { value: null, failing: 0, matching: 2 }], 'only changed or failed steps of this contract; an unread sidecar is null');
		assert.equal(answer.next[0], 'query REPORT --target t1 --viewport desktop --artifact behavior');
		await writeFile(join(dir, 'diff/behavior/t2.json'), 'x'.repeat(MAX_SIDECAR_BYTES + 1));
		assert.equal((await queryExceptions(path, { check: 'behavior.menu' })).stepsUnread, 3, 'a sidecar over 2 MiB is not read');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.24: the facts hold more values than a call takes arguments', () => {
	const cell = (group) => ({ group, entry: { id: group }, row: null, viewportId: null });
	const cells = [cell('failing'), cell('matching')];
	const steps = new Map([[cells[0], Array.from({ length: 200000 }, (_, i) => `step-${i}`)], [cells[1], []]]);
	const { facts } = exceptionFacts({ meta: {} }, cells, steps);
	assert.deepEqual([facts[0].name, facts[0].values.length, facts[0].valuesOmitted], ['steps', 20, 199980]);
});

test('R9.25, R11.2: the lists are bounded and the answer stays under the byte limit', async () => {
	const entries = Array.from({ length: 400 }, (_, index) => target(`t${index}-${'x'.repeat(190)}`, { path: `/p${index}/x`, components: [`c${index}`] }));
	const findings = entries.filter((_, index) => index % 4).map((entry) => outline(entry.id));
	const { dir, path } = await written(report(entries, findings));
	try {
		const answer = await queryExceptions(path, { check: 'heading-outline', maxTargets: 1000 });
		assert.equal(answer.counts.failing, 300);
		assert.ok(Buffer.byteLength(JSON.stringify(answer)) < 60000);
		assert.ok(answer.failingOmitted > 0, 'the cut list says how many it left out');
		const prefix = answer.facts.find((fact) => fact.name === 'pathPrefix');
		assert.equal(prefix.values.length, 20);
		assert.equal(prefix.valuesOmitted, 380);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.23: the command line takes --exceptions with --check and --max-targets only', async () => {
	assert.deepEqual(parseCommand(['query', 'r.json', '--exceptions', '--check', 'heading-outline', '--max-targets', '5']).options, { exceptions: true, check: 'heading-outline', 'max-targets': '5', maxTargets: 5 });
	assert.throws(() => parseCommand(['query', 'r.json', '--exceptions']), /needs --check/);
	assert.throws(() => parseCommand(['query', 'r.json', '--check', 'x']), /--check needs --exceptions/);
	assert.throws(() => parseCommand(['query', 'r.json', '--exceptions', '--check', 'x', '--target', 'home']), /takes only --check and --max-targets/);
	const { dir, path } = await written(report([target('one')], [outline('one')]));
	try {
		const result = await dispatch(parseCommand(['query', path, '--exceptions', '--check', 'heading-outline']));
		assert.equal(result.exitCode, 0);
		assert.equal(result.output.counts.failing, 1);
	} finally { await rm(dir, { recursive: true, force: true }); }
});
