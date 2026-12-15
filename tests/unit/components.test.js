import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listComponents, componentId, boundReportComponents, MAX_REPORT_COMPONENTS } from '../../src/compare/components.js';
import { normalizeConfig } from '../../src/config/index.js';
import { parseCommand, dispatch } from '../../src/cli/run.js';

// R6.51: the pure map of one page.
test('listComponents reads start tags and skips comments, templates and text elements (R6.51)', () => {
	const html = `<!doctype html><html><head><title><div class="c-title"></title><script>"<div class='c-script'>"</script>
<style>.c-style{}</style></head><body class="c-page">
<!-- <div class="c-comment"> --><!--> <i class="c-short"><!---> <i class="c-short2">
<div class="c-card c-card__title c-card--big other">a</div>
<DIV CLASS='c-card'>b</DIV><span class=c-btn>
<template><div class="c-tpl"><template><i class="c-tpl2"></i></template><b class="c-tpl3"></b></template>
<p class="c-after c-">x</p><textarea><b class="c-textarea"></b></TEXTAREA ><noscript><b class="c-noscript"></b></noscript>
<a class="c-é c-ok_1" class="c-second">z</a><?php echo '<b class="c-bogus">' ?>
<plaintext><div class="c-plain">`;
	assert.deepEqual(listComponents(html, 'c-'), { items: [
		{ id: 'after', count: 1 }, { id: 'btn', count: 1 }, { id: 'card', count: 2 }, { id: 'ok_1', count: 1 }, { id: 'page', count: 1 }, { id: 'short', count: 1 }, { id: 'short2', count: 1 },
	] });
});

test('componentId cuts a BEM element or modifier and skips an invalid ID (R6.51)', () => {
	assert.equal(componentId('component-card__title--big', 'component-'), 'card');
	assert.equal(componentId('component-card--big__x', 'component-'), 'card');
	assert.equal(componentId('component-', 'component-'), null);
	assert.equal(componentId('component-a.b', 'component-'), null);
	assert.equal(componentId('component-' + 'x'.repeat(65), 'component-'), null);
	assert.equal(componentId('other-card', 'component-'), null);
});

test('listComponents caps a list at 500 items and a count at 100000 (R6.51)', () => {
	const many = Array.from({ length: 502 }, (_, index) => `<i class="c-n${String(index).padStart(3, '0')}">`).join('');
	const result = listComponents(many, 'c-');
	assert.equal(result.items.length, 500);
	assert.equal(result.omitted, 2);
	assert.equal(result.items[0].id, 'n000');
	assert.equal(listComponents('<i class="c-x">'.repeat(100_001), 'c-').items[0].count, 100_000);
	assert.deepEqual(listComponents('<p>no component</p>', 'c-'), { items: [] });
	assert.throws(() => listComponents('', '1bad'), /prefix/);
});

test('an unclosed comment, tag or text element ends the scan without a throw', () => {
	for (const html of ['<!-- <i class="c-a">', '<div class="c-a', '<script><i class="c-a">', '<div class=c-a', '</div class="c-a" ', '<']) {
		assert.deepEqual(listComponents(html, 'c-').items.filter(item => item.id !== 'a'), []);
	}
	assert.deepEqual(listComponents('<script>x</scriptx><i class="c-a"></script ><i class="c-b">', 'c-'), { items: [{ id: 'b', count: 1 }] });
});

test('boundReportComponents cuts every side after the report bound (R6.51, R9.2)', () => {
	const side = (count) => ({ state: 'complete', items: Array.from({ length: count }, (_, index) => ({ id: `n${index}`, count: 1 })) });
	const rows = [];
	for (let index = 0; index < 21; index++) rows.push({ components: { a: side(500), b: side(500) } });
	rows.push({ components: { a: { state: 'missing', items: [] }, b: null } });
	const left = boundReportComponents(rows);
	const kept = rows.flatMap(row => [row.components.a, row.components.b]).filter(Boolean).reduce((sum, item) => sum + item.items.length, 0);
	assert.equal(kept, MAX_REPORT_COMPONENTS);
	assert.equal(left, 21 * 1000 - MAX_REPORT_COMPONENTS);
	assert.deepEqual(rows[20].components.a, { state: 'complete', items: [], omitted: 500 });
	assert.deepEqual(rows[21].components.a, { state: 'missing', items: [] });
});

// R6.50: the configuration key.
test('components.classPrefix is optional and checked (R6.50)', () => {
	const base = { schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 1280, height: 800 }] };
	assert.equal(normalizeConfig(base).components, undefined);
	assert.deepEqual(normalizeConfig({ ...base, components: { classPrefix: 'component-' } }).components, { classPrefix: 'component-' });
	for (const components of [{ classPrefix: '-x' }, { classPrefix: '' }, { classPrefix: 'x'.repeat(65) }, { classPrefix: 'a b' }, { classPrefix: 'x', other: 1 }, {}, null, []]) {
		assert.throws(() => normalizeConfig({ ...base, components }), /Invalid configuration/);
	}
});

test('query --components takes only its own flags (R6.52)', () => {
	assert.equal(parseCommand(['query', 'r.json', '--components']).options.components, true);
	assert.equal(parseCommand(['query', 'r.json', '--components', '--component', 'card', '--max-targets', '5']).options.maxTargets, 5);
	assert.throws(() => parseCommand(['query', 'r.json', '--components', '--viewport', 'desktop']), /takes only/);
	assert.throws(() => parseCommand(['query', 'r.json', '--component', 'card']), /need --components/);
	assert.throws(() => parseCommand(['query', 'r.json', '--components', '--component', 'a.b']), /component ID/);
});

// The producer and the query read stored runs. compareRuns loads pngjs and pixelmatch, so the plain unit job skips this.
const hasImageTools = await Promise.all([import('pngjs'), import('pixelmatch')]).then(() => true, () => false);
test('compareRuns writes the map and query --components reads it (R6.51, R6.52)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async () => {
	const { compareRuns } = await import('../../src/compare/runs.js');
	const { queryComponents } = await import('../../src/query/components.js');
	const root = await mkdtemp(join(tmpdir(), 'tk-components-'));
	try {
		const targets = [{ id: 'home', kind: 'page', title: 'home', path: '/' }, { id: 'gone', kind: 'page', title: 'gone', path: '/gone', expectStatus: 410 }, { id: 'error', kind: 'page', title: 'error', path: '/error' },
			{ id: 'json', kind: 'page', title: 'json', path: '/json' }, { id: 'broken', kind: 'page', title: 'broken', path: '/broken' }, { id: 'only-a', kind: 'page', title: 'only-a', path: '/only-a' }];
		const pages = { home: ['text/html; charset=utf-8', 200], gone: ['text/html', 410], error: ['text/html', 500], json: ['application/json', 200], broken: ['text/html', 200], 'only-a': ['application/xhtml+xml', 200] };
		const body = { a: '<body class="cmp-page"><div class="cmp-card"></div><div class="cmp-card cmp-card__x"></div></body>', b: '<body class="cmp-page"><div class="cmp-hero"></div></body>' };
		const write = async (id, side) => {
			const captures = [];
			for (const target of targets) {
				if (target.id === 'only-a' && side === 'b') continue;
				const [contentType, statusCode] = pages[target.id];
				const path = `html/${target.id}/desktop.txt`;
				if (target.id !== 'broken') {
					await mkdir(join(root, 'runs', id, 'html', target.id), { recursive: true });
					await writeFile(join(root, 'runs', id, path), body[side]);
				}
				captures.push({ targetId: target.id, viewportId: 'desktop', state: 'captured', statusCode, finalPath: target.path,
					artifacts: { html: { kind: 'html', tool: 'playwright', version: '1', settingsHash: 'sha256:' + 'b'.repeat(64), contentType, state: 'captured', path, bytes: body[side].length } } });
			}
			const run = { schemaVersion: 2, id, side: 'local', label: id, state: 'complete', settingsHash: 'sha256:' + 'a'.repeat(64),
				settings: { artifacts: ['html'], targets, viewports: [{ id: 'desktop', width: 10, height: 10, deviceScaleFactor: 1 }], sides: { local: { origin: 'http://127.0.0.1:8000', settle: {} } } },
				tools: [{ name: 'playwright', version: '1', settingsHash: 'sha256:' + 'a'.repeat(64) }], captures };
			await mkdir(join(root, 'runs', id), { recursive: true });
			await writeFile(join(root, 'runs', id, 'run.json'), JSON.stringify(run));
		};
		await write('run-a', 'a');
		await write('run-b', 'b');
		// Without the prefix no row has the key (R5.1).
		const plain = await compareRuns({ runsRoot: join(root, 'runs'), runA: 'run-a', runB: 'run-b', outputDir: join(root, 'plain') });
		assert.ok(plain.report.entries.every(entry => entry.viewports.every(row => !('components' in row))));
		assert.deepEqual(await queryComponents(plain.reportPath), { components: null, next: 'Set components.classPrefix in the configuration, then run diff or after again (R6.50).' });
		await assert.rejects(compareRuns({ runsRoot: join(root, 'runs'), runA: 'run-a', runB: 'run-b', outputDir: join(root, 'bad'), componentClassPrefix: '1x' }), /componentClassPrefix/);

		const { report, reportPath } = await compareRuns({ runsRoot: join(root, 'runs'), runA: 'run-a', runB: 'run-b', outputDir: join(root, 'out'), componentClassPrefix: 'cmp-' });
		const row = id => report.entries.find(entry => entry.id === id).viewports[0].components;
		assert.deepEqual(row('home'), { a: { state: 'complete', items: [{ id: 'card', count: 2 }, { id: 'page', count: 1 }] }, b: { state: 'complete', items: [{ id: 'hero', count: 1 }, { id: 'page', count: 1 }] } });
		assert.equal(row('gone').a.state, 'complete');
		assert.equal(row('error').a.state, 'missing');
		assert.match(row('error').a.diagnostic, /HTTP 500/);
		assert.equal(row('json').b.state, 'missing');
		assert.equal(row('broken').a.state, 'failed');
		assert.equal(row('only-a').a.state, 'complete');
		assert.equal(row('only-a').b, null);
		assert.equal(report.meta.componentsOmitted, undefined);
		// The map is never a finding.
		assert.equal(report.findings.filter(finding => finding.artifact !== 'html').length, 0);

		const home = await queryComponents(reportPath, { target: 'home' });
		assert.deepEqual(home.viewports[0].b.items, [{ id: 'hero', count: 1 }, { id: 'page', count: 1 }]);
		const card = await queryComponents(reportPath, { component: 'card' });
		assert.equal(card.a.targets, 3);
		assert.equal(card.b.targets, 0);
		assert.equal(card.a.lowerBound, true);
		assert.deepEqual(card.b.unmeasured.map(item => item.targetId), ['error', 'json', 'broken', 'only-a']);
		const listing = await queryComponents(reportPath, { maxTargets: 1 });
		assert.deepEqual(listing.components, [{ id: 'card', a: 3, b: 0 }, { id: 'hero', a: 0, b: 2 }, { id: 'page', a: 3, b: 2 }]);
		assert.equal(listing.a.unmeasured.length, 1);
		assert.equal(listing.a.unmeasuredOmitted, 2);
		await assert.rejects(queryComponents(reportPath, { target: 'nope' }), /Unknown target/);
	} finally { await rm(root, { recursive: true, force: true }); }
});

test('diff passes components.classPrefix to compareRuns (R6.50)', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'tk-components-diff-'));
	try {
		const file = join(dir, 'test-kit.config.json');
		await writeFile(file, JSON.stringify({ schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 1280, height: 800 }], components: { classPrefix: 'component-' } }));
		let prefix;
		await dispatch({ command: 'diff', positions: ['run-a', 'run-b'], options: { config: file, output: 'out' } }, { compareRuns: async (input) => { prefix = input.componentClassPrefix; return { reportPath: join(dir, 'out', 'report.json'), exitCode: 0 }; } });
		assert.equal(prefix, 'component-');
	} finally { await rm(dir, { recursive: true, force: true }); }
});

test('query --components --target cuts item lists before it drops a viewport (R6.52, R11.2)', { skip: !hasImageTools && 'pngjs or pixelmatch is not installed' }, async () => {
	const { compareRuns } = await import('../../src/compare/runs.js');
	const { queryComponents } = await import('../../src/query/components.js');
	const root = await mkdtemp(join(tmpdir(), 'tk-components-big-'));
	try {
		const html = Array.from({ length: 500 }, (_, index) => `<i class="c-${String(index).padStart(3, '0')}${'x'.repeat(61)}">`).join('');
		const targets = [{ id: 'big', kind: 'page', title: 'big', path: '/' }];
		for (const id of ['run-a', 'run-b']) {
			await mkdir(join(root, 'runs', id, 'html', 'big'), { recursive: true });
			await writeFile(join(root, 'runs', id, 'html/big/desktop.txt'), html);
			await writeFile(join(root, 'runs', id, 'run.json'), JSON.stringify({ schemaVersion: 2, id, side: 'local', label: id, state: 'complete', settingsHash: 'sha256:' + 'a'.repeat(64),
				settings: { artifacts: ['html'], targets, viewports: [{ id: 'desktop', width: 10, height: 10, deviceScaleFactor: 1 }], sides: { local: { origin: 'http://127.0.0.1:8000', settle: {} } } },
				tools: [{ name: 'playwright', version: '1', settingsHash: 'sha256:' + 'a'.repeat(64) }],
				captures: [{ targetId: 'big', viewportId: 'desktop', state: 'captured', statusCode: 200, finalPath: '/', artifacts: { html: { kind: 'html', tool: 'playwright', version: '1', settingsHash: 'sha256:' + 'b'.repeat(64), contentType: 'text/html', state: 'captured', path: 'html/big/desktop.txt', bytes: html.length } } }] }));
		}
		const { reportPath } = await compareRuns({ runsRoot: join(root, 'runs'), runA: 'run-a', runB: 'run-b', outputDir: join(root, 'out'), componentClassPrefix: 'c-' });
		const answer = await queryComponents(reportPath, { target: 'big' });
		assert.equal(answer.viewports.length, 1);
		assert.equal(answer.viewportsOmitted, undefined);
		for (const key of ['a', 'b']) {
			assert.ok(answer.viewports[0][key].items.length > 0);
			assert.equal(answer.viewports[0][key].items.length + answer.viewports[0][key].omitted, 500);
		}
		assert.ok(Buffer.byteLength(JSON.stringify(answer)) <= 60000);
	} finally { await rm(root, { recursive: true, force: true }); }
});
