// The pure functions of scripts/process/review-plan.mjs (docs/process.md, section 4, "Size of a review").
// scripts/process/test-review-plan.mjs runs the script with a real git repository and a fake gh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isOwnerPath, parseList } from '../../scripts/process/check-owner-paths.mjs';
import { codexRecords, reviewRecords } from '../../scripts/process/carry-record.mjs';
import { authorModels, claimedTier, neededReviews, rawFiles, riskOf, sizeOf, weakened } from '../../scripts/process/review-plan.mjs';

const root = new URL('../../', import.meta.url);
const list = (name) => parseList(readFileSync(new URL(`scripts/process/${name}`, root), 'utf8'));
const file = (path, more) => ({ path, oldMode: '100644', newMode: '100644', ...more });
const risk = (files, more) => riskOf({ files, ownerPaths: list('owner-paths.txt'), highPaths: list('high-risk-paths.txt'), spec: ['docs/specification.md'], dependencyProblems: ['not proven'], ...more }).risk;

test('the risk comes from the paths, and a case that is not known is high', () => {
	assert.equal(risk([file('src/report/model.js')]), 'medium');
	assert.equal(risk([file('docs/viewer.md'), file('README.md')]), 'low');
	assert.equal(risk([file('docs/viewer.md'), file('src/report/model.js')]), 'medium');
	assert.equal(risk([file('package.json'), file('package-lock.json')], { dependencyProblems: [] }), 'low');
	for (const path of ['AGENTS.md', 'docs/vision.md', 'docs/specification.md', 'docs/adr/0099-x.md', 'src/server/live.js', 'src/report/safe.js', 'frontend/.npmrc', '.github/workflows/ci.yml', 'package.json', 'frontend/package-lock.json', 'tests/x/yarn.lock', 'Package.json', 'docs/Specification.md']) {
		assert.equal(risk([file('docs/viewer.md'), file(path)]), 'high', path);
	}
	assert.equal(risk([file('docs/viewer.md', { newMode: '120000' })]), 'high');
	assert.equal(risk([file('docs/viewer.md', { oldMode: '000000' })]), 'low');
	assert.equal(risk([]), 'high');
});

test('each path of the high-risk list exists', () => {
	const named = list('high-risk-paths.txt').filter((path) => !path.startsWith('*/'));
	assert.ok(named.length > 10);
	for (const path of named) assert.equal(existsSync(new URL(path, root)), true, path);
});

test('each source file that reads files, starts a process or takes text from outside is on a list', () => {
	const lists = [...list('owner-paths.txt'), ...list('high-risk-paths.txt')];
	const files = ['bin', 'src', 'scripts', 'frontend/src'].flatMap((folder) => readdirSync(new URL(folder, root), { recursive: true }).map((name) => `${folder}/${name.replaceAll('\\', '/')}`))
		.filter((path) => /\.(?:[cm]?js|ts|vue)$/.test(path) && !/\.(?:spec|test)\./.test(path));
	const module = /(?:from|require\(|import\()\s*['"](?:node:)?(?:fs|fs\/promises|child_process|https?|http2|net|tls|dgram|vm|worker_threads)['"]/;
	const browser = /\bfetch\(|postMessage|addEventListener\(\s*['"]message['"]|v-html|innerHTML|insertAdjacentHTML|srcdoc/;
	const missing = files.filter((path) => !isOwnerPath(path, lists)).filter((path) => {
		const text = readFileSync(new URL(path, root), 'utf8');
		return module.test(text) || (path.startsWith('frontend/') && browser.test(text));
	});
	assert.ok(files.length > 200);
	assert.deepEqual(missing, [], 'add each path to scripts/process/high-risk-paths.txt');
});

test('another sign of the author beside the trailer counts too', () => {
	const codex = ['Codex <codex@openai.com>'];
	assert.deepEqual(authorModels(codex, ['Fix the finding of Claude.\n\nCo-Authored-By: Codex <codex@openai.com>', 'codex/fix']), ['codex']);
	for (const sign of ['Written by Claude Code. Tier 3.', 'Generated with [Claude Code](https://claude.com/claude-code)', 'https://claude.ai/code/session_01ABC', 'Claude-Session: x', 'claude/fix-it']) {
		assert.deepEqual(authorModels(codex, [sign]).sort(), ['claude', 'codex'], sign);
	}
	assert.deepEqual(authorModels(['Claude <noreply@anthropic.com>'], ['Built by Codex.']), ['claude', 'codex']);
	// The template names both models, and it is no sign.
	assert.deepEqual(authorModels(codex, [readFileSync(new URL('.github/PULL_REQUEST_TEMPLATE.md', root), 'utf8')]), ['codex']);
	// A sign alone does not name the author of each commit.
	assert.equal(authorModels(['A <a@example.com>'], ['claude/fix-it']), undefined);
});

test('authorModels needs a model in each commit', () => {
	const claude = 'A <a@example.com>\nClaude <noreply@anthropic.com>';
	assert.deepEqual(authorModels([claude, claude]), ['claude']);
	assert.deepEqual(authorModels([claude, 'Codex <codex@openai.com>']), ['claude', 'codex']);
	assert.equal(authorModels([claude, 'A <a@example.com>']), undefined);
	assert.equal(authorModels([]), undefined);
});

test('claimedTier takes the highest tier of the body', () => {
	const body = (...lines) => `## Tier, principle and requirement\n\n${lines.map((line) => `- Tier: ${line}`).join('\n')}\n`;
	assert.equal(claimedTier(body('1')), 1);
	assert.equal(claimedTier(body('1', '2')), 2);
	assert.equal(claimedTier('Tier: 3'), 3);
	assert.equal(claimedTier(body('')), undefined);
	assert.equal(claimedTier(null), undefined);
});

test('one review is enough only when nothing speaks against it', () => {
	const one = { risk: 'medium', authors: ['claude'], claimed: 1 };
	assert.deepEqual(neededReviews(one).reviewers, ['codex']);
	assert.deepEqual(neededReviews({ ...one, authors: ['codex'], tiers: [1] }).reviewers, ['claude']);
	// The reviewer that is needed anyway can object: its next record decides.
	assert.deepEqual(neededReviews({ ...one, open: ['codex'] }).reviewers, ['codex']);
	for (const patch of [{ risk: 'high' }, { risk: undefined }, { authors: undefined }, { authors: ['claude', 'codex'] }, { claimed: undefined }, { claimed: 2 }, { tiers: [1, 2] }, { tiers: [3] }, { open: ['claude'] }, { carried: true }, { layer: true }]) {
		assert.deepEqual(neededReviews({ ...one, ...patch }).reviewers, ['codex', 'claude'], JSON.stringify(patch));
	}
});

test('sizeOf and rawFiles read the output of git with odd names', () => {
	assert.deepEqual(sizeOf('1\t2\ta b.js\0' + '3\t0\tc\td\0'), { lines: 6, paths: ['a b.js', 'c\td'] });
	assert.equal(sizeOf('-\t-\ta.png\0').lines, undefined);
	assert.deepEqual(rawFiles(':100644 120000 aaa bbb T\0a\nb\0'), [{ path: 'a\nb', oldMode: '100644', newMode: '120000' }]);
});

test('a delta record may raise the tier and add a requirement, and nothing else', () => {
	const earlier = { tier: 2, requirements: ['R1.1'] };
	assert.equal(weakened({ tier: 2, requirements: ['R1.1', 'R1.2'] }, earlier), undefined);
	assert.equal(weakened({ tier: 3, requirements: ['R1.1'] }, { tier: 2, requirements: ['none'] }), undefined);
	assert.match(weakened({ tier: 1, requirements: ['R1.1'] }, earlier), /tier from 2 to 1/);
	assert.match(weakened({ tier: 2, requirements: ['none'] }, earlier), /R1\.1/);
});

test('a failed Codex run voids the Codex records and not a Claude record', () => {
	const comment = (id, body) => ({ id, html_url: `u${id}`, author_association: 'OWNER', created_at: `${id}`, updated_at: `${id}`, body });
	const claude = comment(1, '<!-- agent:review -->\n```json\n{"mode":"pr","reviewer":"claude"}\n```');
	const failure = comment(2, '<!-- agent:review -->\nThe Codex gate did not finish on `abc` in a cloud session.');
	assert.equal(codexRecords([claude, failure])[0].ok, false);
	assert.deepEqual(reviewRecords([claude, failure], 'claude').map((entry) => entry.id), [1]);
	// Any other text that does not parse can be a record of this reviewer.
	assert.deepEqual(reviewRecords([claude, comment(3, '<!-- agent:review -->\nbroken')], 'claude').map((entry) => entry.id), [3, 1]);
});
