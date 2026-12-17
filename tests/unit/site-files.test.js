// R11.50 to R11.52: site files. Pure normalisation, the HTTP exchange against a local server, the readers,
// the report wiring and the query. No browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeSiteFile, compareLines, robotsBlocksAll } from '../../src/site-files/normalize.js';
import { fetchSiteFile, captureSiteFiles, SITE_FILES } from '../../src/site-files/fetch.js';
import { readSiteFilesEntry, validateSiteFilesComparison } from '../../src/site-files/schema.js';
import { splitSiteFiles, runSiteFiles } from '../../src/site-files/capture.js';
import { cleanText } from '../../src/site-files/text.js';
import { parseCommand } from '../../src/cli/run.js';

const robots = SITE_FILES.find(file => file.name === 'robots');

test('robots.txt lines are normalised before the comparison (R11.51)', () => {
	const text = '# comment\r\nUser-Agent: *  \r\n\r\nDISALLOW: /admin\rSitemap: https://a.example/sitemap.xml\n  # indented comment\nSitemap: https://other.example/s.xml\nnot a directive \u0007‮\n';
	assert.deepEqual(normalizeSiteFile(text, { name: 'robots', origin: 'https://a.example' }),
		['user-agent: *', 'disallow: /admin', 'sitemap: <own>/sitemap.xml', 'sitemap: https://other.example/s.xml', 'not a directive']);
	// Two origins with the same Sitemap path compare as equal.
	assert.deepEqual(normalizeSiteFile('Sitemap: http://127.0.0.1:9/s.xml', { name: 'robots', origin: 'http://127.0.0.1:9' }), normalizeSiteFile('sitemap: https://b.example/s.xml', { name: 'robots', origin: 'https://b.example' }));
	// llms.txt keeps comments and the case of each line.
	assert.deepEqual(normalizeSiteFile('# Title\n\nSitemap: https://a.example/x  \n', { name: 'llms', origin: 'https://a.example' }), ['# Title', 'Sitemap: https://a.example/x']);
	assert.equal(normalizeSiteFile('x'.repeat(5000), { name: 'llms', origin: 'https://a.example' })[0].length, 2000);
});

test('the line comparison counts lines on one side and sees a new order', () => {
	assert.deepEqual(compareLines(['a', 'b', 'b'], ['b', 'c']), { changed: true, onlyInA: ['a', 'b'], onlyInB: ['c'] });
	assert.deepEqual(compareLines(['a', 'b'], ['a', 'b']), { changed: false, onlyInA: [], onlyInB: [] });
	assert.deepEqual(compareLines(['a', 'b'], ['b', 'a']), { changed: true, onlyInA: [], onlyInB: [], reordered: true });
});

test('robots-blocks-all needs Disallow: / in a group of User-agent: * (R11.51)', () => {
	const lines = text => normalizeSiteFile(text, { name: 'robots', origin: 'https://a.example' });
	assert.equal(robotsBlocksAll(lines('User-agent: *\nDisallow: /')), true);
	assert.equal(robotsBlocksAll(lines('User-agent: Googlebot\nUser-agent: *\nDisallow: /\n')), true);
	assert.equal(robotsBlocksAll(lines('User-agent: *\nDisallow: /admin\nDisallow:')), false);
	assert.equal(robotsBlocksAll(lines('User-agent: *\nAllow: /\nUser-agent: bad\nDisallow: /')), false, 'a new group starts after the rules');
	assert.equal(robotsBlocksAll(lines('Disallow: /')), false);
	assert.equal(robotsBlocksAll(lines('  User-agent: *\n  Disallow: / # everything')), true, 'leading spaces and an inline comment');
	assert.deepEqual(lines('  DISALLOW: /x'), ['disallow: /x']);
});

test('the text rule removes control and format characters and keeps the bound', () => {
	assert.equal(cleanText('a\tb\u0000c​d⁦', 200), 'a bcd');
	assert.equal(cleanText('ab😀', 3), 'ab', 'no half of a surrogate pair');
});

async function server(handler) {
	const s = createServer(handler);
	await new Promise(resolve => s.listen(0, '127.0.0.1', resolve));
	return { origin: `http://127.0.0.1:${s.address().port}`, close: () => new Promise(resolve => { s.closeAllConnections?.(); s.close(resolve); }) };
}

test('one GET for each file, with the request policy of the capture (R11.50)', async () => {
	const seen = [];
	let routes = {};
	const site = await server((request, response) => {
		seen.push({ method: request.method, url: request.url, agent: request.headers['user-agent'] ?? null });
		const route = routes[request.url] ?? { status: 404 };
		if (route.wait) return;
		if (route.drip) { response.writeHead(200, { 'content-type': 'text/plain' }); const timer = setInterval(() => response.write('x'), 20); response.on('close', () => clearInterval(timer)); return; }
		response.writeHead(route.status, route.headers ?? { 'content-type': 'text/plain; charset=utf-8­' });
		response.end(route.body ?? '');
	});
	try {
		const fetch = (file, options = {}) => fetchSiteFile(file, { origin: site.origin, ...options });
		routes = { '/robots.txt': { status: 200, body: 'User-agent: *\n' } };
		const found = await fetch(robots);
		assert.deepEqual(found.record, { state: 'found', statusCode: 200, contentType: 'text/plain; charset=utf-8' }, 'the content type follows the text rule');
		assert.equal(found.body.toString(), 'User-agent: *\n');
		assert.equal(seen.at(-1).method, 'GET');
		for (const status of [404, 410]) { routes = { '/robots.txt': { status } }; assert.equal((await fetch(robots)).record.state, 'absent'); }
		for (const status of [403, 429, 500]) { routes = { '/robots.txt': { status } }; const out = await fetch(robots, { remote: true }); assert.deepEqual([out.record.state, out.record.reason, out.edge], ['failed', `HTTP ${status}`, undefined], 'a 403 or 429 does not stop the run'); }
		// Redirects inside the own origin are followed, at most 5.
		routes = { '/robots.txt': { status: 301, headers: { location: '/r1' } }, '/r1': { status: 302, headers: { location: `${site.origin}/r2` } }, '/r2': { status: 200, body: 'ok' } };
		assert.equal((await fetch(robots)).record.state, 'found');
		routes = Object.fromEntries([['/robots.txt', { status: 307, headers: { location: '/h1' } }], ...[1, 2, 3, 4, 5, 6].map(n => [`/h${n}`, { status: 307, headers: { location: `/h${n + 1}` } }])]);
		assert.deepEqual((await fetch(robots)).record, { state: 'failed', statusCode: 307, reason: 'too many redirects' });
		const before = seen.length;
		routes = { '/robots.txt': { status: 301, headers: { location: 'https://elsewhere.example/robots.txt?token=1' } } };
		assert.deepEqual((await fetch(robots)).record, { state: 'redirected', statusCode: 301, origin: 'https://elsewhere.example' });
		assert.equal(seen.length, before + 1, 'a redirect that leaves the origin is not followed');
		routes = { '/robots.txt': { status: 302, headers: { location: `http://user:secret@${site.origin.slice(7)}/x` } } };
		assert.deepEqual((await fetch(robots)).record, { state: 'failed', statusCode: 302, reason: 'redirect with credentials' });
		assert.equal(seen.length, before + 2, 'a redirect with credentials is not followed');
		// The body read stops after 512 KiB.
		routes = { '/robots.txt': { status: 200, body: 'x'.repeat(600 * 1024) } };
		const big = await fetch(robots);
		assert.equal(big.body.length, 512 * 1024); assert.equal(big.truncated, true);
		// The time limit covers the whole exchange.
		routes = { '/robots.txt': { status: 200, wait: true } };
		assert.deepEqual((await fetch(robots, { timeoutMs: 100 })).record, { state: 'failed', reason: 'timeout' });
		// The limit also covers a body that drips after the headers.
		routes = { '/robots.txt': { status: 200, drip: true } };
		assert.deepEqual((await fetch(robots, { timeoutMs: 200 })).record, { state: 'failed', reason: 'timeout' });
		// R3.6: `cf-mitigated` stops a remote side. A local side never stops.
		routes = { '/robots.txt': { status: 403, headers: { 'cf-mitigated': 'challenge' } } };
		assert.equal((await fetch(robots, { remote: true })).edge, 'cf-mitigated: challenge');
		assert.equal((await fetch(robots)).edge, undefined);
		// The User-Agent of a remote side (R3.4). A local side sends none of its own.
		routes = { '/robots.txt': { status: 404 } };
		await fetch(robots, { remote: true, userAgent: 'example-agent/1.0' });
		assert.equal(seen.at(-1).agent, 'example-agent/1.0');
		await fetch(robots);
		assert.equal(seen.at(-1).agent, null);
	} finally { await site.close(); }
});

test('the certificate rule follows the side: a local side ignores errors, a remote side verifies', async () => {
	const options = [];
	const send = (url, opts, callback) => {
		options.push(opts.rejectUnauthorized);
		const req = new EventEmitter();
		req.end = () => { const res = new EventEmitter(); res.statusCode = 404; res.headers = {}; res.destroy = () => {}; callback(res); };
		return req;
	};
	await fetchSiteFile(robots, { origin: 'https://local.example', send });
	await fetchSiteFile(robots, { origin: 'https://remote.example', remote: true, send });
	assert.deepEqual(options, [false, true]);
});

test('captureSiteFiles stores the bodies and stops after an edge stop (R11.50, R3.6)', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'site-files-'));
	const site = await server((request, response) => {
		if (request.url === '/robots.txt') { response.writeHead(200, { 'content-type': 'text/plain', 'cf-mitigated': 'challenge' }); response.end('x'); return; }
		response.writeHead(200); response.end('# llms');
	});
	try {
		const local = await captureSiteFiles({ runDir: dir, side: { origin: site.origin } });
		assert.equal(local.edge, null);
		assert.equal(local.entry.files.robots.path, 'site-files/robots.txt');
		assert.equal(await readFile(join(dir, 'site-files/llms.txt'), 'utf8'), '# llms');
		assert.equal(readSiteFilesEntry(local.entry), local.entry);
		const remote = await captureSiteFiles({ runDir: dir, side: { origin: site.origin, remote: true } });
		assert.equal(remote.edge, 'cf-mitigated: challenge');
		assert.deepEqual(remote.entry.files.llms, { state: 'failed', reason: 'RUN_STOPPED' });
		const run = { tools: [] };
		let writes = 0;
		assert.equal(await runSiteFiles({ selected: true, run, runDir: dir, side: { origin: site.origin, remote: true }, write: async () => { writes++; } }), true);
		assert.equal(run.siteFiles.stop.code, 'REMOTE_EDGE_STOP');
		assert.equal(readSiteFilesEntry(run.siteFiles), run.siteFiles);
		assert.deepEqual(run.tools.map(tool => tool.artifact), ['site-files']);
		assert.equal(writes, 1);
		assert.equal(await runSiteFiles({ selected: false, run: {}, runDir: dir }), false, 'not selected: no request');
	} finally { await site.close(); await rm(dir, { recursive: true, force: true }); }
});

test('site-files is an artifact of the run: the cells and the capture settings do not see it', () => {
	const config = { artifacts: ['screenshot', 'site-files'], sides: {} };
	assert.deepEqual(splitSiteFiles(config), { config: { artifacts: ['screenshot'], sides: {} }, selected: true });
	assert.equal(splitSiteFiles({ artifacts: ['screenshot'] }).selected, false);
	assert.throws(() => splitSiteFiles({ artifacts: ['site-files'] }), /at least one other artifact/);
});

const hash = `sha256:${'c'.repeat(64)}`;
const stored = (files, extra = {}) => ({ tool: 'test-kit-site-files', version: '1', settingsHash: hash, files, ...extra });
const found = (name, body) => ({ state: 'found', statusCode: 200, contentType: 'text/plain', bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex'), path: `site-files/${name}.txt` });

test('the run.json reader accepts site files only within their bounds', () => {
	const good = stored({ robots: found('robots', 'x'), llms: { state: 'absent', statusCode: 404, contentType: null } });
	assert.equal(readSiteFilesEntry(good), good);
	for (const bad of [null, [], stored({ robots: found('robots', 'x') }), stored({ robots: { ...found('robots', 'x'), path: '../x' }, llms: { state: 'absent' } }),
		stored({ robots: { ...found('robots', 'x'), path: 'site-files/llms.txt' }, llms: { state: 'absent' } }), stored({ robots: { state: 'found' }, llms: { state: 'absent' } }),
		stored({ robots: { state: 'redirected' }, llms: { state: 'absent' } }), stored({ robots: { state: 'absent', contentType: 'a\u0000' }, llms: { state: 'absent' } }),
		stored({ robots: { state: 'absent', statusCode: 99 }, llms: { state: 'absent' } }), stored({ robots: { state: 'absent', extra: 1 }, llms: { state: 'absent' } }),
		stored({ robots: { ...found('robots', 'x'), bytes: 600 * 1024 }, llms: { state: 'absent' } }), { ...good, settingsHash: 'x' }, { ...good, stop: { code: 'OTHER', message: 'x' } }])
		assert.equal(readSiteFilesEntry(bad), null, JSON.stringify(bad));
	assert.throws(() => validateSiteFilesComparison({ state: 'complete', changed: true, files: { robots: { a: null, b: null, changed: true, onlyInA: ['\u0000'], onlyInB: [], omittedA: 0, omittedB: 0 } } }), /lines/);
	assert.throws(() => validateSiteFilesComparison({ state: 'complete', changed: false, files: { other: { a: null, b: null, changed: false } } }), /Invalid/);
});

test('query --artifact site-files takes no target and no viewport (R11.52)', () => {
	assert.equal(parseCommand(['query', 'report.json', '--artifact', 'site-files']).options.artifact, 'site-files');
	assert.throws(() => parseCommand(['query', 'report.json', '--artifact', 'site-files', '--target', 'home']), /only --max-lines/);
	assert.throws(() => parseCommand(['query', 'report.json', '--artifact', 'site-files', '--viewport', 'desktop']), /only --max-lines/);
	assert.throws(() => parseCommand(['query', 'report.json', '--artifact', 'robots']), /requires --target/);
	assert.ok(parseCommand(['capture', '--side', 'local', '--artifacts', 'screenshot,site-files']));
});

// compareRuns loads pngjs and pixelmatch. The plain unit job installs no dependency, so it skips this test.
const tools = await Promise.all([import('pngjs'), import('../../src/compare/runs.js'), import('../../src/config/index.js'), import('../../src/config/settings.js'), import('../../src/query/site-files.js'), import('../../src/query/summary.js'), import('../../src/report/model.js')]).catch(() => null);
test('compareRuns puts the site files on the project entry; query and summary read them (R11.51, R11.52)', { skip: !tools && 'pngjs or pixelmatch is not installed' }, async () => {
	const [{ PNG }, { compareRuns }, { normalizeConfig, settingsHash }, { screenshotScope, settleRecipe }, { querySiteFiles }, { summarizeReport }, { validateReport }] = tools;
	const dir = await mkdtemp(join(tmpdir(), 'site-files-report-'));
	const RUN_A = '2026-12-01T10-00-00-000Z-1-aaaaaa1', RUN_B = '2026-12-01T11-00-00-000Z-1-bbbbbb1';
	try {
		const config = normalizeConfig({ schemaVersion: 1, sides: { a: { origin: 'http://127.0.0.1:8080' }, b: { origin: 'http://127.0.0.1:8081' } },
			targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 20, height: 10 }], runsRoot: 'runs' });
		const png = () => { const image = new PNG({ width: 20, height: 10 }); image.data.fill(255); return PNG.sync.write(image); };
		const fake = async (id, side, files) => {
			const runDir = join(dir, 'runs', id);
			await mkdir(join(runDir, 'screenshots', 'home'), { recursive: true });
			await mkdir(join(runDir, 'site-files'), { recursive: true });
			await writeFile(join(runDir, 'screenshots/home/desktop.png'), png());
			const records = {};
			for (const [name, value] of Object.entries(files ?? {})) {
				if (typeof value === 'string') { await writeFile(join(runDir, `site-files/${name}.txt`), value); records[name] = found(name, value); } else records[name] = value;
			}
			const capture = { targetId: 'home', viewportId: 'desktop', settleHash: settingsHash(settleRecipe(config, side, config.targets[0])), scopeHash: settingsHash(screenshotScope(config.targets[0], side)),
				state: 'captured', path: 'screenshots/home/desktop.png', statusCode: 200, finalPath: '/', width: 20, height: 10, deviceScaleFactor: 1, artifacts: {} };
			await writeFile(join(runDir, 'run.json'), JSON.stringify({ schemaVersion: 2, id, side, label: id, at: '2026-12-01T10:00:00.000Z', state: 'complete', settings: config,
				settingsHash: `sha256:${'e'.repeat(64)}`, captureSettings: {}, tools: [{ name: 'playwright', version: '1.0.0', settingsHash: `sha256:${'a'.repeat(64)}` }], captures: [capture],
				...(files ? { siteFiles: stored(records) } : {}) }));
		};
		const diff = async () => { await rm(join(dir, 'out'), { recursive: true, force: true }); return compareRuns({ runsRoot: join(dir, 'runs'), runA: RUN_A, runB: RUN_B, outputDir: join(dir, 'out') }); };
		const projectArtifact = report => report.entries.find(entry => entry.id === '@project').artifacts['site-files'];
		// Neither run stored site files: no project entry, the report stays as before (R5.1).
		await fake(RUN_A, 'a'); await fake(RUN_B, 'b');
		assert.equal((await diff()).report.entries.some(entry => entry.id === '@project'), false);

		await fake(RUN_A, 'a', { robots: '# a\nUser-agent: *\nDisallow: /admin\nSitemap: http://127.0.0.1:8080/s.xml\n', llms: { state: 'absent', statusCode: 404, contentType: null } });
		await fake(RUN_B, 'b', { robots: 'user-agent: *\nDisallow: /\nSitemap: http://127.0.0.1:8081/s.xml\n', llms: '# Example site\n' });
		const { report, reportPath } = await diff();
		assert.deepEqual(validateReport(report), []);
		const project = report.entries.find(entry => entry.id === '@project');
		assert.equal(project.kind, 'project');
		assert.equal(projectArtifact(report).state, 'complete');
		assert.deepEqual(projectArtifact(report).files, { changed: 2, absent: 1 });
		const byId = Object.fromEntries(report.findings.filter(finding => finding.artifact === 'site-files').map(finding => [finding.id, finding]));
		assert.deepEqual(Object.keys(byId).sort(), ['robots-blocks-all-b', 'site-files-llms', 'site-files-robots']);
		assert.deepEqual(byId['site-files-robots'].evidence.onlyInA, ['disallow: /admin']);
		assert.deepEqual(byId['site-files-robots'].evidence.onlyInB, ['disallow: /'], 'the own origin in Sitemap compares as <own>');
		assert.equal(byId['site-files-llms'].message, 'llms.txt: absent in run A, found in run B.');
		assert.equal(byId['robots-blocks-all-b'].runId, RUN_B);
		assert.equal(byId['robots-blocks-all-b'].severity, 'warning');
		assert.match(byId['robots-blocks-all-b'].evidenceFingerprint, /^sha256:[a-f0-9]{64}$/, 'R9.8: the allowlist can explain it');
		assert.equal(byId['site-files-robots'].viewportId, undefined);
		const answer = await querySiteFiles(reportPath, { maxLines: 40 });
		assert.equal(answer.state, 'complete');
		assert.deepEqual(answer.files.map(file => [file.file, file.a.state, file.b.state, file.changed]), [['robots.txt', 'found', 'found', true], ['llms.txt', 'absent', 'found', true]]);
		assert.deepEqual(answer.files[0].blocksAll, { a: false, b: true });
		const cut = await querySiteFiles(reportPath, { maxLines: 1 });
		assert.deepEqual([cut.files[0].onlyInA, cut.files[0].onlyInB, cut.files[0].onlyInBOmitted], [['disallow: /admin'], [], 1]);
		assert.deepEqual(summarizeReport(JSON.parse(await readFile(reportPath, 'utf8'))).siteFiles, { changed: 2, absent: 1 });
		const sidecar = JSON.parse(await readFile(join(dir, 'out', 'runs', RUN_A, 'site-files.json'), 'utf8'));
		assert.equal(JSON.stringify(sidecar.files).includes('"sha256"') || JSON.stringify(sidecar.files).includes('"path"'), false, 'the served copy holds no body path or hash');

		// A failed file makes the artifact and the project entry not complete (R8.7).
		await fake(RUN_B, 'b', { robots: { state: 'failed', reason: 'timeout' }, llms: '# Example site\n' });
		const failed = (await diff()).report;
		assert.equal(projectArtifact(failed).state, 'failed');
		assert.match(projectArtifact(failed).diagnostic, /robots\.txt of run B failed: timeout/);
		assert.equal(summarizeReport(failed).verdict, 'incomplete');
		// A stored body that differs from its hash is not compared.
		await fake(RUN_B, 'b', { robots: 'User-agent: *\n', llms: '# Example site\n' });
		await writeFile(join(dir, 'runs', RUN_B, 'site-files/robots.txt'), 'User-agent: x\n');
		assert.equal(projectArtifact((await diff()).report).state, 'failed');
		// One run without site files: the artifact is missing.
		await fake(RUN_B, 'b');
		assert.equal(projectArtifact((await diff()).report).state, 'missing');
		// Equal files after normalisation: no finding, and the summary counts the absent file only.
		await fake(RUN_B, 'b', { robots: 'User-agent: *\nDisallow: /admin\nSitemap: http://127.0.0.1:8081/s.xml\n', llms: { state: 'absent', statusCode: 410, contentType: null } });
		const same = (await diff()).report;
		assert.equal(same.findings.filter(finding => finding.artifact === 'site-files').length, 0);
		assert.deepEqual(summarizeReport(same).siteFiles, { changed: 0, absent: 1 });
		// Both files redirected to another origin: a redirected file compares as its state, so another target origin is no change (R11.50).
		await fake(RUN_A, 'a', { robots: { state: 'redirected', statusCode: 301, origin: 'https://a.example' }, llms: { state: 'absent', statusCode: 404, contentType: null } });
		await fake(RUN_B, 'b', { robots: { state: 'redirected', statusCode: 302, origin: 'https://b.example' }, llms: { state: 'absent', statusCode: 404, contentType: null } });
		const redirected = (await diff()).report;
		assert.equal(projectArtifact(redirected).state, 'complete');
		assert.equal(redirected.findings.filter(finding => finding.artifact === 'site-files').length, 0);
		assert.equal(summarizeReport(same).verdict, 'match');
		// R9.12: both sides block all crawlers on purpose. One allowlist entry with the fingerprint explains both warnings.
		await fake(RUN_A, 'a', { robots: 'User-agent: *\nDisallow: /\n', llms: '# x\n' });
		await fake(RUN_B, 'b', { robots: 'User-agent: *\nDisallow: /\n', llms: '# x\n' });
		const blocked = (await diff()).report;
		const warnings = blocked.findings.filter(finding => finding.checkId === 'robots-blocks-all');
		assert.equal(warnings.length, 2);
		assert.equal(warnings[0].evidenceFingerprint, warnings[1].evidenceFingerprint, 'the same file gives the same fingerprint in both runs');
		assert.equal(summarizeReport(blocked).verdict, 'unexplained');
		await rm(join(dir, 'out'), { recursive: true, force: true });
		const allowed = (await compareRuns({ runsRoot: join(dir, 'runs'), runA: RUN_A, runB: RUN_B, outputDir: join(dir, 'out'), now: new Date('2026-12-16T00:00:00Z'),
			allowlistEntries: [{ checkId: 'robots-blocks-all', targetId: '@project', fingerprint: warnings[0].evidenceFingerprint, reason: 'Staging blocks crawlers on purpose.', owner: 'example-team', expires: '2027-06-01' }] })).report;
		assert.equal(summarizeReport(allowed).verdict, 'explained');
	} finally { await rm(dir, { recursive: true, force: true }); }
});
