#!/usr/bin/env node
// Fail a pull request that is Tier 3 without the owner label (roadmap #5, milestone 1.7, issue #491).
// Tier 3 means: the body says "Tier: 3", or the diff touches an owner path of owner-paths.txt.
// Usage: tier3-gate.mjs --body <file> --base <sha> --head <sha> [--labels <a,b>] [--list <file>]
// It shares the owner label and the path list with check-owner-paths.mjs.
// Limit: agents act under the owner login, so GitHub cannot tell who set the label. The check makes the rule visible.
// The functions below are pure. Only main() reads git and files. Git gets arguments, never a shell string.
// Exit: 0 pass, 1 Tier 3 without the label, 2 usage.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APPROVAL_LABEL, DIFF_ARGS, changedPathsZ, isOwnerPath, parseList } from './check-owner-paths.mjs';
import { tierValues } from './pr-fields.mjs';

// Fail closed: "Tier ...: 3" anywhere in the raw body, also in a comment, a code block or plain text.
// The parser of pr-fields.mjs only approximates the rendered page, so a crafted body could show the reader Tier 3 and the parser another tier (issue #561).
// A false positive only asks for the owner label.
export function rawTier3(body) {
	return /\bTier\b[^:\n]*:[ \t*]*3\b/i.test(String(body ?? ''));
}

// The reasons that make a pull request Tier 3, and whether the owner label allows it.
export function evaluate({ body = '', files = [], patterns = [], labels = [] }) {
	const reasons = [];
	// Any Tier line counts here, also a nested one, so this gate fails on its own when a body names Tier 3 anywhere in the record section.
	if (tierValues(body).some((value) => /^\**3\b/.test(value)) || rawTier3(body)) reasons.push('The body says Tier 3.');
	const touched = [...new Set(files.filter((path) => isOwnerPath(path, patterns)))].sort();
	for (const path of touched) reasons.push(`Owner path ${path}.`);
	const approved = labels.includes(APPROVAL_LABEL);
	return { ok: reasons.length === 0 || approved, tier3: reasons.length > 0, approved: approved && reasons.length > 0, reasons };
}

const SHA = /^[0-9a-f]{7,64}$/;
const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function main(argv) {
	const value = (name) => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : undefined; };
	const bodyFile = value('--body');
	const base = value('--base');
	const head = value('--head');
	if (!bodyFile || !SHA.test(base ?? '') || !SHA.test(head ?? '')) {
		console.error('Usage: tier3-gate.mjs --body <file> --base <sha> --head <sha> [--labels <a,b>] [--list <file>]');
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
	const result = evaluate({ body: readFileSync(bodyFile, 'utf8'), files, patterns, labels });
	for (const reason of result.reasons) console.log(`- ${reason}`);
	if (!result.tier3) console.log('No Tier 3 body and no owner path found.');
	else if (result.approved) console.log(`The label ${APPROVAL_LABEL} allows this change.`);
	else console.log(`This change needs the owner. The owner can allow it with the label ${APPROVAL_LABEL}.`);
	return result.ok ? 0 : 1;
}

// The real path of both sides, so a call through a symbolic link also checks. Without it the script did nothing and passed.
// "-" is a program from the standard input. Any other name that is no file is an error here, so a start by path never ends without a result.
// exitCode, not exit(): Node must write the whole output first, and the workflow reads its last line.
if (process.argv[1] && process.argv[1] !== '-' && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv.slice(2));
