// Runs the integration checks: every tests/integration/check-*.mjs, one child process each.
// A new check file runs in CI without a change of the workflow. This file is an owner path (scripts/process/owner-paths.txt),
// because it decides which checks run in CI and whether a failure counts.
// Usage: node tests/integration/run.mjs [--shard <n>/<count>] [--list]
//   --shard  run only part n of count. CI runs the parts on separate machines (.github/workflows/ci.yml).
//   --list   print the checks of the part and do not run them.
// A failed check does not stop the run: one run reports every failure of its part.
// Exit: 0 all checks pass, 1 a check fails, 2 usage or a part without a check.
import { readdirSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = dirname(fileURLToPath(import.meta.url));

// Seconds of the slow checks in CI (median of 12 green runs, 2026-12-25). They only balance the parts.
// A check that is not listed counts as DEFAULT_SECONDS. A wrong or missing number makes a part slower, never incomplete.
export const SECONDS = {
  'check-perf-engine.mjs': 124,
  'check-layers.mjs': 104,
  'check-store-inputs.mjs': 54,
  'check-capture-lazy-settle.mjs': 33,
  'check-consent-contract.mjs': 23,
  'check-viewer-next.mjs': 22,
  'check-capture-settlement.mjs': 19,
  'check-consumer-install.mjs': 14,
  'check-capture-allow-origins.mjs': 14,
  'check-capture-remote.mjs': 13,
  'check-capture-pin.mjs': 13,
};
const DEFAULT_SECONDS = 3;

// The same names as an integration check in scripts/process/check-test-integrity.mjs.
export function listChecks(names) {
  return names.filter(name => /^check-[^/]+\.mjs$/.test(name)).sort();
}

// Splits the checks into `count` parts of about equal time: the slowest check first, each to the shortest part.
// The result depends only on its input, so every machine computes the same split.
export function planShards(checks, count, seconds = SECONDS) {
  const cost = name => seconds[name] ?? DEFAULT_SECONDS;
  const shards = Array.from({ length: count }, () => ({ seconds: 0, checks: [] }));
  for (const name of [...checks].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1))) {
    const shard = shards.reduce((best, item) => (item.seconds < best.seconds ? item : best));
    shard.checks.push(name);
    shard.seconds += cost(name);
  }
  return shards;
}

export function parseShard(value) {
  const match = /^([1-9]\d?)\/([1-9]\d?)$/.exec(value ?? '');
  const [index, count] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
  return match && index <= count ? { index, count } : null;
}

function main(argv) {
  const at = argv.indexOf('--shard');
  const shard = at >= 0 ? parseShard(argv[at + 1]) : { index: 1, count: 1 };
  const known = argv.every((arg, i) => arg === '--list' || arg === '--shard' || (at >= 0 && i === at + 1));
  if (!shard || !known) {
    console.error('Usage: node tests/integration/run.mjs [--shard <n>/<count>] [--list]');
    return 2;
  }
  const { checks } = planShards(listChecks(readdirSync(folder)), shard.count)[shard.index - 1];
  if (!checks.length) {
    console.error(`Part ${shard.index} of ${shard.count} holds no check.`);
    return 2;
  }
  if (argv.includes('--list')) {
    console.log(checks.join('\n'));
    return 0;
  }
  const ci = process.env.GITHUB_ACTIONS === 'true';
  const results = [];
  for (const name of checks) {
    console.log(`${ci ? '::group::' : '\n== '}${name}`);
    const started = Date.now();
    const { status, signal, error } = spawnSync(process.execPath, [join(folder, name)], { stdio: 'inherit' });
    const ok = status === 0;
    if (ci) console.log('::endgroup::');
    if (!ok) console.log(`${ci ? '::error::' : ''}${name} fails (${error?.message ?? signal ?? `exit ${status}`}).`);
    results.push({ name, ok, seconds: Math.round((Date.now() - started) / 1000) });
  }
  console.log(`\nIntegration checks, part ${shard.index} of ${shard.count}:`);
  for (const { name, ok, seconds } of results) console.log(`${ok ? 'pass' : 'FAIL'} ${String(seconds).padStart(4)} s  ${name}`);
  return results.every(({ ok }) => ok) ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
