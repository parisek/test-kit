import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { byId, findingsOf } from '../../src/report/lookup.js';
import { summarizeReport } from '../../src/query/summary.js';
import { queryChanges } from '../../src/query/changes.js';
import { reportChanges } from '../../src/report/changes.js';
import { validateReport } from '../../src/report/model.js';
import { runItems } from '../../src/report/run-items.js';
import { standingFor } from '../../src/standing/model.js';

test('byId gives the first item with the id and sees an added item (#680)', () => {
	const list = [{ id: 'a', n: 1 }, null, { id: 'a', n: 2 }];
	assert.equal(byId(list, 'a').n, 1);
	assert.equal(byId(list, 'b'), undefined);
	list.push({ id: 'b', n: 3 });
	assert.equal(byId(list, 'b').n, 3);
	list[0] = { id: 'a', n: 4 };
	assert.equal(byId(list, 'a').n, 4, 'a replaced item');
	list[0] = { id: 'c', n: 5 };
	assert.equal(byId(list, 'a').n, 2, 'the next item with the id');
	assert.equal(byId(undefined, 'a'), undefined);
});

test('findingsOf keeps the report order and gives a new list (#680)', () => {
	const list = [['t', 'v'], ['t', null], ['u', 'v'], ['t', 'w'], ['t', undefined, 'lint'], ['t', 'v']]
		.map(([targetId, viewportId, artifact = 'html'], at) => ({ id: at, targetId, viewportId, artifact }));
	const ids = (...args) => findingsOf(list, ...args, (finding) => finding.artifact !== 'lint').map((finding) => finding.id);
	assert.deepEqual(ids('t', 'v'), [0, 1, 5]);
	assert.deepEqual(ids('t', 'x'), [1]);
	assert.deepEqual(ids('t', null), [0, 1, 3, 4, 5]);
	assert.deepEqual(ids('none', null), []);
	findingsOf(list, 't', null).pop();
	assert.equal(ids('t', null).length, 5);
	list[0] = { ...list[0], id: 'new' };
	assert.deepEqual(ids('t', 'v'), ['new', 1, 5], 'a replaced finding');
});

// A report with `entries` targets, each with `cells` viewports, one finding and one cause for each cell.
function hostile(entries, cells) {
	const viewports = Array.from({ length: cells }, (_, v) => ({ id: `v${v}` }));
	const report = { schemaVersion: 4, meta: { title: 'example-site', generated: '2026-01-01', matchBelow: 3, viewports }, runs: [{ id: 'a', side: 'a' }, { id: 'b', side: 'b' }],
		pair: { kind: 'adhoc', aRunId: 'a', bRunId: 'b' }, rules: {}, checks: {}, entries: [], findings: [], causes: [] };
	for (let t = 0; t < entries; t++) {
		report.entries.push({ id: `t${t}`, title: 't', kind: 'component', viewports: viewports.map(({ id }) => ({ id, state: 'complete', ratio: 5, artifacts: { screenshot: { a: null, b: null, diff: null, state: 'complete' } } })) });
		for (let v = 0; v < cells; v++) {
			report.causes.push({ id: `c${t}-${v}`, title: 'c' });
			report.findings.push({ id: `f${t}-${v}`, targetId: `t${t}`, viewportId: `v${v}`, artifact: 'screenshot', layer: 'package', message: 'm', causeId: `c${t}-${v}` });
		}
	}
	return report;
}

// #680. The bound is wide, because a loaded machine is slow: with a scan for each cell, each case needs more than 20 seconds.
test('summary and query --changes do not scan the whole report for each cell (#680)', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'test-kit-lookup-'));
	try {
		for (const [entries, cells] of [[30_000, 1], [1, 30_000]]) {
			const report = hostile(entries, cells), file = join(dir, 'report.json');
			await writeFile(file, JSON.stringify(report));
			const start = process.cpuUsage();
			assert.equal(summarizeReport(report).counts.unexplained, entries);
			assert.equal((await queryChanges(file)).changes[0].kind, 'appearance');
			const { user, system } = process.cpuUsage(start);
			assert.ok((user + system) / 1e6 < 10, `${entries} targets with ${cells} viewports take ${((user + system) / 1e6).toFixed(1)} s`);
		}
	} finally { await rm(dir, { recursive: true, force: true }); }
});

// One case for each other scan that #680 removed. The bound is for CPU time. The old code needs several times more.
const many = (size, make) => Array.from({ length: size }, (_, at) => make(at));
const CASES = {
	'the report check of lint findings': () => {
		const report = hostile(80_000, 1);
		report.checks = { rule: { basis: 'absolute', layer: 'package', title: 'rule' } };
		report.findings = many(80_000, (at) => ({ id: `f${at}`, targetId: `t${at}`, artifact: 'lint', checkId: 'rule', runId: 'a', layer: 'package', message: 'm', location: { file: 'a.js', line: 1 } }));
		return () => assert.deepEqual(validateReport(report), []);
	},
	'the properties of a design change': () => {
		const findings = many(80_000, (at) => ({ id: `f${at}`, targetId: 't', viewportId: 'v', artifact: 'layout', part: 'p', property: `x${at}` }));
		const report = { checks: {}, causes: [], entries: [], findings };
		return () => assert.equal(reportChanges(report, { toDecide: [{ targetId: 't', viewportId: 'v', findings }] })[0].properties.length, 80_000);
	},
	'failed viewports with a complete artifact': () => {
		const report = hostile(1, 80_000);
		report.findings = [];
		for (const row of report.entries[0].viewports) row.state = 'failed';
		return () => assert.equal(runItems(report).notMeasured.length, 80_000);
	},
	'findings without a viewport in failed viewports': () => {
		const report = hostile(1, 1_500);
		for (const row of report.entries[0].viewports) { row.state = 'failed'; row.artifacts.screenshot.state = 'failed'; }
		for (const finding of report.findings) delete finding.viewportId;
		return () => {
			const items = runItems(report);
			assert.equal(items.notMeasured.length, 1_500);
			assert.equal(items.toDecide.length, 0);
		};
	},
	'lint findings beside many viewports': () => {
		const report = hostile(1, 20_000);
		report.checks = { rule: { basis: 'absolute', layer: 'package', title: 'rule' } };
		report.findings = many(20_000, (at) => ({ id: `f${at}`, targetId: 't0', artifact: 'lint', checkId: 'rule', runId: 'a', layer: 'package', message: 'm', location: { file: 'a.js', line: 1 } }));
		return () => {
			assert.equal(summarizeReport(report).counts.unexplained, 1);
			assert.equal(runItems(report).toDecide[0].findings.length, 20_000);
		};
	},
	'standing records': () => {
		const report = { ...hostile(80_000, 1), standing: [] };
		return () => { for (const finding of report.findings) assert.equal(standingFor(report, finding), null); };
	},
};
for (const [name, prepare] of Object.entries(CASES)) test(`no scan of the whole list: ${name} (#680)`, () => {
	const run = prepare(), start = process.cpuUsage();
	run();
	const { user, system } = process.cpuUsage(start);
	assert.ok((user + system) / 1e6 < 2, `it takes ${((user + system) / 1e6).toFixed(1)} s`);
});
