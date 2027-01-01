// The proof behind the value `dev-dependencies` of the field `tests` (docs/process.md, section 5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { devDependencyProblems, runtimePackages } from '../../scripts/process/dev-dependencies.mjs';

const entry = (version, more = {}) => ({ version, integrity: 'sha512-abc', ...more });
const url = (name, version) => `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz`;
// Each entry without its own `resolved` gets the address of its own package.
const withUrls = (packageLock) => {
	for (const [key, item] of Object.entries(packageLock?.packages ?? {})) if (key && !('resolved' in item)) item.resolved = url(key.split('node_modules/').at(-1), item.version);
	return packageLock;
};
const manifest = () => ({ name: 'x', version: '1.0.0', scripts: { test: 'node --test' }, peerDependencies: { lint: '^9.0.0' }, dependencies: { run: '1.0.0' }, devDependencies: { lint: '9.0.0' } });
const lock = () => ({
	name: 'x', version: '1.0.0', lockfileVersion: 3, requires: true,
	packages: {
		'': manifest(),
		'node_modules/run': entry('1.0.0', { dependencies: { deep: '^1.0.0' } }),
		'node_modules/deep': entry('1.0.0'),
		'node_modules/lint': entry('9.0.0', { dev: true, dependencies: { helper: '^1.0.0' } }),
		'node_modules/helper': entry('1.0.0', { dev: true }),
	},
});

// change: edits both files of the head. Returns the problems.
function problems(change = () => {}, { files, modes } = {}) {
	const before = { 'package.json': manifest(), 'package-lock.json': lock() };
	const after = structuredClone(before);
	after['package.json'].devDependencies.lint = '9.1.0';
	after['package-lock.json'].packages[''].devDependencies.lint = '9.1.0';
	after['package-lock.json'].packages['node_modules/lint'] = entry('9.1.0', { dev: true, dependencies: { helper: '^1.0.0' } });
	change(after['package.json'], after['package-lock.json'], after);
	withUrls(before['package-lock.json']);
	withUrls(after['package-lock.json']);
	const text = (side) => (path) => (side[path] === undefined ? undefined : JSON.stringify(side[path]));
	const changed = (files ?? ['package.json', 'package-lock.json']).map((path) => ({ path, oldMode: '100644', newMode: '100644', ...modes }));
	return devDependencyProblems(changed, text(before), text(after)).join('\n');
}

test('a new version of a development dependency is proven, also with a changelog line', () => {
	assert.equal(problems(), '');
	assert.equal(problems(undefined, { files: ['package.json', 'package-lock.json', 'CHANGELOG.md'] }), '');
});

test('a lockfile alone is proven when only development packages change', () => {
	assert.equal(problems((pkg, packageLock, after) => {
		after['package.json'] = manifest();
		after['package-lock.json'] = lock();
		after['package-lock.json'].packages['node_modules/helper'] = entry('1.0.1', { dev: true });
	}, { files: ['package-lock.json'] }), '');
});

test('each other change is refused with its reason', () => {
	const cases = [
		[(pkg) => { pkg.dependencies.run = '1.0.1'; }, /package\.json: dependencies changes/],
		[(pkg) => { pkg.peerDependencies.lint = '^10.0.0'; }, /package\.json: peerDependencies changes/],
		[(pkg) => { pkg.scripts.test = 'true'; }, /package\.json: scripts changes/],
		[(pkg) => { pkg.devDependencies.extra = '1.0.0'; }, /set of development dependencies changes/],
		[(pkg) => { pkg.devDependencies.lint = 'github:someone/lint'; }, /lint: .* is no version/],
		[(pkg) => { pkg.devDependencies.lint = 'npm:other@1.0.0'; }, /lint: .* is no version/],
		[(pkg, packageLock) => { packageLock.packages['node_modules/deep'] = entry('1.0.1'); }, /node_modules\/deep: .*runtime/],
		// The flag `dev` comes from the head, so it alone proves nothing.
		[(pkg, packageLock) => { packageLock.packages['node_modules/run/node_modules/deep'] = entry('6.6.6', { dev: true }); }, /node_modules\/run\/node_modules\/deep: .*runtime/],
		[(pkg, packageLock) => { packageLock.packages['node_modules/other'] = entry('1.0.0'); }, /node_modules\/other: .*not a development package/],
		[(pkg, packageLock) => { packageLock.packages['node_modules/helper'] = entry('1.0.1', { devOptional: true }); }, /node_modules\/helper: .*not a development package/],
		[(pkg, packageLock) => { packageLock.packages['node_modules/helper'] = { ...entry('1.0.1', { dev: true }), resolved: 'https://example.invalid/p.tgz' }; }, /registry/],
		[(pkg, packageLock) => { packageLock.packages['node_modules/helper'] = { ...entry('1.0.1', { dev: true }), integrity: undefined }; }, /integrity/],
		[(pkg, packageLock) => { packageLock.packages['node_modules/helper'] = entry('1.0.1', { dev: true, hasInstallScript: true }); }, /install script/],
		[(pkg, packageLock) => { packageLock.packages['node_modules/helper'] = { resolved: '../x', link: true, dev: true }; }, /registry/],
		[(pkg, packageLock) => { packageLock.lockfileVersion = 2; }, /lockfileVersion changes/],
		[(pkg, packageLock) => { packageLock.packages[''].devDependencies.lint = '9.2.0'; }, /does not match package\.json/],
		[(pkg, packageLock) => { packageLock.packages[''].bin = { x: 'x.js' }; }, /does not match package\.json|bin changes/],
		[(pkg, packageLock) => { delete packageLock.packages['node_modules/run']; }, /run/],
		[(pkg, packageLock, after) => { after['package-lock.json'] = undefined; }, /cannot be read/],
	];
	for (const [change, pattern] of cases) assert.match(problems(change), pattern, String(pattern));
});

test('a lockfile entry must hold the package of its own folder and version', () => {
	const helper = (more, version = '1.0.1') => (pkg, packageLock) => { packageLock.packages['node_modules/helper'] = entry(version, { dev: true, ...more }); };
	const scoped = (more) => (pkg, packageLock) => { packageLock.packages['node_modules/lint/node_modules/@scope/part'] = entry('2.0.0-rc.1', { dev: true, ...more }); };
	assert.equal(problems(helper({})), '');
	assert.equal(problems(scoped({})), '');
	for (const change of [
		helper({ resolved: url('other', '1.0.1') }),
		helper({ resolved: url('helper', '1.0.0') }),
		helper({ resolved: `${url('helper', '1.0.1')}?x` }),
		helper({ resolved: undefined }),
		// npm writes `name` for an alias: the folder has another name than the package.
		helper({ name: 'other', resolved: url('other', '1.0.1') }),
		helper({ name: 'helper' }),
		helper({ resolved: url('helper', '../1.0.1') }, '../1.0.1'),
		scoped({ resolved: url('part', '2.0.0-rc.1') }),
		scoped({ resolved: url('@other/part', '2.0.0-rc.1') }),
	]) assert.match(problems(change), /is not the package of this name and version/);
});

test('npm writes the addresses of this repository in the form that the proof asks for', () => {
	for (const path of ['package-lock.json', 'frontend/package-lock.json']) {
		const { packages } = JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
		for (const [key, item] of Object.entries(packages)) if (key && !item.name && !item.inBundle && !item.link) assert.equal(item.resolved, url(key.split('node_modules/').at(-1), item.version));
	}
});

test('another file, another mode and an empty diff are refused', () => {
	assert.match(problems(undefined, { files: ['package.json', 'src/a.js'] }), /src\/a\.js: it is no dependency file/);
	assert.match(problems(undefined, { files: ['.npmrc', 'package-lock.json'] }), /\.npmrc/);
	assert.match(problems(undefined, { modes: { newMode: '120000' } }), /no plain file/);
	assert.match(problems(undefined, { files: ['CHANGELOG.md'] }), /changes no dependency file/);
	assert.match(problems(undefined, { files: [] }), /changes no dependency file/);
});

test('runtimePackages reads the two lockfiles of this repository as npm marks them', () => {
	for (const path of ['package-lock.json', 'frontend/package-lock.json']) {
		const { packages } = JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
		const found = runtimePackages(packages);
		for (const [name, value] of Object.entries(packages)) if (name && found.has(name)) assert.notEqual(value.dev, true, name);
		for (const [name, value] of Object.entries(packages)) if (name && !value.dev && !value.devOptional && !value.optional) assert.equal(found.has(name), true, name);
	}
});
