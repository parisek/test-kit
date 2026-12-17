// Browser check of the 2.0 viewer build (R10.20, R10.22, R10.28, #574).
// Needs `npm --prefix frontend-next run build` first. Serves frontend-next/dist with the CSP of `serve`
// (src/server/serve.js) and fails on any CSP violation, on horizontal page scroll at 390 px and 1440 px,
// and when the reka-ui tooltip or the theme toggle does not work.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const serveSource = await readFile(new URL('../../src/server/serve.js', import.meta.url), 'utf8');
assert.ok(serveSource.includes(CSP), 'the CSP of this check must equal the CSP of src/server/serve.js');

const root = fileURLToPath(new URL('../../frontend-next/dist/', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
	const path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
	const file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
	if (!file.startsWith(root)) { res.writeHead(400); return res.end(); }
	try {
		const body = await readFile(file);
		res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': CSP });
		res.end(body);
	} catch {
		res.writeHead(404); res.end();
	}
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
try {
	for (const width of [390, 1440]) {
		const page = await browser.newPage({ viewport: { width, height: 800 } });
		await page.addInitScript(() => {
			window.__violations = [];
			document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
		});
		const errors = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.goto(url);
		await page.waitForSelector('[data-state=not-built]');
		assert.deepEqual(await page.locator('nav a').allTextContents(), ['Tests', 'Runs', 'Live']);
		await page.hover('[data-theme-toggle]');
		await page.waitForSelector('[data-tooltip]', { timeout: 5000 });
		await page.click('[data-theme-toggle]');
		assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true, `theme toggles at ${width} px`);
		const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		assert.ok(scroll <= 0, `no horizontal page scroll at ${width} px (R10.8), got ${scroll}`);
		assert.deepEqual(await page.evaluate(() => window.__violations), [], `no CSP violation at ${width} px`);
		assert.deepEqual(errors, [], `no page error at ${width} px`);
		const nav = await page.evaluate(() => {
			const box = document.querySelector('nav').getBoundingClientRect();
			return { position: getComputedStyle(document.querySelector('nav')).position, bottom: Math.round(box.bottom), height: innerHeight };
		});
		if (width === 390) assert.deepEqual([nav.position, nav.bottom], ['fixed', nav.height], 'the navigation is a bottom bar at 390 px (R10.22)');
		else assert.notEqual(nav.position, 'fixed', 'the navigation stays in the header at 1440 px (R10.22)');
		await page.close();
	}
	// R10.28: on a coarse pointer every control has a 2.75rem (44 px) touch area: on a tablet width, and at the
	// mobile width of 390 px, where the bottom bar sits on the screen edge.
	for (const [width, height] of [[768, 1024], [390, 800]]) {
		const touch = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
		const tablet = await touch.newPage();
		await tablet.goto(url);
		await tablet.waitForSelector('[data-state=not-built]');
		// The visible size stays (DESIGN.md, touch size of 1.x); the hit area reaches 22 px from the centre in each direction.
		const missed = await tablet.evaluate(() => [...document.querySelectorAll('nav a, button')].filter((el) => {
			const r = el.getBoundingClientRect();
			const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
			return [[cx, cy - 21], [cx, cy + 21], [cx - 21, cy], [cx + 21, cy]]
				.some(([x, y]) => !el.contains(document.elementFromPoint(x, y)));
		}).length);
		assert.equal(missed, 0, `every control has a 44 px hit area on a coarse pointer at ${width} px (R10.28)`);
		await touch.close();
	}
	// R10.26: an unknown hash opens the nearest valid level with a notice and marks its navigation item.
	const linked = await browser.newPage({ viewport: { width: 1440, height: 800 } });
	await linked.goto(`${url}#bogus`);
	await linked.waitForSelector('[data-notice]');
	assert.equal(await linked.locator('nav a[aria-current=page]').textContent(), 'Runs', 'an unknown hash marks Runs (R10.26)');
	await linked.evaluate(() => { window.location.hash = '#page/home'; });
	await linked.waitForSelector('[data-notice]', { state: 'detached' });
	assert.equal(await linked.locator('nav a[aria-current=page]').textContent(), 'Tests', 'a page link marks Tests (R10.22)');
	await linked.close();
	console.log('viewer-next: CSP clean, tooltip and theme work, bottom bar at 390 px, 44 px touch targets at 768 and 390 px, hash router notice, no horizontal scroll');
} finally {
	await browser.close();
	server.close();
}
