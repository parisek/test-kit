#!/usr/bin/env node
// Tests of review-plan.mjs with a real git repository and a fake gh. Run by test.sh. No network.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const T = realpathSync(mkdtempSync(join(tmpdir(), 'test-review-plan-')));
process.on('exit', () => rmSync(T, { recursive: true, force: true }));
const WT = join(T, 'wt');
const RUN = join(T, 'run');
const API = join(T, 'api');
let failed = 0;
const report = (ok, name, detail) => { console.log(`${ok ? 'ok  ' : 'FAIL'} plan: ${name}${ok ? '' : `: ${detail}`}`); if (!ok) failed = 1; };

const git = (...args) => execFileSync('git', ['-C', WT, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const put = (path, text) => { mkdirSync(dirname(join(WT, path)), { recursive: true }); writeFileSync(join(WT, path), text); };
const CLAUDE = '\n\nCo-Authored-By: Claude <noreply@anthropic.com>';
// commit: writes the files, commits them and gives the SHA.
function commit(files, message = `change${CLAUDE}`) {
	for (const [path, text] of Object.entries(files)) put(path, text);
	git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', message);
	return git('rev-parse', 'HEAD');
}
const entry = (name, version, more) => ({ version, resolved: `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`, integrity: 'sha512-a', ...more });
const packages = (run, lint) => {
	const manifest = { name: 'x', version: '1.0.0', dependencies: { run }, devDependencies: { lint } };
	return { 'package.json': JSON.stringify(manifest), 'package-lock.json': JSON.stringify({ name: 'x', version: '1.0.0', lockfileVersion: 3, packages: { '': manifest, 'node_modules/run': entry('run', run), 'node_modules/lint': entry('lint', lint, { dev: true }) } }) };
};

// main: the scripts of this checkout, the rules, a specification and two packages.
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(T, 'origin.git')]);
execFileSync('git', ['init', '-q', '-b', 'main', WT]);
git('remote', 'add', 'origin', join(T, 'origin.git'));
mkdirSync(join(WT, 'scripts/process'), { recursive: true });
for (const name of readdirSync(HERE)) if (!/^test|^fixtures$/.test(name)) cpSync(join(HERE, name), join(WT, 'scripts/process', name));
const spec = (one = 'One.', two = 'Two.') => `# Spec\n\n- R1.1 ${one}\n- R1.2 ${two}\n`;
const ruleset = JSON.stringify({ rules: [{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'Node 22' }] } }] });
const M0 = commit({
	'.agent/project.conf': 'spec = docs/specification.md\nruleset = docs/ruleset.json\n', 'docs/specification.md': spec(), 'docs/ruleset.json': ruleset, 'src/a.js': 'a\n', ...packages('1.0.0', '1.0.0'),
	...Object.fromEntries(['AGENTS.md', 'docs/process.md', 'docs/vision.md', 'docs/skills/vision-check.md'].map((path) => [path, 'rule\n'])),
}, 'base');
git('push', '-q', 'origin', 'main');
execFileSync('git', ['clone', '-q', join(T, 'origin.git'), RUN]);

mkdirSync(join(T, 'bin'));
const GH = join(T, 'bin/gh');
// Each answer is a file of $API, named by the path. A list that has no file is empty. A write fails.
writeFileSync(GH, `#!/usr/bin/env node
const { existsSync, readFileSync, renameSync } = require('node:fs');
const args = process.argv.slice(2);
if (args[0] !== 'api' || args.includes('--method') || args.includes('-X')) process.exit(1);
const path = args[1].replace('repos/{owner}/{repo}/', '').replace(/\\?.*/, '').replaceAll('/', '-');
const file = ${JSON.stringify(API)} + '/' + path;
if (/[?&]page=[2-9]/.test(args[1])) console.log('[]');
else if (existsSync(file)) {
	console.log(readFileSync(file, 'utf8'));
	// The next read gets another answer.
	if (existsSync(file + '.next')) renameSync(file + '.next', file);
}
else if (/^(issues-7-(comments|events)|commits-.*-statuses|actions-runs)$/.test(path)) console.log(args.includes('--jq') ? '' : '[]');
else process.exit(1);
`);
chmodSync(GH, 0o755);

const answer = (path, value) => writeFileSync(join(API, path), typeof value === 'string' ? value : JSON.stringify(value));
const body = (tier) => `## Tier, principle and requirement\n\n- Tier (1, 2 or 3): ${tier}\n`;
let comments;
let pull;
// pr: a fresh pull request 7 with this head, green CI and no record.
function pr(head, { tier = 1, ci = 'success', labels = [], text = '', headRepo = 'o/r', ref = 'main' } = {}) {
	rmSync(API, { recursive: true, force: true }); mkdirSync(API); comments = [];
	git('push', '-q', '-f', 'origin', `${head}:refs/heads/pr`);
	const repo = { full_name: 'o/r', default_branch: 'main' };
	pull = { state: 'open', body: body(tier) + text, labels: labels.map((name) => ({ name })), head: { sha: head, ref: 'pr', repo: { ...repo, full_name: headRepo } }, base: { ref, repo } };
	answer('pulls-7', pull);
	answer(`commits-${head}-check-runs`, `1\tNode 22\t1\t${ci}`);
}
// record: one more comment with a record. A Codex record gets the status of the gate, unless status is false.
function record(reviewer, sha, { more = {}, status = true, edited = false, at, note = '' } = {}) {
	const n = comments.length + 1;
	const time = at ?? `2099-01-01T00:0${n}:00Z`;
	const value = { mode: 'pr', reviewer, sha, verdict: 'fits', principle: 1, tier: 1, requirements: ['R1.1'], default_behavior: 'none', evidence: ['diff'], unverified: ['none'], security: 'none', unexpected_files: 'none', tests: 'present', risk: 'none', citations: ['src/a.js:1'], ...more };
	comments.push({ id: n, html_url: `u${n}`, author_association: 'OWNER', created_at: time, updated_at: edited ? '2099-02-01T00:00:00Z' : time, body: `<!-- agent:review -->\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\`\n\n- No findings.${note}` });
	answer('issues-7-comments', comments);
	if (reviewer !== 'codex' || !status) return;
	const state = value.verdict === 'fits' && value.tier < 3 ? 'success' : 'failure';
	const base = git('merge-base', 'main', sha);
	answer(`commits-${sha}-statuses`, [
		{ id: 2, context: 'review/codex', state, description: `Codex: ${value.verdict} (base ${base}, rules ${base})`, target_url: `u${n}`, created_at: time },
		{ id: 1, context: 'review/codex', state: 'pending', description: 'Codex review running', target_url: '', created_at: time.replace(/0(\d):00Z$/, (all, minute) => `0${minute - 1}:30Z`) },
	]);
}
const script = (...args) => { const run = spawnSync(process.execPath, [join(RUN, 'scripts/process/review-plan.mjs'), ...args], { cwd: RUN, encoding: 'utf8', env: { ...process.env, GH } }); return { rc: run.status, out: `${run.stdout}${run.stderr}` }; };
const OUT = join(T, 'out');
function plan(name, reviewer, want) {
	rmSync(OUT, { recursive: true, force: true });
	const { rc, out } = script('plan', '7', '--reviewer', reviewer, '--out', OUT);
	const got = existsSync(join(OUT, 'plan.json')) ? JSON.parse(readFileSync(join(OUT, 'plan.json'), 'utf8')) : {};
	const bad = Object.entries(want).filter(([key, value]) => (value instanceof RegExp ? !value.test(JSON.stringify(got[key]) ?? '') : JSON.stringify(got[key]) !== JSON.stringify(value)));
	report(rc === 0 && !bad.length, name, `exit ${rc}, ${bad.map(([key]) => `${key}: ${JSON.stringify(got[key])}`).join('; ')} ${out}`);
	return got;
}
function check(name, code, ...patterns) {
	const { rc, out } = script('check', '7');
	report(rc === code && patterns.every((pattern) => pattern.test(out)), name, `exit ${rc}, want ${code}: ${out}`);
}
const update = () => { git('push', '-q', 'origin', 'main'); execFileSync('git', ['-C', RUN, 'pull', '-q', '--ff-only']); };

// The pull request: one change, then one small fix.
git('checkout', '-q', '-b', 'pr');
const ONE = commit({ 'src/b.js': '// R1.1\n' });
const TWO = commit({ 'src/b.js': '// R1.1\nfixed\n' });
const fix = (files, message) => { git('checkout', '-q', '--detach', ONE); return commit(files, message); };
const conflict = { more: { verdict: 'conflicts' } };

pr(ONE);
plan('a first review is full, with the effort and the requirements of the diff', 'codex', { scope: 'full', effort: 'medium', full_because: /no earlier record/, requirements: ['R1.1'], dev_dependencies: false, reviews: /"reviewers":\["codex"\]/ });
report(/^3: - R1\.1 One\.$/m.test(readFileSync(join(OUT, 'spec-focus.md'), 'utf8')) && /^4-5 R1\.2 Two\.$/m.test(readFileSync(join(OUT, 'spec-index.md'), 'utf8')) && !existsSync(join(OUT, 'earlier-record.md')), 'the folder holds the index and the affected requirement', readdirSync(OUT).join());

for (const reviewer of ['codex', 'claude']) {
	pr(TWO); record(reviewer, ONE, conflict);
	plan(`a small fix gets a delta review (${reviewer})`, reviewer, { scope: 'delta', builds_on: ONE, earlier: { tier: 1, requirements: ['R1.1'], approval: false } });
	report(readFileSync(join(OUT, 'earlier-record.md'), 'utf8').includes(ONE), `the folder holds the earlier record of ${reviewer}`, 'missing');
}
plan('the record of one reviewer gives the other one no delta review', 'codex', { scope: 'full', full_because: /no earlier record/ });
plan('an open objection asks for both reviews', 'claude', { reviews: /no approval/ });
pr(TWO); record('codex', ONE, { ...conflict, status: false }); plan('a Codex record without the gate gives no delta review', 'codex', { scope: 'full', full_because: /no result of the gate/ });
pr(TWO); record('claude', ONE, { edited: true }); plan('an edited record gives no delta review', 'claude', { scope: 'full', full_because: /edited/ });
pr(ONE); record('claude', ONE); plan('a second review of the same commit is full', 'claude', { scope: 'full', full_because: /same commit/ });
pr(TWO); record('claude', ONE, { more: { layer: `#5 ${M0}` } }); plan('the record of a layer gives no delta review', 'claude', { scope: 'full', full_because: /layer/ });

const full = (name, head, because, more = {}) => { pr(head); record('claude', ONE, conflict); plan(name, 'claude', { scope: 'full', full_because: because, ...more }); };
full('a large range gets a full review', fix({ 'src/b.js': 'x\n'.repeat(201) }), /range is large/);
full('a range of many files gets a full review', fix(Object.fromEntries(Array.from({ length: 11 }, (_, n) => [`src/m${n}.js`, 'x\n']))), /range is large/);
full('a range with an owner path gets a full review', fix({ 'AGENTS.md': 'mine\n' }), /owner path AGENTS\.md/, { effort: 'high', reviews: /risk of its paths is high/ });
full('a range with a security path gets a full review', fix({ 'src/server/x.js': 'x\n' }), /high-risk path src\/server/, { effort: 'high' });
full('a range with the specification gets a full review', fix({ 'docs/specification.md': spec('Uno.') }), /the specification/, { effort: 'high', spec_changed: true });
full('a range with a runtime dependency gets a full review', fix(packages('1.0.1', '1.0.0')), /package\.json without the proof/, { effort: 'high' });
full('a range with a binary file gets a full review', fix({ 'src/x.bin': 'a\0b' }), /binary/);
git('checkout', '-q', '--detach', M0);
full('a rewritten branch gets a full review', commit({ 'src/b.js': '// R1.1\nother\n' }), /rewritten/);
// Small steps do not add up to a large change without a full review.
git('checkout', '-q', '--detach', ONE);
const S1 = commit({ 'src/c.js': 'x\n'.repeat(150) });
const S2 = commit({ 'src/c.js': 'y\n'.repeat(40) });
pr(S2); record('claude', ONE, conflict); record('claude', S1, { more: { verdict: 'conflicts', builds_on: ONE } });
plan('the limit counts all delta reviews since the full one', 'claude', { scope: 'full', full_because: /range is large: 340 lines/ });

// The merge proof. The author is Claude, so Codex is the one reviewer of a tier 1 change.
pr(TWO); record('codex', TWO); check('one approval of the other model is enough for tier 1', 0, /Reviews: codex \(tier 1, written by claude\)/);
pr(TWO); record('claude', TWO); check('the approval of the model of the author is not enough', 1, /codex: there is no Codex record/);
pr(TWO, { ci: 'failure' }); record('codex', TWO); check('red CI is not ready', 1, /not green: failure Node 22/);
pr(TWO); answer(`commits-${TWO}-check-runs`, '1\tother\t1\tsuccess'); record('codex', TWO); check('a missing required check is not ready', 1, /missing Node 22/);
pr(TWO); record('codex', TWO, { more: { tier: 2 } }); check('a reviewer that names tier 2 asks for both', 1, /a reviewer names tier 2/, /claude: there is no Claude record/);
record('claude', TWO); check('both approvals are ready', 0);
pr(TWO, { tier: 2 }); record('codex', TWO); check('a body with tier 2 asks for both', 1, /body names tier 2/);
pr(TWO, { tier: '' }); record('codex', TWO); check('a body without a tier asks for both', 1, /names no tier/);
pr(TWO); record('claude', ONE, conflict); record('codex', TWO); check('an open objection of the other model on an earlier commit asks for both', 1, /newest record of claude is no approval/);
pr(TWO); record('codex', ONE); check('a record of an earlier commit does not count', 1, /codex: #7: not carried/);
const human = fix({ 'src/b.js': '// R1.1\nhand\n' }, 'by hand');
pr(human); record('codex', human); check('a commit that names no model asks for both', 1, /does not name the model/);
const risky = fix({ 'src/server/x.js': 'x\n' });
pr(risky); record('codex', risky); check('a security path asks for both, also when the reviewer names tier 1', 1, /risk of its paths is high/, /claude: there is no Claude record/);
pr(TWO, { tier: 3 }); record('codex', TWO, { more: { verdict: 'needs-owner', tier: 3 } }); record('claude', TWO, { more: { verdict: 'needs-owner', tier: 3 } }); check('two tier 3 records give the change to the owner', 3, /The owner decides/);

// The chain of delta reviews.
const delta = { more: { builds_on: ONE } };
pr(TWO, { tier: 2 }); record('codex', TWO); record('claude', ONE, conflict); record('claude', TWO, delta); check('a delta review on a full review counts', 0);
pr(TWO, { tier: 2 }); record('codex', TWO); record('claude', TWO, delta); check('a delta review without the record below it does not count', 1, /not the one that it names/);
pr(TWO, { tier: 2 }); record('codex', TWO); record('claude', ONE, { more: { tier: 2 } }); record('claude', TWO, delta); check('a delta review does not lower the tier', 1, /lowers the tier/);
pr(TWO, { tier: 2 }); record('codex', TWO); record('claude', ONE); record('claude', TWO, { more: { builds_on: ONE, requirements: ['none'] } }); check('a delta review does not drop a requirement', 1, /drops the requirement R1\.1/);
pr(risky); record('codex', risky); record('claude', ONE); record('claude', risky, delta); check('a delta review over a security path does not count', 1, /high-risk path/);
pr(TWO); record('codex', ONE, conflict); record('codex', TWO, delta); check('a delta review of Codex counts alone for tier 1', 0);
pr(TWO); record('codex', ONE, { ...conflict, status: false }); record('codex', TWO, delta); check('a delta review of Codex on a record without the gate does not count', 1, /no result of the gate/);

// Each counted record names requirements of main, also the one below a delta review.
pr(TWO, { tier: 2 }); record('codex', TWO); record('claude', TWO, { more: { requirements: ['R999.99'] } }); check('a requirement that main does not know is no valid record', 1, /claude: .*not in the specification: R999\.99/);
pr(TWO, { tier: 2 }); record('codex', TWO); record('claude', ONE, { more: { requirements: ['R999.99'] } }); record('claude', TWO, delta); check('the same holds for the record below a delta review', 1, /not the one that it names/);

// A required check must run.
pr(TWO, { ci: 'skipped' }); record('codex', TWO); check('a skipped required check is not green', 1, /not green: did-not-run Node 22/);

// plan and check choose the reviewers from the same facts.
pr(TWO); record('codex', TWO, { more: { tier: 2 } }); plan('a tier 2 record on the head asks for both reviews in the plan too', 'codex', { reviews: /"codex","claude".*names tier 2/ });
pr(TWO); record('codex', TWO); record('codex', TWO, { note: `\n\n---\n_Carried to \`${TWO.slice(0, 7)}\` by \`scripts/process/carry-record.mjs\`._` }); plan('a carried record asks for both reviews in the plan too', 'claude', { reviews: /carried/ });

// Codex wrote the change, so a Claude approval alone is enough until something speaks against it.
const CODEX = '\n\nCo-Authored-By: Codex <codex@openai.com>';
const byCodex = fix({ 'src/b.js': '// R1.1\ncodex\n' }, `change${CODEX}`);
git('checkout', '-q', '--detach', M0);
const ALONE = commit({ 'src/b.js': '// R1.1\ncodex\n' }, `change${CODEX}`);
pr(byCodex); record('claude', byCodex); check('commits of both models ask for both', 1, /both models/);
pr(ALONE); record('claude', ALONE); check('a Claude approval alone is enough for a change of Codex', 0);
const gateStatus = (state) => answer(`commits-${ALONE}-statuses`, [{ id: 3, context: 'review/codex', state, description: 'Codex record held', target_url: '', created_at: '2099-01-01T00:09:00Z' }]);
for (const state of ['error', 'pending', 'failure']) { pr(ALONE); record('claude', ALONE); gateStatus(state); check(`a gate status ${state} on the head is not ready`, 1, new RegExp(`review/codex is ${state}`)); }
for (const label of ['gate/codex-changes', 'gate/codex-pending']) { pr(ALONE, { labels: [label] }); record('claude', ALONE); check(`the label ${label} is not ready`, 1, new RegExp(label)); }
pr(ALONE, { labels: ['gate/owner'] }); record('claude', ALONE); check('the label gate/owner gives the change to the owner', 3, /The owner decides/);
pr(ALONE, { text: '\nWritten by Claude Code.\n' }); record('claude', ALONE); check('a body that names another author than the trailer asks for both', 1, /both models/);
git('checkout', '-q', '--detach', M0);
const MIXED = commit({ 'src/b.js': '// R1.1\nmixed\n' }, `change\n\nWritten by Claude Code. Tier 3.${CODEX}`);
pr(MIXED); record('claude', MIXED); check('a commit text that names another author than its trailer asks for both', 1, /both models/);

// The guards of a run.
pr(ALONE); record('claude', ALONE); answer('pulls-7.next', { ...pull, body: body(2) }); check('a pull request that changes during the run is not ready', 1, /changed meanwhile/);
for (const [name, options, pattern] of [['a head outside this repository', { headRepo: 'x/r' }, /outside this repository/], ['another base than the default branch', { ref: 'other' }, /The base is not main/]]) {
	pr(ALONE, options); record('claude', ALONE); check(`${name} is refused`, 2, pattern);
}

// Development dependencies.
git('checkout', '-q', '--detach', M0);
const DEV = commit(packages('1.0.0', '1.1.0'));
pr(DEV); plan('an update of a development dependency is proven and has low effort', 'codex', { effort: 'low', dev_dependencies: true });
record('codex', DEV, { more: { tests: 'dev-dependencies' } }); check('the value dev-dependencies counts with the proof', 0);
git('checkout', '-q', '--detach', M0);
const RUNTIME = commit(packages('1.0.1', '1.1.0'));
pr(RUNTIME); record('codex', RUNTIME, { more: { tests: 'dev-dependencies' } }); record('claude', RUNTIME, { more: { tests: 'dev-dependencies' } });
check('the value dev-dependencies does not count for a runtime dependency', 1, /no script proved it/, /risk high/);

// main moves. Times of the records are later than each commit here.
git('checkout', '-q', 'main'); commit({ 'src/a.js': 'other\n', 'docs/specification.md': spec('One.', 'Zwei.') }, 'main'); update();
pr(TWO); record('claude', ONE, conflict); plan('a change of main outside the rules and the requirements keeps the delta review', 'claude', { scope: 'delta' });
git('checkout', '-q', '-B', 'merged', TWO); git('merge', '-q', '-m', `merge${CLAUDE}`, 'main');
const MERGED = git('rev-parse', 'HEAD');
pr(MERGED); record('claude', TWO); plan('a merge of main gets a full review', 'claude', { scope: 'full', full_because: /merge/ });
record('codex', TWO); record('codex', MERGED, { note: `\n\n---\n_Carried to \`${MERGED.slice(0, 7)}\` by \`scripts/process/carry-record.mjs\`._` });
plan('a carried record gives no delta review', 'codex', { scope: 'full', full_because: /carried/ });
git('checkout', '-q', 'main'); commit({ 'docs/specification.md': spec('Eins.', 'Zwei.') }, 'requirement'); update();
pr(TWO); record('claude', ONE, conflict); plan('a new text of a requirement of the record asks for a full review', 'claude', { scope: 'full', full_because: /text of a requirement/ });
git('checkout', '-q', 'main'); commit({ 'docs/specification.md': spec('One.', 'Zwei.'), 'docs/vision.md': 'new rule\n' }, 'rule'); update();
pr(TWO); record('claude', ONE, conflict); plan('a new rule on main asks for a full review', 'claude', { scope: 'full', full_because: /rule file changed/ });
pr(TWO, { tier: 2 }); record('codex', TWO); record('claude', ONE, { at: '2000-01-01T00:00:00Z' }); record('claude', TWO, { ...delta, at: '2000-01-02T00:00:00Z' });
check('a review from a time without a commit of main proves nothing', 1, /state of the default branch/);

writeFileSync(join(RUN, 'scripts/process/high-risk-paths.txt'), '');
{ const { rc, out } = script('check', '7'); report(rc === 2 && /differ from origin\/main/.test(out), 'scripts that differ from main do not run', `exit ${rc}: ${out}`); }
for (const args of [[], ['check'], ['plan', '7', '--reviewer', 'author', '--out', OUT], ['plan', '7', '--reviewer', 'codex'], ['check', '7', '--force']]) { const { rc } = script(...args); report(rc === 2, `usage error: ${args.join(' ') || 'no argument'}`, `exit ${rc}`); }
process.exitCode = failed;
