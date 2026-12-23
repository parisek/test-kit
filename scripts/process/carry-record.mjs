#!/usr/bin/env node
// Carry the Codex record of a pull request to its new head when the change is the same (docs/codex-gate.md, "Carry a record").
// A merge of main into the branch changes the head SHA. The change of the pull request can stay the same: then Codex has
// nothing new to read. This script proves that and posts the record again for the new head. Codex does not run.
// Usage: carry-record.mjs <pr-number> [--post]
// Without --post it only prints the result. Run it in a checkout of the repository. Env: GH (the gh binary).
// The functions below are pure. Only main() calls git and gh, with argument lists, never through a shell.
// Exit: 0 the record can move (with --post: it is posted), 1 it cannot, Codex must review the head, 2 the script could not run.
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MARKER, approvalBlockers, parseRecord, validateRecord } from './records.mjs';

export const CONTEXTS = ['review/codex', 'review/codex-stack'];
// The one file where only the added and removed lines count: each pull request adds its line at the same place.
export const CHANGELOG = 'CHANGELOG.md';
const SHA = /^[0-9a-f]{40}$/;

// The output of `git diff --raw -z --no-abbrev --no-renames`: a Map of path to { modes, blobs }.
export function parseRaw(text) {
	const files = new Map();
	const parts = String(text).split('\0');
	for (let at = 0; at + 1 < parts.length; at += 2) {
		const [, oldMode, newMode, oldBlob, newBlob] = /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) [A-Z]\d*$/.exec(parts[at]) ?? [];
		if (!oldMode) throw new Error(`Unexpected line of git diff --raw: ${parts[at].slice(0, 80)}`);
		files.set(parts[at + 1], { modes: `${oldMode} ${newMode}`, blobs: `${oldBlob} ${newBlob}` });
	}
	return files;
}

// The hunks of the patch of one file without line numbers. The heading after "@@" stays, so a hunk that moved to
// another function is a difference.
export function hunkText(patch) {
	const lines = String(patch).split('\n');
	const start = lines.findIndex((line) => line.startsWith('@@ '));
	return start < 0 ? '' : lines.slice(start).map((line) => line.replace(/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/, '@@')).join('\n');
}

// The added and removed lines of a changelog patch, without context, blank lines and group headings ("### Fixed").
// A merge drops such a heading when main got the same one.
export function changedLines(patch) {
	return hunkText(patch).split('\n').filter((line) => /^[+-]/.test(line) && !/^.(?:\s*$|### )/.test(line));
}

// The lines of the section "## [Unreleased]" of a changelog.
export function unreleasedLines(text) {
	const lines = String(text).split('\n');
	const start = lines.findIndex((line) => /^## \[Unreleased\]\s*$/i.test(line));
	if (start < 0) return new Set();
	const end = lines.findIndex((line, at) => at > start && /^## /.test(line));
	return new Set(lines.slice(start + 1, end < 0 ? undefined : end));
}

// Compare two changes. before and after: { files: Map of parseRaw, patch(path): string }. changelog: the text of the file on the new head.
// Returns the reasons why the changes differ. Empty means the same change.
export function changeDifferences(before, after, { changelog = '' } = {}) {
	const reasons = [];
	if (!before.files.size) reasons.push('The reviewed change is empty.');
	for (const path of before.files.keys()) if (!after.files.has(path)) reasons.push(`${path}: no longer in the change.`);
	for (const [path, now] of after.files) {
		const old = before.files.get(path);
		if (!old) { reasons.push(`${path}: new in the change.`); continue; }
		if (old.modes !== now.modes) { reasons.push(`${path}: another file mode, or added or deleted now.`); continue; }
		if (old.blobs === now.blobs) continue;
		if (path === CHANGELOG) {
			const lines = changedLines(after.patch(path));
			if (changedLines(before.patch(path)).join('\n') !== lines.join('\n')) { reasons.push(`${path}: other lines changed.`); continue; }
			const open = unreleasedLines(changelog);
			if (lines.some((line) => line[0] === '+' && !open.has(line.slice(1)))) reasons.push(`${path}: an added line is not in the section [Unreleased].`);
			continue;
		}
		const hunks = hunkText(after.patch(path));
		if (!hunks || hunkText(before.patch(path)) !== hunks) reasons.push(`${path}: the hunks differ.`);
	}
	return reasons;
}

// The newest Codex record of a pull request. comments: the issue comments of the GitHub API, in any order.
// Only an unedited comment of the owner or a collaborator counts (docs/process-skills.md, "Review record").
export function newestCodexRecord(comments) {
	return comments
		.filter((comment) => ['OWNER', 'COLLABORATOR'].includes(comment.author_association) && comment.created_at === comment.updated_at)
		.map((comment) => ({ comment, parsed: parseRecord(comment.body) }))
		.filter(({ parsed }) => parsed.ok && parsed.record.mode === 'pr' && parsed.record.reviewer === 'codex')
		.sort((a, b) => (a.comment.created_at < b.comment.created_at ? 1 : a.comment.created_at > b.comment.created_at ? -1 : b.comment.id - a.comment.id))
		.map(({ comment, parsed }) => ({ id: comment.id, url: comment.html_url, record: parsed.record }))[0];
}

// The status of the gate that belongs to a record, and the left side of the diff that Codex read.
// statuses: the commit statuses of the reviewed SHA, newest first, as the GitHub API gives them.
export function reviewedBase(statuses, { url, approved }) {
	for (const context of CONTEXTS) {
		const status = statuses.find((entry) => entry.context === context);
		if (!status || status.target_url !== url || status.state !== (approved ? 'success' : 'failure')) continue;
		const base = /\(base ([0-9a-f]{40})\)$/.exec(status.description ?? '')?.[1];
		if (base) return base;
	}
	return undefined;
}

// The comment for the new head. The verdict and every judgement stay. Only the SHA and one evidence line are new.
export function carriedComment({ record, url }, { sha, base, reviewedAgainst }) {
	const from = record.sha;
	const next = { ...record, sha, evidence: [...record.evidence, `scripts/process/carry-record.mjs: ${sha} against ${base} is the same change as ${from} against ${reviewedAgainst}`] };
	return [
		MARKER, '```json', JSON.stringify(next), '```', '',
		`- Carried from the [Codex record of \`${from.slice(0, 7)}\`](${url}), which holds the findings. Codex did not run again: the change of this pull request is the same.`, '',
		'---', `_Carried to \`${sha.slice(0, 7)}\` by \`scripts/process/carry-record.mjs\`._`,
	].join('\n');
}

const GH = process.env.GH ?? 'gh';
const run = (command, args, options = {}) => execFileSync(command, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });
const git = (...args) => run('git', args);
// A patch is read as latin1, so each byte of a file that is not UTF-8 stays distinct.
const patchOf = (base, head) => (path) => run('git', ['diff', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-U3', base, head, '--', `:(top,literal)${path}`], { encoding: 'latin1' });
const api = (path) => JSON.parse(run(GH, ['api', path]));
const send = (path, body) => run(GH, ['api', path, '--method', 'POST', '--input', '-'], { input: JSON.stringify(body) });

function allPages(path) {
	const items = [];
	for (let page = 1; ; page += 1) {
		const batch = api(`${path}?per_page=100&page=${page}`);
		items.push(...batch);
		if (batch.length < 100) return items;
	}
}

function mergeBase(a, b) {
	const bases = git('merge-base', '--all', a, b).split('\n').filter(Boolean);
	if (bases.length !== 1) throw new Error(`${b} has ${bases.length} merge bases with ${a}, not one.`);
	return bases[0];
}

function main(argv) {
	const [pr, ...options] = argv;
	if (!/^\d+$/.test(pr ?? '') || options.some((option) => option !== '--post')) {
		console.error('Usage: carry-record.mjs <pr-number> [--post]');
		return 2;
	}
	const no = (message) => { console.log(`#${pr}: ${message} Codex must review this head.`); return 1; };
	const pull = api(`repos/{owner}/{repo}/pulls/${pr}`);
	const sha = pull.head.sha;
	const main_ = pull.base.repo.default_branch;
	if (!SHA.test(sha)) throw new Error('The head SHA is not 40 hex characters.');
	if (pull.state !== 'open') return no('the pull request is not open.');
	if (pull.head.repo?.full_name !== pull.base.repo.full_name) return no('the head is outside this repository.');
	if (pull.base.ref !== main_) return no(`the base is not ${main_}. Merge the lower pull request first, then set the base to ${main_}.`);

	const newest = newestCodexRecord(allPages(`repos/{owner}/{repo}/issues/${pr}/comments`));
	if (!newest) return no('it has no Codex record.');
	const { record } = newest;
	const valid = validateRecord(record);
	if (!valid.ok) return no(`the newest Codex record is invalid: ${valid.errors.join(' ')}`);
	const own = allPages(`repos/{owner}/{repo}/commits/${sha}/statuses`).find((entry) => entry.context === 'review/codex');
	if (record.sha === sha && own?.target_url === newest.url) { console.log(`#${pr}: the newest Codex record is already on the head ${sha.slice(0, 7)}.`); return 0; }
	if (own && own.state !== 'error') return no(`review/codex is already ${own.state} on this head.`);
	if (record.verdict === 'conflicts') return no('the newest Codex record says conflicts.');
	const approved = approvalBlockers(record).length === 0;
	const reviewedAgainst = reviewedBase(allPages(`repos/{owner}/{repo}/commits/${record.sha}/statuses`), { url: newest.url, approved });
	if (!reviewedAgainst) return no(`no gate status of ${record.sha.slice(0, 7)} belongs to that record and names its base.`);

	git('fetch', '-q', 'origin', main_);
	for (const commit of [sha, record.sha, reviewedAgainst]) git('fetch', '-q', 'origin', commit);
	const base = mergeBase(`origin/${main_}`, sha);
	const change = (from, to) => ({ files: parseRaw(git('diff', '--raw', '-z', '--no-abbrev', '--no-renames', from, to)), patch: patchOf(from, to) });
	const after = change(base, sha);
	const changelog = after.files.has(CHANGELOG) && !after.files.get(CHANGELOG).modes.endsWith(' 000000')
		? run('git', ['show', `${sha}:${CHANGELOG}`], { encoding: 'latin1' }) : '';
	const reasons = changeDifferences(change(reviewedAgainst, record.sha), after, { changelog });
	for (const reason of reasons) console.log(`- ${reason}`);
	if (reasons.length) return no(`the change differs from ${record.sha.slice(0, 7)}.`);

	console.log(`#${pr}: ${sha.slice(0, 7)} is the same change as ${record.sha.slice(0, 7)} (${record.verdict}).`);
	if (!options.includes('--post')) return 0;
	const posted = JSON.parse(send(`repos/{owner}/{repo}/issues/${pr}/comments`, { body: carriedComment(newest, { sha, base, reviewedAgainst }) }));
	// The same order as the gate: the label first, so a failed move never leaves a success status behind.
	run(fileURLToPath(new URL('gate-label.sh', import.meta.url)), [pr, approved ? 'codex-approved' : 'owner']);
	send(`repos/{owner}/{repo}/statuses/${sha}`, {
		state: approved ? 'success' : 'failure', context: 'review/codex', target_url: posted.html_url,
		description: `Codex: ${record.verdict}${approved ? '' : ', no approval'}, carried from ${record.sha.slice(0, 7)} (base ${base})`,
	});
	console.log(posted.html_url);
	return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try { process.exitCode = main(process.argv.slice(2)); } catch (error) {
		console.error(`carry-record: ${error.message}`);
		process.exitCode = 2;
	}
}
