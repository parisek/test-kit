// pr-fields-check and tier-3-gate (roadmap #5, milestone 1.7, issue #491). Pure functions: no git, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkFields, fieldValue, principleCount } from '../../scripts/process/pr-fields.mjs';
import { evaluate } from '../../scripts/process/tier3-gate.mjs';
import { parseList } from '../../scripts/process/check-owner-paths.mjs';
import { requirementIdsFrom } from '../../scripts/process/records.mjs';

const root = new URL('../../', import.meta.url).pathname;
const read = (path) => readFileSync(join(root, path), 'utf8');
const principles = principleCount(read('docs/vision.md'));
const requirementIds = requirementIdsFrom(read('docs/specification.md'));
const patterns = parseList(read('scripts/process/owner-paths.txt'));

const body = ({ tier = '2', principle = '8', requirement = 'R13.46' } = {}) => [
	'## Tier, principle and requirement',
	'',
	'<!-- docs/process.md, section 3. Fill in each line. -->',
	'',
	`- Tier (1, 2 or 3): ${tier}`,
	`- Principle (number from \`docs/vision.md\`): ${principle}`,
	`- Requirement (R-number; if none applies, write "none" and one reason): ${requirement}`,
].join('\n');

test('the vision has a numbered list of principles', () => {
	assert.ok(principles >= 10, `principles: ${principles}`);
});

test('a complete body passes pr-fields-check', () => {
	const result = checkFields(body(), { principles, requirementIds });
	assert.deepEqual(result.errors, []);
	assert.equal(result.tier, 2);
	assert.equal(result.principle, 8);
	assert.deepEqual(result.requirements, ['R13.46']);
});

test('acceptance: a body without "Tier" fails pr-fields-check', () => {
	const result = checkFields(body().replace(/^- Tier.*$/m, ''), { principles, requirementIds });
	assert.equal(result.ok, false);
	assert.match(result.errors.join(' '), /No "Tier" line/);
});

test('the empty template fails on all three fields', () => {
	const template = read('.github/PULL_REQUEST_TEMPLATE.md');
	const result = checkFields(template, { principles, requirementIds });
	assert.equal(result.ok, false);
	assert.equal(result.errors.length, 3, result.errors.join(' | '));
});

test('a list line outside the record section or in a code block cannot hide a field', () => {
	const owner = ['## Review focus', '', '- Tier 2 is what I hoped for, see: x', '', '```', '- Tier (1, 2 or 3): 1', '```', ''].join('\n');
	const result = checkFields(owner + body({ tier: '3' }), { principles, requirementIds });
	assert.equal(result.tier, 3);
	assert.equal(evaluate({ body: owner + body({ tier: '3' }), files: [], patterns, labels: [] }).ok, false);
});

test('a body without the record section fails', () => {
	const result = checkFields('- Tier (1, 2 or 3): 2\n- Principle: 8\n- Requirement: R13.46\n', { principles, requirementIds });
	assert.equal(result.ok, false);
	assert.match(result.errors.join(' '), /No section/);
});

test('a tier outside 1 to 3, a principle outside the list and an unknown R-number fail', () => {
	assert.match(checkFields(body({ tier: '4' })).errors.join(' '), /1, 2 or 3/);
	assert.match(checkFields(body({ principle: String(principles + 1) }), { principles }).errors.join(' '), /not in docs\/vision\.md/);
	assert.match(checkFields(body({ requirement: 'R999.1' }), { requirementIds }).errors.join(' '), /R999\.1 is not in docs\/specification\.md/);
});

test('"none" passes only with a reason', () => {
	assert.equal(checkFields(body({ requirement: 'none. This is process tooling.' }), { requirementIds }).ok, true);
	assert.match(checkFields(body({ requirement: 'none' }), { requirementIds }).errors.join(' '), /needs a reason/);
});

test('text after the value and bold markup do not change the value', () => {
	const result = checkFields(body({ tier: '**3** (an autonomous routine)', principle: '10 (small steps)', requirement: 'R13.46 and R13.48' }), { principles, requirementIds });
	assert.deepEqual([result.ok, result.tier, result.principle, result.requirements], [true, 3, 10, ['R13.46', 'R13.48']]);
});

test('a field inside an HTML comment does not count, also when the comment is not closed', () => {
	assert.equal(fieldValue('<!--\n- Tier (1, 2 or 3): 2\n-->', 'Tier'), undefined);
	assert.equal(fieldValue('<!--\n- Tier (1, 2 or 3): 2\n', 'Tier'), undefined);
});

test('the label text "1, 2 or 3" is not a tier', () => {
	assert.match(checkFields(body({ tier: '1, 2 or 3' })).errors.join(' '), /1, 2 or 3/);
	assert.match(checkFields(body({ tier: '2 or 3' })).errors.join(' '), /1, 2 or 3/);
});

test('acceptance: a Tier 3 body without the owner label fails tier-3-gate', () => {
	const result = evaluate({ body: body({ tier: '3' }), files: ['src/cli/run.js'], patterns, labels: [] });
	assert.equal(result.ok, false);
	assert.deepEqual(result.reasons, ['The body says Tier 3.']);
});

test('the owner label allows a Tier 3 body', () => {
	const result = evaluate({ body: body({ tier: '3' }), files: [], patterns, labels: ['owner-approved'] });
	assert.deepEqual([result.ok, result.approved], [true, true]);
});

test('an owner path without the label fails tier-3-gate, even with Tier 2 in the body', () => {
	const result = evaluate({ body: body(), files: ['.github/workflows/ci.yml', 'src/a.js'], patterns, labels: ['gate/codex-pending'] });
	assert.equal(result.ok, false);
	assert.deepEqual(result.reasons, ['Owner path .github/workflows/ci.yml.']);
});

test('a Tier 1 or 2 body that touches no owner path passes without a label', () => {
	const result = evaluate({ body: body(), files: ['src/a.js', 'tests/unit/a.test.js'], patterns, labels: [] });
	assert.deepEqual([result.ok, result.tier3], [true, false]);
});

test('a field in a tilde fence, a longer fence or an indented block does not count (issue #553)', () => {
	const section = '## Tier, principle and requirement\n\n';
	assert.equal(fieldValue(section + '~~~\n- Tier (1, 2 or 3): 1\n~~~\n', 'Tier'), undefined);
	assert.equal(fieldValue(section + '````md\n- Tier (1, 2 or 3): 1\n```\n- Principle: 2\n````\n', 'Tier'), undefined);
	assert.equal(fieldValue(section + '~~~\n- Tier (1, 2 or 3): 1\n```\n', 'Tier'), undefined);
	assert.equal(fieldValue(section + '    - Tier (1, 2 or 3): 1\n', 'Tier'), undefined);
	assert.equal(fieldValue(section + '- Parent\n    - Tier (1, 2 or 3): 1\n', 'Tier'), undefined);
	assert.equal(fieldValue(section + '   - Tier (1, 2 or 3): 2\n', 'Tier'), '2');
	assert.equal(checkFields(body().replace('## Tier, principle and requirement\n', '## Tier, principle and requirement\n\n~~~\n- Tier (1, 2 or 3): 1\n~~~\n'), { principles, requirementIds }).tier, 2);
});

test('a second Tier line, also a nested one, fails pr-fields-check (issue #553)', () => {
	const nested = body({ tier: '1' }).replace('- Tier (1, 2 or 3): 1', '- Note\n    - Tier (1, 2 or 3): 3\n- Tier (1, 2 or 3): 1');
	assert.match(checkFields(nested, { principles, requirementIds }).errors.join(' '), /More than one "Tier" line/);
	assert.equal(checkFields(body(), { principles, requirementIds }).ok, true);
});

test('tier-3-gate sees a nested Tier 3 line, and an inline triple backtick is not a fence (issue #553)', () => {
	const nested = body({ tier: '1' }).replace('- Tier (1, 2 or 3): 1', '- Note\n    - Tier (1, 2 or 3): 3');
	assert.deepEqual(evaluate({ body: nested, files: [], patterns, labels: [] }).reasons, ['The body says Tier 3.']);
	const inline = body({ tier: '3' }).replace('- Tier (1, 2 or 3): 3', '``` a ``` text\n- Tier (1, 2 or 3): 3');
	assert.equal(checkFields(inline, { principles, requirementIds }).tier, 3);
});

test('comments and fences hide text in document order, as the rendered page does (issue #561)', () => {
	// "<!--" inside a fence opens no comment. The reader sees Tier 3, so the check reads Tier 3, and the Tier 1 line in the unclosed fence stays hidden.
	const crafted = body({ tier: '3' }).replace('- Tier (1, 2 or 3): 3', '```\n<!--\n```\n-->\n- Tier (1, 2 or 3): 3\n```\n- Tier (1, 2 or 3): 1');
	assert.equal(checkFields(crafted, { principles, requirementIds }).tier, 3);
	assert.deepEqual(evaluate({ body: crafted, files: [], patterns, labels: [] }).reasons, ['The body says Tier 3.']);
	// "```" inside a comment opens no fence: the line after the comment counts.
	const inComment = body({ tier: '2' }).replace('- Tier (1, 2 or 3): 2', '<!-- ```\n-->\n- Tier (1, 2 or 3): 2');
	assert.equal(checkFields(inComment, { principles, requirementIds }).tier, 2);
	// An unclosed comment still hides the rest of the body.
	assert.equal(fieldValue('## Tier, principle and requirement\n\n<!--\n- Tier (1, 2 or 3): 1\n', 'Tier'), undefined);
});

test('a "+" item or an ordered item counts as a field line, and tier-3-gate sees it (issue #561)', () => {
	const plus = body({ tier: '3' }).replace('- Tier (1, 2 or 3): 3', '+ Tier (1, 2 or 3): 3');
	assert.equal(checkFields(plus, { principles, requirementIds }).tier, 3);
	assert.deepEqual(evaluate({ body: plus, files: [], patterns, labels: [] }).reasons, ['The body says Tier 3.']);
	const ordered = body({ tier: '3' }).replace('- Tier (1, 2 or 3): 3', '1. Tier (1, 2 or 3): 3').replace('- Principle', '2) Principle');
	assert.equal(checkFields(ordered, { principles, requirementIds }).tier, 3);
	assert.equal(checkFields(ordered, { principles, requirementIds }).ok, true);
	assert.deepEqual(evaluate({ body: ordered, files: [], patterns, labels: [] }).reasons, ['The body says Tier 3.']);
	const twice = body({ tier: '1' }).replace('- Tier (1, 2 or 3): 1', '- Tier (1, 2 or 3): 1\n1. Tier (1, 2 or 3): 3');
	assert.match(checkFields(twice, { principles, requirementIds }).errors.join(' '), /More than one "Tier" line/);
});

test('the gate workflows keep the body out of the environment and load their scripts only from the default or the base branch (issue #561)', () => {
	const prFields = read('.github/workflows/pr-fields.yml');
	// The job pr-fields-check reads the body from the event payload with jq. No job puts the body in an environment variable.
	// The jobs owner-paths and tier-3-gate read it from the API (tests/unit/owner-status-step.test.js).
	assert.equal(prFields.match(/jq -j '\.pull_request\.body \/\/ ""' "\$GITHUB_EVENT_PATH" > "\$RUNNER_TEMP\/body\.md"/g)?.length, 1);
	for (const text of [prFields, read('.github/workflows/owner-paths.yml')]) assert.doesNotMatch(text, /BODY:|github\.event\.pull_request\.body/);
	for (const file of ['pr-fields.yml', 'owner-paths.yml', 'test-integrity.yml']) {
		const text = read(`.github/workflows/${file}`);
		const loads = text.match(/git show [^\n]*/g) ?? [];
		// The jobs that write a status trust the default branch only: the base can be any branch.
		const sources = loads.map((load) => /^git show "([^:]+):/.exec(load)?.[1]);
		assert.deepEqual(sources, { 'pr-fields.yml': ['$BASE_SHA', 'refs/remotes/origin/$DEFAULT_BRANCH'], 'owner-paths.yml': ['refs/remotes/origin/$DEFAULT_BRANCH'], 'test-integrity.yml': ['$BASE_SHA'] }[file], file);
		// A missing file fails the job. There is no fallback to the copy of the pull request.
		for (const load of loads) assert.match(load, /\|\| \{ echo "::error::The (?:base|default) branch has no [^"]+"; exit 1; \}$/, `${file}: ${load}`);
		assert.doesNotMatch(text, /cp scripts\/process|cat scripts\/process|node scripts\/process/, `${file} runs no script of the pull request`);
	}
});

test('tier-3-gate fails closed on "Tier: 3" text anywhere in the raw body (issue #561)', () => {
	// "<!--" in inline code: the reader sees a Tier 3 item, the parser reads Tier 1.
	const inline = body({ tier: '3' }).replace('- Tier (1, 2 or 3): 3', 'Note `<!--`\n- Tier (1, 2 or 3): 3\n```\n`-->`\n```\n- Tier (1, 2 or 3): 1');
	assert.deepEqual(evaluate({ body: inline, files: [], patterns, labels: [] }).reasons, ['The body says Tier 3.']);
	// An empty comment "<!-->" closes on its own line in the rendered page.
	const empty = body({ tier: '3' }).replace('- Tier (1, 2 or 3): 3', '<!-->\n- Tier (1, 2 or 3): 3\n```\n-->\n```\n- Tier (1, 2 or 3): 1');
	assert.deepEqual(evaluate({ body: empty, files: [], patterns, labels: [] }).reasons, ['The body says Tier 3.']);
	// The template label "(1, 2 or 3)" alone is not Tier 3.
	assert.equal(evaluate({ body: body({ tier: '2' }), files: [], patterns, labels: [] }).tier3, false);
	assert.equal(evaluate({ body: body({ tier: '' }), files: [], patterns, labels: [] }).tier3, false);
});

test('a comment marker in a code span opens no comment, so both Tier lines count (issue #567)', () => {
	// The rendered page shows `<!--` and `-->` as code and both Tier lines as text. The parser must see both lines.
	const spans = body({ tier: '3' }).replace('- Tier (1, 2 or 3): 3', 'See `<!--` here\n- Tier (1, 2 or 3): 3\nand `-->` there\n- Tier (1, 2 or 3): 1');
	assert.match(checkFields(spans, { principles, requirementIds }).errors.join(' '), /More than one "Tier" line/);
	// Text before the marker inside the span changes nothing: the span closes on its own backtick run.
	const inner = body({ tier: '3' }).replace('- Tier (1, 2 or 3): 3', '`a <!--`\n- Tier (1, 2 or 3): 3\n`-->`\n- Tier (1, 2 or 3): 1');
	assert.match(checkFields(inner, { principles, requirementIds }).errors.join(' '), /More than one "Tier" line/);
	// A line that opens an HTML comment ends the paragraph, so a lone backtick before it opens no span (review of #588).
	const block = body({ tier: '1' }).replace('- Tier (1, 2 or 3): 1', 'Note `a\n<!--\n- Tier (1, 2 or 3): 1\n-->\n`');
	assert.equal(checkFields(block, { principles, requirementIds }).ok, false);
	// A long run of backticks is read in linear time.
	const started = Date.now();
	fieldValue(`## Tier, principle and requirement\n\n${'`'.repeat(65000)}\n- Tier (1, 2 or 3): 2\n`, 'Tier');
	assert.ok(Date.now() - started < 1000);
	// A code span keeps its text: a requirement in backticks still counts.
	const coded = body({ tier: '2', requirement: '`R13.46`' });
	assert.equal(checkFields(coded, { principles, requirementIds }).ok, true);
	// A code span does not cross a blank line, so a lone backtick does not hide the next paragraph.
	assert.equal(fieldValue('## Tier, principle and requirement\n\nA ` here\n\n- Tier (1, 2 or 3): 2\n', 'Tier'), '2');
});
