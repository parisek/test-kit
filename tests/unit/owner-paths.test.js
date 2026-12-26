// The owner-path check fails a pull request that changes a rule file without the owner label (issue #487, roadmap #5 milestone 1.7).
// Pure functions, plus one read of the committed list and one run of each gate script through a symbolic link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseList, isOwnerPath, changedPathsZ, evaluate, APPROVAL_LABEL, DIFF_ARGS } from '../../scripts/process/check-owner-paths.mjs';

const list = parseList(readFileSync(new URL('../../scripts/process/owner-paths.txt', import.meta.url), 'utf8'));

test('parseList drops comments and blank lines', () => {
	assert.deepEqual(parseList('# head\n\ndocs/vision.md  # the vision\n.github/workflows/\n'), ['docs/vision.md', '.github/workflows/']);
	assert.deepEqual(parseList(undefined), []);
});

test('the committed list holds the paths of issue #487 and covers the check itself', () => {
	for (const path of ['.github/workflows/', 'scripts/process/', 'docs/process.md', 'docs/vision.md', 'PRODUCT.md', 'DESIGN.md', 'docs/viewer-workflow.md']) {
		assert.ok(list.includes(path), `missing ${path}`);
	}
	assert.equal(isOwnerPath('scripts/process/owner-paths.txt', list), true);
	assert.equal(isOwnerPath('scripts/process/check-owner-paths.mjs', list), true);
	assert.equal(isOwnerPath('.github/workflows/owner-paths.yml', list), true);
});

test('the list covers the instructions and skills that agents load', () => {
	for (const path of ['AGENTS.md', 'CLAUDE.md', '.claude/settings.json', '.agent/project.conf', 'docs/skills/vision-check.md', 'docs/codex-gate.md', '.github/scripts/dependabot-merge.sh', '.github/dependabot.yml', '.github/dependabot.yaml', 'CODEOWNERS', 'docs/CODEOWNERS', '.github/PULL_REQUEST_TEMPLATE/bug.md', '.agents/skills/x/SKILL.md']) {
		assert.equal(isOwnerPath(path, list), true, path);
	}
});

test('isOwnerPath matches a file exactly and a folder by prefix', () => {
	assert.equal(isOwnerPath('docs/vision.md', list), true);
	assert.equal(isOwnerPath('docs/vision.md.bak', list), false);
	assert.equal(isOwnerPath('docs/process-skills.md', list), true);
	assert.equal(isOwnerPath('docs/specification.md', list), false);
	assert.equal(isOwnerPath('docs/process/ruleset.md', list), true);
	assert.equal(isOwnerPath('.github/workflows/ci.yml', list), true);
	assert.equal(isOwnerPath('src/cli/run.js', list), false);
	assert.equal(isOwnerPath('', list), false);
	assert.equal(isOwnerPath(undefined, list), false);
});

test('changedPathsZ reads NUL separated names, also with a space', () => {
	assert.deepEqual(changedPathsZ(['src/a b.js', 'docs/vision.md', ''].join('\0')), ['src/a b.js', 'docs/vision.md']);
	assert.deepEqual(changedPathsZ(''), []);
});

test('a pull request that changes docs/vision.md without the label fails', () => {
	const result = evaluate({ files: ['docs/vision.md', 'src/cli/run.js'], patterns: list, labels: ['security'] });
	assert.deepEqual(result, { ok: false, approved: false, touched: ['docs/vision.md'] });
});

test('a pull request that changes only src/ passes', () => {
	assert.deepEqual(evaluate({ files: ['src/cli/run.js', 'src/capture/x.js'], patterns: list }), { ok: true, approved: false, touched: [] });
});

test('a rename out of an owner path counts, because both names are listed', () => {
	const result = evaluate({ files: changedPathsZ(['DESIGN.md', 'docs/design-old.md', ''].join('\0')), patterns: list });
	assert.equal(result.ok, false);
	assert.deepEqual(result.touched, ['DESIGN.md']);
});

test('the owner label allows the change and still lists the paths', () => {
	const result = evaluate({ files: ['PRODUCT.md'], patterns: list, labels: [APPROVAL_LABEL] });
	assert.deepEqual(result, { ok: true, approved: true, touched: ['PRODUCT.md'] });
	assert.equal(evaluate({ files: ['PRODUCT.md'], patterns: list, labels: ['owner-approved-not'] }).ok, false);
});

test('AGENTS.md and CLAUDE.md count in any folder, and other assistants are covered', () => {
	for (const path of ['src/AGENTS.md', 'frontend/CLAUDE.md', 'CLAUDE.md', '.github/copilot-instructions.md', '.cursor/rules/x.mdc', '.codex/config.toml', '.mcp.json', '.github/PULL_REQUEST_TEMPLATE.md']) {
		assert.equal(isOwnerPath(path, list), true, path);
	}
	assert.equal(isOwnerPath('src/NOTAGENTS.md', list), false);
});

test('the git call lists a rename with both names', () => {
	assert.ok(DIFF_ARGS.includes('--no-renames'));
	assert.ok(DIFF_ARGS.includes('-z'));
	// Without it, `ignore = all` in .gitmodules hides a submodule on an owner path.
	assert.ok(DIFF_ARGS.includes('--ignore-submodules=none'));
});

test('a folder pattern also matches the folder name, so a symlink or a submodule counts', () => {
	for (const path of ['.cursor', '.codex', '.claude', '.github/scripts', 'docs/skills']) assert.equal(isOwnerPath(path, list), true, path);
	assert.equal(isOwnerPath('.cursorx', list), false);
});

test('more agent files count, in any folder and in any case', () => {
	for (const path of ['CLAUDE.local.md', 'src/AGENTS.override.md', '.github/instructions/a.instructions.md', 'frontend/.claude/skills/x/SKILL.md', 'frontend/.claude', '.cursorrules', 'frontend/agents.md', 'Agents.md', 'DOCS/VISION.MD', 'src/.cursor/rules/a.mdc', '.github/prompts/a.prompt.md', '.github/agents/a.md', '.github/chatmodes/a.chatmode.md']) {
		assert.equal(isOwnerPath(path, list), true, path);
	}
	assert.equal(isOwnerPath('src/claude.js', list), false);
});

test('package.json is not an owner path', () => {
	// A dependency update changes it, so the label would block every such pull request (issue #495).
	assert.equal(isOwnerPath('package.json', list), false);
});

test('a gate script checks also when its path holds a symbolic link', (t) => {
	// The temporary folder of macOS is such a path. The scripts did nothing there and passed.
	const dir = mkdtempSync(join(tmpdir(), 'gate-link-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	symlinkSync(fileURLToPath(new URL('../../scripts/process', import.meta.url)), join(dir, 'link'));
	for (const name of ['check-owner-paths.mjs', 'tier3-gate.mjs', 'pr-fields.mjs']) {
		const { status, stderr } = spawnSync(process.execPath, [join(dir, 'link', name)], { encoding: 'utf8' });
		assert.equal(status, 2, name);
		assert.match(stderr, /^Usage: /, name);
	}
});

test('a program from the standard input can import a gate script', () => {
	// Node gives "-" as the name of the program. That is no file.
	for (const name of ['check-owner-paths.mjs', 'tier3-gate.mjs', 'pr-fields.mjs']) {
		const url = new URL(`../../scripts/process/${name}`, import.meta.url).href;
		const { status, stderr } = spawnSync(process.execPath, ['--input-type=module', '-'], { encoding: 'utf8', input: `import ${JSON.stringify(url)};` });
		assert.equal(status, 0, stderr);
	}
});

test('a gate script writes its last line also after a long list of owner paths', (t) => {
	// process.exit() cut the output of a full pipe, and the workflow reads the last line.
	const dir = mkdtempSync(join(tmpdir(), 'gate-long-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	// Git finds this repository by the folder only: a GIT_DIR of the caller must not redirect the commands.
	const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1' };
	const run = (command, args, input) => {
		const { status, stdout, stderr } = spawnSync(command, args, { cwd: dir, env, input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
		return { status, stdout, stderr };
	};
	const files = Array.from({ length: 10_000 }, (_, i) => `M 100644 inline docs/process/${i}.md\ndata 0\n`).join('');
	const commit = (n, parent) => `commit refs/heads/x\nmark :${n}\ncommitter a <a@example.com> ${n} +0000\ndata 0\n${parent}`;
	assert.equal(run('git', ['init', '-q', '.']).status, 0);
	assert.equal(run('git', ['fast-import', '--quiet'], `${commit(1, '')}\n${commit(2, 'from :1\n')}${files}`).status, 0);
	const [head, base] = run('git', ['rev-list', 'x']).stdout.split('\n');
	writeFileSync(join(dir, 'body.md'), '');
	for (const name of ['check-owner-paths.mjs', 'tier3-gate.mjs']) {
		const script = fileURLToPath(new URL(`../../scripts/process/${name}`, import.meta.url));
		// A reader that starts late, as "$(...)" can be.
		const { status, stdout } = run('bash', ['-c', 'set -o pipefail; "$@" | { sleep 1; cat; }', 'bash', process.execPath, script, '--body', 'body.md', '--base', base, '--head', head]);
		assert.equal(status, 1, name);
		assert.equal(stdout.split('\n').length, 10_002, name);
		assert.match(stdout, /The owner can allow it with the label owner-approved\.\n$/, name);
	}
	for (const name of ['check-owner-paths.mjs', 'tier3-gate.mjs', 'pr-fields.mjs']) {
		assert.doesNotMatch(readFileSync(new URL(`../../scripts/process/${name}`, import.meta.url), 'utf8'), /process\.exit\(/, name);
	}
});
