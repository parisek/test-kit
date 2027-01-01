#!/usr/bin/env node
// Decide how a pull request is reviewed (docs/process.md, section 4, "Size of a review"). The script decides, never a model.
// Usage:
//   review-plan.mjs plan <pr> --reviewer codex|claude --out <folder> [--base <sha> --rules <sha>] [--layer]
//     What this reviewer reads: the whole change or the change since its last record, the effort, and which reviews the
//     change needs. It writes plan.json, spec.md, spec-index.md, spec-focus.md and, for a delta review, earlier-record.md.
//     codex-gate.sh names the base and the rules. --layer: a layer of a stack always gets a full review by both models.
//   review-plan.mjs check <pr>
//     The proof before a merge: CI, the reviews that the change needs, and each delta review down to its full review.
//     It runs carry-record.mjs for the Codex record. It writes nothing.
// A case that the script cannot decide gives the larger review: full, both models, high effort.
// The exported functions are pure. Only the code below "main" calls git and gh, with argument lists, never through a shell.
// Env: GH (the gh binary).
// Exit of plan: 0, or 2 when it could not run. Exit of check: 0 each condition of the reviews and CI holds, 3 the records are
// on the head and the owner decides, 1 not ready, 2 it could not run.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTEXTS, RULE_FILES, codexRecords, configuredFiles, isCarried, isGateStatus, requirementBlocks, reviewRecords, reviewedAgainst, reviewedInCloud, unusable } from './carry-record.mjs';
import { isOwnerPath, parseList } from './check-owner-paths.mjs';
import { devDependencyProblems } from './dev-dependencies.mjs';
import { tierValues } from './pr-fields.mjs';
import { DEFAULT_REQUIREMENT_PATTERN, approvalBlockers, requirementIdsFrom } from './records.mjs';
import { focusText, idsIn, indexText } from './spec-index.mjs';
import { rawTier3 } from './tier3-gate.mjs';

export const REVIEWERS = ['codex', 'claude'];
// The most that all delta reviews since the last full review may cover together. An estimate, not a measured limit.
export const DELTA = { lines: 200, files: 10 };
// A file that names a dependency. Without the proof of dev-dependencies.mjs it can change the runtime.
const MANIFEST = /(?:^|\/)(?:package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|composer\.json|composer\.lock)$/i;
const PLAIN = ['100644', '100755', '000000'];

// The risk of a diff: { risk: 'low' | 'medium' | 'high', reasons }. files: [{ path, oldMode, newMode }].
// dependencyProblems: the answer of devDependencyProblems() for the same diff. high: paths of the two lists and the specification.
export function riskOf({ files, ownerPaths, highPaths, spec, dependencyProblems }) {
	if (!files.length) return { risk: 'high', reasons: ['the diff is empty'] };
	const proven = dependencyProblems.length === 0;
	const reasons = files.flatMap(({ path, oldMode, newMode }) => {
		if (isOwnerPath(path, ownerPaths)) return [`owner path ${path}`];
		if (isOwnerPath(path, highPaths)) return [`high-risk path ${path}`];
		if (isOwnerPath(path, spec)) return [`the specification ${path}`];
		if (MANIFEST.test(path) && !proven) return [`${path} without the proof that only development dependencies change`];
		return PLAIN.includes(oldMode) && PLAIN.includes(newMode) ? [] : [`${path} is no plain file`];
	});
	if (reasons.length) return { risk: 'high', reasons };
	if (proven) return { risk: 'low', reasons: ['only development dependencies'] };
	return files.every(({ path }) => /\.md$/i.test(path)) ? { risk: 'low', reasons: ['only documents'] } : { risk: 'medium', reasons: ['code'] };
}

// A text that says who wrote the change, beside the trailers. A mention of a model in a sentence is no such sign.
const MADE = '\\b(?:written|built|made|created|generated|implemented|authored) (?:by|with|in)\\W+';
const SIGNS = {
	claude: new RegExp(`${MADE}claude\\b|claude\\.ai/code|claude\\.com/claude-code|^claude-session:|^claude/`, 'im'),
	codex: new RegExp(`${MADE}(?:openai )?codex\\b|chatgpt\\.com/codex|^codex-session:|^codex/`, 'im'),
};

// The models that wrote the commits, from the author and the trailer Co-Authored-By. Undefined when a commit names none.
// commits: the author and the trailers of each commit. others: the other texts that can name a model (the commit messages,
// the body, the branch). A second model there counts as an author too, so a contradiction asks for both reviews.
// The author of the change writes all of these texts. So this catches a mistake and a contradiction, not a consistent lie.
export function authorModels(commits, others = []) {
	const models = new Set();
	for (const text of commits) {
		const found = [['claude', /\bclaude\b|@anthropic\.com/i], ['codex', /\bcodex\b|@openai\.com/i]].filter(([, pattern]) => pattern.test(text));
		if (!found.length) return undefined;
		for (const [name] of found) models.add(name);
	}
	if (!models.size) return undefined;
	for (const [name, sign] of Object.entries(SIGNS)) if (others.some((text) => sign.test(text ?? ''))) models.add(name);
	return [...models];
}

// The tier that the body of the pull request names: the highest one. Undefined when it names none.
export function claimedTier(body) {
	if (rawTier3(body)) return 3;
	const tiers = tierValues(body).map((value) => Number(/^\**([123])\b/.exec(value)?.[1])).filter(Boolean);
	return tiers.length ? Math.max(...tiers) : undefined;
}

// The reviews that the change needs: { reviewers, reasons }. One review is enough only when nothing speaks against it.
// tiers: the tier of each valid record on the head. open: reviewers whose newest record is no approval or cannot be read.
export function neededReviews({ risk, authors, claimed, tiers = [], open = [], carried = false, layer = false }) {
	const reasons = [];
	if (layer) reasons.push('it is a layer of a stack');
	if (risk !== 'low' && risk !== 'medium') reasons.push('the risk of its paths is high');
	if (claimed !== 1) reasons.push(claimed ? `its body names tier ${claimed}` : 'its body names no tier');
	if (tiers.some((tier) => tier !== 1)) reasons.push(`a reviewer names tier ${Math.max(...tiers)}`);
	if (authors?.length !== 1) reasons.push(authors ? 'both models wrote it' : 'a commit does not name the model that wrote it');
	const other = REVIEWERS.filter((name) => !authors?.includes(name));
	const objections = open.filter((name) => !other.includes(name));
	if (objections.length) reasons.push(`the newest record of ${objections.join(' and ')} is no approval`);
	if (carried) reasons.push('the Codex record is carried, so a second model reads the merged state');
	return reasons.length ? { reviewers: REVIEWERS, reasons } : { reviewers: other, reasons: [`tier 1, written by ${authors[0]}`] };
}

// The size of `git diff --numstat -z --no-renames`: { lines, paths }. lines is undefined when a file is binary.
export function sizeOf(numstat) {
	const rows = String(numstat).split('\0').filter(Boolean).map((row) => row.split('\t'));
	const counts = rows.flatMap(([added, removed]) => [added, removed]);
	return { lines: counts.every((count) => /^\d+$/.test(count)) ? counts.reduce((sum, count) => sum + Number(count), 0) : undefined, paths: rows.map((row) => row.slice(2).join('\t')) };
}

// The changed files of `git diff --raw -z --no-renames`.
export function rawFiles(raw) {
	const parts = String(raw).split('\0');
	const files = [];
	for (let at = 0; at + 1 < parts.length; at += 2) {
		const [, oldMode, newMode] = /^:(\d{6}) (\d{6}) /.exec(parts[at]) ?? [];
		files.push({ path: parts[at + 1], oldMode, newMode });
	}
	return files;
}

// Why a delta record does not keep what the record below it says. A delta review never makes a change smaller.
export function weakened(record, earlier) {
	if (record.tier < earlier.tier) return `it lowers the tier from ${earlier.tier} to ${record.tier}`;
	const lost = earlier.requirements.filter((id) => id !== 'none' && !record.requirements.includes(id));
	return lost.length ? `it drops the requirement ${lost.join(', ')}` : undefined;
}

// main: everything below calls git or gh.
const HERE = fileURLToPath(new URL('.', import.meta.url));
const GH = process.env.GH ?? 'gh';
const SHA = /^[0-9a-f]{40}$/;
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const git = (...args) => run('git', args);
const list = (text, by = '\n') => text.split(by).filter(Boolean);
const api = (path) => JSON.parse(run(GH, ['api', path]));
const DIFF = ['diff', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none'];
const show = (commit, path) => (git('ls-tree', '--name-only', commit, '--', `:(top,literal)${path}`).trim() ? git('show', `${commit}:${path}`) : undefined);
// A commit that this clone does not hold is no ancestor: the branch dropped it.
const isAncestor = (a, b) => spawnSync('git', ['merge-base', '--is-ancestor', a, b]).status === 0;

function allPages(path) {
	const items = [];
	for (let page = 1; ; page += 1) {
		const batch = api(`${path}?per_page=100&page=${page}`);
		items.push(...batch);
		if (batch.length < 100) return items;
	}
}

// What one run reads once: the pull request, main, the lists and the configuration of main.
function open(pr, { base, rules, layer = false } = {}) {
	process.env.GIT_NO_REPLACE_OBJECTS = '1';
	process.chdir(git('rev-parse', '--show-toplevel').trim());
	const pull = api(`repos/{owner}/{repo}/pulls/${pr}`);
	const sha = pull.head.sha;
	const target = pull.base.repo.default_branch;
	if (!SHA.test(sha)) throw new Error('The head SHA is not 40 hex characters.');
	if (pull.head.repo?.full_name !== pull.base.repo.full_name) throw new Error('The head is outside this repository.');
	if (!layer && pull.base.ref !== target) throw new Error(`The base is not ${target}. A layer of a stack gets a full review by both models (docs/codex-gate.md, "Stacks").`);
	const shallow = git('rev-parse', '--is-shallow-repository').trim() === 'true' ? ['--unshallow'] : [];
	git('fetch', '-q', '--no-tags', ...shallow, 'origin', `+refs/heads/${target}:refs/remotes/origin/${target}`, sha);
	const tip = rules ?? git('rev-parse', '--verify', `refs/remotes/origin/${target}^{commit}`).trim();
	// A change must not bring the rules of its own review.
	if (spawnSync('git', ['-C', HERE, 'diff', '--quiet', tip, '--', '.']).status !== 0) throw new Error(`The scripts in ${HERE} differ from origin/${target}. Run them from a checkout of ${target}.`);
	const bases = base ? [base] : list(git('merge-base', '--all', tip, sha));
	if (bases.length !== 1) throw new Error(`The head has ${bases.length} merge bases with ${target}, not one.`);
	const conf = show(tip, '.agent/project.conf') ?? '';
	const spec = configuredFiles(conf, 'spec');
	const custom = /^\s*requirement_pattern\s*=\s*(.*?)\s*$/m.exec(conf)?.[1];
	const pattern = custom || DEFAULT_REQUIREMENT_PATTERN;
	// The specification of main, as the gate gives it: all files of `spec` after each other.
	const specText = spec.map((path) => show(tip, path) ?? '').join('');
	if (!specText) throw new Error('The specification cannot be read.');
	const requirementIds = requirementIdsFrom(specText, pattern);
	return {
		pr, pull, sha, tip, base: bases[0], layer, conf, spec,
		ruleFiles: [...RULE_FILES, ...configuredFiles(conf, 'design_files')],
		ownerPaths: parseList(readFileSync(join(HERE, 'owner-paths.txt'), 'utf8')),
		highPaths: parseList(readFileSync(join(HERE, 'high-risk-paths.txt'), 'utf8')),
		pattern, specText, requirementIds,
		// Each record that counts names only requirements of main, as in check-record.mjs.
		valid: { requirementIds, ...(custom ? { idFormat: null } : {}) },
	};
}

const dependencyProblems = (files, from, to) => devDependencyProblems(files, (path) => show(from, path), (path) => show(to, path));

function riskBetween(at, from, to) {
	const files = rawFiles(git(...DIFF, '--raw', '--no-abbrev', from, to));
	const problems = dependencyProblems(files, from, to);
	return { ...riskOf({ files, ownerPaths: at.ownerPaths, highPaths: at.highPaths, spec: at.spec, dependencyProblems: problems }), devDependencies: problems.length === 0 };
}

// The records of one reviewer, newest first.
const recordsOf = (comments, reviewer) => (reviewer === 'codex' ? codexRecords(comments) : reviewRecords(comments, reviewer));

// Why the gate did not write this Codex record for this base. A Claude record has no such sign: nothing on GitHub proves it.
function unbound(at, entry) {
	if (entry.record.reviewer !== 'codex') return undefined;
	const statuses = allPages(`repos/{owner}/{repo}/commits/${entry.record.sha}/statuses`).filter((status) => CONTEXTS.includes(status.context) && isGateStatus(status));
	const reviewed = [true, false].map((approved) => reviewedAgainst(statuses, { url: entry.url, record: entry.record, approved })).find(Boolean) ?? reviewedInCloud(statuses, entry);
	if (!reviewed) return 'no result of the gate belongs to it';
	return reviewed.base === at.base ? undefined : 'it starts at another commit of the default branch';
}

// Why the change from a record to a later commit is no delta. until: the time of the later review, now when undefined.
// size: the size of the delta reviews above it. Undefined means that it is one, and size holds the new sum.
function notDelta(at, entry, to, size, until) {
	const { record } = entry;
	const from = record.sha;
	if (from === to) return 'it is on the same commit';
	if (!isAncestor(from, to)) return `the branch was rewritten: it does not hold ${from.slice(0, 7)}`;
	if (git('rev-list', '--count', '--merges', `${from}..${to}`).trim() !== '0') return 'the range holds a merge';
	for (const commit of [from, to]) if (git('merge-base', '--all', at.tip, commit).trim() !== at.base) return 'the merge base with the default branch moved';
	const unboundReason = unbound(at, entry);
	if (unboundReason) return unboundReason;
	const { risk, reasons } = riskBetween(at, from, to);
	if (risk === 'high') return `the range has a high risk: ${reasons.slice(0, 3).join(', ')}`;
	const { lines, paths } = sizeOf(git(...DIFF, '--numstat', from, to));
	if (lines === undefined) return 'the range holds a binary file';
	size.lines += lines;
	for (const path of paths) size.paths.add(path);
	if (size.lines > DELTA.lines || size.paths.size > DELTA.files) return `the range is large: ${size.lines} lines in ${size.paths.size} files since the full review, and the limit is ${DELTA.lines} lines in ${DELTA.files} files`;
	// Nobody knows which commit of main an earlier reviewer read. So nothing may have changed since the merge base.
	const main = until ? git('rev-list', '-1', '--first-parent', `--before=${until}`, at.tip).trim() : at.tip;
	if (!SHA.test(main)) return 'the state of the default branch at that time is unknown';
	const since = (paths) => list(git('log', '--format=%H', `${at.base}..${main}`, '--', ...paths.map((path) => `:(top,literal)${path}`)));
	if (since(at.ruleFiles).length) return 'a rule file changed on the default branch since the merge base';
	const cited = (commit) => at.spec.flatMap((path) => requirementBlocks(show(commit, path) ?? '', record.requirements)).join('\n');
	if (since(at.spec).some((commit) => cited(commit) !== cited(at.base))) return `the text of a requirement of the record (${record.requirements.join(', ')}) changed on the default branch`;
	return undefined;
}

// Follow the delta reviews from entries[index] down to the full review. Undefined, or why the chain is broken.
function brokenChain(at, entries, index, size) {
	for (let n = index; Object.hasOwn(entries[n].record, 'builds_on'); n += 1) {
		const [entry, earlier] = [entries[n], entries[n + 1]];
		const name = entry.record.sha.slice(0, 7);
		if (!earlier || unusable(earlier, entry.record.reviewer, at.valid) || isCarried(earlier) || Object.hasOwn(earlier.record, 'layer') || earlier.record.sha !== entry.record.builds_on) return `the record below ${name} is not the one that it names`;
		const reason = weakened(entry.record, earlier.record) ?? notDelta(at, earlier, entry.record.sha, size, entry.at);
		if (reason) return `the delta review of ${name} does not hold: ${reason}`;
	}
	return undefined;
}

// Full or delta for the next review of this reviewer: { entry } or { reason }.
function scopeOf(at, entries) {
	const [entry] = entries;
	if (at.layer) return { reason: 'a layer of a stack gets a full review' };
	if (!entry) return { reason: 'there is no earlier record of this reviewer' };
	const problem = unusable(entry, entry.record?.reviewer, at.valid);
	if (problem) return { reason: problem };
	if (isCarried(entry)) return { reason: 'the earlier record is carried to a merge of the default branch' };
	if (Object.hasOwn(entry.record, 'layer')) return { reason: 'the earlier record reviews a layer of a stack' };
	const size = { lines: 0, paths: new Set() };
	const reason = notDelta(at, entry, at.sha, size) ?? brokenChain(at, entries, 0, size);
	return reason ? { reason } : { entry, size };
}

const isApproval = (record, devDependencies) => approvalBlockers(record, { layer: true, chain: true, devDependencies }).length === 0;
// The reviewers whose newest record, on any commit, is no approval. A reviewer without a record objects to nothing.
const objections = (at, entries, devDependencies) => REVIEWERS.filter((name) => entries[name][0] && (unusable(entries[name][0], name, at.valid) || !isApproval(entries[name][0].record, devDependencies)));
function authorsOf(at) {
	const log = (format) => list(git('log', `--format=${format}%x00`, `${at.base}..${at.sha}`), '\0').filter((text) => text.trim());
	return authorModels(log('%an <%ae>%n%(trailers:key=Co-Authored-By,valueonly)'), [...log('%B').map((text) => text.trim()), at.pull.body, at.pull.head.ref]);
}
// The reviews that the change needs. plan and check both ask here, so they never name other reviewers for the same facts.
const needs = (at, { risk, devDependencies }, entries) => neededReviews({
	risk, authors: authorsOf(at), claimed: claimedTier(at.pull.body), layer: at.layer,
	tiers: REVIEWERS.flatMap((name) => entries[name].filter((entry) => entry.ok && entry.record.sha === at.sha).map((entry) => entry.record.tier)),
	open: objections(at, entries, devDependencies), carried: entries.codex.length > 0 && isCarried(entries.codex[0]),
});
const readEntries = (at) => {
	const comments = allPages(`repos/{owner}/{repo}/issues/${at.pr}/comments`);
	return Object.fromEntries(REVIEWERS.map((name) => [name, recordsOf(comments, name)]));
};

function plan(pr, { reviewer, out, ...options }) {
	const at = open(pr, options);
	const { risk, reasons, devDependencies } = riskBetween(at, at.base, at.sha);
	const entries = readEntries(at);
	const scope = scopeOf(at, entries[reviewer]);
	const needed = needs(at, { risk, devDependencies }, entries);
	const from = scope.entry?.record.sha;
	const text = at.specText;
	const diff = git('diff', '--no-renames', '--no-ext-diff', '--no-textconv', '-U10', at.base, at.sha);
	const ids = [...new Set([...idsIn(diff, at.requirementIds), ...(scope.entry?.record.requirements ?? []).filter((id) => id !== 'none')])];
	const result = {
		pr: Number(pr), reviewer, sha: at.sha, base: at.base, rules: at.tip, risk, reasons, effort: risk, scope: from ? 'delta' : 'full',
		...(from ? { builds_on: from, earlier: { tier: scope.entry.record.tier, requirements: scope.entry.record.requirements, approval: isApproval(scope.entry.record, devDependencies) } } : { full_because: scope.reason }),
		dev_dependencies: devDependencies, requirements: ids, spec_changed: reasons.some((reason) => reason.startsWith('the specification')), reviews: needed,
	};
	mkdirSync(out, { recursive: true });
	const write = (name, content) => writeFileSync(join(out, name), `${content}\n`);
	write('plan.json', JSON.stringify(result, null, '\t'));
	writeFileSync(join(out, 'spec.md'), text);
	write('spec-index.md', indexText(text, at.pattern));
	write('spec-focus.md', focusText(text, ids));
	if (from) write('earlier-record.md', scope.entry.body);
	console.log(`#${pr} at ${at.sha.slice(0, 7)}: ${result.scope} review by ${reviewer}${from ? ` since ${from.slice(0, 7)}` : ` (${scope.reason})`}, effort ${result.effort} (${reasons.slice(0, 3).join(', ')}).`);
	console.log(`Reviews: ${needed.reviewers.join(' and ')}${needed.reviewers.length === 1 ? ' alone, as long as it names tier 1' : ''} (${needed.reasons.join('; ')}).`);
	return 0;
}

// The state of one reviewer on the head: { state: 'approval' | 'owner' | 'missing', reason }.
function stateOf(at, name, entries, devDependencies) {
	const index = name === 'codex' ? entries.findIndex((entry) => !isCarried(entry)) : 0;
	const newest = entries[index];
	const missing = (reason) => ({ state: 'missing', reason });
	const problem = unusable(entries[0], name, at.valid) ?? unusable(newest, name, at.valid);
	if (problem) return missing(problem);
	const carried = index > 0;
	if (name === 'codex') {
		// carry-record.mjs proves that the gate wrote the record and that it holds for the head.
		const proof = spawnSync(process.execPath, [join(HERE, 'carry-record.mjs'), String(at.pr)], { encoding: 'utf8' });
		const answer = `${proof.stdout}${proof.stderr}`.trim();
		if (![0, 3].includes(proof.status) || !/\bis on the head\b/.test(answer)) return missing(answer.split('\n').at(-1));
	} else if (newest.record.sha !== at.sha) return missing(`its newest record is on ${newest.record.sha.slice(0, 7)}, not on the head`);
	const broken = brokenChain(at, entries, index, { lines: 0, paths: new Set() });
	if (broken) return missing(broken);
	const blockers = approvalBlockers(newest.record, { chain: true, devDependencies, layer: carried });
	if (!blockers.length) return { state: 'approval', reason: 'approval' };
	return newest.record.verdict === 'conflicts' ? missing(blockers.join(' ')) : { state: newest.record.verdict === 'needs-owner' ? 'owner' : 'missing', reason: blockers.join(' ') };
}

const labelsOf = (pull) => pull.labels.map((label) => label.name);
// Why a run of the gate holds the pull request, also when the change needs no Codex review. A run that failed or was held
// leaves only its status and its label on the owner's machine.
function stopOf(at, codex) {
	const label = labelsOf(at.pull).find((name) => ['gate/codex-pending', 'gate/codex-changes'].includes(name));
	if (label) return `the label ${label} waits for a review or a fix.`;
	const newest = allPages(`repos/{owner}/{repo}/commits/${at.sha}/statuses`).find((status) => CONTEXTS.includes(status.context));
	// The record with the verdict needs-owner has the status failure.
	if (!newest || newest.state === 'success' || (newest.state === 'failure' && codex.state === 'owner')) return undefined;
	return `the newest status ${newest.context} is ${newest.state}. Run the gate again, or let the owner decide.`;
}

function check(pr) {
	const at = open(pr);
	if (at.pull.state !== 'open') { console.log(`#${pr}: it is not open.`); return 1; }
	const { risk, reasons, devDependencies } = riskBetween(at, at.base, at.sha);
	const folder = mkdtempSync(join(tmpdir(), 'review-plan-'));
	let ci;
	try {
		const [name] = configuredFiles(at.conf, 'ruleset');
		if (name) writeFileSync(join(folder, 'ruleset.json'), show(at.tip, name) ?? '');
		ci = spawnSync(join(HERE, 'ci-state.sh'), [at.sha, ...(name ? [join(folder, 'ruleset.json')] : [])], { encoding: 'utf8' });
	} finally { rmSync(folder, { recursive: true, force: true }); }
	const entries = readEntries(at);
	const states = Object.fromEntries(REVIEWERS.map((name) => [name, stateOf(at, name, entries[name], devDependencies)]));
	const claimed = claimedTier(at.pull.body);
	const needed = needs(at, { risk, devDependencies }, entries);
	const stop = stopOf(at, states.codex);
	console.log(`#${pr} at ${at.sha.slice(0, 7)}: risk ${risk} (${reasons.slice(0, 3).join(', ')}).`);
	console.log(`- CI: ${ci.status === 0 ? 'green' : `not green: ${list(ci.stdout).filter((line) => !/^(?:success|skipped|neutral) /.test(line)).join(', ') || ci.stderr.trim()}`}`);
	console.log(`- Reviews: ${needed.reviewers.join(' and ')} (${needed.reasons.join('; ')}).`);
	for (const name of REVIEWERS) console.log(`- ${name}${needed.reviewers.includes(name) ? '' : ' (not needed)'}: ${states[name].reason}`);
	if (stop) console.log(`- Gate: ${stop}`);
	// The head can move while the script runs.
	const now = api(`repos/{owner}/{repo}/pulls/${pr}`);
	if (now.head.sha !== at.sha || now.body !== at.pull.body || labelsOf(now).join() !== labelsOf(at.pull).join()) { console.log('Not ready: the pull request changed meanwhile.'); return 1; }
	const found = needed.reviewers.map((name) => states[name].state);
	if (ci.status !== 0 || stop || found.includes('missing')) { console.log('Not ready.'); return 1; }
	if (found.includes('owner') || claimed === 3 || labelsOf(at.pull).includes('gate/owner')) { console.log('The reviews are on the head. The owner decides.'); return 3; }
	console.log('CI and the reviews are complete. The other conditions of docs/process.md, section 4, still apply.');
	return 0;
}

function main(argv) {
	const [mode, pr, ...rest] = argv;
	const value = (name) => { const at = rest.indexOf(name); return at >= 0 ? rest[at + 1] : undefined; };
	const options = { reviewer: value('--reviewer'), out: value('--out'), base: value('--base'), rules: value('--rules'), layer: rest.includes('--layer') };
	const valid = /^\d+$/.test(pr ?? '') && (mode === 'check' ? !rest.length
		: mode === 'plan' && REVIEWERS.includes(options.reviewer) && options.out && [options.base, options.rules].every((sha) => sha === undefined || SHA.test(sha)) && (!options.layer || options.base));
	if (!valid) {
		console.error('Usage: review-plan.mjs plan <pr> --reviewer codex|claude --out <folder> [--base <sha> --rules <sha>] [--layer]\n       review-plan.mjs check <pr>');
		return 2;
	}
	return mode === 'check' ? check(pr) : plan(pr, options);
}

// The real path of both sides, so a call through a symbolic link also runs.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	try { process.exitCode = main(process.argv.slice(2)); } catch (error) {
		console.error(`review-plan: ${error.stderr?.toString().trim() || error.message}`);
		process.exitCode = 2;
	}
}
