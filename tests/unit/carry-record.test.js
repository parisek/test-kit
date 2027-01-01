// The pure functions of scripts/process/carry-record.mjs (docs/codex-gate.md, "Carry a record").
// scripts/process/test-carry-record.sh runs the script with real git repositories and a fake gh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carriedComment, changedEntries, changelogDifferences, codexRecords, configuredFiles, holdsText, isCarried, isRefused, requirementBlocks, reviewedAgainst, reviewedInCloud, splitChangelog, unusable } from '../../scripts/process/carry-record.mjs';
import { approvalBlockers, parseRecord, validateRecord } from '../../scripts/process/records.mjs';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const changelog = (unreleased, released = '- old') => `# Changelog\n\n## [Unreleased]\n\n${unreleased}\n\n## [1.0.0]\n\n${released}\n`;
const patch = (...lines) => ['--- a/CHANGELOG.md', '+++ b/CHANGELOG.md', '@@ -5,0 +6 @@', ...lines, ''].join('\n');

test('configuredFiles reads the files of one key', () => {
	const conf = '# spec = no\nspec = docs/a.md docs/b.md\ndesign_files = D.md\nspec_x = no\n';
	assert.deepEqual(configuredFiles(conf, 'spec'), ['docs/a.md', 'docs/b.md']);
	assert.deepEqual(configuredFiles(conf, 'design_files'), ['D.md']);
	assert.deepEqual(configuredFiles('', 'spec'), []);
});

test('requirementBlocks gives each block that names a cited requirement, with the lines that belong to it', () => {
	const text = '# Head\n\nText.\n\n- R1.1 One.\n  - more\n\nA paragraph.\n\n| a table |\n- R1.10 Ten.\n- R1.2 Two (see R1.1).\n\n## R1.1 in a heading\n';
	assert.deepEqual(requirementBlocks(text, ['R1.1']), ['- R1.1 One.\n  - more\n\nA paragraph.\n\n| a table |', '- R1.2 Two (see R1.1).', '## R1.1 in a heading']);
	assert.deepEqual(requirementBlocks(text, ['R1']), []);
	assert.deepEqual(requirementBlocks('- none of this\n', ['none']), []);
	// The status table names many requirements and defines none.
	const status = '## 1. A\n\n- R1.1 One.\n\n## 16. Verification status\n\n| R1.1 | done |\n\n## 17. R1.1 open\n\n- none\n';
	assert.deepEqual(requirementBlocks(status, ['R1.1']), ['- R1.1 One.', '## 17. R1.1 open']);
});

test('splitChangelog separates the section [Unreleased] and needs exactly one', () => {
	assert.deepEqual(splitChangelog(changelog('- mine')), { unreleased: ['', '- mine', ''], rest: '# Changelog\n\n## [Unreleased]\n## [1.0.0]\n\n- old\n' });
	assert.equal(splitChangelog('# Changelog\n'), undefined);
	assert.equal(splitChangelog('## [Unreleased]\n## [Unreleased]\n'), undefined);
});

test('changedEntries ignores blank lines and the fixed group headings only', () => {
	assert.deepEqual(changedEntries(patch('--- x', '+', '+### Fixed', '+### Not a group', '+++ y', ' z')), ['--- x', '+### Not a group', '+++ y']);
	assert.deepEqual(changedEntries(''), []);
});

test('changelogDifferences accepts the new main plus the same entries, and nothing else', () => {
	const base = { reviewedPatch: patch('+- mine'), patch: patch('+### Fixed', '+- mine'), text: changelog('- main\n### Fixed\n- mine'), mainText: changelog('- main') };
	assert.deepEqual(changelogDifferences(base), []);
	assert.match(changelogDifferences({ ...base, text: changelog('- main', '- old\n- mine') })[0], /outside the section \[Unreleased\]/);
	assert.match(changelogDifferences({ ...base, patch: patch('+- mine', '+- more') })[0], /entries of this pull request changed/);
	assert.match(changelogDifferences({ ...base, patch: patch('+- mine', '-- main') })[0], /entries of this pull request changed/);
	assert.match(changelogDifferences({ ...base, text: '# Changelog\n' })[0], /exactly one section/);
	const long = patch('+- mine', '+  second line');
	assert.match(changelogDifferences({ ...base, reviewedPatch: long, patch: long, text: changelog('- mine\n- main\n  second line') })[0], /not an entry of one line/);
});

test('changelogDifferences keeps the lines of a longer entry of main together', () => {
	const add = (text, mainText = '- main\n\n  second line') => changelogDifferences({ reviewedPatch: patch('+- mine'), patch: patch('+- mine'), text: changelog(text), mainText: changelog(mainText) });
	for (const text of ['- main\n- mine\n\n  second line', '- main\n\n- mine\n  second line', '- main\n- mine\n### Fixed\n  second line']) assert.match(add(text)[0], /does not keep its lines/);
	for (const text of ['- mine\n- main\n\n  second line', '- main\n\n  second line\n- mine', '- main\n  second line\n\n### Fixed\n\n- mine']) assert.deepEqual(add(text), []);
	assert.match(add('### Fixed\n- mine\n\nText.', '### Fixed\n\nText.')[0], /does not keep its lines/);
	assert.match(add('### Added\n### Fixed\nText.\n- a\n- mine', '### Added\nText.\n- a')[0], /does not keep its lines/);
	assert.deepEqual(add('Text.\n\n- mine\n- main', 'Text.\n\n- main'), []);
	assert.deepEqual(add('### Fixed\r\n- mine', '\r'), []);
	// The entry that the pull request removes got a second line on main.
	const gone = { reviewedPatch: patch('-- gone'), patch: patch('-- gone'), mainText: changelog('- main\n- gone\n  more') };
	assert.match(changelogDifferences({ ...gone, text: changelog('- main\n  more') })[0], /does not keep its lines/);
	assert.deepEqual(changelogDifferences({ ...gone, mainText: changelog('- main\n- gone'), text: changelog('- main') }), []);
	// Another group heading is no entry and no part of one.
	const heading = { reviewedPatch: patch('+### Migration', '+- mine'), patch: patch('+### Migration', '+- mine') };
	assert.deepEqual(changelogDifferences({ ...heading, text: changelog('- main\n### Migration\n- mine\n### Documentation\n- b'), mainText: changelog('- main\n### Documentation\n- b') }), []);
});

const record = (fields = {}) => ({
	mode: 'pr', reviewer: 'codex', sha: A, verdict: 'fits', principle: 1, tier: 2, requirements: ['none'], default_behavior: 'none', evidence: ['git diff'],
	unverified: ['none'], security: 'none', unexpected_files: 'none', tests: 'present', risk: 'none', citations: ['a.js:1'], ...fields,
});
const comment = (id, fields = {}, extra = {}) => ({
	id, html_url: `u${id}`, author_association: 'OWNER', created_at: `2026-01-0${id}T00:00:00Z`, updated_at: `2026-01-0${id}T00:00:00Z`,
	body: `<!-- agent:review -->\n\`\`\`json\n${JSON.stringify(record(fields))}\n\`\`\``, ...extra,
});

test('codexRecords lists the Codex records of the owner and collaborators, newest first', () => {
	const list = [comment(1), comment(3, { sha: B }), comment(2, {}, { author_association: 'COLLABORATOR' }), comment(4, { reviewer: 'claude' }),
		comment(5, {}, { author_association: 'NONE' }), { ...comment(6), body: 'text' }, { ...comment(7), body: 'text\n<!-- agent:review -->' }];
	assert.deepEqual(codexRecords(list).map((entry) => entry.id), [3, 2, 1]);
	assert.deepEqual(codexRecords([comment(1), { ...comment(1), id: 9 }]).map((entry) => entry.id), [9, 1]);
	assert.deepEqual(codexRecords([]), []);
});

test('a broken or edited newest record stays in front, so no older record takes its place', () => {
	const broken = codexRecords([comment(1), { ...comment(2), body: '<!-- agent:review -->\nno block' }]);
	assert.equal(broken[0].id, 2);
	assert.match(unusable(broken[0]), /does not parse/);
	const edited = codexRecords([comment(1), comment(2, { verdict: 'conflicts' }, { updated_at: '2026-02-01T00:00:00Z' })]);
	assert.equal(edited[0].id, 2);
	assert.match(unusable(edited[0]), /was edited/);
	assert.match(unusable(codexRecords([comment(1, { tier: 9 })])[0]), /is invalid/);
	assert.match(unusable(undefined), /no Codex record/);
	assert.equal(unusable(codexRecords([comment(1)])[0]), undefined);
});

test('reviewedAgainst reads the base and the rules only from the status that belongs to the record', () => {
	const status = (fields = {}) => ({ context: 'review/codex', state: 'success', description: `Codex: fits (base ${B}, rules ${C})`, target_url: 'u1', ...fields });
	const wanted = { url: 'u1', record: record(), approved: true };
	const found = { base: B, rules: C };
	assert.deepEqual(reviewedAgainst([status()], wanted), found);
	assert.equal(reviewedAgainst([status({ context: 'review/codex-stack' })], wanted), undefined);
	const layer = { ...wanted, record: record({ layer: `#5 ${B}` }) };
	assert.deepEqual(reviewedAgainst([status({ context: 'review/codex-stack' })], layer), found);
	assert.equal(reviewedAgainst([status()], layer), undefined);
	assert.equal(reviewedAgainst([status({ description: 'Codex: fits' })], wanted), undefined);
	assert.equal(reviewedAgainst([status({ target_url: 'u2' })], wanted), undefined);
	assert.equal(reviewedAgainst([status({ state: 'failure' })], wanted), undefined);
	// Only the newest status of the gate counts, in either context.
	assert.equal(reviewedAgainst([status({ context: 'review/codex', state: 'pending' }), status({ context: 'review/codex-stack' })], layer), undefined);
	assert.deepEqual(reviewedAgainst([status({ context: 'ci', state: 'failure' }), status()], wanted), found);
	assert.equal(reviewedAgainst([status({ state: 'pending' }), status()], wanted), undefined);
});

test('reviewedInCloud reads the base, the rules and the start only from the last line of a record of a cloud session', () => {
	const start = '2026-01-01T00:00:00Z';
	const last = (fields = {}) => {
		const { sha, stacked, place, rules, started } = { sha: 'aaaaaaa', stacked: '', place: 'in a cloud session', rules: C, started: start, ...fields };
		return `\n\n- No findings.\n\n---\n_Codex review of \`${sha}\` against \`bbbbbbb\`${stacked}, run by \`scripts/process/codex-gate.sh\` ${place} (base ${B}, rules ${rules}, started ${started})._`;
	};
	const footer = '\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_';
	const read = (end, statuses = []) => reviewedInCloud(statuses, codexRecords([comment(2, {}, { body: comment(2).body + end })])[0]);
	const found = { base: B, rules: C, started: start };
	for (const end of [last(), last() + footer, last({ stacked: ' (stacked on #5)' })]) assert.deepEqual(read(end), found);
	for (const end of ['', footer, `${last()}\nMore.`, last() + footer + footer, last({ sha: 'ccccccc' }), last({ place: "on the owner's machine" }), last({ rules: 'main' }), last({ started: '2026-01-03T00:00:00Z' }), last({ started: 'now' })]) assert.equal(read(end), undefined, end.slice(-60));
	assert.deepEqual(read(last(), [{ created_at: '2025-12-31T23:59:59Z' }]), found);
	const [ofCollaborator] = codexRecords([comment(2, {}, { body: comment(2).body + last(), author_association: 'COLLABORATOR' })]);
	assert.equal(reviewedInCloud([], ofCollaborator), undefined);
	for (const at of [start, '2026-01-01T12:00:00Z', '2026-01-04T00:00:00Z', undefined]) assert.equal(read(last(), [{ created_at: '2025-12-31T00:00:00Z' }, { created_at: at }]), undefined);
});

test('carriedComment changes the SHA, adds one evidence line and drops the layer', () => {
	const text = carriedComment({ record: record({ layer: `#5 ${C}` }), url: 'https://example.invalid/1' }, { sha: B, base: C, reviewedBase: A });
	const parsed = parseRecord(text);
	assert.ok(parsed.ok);
	assert.equal(parsed.record.evidence.length, 2);
	assert.match(parsed.record.evidence[1], new RegExp(`${B} is the merge of ${C} and the reviewed change ${A}..${A}`));
	assert.deepEqual({ ...parsed.record, evidence: ['git diff'] }, record({ sha: B }));
	assert.deepEqual(approvalBlockers(parsed.record), []);
	assert.match(parsed.record.evidence[1], /the layer on top of #5, which is merged/);
	assert.doesNotMatch(text, /Not verified/);
});

test('carriedComment names the files of the layer below that changed', () => {
	const lower = ['src/a.js', 'src/```json.js', ...Array.from({ length: 10 }, (_, at) => `src/${at}.js`)];
	const text = carriedComment({ record: record({ layer: `#5 ${C}` }), url: 'https://example.invalid/1' }, { sha: B, base: C, reviewedBase: A, lower });
	const parsed = parseRecord(text);
	assert.ok(parsed.ok);
	assert.equal(parsed.record.unverified.length, 1);
	assert.match(parsed.record.unverified[0], /^the layer below \(#5\) .*: src\/a\.js, a file with an unusual name, src\/0\.js.* and 2 more$/);
	assert.match(text, /^- Not verified: the layer below/m);
	assert.deepEqual(approvalBlockers(parsed.record), []);
});

test('isCarried and holdsText accept the footer of the cloud proxy and no other text after the comment', () => {
	const text = carriedComment({ record: record(), url: 'https://example.invalid/1' }, { sha: B, base: C, reviewedBase: A });
	const footer = '\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_';
	const entry = (body) => codexRecords([comment(1, {}, { body })])[0];
	for (const body of [text, `${text}\n`, text + footer, `${text}${footer}\n`]) {
		assert.equal(isCarried(entry(body)), true);
		assert.equal(holdsText(entry(body), text), true);
	}
	for (const body of [`${text}\nMore.`, `${text}${footer}\nMore.`, `${text}${footer}${footer}`, `${text}\n\n---\n_Codex review of \`x\`._`, comment(1).body]) assert.equal(isCarried(entry(body)), false, body.slice(-60));
	assert.equal(holdsText(entry(text.replace('is the same', 'is new') + footer), text), false);
	assert.equal(isCarried({ ok: false, body: text }), false);
	assert.equal(isCarried(codexRecords([comment(1, {}, { body: text, updated_at: '2026-02-01T00:00:00Z' })])[0]), false);
});

test('isRefused reads only the refusal of the cloud proxy', () => {
	const words = 'gh: Write access to this GitHub API path is not permitted through this proxy (HTTP 403)\n';
	assert.equal(isRefused({ stderr: words }), true);
	assert.equal(isRefused({ stderr: Buffer.from(words) }), true);
	for (const error of [{ stderr: 'gh: Resource not accessible by personal access token (HTTP 403)' }, { stderr: 'gh: not permitted through this proxy (HTTP 502)' }, { stderr: 'gh: Server Error (HTTP 502)' }, { stderr: '' }, new Error('HTTP 403')]) assert.equal(isRefused(error), false);
});

test('a record with a layer is valid but no approval for a merge', () => {
	const layer = record({ layer: `#5 ${B}` });
	assert.deepEqual(validateRecord(layer), { ok: true, errors: [] });
	assert.deepEqual(approvalBlockers(layer), ['The review covers only the layer on top of #5.']);
	assert.deepEqual(approvalBlockers(layer, { layer: true }), []);
	assert.match(validateRecord(record({ layer: 'none' })).errors[0], /layer must be/);
	assert.match(validateRecord({ ...record({ layer: `#5 ${B}` }), mode: 'issue' }).errors.join(' '), /Unknown field: layer/);
});
