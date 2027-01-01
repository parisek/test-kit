// Copies the stock components of shadcn-vue into `frontend/src/components/ui/` and records their source (R10.96).
// Usage: node scripts/update-stock-components.mjs CLONE COMMIT [component...]
// CLONE is a local clone of https://github.com/unovue/shadcn-vue. Without a component it copies the recorded ones again.
// With components it copies only those, and it removes each recorded one that the command does not name.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const target = fileURLToPath(new URL('../frontend/src/components/ui/', import.meta.url));
const record = join(target, 'provenance.json');
const [clone, commit, ...named] = process.argv.slice(2);
if (!clone || !/^[0-9a-f]{40}$/.test(commit ?? '')) throw new Error('Name a clone and a full commit.');
const last = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : { components: [] };
const isName = (name) => typeof name === 'string' && /^[a-z]+(-[a-z]+)*$/.test(name);
// The recorded names are folders to remove below, so a name that is a path stops here.
if (!Array.isArray(last.components) || !last.components.every(isName)) throw new Error('provenance.json names a component that is not a plain name.');
const components = [...new Set(named.length ? named : last.components)].sort();
if (!components.length || !components.every(isName)) throw new Error('Name at least one component, such as "button".');
const path = 'apps/v4/registry/new-york-v4/ui';
const git = (...args) => execFileSync('git', ['-C', clone, ...args]);
// Every file is read before the first one is written, so a wrong name changes nothing.
const files = components.flatMap((name) => {
	const found = git('ls-tree', '-r', '--name-only', commit, '--', `${path}/${name}/`).toString().split('\n').filter(Boolean);
	if (!found.length) throw new Error(`The commit has no component "${name}".`);
	return found.map((file) => [file.slice(path.length + 1), git('show', `${commit}:${file}`)]);
});
// The one allowed change: the path of an import.
const local = (content) => content.toString().replaceAll('@/registry/new-york-v4/ui/', '@/components/ui/');
for (const name of last.components) rmSync(join(target, name), { recursive: true, force: true });
const sha256 = {};
for (const [name, content] of files) {
	mkdirSync(dirname(join(target, name)), { recursive: true });
	writeFileSync(join(target, name), local(content));
	sha256[name] = createHash('sha256').update(content).digest('hex');
}
writeFileSync(record, `${JSON.stringify({ repository: 'https://github.com/unovue/shadcn-vue', commit, path, components, sha256 }, null, 2)}\n`);
console.log(`${files.length} files of ${components.length} components.`);
