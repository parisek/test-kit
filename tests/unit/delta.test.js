import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeDelta, incompatibility, noEarlierReport, MAX_DELTA_ITEMS } from '../../src/delta/compute.js';
import { readReportFile, deltaSincePrevious, storeReportId } from '../../src/delta/store.js';
import { queryDelta } from '../../src/delta/query.js';
import { adaptReport, validateReport } from '../../src/report/model.js';
import { parseCommand } from '../../src/cli/run.js';

// The delta between two reports (R9.20 to R9.22, R11.40, #522). All data uses example-site.
const FIXTURE = JSON.parse(readFileSync(new URL('../fixtures/reports/v4.json', import.meta.url), 'utf8'));
const RUN_A = '2026-12-01T10-00-00-000Z-1-aaaaaa1';
const RUN_B = '2026-12-02T10-00-00-000Z-1-bbbbbb1';
const RUN_C = '2026-12-03T10-00-00-000Z-1-cccccc1';
const SCREENSHOT_FINDING = { id: 'home-desktop', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', layer: 'package', message: 'Screenshot pixels differ.' };

// Report B of the fixture, and report A: the same comparison one day earlier, with run B `RUN_A` replaced.
function reportB(change = () => {}) {
	const report = structuredClone(FIXTURE);
	delete report.delta;
	change(report);
	return adaptReport(report);
}
function reportA(change = () => {}) {
	return reportB((report) => {
		report.meta.generated = '2026-12-01T10:05:00.000Z';
		change(report);
	});
}
const statusOf = (delta, artifact, targetId = 'home') => delta.items.find((item) => item.artifact === artifact && item.targetId === targetId)?.status;

test('R9.21: a match in A and a difference in B is new; equal finding keys in both are open; a scope that is not complete is unmeasured', () => {
	const a = reportA((r) => { r.findings = r.findings.filter((finding) => finding.artifact !== 'screenshot'); r.entries[0].viewports[0].artifacts.screenshot.diff.ratio = 0; });
	const delta = computeDelta(a, reportB(), { reportId: RUN_B });
	assert.equal(delta.state, 'complete');
	assert.deepEqual(delta.since, { reportId: RUN_B, generated: '2026-12-01T10:05:00.000Z' });
	assert.deepEqual(delta.runs, { a: { aRunId: RUN_A, bRunId: RUN_B }, b: { aRunId: RUN_A, bRunId: RUN_B } });
	assert.equal(delta.baselineChanged, false);
	assert.deepEqual(delta.counts, { fixed: 0, new: 1, changed: 0, open: 1, explained: 0, unmeasured: 1, unchanged: 0, added: 0, gone: 0, skipped: 0 });
	// The order: new, changed, open, gone, unmeasured, explained, fixed. A screenshot item carries both ratios.
	assert.deepEqual(delta.items.map((item) => item.status), ['new', 'open', 'unmeasured']);
	assert.deepEqual(delta.items[0], { status: 'new', targetId: 'home', viewportId: 'desktop', artifact: 'screenshot', stateA: 'complete', stateB: 'complete', classA: 'match', classB: 'unexplained', ratio: { a: 0, b: 0.5 } });
	assert.deepEqual(delta.items[2], { status: 'unmeasured', targetId: 'home', viewportId: null, artifact: 'lint', stateA: 'missing', stateB: 'missing', classA: null, classB: null });
	// The stored delta passes the validator of schema 4.
	assert.deepEqual(validateReport({ ...reportB(), delta }), []);
});

test('R9.21: fixed, changed, explained and unchanged', () => {
	const noScreenshotFinding = (r) => { r.findings = r.findings.filter((finding) => finding.artifact !== 'screenshot'); };
	assert.equal(statusOf(computeDelta(reportA(), reportB(noScreenshotFinding)), 'screenshot'), 'fixed');
	const otherCheck = (r) => { r.findings[1].checkId = 'text-difference'; delete r.findings[1].runId; };
	assert.equal(statusOf(computeDelta(reportA(), reportB(otherCheck)), 'content'), 'changed', 'other finding keys');
	const known = (r) => { r.causes = [{ id: 'new-banner', title: 'New banner', known: true }]; r.findings[0].causeId = 'new-banner'; };
	assert.equal(statusOf(computeDelta(reportA(), reportB(known)), 'screenshot'), 'explained');
	const both = computeDelta(reportA(known), reportB(known));
	assert.equal(statusOf(both, 'screenshot'), undefined, 'explained in both is a count only');
	assert.equal(both.counts.unchanged, 1);
	// A change of the ratio alone never makes a scope changed.
	const ratio = computeDelta(reportA((r) => { r.entries[0].viewports[0].artifacts.screenshot.diff.ratio = 0.1; }), reportB());
	assert.equal(statusOf(ratio, 'screenshot'), 'open');
	assert.deepEqual(ratio.items.find((item) => item.artifact === 'screenshot').ratio, { a: 0.1, b: 0.5 });
});

test('R9.21 rule 1: another binding, a failed scope, or an unexplained A with an unclassified B is never fixed', () => {
	const binding = (r) => { r.entries[0].viewports[0].artifacts.screenshot.binding = `sha256:${'9'.repeat(64)}`; };
	assert.equal(statusOf(computeDelta(reportA(), reportB(binding)), 'screenshot'), 'unmeasured');
	const noBinding = (r) => { delete r.entries[0].viewports[0].artifacts.screenshot.binding; };
	assert.equal(statusOf(computeDelta(reportA(noBinding), reportB((r) => { noBinding(r); r.findings.shift(); })), 'screenshot'), 'unmeasured', 'a missing binding');
	const failed = (r) => { r.entries[0].viewports[0].artifacts.screenshot.state = 'failed'; r.findings.shift(); };
	assert.equal(statusOf(computeDelta(reportA(), reportB(failed)), 'screenshot'), 'unmeasured');
	const oracle = (r) => { r.entries[0].judge = 'oracle'; };
	assert.equal(statusOf(computeDelta(reportA(), reportB(oracle)), 'screenshot'), 'unmeasured');
	assert.equal(computeDelta(reportA(oracle), reportB(oracle)).counts.skipped, 2, 'oracle in both: a count only');
});

// Two targets, so a scope can leave one target while the artifact kinds of the selection stay equal.
const twoTargets = (r) => {
	const about = structuredClone(r.entries[0]);
	about.id = 'about'; about.path = '/about'; delete about.artifacts;
	r.entries.push(about);
	r.findings.push({ ...r.findings[1], id: 'content-about', targetId: 'about' });
};

test('R9.21: a scope that leaves B is gone, with an item only when A was unexplained; a new scope in B is added or new', () => {
	const dropContent = (r) => { twoTargets(r); delete r.entries[1].viewports[0].artifacts.content; r.findings.pop(); };
	const gone = computeDelta(reportA(twoTargets), reportB(dropContent));
	assert.equal(statusOf(gone, 'content', 'about'), 'gone');
	assert.equal(gone.counts.gone, 1);
	const added = computeDelta(reportA(dropContent), reportB(twoTargets));
	assert.equal(statusOf(added, 'content', 'about'), 'new', 'a new scope that is unexplained');
	const addedMatch = computeDelta(reportA(dropContent), reportB((r) => { twoTargets(r); r.findings.pop(); }));
	assert.equal(addedMatch.counts.added, 1);
	assert.equal(statusOf(addedMatch, 'content', 'about'), undefined);
	// A scope absent from a row that is not complete is unmeasured (a pack index after a failed capture), with an item.
	const failedRow = computeDelta(reportA(twoTargets), reportB((r) => { dropContent(r); r.entries[1].viewports[0].state = 'failed'; }));
	assert.equal(statusOf(failedRow, 'content', 'about'), 'unmeasured');
	// A scope absent from a report with a recorded selection is unmeasured, without an item (R4.5).
	const scoped = (r) => { r.meta.scope = { a: null, b: { targets: ['home'] }, filter: null }; r.meta.skipped = 0; };
	const outsideRow = (r) => { twoTargets(r); r.entries[1].viewports = []; r.findings = r.findings.filter((f) => f.targetId !== 'about'); scoped(r); };
	const selection = computeDelta(reportA((r) => { twoTargets(r); scoped(r); }), reportB(outsideRow));
	assert.equal(statusOf(selection, 'content', 'about'), undefined);
	assert.equal(statusOf(selection, 'screenshot', 'about'), undefined);
	assert.equal(selection.counts.unmeasured, 3, 'the lint scope and the two scopes of the cell outside the selection');
});

test('R9.20: the first failed condition gives an incompatible delta with both values and no items', () => {
	const cases = [
		[(r) => { r.pair.kind = 'deploy'; }, /^The group differs: A \["pair","deploy","local","local"\], B \["pair","update","local","local"\]\.$/],
		[(r) => { r.meta.generated = '2026-12-03T10:05:00.000Z'; }, /^Report A is not older than report B: A "2026-12-03T10:05:00\.000Z", B "2026-12-02T10:05:00\.000Z"\.$/],
		[(r) => { delete r.runs[0].settingsHash; }, /^The settingsHash of run A differs: A absent, B sha256:e+\.$/],
		[(r) => { r.runs[1].settingsHash = `sha256:${'0'.repeat(64)}`; }, /^The settingsHash of run B differs/],
		[(r) => { r.entries[0].id = 'start'; for (const f of r.findings) f.targetId = 'start'; }, /^The selection differs in target IDs: A \["start"\], B \["home"\]\.$/],
		[(r) => { r.meta.viewports[0].id = 'wide'; r.meta.primaryViewport = 'wide'; r.entries[0].viewports[0].id = 'wide'; for (const f of r.findings) f.viewportId = 'wide'; }, /^The selection differs in viewports/],
		[(r) => { delete r.entries[0].artifacts; }, /^The selection differs in artifact kinds/],
		[(r) => { r.meta.scope = { a: null, b: { targets: ['home'] }, filter: null }; r.meta.skipped = 0; }, /^The selection differs in meta\.scope: A \{"a":null,"b":\{"targets":\["home"\]\},"filter":null\}, B absent\.$/],
	];
	for (const [change, diagnostic] of cases) {
		const delta = computeDelta(reportA(change), reportB());
		assert.equal(delta.state, 'incompatible');
		assert.match(delta.diagnostic, diagnostic);
		assert.equal(delta.counts, null);
		assert.deepEqual(delta.items, []);
		assert.deepEqual(validateReport({ ...reportB(), delta }), [], delta.diagnostic);
	}
	// A new baseline: run A of the two pair reports differs. The settings hash of run A still matches.
	const rebased = computeDelta(reportA((r) => { r.runs[0].id = '2026-11-30T10-00-00-000Z-1-aaaaaa0'; r.pair.aRunId = r.runs[0].id; }), reportB());
	assert.equal(rebased.baselineChanged, true);
	assert.equal(incompatibility(reportA(), reportB()), null);
	const none = noEarlierReport(reportB(), 'no earlier comparable report in the newest 200 reports');
	assert.deepEqual(validateReport({ ...reportB(), delta: none }), []);
});

test('R9.22: at most 500 items, the new differences first, and itemsOmitted counts the rest', () => {
	const many = (r) => {
		const template = r.entries[0];
		r.entries = Array.from({ length: 300 }, (_, index) => ({ ...structuredClone(template), id: `page-${String(index).padStart(3, '0')}` }));
		r.findings = r.entries.flatMap((entry) => FIXTURE.findings.map((finding) => ({ ...finding, id: `${finding.id}-${entry.id}`, targetId: entry.id })));
	};
	const delta = computeDelta(reportA(many), reportB(many));
	assert.equal(delta.items.length, MAX_DELTA_ITEMS);
	assert.equal(delta.itemsOmitted, 400, '300 open screenshots, 300 open contents, 300 unmeasured lints');
	assert.deepEqual([...new Set(delta.items.map((item) => item.status))], ['open']);
});

// A store with reports/<id>/report.json.
async function store(files) {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-delta-'));
	for (const [id, report] of Object.entries(files)) {
		await mkdir(join(dir, 'reports', id), { recursive: true });
		await writeFile(join(dir, 'reports', id, 'report.json'), typeof report === 'string' ? report : JSON.stringify(report));
	}
	return dir;
}

test('R9.22: after --delta takes the newest comparable report of the store, skips other files, and stops at its bounds', async () => {
	const older = reportA();
	const otherKind = reportA((r) => { r.pair.kind = 'deploy'; r.meta.generated = '2026-12-01T12:00:00.000Z'; });
	const dir = await store({ [RUN_A]: older, '2026-12-01T11-00-00-000Z-1-aaaaaa2': otherKind, '2026-12-01T11-30-00-000Z-1-aaaaaa3': '{', 'not-a-run': older });
	try {
		const b = reportB();
		const delta = await deltaSincePrevious(dir, b, { excludeId: RUN_B });
		assert.equal(delta.state, 'complete');
		assert.equal(delta.since.reportId, RUN_A, 'the newer report of another group and the broken file are skipped');
		// A report that is a symbolic link is skipped.
		await mkdir(join(dir, 'reports', '2026-12-01T11-40-00-000Z-1-aaaaaa4'));
		await symlink(join(dir, 'reports', RUN_A, 'report.json'), join(dir, 'reports', '2026-12-01T11-40-00-000Z-1-aaaaaa4', 'report.json'));
		assert.equal((await deltaSincePrevious(dir, b)).since.reportId, RUN_A);
		const counted = await deltaSincePrevious(dir, b, { limits: { reports: 3 } });
		assert.deepEqual([counted.state, counted.diagnostic], ['incompatible', 'no earlier comparable report in the newest 3 reports']);
		assert.deepEqual(counted.since, { reportId: null, generated: null });
		assert.equal(counted.runs.a, null);
		assert.deepEqual(validateReport({ ...b, delta: counted }), []);
		const bytes = await deltaSincePrevious(dir, b, { limits: { bytes: 10 } });
		assert.equal(bytes.diagnostic, 'no earlier comparable report before the read limit of 10 bytes', 'the broken file counts its byte; the next file exceeds the rest');
		const empty = await deltaSincePrevious(join(dir, 'missing'), b);
		assert.equal(empty.diagnostic, 'no earlier comparable report in the newest 200 reports');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R11.40: a report file is a regular file inside the store or the current directory, with no symbolic link in the path', async () => {
	const dir = await store({ [RUN_A]: reportA() });
	try {
		const file = join(dir, 'reports', RUN_A, 'report.json');
		assert.equal((await readReportFile(file, { roots: [dir] })).report.meta.generated, '2026-12-01T10:05:00.000Z');
		await assert.rejects(readReportFile(file, { roots: [join(dir, 'other')] }), /inside the store or the current directory/);
		await symlink(join(dir, 'reports'), join(dir, 'linked'));
		await assert.rejects(readReportFile(join(dir, 'linked', RUN_A, 'report.json'), { roots: [dir] }), /symbolic link/);
		// A root that is itself a symbolic link is refused too (the folders above the root are not checked).
		await symlink(dir, `${dir}-root-link`);
		try { await assert.rejects(readReportFile(join(`${dir}-root-link`, 'reports', RUN_A, 'report.json'), { roots: [`${dir}-root-link`] }), /symbolic link/); }
		finally { await rm(`${dir}-root-link`, { force: true }); }
		// The open file must lie inside the real root, as the kernel names it (Linux); a path elsewhere is refused.
		await assert.rejects(readReportFile(file, { roots: [dir], openedPath: async () => '/elsewhere/report.json' }), /changed during reading/);
		assert.equal((await readReportFile(file, { roots: [dir], openedPath: async () => null })).report.meta.generated, '2026-12-01T10:05:00.000Z');
		await mkdir(join(dir, 'reports', 'folder', 'report.json'), { recursive: true });
		await assert.rejects(readReportFile(join(dir, 'reports', 'folder', 'report.json'), { roots: [dir] }), /not a regular file/);
		await assert.rejects(readReportFile(file, { roots: [dir], maxBytes: 10 }), /size limit/);
		assert.equal(storeReportId(file, dir), RUN_A);
		assert.equal(storeReportId(file, join(dir, 'other')), null, 'a report outside that store has no store ID');
		assert.equal(storeReportId(join(dir, 'report.json'), dir), null);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R11.40: delta prints the stored delta, or computes it against previous or a named report, and writes nothing', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-delta-cli-'));
	try {
		const kit = join(dir, 'test-kit');
		await mkdir(join(kit, 'reports', RUN_A), { recursive: true });
		await mkdir(join(kit, 'reports', RUN_C), { recursive: true });
		await writeFile(join(kit, 'reports', RUN_A, 'report.json'), JSON.stringify(reportA()));
		await writeFile(join(kit, 'reports', RUN_C, 'report.json'), JSON.stringify(reportB()));
		const config = join(dir, 'test-kit.config.json');
		const previous = await queryDelta(join(kit, 'reports', RUN_C, 'report.json'), { config });
		assert.equal(previous.state, 'complete');
		assert.equal(previous.since.reportId, RUN_A);
		assert.ok(previous.next.some((line) => line.includes('query REPORT')));
		const named = await queryDelta(join(kit, 'reports', RUN_C, 'report.json'), { config, since: join(kit, 'reports', RUN_A, 'report.json') });
		assert.deepEqual(named.counts, previous.counts);
		// A report outside the store cannot use previous.
		await writeFile(join(dir, 'b.json'), JSON.stringify(reportB()));
		await assert.rejects(queryDelta(join(dir, 'b.json'), { config, since: 'previous', cwd: dir }), /--since REPORT/);
		// The stored delta comes first.
		const stored = { ...reportB(), delta: noEarlierReport(reportB(), 'no earlier comparable report in the newest 200 reports') };
		await writeFile(join(dir, 'stored.json'), JSON.stringify(stored));
		assert.equal((await queryDelta(join(dir, 'stored.json'), { config, cwd: dir })).state, 'incompatible');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R11.40, R9.22: the command line takes delta, after --delta and diff --since', () => {
	assert.deepEqual(parseCommand(['delta', 'report.json', '--since', 'previous']).options, { since: 'previous' });
	assert.deepEqual(parseCommand(['after', '--delta']).options, { delta: true });
	assert.equal(parseCommand(['diff', 'a', 'b', '--output', 'out', '--since', 'old.json']).options.since, 'old.json');
	assert.throws(() => parseCommand(['diff', 'a', 'b', '--output', 'out', '--since', 'previous']), /after --delta/);
	assert.throws(() => parseCommand(['run', '--delta']), /Unknown option/);
	assert.throws(() => parseCommand(['delta']), /1 positional/);
});

// compareRuns loads pngjs and pixelmatch. The plain unit job installs no dependency, so it skips this test.
const tools = await Promise.all([import('pngjs'), import('pixelmatch'), import('../../src/compare/runs.js'), import('../../src/config/index.js'), import('../../src/config/settings.js')]).catch(() => null);
test('R9.22: compareRuns stores the delta of its delta function in report.json, and has no delta key without it', { skip: !tools && 'pngjs or pixelmatch is not installed' }, async () => {
	const [{ PNG }, , { compareRuns }, { normalizeConfig, settingsHash }, { screenshotScope, settleRecipe }] = tools;
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-delta-report-'));
	try {
		const config = normalizeConfig({ schemaVersion: 1, sides: { local: { origin: 'http://localhost:8080' } },
			targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 20, height: 10 }], runsRoot: 'runs' });
		const target = config.targets[0];
		for (const id of [RUN_A, RUN_B]) {
			const image = new PNG({ width: 20, height: 10 }); image.data.fill(255);
			await mkdir(join(dir, 'runs', id, 'screenshots', 'home'), { recursive: true });
			await writeFile(join(dir, 'runs', id, 'screenshots/home/desktop.png'), PNG.sync.write(image));
			const capture = { targetId: 'home', viewportId: 'desktop', settleHash: settingsHash(settleRecipe(config, 'local', target)), scopeHash: settingsHash(screenshotScope(target, 'local')),
				state: 'captured', path: 'screenshots/home/desktop.png', statusCode: 200, finalPath: '/', width: 20, height: 10, deviceScaleFactor: 1, artifacts: {} };
			await writeFile(join(dir, 'runs', id, 'run.json'), JSON.stringify({ schemaVersion: 2, id, side: 'local', label: id, at: '2026-12-01T10:00:00.000Z', state: 'complete', settings: config,
				settingsHash: `sha256:${'e'.repeat(64)}`, captureSettings: {}, tools: [{ name: 'playwright', version: '1.0.0', settingsHash: `sha256:${'a'.repeat(64)}` }], captures: [capture] }));
		}
		const input = { runsRoot: join(dir, 'runs'), runA: RUN_A, runB: RUN_B };
		const first = await compareRuns({ ...input, outputDir: join(dir, 'first'), now: new Date('2026-12-02T10:00:00.000Z') });
		assert.equal(Object.hasOwn(first.report, 'delta'), false, 'no delta without the flag (R5.1)');
		const second = await compareRuns({ ...input, outputDir: join(dir, 'second'), now: new Date('2026-12-03T10:00:00.000Z'), delta: (report) => computeDelta(adaptReport(first.report), report, { reportId: null }) });
		const stored = JSON.parse(readFileSync(second.reportPath, 'utf8')).delta;
		assert.equal(stored.state, 'complete', stored.diagnostic);
		assert.deepEqual(stored.counts.unchanged, 1, 'the same match in both reports');
		assert.deepEqual(stored.items, []);
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.21, R9.22: the rules that a reorder would break', () => {
	// gone without an item when A was not unexplained.
	const dropContent = (r) => { twoTargets(r); delete r.entries[1].viewports[0].artifacts.content; r.findings.pop(); };
	const matchA = (r) => { twoTargets(r); r.findings.pop(); };
	const quietGone = computeDelta(reportA(matchA), reportB(dropContent));
	assert.equal(quietGone.counts.gone, 1);
	assert.equal(statusOf(quietGone, 'content', 'about'), undefined);
	// skipped reads the class of A too: oracle in A and a match in B.
	const oracleA = computeDelta(reportA((r) => { r.entries[0].judge = 'oracle'; }), reportB((r) => { r.findings.shift(); }));
	assert.equal(oracleA.counts.skipped, 1, 'the screenshot: oracle in A, match in B');
	assert.equal(statusOf(oracleA, 'content'), 'new', 'oracle in A, unexplained in B');
	// explained also from a match in A.
	const known = (r) => { r.causes = [{ id: 'new-banner', title: 'New banner', known: true }]; r.findings[0].causeId = 'new-banner'; };
	assert.equal(statusOf(computeDelta(reportA((r) => { r.findings.shift(); }), reportB(known)), 'screenshot'), 'explained');
	// The full order: new, changed, open, gone, unmeasured, explained, fixed.
	const order = computeDelta(reportA((r) => {
		twoTargets(r);
		const third = structuredClone(r.entries[1]); third.id = 'contact'; third.path = '/contact'; r.entries.push(third);
		r.findings.push({ ...SCREENSHOT_FINDING, id: 'about-shot', targetId: 'about' }, { ...SCREENSHOT_FINDING, id: 'contact-shot', targetId: 'contact' }, { ...FIXTURE.findings[1], id: 'content-contact', targetId: 'contact' });
		r.findings = r.findings.filter((f) => !(f.targetId === 'home' && f.artifact === 'screenshot'));
	}), reportB((r) => {
		twoTargets(r);
		const third = structuredClone(r.entries[1]); third.id = 'contact'; third.path = '/contact'; r.entries.push(third);
		delete r.entries[1].viewports[0].artifacts.content; r.findings = r.findings.filter((f) => f.targetId !== 'about');
		r.findings.push({ ...SCREENSHOT_FINDING, id: 'about-shot', targetId: 'about', causeId: 'new-banner' });
		r.causes = [{ id: 'new-banner', title: 'New banner', known: true }];
		const { runId, ...relative } = FIXTURE.findings[1];
		r.findings.push({ ...relative, id: 'content-contact', targetId: 'contact', checkId: 'text-difference' });
	}));
	assert.deepEqual([...new Set(order.items.map((item) => item.status))], ['new', 'changed', 'open', 'gone', 'unmeasured', 'explained', 'fixed']);
});

test('R9.20: equal times, a settingsHash absent in both, and meta.skipped alone make the reports incompatible', () => {
	assert.match(computeDelta(reportA((r) => { r.meta.generated = '2026-12-02T10:05:00.000Z'; }), reportB()).diagnostic, /^Report A is not older/);
	const noHash = (r) => { delete r.runs[0].settingsHash; };
	assert.match(computeDelta(reportA(noHash), reportB(noHash)).diagnostic, /^The settingsHash of run A differs: A absent, B absent\.$/);
	const scoped = (skipped) => (r) => { r.meta.scope = { a: null, b: { targets: ['home'] }, filter: null }; r.meta.skipped = skipped; };
	assert.match(computeDelta(reportA(scoped(1)), reportB(scoped(0))).diagnostic, /^The selection differs in meta\.skipped: A 1, B 0\.$/);
});

test('R9.22: a scope absent from a report with a selection gets an item only when its cell is inside the selection', () => {
	// The selection records skipped cells. The about row is in both reports, so the cell is inside the selection.
	const scoped = (r) => { twoTargets(r); r.meta.scope = { a: null, b: { viewports: ['desktop'] }, filter: null }; r.meta.skipped = 1; };
	const delta = computeDelta(reportA((r) => { scoped(r); delete r.entries[1].viewports[0].artifacts.content; r.findings.pop(); }), reportB(scoped));
	assert.equal(statusOf(delta, 'content', 'about'), 'unmeasured');
});

test('R9.22: the walk skips report B itself; R11.40: a report A without a valid meta.generated cannot be read', async () => {
	const dir = await store({ [RUN_C]: reportB(), [RUN_A]: reportA() });
	try {
		const b = reportB((r) => { r.meta.generated = '2026-12-04T10:05:00.000Z'; });
		assert.equal((await deltaSincePrevious(dir, b, { excludeId: RUN_C })).since.reportId, RUN_A);
		assert.equal((await deltaSincePrevious(dir, b)).since.reportId, RUN_C);
		// A file with an impossible date still counts its bytes against the read bound.
		const impossible = structuredClone(FIXTURE); delete impossible.delta; impossible.meta.generated = '2026-11-31T10:05:00.000Z';
		const text = JSON.stringify(impossible);
		const bad = await store({ '2026-12-01T09-00-00-000Z-1-aaaaab1': text, '2026-12-01T09-30-00-000Z-1-aaaaab2': text, '2026-12-01T09-40-00-000Z-1-aaaaab3': text });
		try { assert.match((await deltaSincePrevious(bad, b, { limits: { bytes: Buffer.byteLength(text) * 2 } })).diagnostic, /before the read limit/); }
		finally { await rm(bad, { recursive: true, force: true }); }
		for (const generated of [undefined, null, 12, '2026-12-01', '2026-13-01T10:05:00.000Z', '2026-02-30T10:05:00.000Z']) {
			const bad = structuredClone(FIXTURE); delete bad.delta;
			if (generated === undefined) delete bad.meta.generated; else bad.meta.generated = generated;
			await writeFile(join(dir, 'bad.json'), JSON.stringify(bad));
			await assert.rejects(readReportFile(join(dir, 'bad.json'), { roots: [dir] }), /valid meta\.generated|Invalid report/, String(generated));
		}
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R11.2: delta cuts a long diagnostic and stays under the byte limit', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-delta-bound-'));
	try {
		const b = reportB();
		const item = { status: 'open', targetId: 'x'.repeat(190), viewportId: 'desktop', artifact: 'html', stateA: 'complete', stateB: 'complete', classA: 'unexplained', classB: 'unexplained' };
		const counts = { fixed: 0, new: 0, changed: 0, open: 500, explained: 0, unmeasured: 0, unchanged: 0, added: 0, gone: 0, skipped: 0 };
		await writeFile(join(dir, 'many.json'), JSON.stringify({ ...b, delta: { schemaVersion: 1, state: 'complete', since: { reportId: null, generated: '2026-12-01T10:05:00.000Z' }, runs: { a: { aRunId: RUN_A, bRunId: RUN_B }, b: { aRunId: RUN_A, bRunId: RUN_B } }, baselineChanged: false, counts, items: Array(500).fill(item), itemsOmitted: 0 } }));
		const many = await queryDelta(join(dir, 'many.json'), { config: join(dir, 'c.json'), cwd: dir });
		assert.ok(Buffer.byteLength(JSON.stringify(many)) < 60000);
		assert.equal(many.items.length + many.itemsOmitted, 500);
		await writeFile(join(dir, 'long.json'), JSON.stringify({ ...b, delta: { ...noEarlierReport(b, 'd'.repeat(5000)) } }));
		const long = await queryDelta(join(dir, 'long.json'), { config: join(dir, 'c.json'), cwd: dir });
		assert.equal(long.diagnostic.length, 2000);
		assert.ok(long.diagnostic.endsWith('\u2026'));
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('R9.22: diff --since reads report A before the comparison and passes a delta function with the store ID of A', async () => {
	const { dispatch } = await import('../../src/cli/run.js');
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-delta-diff-'));
	const cwd = process.cwd();
	try {
		await writeFile(join(dir, 'test-kit.config.json'), JSON.stringify({ schemaVersion: 1, sides: { local: { origin: 'http://localhost:8080' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 800, height: 600 }] }));
		await mkdir(join(dir, 'test-kit', 'reports', RUN_A), { recursive: true });
		await writeFile(join(dir, 'test-kit', 'reports', RUN_A, 'report.json'), JSON.stringify(reportA()));
		process.chdir(dir);
		let seen;
		const compareRuns = async (input) => { seen = input; return { reportPath: join(dir, 'out', 'report.json') }; };
		await dispatch(parseCommand(['diff', RUN_A, RUN_B, '--output', 'out', '--since', `test-kit/reports/${RUN_A}/report.json`]), { compareRuns });
		const delta = seen.delta(reportB());
		assert.equal(delta.state, 'complete');
		assert.equal(delta.since.reportId, RUN_A);
		await dispatch(parseCommand(['diff', RUN_A, RUN_B, '--output', 'out']), { compareRuns });
		assert.equal(seen.delta, undefined, 'no delta without the flag (R5.1)');
		await assert.rejects(dispatch(parseCommand(['diff', RUN_A, RUN_B, '--output', 'out', '--since', 'missing.json']), { compareRuns: () => assert.fail('no comparison') }), /does not exist/);
	} finally { process.chdir(cwd); await rm(dir, { recursive: true, force: true }); }
});
