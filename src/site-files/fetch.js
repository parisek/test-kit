// R11.50: the site files of a captured side. One GET for each file to the own origin, outside the browser.
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { settingsHash } from '../config/settings.js';
import { cleanText } from './text.js';
import { SITE_FILE_NAMES } from './schema.js';

export const SITE_FILES_TOOL = 'test-kit-site-files';
export const SITE_FILES_VERSION = '1';
// The stored name of each file. The body is at `site-files/<name>.txt`.
export const SITE_FILES = Object.freeze(SITE_FILE_NAMES.map(name => Object.freeze({ name, path: `/${name}.txt` })));
export const SITE_FILE_LIMITS = Object.freeze({ timeoutMs: 10000, maxBytes: 512 * 1024, maxRedirects: 5, contentTypeChars: 200 });

export const siteFilesSettings = () => ({ tool: SITE_FILES_TOOL, version: SITE_FILES_VERSION, files: SITE_FILES.map(file => file.path), limits: SITE_FILE_LIMITS });

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const header = (headers, name) => { const value = headers[name]; return Array.isArray(value) ? value.join(', ') : value; };

// One exchange. `send` is the HTTP client; a test passes its own.
function exchange(send, url, { insecure, userAgent, signal }) {
	return new Promise((resolve, reject) => {
		const client = send ?? (url.protocol === 'https:' ? httpsRequest : httpRequest);
		const headers = { accept: 'text/plain, */*;q=0.1' };
		if (userAgent !== undefined) headers['user-agent'] = userAgent;
		const req = client(url, { method: 'GET', headers, signal, ...(url.protocol === 'https:' ? { rejectUnauthorized: !insecure } : {}) }, response => {
			const chunks = [];
			let length = 0, truncated = false, done = false;
			const finish = () => { if (done) return; done = true; resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks, length), truncated }); };
			// Only a 2xx body is stored. Other bodies are not read.
			if (response.statusCode < 200 || response.statusCode > 299) { response.destroy(); finish(); return; }
			response.on('data', chunk => {
				if (done) return;
				const room = SITE_FILE_LIMITS.maxBytes - length;
				if (chunk.length > room) { chunks.push(chunk.subarray(0, room)); length += room; truncated = true; response.destroy(); finish(); return; }
				chunks.push(chunk); length += chunk.length;
			});
			response.on('end', finish);
			response.on('error', error => { if (!done) { done = true; reject(error); } });
		});
		req.on('error', reject);
		req.end();
	});
}

// The answer for one file. `edge` names an R3.6 stop of a remote side.
export async function fetchSiteFile(file, { origin, remote = false, userAgent, send, timeoutMs = SITE_FILE_LIMITS.timeoutMs }) {
	const own = new URL(origin).origin;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	let url = new URL(file.path, own);
	try {
		for (let hop = 0; ; hop++) {
			const answer = await exchange(send, url, { insecure: !remote, userAgent, signal: controller.signal });
			// R3.6: a remote side stops the run on `cf-mitigated`. A local side never stops.
			if (remote && Object.hasOwn(answer.headers, 'cf-mitigated')) {
				return { record: { state: 'failed', statusCode: answer.status, reason: 'REMOTE_EDGE_STOP' }, edge: `cf-mitigated: ${cleanText(String(header(answer.headers, 'cf-mitigated')), 40)}` };
			}
			if (REDIRECTS.has(answer.status) && header(answer.headers, 'location')) {
				let next;
				try { next = new URL(header(answer.headers, 'location'), url); } catch { return { record: { state: 'failed', statusCode: answer.status, reason: 'invalid redirect' } }; }
				// The request policy of the capture: a redirect that leaves the own origin is not followed.
				// A redirect with user information would send credentials. It is refused.
				if (next.username || next.password) return { record: { state: 'failed', statusCode: answer.status, reason: 'redirect with credentials' } };
				if (next.origin !== own) return { record: { state: 'redirected', statusCode: answer.status, origin: cleanText(next.origin, 200) } };
				if (hop >= SITE_FILE_LIMITS.maxRedirects) return { record: { state: 'failed', statusCode: answer.status, reason: 'too many redirects' } };
				url = next;
				continue;
			}
			const contentType = header(answer.headers, 'content-type');
			const base = { statusCode: answer.status, contentType: typeof contentType === 'string' ? cleanText(contentType, SITE_FILE_LIMITS.contentTypeChars) : null };
			if (answer.status >= 200 && answer.status <= 299) return { record: { state: 'found', ...base }, body: answer.body, truncated: answer.truncated };
			if (answer.status === 404 || answer.status === 410) return { record: { state: 'absent', ...base } };
			return { record: { state: 'failed', ...base, reason: `HTTP ${answer.status}` } };
		}
	} catch (error) {
		if (controller.signal.aborted) return { record: { state: 'failed', reason: 'timeout' } };
		return { record: { state: 'failed', reason: cleanText(String(error?.code ?? 'request error'), 80) } };
	} finally { clearTimeout(timer); }
}

// R11.50: fetch both files of a side and store them under `site-files/`. Returns the run.json entry and an edge stop.
// After an edge stop no further request goes out: the next file reads `failed` with RUN_STOPPED.
export async function captureSiteFiles({ runDir, side, send, timeoutMs }) {
	const settings = siteFilesSettings();
	const files = {};
	let edge = null;
	for (const file of SITE_FILES) {
		if (edge) { files[file.name] = { state: 'failed', reason: 'RUN_STOPPED' }; continue; }
		const answer = await fetchSiteFile(file, { origin: side.origin, remote: side.remote === true, userAgent: side.remote === true && Object.hasOwn(side, 'userAgent') ? side.userAgent : undefined, send, timeoutMs });
		edge = answer.edge ?? null;
		const record = answer.record;
		if (answer.body) {
			const path = `site-files/${file.name}.txt`;
			await mkdir(join(runDir, 'site-files'), { recursive: true });
			await writeFile(join(runDir, path), answer.body, { mode: 0o600 });
			Object.assign(record, { bytes: answer.body.length, sha256: createHash('sha256').update(answer.body).digest('hex'), path });
			if (answer.truncated) record.truncated = true;
		}
		files[file.name] = record;
	}
	return { entry: { tool: SITE_FILES_TOOL, version: SITE_FILES_VERSION, settingsHash: settingsHash(settings), files }, edge };
}
