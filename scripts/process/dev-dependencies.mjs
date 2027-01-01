// Prove that a diff changes only lockfiles and the versions of development dependencies (docs/process.md, section 5,
// value `dev-dependencies` of the field `tests`). review-plan.mjs, codex-gate.sh and carry-record.mjs use the proof.
// The functions are pure. The proof fails closed: a case that it does not know is a problem.
// Every value of the head is untrusted, also the flag `dev` of a lockfile. So the runtime packages are computed here.
import { isDeepStrictEqual } from 'node:util';

// The package folders of this repository. A new one needs a line here.
const FOLDERS = ['', 'frontend/'];
export const DEPENDENCY_FILES = FOLDERS.flatMap((folder) => [`${folder}package.json`, `${folder}package-lock.json`]);
// A changelog line goes with each change and has no effect on a build.
const BESIDE = ['CHANGELOG.md'];
const VERSION = /^[~^]?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const NAME = /^(?:@[a-z0-9._~-]+\/)?[a-z0-9._~-]+$/i;

// Whether a lockfile entry holds the package that its folder and its version name. npm installs what `resolved` and
// `integrity` say, whatever the folder is called. An alias has a field `name`; it has no proof.
function isOwnPackage(path, { name: alias, version, resolved }) {
	const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
	return alias === undefined && NAME.test(name) && EXACT.test(version) && resolved === `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz`;
}

const without = (object, key) => { const { [key]: dropped, ...rest } = object ?? {}; return rest; };
const changedKeys = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => !isDeepStrictEqual(a[key], b[key]));

// The lockfile entries that a runtime dependency reaches, by the lookup rule of Node: the nearest node_modules folder wins.
// A dependency that is not optional and has no entry throws.
export function runtimePackages(packages) {
	const root = packages[''] ?? {};
	const found = new Set();
	const visit = (from, item) => {
		const optional = { ...item.optionalDependencies };
		const peers = from === '' ? {} : item.peerDependencies ?? {};
		const needed = { ...item.dependencies, ...peers, ...optional };
		for (const name of Object.keys(needed)) {
			let folder = from;
			let path;
			for (;;) {
				const candidate = `${folder ? `${folder}/` : ''}node_modules/${name}`;
				if (packages[candidate]) { path = candidate; break; }
				if (!folder) break;
				const at = folder.lastIndexOf('node_modules/');
				folder = at <= 0 ? '' : folder.slice(0, at - 1);
			}
			if (!path) {
				if (name in optional || item.peerDependenciesMeta?.[name]?.optional) continue;
				throw new Error(`${from || 'the package'} needs ${name}, and the lockfile has no entry for it`);
			}
			if (found.has(path)) continue;
			found.add(path);
			visit(path, packages[path]);
		}
	};
	visit('', root);
	return found;
}

function manifestProblems(path, before, after) {
	const problems = changedKeys(without(before, 'devDependencies'), without(after, 'devDependencies')).map((key) => `${path}: ${key} changes.`);
	const [old, now] = [before.devDependencies ?? {}, after.devDependencies ?? {}];
	if (!isDeepStrictEqual(Object.keys(old).sort(), Object.keys(now).sort())) problems.push(`${path}: the set of development dependencies changes.`);
	for (const key of changedKeys(old, now)) if (key in now && !VERSION.test(String(now[key]))) problems.push(`${path}: ${key}: ${String(now[key]).slice(0, 60)} is no version.`);
	return problems;
}

function lockProblems(path, before, after, manifest) {
	const problems = changedKeys(without(before, 'packages'), without(after, 'packages')).map((key) => `${path}: ${key} changes.`);
	const [old, now] = [before.packages ?? {}, after.packages ?? {}];
	for (const key of changedKeys(without(old[''], 'devDependencies'), without(now[''], 'devDependencies'))) problems.push(`${path}: ${key} changes.`);
	if (!isDeepStrictEqual(now['']?.devDependencies ?? {}, manifest.devDependencies ?? {})) problems.push(`${path}: it does not match package.json.`);
	const runtime = new Set([...runtimePackages(old), ...runtimePackages(now)]);
	for (const name of changedKeys(without(old, ''), without(now, ''))) {
		const entry = now[name];
		if (runtime.has(name)) problems.push(`${path}: ${name}: it is a runtime package.`);
		else if ([old[name], entry].some((item) => item && item.dev !== true)) problems.push(`${path}: ${name}: it is not a development package.`);
		if (!entry) continue;
		if (entry.link || !isOwnPackage(name, entry)) problems.push(`${path}: ${name}: it is not the package of this name and version from the npm registry.`);
		if (!/^sha512-/.test(entry.integrity ?? '')) problems.push(`${path}: ${name}: it has no integrity hash.`);
		// The head writes this flag, so a missing flag is no proof that the package has no install script.
		if (entry.hasInstallScript && !old[name]?.hasInstallScript) problems.push(`${path}: ${name}: it brings an install script.`);
	}
	return problems;
}

// Why the diff is more than an update of development dependencies. Empty means proven.
// files: [{ path, oldMode, newMode }]. readBase and readHead: path => text, or undefined when the side has no such file.
export function devDependencyProblems(files, readBase, readHead) {
	const other = files.filter(({ path }) => ![...DEPENDENCY_FILES, ...BESIDE].includes(path));
	if (other.length) return other.slice(0, 10).map(({ path }) => `${path}: it is no dependency file.`);
	const special = files.filter(({ oldMode, newMode }) => oldMode !== '100644' || newMode !== '100644');
	if (special.length) return special.map(({ path }) => `${path}: it is no plain file on both sides.`);
	if (!files.some(({ path }) => DEPENDENCY_FILES.includes(path))) return ['The diff changes no dependency file.'];
	const problems = [];
	for (const folder of FOLDERS) {
		const [pkg, lock] = [`${folder}package.json`, `${folder}package-lock.json`];
		if (!files.some(({ path }) => path === pkg || path === lock)) continue;
		try {
			const read = (path) => [readBase, readHead].map((side) => JSON.parse(side(path)));
			const [oldPkg, newPkg] = read(pkg);
			const [oldLock, newLock] = read(lock);
			problems.push(...manifestProblems(pkg, oldPkg, newPkg), ...lockProblems(lock, oldLock, newLock, newPkg));
		} catch (error) {
			problems.push(`${folder || 'the root '}package files: they cannot be read or are not complete: ${error.message}.`);
		}
	}
	return problems;
}
