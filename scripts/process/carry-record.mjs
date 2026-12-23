#!/usr/bin/env node
// Carry the Codex record of a pull request to its new head when the change is the same (docs/codex-gate.md, "Carry a record").
// A merge of main into the branch changes the head SHA. Codex has nothing new to read when the new head is exactly what
// git makes from the reviewed change and the new main. This script does that merge again, compares the trees and posts the
// record for the new head. Codex does not run.
// Usage: carry-record.mjs <pr-number> [--post]
// Without --post it only prints the result. It needs git 2.41 or newer. Env: GH (the gh binary).
// The exported functions are pure. Only main() and its helpers call git and gh, with argument lists, never through a shell.
// Exit: 0 the record can move (with --post: it is on the head), 1 it cannot, 2 the script could not run.
import { execFileSync, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LEGACY_MARKERS, MARKER, approvalBlockers, parseRecord, validateRecord } from './records.mjs';

// The gate sets the first context for a pull request against the default branch and the second one for a layer of a stack.
export const CONTEXTS = ['review/codex', 'review/codex-stack'];
// The one file that may differ from the merge of git: each pull request adds its line at the same place.
export const CHANGELOG = 'CHANGELOG.md';
// The review instruction. The specification and the design files come from .agent/project.conf.
const RULE_FILES = ['AGENTS.md', 'docs/process.md', 'docs/vision.md', 'docs/skills/vision-check.md', '.agent/project.conf'];
const OWN_FILES = ['carry-record.mjs', 'records.mjs', 'gate-label.sh'];
const SHA = /^[0-9a-f]{40}$/;
const GROUP_HEADING = /^### (?:Added|Changed|Deprecated|Removed|Fixed|Security)\s*$/;

// The files of the keys "spec" and "design_files" of .agent/project.conf.
export function configuredRuleFiles(conf) {
	return ['spec', 'design_files'].flatMap((key) => (new RegExp(`^\\s*${key}\\s*=(.*)$`, 'm').exec(conf)?.[1] ?? '').split(/\s+/).filter(Boolean));
}

// A changelog in two parts: the lines of the section "## [Unreleased]" and all other lines. Undefined without exactly one such section.
export function splitChangelog(text) {
	const lines = String(text).split('\n');
	const starts = lines.flatMap((line, at) => (/^## \[Unreleased\]\s*$/i.test(line) ? [at] : []));
	if (starts.length !== 1) return undefined;
	const next = lines.findIndex((line, at) => at > starts[0] && /^## /.test(line));
	const end = next < 0 ? lines.length : next;
	return { unreleased: lines.slice(starts[0] + 1, end), rest: [...lines.slice(0, starts[0] + 1), ...lines.slice(end)].join('\n') };
}

// The added and removed lines of a changelog patch, without context, blank lines and group headings such as "### Fixed".
// A merge drops such a heading when main got the same one.
export function changedEntries(patch) {
	const lines = String(patch).split('\n');
	const start = lines.findIndex((line) => line.startsWith('@@ '));
	return start < 0 ? [] : lines.slice(start).filter((line) => /^[+-]/.test(line) && line.slice(1).trim() !== '' && !GROUP_HEADING.test(line.slice(1)));
}

// Why the changelog of the new head is not "the new main plus the reviewed entries". Empty means that it is.
export function changelogDifferences({ reviewedPatch, patch, text, mainText }) {
	const now = splitChangelog(text);
	const before = splitChangelog(mainText);
	if (!now || !before) return [`${CHANGELOG}: it does not have exactly one section [Unreleased].`];
	if (now.rest !== before.rest) return [`${CHANGELOG}: a line outside the section [Unreleased] differs from main.`];
	if (changedEntries(reviewedPatch).join('\n') !== changedEntries(patch).join('\n')) return [`${CHANGELOG}: the entries of this pull request changed.`];
	return [];
}

// The comments that can hold the Codex record of a pull request, newest first. comments: the issue comments of the GitHub API.
// Only the owner and collaborators count: anyone can comment on a public repository. A comment with the marker that does not
// parse stays in the list, so the caller stops there and never falls back to an older record.
export function codexRecords(comments) {
	return comments
		.filter((comment) => ['OWNER', 'COLLABORATOR'].includes(comment.author_association))
		.filter((comment) => [MARKER, ...LEGACY_MARKERS].includes(String(comment.body).split(/\r?\n/)[0].trim()))
		.map((comment) => ({ id: comment.id, url: comment.html_url, body: comment.body, at: comment.created_at, edited: comment.created_at !== comment.updated_at, ...parseRecord(comment.body) }))
		.filter((entry) => !entry.ok || (entry.record.mode === 'pr' && entry.record.reviewer === 'codex'))
		.sort((a, b) => (a.at === b.at ? b.id - a.id : a.at < b.at ? 1 : -1));
}

// Why an entry of codexRecords() cannot be used. Undefined means that it can.
export function unusable(entry) {
	if (!entry) return 'there is no Codex record.';
	if (!entry.ok) return `the newest review record does not parse: ${entry.errors.join(' ')}`;
	if (entry.edited) return 'the newest Codex record was edited.';
	const valid = validateRecord(entry.record);
	return valid.ok ? undefined : `the newest Codex record is invalid: ${valid.errors.join(' ')}`;
}

// The left side of the reviewed diff and the commit of the rules, from the status that the gate or this script set for a record.
// statuses: the commit statuses of the reviewed SHA, newest first, as the GitHub API gives them.
export function reviewedAgainst(statuses, { url, record, approved }) {
	const status = statuses.find((entry) => entry.context === CONTEXTS[Object.hasOwn(record, 'layer') ? 1 : 0]);
	if (!status || status.target_url !== url || status.state !== (approved ? 'success' : 'failure')) return undefined;
	const [, base, rules] = /\(base ([0-9a-f]{40}), rules ([0-9a-f]{12})\)$/.exec(status.description ?? '') ?? [];
	return base && { base, rules };
}

// The comment for the new head. The verdict and every judgement stay. The SHA and one evidence line are new, and the field
// "layer" goes away: the new head holds only this change on top of the default branch.
export function carriedComment({ record, url }, { sha, base, reviewedBase }) {
	const { layer, ...rest } = record;
	const next = { ...rest, sha, evidence: [...record.evidence, `scripts/process/carry-record.mjs: ${sha} is the merge of ${base} and the reviewed change ${reviewedBase}..${record.sha}`] };
	return [
		MARKER, '```json', JSON.stringify(next), '```', '',
		`- Carried from the [Codex record of \`${record.sha.slice(0, 7)}\`](${url}), which holds the findings. Codex did not run again: the change of this pull request is the same.`, '',
		'---', `_Carried to \`${sha.slice(0, 7)}\` by \`scripts/process/carry-record.mjs\`._`,
	].join('\n');
}

const GH = process.env.GH ?? 'gh';
const run = (command, args, options = {}) => execFileSync(command, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });
const git = (...args) => run('git', args).trim();
// File content is read as latin1, so each byte that is not UTF-8 stays distinct.
const show = (commit, path) => run('git', ['show', `${commit}:${path}`], { encoding: 'latin1' });
const changelogPatch = (from, to) => run('git', ['diff', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-U0', from, to, '--', `:(top,literal)${CHANGELOG}`], { encoding: 'latin1' });
const api = (path) => JSON.parse(run(GH, ['api', path]));
const send = (path, body) => JSON.parse(run(GH, ['api', path, '--method', 'POST', '--input', '-'], { input: JSON.stringify(body) }));
const isAncestor = (a, b) => {
	const { status } = spawnSync('git', ['merge-base', '--is-ancestor', a, b]);
	if (status !== 0 && status !== 1) throw new Error(`git cannot compare ${a} and ${b}.`);
	return status === 0;
};

function allPages(path) {
	const items = [];
	for (let page = 1; ; page += 1) {
		const batch = api(`${path}?per_page=100&page=${page}`);
		items.push(...batch);
		if (batch.length < 100) return items;
	}
}
const statusesOf = (sha) => allPages(`repos/{owner}/{repo}/commits/${sha}/statuses`).filter((entry) => CONTEXTS.includes(entry.context));

// Why the new head is not the merge of the new main and the reviewed change. Empty means that it is.
function treeDifferences({ reviewedBase, reviewed, base, sha }) {
	// No attribute of the checkout counts, so no .gitattributes selects another merge driver.
	const noAttributes = `--attr-source=${run('git', ['hash-object', '-t', 'tree', '--stdin'], { input: '' }).trim()}`;
	const merge = spawnSync('git', [noAttributes, 'merge-tree', '--write-tree', '--no-messages', '--name-only', '-z', `--merge-base=${reviewedBase}`, base, reviewed], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
	if (merge.status !== 0 && merge.status !== 1) throw new Error(`git merge-tree failed: ${merge.error?.message ?? merge.stderr}`);
	const [tree, ...conflicts] = merge.stdout.split('\0').filter(Boolean);
	if (!SHA.test(tree ?? '')) throw new Error('git merge-tree printed no tree.');
	const reasons = conflicts.filter((path) => path !== CHANGELOG).map((path) => `${path}: the merge has a conflict.`);
	const parts = run('git', ['diff-tree', '-r', '--raw', '-z', '--no-renames', '--no-abbrev', '--ignore-submodules=none', tree, sha]).split('\0');
	let changelog = conflicts.includes(CHANGELOG);
	for (let at = 0; at + 1 < parts.length; at += 2) {
		const path = parts[at + 1];
		if (path === CHANGELOG && parts[at].startsWith(':100644 100644 ')) changelog = true;
		else if (!conflicts.includes(path) || path === CHANGELOG) reasons.push(`${path}: it differs from the merge.`);
	}
	if (changelog && !reasons.length) reasons.push(...changelogDifferences({
		reviewedPatch: changelogPatch(reviewedBase, reviewed), patch: changelogPatch(base, sha), text: show(sha, CHANGELOG), mainText: show(base, CHANGELOG),
	}));
	return reasons;
}

function main(argv) {
	const [pr, ...options] = argv;
	if (!/^\d+$/.test(pr ?? '') || options.some((option) => option !== '--post')) {
		console.error('Usage: carry-record.mjs <pr-number> [--post]');
		return 2;
	}
	const no = (message) => { console.log(`#${pr}: not carried: ${message}`); return 1; };
	const pull = api(`repos/{owner}/{repo}/pulls/${pr}`);
	const sha = pull.head.sha;
	const target = pull.base.repo.default_branch;
	if (!SHA.test(sha)) throw new Error('The head SHA is not 40 hex characters.');
	if (pull.state !== 'open') return no('the pull request is not open.');
	if (pull.head.repo?.full_name !== pull.base.repo.full_name) return no('the head is outside this repository.');
	if (pull.base.ref !== target) return no(`the base is not ${target}. Merge the lower pull request first, then set the base to ${target}.`);

	git('fetch', '-q', 'origin', target);
	const tip = git('rev-parse', '--verify', `refs/remotes/origin/${target}^{commit}`);
	// A pull request must not bring its own rules for the carry.
	for (const file of OWN_FILES) {
		const own = git('hash-object', '--no-filters', fileURLToPath(new URL(file, import.meta.url)));
		if (own !== git('rev-parse', '--verify', `${tip}:scripts/process/${file}`)) throw new Error(`scripts/process/${file} differs from origin/${target}. Run the script from a checkout of ${target}.`);
	}

	let [newest, before] = codexRecords(allPages(`repos/{owner}/{repo}/issues/${pr}/comments`));
	let problem = unusable(newest);
	if (problem) return no(problem);
	const own = statusesOf(sha);
	// An earlier --post stopped after the comment: finish it. The comment must equal the one that this run would post.
	let unfinished;
	if (newest.record.sha === sha && !own.length && before) {
		problem = unusable(before);
		if (problem) return no(problem);
		unfinished = newest;
		newest = before;
	}
	const { record } = newest;
	const approved = approvalBlockers(record, { layer: true }).length === 0;
	if (!approved && record.verdict !== 'needs-owner') return no(`the newest Codex record is no approval (verdict ${record.verdict}). Fix or rebut it, then Codex reviews the head.`);
	if (record.sha === sha && !Object.hasOwn(record, 'layer')) {
		if (!reviewedAgainst(own, { url: newest.url, record, approved })) return no('the head has a Codex record, but its status does not belong to it.');
		console.log(`#${pr}: the Codex record (${record.verdict}) is already on the head ${sha.slice(0, 7)}.`);
		return 0;
	}
	const blocking = pull.labels.map((label) => label.name).find((name) => name === 'gate/codex-changes' || (approved && name === 'gate/owner'));
	if (blocking) return no(`the label ${blocking} waits for a person or a fix.`);

	for (const commit of [sha, record.sha]) git('fetch', '-q', 'origin', commit);
	if (!isAncestor(record.sha, sha)) return no(`the head does not hold the reviewed commit ${record.sha.slice(0, 7)}.`);
	// A later result of the gate counts more than this record, also a held or a failed run.
	const later = record.sha === sha ? [] : git('rev-list', `${record.sha}..${sha}`, `^${tip}`).split('\n').filter(Boolean);
	for (const commit of later) if (statusesOf(commit).length) return no(`the gate already ran on the later commit ${commit.slice(0, 7)}.`);
	const reviewed = reviewedAgainst(statusesOf(record.sha), { url: newest.url, record, approved });
	if (!reviewed) return no(`no gate status of ${record.sha.slice(0, 7)} belongs to that record and names its base and its rules.`);
	git('fetch', '-q', 'origin', reviewed.base);

	const rules = git('rev-parse', '--verify', `${reviewed.rules}^{commit}`);
	if (!isAncestor(rules, tip)) return no(`the rules commit ${reviewed.rules} is not on ${target}.`);
	const ruleFiles = [...RULE_FILES, ...configuredRuleFiles(show(tip, '.agent/project.conf'))].map((path) => `:(top,literal)${path}`);
	const changedRules = git('diff', '--name-only', '--no-renames', '--no-ext-diff', rules, tip, '--', ...ruleFiles);
	if (changedRules) return no(`the rules changed on ${target} since the review: ${changedRules.split('\n').join(', ')}.`);

	const bases = git('merge-base', '--all', tip, sha).split('\n').filter(Boolean);
	if (bases.length !== 1) return no(`the head has ${bases.length} merge bases with ${target}, not one.`);
	const [base] = bases;
	const reasons = treeDifferences({ reviewedBase: reviewed.base, reviewed: record.sha, base, sha });
	for (const reason of reasons) console.log(`- ${reason}`);
	if (reasons.length) return no(`the head is not the merge of ${target} and the change that Codex reviewed at ${record.sha.slice(0, 7)}.`);

	const comment = carriedComment(newest, { sha, base, reviewedBase: reviewed.base });
	if (unfinished && unfinished.body !== comment) return no('the head has a Codex record without a status.');
	console.log(`#${pr}: ${sha.slice(0, 7)} holds the same change as ${record.sha.slice(0, 7)} (${record.verdict}).`);
	if (!options.includes('--post')) return 0;
	const url = unfinished?.url ?? send(`repos/{owner}/{repo}/issues/${pr}/comments`, { body: comment }).html_url;
	// The same order as the gate: the label before the status, so a failed move never leaves a success status behind.
	run(fileURLToPath(new URL('gate-label.sh', import.meta.url)), [pr, approved ? 'codex-approved' : 'owner']);
	send(`repos/{owner}/{repo}/statuses/${sha}`, {
		state: approved ? 'success' : 'failure', context: CONTEXTS[0], target_url: url,
		description: `Codex: ${record.verdict}${approved ? '' : ', no approval'}, carried from ${record.sha.slice(0, 7)} (base ${base}, rules ${tip.slice(0, 12)})`,
	});
	console.log(url);
	return 0;
}

// The real path of both sides, so a call through a symbolic link also runs.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	try { process.exitCode = main(process.argv.slice(2)); } catch (error) {
		console.error(`carry-record: ${error.stderr?.toString().trim() || error.message}`);
		process.exitCode = 2;
	}
}
