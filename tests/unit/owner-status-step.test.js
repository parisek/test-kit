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

// A repository with the commits base (the default branch) and head (touches `file`). With `layered`, a commit between them touches an
// owner path. With `foreign`, another branch has gate scripts that allow everything.
function repository(t, { file = 'src/a.js', drop, blank, layered, foreign }) {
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
	if (blank) writeFileSync(join(repo, 'scripts/process', blank), '');
	git('init', '-q');
	const base = commit('README.md', 'x');
	git('update-ref', 'refs/remotes/origin/main', base);
	const layer = layered ? commit('docs/vision.md', 'layer') : base;
	const shas = { base, layer, head: commit(file, 'head') };
	if (foreign) {
		git('checkout', '-q', '-b', 'foreign', base);
		for (const name of ['check-owner-paths.mjs', 'tier3-gate.mjs']) shas.foreign = commit(`scripts/process/${name}`, 'console.log("No owner path.");');
		git('checkout', '-q', '--detach', shas.head);
	}
	return { dir, repo, shas };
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

// pulls: the answers of the pull request API for #7, one for each read. The last one repeats. onLayer: the base is the layer.
// others: the lists of the other open pull requests, one for each read. The list of the API holds #7 too. page2: it is on the second page.
// fail: 'write' fails each write, 'read N' fails the read N of #7, 'cancel N' stops the step during it, 'list' fails the list, 'empty' and 'empty list' answer with nothing.
function run(t, context, { pulls, others = [[]], fail = '', fork = false, ...setup }) {
	const { dir, repo, shas } = repository(t, { ...setup, layered: [...pulls, ...others.flat()].some((pull) => pull.onLayer), foreign: pulls.some((pull) => pull.base === 'foreign') });
	if (pulls.some((pull) => pull.base === 'moved')) shas.moved = moveBase(dir, repo);
	const answer = ({ number = 7, state = 'open', head = shas.head, body = '- Tier (1, 2 or 3): 2', labels = [], base, onLayer }) => ({
		number, state, head: { sha: head }, base: { sha: shas[base] ?? base ?? (onLayer ? shas.layer : shas.base) }, body, labels: labels.map((name) => ({ name })),
	});
	pulls.forEach((pull, i) => writeFileSync(join(dir, `pull-${i + 1}.json`), JSON.stringify(answer(pull))));
	others.forEach((list, i) => writeFileSync(join(dir, `list-${i + 1}.json`), JSON.stringify([[answer(pulls[0]), ...list.filter((pull) => !pull.page2).map(answer)], list.filter((pull) => pull.page2).map(answer)])));
	writeFileSync(join(dir, 'bin/gh'), `#!/usr/bin/env bash
set -euo pipefail
cd ${JSON.stringify(dir)}
fail=${JSON.stringify(fail)}
filter="\${@: -1}"
if [[ $2 == repos/o/r/pulls/7 && $fail == empty || $2 == *state=open* && $fail == 'empty list' ]]; then exit 0; fi
n=$(( $(cat reads 2>/dev/null || echo 0) + 1 ))
if [[ $2 == repos/o/r/pulls/7 && $fail != "read $n" ]]; then
	echo "$n" > reads
	[[ $fail != "cancel $n" ]] || kill -TERM "$STEP_PID"
	[ -f "pull-$n.json" ] || n=${pulls.length}
	jq -c "$filter" "pull-$n.json"
elif [[ $2 == 'repos/o/r/pulls?state=open&per_page=100' && $fail != list ]]; then
	n=$(cat reads 2>/dev/null || echo 1)
	[ -f "list-$n.json" ] || n=${others.length}
	pages='.[0]'
	[[ " $* " != *' --paginate '* ]] || pages='.[]'
	jq -c "$pages | $filter" "list-$n.json"
elif [[ $2 == repos/o/r/statuses/${shas.head} && $fail != write ]]; then
	printf '%s\\n' "$@" | grep -E '^(context|state)=' | cut -d= -f2 | paste -sd ' ' - >> posts
	printf '%s\\n' "$@" | sed -n 's/^description=//p' >> texts
else echo "gh: HTTP 502" >&2; exit 1; fi
`);
	chmodSync(join(dir, 'bin/gh'), 0o755);
	const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', `export STEP_PID=$$\n${scriptOf(JOBS[context])}`], {
		cwd: repo, encoding: 'utf8',
		env: {
			PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOME: dir, RUNNER_TEMP: join(dir, 'temp'), GH_TOKEN: 'x', REPO: 'o/r', NUMBER: '7', HEAD_SHA: shas.head,
			RUN_URL: 'https://example.com', FORK: String(fork), DEFAULT_BRANCH: 'main', CONTEXT: envOf(JOBS[context], 'CONTEXT'), CHECK: envOf(JOBS[context], 'CHECK'),
		},
	});
	const [posts, texts] = ['posts', 'texts'].map((name) => existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8').trim().split('\n') : []);
	return { code: result.status, posts, texts, log: result.stdout + result.stderr };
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

test('a label, a body or a base that changes during the run counts: before the write only the new state is written, after it a second write follows', options, (t) => {
	const approved = { labels: ['owner-approved'] };
	for (const context of Object.keys(JOBS)) {
		for (const [before, after, file] of [
			[approved, {}, 'AGENTS.md'], [{}, approved, 'AGENTS.md'],
			// The base moves from a lower layer to main, so the owner path of the layer now belongs to this pull request.
			[{ onLayer: true }, {}],
		]) {
			const [old, now] = before === approved || before.onLayer ? ['success', 'pending'] : ['pending', 'success'];
			assert.deepEqual(states(t, context, { pulls: [before, after], file }), [now], 'the read before the write');
			assert.deepEqual(states(t, context, { pulls: [before, before, after], file }), [old, now], 'the read after the write');
			assert.deepEqual(states(t, context, { pulls: [before, after, before], file }), [old], 'a change that is taken back');
		}
	}
	assert.deepEqual(states(t, 'tier-3-gate', { pulls: [{}, { body: tier3 }] }), ['pending']);
});

test('jobs for one head write one after the other, and no waiting job is cancelled', () => {
	for (const [context, text] of Object.entries(JOBS)) {
		assert.ok(text.includes(`\n    concurrency:\n      group: ${context}-\${{ github.event.pull_request.head.sha }}\n      queue: max\n    `), context);
		assert.doesNotMatch(text, /cancel-in-progress/);
	}
});

test('open pull requests with the same head share the status: it is green only when none waits', options, (t) => {
	// #7 is on a layer, so only #8 brings the owner path of the layer to main.
	const own = { onLayer: true };
	const waiting = { number: 8 };
	for (const context of Object.keys(JOBS)) {
		assert.deepEqual(states(t, context, { pulls: [own], others: [[waiting]] }), ['pending']);
		assert.deepEqual(states(t, context, { pulls: [own], others: [[{ ...waiting, labels: ['owner-approved'] }]] }), ['success']);
		assert.deepEqual(states(t, context, { pulls: [own], others: [[{ ...waiting, head: 'a'.repeat(40) }]] }), ['success'], 'another head');
		assert.deepEqual(states(t, context, { pulls: [own], others: [[], [waiting]] }), ['pending'], 'it arrives before the write');
		assert.deepEqual(states(t, context, { pulls: [own], others: [[], [], [waiting]] }), ['success', 'pending'], 'it arrives during the write');
		assert.deepEqual(states(t, context, { pulls: [own], others: [[{ ...waiting, page2: true }]] }), ['pending'], 'the second page of the list');
		const { texts } = run(t, context, { pulls: [{}], others: [[{ number: 9, ...own }, waiting]] });
		assert.deepEqual(texts, ['Waits for the owner: label owner-approved on #7 #8.']);
	}
	assert.deepEqual(states(t, 'tier-3-gate', { pulls: [{}], others: [[{ number: 8, body: tier3 }]] }), ['pending']);
});

test('the text of the status fits the limit of GitHub', options, (t) => {
	const { code, texts } = run(t, 'owner-paths', { pulls: [{}], others: [Array.from({ length: 6 }, (_, i) => ({ number: 1e15 + i }))], file: 'AGENTS.md' });
	assert.equal(code, 0);
	assert.equal(texts[0].length, 140);
});

test('a pull request that is closed or has a newer head does not hold an open one', options, (t) => {
	for (const context of Object.keys(JOBS)) {
		for (const pull of [{ state: 'closed' }, { head: 'b'.repeat(40) }]) {
			const gone = { pulls: [pull], file: 'AGENTS.md' };
			assert.deepEqual(states(t, context, { ...gone, others: [[{ number: 8, labels: ['owner-approved'] }]] }), ['success']);
			assert.deepEqual(states(t, context, gone), ['pending'], 'no other one has this head');
			const approved = { ...gone, pulls: [{ ...pull, labels: ['owner-approved'] }] };
			assert.deepEqual(states(t, context, { ...approved, others: [[{ number: 8, head: 'a'.repeat(40) }]] }), ['success'], 'one with another head does not count');
		}
	}
});

test('the gate scripts come from the default branch, not from the base branch', options, (t) => {
	for (const context of Object.keys(JOBS)) assert.deepEqual(states(t, context, { pulls: [{ base: 'foreign' }], file: 'AGENTS.md' }), ['pending']);
});

test('a base commit that the checkout lacks is fetched', options, (t) => {
	for (const context of Object.keys(JOBS)) assert.deepEqual(states(t, context, { pulls: [{ base: 'moved' }], file: 'AGENTS.md' }), ['pending']);
});

test('a check that cannot run fails the job, so an older green status does not count', options, (t) => {
	for (const context of Object.keys(JOBS)) {
		const approved = [{ labels: ['owner-approved'] }];
		for (const [setup, expected] of [
			[{ fail: 'read 1' }, ['error']], [{ fail: 'write' }, []], [{ fail: 'empty' }, ['error']], [{ fail: 'list' }, ['error']], [{ fail: 'empty list' }, ['error']], [{ drop: 'check-owner-paths.mjs' }, ['error']], [{ drop: 'owner-paths.txt' }, ['error']],
			[{ blank: envOf(JOBS[context], 'CHECK') }, ['error']],
			[{ fail: 'read 2' }, ['error']],
			// The run wrote `success`. It cannot see if the state changed since then.
			[{ fail: 'read 3' }, ['success', 'error']], [{ fail: 'cancel 3' }, ['success', 'error']],
			// The check of another pull request with the same head cannot run.
			[{ others: [[{ number: 8, base: 'f'.repeat(40), labels: ['owner-approved'] }]] }, ['error']],
		]) {
			const { code, posts, log } = run(t, context, { pulls: approved, ...setup });
			if (setup.fail?.startsWith('empty')) assert.match(log, /The API gave no pull request\./, setup.fail);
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
	const decide = text.slice(text.indexOf('    code=0'), text.indexOf('  done 3<<<')).replace(/"\$RUNNER_TEMP\/scripts\/process\/\$CHECK"[^)]*\)/, '"$CRASH")');
	const { status, stdout } = spawnSync('bash', ['-eo', 'pipefail', '-c', decide], { encoding: 'utf8', env: { PATH: process.env.PATH, CRASH: crash, CHECK: 'x.mjs', number: '7' } });
	assert.equal(status, 1);
	assert.match(stdout, /::error::x\.mjs did not finish for #7 \(exit 1\)/);
});

test('both jobs run the same step, name their status as themselves and keep the token from the scripts', () => {
	assert.equal(scriptOf(JOBS['owner-paths']), scriptOf(JOBS['tier-3-gate']));
	assert.match(scriptOf(JOBS['owner-paths']), /env -u GH_TOKEN node/);
	for (const [context, text] of Object.entries(JOBS)) {
		assert.match(text, new RegExp(`^ {4}name: ${context}$`, 'm'));
		assert.equal(envOf(text, 'CONTEXT'), context);
		for (const name of ['HEAD_SHA', 'ref']) assert.match(text, new RegExp(`^ {10}${name}: \\$\\{\\{ github\\.event\\.pull_request\\.head\\.sha \\}\\}$`, 'm'));
		assert.equal(envOf(text, 'DEFAULT_BRANCH'), '${{ github.event.repository.default_branch }}');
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
	const green = [{ context: 'tier-3-gate', state: 'success' }, { context: 'owner-paths', state: 'success' }];
	const merge = (statuses) => {
		writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash
case "$2" in
	*/pulls\\?*) echo '${JSON.stringify([pull])}' ;;
	*/commits\\?*) echo '${JSON.stringify([commit])}' ;;
	*/check-runs*) echo '{"check_runs":[]}' ;;
	*/actions/runs*) echo '{"workflow_runs":[]}' ;;
	*/commits/abc/status\\?*) echo '${JSON.stringify({ statuses })}' ;;
	*) echo "unexpected: $*" >&2; exit 1 ;;
esac
`);
		chmodSync(join(dir, 'gh'), 0o755);
		const env = { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', REQUIRED_WORKFLOWS: 'CI', DRY_RUN: '1' };
		return spawnSync('bash', [join(root, '.github/scripts/dependabot-merge.sh'), 'dependabot/npm_and_yarn/a-1', 'abc'], { encoding: 'utf8', env }).stdout;
	};
	const waits = /^SKIP: #5 lacks a commit status of the owner gate, or has one that is not green/;
	for (const state of ['pending', 'failure', 'error']) assert.match(merge([green[0], { context: 'owner-paths', state }]), waits);
	for (const missing of [[], [green[0]], [green[1]], undefined]) assert.match(merge(missing), waits, 'a check that did not run');
	assert.match(merge([...green, { context: 'review/codex', state: 'failure' }]), waits, 'another status');
	assert.match(merge([...green, { context: 'review/codex', state: 'success' }]), /^SKIP: #5 has no finished/);
	assert.match(merge(green), /^SKIP: #5 has no finished, successful run of the workflow "CI"/, 'the next rule');
	assert.match(readFileSync(join(root, '.github/workflows/dependabot-merge.yml'), 'utf8'), /^ {6}statuses: read$/m);
});
