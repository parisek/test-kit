// Browser check of the viewer build (R10.20, R10.22, R10.28, #574).
// Serves the committed viewer/ with the CSP of `serve`
// (src/server/serve.js) and fails on any CSP violation, on horizontal page scroll at 390 px and 1440 px,
// and when the reka-ui tooltip or the theme toggle does not work.
import { lineWindow } from '../../src/artifacts/diff.js';
import { compareBehavior } from '../../src/behavior/compare.js';
import { compareContentSnapshots } from '../../src/content/compare.js';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { liveScript } from '../../src/server/live-rules.js';
import { METRICS, comparePerformance, performanceSettings, summarizeSamples } from '../../src/perf/model.js';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const serveSource = await readFile(new URL('../../src/server/serve.js', import.meta.url), 'utf8');
assert.ok(serveSource.includes(CSP), 'the CSP of this check must equal the CSP of src/server/serve.js');

const root = fileURLToPath(new URL('../../viewer/', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
// /store/ serves the same build next to an index.json of example-site (R10.23, R10.25); / has no data.
const summary = { unexplained: 1, explained: 0, match: 1, oracle: 0, unclassified: 0, incomplete: 0 };
const INDEX = JSON.stringify({
	schemaVersion: 1,
	reports: Array.from({ length: 12 }, (_, i) => ({
		id: `rep${12 - i}`, path: `reports/rep${12 - i}/report.json`, createdAt: `2026-12-${String(16 - i).padStart(2, '0')}T10:00:00.000Z`,
		kind: i === 11 ? `kind-${'k'.repeat(400)}` : 'update', targets: 2, viewports: 1, summary, preview: { targetId: 'hero', viewportId: 'mobile', ratio: 2.5, src: 'diffs/hero.png', focus: { x: 50, y: 20 } }, title: `example-site: <img src=x onerror=alert(1)> a very long title without spaces ${'x'.repeat(80)}`,
	})),
	runs: [{ id: 'run13', createdAt: '2026-12-17T10:00:00.000Z', path: 'runs/run13/run.json', progress: 'runs/run13/progress.json' }],
});
// R10.24: a running run of `after` with a long cell, written fresh at each read so it never reads as stalled.
const progressFile = () => {
	const now = new Date().toISOString();
	return JSON.stringify({
		schemaVersion: 1, runId: 'run13', command: 'after', side: 'local', state: 'running', startedAt: now, updatedAt: now,
		cells: { total: 8, done: 5, failed: 1 }, current: { targetId: `t${'x'.repeat(63)}`, viewportId: 'mobile', step: 'screenshot', stepStartedAt: now },
		estimate: { remainingMs: 95000, basis: 'previous-run' },
	});
};
// R10.30: the report of rep12 is the version 4 fixture of example-site; every PNG of its folder is the 1 x 1 PNG.
// R10.31: home/desktop records two equal sizes and two changed areas, so Slider, Blink and the marks can draw.
const REPORT = (() => {
	const report = JSON.parse(readFileSync(new URL('../fixtures/reports/v4.json', import.meta.url), 'utf8'));
	Object.assign(report.entries[0].viewports[0].artifacts.screenshot.diff, {
		size: { a: { width: 1440, height: 3000 }, b: { width: 1440, height: 3000 } },
		regions: [{ x: 100, y: 200, width: 400, height: 120, pixels: 9000 }, { x: 0, y: 2800, width: 1440, height: 200, pixels: 40000 }],
	});
	return JSON.stringify(report);
})();
// R10.60, R10.63: /atlas/ is a store whose report ids have the form of a capture run ID, so the Tests atlas reads
// its history: the newest report is not available (path null), the next two are the v4 fixture.
const ATLAS_IDS = ['2026-12-18T10-00-03-000Z-1-abcdef0', '2026-12-18T10-00-02-000Z-1-abcdef0', '2026-12-18T10-00-01-000Z-1-abcdef0'];
const ATLAS_INDEX = JSON.stringify({
	schemaVersion: 1,
	reports: ATLAS_IDS.map((id, i) => ({ id, path: i === 0 ? null : `reports/${id}/report.json`, createdAt: `2026-12-18T10:00:0${3 - i}.000Z`, kind: 'update', targets: 1, viewports: 1, summary: null })),
	runs: [],
});
// R10.64: the atlas store holds one component target too, a copy of the home entry, so Component has a target and a strip.
const SETTINGS = `sha256:${'a'.repeat(64)}`;
const ATLAS_REPORT = (() => {
	const report = JSON.parse(REPORT);
	const home = report.entries.find((entry) => entry.id === 'home');
	report.entries.unshift({ ...structuredClone(home), id: 'card', kind: 'component', title: 'Card' });
	// R10.80 to R10.85: the page has contrast and a pair of two environments for speed, so both scales draw.
	const provenance = (src) => ({ src, tool: 'test-kit', version: '1.0.0', settingsHash: SETTINGS });
	const cell = home.viewports[0];
	cell.artifacts.a11y = { state: 'complete', evidence: provenance('runs/b/a11y/home.json'), result: { violations: true, checks: 1 } };
	cell.artifacts.lighthouse = { state: 'incompatible', a: provenance('runs/a/lh.json'), b: provenance('runs/b/lh.json'), diff: { ...provenance('diff/lh.json'), changed: false } };
	return JSON.stringify(report);
})();
const ENDED = (() => {
	const pair = JSON.parse(REPORT).pair;
	const at = '2026-12-19T10:00:00.000Z';
	const report = JSON.parse(REPORT.replaceAll(`"${pair.bRunId}"`, '"run14"'));
	// R10.8: a title without a place to break never makes the page scroll at 390 px.
	const long = 'example-site-'.repeat(12).replaceAll('-', '_');
	return {
		'index.json': JSON.stringify({ schemaVersion: 1, reports: [{ id: 'rep14', path: 'reports/rep14/report.json', createdAt: '2026-12-19T10:05:00.000Z', kind: 'update', targets: 1, viewports: 1, summary: null }], runs: [{ id: 'run14', createdAt: at, path: 'runs/run14/run.json', progress: 'runs/run14/progress.json' }] }),
		'runs/run14/progress.json': JSON.stringify({ ...JSON.parse(progressFile()), runId: 'run14', state: 'complete', startedAt: at, updatedAt: '2026-12-19T10:04:00.000Z', current: null, cells: { total: 8, done: 8, failed: 0 } }),
		'reports/rep14/report.json': JSON.stringify({ ...report, meta: { ...report.meta, title: long }, runs: report.runs.map((run) => ({ ...run, settings: { sides: { [run.side]: { settle: { waitMs: 500, disableMotion: true, masks: [`.${long}`, '.map'] } } }, targets: [{ id: 'home', settle: { hide: [] } }] } })), entries: report.entries.map((entry) => ({ ...entry, title: long, viewports: entry.viewports.map((row) => ({ ...row, warnings: { a: [], b: [{ code: 'LAZY_IMAGES_NOT_SWEPT', count: 2 }, { code: 'W'.repeat(64), count: 1 }] } })) })),
			causes: [{ id: 'cause', title: long, known: false }], findings: report.findings.map((finding) => ({ ...finding, causeId: 'cause' })) }),
	};
})();
// R10.70: /live/ serves the build with a live.json of two side servers, as `serve --live` does. Each side page sends
// the messages of the real scroll script (R10.18 item 6), so no side reads as not answering.
const sidePage = (name) => `<!doctype html><title>${name}</title><body style="margin:0"><div style="height:3000px">${name}</div><script>${liveScript(`http://127.0.0.1:${server.address().port}`)}</script>`;
// The third side has an id of 150 characters: it must wrap, not scroll the page (R10.22).
// The side `quiet` sends no ready message: after 10 s the page shows "Side did not answer" (R10.74).
const sides = await Promise.all(['local', 'production', `s${'x'.repeat(149)}`, 'quiet'].map(async (name) => {
	const side = createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(name === 'quiet' ? '<!doctype html><title>quiet</title><p>quiet</p>' : sidePage(name)); });
	await new Promise((ok) => side.listen(0, '127.0.0.1', ok));
	return { name, server: side, origin: `http://127.0.0.1:${side.address().port}` };
}));
const LIVE = JSON.stringify({
	sides: sides.map(({ name, origin }) => ({ id: name, origin })),
	targets: [{ id: 'home', paths: { local: '/', production: '/start', [sides[2].name]: '/', quiet: '/' } }],
	viewports: [{ id: 'desktop', width: 1440, height: 900 }, { id: 'mobile', width: 390, height: 844 }],
});
const LIVE_CSP = `${CSP}; frame-src ${sides.map(({ origin }) => origin).join(' ')}`;
const ATLAS_SIDECARS = (() => {
	const node = (result, ratio, selector) => ({ result, selector, ratio, expected: 4.5, foreground: '#777777', background: '#ffffff', fontSizePx: 16, fontWeight: 'normal' });
	const side = (value) => ({ state: 'captured', settingsHash: SETTINGS, version: '13', browserVersion: '145', metrics: summarizeSamples([value, value * 1.5, value * 2].map((lcp) => Object.fromEntries(Object.keys(METRICS).map((key) => [key, key === 'lcp_ms' ? lcp : 0.1]))), 3) });
	const a = side(1200), b = side(2400), settings = performanceSettings();
	const speed = { ...comparePerformance(a, b, { environmentA: 'local', environmentB: 'production', budgets: { lcp_ms: 2500 } }), budgets: { lcp_ms: 2500 },
		a: { settings, metrics: a.metrics, suspect: false }, b: { settings, metrics: b.metrics, suspect: false },
		facts: { a: null, b: { weight: { median: 2048000, min: 1948000, max: 2148000, samples: 3 }, lcpElement: { selector: `main > ${'x'.repeat(200)}`, label: 'Hero', samples: 3, agree: true } } } };
	return {
		'runs/b/a11y/home.json': JSON.stringify({ status: 'complete', contrast: { version: 1, omitted: 3, nodes: [node('violation', 2.1, `.${'y'.repeat(250)}`), node('incomplete', null, '.z')] } }),
		'diff/lh.json': JSON.stringify(speed),
	};
})();
// R10.30, R10.32: /detail/ holds an adjacent report with a comparison file for each of Content, HTTP, Speed, HTML,
// Behavior and Design (R10.35).
const DETAIL = (() => {
	const report = JSON.parse(REPORT);
	const cell = report.entries[0].viewports[0];
	const index = (kind) => ({ state: 'complete', a: { src: `runs/a/${kind}.${kind === 'html' ? 'txt' : 'json'}`, tool: 'test-kit', version: '1', settingsHash: SETTINGS }, b: { src: `runs/b/${kind}.${kind === 'html' ? 'txt' : 'json'}`, tool: 'test-kit', version: '1', settingsHash: SETTINGS }, diff: { src: `diff/${kind}.json`, tool: 'test-kit', version: '1', settingsHash: SETTINGS, changed: true } });
	const long = 'x'.repeat(400);
	const page = (text) => ({ schemaVersion: 1, extractorVersion: '1.1.0', source: 'settled-dom', title: 'Example site', lang: 'en', text, headings: [{ level: 2, text: 'Start' }], images: [], links: [], omitted: { headings: 0, images: 0, links: 0, text: false } });
	const http = (statusCode, finalPath) => ({ statusCode, finalPath, redirects: ['/old'], assets: { requests: 40, failed: 0, httpErrors: 0 } });
	const step = (id, state, more = {}) => ({ id, title: `Menu: ${id}`, contract: 'menu', state, ms: 1240, ...more });
	const steps = compareBehavior(
		{ settingsHash: SETTINGS, version: '2', state: 'complete', steps: [step('menu-1', 'complete', { result: { open: true } }), step('menu-2', 'complete', { result: { open: true } })] },
		{ settingsHash: SETTINGS, version: '2', state: 'failed', steps: [step('menu-1', 'failed', { error: `TimeoutError: ${long}`, failure: { cause: 'intercepted', covering: '<div class="cookie-bar">' }, evidence: { screenshot: 'runs/b/menu-1.png' } }), step('menu-2', 'complete', { result: { open: true } })] },
	);
	for (const kind of ['content', 'status', 'lighthouse', 'html', 'behavior', 'layout']) cell.artifacts[kind] = index(kind);
	cell.artifacts.screenshot.diff.size = { a: { width: 800, height: 600 }, b: { width: 800, height: 900 } };
	const reference = report.runs.find((run) => run.id === report.pair.aRunId);
	reference.settings = { ...reference.settings, sides: { [reference.side]: { kind: 'design' } } };
	cell.artifacts.lighthouse.b.reports = [{ html: { src: 'runs/b/lh-1.html' }, json: { src: 'runs/b/lh-1.json' } }];
	Object.assign(cell.artifacts.behavior, { state: 'failed', diagnostic: 'Behavior evidence is missing, failed, or incompatible.' });
	return {
		'report.json': JSON.stringify(report),
		'diff/content.json': JSON.stringify(compareContentSnapshots(page('Old price'), page(`New price\n${long.slice(0, 190)}`), { checks: ['text-difference', 'heading-outline'] })),
		'diff/status.json': JSON.stringify({ changed: true, a: http(200, '/'), b: http(404, `/${long}`) }),
		'diff/lighthouse.json': ATLAS_SIDECARS['diff/lh.json'],
		'diff/html.json': JSON.stringify({ changed: true, ...lineWindow('<h1>Old</h1>', `<h1>New</h1>\n<p class="${long}">`) }),
		'diff/layout.json': JSON.stringify({ changed: true, counts: { parts: 2, match: 1, differs: 1, missing: 0, count: 0, differences: 2 }, differencesOmitted: 0, parts: [{ id: 'nav', state: 'match' }, { id: 'h'.repeat(64), state: 'differs' }], differences: [
			{ part: 'h'.repeat(64), property: 'box.width', kind: 'differs', a: 780, b: 760 }, { part: 'h'.repeat(64), property: 'type.family', kind: 'differs', a: 'Inter', b: 'F'.repeat(200), tokenA: `--${'t'.repeat(100)}` }] }),
		'diff/behavior.json': JSON.stringify({ ...steps, changed: true, traceB: 'runs/b/trace.zip' }),
	};
})();
// R10.6: /hostile/ holds an adjacent report with markup in each text that a run can bring in.
const MARKUP = '<img src=x onerror=alert(1)><script>alert(2)</script>';
const HOSTILE = (() => {
	const report = JSON.parse(REPORT);
	report.meta.title = `report ${MARKUP}`;
	for (const entry of report.entries) entry.title = `item ${MARKUP}`;
	for (const finding of report.findings) Object.assign(finding, { title: `finding ${MARKUP}`, message: `message ${MARKUP}` });
	return JSON.stringify(report);
})();
const server = createServer(async (req, res) => {
	let path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
	if (path.startsWith('/detail/')) {
		path = path.slice('/detail'.length);
		if (Object.hasOwn(DETAIL, path.slice(1))) {
			res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': CSP });
			return res.end(DETAIL[path.slice(1)]);
		}
		if (path.endsWith('.png')) path = `/store/reports/rep12${path}`;
	}
	if (path === '/hostile/report.json') {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': CSP });
		return res.end(HOSTILE);
	}
	if (path.startsWith('/hostile/')) path = path.slice('/hostile'.length);
	if (path === '/atlas/index.json') {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': CSP });
		return res.end(ATLAS_INDEX);
	}
	if (ATLAS_IDS.slice(1).some((id) => path === `/atlas/reports/${id}/report.json`)) {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': CSP });
		return res.end(ATLAS_REPORT);
	}
	const sidecar = Object.keys(ATLAS_SIDECARS).find((name) => path === `/atlas/reports/${ATLAS_IDS[1]}/${name}`);
	if (sidecar) {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': CSP });
		return res.end(ATLAS_SIDECARS[sidecar]);
	}
	if (path.startsWith('/atlas/')) path = path.slice('/atlas'.length);
	// R10.24: /ended/ is a store with one ended run and its report.
	if (path === '/ended/index.json' || path === '/ended/runs/run14/progress.json' || path === '/ended/reports/rep14/report.json') {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': CSP });
		return res.end(ENDED[path.slice('/ended/'.length)]);
	}
	if (path.startsWith('/ended/')) path = path.slice('/ended'.length);
	// R10.72, R10.73: the Live store holds the atlas index and reports, so the page has a comparison report.
	if (path === '/live/index.json') {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': LIVE_CSP });
		return res.end(ATLAS_INDEX);
	}
	if (ATLAS_IDS.slice(1).some((id) => path === `/live/reports/${id}/report.json`)) {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': LIVE_CSP });
		return res.end(ATLAS_REPORT);
	}
	if (path === '/live/live.json') {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': LIVE_CSP });
		return res.end(LIVE);
	}
	const live = path.startsWith('/live/');
	if (live) path = path.slice('/live'.length);
	if (path === '/store/index.json') {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': CSP });
		return res.end(INDEX);
	}
	if (path === '/store/reports/rep12/report.json') {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': CSP });
		return res.end(REPORT);
	}
	// A 1 x 1 PNG for every thumbnail (R10.25) and every screenshot of rep12 (R10.31).
	if (/^\/store\/reports\/rep\d+\/diffs\/hero\.png$/.test(path) || /^\/store\/reports\/rep12\/[A-Za-z0-9/._-]+\.png$/.test(path) || /^\/reports\/rep14\/[A-Za-z0-9/._-]+\.png$/.test(path)) {
		res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Security-Policy': CSP });
		return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
	}
	if (path === '/store/runs/run13/progress.json') {
		res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Security-Policy': CSP });
		return res.end(progressFile());
	}
	if (path.startsWith('/store/')) path = path.slice('/store'.length);
	const file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
	if (!file.startsWith(root)) { res.writeHead(400); return res.end(); }
	try {
		const body = await readFile(file);
		res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': live ? LIVE_CSP : CSP });
		res.end(body);
	} catch {
		res.writeHead(404); res.end();
	}
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
// The report with a cause or an allowlist entry for each finding. Its places have nothing to decide, so they open Evidence (R10.94).
const explained = (page, pattern) => page.route(pattern, async (route) => {
	const report = await (await route.fetch()).json();
	report.causes = [{ id: 'known', title: 'Known', known: true }];
	report.allowlist = [];
	for (const finding of report.findings) {
		if (report.checks?.[finding.checkId]?.basis !== 'absolute') { finding.causeId = 'known'; continue; }
		finding.evidenceFingerprint = `sha256:${'e'.repeat(64)}`;
		report.allowlist.push({ checkId: finding.checkId, targetId: finding.targetId, fingerprint: finding.evidenceFingerprint, reason: 'Known.', owner: 'team', status: 'active' });
	}
	await route.fulfill({ json: report });
});
try {
	// A page that is too wide widens the client width of a phone too, so each scroll check also reads the screen width.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 } });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		const errors = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.goto(url);
		await page.waitForSelector('[data-state=no-data]');
		assert.deepEqual(await page.locator('nav a').allTextContents(), ['Tests', 'Runs', 'Live']);
		await page.hover('[data-theme-toggle]');
		await page.waitForSelector('[data-tooltip]', { timeout: 5000 });
		await page.click('[data-theme-toggle]');
		assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true, `theme toggles at ${width} px`);
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll at ${width} px (R10.8), got ${scroll}`);
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation at ${width} px`);
		assert.deepEqual(errors, [], `no page error at ${width} px`);
		const nav = await page.evaluate(() => {
			const box = document.querySelector('nav').getBoundingClientRect();
			return { position: getComputedStyle(document.querySelector('nav')).position, bottom: Math.round(box.bottom), height: innerHeight };
		});
		if (width === 390) assert.deepEqual([nav.position, nav.bottom], ['fixed', nav.height], 'the navigation is a bottom bar at 390 px (R10.22)');
		else assert.notEqual(nav.position, 'fixed', 'the navigation stays in the header at 1440 px (R10.22)');
		// DESIGN.md "Kept from 1.x": the footer text shows above the bottom bar.
		await page.locator('footer').scrollIntoViewIfNeeded();
		const [footer, bar] = [await page.locator('footer').boundingBox(), await page.locator('nav').first().boundingBox()];
		assert.equal(await page.locator('footer').textContent(), 'Local evidence only');
		if (width === 390) assert.ok(footer.y + 20 <= bar.y, 'the bottom bar does not cover the footer text');
		// R10.10, R10.23: the form opens a report below the page, with the evidence of its folder.
		await page.fill('[data-source-form] input', 'gone/report.json');
		await page.click('[data-source-form] button');
		await page.waitForFunction(() => /no report/.test(document.querySelector('[data-source-message]').textContent));
		await page.fill('[data-source-form] input', 'store/reports/rep12/report.json');
		await page.press('[data-source-form] input', 'Enter');
		await page.waitForSelector('[data-screen=review]');
		await page.evaluate(() => { location.hash = '#evidence/home/desktop/screenshot'; });
		await page.waitForFunction(() => { const image = document.querySelector('[data-review-evidence] img'); return image?.complete && image.naturalWidth > 0; });
		assert.match(await page.locator('[data-review-evidence] img').first().getAttribute('src'), /\/store\/reports\/rep12\//);
		assert.deepEqual([await page.evaluate(() => window.__violations), errors], [[], []], `the opened report shows without an error at ${width} px`);
		await page.close();
	}
	// R10.28: on a coarse pointer every control has a 2.75rem (44 px) touch area: on a tablet width, and at the
	// mobile width of 390 px, where the bottom bar sits on the screen edge, and at 360 px, where the tabs wrap.
	for (const [width, height] of [[768, 1024], [390, 800], [360, 800]]) {
		const touch = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
		const tablet = await touch.newPage();
	for (const hash of ['', '#run/run13', '#r-rep12', '#r-rep12/evidence/home/desktop/screenshot', '#r-rep12/evidence/home/desktop/screenshot?mode=slider', '#r-rep12/evidence/home/desktop/screenshot?mode=blink']) {
		await tablet.goto(`${url}store/${hash}`);
		await tablet.waitForSelector(hash ? '[data-path] a' : '[data-screen=runs]');
		await tablet.waitForSelector('[data-run-chip]');
		// The visible size stays (DESIGN.md, touch size of 1.x); the hit area reaches 22 px from the centre in each direction.
		const missed = await tablet.evaluate(() => [...document.querySelectorAll('nav a, button:enabled, main a, header a')].filter((el) => el.checkVisibility()).filter((el) => {
			// elementFromPoint sees only the viewport: bring each control into it first.
			el.scrollIntoView({ block: 'center' });
			const r = el.getBoundingClientRect();
			const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
			el.__miss = [[cx, cy - 21], [cx, cy + 21], [cx - 21, cy], [cx + 21, cy]]
				.map(([x, y]) => document.elementFromPoint(x, y)).find((hit) => !el.contains(hit));
			return el.__miss !== undefined;
		}).map((el) => `${el.textContent.trim().slice(0, 30)} (covered by ${el.__miss?.tagName ?? 'nothing'}.${el.__miss?.className ?? ''})`));
		assert.deepEqual(missed, [], `every control has a 44 px hit area on a coarse pointer at ${width} px on ${hash || 'Runs'} (R10.28)`);
	}
		await touch.close();
	}
	// R10.94, R10.28: a link names an explained finding, and the same result has another one to decide. Evidence links to it.
	{
		const touch = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
		const page = await touch.newPage();
		await page.route('**/rep12/report.json', async (route) => {
			const report = await (await route.fetch()).json();
			report.causes = [{ id: 'known', title: 'Known', known: true }];
			report.findings.push({ ...report.findings[0], id: 'known-1', message: 'Known.', causeId: 'known' });
			await route.fulfill({ json: report });
		});
		await page.goto(`${url}store/#r-rep12/evidence/home/desktop/screenshot/known-1`);
		const area = await page.locator('[data-to-decide]').boundingBox();
		assert.ok(area.width >= 44 && area.height >= 44, `the link to the finding to decide has a 44 px touch area, got ${JSON.stringify(area)}`);
		await page.locator('[data-to-decide]').tap();
		await page.waitForSelector('[data-evidence-step]');
		await touch.close();
	}
	// R10.25: Runs reads index.json as text, wraps long titles and never scrolls sideways.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 } });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		await page.goto(`${url}store/`);
		await page.waitForSelector('[data-screen=runs]');
		assert.equal(await page.locator('[data-row]').count(), 12, 'Runs lists every report of index.json');
		// DESIGN.md "Comparison row": the whole row is the link, and it takes the toolbar tint on hover.
		const row = page.locator('[data-row] > a.tk-row').first();
		const tint = () => row.evaluate((node) => getComputedStyle(node).backgroundColor);
		await page.mouse.move(0, 0);
		const plain = await tint();
		await row.hover({ position: { x: 4, y: 4 } });
		assert.notEqual(await tint(), plain, 'a row of Runs shows the hover');
		await page.waitForSelector('[data-running=run13]');
		assert.match(await page.locator('[data-run-chip]').textContent(), / · 62 %$/, 'the run chip shows the share of cells done (R10.24)');
		await page.waitForSelector('[data-thumb] img.loaded');
		assert.equal(await page.locator('main img:not([data-thumb] img)').count(), 0, 'a title is text, never markup');
		assert.equal(await page.locator('[data-thumb] img').first().evaluate((img) => getComputedStyle(img).objectPosition), '50% 20%', 'a thumbnail sits at its focus under the CSP (R10.25)');
		assert.match(await page.locator('[data-trend]').textContent(), /last 8 comparable runs/);
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll on Runs at ${width} px (R10.22), got ${scroll}`);
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Runs at ${width} px`);
		await page.close();
	}
	// R10.24: Run review of a running run shows the progress block and wraps a long cell id.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 } });
		await page.goto(`${url}store/#run/run13`);
		await page.waitForSelector('[data-progress]');
		assert.match(await page.locator('[data-progress-estimate]').textContent(), /^about 1 min 35 s left, done around /);
		assert.equal(await page.locator('[data-report-wait]').textContent(), 'Results arrive when the comparison ends.');
		assert.equal(await page.locator('[data-path] a').getAttribute('href'), '#run/run13', 'the header path links the run (R10.22)');
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll on Run review at ${width} px, got ${scroll}`);
		await page.close();
	}
	// R10.30, R10.31: Evidence of one item: viewport row, tabs, both screenshots under the CSP, no sideways scroll.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 } });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		await explained(page, '**/rep12/report.json');
		await page.goto(`${url}store/#r-rep12/evidence/home/desktop/screenshot`);
		await page.waitForSelector('[data-evidence=screenshot] img');
		await page.waitForFunction(() => [...document.querySelectorAll('[data-evidence=screenshot] img')].every((img) => img.complete && img.naturalWidth > 0));
		assert.deepEqual((await page.locator('[data-tab]').allTextContents()).map((text) => text.split(/\s·\s/)[0]), ['Visual', 'Content']);
		assert.equal(await page.locator('[data-caption]').textContent(), 'A = local (before) · B = local (after) · 1440 × 3000 px', 'the caption names both sides and the size (R10.31)');
		assert.equal(await page.locator('[data-open-live]').getAttribute('href'), '#live/home/local//desktop', 'Evidence has Open in Live (R10.75)');
		// Sync scroll: the B frame follows the A frame at the same ratio of its height.
		await page.locator('[data-side=a] .tk-frame').evaluate((frame) => { frame.scrollTop = (frame.scrollHeight - frame.clientHeight) / 2; });
		await page.waitForFunction(() => {
			const b = document.querySelector('[data-side=b] .tk-frame');
			return Math.abs(b.scrollTop - (b.scrollHeight - b.clientHeight) / 2) <= 1;
		});
		// The key s toggles sync scroll while the focus is in the comparison (R10.31, WCAG 2.1.4).
		await page.locator('[data-side=a] .tk-frame').focus();
		await page.keyboard.press('s');
		assert.equal(await page.locator('[data-sync] input').isChecked(), false, 'the key s turns sync scroll off');
		await page.keyboard.press('s');
		assert.equal(await page.locator('[data-sync] input').isChecked(), true, 'the key s turns sync scroll on again');
		// 200 % lays out the image at twice its recorded width inside its frame, never the page.
		await page.locator('[data-zoom-level="200"]').click();
		assert.equal(await page.locator('[data-side=a] .tk-stage').evaluate((stage) => stage.getBoundingClientRect().width), 2880);
		await page.locator('[data-mark] input').check();
		assert.equal(await page.locator('[data-side=a] [data-mark-box]').count(), 2, 'Mark changed areas draws each area (R10.31)');
		for (const mode of ['slider', 'difference', 'blink']) {
			await page.locator(`[data-mode-link=${mode}]`).click();
			await page.waitForSelector(`[data-evidence=screenshot][data-view=${mode}]`);
			// The line is as high as the image, so it has no height until the image is in (R10.31).
			if (mode === 'slider') await page.locator('[data-split]').waitFor();
		}
		assert.match(await page.locator('[data-blink-side]').textContent(), /^Showing [AB] · /);
		assert.equal(await page.evaluate(() => window.location.hash), '#r-rep12/evidence/home/desktop/screenshot?mode=blink', 'the hash holds the mode (R10.26)');
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll on Evidence at ${width} px, got ${scroll}`);
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Evidence at ${width} px`);
		await page.close();
	}
	// R10.30, R10.32: the evidence of a comparison file: Content, HTTP, HTML and the step table of Behavior.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 900 } });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		await explained(page, '**/detail/report.json');
		await page.goto(`${url}detail/#evidence/home/desktop/content`);
		for (const [kind, part, text] of [
			['content', '[data-only-in=B] li >> nth=0', /^New price$/],
			['status', '[data-status-sentence]', /^A and B differ in the status code and final path\.$/],
			['lighthouse', '[data-speed-apart]', /^Two environments: no speed comparison\./],
			['html', '[data-line=removed] code', /^<h1>Old<\/h1>$/],
			['behavior', '[data-step=menu-1] [data-step-side=b] p >> nth=0', /^Another element covered the element of the step: <div class="cookie-bar">\.$/],
			['layout', '[data-difference] td >> nth=0', /^width$/],
		]) {
			await page.locator(`[data-tab=${kind}]`).click();
			await page.waitForSelector(`[data-detail=${kind}] ${part}`);
			assert.match(await page.locator(`[data-detail=${kind}] ${part}`).textContent(), text, `${kind} evidence shows its comparison (R10.30)`);
			const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
			assert.ok(scroll <= 0, `no horizontal page scroll on ${kind} evidence at ${width} px, got ${scroll}`);
			if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/detail-${kind}-${width}.png`, fullPage: true });
		}
		// A comparison file that cannot be read: the button keeps its whole label.
		const broken = await browser.newPage({ viewport: { width, height: 900 } });
		await broken.route((address) => address.pathname.includes('/detail/') && address.pathname.endsWith('.json') && !address.pathname.endsWith('/report.json'), (route) => route.fulfill({ status: 404 }));
		await broken.goto(`${url}detail/#evidence/home/desktop/content`);
		const cut = await broken.locator('[data-detail-retry]').evaluate((el) => el.scrollWidth - el.clientWidth);
		assert.ok(cut <= 0, `"Read it again" shows its whole label at ${width} px, cut by ${cut}`);
		await broken.close();
		// R10.35: the overlay lays the two images on one canvas, and the frame scrolls, not the page.
		await page.locator('[data-tab=layout]').click();
		await page.locator('[data-design-view=overlay]').click();
		await page.waitForSelector('[data-side=overlay] img >> nth=1');
		const over = await page.evaluate(() => { const [a, b] = [...document.querySelectorAll('[data-side=overlay] img')]; return { opacity: getComputedStyle(b).opacity, left: a.getBoundingClientRect().left - b.getBoundingClientRect().left, width: a.getBoundingClientRect().width - b.getBoundingClientRect().width, page: document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width) }; });
		assert.deepEqual([over.opacity, over.left, over.width], ['0.5', 0, 0], 'B lies over A at half strength (R10.35)');
		assert.ok(over.page <= 0, `no horizontal page scroll on the overlay at ${width} px, got ${over.page}`);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/detail-overlay-${width}.png`, fullPage: true });
		await page.locator('[data-tab=lighthouse]').click();
		await page.waitForSelector('[data-speed-metrics]');
		assert.equal(await page.locator('[data-speed-change]').count(), 0, 'two environments show no change (R10.34)');
		assert.equal(await page.locator('[data-speed-reports] a').first().getAttribute('download'), 'lighthouse-b-1.html', 'an HTML report is a download, not a page of the viewer');
		await page.locator('[data-tab=behavior]').click();
		await page.waitForSelector('[data-trace=b]');
		// A difference of only spaces must be visible (R10.32).
		for (const part of ['[data-step=menu-1] [data-step-side=b] [data-step-text]', '[data-step-side] [data-recorded] dd >> nth=0']) assert.equal(await page.locator(`[data-detail=behavior] ${part}`).evaluate((el) => getComputedStyle(el).whiteSpace), 'pre-wrap', `${part} keeps the recorded spaces`);
		assert.equal(await page.locator('[data-trace=b]').textContent(), 'npx playwright show-trace runs/b/trace.zip');
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on the evidence of a comparison file at ${width} px`);
		await page.close();
		// R10.28: the image of a step is a link, and a small image keeps a 44 px touch area.
		const touch = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: true, isMobile: true });
		await touch.goto(`${url}detail/#evidence/home/desktop/behavior`);
		await touch.waitForSelector('[data-step-image]');
		const areas = await touch.locator('[data-step-image]').evaluateAll((links) => links.map((link) => { const box = link.getBoundingClientRect(); return [box.width, box.height]; }));
		assert.ok(areas.every(([w, h]) => w >= 44 && h >= 44), `each step image has a 44 px touch area, got ${JSON.stringify(areas)}`);
		await touch.close();
	}
	// R10.33, R10.40, R10.66: a result to decide on Evidence, with its run strip, where it fails and the decision group.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 900 } });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		await page.goto(`${url}atlas/#r-${ATLAS_IDS[1]}/evidence/home/desktop/screenshot`);
		// R10.94: a link to a place with a finding to decide opens the review screen, with the facts of the place one step away.
		await page.waitForSelector('[data-screen=review] [data-review-evidence]');
		const more = (on) => on.locator('[data-more] button').first().click();
		await more(page);
		await page.waitForSelector('[data-cell-history] [data-strip]');
		assert.equal(await page.locator('[data-cell-history] [data-mark]').count(), 3, 'one mark for each report of the history (R10.66)');
		assert.equal(await page.locator('[data-where-row=home]').getAttribute('aria-current'), 'true', 'the shown item is in the grid (R10.33)');
		// The mark of the shown report has a border, and its touch area stays 44 px (R10.28).
		const touch = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: true, isMobile: true });
		const finger = await touch.newPage();
		await finger.goto(page.url());
		await finger.waitForSelector('[data-review-evidence]');
		await more(finger);
		await finger.waitForSelector('[data-cell-history] [data-current=true]');
		const area = await finger.locator('[data-cell-history] [data-current=true]').evaluate((mark) => {
			const box = mark.getBoundingClientRect(), after = getComputedStyle(mark, '::after'), border = parseFloat(getComputedStyle(mark).borderLeftWidth);
			return { width: box.width - 2 * border - parseFloat(after.left) - parseFloat(after.right), height: box.height - 2 * border - parseFloat(after.top) - parseFloat(after.bottom) };
		});
		assert.ok(area.width >= 44 && area.height >= 44, `the mark of the shown report has a 44 px touch area, got ${JSON.stringify(area)}`);
		await touch.close();
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll on Review with its facts at ${width} px, got ${scroll}`);
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Review with its facts at ${width} px`);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/review-${width}.png`, fullPage: true });
		// The same report with a cause or an allowlist entry for each finding: its places open Evidence.
		await explained(page, `**/${ATLAS_IDS[1]}/report.json`);
		await page.reload();
		await page.waitForSelector('[data-screen=evidence] [data-cell-history] [data-strip]');
		// R10.30, R6.48: the Accessibility tab with its contrast texts from the store.
		await page.locator('[data-tab=a11y]').click();
		await page.waitForSelector('[data-contrast-list=below] [data-ratio-scale]');
		assert.match(await page.locator('[data-contrast-sentence]').textContent(), /^1 text below the limit, 1 undecided or without a ratio/);
		const wide = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(wide <= 0, `no horizontal page scroll on the Accessibility tab at ${width} px, got ${wide}`);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/evidence-a11y-${width}.png`, fullPage: true });
		await page.locator('[data-tab=screenshot]').click();
		await page.waitForSelector('[data-evidence=screenshot]');
		// R10.26: a result that no link can name lives in the history entry. The tab has the link of the page and still leaves it.
		const inFocus = () => page.locator('[data-result][aria-current=true], [data-result][aria-pressed=true]').getAttribute('data-result');
		await page.locator('[data-result=lint]').click();
		assert.equal(await inFocus(), 'lint');
		await page.reload();
		await page.waitForSelector('[data-result=lint][aria-pressed=true]');
		await page.locator('[data-tab=screenshot]').click();
		assert.equal(await inFocus(), 'screenshot', 'the tab puts its type in focus again');
		await page.goBack();
		assert.equal(await inFocus(), 'lint', 'Back opens the result that was in focus');
		await page.goForward();
		assert.equal(await inFocus(), 'screenshot');
		// The same for a result whose link is the link of the page.
		await page.goBack();
		assert.equal(await inFocus(), 'lint');
		await page.locator('a[data-result=screenshot]').click();
		assert.equal(await inFocus(), 'screenshot', 'the link of a result puts it in focus again');
		await page.goBack();
		await page.locator('[data-path] a[aria-current]').click();
		assert.equal(await inFocus(), 'screenshot', 'the header path opens the result of its link');
		// Two clicks in the same instant add one entry, and an image mode keeps the result.
		await page.evaluate(() => { const row = document.querySelector('[data-result=lint]'); row.click(); row.click(); });
		await page.evaluate(() => { for (const mode of ['difference', 'blink']) document.querySelector(`[data-mode-link=${mode}]`).click(); });
		assert.equal(await inFocus(), 'lint', 'an image mode keeps the result in focus');
		for (let back = 0; back < 3; back += 1) await page.goBack();
		assert.equal(await inFocus(), 'screenshot', 'Back passes each change once');
		assert.match(page.url(), /desktop\/screenshot$/);
		const over = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(over <= 0, `no horizontal page scroll on Evidence at ${width} px, got ${over}`);
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Evidence at ${width} px`);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/evidence-${width}.png`, fullPage: true });
		await page.close();
	}
	// R10.90 to R10.95: the review screen with its keys, its text for the agent, and two steps below 1024 px.
	const missedIn = (page, selector) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((el) => el.checkVisibility() && el.getAttribute('aria-hidden') !== 'true' && !el.disabled).filter((el) => {
		el.scrollIntoView({ block: 'center' });
		const r = el.getBoundingClientRect();
		const cx = r.left + Math.min(r.width / 2, 40), cy = r.top + r.height / 2;
		return [[cx, cy - 21], [cx, cy + 21]].map(([x, y]) => document.elementFromPoint(x, y)).some((hit) => !el.contains(hit));
	}).map((el) => `${el.textContent.trim().slice(0, 30)} ${Math.round(el.getBoundingClientRect().height)}`), selector);
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 390, isMobile: width === 390 });
		await page.addInitScript(() => { window.__violations = []; document.addEventListener('securitypolicyviolation', (event) => window.__violations.push(event.violatedDirective)); });
		await page.goto(`${url}store/#r-rep12`);
		await page.waitForSelector('[data-run-sentence]');
		assert.equal(await page.locator('[data-change]').count(), 2, 'the v4 fixture has two changes to decide');
		assert.match(await page.locator('[data-change][aria-current=true]').evaluate((row) => getComputedStyle(row).backgroundImage), /^linear-gradient/, 'the open change has a line beside its fill, which alone has no contrast (PRODUCT.md)');
		const columns = () => page.evaluate(() => ['[data-list-step]', '[data-evidence-step]'].map((sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r && r.width ? [r.left, r.right] : null; }));
		if (width === 390) {
			assert.equal((await columns())[1], null, 'the list is the first step at 390 px (R10.95)');
			assert.deepEqual(await missedIn(page, '[data-review] button, [data-review] a'), [], 'every control of the list has a 44 px hit area on a coarse pointer (R10.28)');
			await page.locator('[data-change]').first().click();
			await page.waitForSelector('[data-evidence-step]');
			assert.equal((await columns())[0], null, 'the evidence is the second step at 390 px (R10.95)');
			assert.deepEqual(await missedIn(page, '[data-review] button, [data-review] a'), [], 'every control of the evidence has a 44 px hit area on a coarse pointer (R10.28)');
			const bar = await page.evaluate(() => { const [own, nav] = ['[data-decision-bar]', '.tk-nav'].map((sel) => document.querySelector(sel).getBoundingClientRect()); return own.bottom <= nav.top + 1; });
			assert.ok(bar, 'the decision bar stands above the bottom navigation');
		} else {
			const [list, evidence] = await columns();
			assert.ok(evidence[0] >= list[1], 'the evidence stands at the right of the list at 1024 px and wider (R10.90)');
			await page.keyboard.press('j');
		}
		await page.keyboard.press('2');
		await page.waitForSelector('[data-decision-badge]', { state: 'attached' });
		assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-change-title')), true, 'a decision opens the next change, and its title has the focus');
		await page.keyboard.press('3');
		await page.waitForSelector('[data-summary]');
		assert.match(await page.locator('[data-summary] [data-agent-text]').textContent(), /FIX: /, 'the text for the agent shows when no change is open (R10.93)');
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll on Review at ${width} px, got ${scroll}`);
		await page.locator('[data-key-help-open]').first().click();
		await page.waitForSelector('[data-key-help]');
		assert.ok(await page.locator('[data-key-help] [data-shortcuts] input').isChecked(), 'the shortcuts are on by default');
		await page.locator('[data-key-help] [data-shortcuts]').click();
		await page.locator('[data-key-help] [data-slot=dialog-close]').click();
		assert.equal(await page.evaluate(() => window.localStorage.getItem('test-kit-shortcuts')), 'off', 'the key help turns the shortcuts off (WCAG 2.1.4)');
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Review and the key help at ${width} px`);
		await page.close();
	}
	// R10.8, R10.28: a change that covers several targets, with long titles: the places and the split list wrap. From 7 places a select shows.
	for (const [width, targets, long] of [[390, 3, 'Example site page with a usual title of some length'], [390, 3, 'x'.repeat(156)], [390, 7, 'x'.repeat(156)], [1024, 3, 'x'.repeat(156)], [1440, 3, 'x'.repeat(156)]]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 390, isMobile: width === 390 });
		await page.route('**/rep12/report.json', async (route) => {
			const report = await (await route.fetch()).json();
			const finding = report.findings.find((each) => each.checkId === 'heading-outline');
			const entry = report.entries.find((each) => each.id === finding.targetId);
			const more = Array.from({ length: targets - 1 }, (_, i) => `more${i}`);
			report.entries = [...report.entries, ...more.map((id) => ({ ...entry, id }))].map((each) => ({ ...each, title: `${long} ${each.id}` }));
			report.findings.push(...more.map((targetId) => ({ ...finding, id: `${finding.id}-${targetId}`, targetId })));
			await route.fulfill({ json: report });
		});
		await page.goto(`${url}store/#r-rep12`);
		await page.locator('[data-change]', { hasText: 'The page has no h1.' }).click();
		assert.equal(await page.locator(targets > 6 ? '[data-cell-select] option' : '[data-cell]').count(), targets, `the change covers ${targets} targets`);
		await page.locator('[data-split] button').first().click();
		await page.waitForSelector('[data-split-by=target]');
		const over = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(over <= 0, `no horizontal page scroll on a change of ${targets} targets at ${width} px, got ${over}`);
		if (width === 390) assert.deepEqual(await missedIn(page, '[data-review] button, [data-review] a, [data-review] select'), [], 'every place and part has a 44 px hit area on a coarse pointer (R10.28)');
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/targets-${width}-${targets}-${long.length}.png`, fullPage: true });
		await page.close();
	}
	// R10.91, R10.92, R10.95: what "This is OK" leaves open and the whole of a long list keep the page narrow and the bar low.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 390, isMobile: width === 390 });
		await page.route('**/rep12/report.json', async (route) => {
			const report = await (await route.fetch()).json();
			const finding = report.findings.find((each) => each.checkId === 'heading-outline');
			const entry = report.entries.find((each) => each.id === finding.targetId);
			const more = Array.from({ length: 60 }, (_, i) => `more${i}`);
			report.entries.push(...more.map((id) => ({ ...entry, id, title: `${'x'.repeat(156)} ${id}` })));
			finding.evidenceFingerprint = `sha256:${'a'.repeat(64)}`;
			report.findings.push(...more.map((targetId) => ({ ...finding, id: `${finding.id}-${targetId}`, targetId, evidenceFingerprint: undefined })));
			await route.fulfill({ json: report });
		});
		await page.goto(`${url}store/#r-rep12`);
		await page.locator('[data-change]', { hasText: 'The page has no h1.' }).click();
		assert.equal(await page.locator('[data-stays-open]').count(), 60, 'the bar names each finding that stays open (R10.92)');
		const bar = await page.locator('[data-decision-bar]').boundingBox();
		assert.ok(bar.height <= 260, `the decision bar stays low at ${width} px, got ${bar.height}`);
		await page.locator('[data-split] button').first().click();
		await page.locator('[data-all=options]').click();
		assert.equal(await page.locator('[data-split-by=target]').count(), 61, 'each target can leave the change (R10.91)');
		const over = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(over <= 0, `no horizontal page scroll with the whole lists at ${width} px, got ${over}`);
		if (width === 390) assert.deepEqual(await missedIn(page, '[data-all=options], [data-decide]'), [], 'the button of a long list has a 44 px hit area (R10.28)');
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/open-${width}.png` });
		await page.close();
	}
	// R10.24, R10.90: Run review of an ended run holds the review screen of its report.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 390, isMobile: width === 390 });
		await page.addInitScript(() => { window.__violations = []; document.addEventListener('securitypolicyviolation', (event) => window.__violations.push(event.violatedDirective)); });
		// The index read of every 30 seconds, called at once below.
		await page.addInitScript(() => { const set = window.setInterval; window.setInterval = (fn, ms, ...rest) => { if (ms === 30000) window.__refresh = fn; return set(fn, ms, ...rest); }; });
		// Report ids of the usual length, so their links take two lines on a phone.
		const [first, second] = ['2026-12-19T10-05-00-000Z-1-abcdef0', '2026-12-19T10-06-00-000Z-1-abcdef0'];
		const before = JSON.parse(ENDED['index.json']);
		Object.assign(before.reports[0], { id: first, path: `reports/${first}/report.json` });
		let reports = before.reports;
		await page.route('**/ended/index.json', (route) => route.fulfill({ json: { ...before, reports } }));
		await page.route(`**/ended/reports/${first}/report.json`, (route) => route.fulfill({ json: JSON.parse(ENDED['reports/rep14/report.json']) }));
		await page.goto(`${url}ended/#run/run14`);
		await page.waitForSelector('[data-screen=run] [data-change]');
		await page.locator('[data-change]').first().click();
		assert.ok(await page.locator('[data-review-evidence] [data-cell-warnings]').first().isVisible(), 'the evidence shows the capture warnings');
		assert.equal(await page.evaluate(() => window.location.hash), '#run/run14', 'the person stays on Run review');
		await page.keyboard.press('2');
		await page.waitForSelector('[data-decision-badge]', { state: 'attached' });
		if (width === 390) await page.locator('[data-to-list]').click();
		// "About this run": each folded list opens and wraps its long names.
		await page.locator('[data-open-about]').click();
		await page.waitForSelector('[data-run-details]');
		for (const summary of await page.locator('[data-run-details] summary').all()) await summary.click();
		assert.ok((await page.locator('[data-run-settings] [data-settle]').first().textContent()).startsWith('Wait500 ms'), 'the settle recipe shows in words (R5.4)');
		assert.ok(await page.locator('[data-capture-note=warnings] li').first().isVisible(), 'Run details name the cells with a capture warning');
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll on an ended Run review at ${width} px, got ${scroll}`);
		// Another report of the run, with nothing to decide: the page says so.
		const empty = { ...JSON.parse(ENDED['reports/rep14/report.json']), findings: [] };
		await page.locator('[data-change]').first().click();
		reports = [{ ...before.reports[0], id: second, path: `reports/${second}/report.json`, createdAt: '2026-12-19T10:06:00.000Z' }, ...before.reports];
		await page.route(`**/ended/reports/${second}/report.json`, (route) => route.fulfill({ json: empty }));
		await page.evaluate(() => window.__refresh());
		await page.waitForSelector('[data-report-changed]', { timeout: 5000 });
		assert.match(await page.locator('[data-none]').textContent(), /^No change to decide/);
		// The notice names the lost place, with its long title, and wraps (R10.8).
		assert.match(await page.locator('[data-review-notice]').textContent(), /^The place that was open has no finding to decide now: example/);
		const wide = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(wide <= 0, `no horizontal page scroll with the notice of a lost place at ${width} px, got ${wide}`);
		// The link to the decisions on the earlier report has the look and the touch area of the other link of this page (R10.28).
		const earlier = page.locator('[data-earlier-decisions] a');
		assert.equal(await earlier.getAttribute('href'), `#r-${first}`, 'the notice links the report with the decisions');
		assert.match(await earlier.evaluate((link) => getComputedStyle(link).textDecorationLine), /underline/, 'the link is visible as a link');
		if (width === 390) assert.deepEqual(await missedIn(page, '[data-report-wait] a, [data-earlier-decisions] a'), [], 'the links to both reports have a 44 px hit area on a coarse pointer (R10.28)');
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on an ended Run review at ${width} px`);
		await page.close();
	}
	// R10.44, rule 7: the near misses of "About this run" read the sidecars of the page origin under the CSP. Long titles wrap.
	for (const [store, id, width] of [['atlas', ATLAS_IDS[1], 1280], ['atlas', ATLAS_IDS[1], 390], ['ended', 'rep14', 390], ['ended', 'rep14', 360]]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width < 1000, isMobile: width < 1000 });
		await page.addInitScript(() => { window.__violations = []; document.addEventListener('securitypolicyviolation', (event) => window.__violations.push(event.violatedDirective)); });
		await page.goto(`${url}${store}/#r-${id}`);
		await page.waitForSelector('[data-change]');
		await page.click('[data-open-about]');
		await page.click('[data-near] summary');
		await page.waitForSelector('[data-near-kinds]');
		if (store === 'atlas') {
			assert.equal(await page.locator('[data-near-kind=contrast]').getAttribute('data-near-state'), 'measured', 'the contrast sidecar was read');
			await page.waitForSelector('[data-slower-rest]');
			assert.equal(await page.locator('[data-folded] a').getAttribute('href'), '#tests', 'the folded line links Tests (R10.43)');
		}
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll on "About this run" (${store}) at ${width} px, got ${scroll}`);
		if (width < 1000) assert.deepEqual(await missedIn(page, '[data-review] a, [data-review] button, [data-review] summary'), [], `every control of Review (${store}) has a 44 px touch area at ${width} px`);
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on "About this run" at ${width} px`);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${store}-${width}.png`, fullPage: true });
		await page.close();
	}
	// R10.60, R10.63: the Tests atlas of the last finished run, under the CSP, without sideways scroll; its filter
	// stays in the hash, and on a coarse pointer every control has a 44 px hit area.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 390, isMobile: width === 390 });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		await page.goto(`${url}atlas/#tests`);
		await page.waitForSelector('[data-atlas]');
		assert.equal(await page.locator('[data-unread]').count(), 1, 'the screen names the newer report that it could not read (R10.60)');
		assert.equal(await page.locator('[data-row=home] [data-cell=screenshot] a').getAttribute('href'), `#r-${ATLAS_IDS[1]}/evidence/home/desktop/screenshot`);
		await page.click('[data-filter=differences]');
		assert.equal(await page.evaluate(() => window.location.hash), '#tests?filter=differences', 'the filter stays in the hash (R10.63)');
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll on Tests at ${width} px, got ${scroll}`);
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Tests at ${width} px`);
		if (width === 390) {
			const missed = await page.evaluate(() => [...document.querySelectorAll('nav a, button, main a, header a, main input')].filter((el) => {
				el.scrollIntoView({ block: 'center' });
				const r = el.getBoundingClientRect();
				const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
				return [[cx, cy - 21], [cx, cy + 21]].map(([x, y]) => document.elementFromPoint(x, y)).some((hit) => !el.contains(hit));
			}).map((el) => el.textContent.trim().slice(0, 30) || el.tagName));
			assert.deepEqual(missed, [], 'every control of Tests has a 44 px hit area on a coarse pointer at 390 px (R10.28)');
		}
		await page.close();
	}
	// R10.64, R10.66: Component with its run strip and tabs, under the CSP, without sideways scroll, with 44 px hit
	// areas on a coarse pointer at 390 px. An unknown id opens Tests with a notice (R10.67).
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 390, isMobile: width === 390 });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		await page.goto(`${url}atlas/#component/card`);
		await page.waitForSelector('[data-targets]');
		assert.equal(await page.locator('[data-target=card] [data-strip] a').count(), 2, 'a mark of a report that holds the target is a link (R10.66)');
		assert.equal(await page.locator('[data-target=card] [data-strip] [data-mark=gap]').count(), 1, 'the unread newest report is a gap mark (R10.66)');
		assert.match(await page.locator('[data-target=card] [data-chart-sentence]').textContent(), /The steps are not in the report\./, 'the time chart names no step (R10.62)');
		assert.equal(await page.locator('[data-unread]').count(), 1, 'Component names the newer report that it could not read (R10.60)');
		const checkPage = async (name) => {
			const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
			assert.ok(scroll <= 0, `no horizontal page scroll on Component ${name} at ${width} px, got ${scroll}`);
			if (width === 390) {
				const missed = await page.evaluate(() => [...document.querySelectorAll('nav a, button, main a, header a')].filter((el) => {
					// A strip in the scrolled test list: bring the mark to the centre of its box too.
					el.scrollIntoView({ block: 'center', inline: 'center' });
					const r = el.getBoundingClientRect();
					const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
					return [[cx, cy - 21], [cx, cy + 21], [cx - 21, cy], [cx + 21, cy]].map(([x, y]) => document.elementFromPoint(x, y)).some((hit) => !el.contains(hit));
				}).map((el) => el.textContent.trim().slice(0, 30) || el.getAttribute('title') || el.tagName));
				assert.deepEqual(missed, [], `every control of Component ${name} has a 44 px hit area on a coarse pointer at 390 px (R10.28)`);
			}
		};
		await checkPage('Overview');
		await page.click('[data-tab=tests]');
		await page.waitForSelector('[data-test-list]');
		await checkPage('Tests');
		// R10.64: the tab and the sort stay in the link through a reload and through Back.
		await page.click('[data-sort=unstable]');
		assert.match(page.url(), /\?tab=tests&sort=unstable$/, 'the link of Component holds its tab and its sort (R10.64)');
		// A reload starts a new list of violations, so the list of this load is checked first.
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Component before the reload at ${width} px`);
		await page.reload();
		await page.waitForSelector('[data-sort=unstable][aria-pressed=true]');
		await page.evaluate(() => { window.location.hash = '#tests'; });
		await page.waitForSelector('[data-screen=tests]');
		await page.goBack();
		await page.waitForSelector('[data-sort=unstable][aria-pressed=true]');
		await page.focus('[data-tab=tests]');
		await page.keyboard.press('ArrowRight');
		assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-tab')), 'where', 'an arrow key moves the focus to the next tab (R10.29)');
		assert.match(page.url(), /\?tab=where&sort=unstable$/, 'an arrow key changes the tab of the link (R10.64)');
		await checkPage('Where used');
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Component at ${width} px`);
		await page.evaluate(() => { window.location.hash = '#component/nav-unknown'; });
		await page.waitForSelector('[data-screen=tests]');
		assert.match(await page.locator('[data-notice]').textContent(), /no component “nav-unknown”/, 'an unknown id opens Tests with a notice (R10.67)');
		await page.close();
	}
	// R10.65: Page with its three tabs, under the CSP, without sideways scroll, with 44 px hit areas at 390 px.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 390, isMobile: width === 390 });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		await page.goto(`${url}atlas/#page/home`);
		await page.waitForSelector('[data-screen=page] [data-tabs]');
		// R10.75: both runs of the fixture are on side local, so the link leaves out side B.
		assert.equal(await page.locator('[data-open-live]').getAttribute('href'), '#live/home/local//desktop', 'Page has Open in Live (R10.75)');
		assert.equal(await page.locator('[data-unread]').count(), 1, 'Page names the newer report that it could not read (R10.60)');
		for (const name of ['structure', 'tests', 'history']) {
			await page.click(`[data-tab=${name}]`);
			const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
			assert.ok(scroll <= 0, `no horizontal page scroll on Page ${name} at ${width} px, got ${scroll}`);
			if (width === 390) {
				const missed = await page.evaluate(() => [...document.querySelectorAll('nav a, button, main a, header a')].filter((el) => {
					el.scrollIntoView({ block: 'center', inline: 'center' });
					const r = el.getBoundingClientRect();
					const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
					return [[cx, cy - 21], [cx, cy + 21], [cx - 21, cy], [cx + 21, cy]].map(([x, y]) => document.elementFromPoint(x, y)).some((hit) => !el.contains(hit));
				}).map((el) => el.textContent.trim().slice(0, 30) || el.getAttribute('title') || el.tagName));
				assert.deepEqual(missed, [], `every control of Page ${name} has a 44 px hit area on a coarse pointer at 390 px (R10.28)`);
			}
		}
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Page at ${width} px`);
		await page.close();
	}
	// R10.70, R10.71, R10.76: the Live page with two side frames under the CSP of `serve --live`, its sentence, the
	// "Live" path, no sideways scroll and 44 px hit areas at 390 px; both sides answer the ready message.
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 390, isMobile: width === 390 });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		// Without /live.json: the state "Live without the proxy" with its heading in the Heading style (DESIGN.md).
		await page.goto(`${url}#live`);
		await page.waitForSelector('[data-state=live-off] h2');
		assert.deepEqual(await page.locator('[data-state=live-off] h2').evaluate((h) => [getComputedStyle(h).fontSize, getComputedStyle(h).fontWeight]), ['18px', '600'], `the Live state heading uses the Heading style at ${width} px`);
		// A long side id in swap layout wraps and leaves no sideways scroll.
		await page.goto(`${url}live/#live/home/${sides[2].name}/local/desktop?layout=swap`);
		await page.waitForSelector('[data-live-showing]');
		const wide = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(wide <= 0, `a 150-character side id gives no horizontal page scroll on Live at ${width} px, got ${wide}`);
		// Side by side at fit, a long side id wraps in its caption: both panes fit, the stage does not scroll (R10.17 item 3).
		await page.goto(`${url}live/#live/home/${sides[2].name}/local/desktop?layout=side-by-side`);
		await page.waitForSelector('[data-live-scale]');
		const stageOver = await page.locator('.tk-live-stage').evaluate((stage) => stage.scrollWidth - stage.clientWidth);
		assert.ok(stageOver <= 0, `side by side at fit with a long side id fits the stage at ${width} px, got ${stageOver}`);
		// As in 1.x, a frame is white behind a side page, also in the dark theme.
		await page.evaluate(() => document.documentElement.classList.add('dark'));
		assert.equal(await page.locator('.tk-live-frame').first().evaluate((frame) => getComputedStyle(frame).backgroundColor), 'rgb(255, 255, 255)', `the Live frame is white in the dark theme at ${width} px`);
		await page.evaluate(() => document.documentElement.classList.remove('dark'));
		// At zoom 100 % the stage is wider than the window: it scrolls in its own box, not the page (R10.22).
		for (const layout of ['swap', 'side-by-side']) {
			await page.goto(`${url}live/#live/home/local/production/desktop?layout=${layout}&zoom=100`);
			await page.waitForSelector('[data-live-scale]');
			const over = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
			assert.ok(over <= 0, `zoom 100 % ${layout} gives no horizontal page scroll on Live at ${width} px, got ${over}`);
			// Side by side, no point of box A lies under pane B (both scroll in the stage).
			const covered = await page.evaluate(() => {
				const [a, b] = [...document.querySelectorAll('.tk-live-box')].map((box) => box.getBoundingClientRect());
				return a && b && !b.width ? 0 : Math.max(0, a.right - b.left);
			});
			assert.equal(covered, 0, `box A is not under box B at zoom 100 % ${layout} at ${width} px`);
		}
		await page.goto(`${url}live/#live/home/local/production/desktop?layout=side-by-side`);
		await page.waitForSelector('[data-live-sentence]');
		// R10.72, R10.73: the panel lists the map of side local from the newest report that holds the cell, with
		// component links; the line links the Evidence of the cell; `[` hides and shows the panel.
		await page.waitForSelector('[data-live-comparison] a');
		// The line keeps the height that it reserves while the reports load (R10.27), with a mouse and with touch.
		const lineHeights = await page.locator('[data-live-comparison]').evaluate((line) => [line.getBoundingClientRect().height, parseFloat(getComputedStyle(line).minHeight)]);
		assert.equal(lineHeights[0], lineHeights[1], 'the comparison line moves the controls below it');
		assert.equal(await page.locator('[data-live-comparison] a').getAttribute('href'), `#r-${ATLAS_IDS[1]}/evidence/home/desktop`);
		assert.deepEqual(await page.locator('[data-panel-side="Side A"] a').allTextContents(), ['button', 'card', 'header']);
		assert.match(await page.locator('[data-panel-side="Side B"]').textContent(), /not in the last run/);
		await page.locator('[data-live-sentence]').click();
		// With no stored choice the panel starts hidden at 860 px or less and shown above it.
		const first = width <= 860 ? 'hidden' : 'visible';
		const second = width <= 860 ? 'visible' : 'hidden';
		await page.waitForSelector('[data-live-panel]', { state: first });
		await page.keyboard.press('[');
		await page.waitForSelector('[data-live-panel]', { state: second });
		await page.keyboard.press('[');
		await page.waitForSelector('[data-live-panel]', { state: first });
		assert.equal(await page.locator('[data-live-sentence]').textContent(), 'live pages, not evidence · no verdict here');
		assert.deepEqual(await page.locator('[data-path] a').allTextContents(), ['Live'], 'the path of the Live page is "Live" (R10.70)');
		assert.deepEqual(await page.locator('iframe').evaluateAll((frames) => frames.map((frame) => frame.getAttribute('src'))), [`${sides[0].origin}/`, `${sides[1].origin}/start`]);
		await page.frameLocator('iframe >> nth=1').locator('body').waitFor();
		// R10.74: the state comes 10 s after the load, so the clock of a page of its own goes past that limit.
		const timed = await browser.newPage({ viewport: { width, height: 800 } });
		await timed.clock.install();
		await timed.goto(`${url}live/#live/home/local/production/desktop?layout=side-by-side`);
		for (const n of [0, 1]) await timed.frameLocator(`iframe >> nth=${n}`).locator('body').waitFor();
		await timed.waitForLoadState('load');
		await timed.clock.runFor(10500);
		assert.equal(await timed.locator('[data-live-unreachable]').count(), 0, `both sides answer the scroll script at ${width} px`);
		await timed.close();
		// A side page that scrolls to its own element moves inside its frame; the frame stays at the corner of its box (R10.17 item 3).
		await page.frameLocator('iframe >> nth=0').locator('body').evaluate((body) => {
			const mark = document.createElement('i');
			mark.style.cssText = 'position: absolute; right: 0; bottom: 0';
			body.style.position = 'relative';
			body.append(mark);
			for (const at of ['center', 'start']) mark.scrollIntoView({ block: at, inline: at });
			mark.remove();
			scrollTo(0, 0);
		});
		await page.waitForTimeout(200);
		assert.deepEqual(await page.locator('.tk-live-box').first().evaluate((box) => [box.scrollLeft, box.scrollTop]), [0, 0], `the frame stays in its box at ${width} px`);
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
		assert.ok(scroll <= 0, `no horizontal page scroll on Live at ${width} px, got ${scroll}`);
		if (width === 390) {
			// A control of a hidden panel has no box and is not a target.
			const missed = await page.evaluate(() => [...document.querySelectorAll('nav a, main button, main select, header a, main a')].filter((el) => el.getClientRects().length).filter((el) => {
				el.scrollIntoView({ block: 'center', inline: 'center' });
				const r = el.getBoundingClientRect();
				const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
				return [[cx, cy - 21], [cx, cy + 21], [cx - 21, cy], [cx + 21, cy]].map(([x, y]) => document.elementFromPoint(x, y)).some((hit) => !el.contains(hit));
			}).map((el) => el.textContent.trim().slice(0, 30) || el.tagName));
			assert.deepEqual(missed, [], `every control of Live has a 44 px hit area on a coarse pointer at 390 px (R10.28)`);
		}
		// The header path "Live" opens the Live page with its defaults; the navigation leaves it, and Back returns (R10.26).
		await page.click('[data-path] a');
		await page.waitForFunction(() => location.hash.startsWith('#live/home/local/production/desktop?layout=swap'));
		await page.click('nav[aria-label=Main] a[href="#runs"]');
		await page.waitForSelector('[data-live-sentence]', { state: 'detached' });
		assert.equal(await page.evaluate(() => location.hash), '#runs', `Runs leaves the Live page at ${width} px`);
		assert.match(await page.locator('.tk-nav [aria-current=page]').evaluate((row) => getComputedStyle(row).backgroundImage), /^linear-gradient/, `the open page has a line in the navigation at ${width} px (PRODUCT.md)`);
		await page.goBack();
		await page.waitForSelector('[data-live-sentence]');
		assert.ok((await page.evaluate(() => location.hash)).startsWith('#live/'), `Back returns to Live at ${width} px`);
		if (width === 1440) {
			// R10.74: the quiet side shows its state 10 s after its load, beside its frame, with a Retry that keeps the src.
			await page.goto(`${url}live/#live/home/local/quiet/desktop?layout=side-by-side`);
			await page.waitForSelector('[data-live-unreachable=b]', { timeout: 15000 });
			assert.equal(await page.locator('[data-live-unreachable=a]').count(), 0, 'a side that answers shows no state (R10.74)');
			assert.match(await page.locator('[data-live-unreachable=b]').textContent(), /Side did not answer/);
			assert.equal(await page.locator('iframe').count(), 2, 'the frame stays visible beside the state (R10.74)');
			// The state wraps in its pane: the stage does not grow (R10.22, R10.27).
			for (const narrowWidth of [1440, 390]) {
				await page.setViewportSize({ width: narrowWidth, height: 800 });
				// The frames follow the window in the next frames (a ResizeObserver), so wait for that; the assertion then names the width.
				await page.waitForFunction(() => { const stage = document.querySelector('.tk-live-stage'); return stage.scrollWidth <= stage.clientWidth; }, null, { timeout: 5000 }).catch(() => {});
				const stateOver = await page.locator('.tk-live-stage').evaluate((stage) => stage.scrollWidth - stage.clientWidth);
				assert.ok(stateOver <= 0, `the state of a side keeps the stage width at ${narrowWidth} px, got ${stateOver}`);
			}
			await page.setViewportSize({ width: 1440, height: 800 });
			await page.click('[data-live-unreachable=b] button');
			await page.waitForSelector('[data-live-unreachable=b]', { state: 'detached' });
			assert.equal(await page.locator('iframe').nth(1).getAttribute('src'), `${sides[3].origin}/`, 'Retry keeps the src (R10.74)');
		}
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on Live at ${width} px`);
		await page.close();
	}
	// R10.80 to R10.86: the contrast and speed layers with their scales, under the CSP, without sideways scroll, with
	// 44 px hit areas on a coarse pointer at 390 px. A layer column of Tests reads its sidecars on a click (R10.85).
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 390, isMobile: width === 390 });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		const checkLayer = async (name) => {
			const scroll = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(document.documentElement.clientWidth, screen.width));
			assert.ok(scroll <= 0, `no horizontal page scroll on ${name} at ${width} px, got ${scroll}`);
			if (width !== 390) return;
			const missed = await page.evaluate(() => [...document.querySelectorAll('nav a, button, main a, header a')].filter((el) => {
				el.scrollIntoView({ block: 'center', inline: 'center' });
				const r = el.getBoundingClientRect();
				const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
				return [[cx, cy - 21], [cx, cy + 21], [cx - 21, cy], [cx + 21, cy]].map(([x, y]) => document.elementFromPoint(x, y)).some((hit) => !el.contains(hit));
			}).map((el) => el.textContent.trim().slice(0, 30) || el.tagName));
			assert.deepEqual(missed, [], `every control of ${name} has a 44 px hit area on a coarse pointer at 390 px (R10.28)`);
		};
		await page.goto(`${url}atlas/#tests`);
		await page.click('[data-read-layer=contrast]');
		await page.waitForSelector('[data-read-layer=contrast]', { state: 'detached' });
		assert.equal((await page.locator('[data-row=home] [data-layer-cell=contrast]').textContent()).trim(), 'at least 1 below the limit');
		await checkLayer('Tests with layer columns');
		await page.click('[data-row=home] [data-layer-cell=contrast] a');
		await page.waitForSelector('[data-page-filter]');
		assert.equal(await page.evaluate(() => window.location.hash), '#layer/contrast?page=home', 'a cell opens the layer of its page (R10.85)');
		assert.ok(await page.locator('[data-ratio-scale] svg').isVisible(), 'the ratio scale draws (R10.81)');
		await checkLayer('Contrast');
		await page.evaluate(() => { window.location.hash = '#layer/speed'; });
		await page.waitForSelector('[data-layer=speed] [data-apart]');
		const bar = await page.locator('[data-metric=lcp_ms] [data-measure-side=B] .tk-scale-range').evaluate((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
		assert.ok(bar[0] > 20 && bar[1] > 4, `the measure bar draws its range (R10.82), got ${bar}`);
		await checkLayer('Speed');
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation on the site layers at ${width} px`);
		await page.close();
	}
	// R10.9: the viewer works when the browser blocks the storage. R10.6: the texts of a report never become markup.
	const blocked = await browser.newPage({ viewport: { width: 1440, height: 800 } });
	const pageErrors = [];
	blocked.on('pageerror', (error) => pageErrors.push(String(error)));
	await blocked.addInitScript(() => {
		window.__violations = [];
		document.addEventListener('securitypolicyviolation', (event) => window.__violations.push(`${event.violatedDirective} ${event.blockedURI}`));
		Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } });
	});
	const hostileCell = JSON.parse(HOSTILE).entries[0];
	const hostileLink = `#evidence/${hostileCell.id}/${hostileCell.viewports[0].id}`;
	for (const [hash, texts] of [['', ['report <img', 'item <img']], [`${hostileLink}/screenshot`, ['item <img']], ['#exceptions', ['item <img', 'message <img']]]) {
		await blocked.goto(`${url}hostile/${hash}`);
		await blocked.reload();
		for (const text of texts) await blocked.waitForFunction((part) => document.body.textContent.includes(part), text);
		assert.equal(await blocked.locator('img[src=x], body script').count(), 0, `a report text is no markup at "${hash}" (R10.6)`);
	}
	await blocked.click('[data-theme-toggle]');
	assert.deepEqual(pageErrors, [], 'blocked storage gives no page error (R10.9)');
	assert.deepEqual(await blocked.evaluate(() => window.__violations), [], 'a report with markup gives no CSP violation');
	await blocked.close();
	// R10.26: an unknown hash opens the nearest valid level with a notice and marks its navigation item.
	const linked = await browser.newPage({ viewport: { width: 1440, height: 800 } });
	await linked.goto(`${url}store/#bogus`);
	await linked.waitForSelector('[data-notice]');
	assert.equal(await linked.locator('nav a[aria-current=page]').textContent(), 'Runs', 'an unknown hash marks Runs (R10.26)');
	await linked.evaluate(() => { window.location.hash = '#page/home'; });
	await linked.waitForSelector('[data-notice]', { state: 'detached' });
	assert.equal(await linked.locator('nav a[aria-current=page]').textContent(), 'Tests', 'a page link marks Tests (R10.22)');
	await linked.close();
	console.log('viewer: CSP clean, tooltip and theme work, bottom bar at 390 px, 44 px touch targets at 768, 390 and 360 px, hash router notice, Runs from index.json, run chip, header path and Run review, thumbnails, Evidence with screenshots, modes, zoom, marks and sync scroll, Content, HTTP, Speed, HTML and Behavior evidence, Tests atlas with its filter, Component with its run strip and tabs, Page with its tabs, Review with keys, its text for the agent, two steps at 390 px and key help, site layers with their scales, About this run with near misses, Live with two side frames, no horizontal scroll');
} finally {
	await browser.close();
	server.close();
	for (const side of sides) side.server.close();
}
