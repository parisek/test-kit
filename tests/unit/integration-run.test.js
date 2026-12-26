import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SECONDS, SKIPPED, listChecks, parseShard, planShards } from '../../scripts/process/integration-checks.mjs';

// The expected list does not use the filter of the runner.
const names = readdirSync(new URL('../integration/', import.meta.url));
const checks = names.filter(name => name.startsWith('check-') && name.endsWith('.mjs')).sort();

test('listChecks takes every check file and nothing else', () => {
  assert.deepEqual(listChecks(['run.mjs', 'check-b.v2.mjs', 'example-site-server.mjs', 'layers', 'check-a.mjs', 'check-a.test.js']), ['check-a.mjs', 'check-b.v2.mjs']);
  assert.deepEqual(listChecks(names), checks);
});

test('the parts hold each check once, for any number of parts', () => {
  for (const count of [1, 2, 3, 4, 7, 60]) {
    const parts = planShards(checks, count);
    assert.equal(parts.length, count);
    assert.deepEqual(parts.flatMap(part => part.checks).sort(), checks);
  }
});

test('the split does not depend on the order of the input and takes a check without a time', () => {
  assert.deepEqual(planShards([...checks].reverse(), 4), planShards(checks, 4));
  assert.deepEqual(planShards(['check-a.mjs', 'check-new.mjs', 'check-z.mjs'], 2, { 'check-z.mjs': 9 }).map(part => part.checks), [['check-z.mjs'], ['check-a.mjs', 'check-new.mjs']]);
});

test('every listed time belongs to a check that exists', () => {
  for (const name of Object.keys(SECONDS)) assert.ok(checks.includes(name), name);
});

test('parseShard accepts a part of a count only', () => {
  assert.deepEqual(parseShard('2/4'), { index: 2, count: 4 });
  for (const bad of ['5/4', '0/4', '1/0', '1', '', undefined, '1/4x', '-1/4']) assert.equal(parseShard(bad), null, String(bad));
});

test('the workflow runs every part of the count that it names', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const parts = [...ci.matchAll(/^ {6}SHARD: (.+)$/gm)].map(match => parseShard(match[1]));
  assert.ok(parts.length > 1 && parts.every(Boolean));
  assert.deepEqual(parts.map(part => part.index), Array.from({ length: parts[0].count }, (_, i) => i + 1));
  assert.ok(parts.every(part => part.count === parts[0].count));
  assert.equal(ci.match(/^ {4}steps: (?:&|\*)integration-steps$/gm).length, parts.length);
  assert.match(ci, /run: node scripts\/process\/integration-checks\.mjs --shard "\$SHARD"$/m);
  assert.doesNotMatch(ci, /integration\/check-/, 'the workflow names no single check');
  assert.doesNotMatch(ci.slice(ci.indexOf('\n  viewer:\n'), ci.indexOf('\n  browser:\n')), /^ *(?:- )?if:/m, 'no job or step of a part is conditional');
});

// Runs a copy of the runner in a folder with small checks. Each check writes its name to the output.
function runner(t, files) {
  const folder = mkdtempSync(join(tmpdir(), 'integration-run-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const part of ['scripts/process', 'tests/integration']) mkdirSync(join(folder, part), { recursive: true });
  const script = 'scripts/process/integration-checks.mjs';
  copyFileSync(new URL(`../../${script}`, import.meta.url), join(folder, script));
  for (const [name, code] of Object.entries(files)) writeFileSync(join(folder, 'tests/integration', name), `console.log('ran ${name}');\n${code}`);
  return (args = [], path = join(folder, script), GITHUB_ACTIONS = '', options = []) => {
    const { status, stdout } = spawnSync(process.execPath, [...options, path, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS } });
    return { status, ran: [...stdout.matchAll(/^ran (\S+)$/gm)].map(match => match[1]).sort(), stdout, folder };
  };
}

test('a failed, killed or unfinished check fails the run, and the other checks still run', t => {
  for (const code of ['process.exit(1);', 'process.exit(3);', "process.kill(process.pid, 'SIGKILL');", 'await new Promise(() => {});', "throw new Error('x');"]) {
    const { status, ran, stdout } = runner(t, { 'check-a.mjs': code, 'check-b.mjs': '' })();
    assert.equal(status, 1, code);
    assert.deepEqual(ran, ['check-a.mjs', 'check-b.mjs'], code);
    assert.match(stdout, /^FAIL +\d+ s {2}check-a\.mjs$/m);
    assert.match(stdout, /^pass +\d+ s {2}check-b\.mjs$/m);
  }
});

test('a check that cannot run is no pass, and it fails the run in CI', t => {
  const run = runner(t, { 'check-a.mjs': `process.exit(${SKIPPED});`, 'check-b.mjs': '' });
  const [local, ci] = [run(), run([], undefined, 'true')];
  assert.deepEqual([local.status, ci.status], [0, 1]);
  for (const { stdout } of [local, ci]) {
    assert.match(stdout, /^skip +\d+ s {2}check-a\.mjs$/m);
    assert.match(stdout, /^1 pass, 0 fail, 1 did not run\.$/m);
  }
  assert.match(ci.stdout, /^::error::check-a\.mjs did not run/m);
});

test('each check that skips itself says so with its exit code', () => {
  const skipping = checks.map(name => readFileSync(new URL(`../integration/${name}`, import.meta.url), 'utf8')).flatMap(text => text.match(/^.*skipped: .*process\.exit\(.*$/gm) ?? []);
  assert.ok(skipping.length >= 5);
  for (const line of skipping) assert.match(line, /process\.exit\(SKIPPED\)/);
});

test('the parts together run each check once and pass when all checks pass', t => {
  const run = runner(t, { 'check-a.mjs': '', 'check-b.mjs': '', 'check-c.mjs': '' });
  const parts = ['1/2', '2/2'].map(shard => run(['--shard', shard]));
  assert.deepEqual(parts.map(({ status }) => status), [0, 0]);
  assert.deepEqual(parts.flatMap(({ ran }) => ran).sort(), ['check-a.mjs', 'check-b.mjs', 'check-c.mjs']);
  assert.ok(parts.every(({ ran }) => ran.length < 3));
});

test('a wrong argument or an empty part is an error, and a path through a symbolic link still runs the checks', t => {
  const run = runner(t, { 'check-a.mjs': 'process.exit(1);' });
  // Part 2 of 2 holds no check here: a part that proves nothing does not pass.
  for (const args of [['--shard', '3/2'], ['--shard'], ['--shard', '1/2', '--shard'], ['--shard', '1/2', '--shard', '2/2'], ['--all'], ['--shard', '2/2']]) assert.equal(run(args).status, 2, args.join(' '));
  const { folder } = run(['--list']);
  symlinkSync(folder, join(folder, 'link'));
  // Node resolves the link of the started file, or keeps it with the option.
  for (const options of [[], ['--preserve-symlinks-main'], ['--preserve-symlinks', '--preserve-symlinks-main']]) {
    assert.equal(run([], join(folder, 'link/scripts/process/integration-checks.mjs'), '', options).status, 1, options.join(' '));
  }
  assert.notEqual(run([], pathToFileURL(join(folder, 'scripts/process/integration-checks.mjs')).href, '', ['--entry-url']).status, 0, 'a start by URL');
});
