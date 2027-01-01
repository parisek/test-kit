// R5.22 (#730): an accepted relative difference stays in force until it changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { normalizeConfig } from '../../src/config/normalize.js';
import { settingsHash, settleRecipe, screenshotScope } from '../../src/config/settings.js';
import { compareRuns } from '../../src/compare/runs.js';
import { recordKnown } from '../../src/rules/record.js';
import { normalizeKnown } from '../../src/rules/model.js';
import { knownForPair, MAX_REPORT_RECORDS } from '../../src/rules/known.js';
import { findingIsExplained } from '../../src/rules/classify.js';
import { validateReport } from '../../src/report/model.js';
import { summarizeReport } from '../../src/query/summary.js';

const hash = (n) => `sha256:${n.toString(16).padStart(64, '0')}`;
const scope = { kind: 'update', sideA: 'local', sideB: 'local' };
const evidence = (n = 1) => ({ rawA: hash(n), rawB: hash(n + 1), bindingHash: hash(n + 2), policyHash: hash(n + 3) });
const record = (extra = {}) => ({ target: 'home', viewport: 'desktop', artifact: 'screenshot', cause: 'header', reason: 'New header.', fingerprint: hash(90), evidence: evidence(), scope, ...extra });
const cell = { target: 'home', viewport: 'desktop', artifact: 'screenshot' };
const key = hash(500), other = hash(501);

test('normalizeKnown accepts a scope and refuses a bad one (R5.22)', () => {
	assert.deepEqual(normalizeKnown({ [key]: [record()] })[key][0].scope, scope);
	assert.equal(Object.hasOwn(normalizeKnown({ [key]: [(({ scope: _, ...rest }) => rest)(record())] })[key][0], 'scope'), false);
	for (const bad of [null, undefined, {}, 'x', { ...scope, more: 1 }, { kind: 'update', sideA: 'local' }, { ...scope, kind: 'single-run' }, { ...scope, sideB: '../x' }, { ...scope, sideA: 1 }]) {
		assert.throws(() => normalizeKnown({ [key]: [record({ scope: bad })] }), /Invalid evidenced comparison policy/);
	}
	// One fingerprint can have one record for each pair kind.
	assert.equal(normalizeKnown({ [key]: [record(), record({ scope: { ...scope, kind: 'adhoc' } })] })[key].length, 2);
	assert.throws(() => normalizeKnown({ [key]: [record(), record()] }));
});

test('a record of another pair matches only with an equal scope, cell and evidence (R5.22)', () => {
	const find = (item, { rules = {}, pair = scope, at = cell, binding = { fingerprint: hash(91), evidence: evidence() } } = {}) => knownForPair({ known: { [other]: [item] }, key, scope: pair, rules }).find(at, binding);
	assert.equal(find(record())?.cause, 'header');
	assert.equal(find((({ scope: _, ...rest }) => rest)(record())), null, 'an old record keeps one exact pair');
	for (const pair of [{ ...scope, kind: 'adhoc' }, { ...scope, sideA: 'production' }, { ...scope, sideB: 'production' }]) assert.equal(find(record(), { pair }), null);
	for (const at of [{ ...cell, target: 'contact' }, { ...cell, viewport: 'phone' }, { ...cell, artifact: 'html' }]) assert.equal(find(record(), { at }), null);
	for (const name of Object.keys(evidence())) assert.equal(find(record(), { binding: { fingerprint: hash(91), evidence: { ...evidence(), [name]: hash(77) } } }), null, name);
	assert.equal(find(record({ scope: { ...scope, sideB: 'production' } }), { pair: { ...scope, sideA: 'production' } }), null, 'no swap of the sides');
	const two = { [hash(502)]: [record({ cause: 'first', fingerprint: hash(81) })], [other]: [record({ cause: 'second' })] };
	assert.equal(knownForPair({ known: two, key, scope, rules: {} }).find(cell, { fingerprint: hash(91), evidence: evidence() }).cause, 'first', 'the order of the configuration');
	assert.equal(find(record(), { rules: { r: { applies: { kinds: ['update'] } } } })?.cause, 'header');
	assert.equal(find(record(), { rules: { r: { applies: { pairs: [other] } } } }), null, 'a rule limited to pairs');
});

test('a record of the exact pair comes first, and its kind must be equal when it has a scope (R5.22)', () => {
	const binding = { fingerprint: hash(90), evidence: evidence() };
	const both = { [other]: [record({ cause: 'old', fingerprint: hash(80) })], [key]: [record({ cause: 'exact' })] };
	assert.equal(knownForPair({ known: both, key, scope, rules: {} }).find(cell, binding).cause, 'exact');
	assert.equal(knownForPair({ known: both, key, scope, rules: { r: { applies: { pairs: [key] } } } }).find(cell, binding).cause, 'exact');
	const adhoc = { ...scope, kind: 'adhoc' };
	assert.equal(knownForPair({ known: { [key]: [record()] }, key, scope: adhoc, rules: {} }).find(cell, binding), null);
	const plain = (({ scope: _, ...rest }) => rest)(record());
	assert.equal(knownForPair({ known: { [key]: [plain] }, key, scope: adhoc, rules: {} }).find(cell, binding).cause, 'header');
});

test('a report holds at most 100 records and counts the findings without one (R5.22)', () => {
	const many = (size, from) => Array.from({ length: size }, (_, n) => record({ target: `t${from + n}`, fingerprint: hash(1000 + from + n) }));
	const known = knownForPair({ known: { [key]: many(99, 0), [other]: many(3, 200) }, key, scope, rules: {} });
	const at = (n) => known.find({ ...cell, target: `t${n}` }, { fingerprint: hash(5000 + n), evidence: evidence() });
	assert.equal(at(200).target, 't200');
	assert.equal(at(200).target, 't200', 'a second finding of the same record');
	assert.equal(at(201), null);
	assert.equal(at(202), null);
	assert.equal(known.records.length, MAX_REPORT_RECORDS);
	assert.equal(known.omitted, 2);
	// An edited configuration can repeat a fingerprint under two pairs. The report stays valid.
	const repeated = knownForPair({ known: { [key]: [record({ target: 'contact' })], [other]: [record()] }, key, scope, rules: {} });
	assert.equal(repeated.find(cell, { fingerprint: hash(91), evidence: evidence() }), null);
	assert.equal(repeated.omitted, 1);
	assert.doesNotThrow(() => normalizeKnown({ [key]: repeated.records }));
});

test('after: an accepted difference stays explained in later runs until a file changes (R5.22)', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'known-scope-'));
	try {
		const config = normalizeConfig({ schemaVersion: 1, runsRoot: 'runs', sides: { local: { origin: 'http://localhost:8080' } },
			targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 200, height: 150 }] });
		const configPath = join(dir, 'test-kit.config.json');
		await writeFile(configPath, JSON.stringify(config));
		const png = (size) => {
			const image = new PNG({ width: 200, height: 150 }); image.data.fill(255);
			for (let n = 0; n < size; n += 1) image.data.set([255, 0, 0, 255], n * 4);
			return PNG.sync.write(image);
		};
		const run = async (name, size) => {
			const id = `2027-01-01T10-00-00-000Z-1-${name}`, path = 'screenshots/home/desktop.png', row = config.targets[0];
			await mkdir(join(dir, 'runs', id, 'screenshots/home'), { recursive: true });
			await writeFile(join(dir, 'runs', id, path), png(size));
			await writeFile(join(dir, 'runs', id, 'run.json'), JSON.stringify({ schemaVersion: 2, id, side: 'local', label: id, at: '2027-01-01T10:00:00.000Z', state: 'complete', settings: config, settingsHash: 'sha256:abc', captureSettings: {},
				tools: [{ name: 'playwright', version: '1.0.0', settingsHash: 'sha256:abc' }],
				captures: [{ targetId: 'home', viewportId: 'desktop', settleHash: settingsHash(settleRecipe(config, 'local', row)), scopeHash: settingsHash(screenshotScope(row, 'local')), state: 'captured', path, statusCode: 200, finalPath: '/', width: 200, height: 150, deviceScaleFactor: 1, artifacts: {} }] }));
			return id;
		};
		const before = await run('aaaaaa1', 0), first = await run('bbbbbb1', 400), same = await run('bbbbbb2', 400), changed = await run('bbbbbb3', 401);
		let count = 0;
		const compare = async (runB, { runA = before, kind = 'update', rules } = {}) => {
			const known_diffs = JSON.parse(await readFile(configPath, 'utf8')).known_diffs;
			const result = await compareRuns({ runsRoot: join(dir, 'runs'), runA, runB, kind, rules, known_diffs, outputDir: join(dir, 'reports', String(count += 1)) });
			const stored = JSON.parse(await readFile(result.reportPath, 'utf8'));
			assert.deepEqual(validateReport(stored), []);
			return { reportPath: result.reportPath, report: stored, finding: stored.findings[0], counts: summarizeReport(stored).counts };
		};
		const accept = (reportPath, extra = {}) => recordKnown({ reportPath, configPath, target: 'home', viewport: 'desktop', artifact: 'screenshot', cause: 'header', reason: 'The new header.', ...extra });
		const source = await compare(first);
		assert.equal(source.counts.unexplained, 1);
		await accept(source.reportPath);
		const [stored] = Object.values(JSON.parse(await readFile(configPath, 'utf8')).known_diffs).flat();
		assert.deepEqual(stored.scope, scope);
		assert.equal((await compare(first)).counts.explained, 1, 'the exact pair');

		const later = await compare(same);
		assert.equal(later.counts.explained, 1, 'a later run with the same files');
		assert.equal(later.report.known_diffs[later.report.pair.key].length, 1);
		assert.deepEqual(later.finding.acceptance.evidence, stored.evidence);
		assert.equal((await compare(changed)).counts.unexplained, 1, 'one more changed pixel');
		assert.equal((await compare(same, { kind: 'adhoc' })).counts.unexplained, 1, 'another pair kind');
		assert.equal((await compare(before, { runA: same })).counts.unexplained, 1, 'swapped sides');
		assert.equal(later.report.meta.knownOmitted, undefined);

		// The classifier reads only the report, and each changed value leaves the finding unexplained.
		const broken = (edit) => { const copy = structuredClone(later.report); edit(copy, copy.known_diffs[copy.pair.key][0]); return findingIsExplained(copy, copy.findings[0]); };
		assert.equal(broken(() => {}), true);
		assert.equal(broken((report, item) => { item.evidence.rawB = hash(1); }), false);
		assert.equal(broken((report, item) => { item.evidence.bindingHash = hash(1); }), false);
		assert.equal(broken((report, item) => { item.scope.kind = 'adhoc'; }), false);
		assert.equal(broken((report, item) => { item.scope.sideB = 'production'; }), false);
		assert.equal(broken((report, item) => { delete item.scope; }), false);
		assert.equal(broken((report) => { report.runs[1].side = 'production'; }), false);
		assert.equal(broken((report) => { report.runs = []; }), false);
		assert.equal(broken((report) => { delete report.findings[0].acceptance.evidence; }), false);
		assert.equal(broken((report) => { report.rules = { r: { applies: { pairs: [hash(1)] } } }; }), false);

		// A rule limited to pairs stops a copy, and not a record of the exact pair.
		const exact = await compare(first);
		const limited = (report) => { const copy = structuredClone(report); copy.rules = { r: { applies: { pairs: [hash(1)] } } }; return findingIsExplained(copy, copy.findings[0]); };
		assert.equal(limited(exact.report), true);
		assert.equal(limited(later.report), false);

		// A full list: the report counts the finding, and the validator checks the count.
		const held = JSON.parse(await readFile(configPath, 'utf8'));
		const full = Array.from({ length: MAX_REPORT_RECORDS }, (_, n) => record({ target: `t${n}`, fingerprint: hash(1000 + n) }));
		await writeFile(configPath, JSON.stringify({ ...held, known_diffs: { ...held.known_diffs, [later.report.pair.key]: full } }));
		const omitted = await compare(same);
		assert.equal(omitted.counts.unexplained, 1);
		assert.equal(omitted.report.meta.knownOmitted, 1);
		for (const value of [0, 1.5, '1', null]) assert.ok(validateReport({ ...omitted.report, meta: { ...omitted.report.meta, knownOmitted: value } }).some((text) => /knownOmitted/.test(text)));

		// An old record: the same answer and the same keys in the report as before, and no second record for it.
		const old = Object.fromEntries(Object.entries(held.known_diffs).map(([pair, list]) => [pair, list.map(({ scope: _, ...rest }) => rest)]));
		await writeFile(configPath, JSON.stringify({ ...held, known_diffs: old }));
		const plain = await compare(first);
		assert.equal(plain.counts.explained, 1);
		assert.equal(Object.hasOwn(plain.finding.acceptance, 'evidence'), false);
		assert.equal((await compare(same)).counts.unexplained, 1);
		await assert.rejects(accept(source.reportPath), /already recorded/);
		await writeFile(configPath, JSON.stringify(held));

		// The same evidence again: refused for the same kind, a second record for another kind.
		await assert.rejects(accept(source.reportPath), /already recorded/);
		await accept((await compare(first, { kind: 'adhoc' })).reportPath);
		assert.equal((await compare(same, { kind: 'adhoc' })).counts.explained, 1);

		// A side that the configuration does not hold.
		const renamed = JSON.parse(await readFile(configPath, 'utf8'));
		await writeFile(configPath, JSON.stringify({ ...renamed, sides: { staging: renamed.sides.local } }));
		await assert.rejects(accept((await compare(changed)).reportPath), /does not hold the sides local and local/);
	} finally { await rm(dir, { recursive: true, force: true }); }
});
