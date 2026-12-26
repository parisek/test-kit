#!/usr/bin/env node
// Check that a pull request does not weaken the tests (roadmap #5, milestone 1.7, issue #486).
// Usage: check-test-integrity.mjs --base <sha> --head <sha> [--labels <a,b>]
// It fails when the pull request deletes a test file, adds .skip, .only or .todo to a test,
// or lowers the static count of tests. The label `test-change-approved` turns a failure into a pass.
// The functions below are pure. Only main() reads git. Git gets arguments, never a shell string.
// Exit: 0 pass, 1 the tests are weaker, 2 usage.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const APPROVAL_LABEL = 'test-change-approved';

// A test file: a unit test (tests/**/*.test.js, .mjs or .cjs), an integration check (tests/integration/check-*.mjs)
// or a viewer test (frontend/src/**/*.spec.js or *.test.js, also .ts).
export const TEST_ROOTS = ['tests', 'frontend/src'];
export function isTestFile(path) {
	if (typeof path !== 'string') return false;
	if (path.startsWith('tests/')) return /\.test\.[cm]?js$/.test(path) || isIntegrationCheck(path);
	if (path.startsWith('frontend/src/')) return /\.(?:spec|test)\.[cm]?[jt]s$/.test(path);
	return false;
}

// integration-checks.mjs finds an integration check by its name. With another name it no longer runs there, also when the
// new name is a unit test.
const isIntegrationCheck = (path) => /^tests\/integration\/check-[^/]+\.mjs$/.test(path);
const leavesTests = (from, to) => isTestFile(from) && (!isTestFile(to) || (isIntegrationCheck(from) && !isIntegrationCheck(to)));

// Patterns that turn a test off or narrow a run to one test.
const WEAKENING = [
	{ kind: 'modifier', pattern: /\b(?:test|it|describe|suite)\.(skip|only|todo)\b/ },
	{ kind: 'option', pattern: /(?:^|[{,])\s*(skip|only|todo)\s*:\s*(?:true\b|['"`])/ },
];
// Not flagged: t.skip() and t.todo() inside a test body. Existing tests call them when a tool is missing.


// The weakening that one added source line makes, or null.
export function findWeakening(text) {
	if (typeof text !== 'string') return null;
	// Empty the string literals and drop a line comment, so a test that names a pattern in a string passes.
	const code = text.replace(/(['"`])(?:\\.|(?!\1)[^\\\n])*\1/g, '$1$1').replace(/\/\/.*$/, '');
	for (const { kind, pattern } of WEAKENING) {
		const match = code.match(pattern);
		if (match) return { kind, word: match[1] };
	}
	return null;
}

// A static count: lines that start a test call (test(...), it(...), also with a modifier).
export function countTests(source) {
	if (typeof source !== 'string') return 0;
	return source.split('\n').filter((line) => /^\s*(?:test|it)(?:\.(?:skip|only|todo))?\s*\(/.test(line)).length;
}

// Added lines of a unified diff with a zero context (git diff -U0), for test files only.
export function addedTestLines(diff) {
	const lines = [];
	let file = null;
	let lineNumber = 0;
	let inHeader = false;
	for (const raw of String(diff).split('\n')) {
		if (raw.startsWith('diff --git ')) { inHeader = true; file = null; continue; }
		if (inHeader && raw.startsWith('+++ ')) {
			// git ends the name with a TAB when it holds a space. With core.quotePath=false it quotes only odd names.
			let path = raw.slice(4).replace(/\t$/, '');
			if (path.startsWith('"') && path.endsWith('"')) path = path.slice(1, -1).replace(/\\(["\\])/g, '$1');
			file = path.startsWith('b/') ? path.slice(2) : null;
			continue;
		}
		const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
		if (hunk) { lineNumber = Number(hunk[1]); inHeader = false; continue; }
		if (inHeader) continue;
		if (raw.startsWith('+') && file) {
			if (isTestFile(file)) lines.push({ file, line: lineNumber, text: raw.slice(1) });
			lineNumber += 1;
		}
	}
	return lines;
}

// Test files that a pull request removes: from `git diff -z --name-status -M --diff-filter=DR` (NUL separated).
export function removedTestFilesZ(output) {
	const parts = String(output).split('\0');
	const removed = [];
	for (let at = 0; at < parts.length; ) {
		const status = parts[at];
		if (!status) { at += 1; continue; }
		if (status.startsWith('R')) {
			const [from, to] = [parts[at + 1], parts[at + 2]];
			if (leavesTests(from, to)) removed.push(from);
			at += 3;
		} else {
			if (status === 'D' && isTestFile(parts[at + 1])) removed.push(parts[at + 1]);
			at += 2;
		}
	}
	return removed;
}

// The same from the TAB separated form, for readability in tests.
// A deletion counts. A rename counts when the new name is no test file, or when an integration check gets a
// name that integration-checks.mjs does not find (an integration check has no static count).
export function removedTestFiles(nameStatus) {
	const removed = [];
	for (const line of String(nameStatus).split('\n')) {
		const [status, from, to] = line.split('\t');
		if (!status) continue;
		if (status === 'D' && isTestFile(from)) removed.push(from);
		if (status.startsWith('R') && leavesTests(from, to)) removed.push(from);
	}
	return removed;
}

// The decision. Input: deleted paths, added test lines, test counts of base and head, labels.
export function evaluate({ deletedFiles = [], addedLines = [], baseCount = 0, headCount = 0, labels = [] }) {
	const findings = [];
	for (const path of deletedFiles.filter(isTestFile)) findings.push(`deleted test file ${path}`);
	for (const { file, line, text } of addedLines) {
		const weak = findWeakening(text);
		if (weak) findings.push(`${file}:${line} adds ${weak.word} (${text.trim()})`);
	}
	if (headCount < baseCount) findings.push(`the test count drops from ${baseCount} to ${headCount}`);
	const approved = labels.includes(APPROVAL_LABEL);
	return { ok: findings.length === 0 || approved, approved: approved && findings.length > 0, findings };
}

const SHA = /^[0-9a-f]{7,64}$/;
const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function countAt(revision) {
	const paths = git('ls-tree', '-r', '-z', '--name-only', revision, '--', ...TEST_ROOTS).split('\0').filter(isTestFile);
	return paths.reduce((sum, path) => sum + countTests(git('show', `${revision}:${path}`)), 0);
}

function main(argv) {
	const value = (name) => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : undefined; };
	const base = value('--base');
	const head = value('--head');
	if (!SHA.test(base ?? '') || !SHA.test(head ?? '')) {
		console.error('Usage: check-test-integrity.mjs --base <sha> --head <sha> [--labels <a,b>]');
		return 2;
	}
	const labels = String(value('--labels') ?? '').split(',').map((label) => label.trim()).filter(Boolean);
	const mergeBase = git('merge-base', base, head).trim();
	const deletedFiles = removedTestFilesZ(git('diff', '-z', '--name-status', '-M', '--diff-filter=DR', mergeBase, head));
	// --text: without it a .gitattributes file with `-diff` turns the diff into "Binary files differ" and hides the added lines.
	// The other options do the same for the git settings of the user.
	const addedLines = addedTestLines(git('diff', '-U0', '--no-color', '--text', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', mergeBase, head, '--', ...TEST_ROOTS));
	const result = evaluate({ deletedFiles, addedLines, baseCount: countAt(mergeBase), headCount: countAt(head), labels });
	for (const finding of result.findings) console.log(`- ${finding}`);
	if (!result.findings.length) console.log('The tests are not weaker.');
	else if (result.approved) console.log(`The label ${APPROVAL_LABEL} allows these changes.`);
	else console.log(`The tests are weaker. The owner can allow it with the label ${APPROVAL_LABEL}.`);
	return result.ok ? 0 : 1;
}

// The real path of both sides, so a call through a symbolic link also checks. Without it the script did nothing and passed.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)));
