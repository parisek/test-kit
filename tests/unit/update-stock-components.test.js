// scripts/update-stock-components.mjs (R10.96): a copy of the script in a temporary folder, with a small repository as its source.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/update-stock-components.mjs', import.meta.url));
function project(t, recorded) {
	const root = mkdtempSync(join(tmpdir(), 'tk-stock-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const clone = join(root, 'clone'), ui = join(root, 'frontend/src/components/ui');
	const write = (path, text) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };
	write(join(clone, 'apps/v4/registry/new-york-v4/ui/button/index.ts'), "import '@/registry/new-york-v4/ui/kbd';\n");
	const git = (...args) => execFileSync('git', ['-C', clone, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args]).toString().trim();
	git('init', '-q');
	git('add', '.');
	git('commit', '-qm', 'button');
	write(join(root, 'frontend/src/components/own/kept.txt'), 'kept');
	write(join(ui, 'badge/index.ts'), 'old');
	write(join(ui, 'provenance.json'), JSON.stringify({ components: recorded }));
	mkdirSync(join(root, 'scripts'));
	copyFileSync(script, join(root, 'scripts/update.mjs'));
	return { root, ui, run: (...names) => spawnSync(process.execPath, [join(root, 'scripts/update.mjs'), clone, git('rev-parse', 'HEAD'), ...names], { encoding: 'utf8' }) };
}

test('it copies the named component, records it and removes the one it does not name', (t) => {
	const { ui, run } = project(t, ['badge']);
	const done = run('button');
	assert.equal(done.status, 0, done.stderr);
	assert.equal(readFileSync(join(ui, 'button/index.ts'), 'utf8'), "import '@/components/ui/kbd';\n");
	assert.equal(existsSync(join(ui, 'badge')), false);
	assert.deepEqual(JSON.parse(readFileSync(join(ui, 'provenance.json'), 'utf8')).components, ['button']);
	const source = createHash('sha256').update("import '@/registry/new-york-v4/ui/kbd';\n").digest('hex');
	assert.deepEqual(JSON.parse(readFileSync(join(ui, 'provenance.json'), 'utf8')).sha256, { 'button/index.ts': source }, 'the hash is that of the source file');
});

for (const name of ['../own', '.', '', '..', '/tmp', null]) {
	test(`a recorded name that is no plain name (${JSON.stringify(name)}) stops before anything is removed`, (t) => {
		const { root, ui, run } = project(t, ['badge', name]);
		const done = run('button');
		assert.notEqual(done.status, 0);
		assert.match(done.stderr, /not a plain name/);
		assert.equal(readFileSync(join(root, 'frontend/src/components/own/kept.txt'), 'utf8'), 'kept');
		assert.ok(existsSync(join(ui, 'badge/index.ts')));
		assert.equal(existsSync(join(ui, 'button')), false);
	});
}
