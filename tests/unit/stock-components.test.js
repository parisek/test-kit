// R10.96, R10.98: the stock components of shadcn-vue stay unedited, and none of them needs an exception of the viewer CSP.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const folder = new URL('frontend/src/components/ui/', root);
const read = (path, base = root) => readFileSync(new URL(path, base), 'utf8');
const record = JSON.parse(read('provenance.json', folder));
const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
	.map((entry) => `${entry.parentPath}/${entry.name}`.split('/components/ui/').at(-1).replace(/^\/+/, '')).filter((name) => name !== 'provenance.json').sort();
// The one allowed change is the path of an import.
const upstream = (content) => content.replaceAll('@/components/ui/', '@/registry/new-york-v4/ui/');

test('the record names the source commit and every file of the folder', () => {
	assert.equal(record.repository, 'https://github.com/unovue/shadcn-vue');
	assert.match(record.commit, /^[0-9a-f]{40}$/);
	assert.deepEqual(files, Object.keys(record.sha256).sort());
	assert.deepEqual([...new Set(files.map((name) => name.split('/')[0]))].sort(), record.components);
});

test('each stock component is unedited, apart from the path of an import', () => {
	for (const name of files) {
		assert.equal(createHash('sha256').update(upstream(read(name, folder))).digest('hex'), record.sha256[name], `${name} differs from its source. Do not edit it; run scripts/update-stock-components.mjs.`);
	}
});

test('the folder holds no component that breaks the viewer CSP', () => {
	for (const name of ['select', 'combobox', 'command', 'scroll-area', 'resizable', 'chart']) assert.ok(!record.components.includes(name), name);
});

test('the notices name each package that the viewer bundles', () => {
	const notices = read('THIRD_PARTY_NOTICES.txt');
	const { dependencies } = JSON.parse(read('frontend/package.json'));
	const label = { vue: 'Vue' };
	for (const [name, version] of Object.entries(dependencies)) assert.ok(notices.includes(`${label[name] ?? name} ${version}`), `${name} ${version}`);
	assert.ok(notices.includes(`shadcn-vue ${record.commit}`));
});
