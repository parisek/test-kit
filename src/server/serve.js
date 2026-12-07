import http from 'node:http';
import { realpath } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adaptReport } from '../report/model.js';
import { boundedRead, reportFiles, readReportFile } from './files.js';
import { crossSiteRefused, hostMatches, liveIndex } from './live-rules.js';
import { loopbackHostMatches } from './host.js';

const packageRoot = fileURLToPath(new URL('../../', import.meta.url));

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

// R10.18 item 1: what `serve` prints. `skipped` names the remote sides without a proxy, only when there is one.
export function serveOutput({ origin, live, skipped = [] }) {
	if (!live) return { url: origin };
	return skipped.length ? { url: origin, live, skipped } : { url: origin, live };
}

// `live` is a loaded config (R10.18). Without it, `serve` is as before.
// `liveRemote` also proxies the sides with `remote: true` (R10.18 item 1, #465).
export async function serve({ reportPath, port = 0, host = '127.0.0.1', live = null, liveRemote = false }) {
	if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('The report server must bind to loopback.');
	if (live && host !== '127.0.0.1') throw new Error('The live proxy needs the host 127.0.0.1.');
	if (liveRemote && !live) throw new Error('liveRemote needs live.');
	if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid server port.');
	const reportFile = await realpath(reportPath);
	const reportRoot = dirname(reportFile);
	const reportBytes = await boundedRead(reportFile);
	const report = adaptReport(JSON.parse(reportBytes));
	const files = await reportFiles(report, reportRoot);
	const routes = new Map([
		['/', [packageRoot, 'viewer/index.html', 'text/html']],
		['/app.js', [packageRoot, 'viewer/app.js', 'text/javascript']],
		['/style.css', [packageRoot, 'viewer/style.css', 'text/css']],
		['/favicon.svg', [packageRoot, 'viewer/favicon.svg', 'image/svg+xml']],
	]);
	let liveState = null;
	const server = http.createServer(async (req, res) => {
		res.setHeader('Content-Security-Policy', liveState ? `${CSP}; frame-src ${Object.values(liveState.origins).join(' ') || "'none'"}` : CSP);
		res.setHeader('X-Content-Type-Options', 'nosniff');
		res.setHeader('Cache-Control', 'no-store');
		const fail = (code) => { res.statusCode = code; res.end(); };
		// R10.18 item 3: with `--live`, a foreign Host and a cross-site request are refused. A top-level navigation passes.
		// R10.19: without `--live`, a Host other than a loopback name with this port is refused (DNS rebinding, #425).
		if (live) {
			if (!hostMatches(req.headers, server.address().port)) { fail(400); return; }
			if (crossSiteRefused(req.headers, { allowNavigation: true })) { fail(403); return; }
		} else if (!loopbackHostMatches(req.headers, server.address().port)) { fail(400); return; }
		if (!['GET', 'HEAD'].includes(req.method)) { res.setHeader('Allow', 'GET, HEAD'); fail(405); return; }
		try {
			const raw = req.url ?? '';
			if (!raw.startsWith('/') || raw.startsWith('//') || /[\\\u0000]/.test(raw)) { fail(400); return; }
			const path = decodeURIComponent(raw.split('?')[0]);
			if (/[\\\u0000]/.test(path) || path.split('/').some((part) => part === '.' || part === '..')) { fail(400); return; }
			if (path === '/report.json') {
				res.setHeader('Content-Type', 'application/json'); res.setHeader('Content-Length', reportBytes.length);
				res.end(req.method === 'HEAD' ? undefined : reportBytes); return;
			}
			if (path === '/live.json') {
				if (!liveState) { fail(404); return; }
				res.setHeader('Content-Type', 'application/json'); res.setHeader('Content-Length', liveState.index.length);
				res.end(req.method === 'HEAD' ? undefined : liveState.index); return;
			}
			let route = routes.get(path);
			const descriptor = files.get(path.slice(1));
			if (!route && descriptor) route = [reportRoot, path.slice(1), descriptor.type];
			if (!route) { fail(404); return; }
			const [root, filename, type] = route;
			const bytes = await readReportFile(root, filename, descriptor?.maxBytes);
			if (descriptor?.attachment) res.setHeader('Content-Disposition', filename.endsWith('.zip') ? 'attachment; filename="trace.zip"' : 'attachment');
			res.setHeader('Content-Type', type); res.setHeader('Content-Length', bytes.length);
			res.end(req.method === 'HEAD' ? undefined : bytes);
		} catch (error) { fail(error instanceof URIError ? 400 : error.code === 'ENOENT' ? 404 : error.code === 'EFBIG' ? 413 : error.code === 'EACCES' ? 403 : 500); }
	});
	await new Promise((accept, reject) => { server.once('error', reject); server.listen(port, host, accept); });
	const address = server.address();
	const origin = `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`;
	const closeServer = () => new Promise((accept, reject) => server.close((error) => error ? reject(error) : accept()));
	if (!live) return { server, origin, close: closeServer };
	let proxies;
	try {
		const { startLiveProxies } = await import('./live.js');
		proxies = await startLiveProxies(live, { viewerOrigin: origin, remote: liveRemote === true });
	} catch (error) { await closeServer(); throw error; }
	liveState = { origins: proxies.origins, index: Buffer.from(JSON.stringify(liveIndex(live, proxies.origins))) };
	return { server, origin, live: proxies.origins, skipped: proxies.skipped, close: async () => { await proxies.close(); await closeServer(); } };
}
