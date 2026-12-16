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
		await page.close();
	}
	console.log('viewer-next: CSP clean, tooltip and theme work, no horizontal scroll at 390 and 1440 px');
} finally {
	await browser.close();
	server.close();
}
