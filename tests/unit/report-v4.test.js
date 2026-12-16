import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adaptReport, adaptToCurrent, adaptV3, validateReport, SCHEMA_VERSION } from '../../src/report/model.js';
import { artifactBinding } from '../../src/compare/binding.js';

// Report schema 4 (R9.28) and its readers (R9.29). The fixtures are synthetic and hold example-site data only.
const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/reports/${name}.json`, import.meta.url), 'utf8'));
const clone = (value) => structuredClone(value);
const hash = (c) => `sha256:${c.repeat(64)}`;

// Every path of `before` is in `after` with the same value. Only `schemaVersion` may change (R9.1: a step adds keys).
function keepsEverything(before, after, path = '') {
	if (before === null || typeof before !== 'object') { assert.deepEqual(after, before, `value at ${path || '/'}`); return; }
	assert.equal(typeof after, 'object', `object at ${path || '/'}`);
	assert.equal(Array.isArray(after), Array.isArray(before), `array at ${path || '/'}`);
	if (Array.isArray(before)) assert.equal(after.length, before.length, `length at ${path}`);
	for (const key of Object.keys(before)) {
		if (path === '' && key === 'schemaVersion') continue;
		assert.ok(Object.hasOwn(after, key), `key ${path}/${key} stays`);
		keepsEverything(before[key], after[key], `${path}/${key}`);
	}
}

test('R9.29: the version 1 fixture adapts to version 4, stays whole under legacy and passes the validator', () => {
	const input = fixture('v1');
	const adapted = adaptReport(clone(input));
	assert.equal(adapted.schemaVersion, 4);
	assert.deepEqual(adapted.legacy, input, 'a version 1 input stays whole under legacy');
	assert.deepEqual(validateReport(adapted), []);
});

for (const version of ['v2', 'v3']) {
	test(`R9.29: the ${version} fixture adapts to version 4, drops nothing and passes the validator`, () => {
		const input = fixture(version);
		const adapted = adaptReport(clone(input));
		assert.equal(adapted.schemaVersion, 4);
		keepsEverything(input, adapted);
		assert.deepEqual(validateReport(adapted), []);
	});
}

test('R9.28: the step from version 3 sets the version and adds no key, so every new fact stays unmeasured', () => {
	const input = fixture('v3');
	const adapted = adaptV3(clone(input));
	assert.deepEqual(adapted, { ...input, schemaVersion: 4 });
	assert.equal(adapted.runs.some((run) => Object.hasOwn(run, 'settingsHash') || Object.hasOwn(run, 'durationMs')), false);
	const row = adapted.entries[0].viewports[0];
	assert.equal(Object.hasOwn(row, 'durations') || Object.hasOwn(row, 'components') || Object.hasOwn(row.artifacts.screenshot, 'binding'), false);
	assert.equal(Object.hasOwn(adapted, 'delta'), false);
	// adaptToCurrent gives the same object for every version of the chain.
	assert.deepEqual(adaptToCurrent(clone(input)), adapted);
	assert.deepEqual(adaptToCurrent(adaptToCurrent(clone(input))), adapted, 'adapting twice changes nothing');
});

test('R9.28: the version 4 fixture with every new key passes the validator and adaptReport keeps it as it is', () => {
	const input = fixture('v4');
	assert.equal(SCHEMA_VERSION, 4);
	assert.deepEqual(validateReport(clone(input)), []);
	assert.deepEqual(adaptReport(clone(input)), input);
	// Each new key is optional: a version 4 file without them is valid.
	const bare = clone(input);
	delete bare.delta; delete bare.meta.componentsOmitted;
	for (const run of bare.runs) { delete run.settingsHash; delete run.durationMs; }
	const row = bare.entries[0].viewports[0];
	delete row.durations; delete row.components;
	for (const artifact of Object.values(row.artifacts)) delete artifact.binding;
	delete bare.entries[0].artifacts.lint.binding;
	assert.deepEqual(validateReport(bare), []);
});

test('R9.29: the validator rejects a schemaVersion above 4 with the schemaVersion message', () => {
	for (const version of [5, 99]) {
		const report = { ...fixture('v4'), schemaVersion: version };
		assert.ok(validateReport(report).includes(`Unsupported report schemaVersion (${version}). This reader reads schemaVersion 1 to 4.`));
		assert.throws(() => adaptReport(report), new RegExp(`schemaVersion \\(${version}\\)`));
	}
	// The same check makes a reader of one version reject the next one: the validator of version 4 rejects version 3 as it is.
	assert.ok(validateReport(fixture('v3')).includes('Unsupported report schemaVersion (3). This reader reads schemaVersion 1 to 4.'));
	assert.throws(() => adaptReport({ ...fixture('v4'), schemaVersion: '4' }), /schemaVersion \(missing or invalid\)/);
});

test('R9.28: the validator fails a new key of the wrong shape', () => {
	const cases = {
		'runs[].settingsHash must be a sha256 hash.': [
			(r) => { r.runs[0].settingsHash = 'sha256:abc'; }, (r) => { r.runs[1].settingsHash = null; }],
		'runs[].durationMs must be whole milliseconds or null.': [
			(r) => { r.runs[0].durationMs = 0.5; }, (r) => { r.runs[0].durationMs = -1; }, (r) => { r.runs[0].durationMs = 86_400_001; }, (r) => { r.runs[0].durationMs = '10'; }],
		'An artifact binding must be a sha256 hash.': [
			(r) => { r.entries[0].viewports[0].artifacts.screenshot.binding = 'x'; },
			(r) => { r.entries[0].artifacts = { content: { state: 'missing', binding: 7 } }; }],
		'A row durations value must name each side with whole milliseconds or null.': [
			(r) => { r.entries[0].viewports[0].durations = { a: 1 }; }, (r) => { r.entries[0].viewports[0].durations = { a: 1, b: 2, c: 3 }; },
			(r) => { r.entries[0].viewports[0].durations = { a: 1.5, b: 2 }; }, (r) => { r.entries[0].viewports[0].durations = null; }],
		'Invalid row components.': [
			(r) => { r.entries[0].viewports[0].components = { b: null }; },
			(r) => { r.entries[0].viewports[0].components.b.items.reverse(); },
			(r) => { r.entries[0].viewports[0].components.b.items[0].count = 0; },
			(r) => { r.entries[0].viewports[0].components.b.items[0].id = 'has space'; },
			(r) => { r.entries[0].viewports[0].components.b.state = 'unknown'; },
			(r) => { r.entries[0].viewports[0].components.a.items = [{ id: 'button', count: 1 }]; },
			(r) => { r.entries[0].viewports[0].components.b.omitted = -1; },
			(r) => { r.entries[0].viewports[0].components.b.extra = true; },
			(r) => { r.entries[0].viewports[0].components.b.items = Array.from({ length: 501 }, (_, i) => ({ id: `c${String(i).padStart(3, '0')}`, count: 1 })); }],
		'meta.componentsOmitted must be a non-negative integer.': [(r) => { r.meta.componentsOmitted = -1; }],
		'Invalid delta.': [
			(r) => { r.delta.schemaVersion = 2; }, (r) => { r.delta.state = 'partial'; }, (r) => { r.delta.counts.new = -1; },
			(r) => { delete r.delta.counts.skipped; }, (r) => { r.delta.items[0].status = 'unchanged'; }, (r) => { r.delta.items[0].classB = 'bad'; },
			(r) => { r.delta.items[0].artifact = 'html'; }, (r) => { r.delta.since.generated = '2026-12-01'; }, (r) => { r.delta.runs = { a: { aRunId: 'x' }, b: { runId: 'y' } }; },
			(r) => { r.delta.items = Array(501).fill(r.delta.items[0]); },
			// An incompatible delta has a diagnostic, no counts and no items: it never reads as "nothing changed".
			(r) => { r.delta.state = 'incompatible'; r.delta.diagnostic = 'The groups differ.'; },
			(r) => { Object.assign(r.delta, { state: 'incompatible', counts: null, items: [] }); },
			// R9.21: a screenshot item carries the ratio, an item of another artifact has none.
			(r) => { delete r.delta.items[0].ratio; }, (r) => { r.delta.items[0].artifact = 'status'; },
			// R9.22: `since.generated` and `runs.a` are null together, only for an incompatible delta with no report A.
			(r) => { r.delta.since.generated = null; }, (r) => { r.delta.runs.a = null; },
			(r) => { Object.assign(r.delta, { state: 'incompatible', diagnostic: 'none', counts: null, items: [] }); r.delta.since.generated = null; r.delta.runs.a = null; }],
	};
	for (const [message, breaks] of Object.entries(cases)) {
		for (const [index, breakIt] of breaks.entries()) {
			const report = fixture('v4');
			breakIt(report);
			assert.ok(validateReport(report).includes(message), `${message} (case ${index}): ${JSON.stringify(validateReport(report))}`);
		}
	}
	const incompatible = fixture('v4');
	Object.assign(incompatible.delta, { state: 'incompatible', diagnostic: 'The groups differ.', counts: null, items: [] });
	assert.deepEqual(validateReport(incompatible), [], 'an incompatible delta of the right shape is valid');
	incompatible.delta.diagnostic = `The target lists differ: A ${'page-a,'.repeat(300)} B ${'page-b,'.repeat(300)}`;
	assert.deepEqual(validateReport(incompatible), [], 'a long diagnostic that names both values is valid');
	incompatible.delta.since = { reportId: null, generated: null };
	incompatible.delta.runs.a = null;
	assert.deepEqual(validateReport(incompatible), [], 'no earlier comparable report: since and runs.a are null');
	// A subject report names side B only (R6.41, R6.51).
	const subject = fixture('v4');
	delete subject.pair; subject.subject = { kind: 'single-run', runId: subject.runs[1].id };
	subject.checks = { 'heading-outline': subject.checks['heading-outline'] };
	subject.findings = subject.findings.filter((finding) => finding.checkId === 'heading-outline');
	subject.entries[0].viewports[0] = { id: 'desktop', state: 'missing', durations: { b: 10 }, components: { b: subject.entries[0].viewports[0].components.b }, artifacts: {} };
	delete subject.delta;
	assert.deepEqual(validateReport(subject), []);
	subject.entries[0].viewports[0].durations = { a: 1, b: 10 };
	assert.ok(validateReport(subject).includes('A row durations value must name each side with whole milliseconds or null.'));
});

test('R9.28: a report holds at most 20000 component items', () => {
	const report = fixture('v4');
	const items = Array.from({ length: 500 }, (_, i) => ({ id: `c${String(i).padStart(3, '0')}`, count: 1 }));
	const rows = Array.from({ length: 21 }, (_, i) => ({ id: 'desktop', state: 'complete', ratio: 0, components: { a: { state: 'complete', items }, b: { state: 'complete', items } } }));
	report.entries = rows.map((row, i) => ({ id: `page-${i}`, kind: 'page', title: `Page ${i}`, path: '/', viewports: [row], artifacts: {} }));
	report.findings = [];
	assert.ok(validateReport(report).includes('A report holds at most 20000 component items.'));
	report.entries = report.entries.slice(0, 20);
	assert.deepEqual(validateReport(report), []);
});

test('R9.28: the binding covers the comparator, the tool of each run, the recipe of each capture and the selected checks', () => {
	const artifact = fixture('v4').entries[0].viewports[0].artifacts.content;
	delete artifact.binding;
	const recipe = { version: 1, scope: { selector: null, box: null }, settle: { delay: 0 } };
	const base = artifactBinding(artifact, { ac: { recipe }, bc: { recipe } });
	assert.match(base, /^sha256:[a-f0-9]{64}$/);
	assert.equal(artifactBinding(clone(artifact), { ac: { recipe }, bc: { recipe: clone(recipe) } }), base, 'equal inputs give equal bindings');
	// The order of the selected checks does not matter. Their set does.
	assert.equal(artifactBinding({ ...artifact, scope: { checks: [...artifact.scope.checks].reverse() } }, { ac: { recipe }, bc: { recipe } }), base);
	const changed = {
		comparator: [{ ...artifact, diff: { ...artifact.diff, version: '9.9.9' } }, { recipe }, { recipe }],
		tool: [{ ...artifact, b: { ...artifact.b, settingsHash: hash('9') } }, { recipe }, { recipe }],
		recipe: [artifact, { recipe }, { recipe: { ...recipe, settle: { delay: 500 } } }],
		'missing recipe': [artifact, { recipe }, {}],
		checks: [{ ...artifact, scope: { checks: ['heading-outline'] } }, { recipe }, { recipe }],
	};
	for (const [name, [index, ac, bc]] of Object.entries(changed)) assert.notEqual(artifactBinding(index, { ac, bc }), base, name);
	// An absolute index binds its evidence as the artifact of run B.
	const absolute = { state: 'complete', scope: { checks: ['a11y-axe'] }, evidence: { src: 'x.json', tool: 'axe-core', version: '4.10.0', settingsHash: hash('a') }, result: { violations: false, checks: 1 } };
	assert.notEqual(artifactBinding(absolute), artifactBinding({ ...absolute, evidence: { ...absolute.evidence, version: '4.11.0' } }));
});

// compareRuns loads pngjs and pixelmatch. The plain unit job installs no dependency, so it skips this test.
const tools = await Promise.all([import('pngjs'), import('pixelmatch'), import('../../src/compare/runs.js'), import('../../src/config/index.js'), import('../../src/config/settings.js')]).catch(() => null);
test('R9.28: compareRuns writes version 4 with the run settingsHash and a binding on each artifact index', { skip: !tools && 'pngjs or pixelmatch is not installed' }, async () => {
	const [{ PNG }, , { compareRuns }, { normalizeConfig, settingsHash }, { screenshotScope, settleRecipe }] = tools;
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-v4-'));
	try {
		const config = normalizeConfig({ schemaVersion: 1, sides: { local: { origin: 'http://localhost:8080' } },
			targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 20, height: 10 }], runsRoot: 'runs' });
		const png = () => { const image = new PNG({ width: 20, height: 10 }); image.data.fill(255); return PNG.sync.write(image); };
		const target = config.targets[0];
		const fake = async (id, runHash, settle) => {
			const runDir = join(dir, 'runs', id);
			const path = 'screenshots/home/desktop.png';
			await mkdir(join(runDir, 'screenshots', 'home'), { recursive: true });
			await writeFile(join(runDir, path), png());
			const recipe = { version: 1, scope: screenshotScope(target, 'local'), settle: { ...settleRecipe(config, 'local', target), ...settle } };
			const capture = { targetId: 'home', viewportId: 'desktop', settleHash: settingsHash(settleRecipe(config, 'local', target)), scopeHash: settingsHash(screenshotScope(target, 'local')), recipe,
				state: 'captured', path, statusCode: 200, finalPath: '/', width: 20, height: 10, deviceScaleFactor: 1, artifacts: {} };
			await writeFile(join(runDir, 'run.json'), JSON.stringify({ schemaVersion: 2, id, side: 'local', label: id, at: '2026-12-01T10:00:00.000Z', state: 'complete', settings: config, settingsHash: runHash,
				captureSettings: {}, tools: [{ name: 'playwright', version: '1.0.0', settingsHash: hash('a') }], captures: [capture] }));
		};
		const ids = ['2026-12-01T10-00-00-000Z-1-aaaaaa1', '2026-12-01T11-00-00-000Z-1-bbbbbb1', '2026-12-01T12-00-00-000Z-1-ccccccc'];
		await fake(ids[0], hash('e'), {});
		await fake(ids[1], 'sha256:abc', {});
		await fake(ids[2], hash('e'), { extra: 1 });
		const compare = (runA, runB, name) => compareRuns({ runsRoot: join(dir, 'runs'), runA, runB, outputDir: join(dir, name) });
		const { report } = await compare(ids[0], ids[1], 'one');
		assert.equal(report.schemaVersion, 4);
		assert.equal(report.runs[0].settingsHash, hash('e'), 'the run settingsHash of run.json');
		assert.equal(Object.hasOwn(report.runs[1], 'settingsHash'), false, 'a stored value that is not a sha256 hash is left out, not guessed');
		const binding = report.entries[0].viewports[0].artifacts.screenshot.binding;
		assert.match(binding, /^sha256:[a-f0-9]{64}$/);
		assert.deepEqual(validateReport(report), []);
		const again = (await compare(ids[0], ids[1], 'two')).report;
		assert.equal(again.entries[0].viewports[0].artifacts.screenshot.binding, binding, 'the same runs give the same binding');
		const other = (await compare(ids[0], ids[2], 'three')).report;
		// A changed recipe makes this cell incompatible, so the comparator index is absent too. The pure test of
		// artifactBinding above proves the recipe input on its own (cases "recipe" and "missing recipe").
		assert.equal(other.entries[0].viewports[0].artifacts.screenshot.state, 'incompatible');
		assert.notEqual(other.entries[0].viewports[0].artifacts.screenshot.binding, binding, 'an incompatible cell never keeps the binding of a complete one');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.29: the index.json writer reads versions 2, 3 and 4 the same way and gives no summary for version 1', async () => {
	const { buildPublishIndex } = await import('../../src/export/index-file.js');
	const index = buildPublishIndex({ runs: [], reports: ['v1', 'v2', 'v3', 'v4'].map((id) => ({ id, value: fixture(id) })) }, { now: new Date('2026-12-10T12:00:00.000Z') });
	const by = (id) => index.reports.find((item) => item.id === id);
	assert.equal(by('v1').summary, null);
	for (const id of ['v2', 'v3', 'v4']) {
		assert.notEqual(by(id).summary, null, id);
		assert.equal(by(id).summary.unexplained, 1, id);
		assert.notEqual(by(id).preview, null, id);
	}
	// A version above 4 gets no summary: the writer never guesses a shape it does not know.
	const future = buildPublishIndex({ runs: [], reports: [{ id: 'v5', value: { ...fixture('v4'), schemaVersion: 5 } }] }, { now: new Date('2026-12-10T12:00:00.000Z') });
	assert.equal(future.reports[0].summary, null);
});
