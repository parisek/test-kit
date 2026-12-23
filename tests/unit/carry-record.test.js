// The pure functions of scripts/process/carry-record.mjs (docs/codex-gate.md, "Carry a record").
// scripts/process/test-carry-record.sh runs the script with real git repositories and a fake gh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carriedComment, changeDifferences, changedLines, hunkText, newestCodexRecord, parseRaw, reviewedBase, unreleasedLines } from '../../scripts/process/carry-record.mjs';
import { parseRecord } from '../../scripts/process/records.mjs';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const raw = (path, oldBlob = A, newBlob = B, modes = '100644 100644') => `:${modes} ${oldBlob} ${newBlob} M\0${path}\0`;
const change = (files, patches = {}) => ({ files: parseRaw(files.join('')), patch: (path) => patches[path] ?? '' });
const patch = (header, ...lines) => ['diff --git a/x b/x', 'index 1..2 100644', '--- a/x', '+++ b/x', `@@ ${header}`, ...lines, ''].join('\n');

test('parseRaw reads modes and blobs, and refuses a line it does not know', () => {
	assert.deepEqual([...parseRaw(raw('a b.js')).entries()], [['a b.js', { modes: '100644 100644', blobs: `${A} ${B}` }]]);
	assert.equal(parseRaw('').size, 0);
	assert.throws(() => parseRaw('garbage\0x\0'), /Unexpected line/);
});

test('hunkText drops the line numbers and keeps the heading and the content', () => {
	assert.equal(hunkText(patch('-1,2 +3,4 @@ function a() {', ' @@ -1 +1 @@', '+x')), '@@ function a() {\n @@ -1 +1 @@\n+x\n');
	assert.equal(hunkText('Binary files differ'), '');
});

test('the same hunk at another line is the same change', () => {
	const before = change([raw('x')], { x: patch('-10,1 +10,1 @@ function a() {', '-old', '+new') });
	const after = change([raw('x', B, C)], { x: patch('-90,1 +92,1 @@ function a() {', '-old', '+new') });
	assert.deepEqual(changeDifferences(before, after), []);
});

test('another content, heading, context or mode is a difference', () => {
	const before = change([raw('x')], { x: patch('-10,2 +10,2 @@ function a() {', ' near', '-old', '+new') });
	for (const [name, header, ...lines] of [
		['content', '-10,2 +10,2 @@ function a() {', ' near', '-old', '+new '],
		['heading', '-10,2 +10,2 @@ function b() {', ' near', '-old', '+new'],
		['context', '-10,2 +10,2 @@ function a() {', ' other', '-old', '+new'],
	]) assert.deepEqual(changeDifferences(before, change([raw('x', B, C)], { x: patch(header, ...lines) })), ['x: the hunks differ.'], name);
	assert.match(changeDifferences(before, change([raw('x', A, B, '100644 100755')]))[0], /file mode/);
});

test('a file with other blobs and no readable hunk is a difference', () => {
	assert.deepEqual(changeDifferences(change([raw('x')]), change([raw('x', B, C)])), ['x: the hunks differ.']);
});

test('an empty reviewed change never matches', () => {
	assert.deepEqual(changeDifferences(change([]), change([])), ['The reviewed change is empty.']);
});

test('a missing file and a new file are both named', () => {
	assert.deepEqual(changeDifferences(change([raw('x')]), change([raw('y')])), ['x: no longer in the change.', 'y: new in the change.']);
});

test('the changelog compares only its changed lines, and each added line stays in [Unreleased]', () => {
	const before = change([raw('CHANGELOG.md')], { 'CHANGELOG.md': patch('-5,1 +5,2 @@', ' - zero', '+- mine') });
	const after = change([raw('CHANGELOG.md', B, C)], { 'CHANGELOG.md': patch('-5,2 +5,3 @@', ' - other', '+- mine', '+', ' - zero') });
	const text = (unreleased, released) => `# Changelog\n\n## [Unreleased]\n\n${unreleased}\n\n## [1.0.0]\n\n${released}\n`;
	assert.deepEqual(changeDifferences(before, after, { changelog: text('- mine', '- old') }), []);
	assert.match(changeDifferences(before, after, { changelog: text('- zero', '- mine') })[0], /not in the section \[Unreleased\]/);
	assert.match(changeDifferences(before, after)[0], /not in the section/);
	const more = change([raw('CHANGELOG.md', B, C)], { 'CHANGELOG.md': patch('-5,2 +5,3 @@', '+- mine', '+- more') });
	assert.deepEqual(changeDifferences(before, more, { changelog: text('- mine\n- more', '') }), ['CHANGELOG.md: other lines changed.']);
	assert.deepEqual(changedLines(patch('-1 +1 @@', '--- x', '+', '+### Fixed', '+++ y', ' z')), ['--- x', '+++ y']);
	assert.equal(unreleasedLines('no section').size, 0);
});

const record = (fields = {}) => ({ mode: 'pr', reviewer: 'codex', sha: A, verdict: 'fits', evidence: ['git diff'], ...fields });
const comment = (id, fields = {}, extra = {}) => ({
	id, html_url: `u${id}`, author_association: 'OWNER', created_at: `2026-01-0${id}T00:00:00Z`, updated_at: `2026-01-0${id}T00:00:00Z`,
	body: `<!-- agent:review -->\n\`\`\`json\n${JSON.stringify(record(fields))}\n\`\`\``, ...extra,
});

test('newestCodexRecord takes the newest unedited Codex record of the owner or a collaborator', () => {
	const list = [comment(1), comment(3, { sha: B }), comment(2), comment(4, { reviewer: 'claude' }), comment(5, {}, { author_association: 'NONE' }),
		comment(6, {}, { updated_at: '2026-02-01T00:00:00Z' }), comment(7, { mode: 'issue' }), { ...comment(8), body: 'text' }];
	assert.equal(newestCodexRecord(list).id, 3);
	assert.equal(newestCodexRecord([]), undefined);
});

test('reviewedBase reads the base only from the status that belongs to the record', () => {
	const status = (fields = {}) => ({ context: 'review/codex', state: 'success', description: `Codex: fits (base ${B})`, target_url: 'u1', ...fields });
	const wanted = { url: 'u1', approved: true };
	assert.equal(reviewedBase([status()], wanted), B);
	assert.equal(reviewedBase([status({ context: 'review/codex-stack' })], wanted), B);
	assert.equal(reviewedBase([status({ context: 'other' })], wanted), undefined);
	assert.equal(reviewedBase([status({ description: 'Codex: fits' })], wanted), undefined);
	assert.equal(reviewedBase([status({ target_url: 'u2' })], wanted), undefined);
	assert.equal(reviewedBase([status({ state: 'failure' })], wanted), undefined);
	// Only the newest status of a context counts.
	assert.equal(reviewedBase([status({ state: 'pending' }), status()], wanted), undefined);
});

test('carriedComment changes only the SHA and adds one evidence line', () => {
	const text = carriedComment({ record: record({ risk: 'none' }), url: 'https://example.invalid/1' }, { sha: B, base: C, reviewedAgainst: A });
	const parsed = parseRecord(text);
	assert.ok(parsed.ok);
	const { sha, evidence, ...rest } = parsed.record;
	const { sha: _sha, evidence: _evidence, ...old } = record({ risk: 'none' });
	assert.equal(sha, B);
	assert.deepEqual(rest, old);
	assert.equal(evidence.length, 2);
	assert.match(evidence[1], new RegExp(`${B} against ${C} is the same change as ${A} against ${A}`));
});
