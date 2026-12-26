// The ruleset on main names checks that the workflows still produce (issue #485, roadmap #5 milestone 1.7).
// Reads repository files only: no git, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = new URL('../../', import.meta.url).pathname;
const ruleset = JSON.parse(readFileSync(join(root, 'docs/process/ruleset-main.json'), 'utf8'));
const rule = (type) => ruleset.rules.find((r) => r.type === type);

// The job names that the workflows report as check names. A matrix job name `Node ${{ matrix.name }}` expands per value, from a list or from the `include:` entries.
function checkNames() {
	const names = new Set();
	const dir = join(root, '.github/workflows');
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.yml'))) {
		const text = readFileSync(join(dir, file), 'utf8');
		const jobs = text.slice(text.search(/^jobs:/m));
		for (const [, id, body] of jobs.matchAll(/^  ([A-Za-z0-9_-]+):\n((?:(?: {4}.*)?\n)*)/gm)) {
			const name = /^ {4}name: (.+)$/m.exec(body)?.[1].trim().replace(/^['"]|['"]$/g, '') ?? id;
			const matrix = /\$\{\{ matrix\.(\w+) \}\}/.exec(name);
			if (!matrix) { names.add(name); continue; }
			// A list value (`node: ['22', '24']`) or one value for each `include:` entry (`- name: '22'`).
			const list = new RegExp(`^ {8}${matrix[1]}: \\[(.+)\\]`, 'm').exec(body)?.[1];
			const values = list ? list.split(',') : [...body.matchAll(new RegExp(`^ {10}(?:- |  )${matrix[1]}: (.+)$`, 'gm'))].map((m) => m[1]);
			for (const value of values) names.add(name.replace(matrix[0], value.trim().replace(/^['"]|['"]$/g, '')));
		}
	}
	return names;
}

test('the ruleset targets the default branch and has no bypass', () => {
	assert.equal(ruleset.target, 'branch');
	assert.equal(ruleset.enforcement, 'active');
	assert.deepEqual(ruleset.conditions.ref_name.include, ['~DEFAULT_BRANCH']);
	assert.deepEqual(ruleset.bypass_actors, []);
	assert.ok(rule('deletion'));
	assert.ok(rule('non_fast_forward'));
});

test('a change merges only as a squash merge of a pull request', () => {
	assert.deepEqual(rule('pull_request').parameters.allowed_merge_methods, ['squash']);
	assert.equal(rule('pull_request').parameters.require_extra_approval_for_unattributed_changes, true, 'keep the live value, or a PUT resets it');
});

test('each required check is a job of a workflow and comes from GitHub Actions', () => {
	const names = checkNames();
	const required = rule('required_status_checks').parameters.required_status_checks;
	assert.deepEqual(required.map((c) => c.context), ['Node 22', 'Node 24', 'Local screenshot pipeline', 'conventional-pr-title', 'test-integrity', 'owner-paths', 'pr-fields-check', 'tier-3-gate']);
	for (const check of required) {
		assert.ok(names.has(check.context), `no workflow job reports ${check.context}`);
		assert.equal(check.integration_id, 15368, `${check.context} must come from GitHub Actions`);
	}
	assert.ok(!required.some((c) => c.context === 'review-gate'), 'review-gate stays advisory');
});

test('the required check "Local screenshot pipeline" passes only when each part passes', { skip: spawnSync('bash', ['-c', 'true']).status === 0 ? false : 'needs bash' }, () => {
	const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
	const job = ci.slice(ci.indexOf('\n  browser:\n'));
	assert.match(job, /^ {4}name: Local screenshot pipeline$/m);
	assert.deepEqual(job.match(/^ *(?:- )?if:.*$/gm), ['    if: always()'], 'GitHub counts a skipped job as passed, and a skipped step does not fail the job');
	assert.doesNotMatch(ci, /continue-on-error/);
	const needs = /^ {4}needs: \[(.+)\]$/m.exec(job)[1].split(', ');
	const jobs = [...ci.slice(ci.search(/^jobs:/m)).matchAll(/^  ([A-Za-z0-9_-]+):$/gm)].map((m) => m[1]);
	assert.deepEqual(needs, jobs.filter((id) => !['test', 'browser'].includes(id)), 'only the Node jobs report on their own');
	assert.match(job, /^ {10}RESULTS: \$\{\{ join\(needs\.\*\.result, ' '\) \}\}$/m, 'the job reads the result of each part');
	const script = job.slice(job.indexOf('run: |\n') + 7).split('\n').map((line) => line.slice(10)).join('\n');
	const passes = (results) => spawnSync('bash', ['-e', '-c', script], { env: { PATH: process.env.PATH, RESULTS: results.join(' ') } }).status === 0;
	const green = needs.map(() => 'success');
	assert.equal(passes(green), true);
	assert.equal(passes(green.slice(1)), false, 'a part without a result');
	assert.equal(passes([]), false);
	for (const [i] of needs.entries()) for (const result of ['failure', 'cancelled', 'skipped', '']) assert.equal(passes(green.with(i, result)), false, `${needs[i]}: ${result || 'empty'}`);
});
