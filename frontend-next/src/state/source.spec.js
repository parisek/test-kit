import { describe, expect, it } from 'vitest';
import { classifySource, loadSource } from './source.js';

describe('sources (R10.10, R10.23)', () => {
	it('treats 404 and an HTML page as missing, another status as an error', () => {
		expect(classifySource(404, '')).toEqual({ kind: 'missing' });
		expect(classifySource(200, '﻿  <!doctype html>')).toEqual({ kind: 'missing' });
		expect(classifySource(500, '{}')).toMatchObject({ kind: 'error' });
		expect(classifySource(200, '{"a":1}')).toEqual({ kind: 'data', data: { a: 1 } });
		expect(classifySource(200, '{oops')).toMatchObject({ kind: 'error', message: 'The file is not valid JSON.' });
		for (const body of ['null', '[1]', '3', '"x"']) expect(classifySource(200, body)).toMatchObject({ kind: 'error', message: 'The file is not a JSON object.' });
	});
	const server = (files) => async (path) => (path in files ? files[path] : { status: 404, text: '' });
	it('prefers report.json and falls back to index.json only when it is missing', async () => {
		expect(await loadSource(server({ 'report.json': { status: 200, text: '{"r":1}' }, 'index.json': { status: 200, text: '{}' } }))).toEqual({ source: 'report', data: { r: 1 } });
		expect(await loadSource(server({ 'index.json': { status: 200, text: '{"i":1}' } }))).toEqual({ source: 'index', data: { i: 1 } });
		expect(await loadSource(server({}))).toEqual({ source: 'none' });
	});
	it('keeps the message of a corrupt report instead of hiding it behind the list', async () => {
		expect(await loadSource(server({ 'report.json': { status: 200, text: '{' }, 'index.json': { status: 200, text: '{}' } }))).toMatchObject({ source: 'error', path: 'report.json' });
		expect(await loadSource(async () => { throw new Error('offline'); })).toMatchObject({ source: 'error', path: 'report.json' });
	});
});
