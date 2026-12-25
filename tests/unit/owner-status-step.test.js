// Runs the last step of the jobs owner-paths and tier-3-gate with bash, the real check scripts, a small git repository and a stub for gh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(join(root, '.github/workflows', file), 'utf8');
// The text of a job: from its key to the next job.
function job(file, id) {
	const text = read(file);
	const start = text.indexOf(`\n  ${id}:\n`);
	const rest = text.slice(start + 1);
	const next = rest.slice(1).search(/^ {2}[A-Za-z0-9_-]+:$/m);
	return next < 0 ? rest : rest.slice(0, next + 1);
}
const JOBS = { 'owner-paths': job('owner-paths.yml', 'owner-paths'), 'tier-3-gate': job('pr-fields.yml', 'tier-3-gate') };
const scriptOf = (text) => text.slice(text.lastIndexOf('run: |\n') + 7).split('\n').map((line) => line.slice(10)).join('\n').trimEnd();
const envOf = (text, name) => new RegExp(`^ {10}${name}: (.+)$`, 'm').exec(text)?.[1];

const missing = ['bash', 'git', 'jq'].filter((tool) => spawnSync(tool, ['--version']).status !== 0);
const options = { skip: missing.length ? `needs ${missing.join(', ')}` : false };

// git in `cwd`, without the environment of the caller: GIT_DIR of a hook or a rebase would lead git to the real repository.
const gitIn = (cwd) => (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' } }).trim();

// A repository with the commits base and head (touches `file`). With `layered`, a commit between them touches an owner path.
function repository(t, { file = 'src/a.js', drop, layered }) {
	const dir = mkdtempSync(join(tmpdir(), 'owner-status-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const repo = join(dir, 'repo');
	const git = gitIn(repo);
	const commit = (path, text) => {
		mkdirSync(dirname(join(repo, path)), { recursive: true });
		writeFileSync(join(repo, path), text);
		git('add', '-A');
		git('commit', '-q', '-m', path);
		return git('rev-parse', 'HEAD');
	};
	mkdirSync(join(dir, 'bin'), { recursive: true });
	cpSync(join(root, 'scripts/process'), join(repo, 'scripts/process'), { recursive: true });
	if (drop) rmSync(join(repo, 'scripts/process', drop));
	git('init', '-q');
	const base = commit('README.md', 'x');
	const layer = layered ? commit('docs/vision.md', 'layer') : base;
	return { dir, repo, shas: { base, layer, head: commit(file, 'head') } };
}

// A commit on top of the base that only the remote of the repository holds.
function moveBase(dir, repo) {
	const remote = join(dir, 'remote');
	gitIn(dir)('clone', '-q', repo, remote);
	const git = gitIn(remote);
	git('checkout', '-q', '-b', 'moved', 'HEAD~1');
	git('commit', '-q', '--allow-empty', '-m', 'moved');
	git('config', 'uploadpack.allowAnySHA1InWant', 'true');
	gitIn(repo)('remote', 'add', 'origin', remote);
	return git('rev-parse', 'HEAD');
}

// pulls: the answers of the pull request API, one for each read. The last one repeats. onLayer: the base is the layer.
// fail: 'write' fails each write, 'read N' fails the read N, 'empty' answers a read with nothing.
function run(t, context, { pulls, fail, fork = false, ...setup }) {
	const { dir, repo, shas } = repository(t, { ...setup, layered: pulls.some((pull) => pull.onLayer) });
	if (pulls.some((pull) => pull.base === 'moved')) shas.moved = moveBase(dir, repo);
	pulls.forEach((pull, i) => writeFileSync(join(dir, `pull-${i + 1}.json`), JSON.stringify({
		base: { sha: shas[pull.base] ?? pull.base ?? (pull.onLayer ? shas.layer : shas.base) }, body: pull.body ?? '- Tier (1, 2 or 3): 2', labels: (pull.labels ?? []).map((name) => ({ name })),
	})));
	writeFileSync(join(dir, 'bin/gh'), `#!/usr/bin/env bash
set -euo pipefail
cd ${JSON.stringify(dir)}
if [[ $2 == repos/o/r/pulls/7 && ${JSON.stringify(fail ?? '')} == empty ]]; then exit 0; fi
n=$(( $(cat reads 2>/dev/null || echo 0) + 1 ))
if [[ $2 == repos/o/r/pulls/7 && ${JSON.stringify(fail ?? '')} != "read $n" ]]; then
	echo "$n" > reads
	[ -f "pull-$n.json" ] || n=${pulls.length}
	jq -c "$4" "pull-$n.json"
elif [[ $2 == repos/o/r/statuses/${shas.head} && ${JSON.stringify(fail ?? '')} != write ]]; then
	printf '%s\\n' "$@" | grep -E '^(context|state)=' | cut -d= -f2 | paste -sd ' ' - >> posts
else echo "gh: HTTP 502" >&2; exit 1; fi
`);
	chmodSync(join(dir, 'bin/gh'), 0o755);
	const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', scriptOf(JOBS[context])], {
		cwd: repo, encoding: 'utf8',
		env: {
			PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOME: dir, RUNNER_TEMP: join(dir, 'temp'), GH_TOKEN: 'x', REPO: 'o/r', NUMBER: '7', HEAD_SHA: shas.head,
			RUN_URL: 'https://example.com', FORK: String(fork), CONTEXT: envOf(JOBS[context], 'CONTEXT'), CHECK: envOf(JOBS[context], 'CHECK'),
		},
	});
	const posts = existsSync(join(dir, 'posts')) ? readFileSync(join(dir, 'posts'), 'utf8').trim().split('\n') : [];
	return { code: result.status, posts, log: result.stdout + result.stderr };
}
// The states that a run writes, when the job passes.
function states(t, context, setup) {
	const { code, posts, log } = run(t, context, setup);
	assert.equal(code, 0, log);
	return posts.map((line) => { assert.ok(line.startsWith(`${context} `), line); return line.slice(context.length + 1); });
}
const tier3 = '- Tier (1, 2 or 3): 3';

test('a change that needs no owner is green', options, (t) => {
	for (const context of Object.keys(JOBS)) assert.deepEqual(states(t, context, { pulls: [{}] }), ['success']);
});

test('an owner path without the label waits, and the job does not fail', options, (t) => {
	for (const context of Object.keys(JOBS)) assert.deepEqual(states(t, context, { pulls: [{ labels: ['gate/codex-pending'] }], file: 'AGENTS.md' }), ['pending']);
});

test('a Tier 3 body without an owner path waits on tier-3-gate only', options, (t) => {
	assert.deepEqual(states(t, 'owner-paths', { pulls: [{ body: tier3 }] }), ['success']);
	assert.deepEqual(states(t, 'tier-3-gate', { pulls: [{ body: tier3 }] }), ['pending']);
});

test('the owner label turns both green', options, (t) => {
	for (const context of Object.keys(JOBS)) assert.deepEqual(states(t, context, { pulls: [{ body: tier3, labels: ['owner-approved'] }], file: 'AGENTS.md' }), ['success']);
});

test('a label, a body or a base that changes during the run is seen after the write', options, (t) => {
	for (const context of Object.keys(JOBS)) {
		assert.deepEqual(states(t, context, { pulls: [{ labels: ['owner-approved'] }, {}], file: 'AGENTS.md' }), ['success', 'pending']);
		// The base moves from a lower layer to main, so the owner path of the layer now belongs to this pull request.
		assert.deepEqual(states(t, context, { pulls: [{ onLayer: true }, {}] }), ['success', 'pending']);
	}
	assert.deepEqual(states(t, 'tier-3-gate', { pulls: [{}, { body: tier3 }] }), ['success', 'pending']);
});

test('a base commit that the checkout lacks is fetched', options, (t) => {
	for (const context of Object.keys(JOBS)) assert.deepEqual(states(t, context, { pulls: [{ base: 'moved' }], file: 'AGENTS.md' }), ['pending']);
});

test('a check that cannot run fails the job, so an older green status does not count', options, (t) => {
	for (const context of Object.keys(JOBS)) {
		const approved = [{ labels: ['owner-approved'] }];
		for (const [setup, expected] of [
			[{ fail: 'read 1' }, ['error']], [{ fail: 'write' }, []], [{ fail: 'empty' }, ['error']], [{ drop: 'check-owner-paths.mjs' }, ['error']], [{ drop: 'owner-paths.txt' }, ['error']],
			// The run wrote `success`. It cannot see if a newer run wrote `pending` before that.
			[{ fail: 'read 2' }, ['success', 'error']],
		]) {
			const { code, posts } = run(t, context, { pulls: approved, ...setup });
			assert.notEqual(code, 0, JSON.stringify(setup));
			assert.deepEqual(posts, expected.map((state) => `${context} ${state}`), JSON.stringify(setup));
		}
		const unknown = run(t, context, { pulls: [{ base: 'f'.repeat(40), labels: ['owner-approved'] }] });
		assert.notEqual(unknown.code, 0, 'a base commit that git cannot fetch');
	}
});

test('for a head in a fork the job alone decides and writes no status', options, (t) => {
	for (const context of Object.keys(JOBS)) {
		for (const [setup, green] of [[{ pulls: [{}] }, true], [{ pulls: [{}], file: 'AGENTS.md' }, false], [{ pulls: [{ labels: ['owner-approved'] }], file: 'AGENTS.md' }, true]]) {
			const { code, posts, log } = run(t, context, { ...setup, fork: true });
			assert.equal(code === 0, green, log);
			assert.deepEqual(posts, []);
		}
	}
});

test('a check script that crashes is a failed job, not a missing label', options, (t) => {
	const text = scriptOf(JOBS['owner-paths']);
	assert.match(text, /The owner can allow it with the label owner-approved\./);
	const { dir } = repository(t, {});
	const crash = join(dir, 'crash.mjs');
	writeFileSync(crash, 'throw new Error("broken");');
	const decide = text.slice(text.indexOf('  code=0')).replace(/"\$RUNNER_TEMP\/scripts\/process\/\$CHECK"[^)]*\)/, '"$CRASH")').replace(/ {2}# The token of a fork[^]*$/, '');
	const { status, stdout } = spawnSync('bash', ['-eo', 'pipefail', '-c', decide], { encoding: 'utf8', env: { PATH: process.env.PATH, CRASH: crash, CHECK: 'x.mjs' } });
	assert.equal(status, 1);
	assert.match(stdout, /::error::x\.mjs did not finish \(exit 1\)/);
});

test('both jobs run the same step, name their status as themselves and keep the token from the scripts', () => {
	assert.equal(scriptOf(JOBS['owner-paths']), scriptOf(JOBS['tier-3-gate']));
	assert.match(scriptOf(JOBS['owner-paths']), /env -u GH_TOKEN node/);
	for (const [context, text] of Object.entries(JOBS)) {
		assert.match(text, new RegExp(`^ {4}name: ${context}$`, 'm'));
		assert.equal(envOf(text, 'CONTEXT'), context);
		for (const name of ['HEAD_SHA', 'ref']) assert.match(text, new RegExp(`^ {10}${name}: \\$\\{\\{ github\\.event\\.pull_request\\.head\\.sha \\}\\}$`, 'm'));
		assert.equal(envOf(text, 'FORK'), '${{ github.event.pull_request.head.repo.full_name != github.repository }}');
		assert.doesNotMatch(text, /continue-on-error/);
	}
	// Node is ready before the files of the pull request arrive, so nothing in them can take part in the setup.
	for (const text of [...Object.values(JOBS), job('pr-fields.yml', 'pr-fields-check')]) assert.deepEqual([...text.matchAll(/uses: actions\/([a-z-]+)@/g)].map((m) => m[1]), ['setup-node', 'checkout']);
	assert.equal(envOf(JOBS['owner-paths'], 'CHECK'), 'check-owner-paths.mjs');
	assert.equal(envOf(JOBS['tier-3-gate'], 'CHECK'), 'tier3-gate.mjs');
	assert.match(read('owner-paths.yml'), /^permissions:\n {2}contents: read\n {2}pull-requests: read\n {2}statuses: write\n\n/m);
	assert.match(JOBS['tier-3-gate'], /^ {4}permissions:\n {6}contents: read\n {6}pull-requests: read\n {6}statuses: write\n {4}steps:/m);
	// The label and a change of the base start both checks.
	for (const file of ['owner-paths.yml', 'pr-fields.yml']) {
		const types = /^ {4}types: \[(.+)\]$/m.exec(read(file))[1].split(', ');
		for (const type of ['opened', 'edited', 'synchronize', 'reopened', 'labeled', 'unlabeled']) assert.ok(types.includes(type), `${file}: ${type}`);
	}
});

test('dependabot-merge skips a pull request whose commit status waits for the owner', options, (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'dependabot-merge-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const bot = { login: 'dependabot[bot]', type: 'Bot' };
	const pull = { number: 5, title: 'chore(deps): bump a', user: bot, draft: false, state: 'open', base: { ref: 'main' }, head: { sha: 'abc', repo: { full_name: 'o/r' } } };
	const commit = { author: bot, committer: { login: 'web-flow' }, commit: { verification: { verified: true }, message: 'update-type: version-update:semver-patch' } };
	const merge = (state) => {
		writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash
case "$2" in
	*/pulls\\?*) echo '${JSON.stringify([pull])}' ;;
	*/commits\\?*) echo '${JSON.stringify([commit])}' ;;
	*/check-runs*) echo '{"check_runs":[]}' ;;
	*/actions/runs*) echo '{"workflow_runs":[]}' ;;
	*/commits/abc/status\\?*) echo '{"statuses":[{"context":"tier-3-gate","state":"success"},{"context":"owner-paths","state":"${state}"}]}' ;;
	*) echo "unexpected: $*" >&2; exit 1 ;;
esac
`);
		chmodSync(join(dir, 'gh'), 0o755);
		const env = { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', REQUIRED_WORKFLOWS: 'CI', DRY_RUN: '1' };
		return spawnSync('bash', [join(root, '.github/scripts/dependabot-merge.sh'), 'dependabot/npm_and_yarn/a-1', 'abc'], { encoding: 'utf8', env }).stdout;
	};
	for (const state of ['pending', 'failure', 'error']) assert.match(merge(state), /^SKIP: #5 has a commit status that is not green/);
	assert.match(merge('success'), /^SKIP: #5 has no finished, successful run of the workflow "CI"/, 'the next rule');
	assert.match(readFileSync(join(root, '.github/workflows/dependabot-merge.yml'), 'utf8'), /^ {6}statuses: read$/m);
});
