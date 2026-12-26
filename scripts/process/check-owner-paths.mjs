#!/usr/bin/env node
// Check that a pull request touches no owner path without the owner label (roadmap #5, milestone 1.7, issue #487).
// Usage: check-owner-paths.mjs --base <sha> --head <sha> [--labels <a,b>] [--list <file>]
// The list of owner paths is owner-paths.txt next to this script, unless --list names another file.
// The functions below are pure. Only main() reads git and the list file. Git gets arguments, never a shell string.
// Limit: agents act under the owner login, so GitHub cannot tell who set the label. The check makes the rule visible.
// Exit: 0 pass, 1 an owner path without the label, 2 usage.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const APPROVAL_LABEL = 'owner-approved';

// The owner paths of a list file: one for each line, without comments and blank lines.
export function parseList(text) {
	return String(text ?? '')
		.split('\n')
		.map((line) => line.replace(/#.*$/, '').trim())
		.filter(Boolean);
}

// True when the path is an owner path. A pattern is one of:
// - a file: the same path;
// - a folder (ends with /): a path inside it, or the folder name itself (a symlink or a submodule);
// - */ plus a file or a folder: the same in any folder.
// The match ignores case, because a case-insensitive file system (macOS) reads Agents.md as AGENTS.md.
export function isOwnerPath(path, patterns) {
	if (typeof path !== 'string' || !path) return false;
	const file = path.toLowerCase();
	return patterns.some((raw) => {
		const anywhere = raw.startsWith('*/');
		const pattern = (anywhere ? raw.slice(2) : raw).toLowerCase();
		const folder = pattern.endsWith('/');
		const name = folder ? pattern.slice(0, -1) : pattern;
		const at = (candidate) => candidate === name || (folder && candidate.startsWith(pattern));
		if (at(file)) return true;
		if (!anywhere) return false;
		// Every suffix of the path that starts after a /.
		for (let i = file.indexOf('/'); i >= 0; i = file.indexOf('/', i + 1)) if (at(file.slice(i + 1))) return true;
		return false;
	});
}

// The git arguments that list the changed paths. --no-renames lists a rename with both names, and
// --ignore-submodules=none lists a submodule that .gitmodules hides.
export const DIFF_ARGS = ['diff', '-z', '--name-only', '--no-renames', '--ignore-submodules=none'];

// The changed paths of `git diff -z --name-only --no-renames`: a rename gives both names.
export function changedPathsZ(output) {
	return String(output ?? '').split('\0').filter(Boolean);
}

export function evaluate({ files = [], patterns = [], labels = [] }) {
	const touched = [...new Set(files.filter((path) => isOwnerPath(path, patterns)))].sort();
	const approved = labels.includes(APPROVAL_LABEL);
	return { ok: touched.length === 0 || approved, approved: approved && touched.length > 0, touched };
}

const SHA = /^[0-9a-f]{7,64}$/;
const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function main(argv) {
	const value = (name) => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : undefined; };
	const base = value('--base');
	const head = value('--head');
	if (!SHA.test(base ?? '') || !SHA.test(head ?? '')) {
		console.error('Usage: check-owner-paths.mjs --base <sha> --head <sha> [--labels <a,b>] [--list <file>]');
		return 2;
	}
	const listFile = value('--list') ?? fileURLToPath(new URL('owner-paths.txt', import.meta.url));
	const patterns = parseList(readFileSync(listFile, 'utf8'));
	if (!patterns.length) {
		console.error(`The list ${listFile} has no owner paths.`);
		return 2;
	}
	const labels = String(value('--labels') ?? '').split(',').map((label) => label.trim()).filter(Boolean);
	const mergeBase = git('merge-base', base, head).trim();
	const files = changedPathsZ(git(...DIFF_ARGS, mergeBase, head));
	const result = evaluate({ files, patterns, labels });
	for (const path of result.touched) console.log(`- owner path ${path}`);
	if (!result.touched.length) console.log('The pull request touches no owner path.');
	else if (result.approved) console.log(`The label ${APPROVAL_LABEL} allows these changes.`);
	else console.log(`The pull request touches an owner path. The owner can allow it with the label ${APPROVAL_LABEL}.`);
	return result.ok ? 0 : 1;
}

// The real path of both sides, so a call through a symbolic link also checks. Without it the script did nothing and passed.
// "-" is a program from the standard input. Any other name that is no file is an error here, so a start by path never ends without a result.
// exitCode, not exit(): Node must write the whole output first, and the workflow reads its last line.
if (process.argv[1] && process.argv[1] !== '-' && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv.slice(2));
