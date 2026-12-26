// The test-integrity check fails a pull request that weakens the tests (issue #486, roadmap #5 milestone 1.7).
// Pure functions, the text of the workflow, and runs of the script in a small git repository and through a symbolic link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTestFile, findWeakening, countTests, addedTestLines, removedTestFiles, removedTestFilesZ, evaluate, APPROVAL_LABEL } from '../../scripts/process/check-test-integrity.mjs';

test('isTestFile knows unit tests and integration checks', () => {
	assert.equal(isTestFile('tests/unit/compare.test.js'), true);
	assert.equal(isTestFile('tests/unit/x.test.mjs'), true);
	assert.equal(isTestFile('tests/integration/check-history.mjs'), true);
	assert.equal(isTestFile('tests/fixtures/report.json'), false);
	assert.equal(isTestFile('tests/helpers/lint-peers.js'), false);
	assert.equal(isTestFile('src/compare.test.js'), false);
	assert.equal(isTestFile('frontend/src/App.spec.js'), true);
	assert.equal(isTestFile('frontend/src/components/x.test.ts'), true);
	assert.equal(isTestFile('frontend/src/components/LiveView.vue'), false);
	assert.equal(isTestFile(undefined), false);
});

test('findWeakening flags skip, only and todo', () => {
	assert.deepEqual(findWeakening("test.skip('x', () => {});"), { kind: 'modifier', word: 'skip' });
	assert.deepEqual(findWeakening("\tit.only('x', () => {});"), { kind: 'modifier', word: 'only' });
	assert.deepEqual(findWeakening("describe.todo('later');"), { kind: 'modifier', word: 'todo' });
	assert.deepEqual(findWeakening("test('x', { skip: true }, () => {});"), { kind: 'option', word: 'skip' });
	assert.deepEqual(findWeakening("test('x', { only: true }, () => {});"), { kind: 'option', word: 'only' });
	assert.deepEqual(findWeakening("test('x', { timeout: 5, todo: 'later' }, () => {});"), { kind: 'option', word: 'todo' });
	assert.deepEqual(findWeakening('\tskip: true,'), { kind: 'option', word: 'skip' }, 'an option on its own line of a multi-line object');
});

test('findWeakening leaves normal lines and conditional skips alone', () => {
	assert.equal(findWeakening("test('x', () => {});"), null);
	assert.equal(findWeakening("test('x', { skip: missing.length ? 'needs git' : false }, () => {});"), null);
	assert.equal(findWeakening("const skip = (level) => hash(level);"), null);
	assert.equal(findWeakening("// test.skip('commented out') is a note"), null);
	assert.equal(findWeakening(undefined), null);
	assert.equal(findWeakening("\tif (!available) return t.skip('needs git');"), null, 'a skip inside the test body depends on the environment');
});

test('findWeakening ignores a pattern inside a string or a trailing comment', () => {
	assert.equal(findWeakening('assert.equal(findWeakening("test.skip(1)"), 1);'), null);
	assert.equal(findWeakening("const line = 'it.only(x)';"), null);
	assert.equal(findWeakening("test('x', () => {}); // test.only would narrow the run"), null);
	assert.deepEqual(findWeakening("test.skip('it.only in a title', () => {});"), { kind: 'modifier', word: 'skip' });
});

test('countTests counts lines that start a test call', () => {
	const source = [
		"import { test } from 'node:test';",
		"test('a', () => {});",
		"\ttest.skip('b', () => {});",
		"it('c', () => {});",
		"// test('d') in a comment",
		"const latest = test;",
	].join('\n');
	assert.equal(countTests(source), 3);
	assert.equal(countTests(''), 0);
	assert.equal(countTests(null), 0);
});

test('addedTestLines reads a zero-context diff and keeps only test files', () => {
	const diff = [
		'diff --git a/tests/unit/a.test.js b/tests/unit/a.test.js',
		'--- a/tests/unit/a.test.js',
		'+++ b/tests/unit/a.test.js',
		'@@ -4 +4 @@ test(',
		"-test('x', () => {});",
		"+test.skip('x', () => {});",
		'@@ -10,0 +11,2 @@',
		"+test('y', () => {});",
		"+test('z', () => {});",
		'diff --git a/tests/fixtures/f.json b/tests/fixtures/f.json',
		'--- a/tests/fixtures/f.json',
		'+++ b/tests/fixtures/f.json',
		'@@ -1 +1 @@',
		'-{}',
		'+{ "skip": true }',
		'diff --git a/tests/unit/gone.test.js b/tests/unit/gone.test.js',
		'--- a/tests/unit/gone.test.js',
		'+++ /dev/null',
		'@@ -1 +0,0 @@',
		"-test('gone', () => {});",
	].join('\n');
	assert.deepEqual(addedTestLines(diff), [
		{ file: 'tests/unit/a.test.js', line: 4, text: "test.skip('x', () => {});" },
		{ file: 'tests/unit/a.test.js', line: 11, text: "test('y', () => {});" },
		{ file: 'tests/unit/a.test.js', line: 12, text: "test('z', () => {});" },
	]);
});

test('addedTestLines reads a content line that starts with ++ as an added line', () => {
	const diff = [
		'diff --git a/tests/unit/a.test.js b/tests/unit/a.test.js',
		'--- a/tests/unit/a.test.js',
		'+++ b/tests/unit/a.test.js',
		'@@ -1,0 +2,2 @@',
		'+++ counter;',
		"+test.only('x', () => {});",
	].join('\n');
	assert.deepEqual(addedTestLines(diff).map(({ line, text }) => [line, text]), [[2, '++ counter;'], [3, "test.only('x', () => {});"]]);
});

test('removedTestFiles counts deletions and renames out of the test names', () => {
	const nameStatus = [
		'D\ttests/unit/gone.test.js',
		'D\ttests/fixtures/old.json',
		'R100\ttests/integration/check-history.mjs\ttests/integration/history-old.mjs',
		'R095\ttests/unit/a.test.js\ttests/unit/b.test.js',
		'',
	].join('\n');
	assert.deepEqual(removedTestFiles(nameStatus), ['tests/unit/gone.test.js', 'tests/integration/check-history.mjs']);
	assert.deepEqual(removedTestFiles(''), []);
});

test('addedTestLines reads a name with a space (TAB after the name) and a quoted name', () => {
	const diff = [
		'diff --git a/tests/unit/a b.test.js b/tests/unit/a b.test.js',
		'--- a/tests/unit/a b.test.js\t',
		'+++ b/tests/unit/a b.test.js\t',
		'@@ -1 +1 @@',
		"+test.skip('x', () => {});",
		'diff --git "a/tests/unit/q\\"x.test.js" "b/tests/unit/q\\"x.test.js"',
		'+++ "b/tests/unit/q\\"x.test.js"',
		'@@ -1 +1 @@',
		"+it.only('y', () => {});",
	].join('\n');
	assert.deepEqual(addedTestLines(diff).map(({ file }) => file), ['tests/unit/a b.test.js', 'tests/unit/q"x.test.js']);
});

test('removedTestFilesZ reads NUL separated name-status output', () => {
	const output = ['D', 'tests/unit/gone one.test.js', 'R100', 'tests/unit/a.test.js', 'tests/unit/a.txt', 'R100', 'tests/unit/b.test.js', 'tests/unit/c.test.js', ''].join('\0');
	assert.deepEqual(removedTestFilesZ(output), ['tests/unit/gone one.test.js', 'tests/unit/a.test.js']);
});

test('an integration check that gets a name which integration-checks.mjs does not find counts as removed', () => {
	const check = 'tests/integration/check-a.mjs';
	for (const [to, removed] of [
		['tests/integration/check-b.mjs', []], ['tests/integration/check-a.test.mjs', []], ['tests/integration/a.test.mjs', [check]],
		['tests/unit/a.test.js', [check]], ['tests/integration/sub/check-a.mjs', [check]],
	]) {
		assert.deepEqual(removedTestFiles(`R100\t${check}\t${to}`), removed, to);
		assert.deepEqual(removedTestFilesZ(['R100', check, to, ''].join('\0')), removed, to);
	}
	assert.deepEqual(removedTestFiles(`R100\ttests/unit/a.test.js\t${check}`), []);
});

test('evaluate fails a skip, a deleted test file and a lower count', () => {
	const skip = evaluate({ addedLines: [{ file: 'tests/unit/a.test.js', line: 4, text: "test.skip('x', () => {});" }], baseCount: 10, headCount: 10 });
	assert.equal(skip.ok, false);
	assert.match(skip.findings[0], /tests\/unit\/a\.test\.js:4 adds skip/);

	const deleted = evaluate({ deletedFiles: ['tests/unit/gone.test.js', 'tests/fixtures/old.json'], baseCount: 10, headCount: 9 });
	assert.equal(deleted.ok, false);
	assert.deepEqual(deleted.findings, ['deleted test file tests/unit/gone.test.js', 'the test count drops from 10 to 9']);
});

test('evaluate passes a pull request that adds a test', () => {
	const result = evaluate({ addedLines: [{ file: 'tests/unit/a.test.js', line: 11, text: "test('y', () => {});" }], baseCount: 10, headCount: 11 });
	assert.deepEqual(result, { ok: true, approved: false, findings: [] });
});

test('the owner label allows a weaker test set and still lists the findings', () => {
	const result = evaluate({ deletedFiles: ['tests/unit/gone.test.js'], baseCount: 10, headCount: 9, labels: ['security', APPROVAL_LABEL] });
	assert.equal(result.ok, true);
	assert.equal(result.approved, true);
	assert.equal(result.findings.length, 2);
	assert.equal(evaluate({ baseCount: 1, headCount: 0, labels: ['test-change-approved-not'] }).ok, false);
});

test('the workflow checks the head commit itself and runs again for a new base', () => {
	const workflow = readFileSync(new URL('../../.github/workflows/test-integrity.yml', import.meta.url), 'utf8');
	// A label that changes after the merge starts a run whose default checkout is the squash commit of main. It does not hold
	// the head, and `git` failed with "Not a valid commit name".
	assert.match(workflow, /^ {10}ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}\n {10}fetch-depth: 0$/m);
	assert.match(workflow, /^ {10}git cat-file -e "\$BASE_SHA\^\{commit\}" 2>\/dev\/null \|\| git fetch --quiet origin "\$BASE_SHA"\n[^]*git show "\$BASE_SHA:/m);
	const types = /^ {4}types: \[(.+)\]$/m.exec(workflow)[1].split(', ');
	assert.deepEqual(types.sort(), ['edited', 'labeled', 'opened', 'reopened', 'synchronize', 'unlabeled']);
	// Node is ready before the files of the pull request arrive, so nothing in them can take part in the setup.
	assert.deepEqual([...workflow.matchAll(/uses: actions\/([a-z-]+)@/g)].map((m) => m[1]), ['setup-node', 'checkout']);
});

const hasGit = spawnSync('git', ['--version']).status === 0;
test('a .gitattributes file or a git setting cannot hide an added skip', { skip: hasGit ? false : 'needs git' }, (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'test-integrity-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	// Without the environment of the caller: GIT_DIR of a hook or a rebase would lead git to the real repository.
	const options = { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1' } };
	const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], options).trim();
	const commit = (files) => {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		git('add', '-A');
		git('commit', '-q', '-m', 'x');
		return git('rev-parse', 'HEAD');
	};
	const script = fileURLToPath(new URL('../../scripts/process/check-test-integrity.mjs', import.meta.url));
	const check = (base, head) => spawnSync(process.execPath, [script, '--base', base, '--head', head], options);
	git('init', '-q');
	const base = commit({ 'tests/unit/a.test.js': "test('a', () => {});\n" });
	const same = commit({ '.gitattributes': '*.test.js -diff\n' });
	assert.equal(check(base, same).status, 0);
	const head = commit({ 'tests/unit/a.test.js': "test.skip('a', () => {});\n" });
	const plain = commit({ '.gitattributes': '' });
	const converted = commit({ '.gitattributes': '*.test.js diff=x\n' });
	for (const [tip, setting] of [[head, ''], [plain, '[diff]\n\texternal = true'], [plain, '[diff]\n\tnoprefix = true'], [converted, '[diff "x"]\n\ttextconv = true']]) {
		git('checkout', '-q', tip);
		writeFileSync(join(dir, '.gitconfig'), setting);
		const { status, stdout } = check(base, tip);
		assert.equal(status, 1, setting);
		assert.match(stdout, /a\.test\.js:1 adds skip/);
	}
});

test('the script checks also when its path holds a symbolic link', (t) => {
	// The temporary folder of macOS is such a path. The script did nothing there and passed.
	const dir = mkdtempSync(join(tmpdir(), 'test-integrity-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	symlinkSync(fileURLToPath(new URL('../../scripts/process', import.meta.url)), join(dir, 'link'));
	const { status, stderr } = spawnSync(process.execPath, [join(dir, 'link', 'check-test-integrity.mjs')], { encoding: 'utf8' });
	assert.equal(status, 2);
	assert.match(stderr, /^Usage: /);
});
