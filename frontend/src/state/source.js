import { adaptReport } from '../../../src/report/model.js';
import { sameOriginUrl } from '../../../src/report/safe.js';

// Pure rules of R10.10 for one source file, and the source choice of R10.23 (R4.4).
// A source is missing when it answers 404, or 2xx with a body that starts with "<" after an optional
// byte order mark and white space (an HTML page of a front controller). Any other status is an error.
export function classifySource(status, text) {
	if (status === 404) return { kind: 'missing' };
	if (!(status >= 200 && status < 300)) return { kind: 'error', message: `The server answered HTTP ${status}.` };
	const body = typeof text === 'string' ? text.replace(/^﻿/, '') : '';
	if (/^\s*</.test(body)) return { kind: 'missing' };
	let data;
	try {
		data = JSON.parse(body);
	} catch {
		return { kind: 'error', message: 'The file is not valid JSON.' };
	}
	// A report and an index are JSON objects (R10.10, R10.13).
	if (!data || typeof data !== 'object' || Array.isArray(data)) return { kind: 'error', message: 'The file is not a JSON object.' };
	return { kind: 'data', data };
}

// Loads the report of the source form (R10.10). The path stays in the folder of the page (R10.6). `get(url)` as below.
// Returns { source: 'report', data, url } | { source: 'error', message }.
export async function openSource(path, get, page) {
	const failed = (message) => ({ source: 'error', message });
	if (!path) return failed('Enter the path of a report.json.');
	if (/\s/.test(path)) return failed('The path has a space. Write a space as %20.');
	const url = sameOriginUrl(path, page);
	if (url === null) return failed('The path must stay on the origin of this page and in its folder.');
	let result;
	try {
		const response = await get(url);
		result = classifySource(response.status, response.text);
	} catch {
		return failed('The file could not be loaded.');
	}
	if (result.kind === 'missing') return failed('There is no report at this path.');
	if (result.kind === 'error') return failed(result.message);
	// The adapter reads almost any version 1 object as a report. Other files of test-kit have version 1 or no
	// version too, so the form asks for one entry with viewports: an empty run must not stand for another file.
	if (Array.isArray(result.data.reports)) return failed('This file is an index, not a report. Open the viewer of its store, or enter the path of a report.json.');
	const { schemaVersion, entries } = result.data;
	if ((schemaVersion == null || schemaVersion === 1) && !(Array.isArray(entries) && entries.some((entry) => Array.isArray(entry?.viewports)))) return failed('This file is not a report, or it holds no result.');
	try {
		adaptReport(result.data);
	} catch (problem) {
		return failed(problem.message);
	}
	return { source: 'report', data: result.data, url };
}

// Loads report.json, then index.json (R10.10, R10.23). `get(path)` resolves { status, text } or throws.
// Returns { source: 'report', data } | { source: 'index', data } | { source: 'none' } | { source: 'error', path, message }.
export async function loadSource(get) {
	for (const [path, source] of [['report.json', 'report'], ['index.json', 'index']]) {
		let result;
		try {
			const response = await get(path);
			result = classifySource(response.status, response.text);
		} catch {
			result = { kind: 'error', message: 'The file could not be loaded.' };
		}
		if (result.kind === 'data') return { source, data: result.data };
		if (result.kind === 'error') return { source: 'error', path, message: result.message };
	}
	return { source: 'none' };
}
