// R9.15, #393: standing known differences. Pure logic first, then the file, then the producer, the command and the readers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeStanding, standingForReport, standingFor, isStanding, standingCounts, standingExplained, validateReportStanding, reviewEnd, STANDING_KINDS, STATUSES } from '../../src/standing/model.js';
import { readStanding, appendStanding, standingPath } from '../../src/standing/file.js';
import { PAIR_KINDS } from '../../src/report/model.js';
import { findingIsExplained } from '../../src/rules/classify.js';
import { parseCommand, dispatch } from '../../src/cli/run.js';
import { runWorkflow } from '../../src/workflow/index.js';
import { readdir } from 'node:fs/promises';

const HASH = 'sha256:' + 'a'.repeat(64);
const entry = (extra = {}) => ({ id: 'grid-desktop', kind: 'update', sideA: 'reference', sideB: 'local', targetId: 'grid', viewportId: 'desktop', artifact: 'screenshot',
	maxRatio: 4, cause: 'own-breakpoints', reason: 'The site uses its own breakpoints.', ref: 'docs/decisions/breakpoints.md', owner: 'example-site team', ...extra });
const cell = ({ ratio = 3.1, a = [100, 200], b = [100, 200], state = 'complete' } = {}) => ({ id: 'desktop', artifacts: { screenshot: { state, diff: { ratio, size: { a: { width: a[0], height: a[1] }, b: { width: b[0], height: b[1] } } } } } });
const report = ({ row = cell(), finding = true, judge, kind = 'update' } = {}) => ({
	schemaVersion: 3, meta: { viewports: [{ id: 'desktop' }] },
	runs: [{ id: 'run-a', side: 'reference' }, { id: 'run-b', side: 'local' }],
	pair: { kind, aRunId: 'run-a', bRunId: 'run-b', key: HASH },
	causes: [{ id: 'screenshot-changed', title: 'Changed', known: false }],
	entries: [{ id: 'grid', ...(judge ? { judge } : {}), viewports: [row] }],
	findings: finding ? [{ id: 'grid-desktop', targetId: 'grid', viewportId: 'desktop', artifact: 'screenshot', causeId: 'screenshot-changed', evidenceFingerprint: HASH }] : [],
});
const NOW = new Date('2026-12-06T12:00:00Z');
const decide = (input, entries = [entry()]) => standingForReport(normalizeStanding({ schemaVersion: 1, entries }).entries, input, NOW);

test('the standing file is validated and never falls back to an empty list (R9.15)', () => {
	assert.equal(normalizeStanding({ schemaVersion: 1, entries: [entry({ reviewBy: '2027-01-31', maxSizeDelta: 12, recordedFrom: { reportId: 'r1', ratio: 3.1, fingerprint: HASH } })] }).entries.length, 1);
	const refused = [
		[{ schemaVersion: 2, entries: [] }, /schemaVersion/],
		[{ schemaVersion: 1, entries: [], extra: 1 }, /not allowed/],
		[{ schemaVersion: 1, entries: [{ ...entry(), extra: 1 }] }, /not allowed/],
		[{ schemaVersion: 1, entries: [(({ ref, ...rest }) => rest)(entry())] }, /ref is required/],
		[{ schemaVersion: 1, entries: [entry({ maxRatio: 0 })] }, /maxRatio/],
		[{ schemaVersion: 1, entries: [entry({ maxRatio: 51 })] }, /maxRatio/],
		[{ schemaVersion: 1, entries: [entry({ maxSizeDelta: 1.5 })] }, /maxSizeDelta/],
		[{ schemaVersion: 1, entries: [entry({ artifact: 'html' })] }, /screenshot/],
		[{ schemaVersion: 1, entries: [entry({ kind: 'single-run' })] }, /pair kind/],
		[{ schemaVersion: 1, entries: [entry({ reviewBy: '2026-02-30' })] }, /reviewBy/],
		[{ schemaVersion: 1, entries: [entry({ reason: 'a\u0007b' })] }, /reason/],
		[{ schemaVersion: 1, entries: [entry({ targetId: '*' })] }, /targetId/],
		[{ schemaVersion: 1, entries: [entry(), entry({ viewportId: 'mobile' })] }, /repeats the id/],
		[{ schemaVersion: 1, entries: [entry(), entry({ id: 'other' })] }, /repeats the scope/],
		[{ schemaVersion: 1, entries: Array.from({ length: 501 }, (_, i) => entry({ id: `e${i}`, targetId: `t${i}` })) }, /more than 500/],
	];
	for (const [input, pattern] of refused) assert.throws(() => normalizeStanding(input), pattern, JSON.stringify(input).slice(0, 120));
	assert.throws(() => normalizeStanding({ schemaVersion: 1, entries: [entry()] }, { sideIds: new Set(['local']) }), /configured sides/);
	assert.deepEqual([...STANDING_KINDS], PAIR_KINDS, 'the copy of the pair kinds stays equal');
	assert.equal(reviewEnd('2026-12-06'), Date.parse('2026-12-06T23:59:59.999Z'));
});

test('the producer decides one status for each entry in scope (R9.15)', () => {
	const status = (input, entries) => decide(input, entries).standing.map(item => [item.status, item.ratio]);
	assert.deepEqual(status(report()), [['active', 3.1]]);
	assert.deepEqual(status(report(), [entry({ reviewBy: '2026-12-05' })]), [['due', 3.1]]);
	assert.deepEqual(status(report(), [entry({ reviewBy: '2026-12-06' })]), [['active', 3.1]], 'the review date counts to the end of its day in UTC');
	assert.deepEqual(status(report({ row: cell({ ratio: 4.01 }) })), [['out-of-bound', 4.01]]);
	assert.deepEqual(status(report({ row: cell({ b: [100, 201] }) })), [['out-of-bound', 3.1]], 'the default size bound is 0');
	assert.deepEqual(status(report({ row: cell({ b: [100, 210] }) }), [entry({ maxSizeDelta: 10 })]), [['active', 3.1]]);
	assert.deepEqual(status(report({ finding: false, row: cell({ ratio: 0 }) })), [['unused', 0]]);
	assert.deepEqual(status(report({ row: cell({ state: 'missing' }) })), [['unchecked', null]]);
	assert.deepEqual(status(report({ row: cell({ ratio: Number.NaN }) })), [['unchecked', null]]);
	assert.deepEqual(status(report({ judge: 'oracle' })), [['unchecked', 3.1]]);
	// Out of scope: another kind, other sides, a target or a viewport the report does not hold. Not copied.
	assert.deepEqual(status(report({ kind: 'deploy' })), []);
	assert.deepEqual(status(report(), [entry({ sideA: 'local', sideB: 'reference' })]), []);
	assert.deepEqual(status(report(), [entry({ targetId: 'other' })]), []);
	assert.deepEqual(status(report(), [entry({ viewportId: 'mobile' })]), []);
	assert.equal(decide(report({ row: cell({ ratio: 9 }) })).standing[0].diagnostic, 'The ratio 9 % is above the bound of 4 %.');
	// A subject report takes no entry.
	assert.deepEqual(standingForReport([entry()], { ...report(), pair: undefined, subject: { kind: 'single-run', runId: 'run-b' } }, NOW).standing, []);
	// At most 100 items, the explaining ones first.
	const many = Array.from({ length: 120 }, (_, i) => entry({ id: `e${i}`, viewportId: 'desktop', targetId: i === 119 ? 'grid' : `t${i}` }));
	const input = report();
	input.entries.push(...Array.from({ length: 119 }, (_, i) => ({ id: `t${i}`, viewports: [cell({ state: 'missing' })] })));
	const decided = decide(input, many);
	assert.equal(decided.standing.length, 100);
	assert.equal(decided.omitted, 20);
	assert.equal(decided.standing[0].id, 'e119');
	assert.deepEqual(STATUSES, ['active', 'due', 'out-of-bound', 'unused', 'unchecked']);
});

test('the classifier explains a finding only inside the scope and the bound, and fails closed (R9.15)', () => {
	const explained = (input, entries) => { input.standing = decide(input, entries).standing; return findingIsExplained(input, input.findings[0]); };
	assert.equal(findingIsExplained(report(), report().findings[0]), false, 'no entry: unexplained');
	assert.equal(explained(report()), true);
	assert.equal(explained(report(), [entry({ reviewBy: '2026-01-01' })]), true, 'a due entry still explains');
	assert.equal(explained(report({ row: cell({ ratio: 4.2 }) })), false);
	assert.equal(explained(report({ row: cell({ b: [101, 200] }) })), false);
	// A report edited after production cannot widen the bound: the classifier checks the cell again.
	const edited = report();
	edited.standing = decide(edited).standing;
	edited.entries[0].viewports[0].artifacts.screenshot.diff.ratio = 20;
	assert.equal(findingIsExplained(edited, edited.findings[0]), false);
	const forged = report({ row: cell({ ratio: 20 }) });
	forged.standing = [{ ...entry({ maxRatio: 4 }), status: 'active', ratio: 3 }];
	assert.equal(isStanding(forged, forged.findings[0]), false, 'a stored ratio that differs from the cell does not explain');
	forged.standing = [{ ...entry(), status: 'out-of-bound', ratio: 20 }];
	assert.equal(isStanding(forged, forged.findings[0]), false);
	// Never an absolute finding, another artifact, a finding with a run id, an oracle target or a subject report.
	const input = report();
	input.standing = decide(input).standing;
	assert.equal(isStanding(input, { ...input.findings[0], artifact: 'html' }), false);
	assert.equal(isStanding(input, { ...input.findings[0], runId: 'run-b' }), false);
	assert.equal(isStanding({ ...input, entries: [{ ...input.entries[0], judge: 'oracle' }] }, input.findings[0]), false);
	assert.equal(isStanding({ ...input, subject: { kind: 'single-run' } }, input.findings[0]), false);
	assert.equal(standingFor(input, input.findings[0]).id, 'grid-desktop');
	assert.deepEqual(standingExplained(input, 'grid'), [{ viewport: 'desktop', id: 'grid-desktop', ratio: 3.1, maxRatio: 4, status: 'active', text: 'ratio 3.1 % of max 4 %' }]);
	assert.deepEqual(standingCounts(input), { active: 1, due: 0, 'out-of-bound': 0, unused: 0, unchecked: 0 });
	assert.deepEqual(standingCounts(input, 'other'), { active: 0, due: 0, 'out-of-bound': 0, unused: 0, unchecked: 0 });
});

test('the report validator checks the standing copy and the finding key (R9.15)', () => {
	const context = { targetIds: new Set(['grid']), viewportIds: new Set(['desktop']) };
	const check = (input) => { const problems = []; validateReportStanding(input, context, problems); return problems; };
	const input = report();
	input.standing = decide(input).standing;
	input.findings[0].standing = { id: 'grid-desktop', ratio: 3.1, maxRatio: 4 };
	assert.deepEqual(check(input), []);
	assert.match(check({ ...input, standing: [{ ...input.standing[0], status: 'gone' }] }).join(), /known status/);
	assert.match(check({ ...input, standing: [{ ...input.standing[0], targetId: 'other' }] }).join(), /unknown target/);
	assert.match(check({ ...input, standing: [input.standing[0], input.standing[0]] }).join(), /repeats/);
	assert.match(check({ ...input, pair: undefined }).join(), /subject report/);
	assert.match(check({ ...input, findings: [{ ...input.findings[0], standing: { id: 'x' } }] }).join(), /finding standing/);
	assert.match(check({ ...input, meta: { ...input.meta, standingOmitted: 0 } }).join(), /standingOmitted/);
});

test('the standing file: missing is empty, invalid fails, a link is refused, a record appends (R9.15)', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-standing-'));
	try {
		const file = standingPath({ configPath: join(dir, 'test-kit.config.json') });
		assert.equal(file, join(dir, 'test-kit.standing.json'));
		assert.deepEqual((await readStanding(file)).entries, []);
		assert.equal(await appendStanding(file, entry()), 1);
		await assert.rejects(appendStanding(file, entry({ viewportId: 'mobile' })), /already has an entry with the id/);
		await assert.rejects(appendStanding(file, entry({ id: 'other' })), /already has an entry for this pair kind/);
		assert.equal((await readStanding(file)).entries[0].id, 'grid-desktop');
		await writeFile(file, '{');
		await assert.rejects(readStanding(file), /not JSON/);
		const link = join(dir, 'link.json');
		await symlink(file, link);
		await assert.rejects(readStanding(link), /not a regular file/);
		await mkdir(join(dir, 'folder.json'));
		await assert.rejects(readStanding(join(dir, 'folder.json')), /not a regular file/);
		const { spawnSync } = await import('node:child_process');
		if (spawnSync('mkfifo', [join(dir, 'fifo.json')]).status === 0) await assert.rejects(readStanding(join(dir, 'fifo.json')), /not a regular file/);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('record-known takes --standing as a switch and its flags only with it (R9.15)', () => {
	const parsed = parseCommand(['record-known', 'report.json', '--standing', '--target', 'grid', '--viewport', 'desktop', '--max-ratio', '4', '--cause', 'own-breakpoints', '--reason', 'r', '--ref', 'docs/x.md', '--owner', 'team', '--standing-file', 'x.json']);
	assert.equal(parsed.options.standing, true);
	assert.equal(parsed.options['standing-file'], 'x.json');
	assert.throws(() => parseCommand(['record-known', 'report.json', '--config', 'c.json', '--target', 'grid', '--viewport', 'desktop', '--artifact', 'screenshot', '--cause', 'c', '--reason', 'r', '--max-ratio', '4']), /need --standing/);
	assert.throws(() => parseCommand(['record-known', 'report.json', '--standing', '--target', 'grid', '--viewport', 'desktop', '--cause', 'c', '--reason', 'r', '--ref', 'x', '--owner', 'o']), /max-ratio/);
	assert.equal(parseCommand(['diff', 'a', 'b', '--output', 'out', '--standing', 'other.json']).options.standing, 'other.json');
	assert.equal(parseCommand(['after', '--standing', 'other.json']).options.standing, 'other.json');
});

// compareRuns loads pngjs and pixelmatch. The plain unit job installs no dependency, so it skips this test.
const tools = await Promise.all([import('pngjs'), import('pixelmatch'), import('../../src/compare/runs.js'), import('../../src/config/index.js'), import('../../src/config/settings.js'), import('../../src/standing/record.js'), import('../../src/query/summary.js'), import('../../src/report/classify.js')]).catch(() => null);
test('a recorded standing entry explains the next comparison until the difference grows (R9.15)', { skip: !tools && 'pngjs or pixelmatch is not installed' }, async () => {
	const [{ PNG }, , { compareRuns }, { normalizeConfig, settingsHash }, { screenshotScope, settleRecipe }, { recordStanding }, { summarizeReport }, { targetClass }] = tools;
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-standing-run-'));
	try {
		const configPath = join(dir, 'test-kit.config.json');
		const config = normalizeConfig({ schemaVersion: 1, sides: { local: { origin: 'http://localhost:8080' } },
			targets: [{ id: 'grid', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 40, height: 30 }], runsRoot: 'runs' });
		await writeFile(configPath, JSON.stringify(config));
		// A white image with `dark` black pixels in its first row: each pixel is 1/1200 of the image.
		const png = (dark) => { const image = new PNG({ width: 40, height: 30 }); image.data.fill(255); for (let i = 0; i < dark; i++) image.data.fill(0, i * 4, i * 4 + 3); return PNG.sync.write(image); };
		const fake = async (id, dark) => {
			const runDir = join(dir, 'runs', id);
			const path = 'screenshots/grid/desktop.png';
			await mkdir(join(runDir, 'screenshots', 'grid'), { recursive: true });
			await writeFile(join(runDir, path), png(dark));
			const row = config.targets[0];
			await writeFile(join(runDir, 'run.json'), JSON.stringify({ schemaVersion: 2, id, side: 'local', label: id, at: '2026-12-06T10:00:00.000Z', state: 'complete', settings: config, settingsHash: 'sha256:abc',
				captureSettings: {}, tools: [{ name: 'playwright', version: '1.0.0', settingsHash: 'sha256:abc' }],
				captures: [{ targetId: 'grid', viewportId: 'desktop', settleHash: settingsHash(settleRecipe(config, 'local', row)), scopeHash: settingsHash(screenshotScope(row, 'local')), state: 'captured', path, statusCode: 200, finalPath: '/', width: 40, height: 30, deviceScaleFactor: 1, artifacts: {} }] }));
		};
		const A = '2026-12-06T10-00-00-000Z-1-aaaaaa1', B = '2026-12-06T10-00-00-000Z-1-bbbbbb1', C = '2026-12-06T10-00-00-000Z-1-cccccc1', D = '2026-12-06T10-00-00-000Z-1-dddddd1';
		await fake(A, 0); await fake(B, 24); await fake(C, 30); await fake(D, 40);
		const first = await compareRuns({ runsRoot: join(dir, 'runs'), runA: A, runB: B, outputDir: join(dir, 'reports', 'first') });
		assert.equal(targetClass(first.report, first.report.entries[0]), 'unexplained');
		// The bound must hold the evidence: 24 px of 1200 is 2 %.
		await assert.rejects(recordStanding({ reportPath: first.reportPath, target: 'grid', viewport: 'desktop', maxRatio: '1.5', cause: 'own-breakpoints', reason: 'Own breakpoints.', ref: 'docs/breakpoints.md', owner: 'team', configPath }), /above --max-ratio/);
		const recorded = await recordStanding({ reportPath: first.reportPath, target: 'grid', viewport: 'desktop', maxRatio: '3', cause: 'own-breakpoints', reason: 'Own breakpoints.', ref: 'docs/breakpoints.md', owner: 'team', configPath });
		assert.equal(recorded.ratio, 2);
		// Refusals: another artifact, a size above the bound, an oracle target. Each reads an edited copy of the report.
		const args = { target: 'grid', viewport: 'desktop', maxRatio: '3', cause: 'c', reason: 'r', ref: 'x', owner: 'o', id: 'refused', configPath };
		await assert.rejects(recordStanding({ ...args, reportPath: first.reportPath, artifact: 'html' }), /screenshot artifact only/);
		const edited = async (name, change) => {
			const copy = JSON.parse(await readFile(first.reportPath, 'utf8'));
			change(copy);
			await mkdir(join(dir, 'reports', name), { recursive: true });
			await writeFile(join(dir, 'reports', name, 'report.json'), JSON.stringify(copy));
			return join(dir, 'reports', name, 'report.json');
		};
		await assert.rejects(recordStanding({ ...args, reportPath: await edited('taller', copy => { copy.entries[0].viewports[0].artifacts.screenshot.diff.size.b.height = 31; }) }), /above --max-size-delta 0/);
		await assert.rejects(recordStanding({ ...args, reportPath: await edited('oracle', copy => { copy.entries[0].judge = 'oracle'; }) }), /oracle/);
		await assert.rejects(recordStanding({ ...args, reportPath: await edited('incomplete', copy => { copy.entries[0].viewports[0].artifacts.screenshot.state = 'missing'; }) }), /not complete/);
		await assert.rejects(recordStanding({ ...args, reportPath: await edited('unprinted', copy => { delete copy.findings[0].evidenceFingerprint; }) }), /no evidence fingerprint/);
		await assert.rejects(recordStanding({ reportPath: first.reportPath, target: 'grid', viewport: 'desktop', maxRatio: '3', cause: 'c', reason: 'r', ref: 'x', owner: 'o', reviewBy: '2020-01-01', configPath }), /has not passed/);
		await writeFile(join(dir, 'other.config.json'), JSON.stringify({ ...config, sides: { staging: { origin: 'http://localhost:8081' } } }));
		await assert.rejects(recordStanding({ reportPath: first.reportPath, target: 'grid', viewport: 'desktop', maxRatio: '3', cause: 'c', reason: 'r', ref: 'x', owner: 'o', id: 'second', configPath: join(dir, 'other.config.json') }), /does not hold the sides/);
		const stored = JSON.parse(await readFile(join(dir, 'test-kit.standing.json'), 'utf8'));
		assert.deepEqual(stored.entries[0].recordedFrom, { reportId: 'first', ratio: 2, fingerprint: first.report.findings[0].evidenceFingerprint });
		assert.equal(stored.entries[0].kind, 'update');
		assert.equal(stored.entries[0].sideA, 'local');
		const { entries: standingEntries } = await readStanding(join(dir, 'test-kit.standing.json'), { sideIds: new Set(['local']) });
		// An edit of the component: 30 px is 2.5 %, inside the bound. The finding is explained and carries the entry.
		const second = await compareRuns({ runsRoot: join(dir, 'runs'), runA: A, runB: C, outputDir: join(dir, 'reports', 'second'), standingEntries, now: NOW });
		assert.equal(targetClass(second.report, second.report.entries[0]), 'explained');
		assert.deepEqual(second.report.findings[0].standing, { id: 'grid-desktop', ratio: 2.5, maxRatio: 3 });
		assert.deepEqual(summarizeReport(JSON.parse(await readFile(second.reportPath, 'utf8'))).standing, { active: 1, due: 0, 'out-of-bound': 0, unused: 0, unchecked: 0 });
		// query: a cell with another queried artifact carries the counts and names the entry with "ratio of max".
		const { queryArtifact } = await import('../../src/query/artifact.js');
		const withHtml = JSON.parse(await readFile(second.reportPath, 'utf8'));
		withHtml.entries[0].viewports[0].artifacts.html = { state: 'missing', diagnostic: 'Not captured.' };
		await writeFile(join(dir, 'reports', 'second', 'with-html.json'), JSON.stringify(withHtml));
		const answer = await queryArtifact(join(dir, 'reports', 'second', 'with-html.json'), { target: 'grid', viewport: 'desktop', artifact: 'html' });
		assert.deepEqual(answer.standing, { active: 1, due: 0, 'out-of-bound': 0, unused: 0, unchecked: 0 });
		assert.deepEqual(answer.standingExplained, [{ viewport: 'desktop', id: 'grid-desktop', ratio: 2.5, maxRatio: 3, status: 'active', text: 'ratio 2.5 % of max 3 %' }]);
		// 40 px is 3.33 %, above the bound: unexplained again.
		const third = await compareRuns({ runsRoot: join(dir, 'runs'), runA: A, runB: D, outputDir: join(dir, 'reports', 'third'), standingEntries, now: NOW });
		assert.equal(targetClass(third.report, third.report.entries[0]), 'unexplained');
		assert.equal(third.report.standing[0].status, 'out-of-bound');
		assert.equal(Object.hasOwn(third.report.findings[0], 'standing'), false);
		// Without a standing file nothing changes: the summary has no `standing` key.
		assert.equal(Object.hasOwn(summarizeReport(JSON.parse(await readFile(first.reportPath, 'utf8'))), 'standing'), false);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('a size that R8.18 calls invalid never explains (R9.15)', () => {
	for (const [a, b] of [[[0, 0], [0, 0]], [[200000, 10], [200000, 10]], [[1.5, 10], [1.5, 10]]]) {
		const input = report({ row: cell({ a, b }) });
		input.standing = decide(input).standing;
		assert.equal(input.standing[0].status, 'unchecked', JSON.stringify(a));
		assert.equal(findingIsExplained(input, input.findings[0]), false);
	}
});

test('a known difference is checked first, and query names it (R9.15)', () => {
	// A legacy unscoped known cause explains the finding without the standing entry.
	const input = report();
	input.causes = [{ id: 'screenshot-changed', title: 'Changed', known: true }];
	input.standing = decide(input).standing;
	assert.equal(input.standing[0].status, 'active', 'the entry keeps its status');
	const known = (finding) => findingIsExplained({ ...input, standing: undefined }, finding);
	assert.equal(known(input.findings[0]), true);
	assert.deepEqual(standingExplained(input, 'grid', null, known), [{ viewport: 'desktop', knownDifference: 'screenshot-changed' }]);
	assert.equal(standingExplained(input, 'grid')[0].id, 'grid-desktop', 'without a known difference the entry is named');
});

test('diff and after read the standing file before any report, and a bad file stops them (R9.15)', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-standing-cli-'));
	try {
		const configPath = join(dir, 'test-kit.config.json');
		await writeFile(configPath, JSON.stringify({ schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'grid', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 1280, height: 900 }], artifacts: ['screenshot'], checks: [], runsRoot: 'runs' }));
		const output = join(dir, 'out');
		const diff = (options) => dispatch({ command: 'diff', positions: ['run-a', 'run-b'], options: { config: configPath, output, ...options } });
		await writeFile(join(dir, 'test-kit.standing.json'), '{"schemaVersion":1,"entries":[{"id":"x"}]}');
		await assert.rejects(diff({}), /Invalid standing known differences/);
		// An entry that names a side the config does not hold makes the file invalid.
		await writeFile(join(dir, 'other.json'), JSON.stringify({ schemaVersion: 1, entries: [entry()] }));
		await assert.rejects(diff({ standing: join(dir, 'other.json') }), /configured sides/);
		assert.equal((await readdir(dir)).includes('out'), false, 'no report directory exists');
		const local = entry({ sideA: 'local', sideB: 'local' });
		await writeFile(join(dir, 'test-kit.standing.json'), JSON.stringify({ schemaVersion: 1, entries: [local] }));
		let passed;
		await dispatch({ command: 'diff', positions: ['run-a', 'run-b'], options: { config: configPath, output } }, { compareRuns: async (input) => { passed = input.standingEntries; return { reportPath: join(output, 'report.json') }; } });
		assert.deepEqual(passed, [local], 'diff passes the entries to the comparison');
		// `after` reads the same file before it captures.
		const options = { config: configPath };
		await mkdir(join(dir, 'test-kit/runs/before-1'), { recursive: true });
		await writeFile(join(dir, 'test-kit/runs/before-1/run.json'), '{}');
		await runWorkflow('before', options, { capture: async () => ({ run: { id: 'before-1', state: 'complete' } }) });
		await writeFile(join(dir, 'test-kit.standing.json'), '{"schemaVersion":1,"entries":[{"id":"x"}]}');
		await assert.rejects(runWorkflow('after', options, { capture: () => assert.fail('no capture'), compareRuns: () => assert.fail('no compare') }), /Invalid standing known differences/);
		let entries;
		const good = entry({ sideA: 'local', sideB: 'local' });
		await writeFile(join(dir, 'test-kit.standing.json'), JSON.stringify({ schemaVersion: 1, entries: [good] }));
		await runWorkflow('after', options, { capture: async () => ({ run: { id: 'after-1', state: 'complete' } }), compareRuns: async (input) => { entries = input.standingEntries; return { reportPath: join(input.outputDir, 'report.json') }; } });
		assert.deepEqual(entries, [good]);
		await writeFile(join(dir, 'test-kit.standing.json'), JSON.stringify({ schemaVersion: 1, entries: [entry()] }));
		await assert.rejects(runWorkflow('after', options, { capture: () => assert.fail('no capture'), compareRuns: () => assert.fail('no compare') }), /configured sides/);
		await runWorkflow('after', { ...options, standing: join(dir, 'missing.json') }, { capture: async () => ({ run: { id: 'after-2', state: 'complete' } }), compareRuns: async (input) => { entries = input.standingEntries; return { reportPath: join(input.outputDir, 'report.json') }; } });
		assert.deepEqual(entries, [], '--standing overrides the path; a missing file is empty');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('the classifier checks the state and the size of the cell again (R9.15)', () => {
	const input = report();
	input.standing = decide(input).standing;
	assert.equal(findingIsExplained(input, input.findings[0]), true);
	const grown = structuredClone(input);
	grown.entries[0].viewports[0].artifacts.screenshot.diff.size.b.height = 201;
	assert.equal(findingIsExplained(grown, grown.findings[0]), false, 'a 1 px size change above maxSizeDelta 0');
	const broken = structuredClone(input);
	broken.entries[0].viewports[0].artifacts.screenshot.state = 'incompatible';
	assert.equal(findingIsExplained(broken, broken.findings[0]), false, 'a cell that is not complete');
});


test('each binding condition of a copied item is checked, so a forged item never explains (R9.15)', () => {
	const base = report();
	base.standing = decide(base).standing;
	assert.equal(isStanding(base, base.findings[0]), true);
	const forged = (change) => { const input = structuredClone(base); change(input.standing[0], input); return isStanding(input, input.findings[0]); };
	assert.equal(forged((item) => { item.status = 'unused'; }), false, 'status');
	assert.equal(forged((item) => { item.kind = 'deploy'; }), false, 'pair kind');
	assert.equal(forged((item) => { item.sideA = 'other'; }), false, 'side A');
	assert.equal(forged((item) => { item.sideB = 'other'; }), false, 'side B');
	assert.equal(forged((item) => { item.artifact = 'html'; }), false, 'artifact');
	assert.equal(forged((item) => { item.ratio = 3; }), false, 'a ratio that differs from the cell');
	assert.equal(forged((item) => { item.maxRatio = 500; }), false, 'maxRatio out of range');
	assert.equal(forged((item, input) => { item.maxSizeDelta = 99999; input.entries[0].viewports[0].artifacts.screenshot.diff.size.b.height = 250; }), false, 'maxSizeDelta out of range');
	assert.equal(forged((item) => { item.targetId = 'other'; }), false, 'target');
	assert.equal(forged((item) => { item.viewportId = 'mobile'; }), false, 'viewport');
});

test('compareRuns refuses a bad standing list, and a file over 1 MB is refused (R9.15)', async () => {
	const { compareRuns } = await import('../../src/compare/runs.js').catch(() => ({}));
	if (compareRuns) await assert.rejects(compareRuns({ runsRoot: '/nonexistent', runA: 'a', runB: 'b', outputDir: '/nonexistent/out', standingEntries: [{ id: 'x' }] }), /Invalid standing known differences/);
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-standing-big-'));
	try {
		const file = join(dir, 'test-kit.standing.json');
		await writeFile(file, JSON.stringify({ schemaVersion: 1, entries: [] }) + ' '.repeat(1024 * 1024));
		await assert.rejects(readStanding(file), /larger than 1 MB/);
	} finally { await rm(dir, { recursive: true, force: true }); }
});
