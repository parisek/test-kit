// Pure builder of the text for the agent (R10.92, R10.93, R4.4). An agent reads this text as an instruction, so it holds no
// words of a page and no words of a report: only plain ids (R10.41), links whose decoded parts are plain ids, commands of
// the package and fixed sentences. A value that fails stays out, and the text counts it. The viewer runs nothing and stores
// nothing (R5.3, R11.5).
import { allowlistEntriesFor } from '../../../src/allowlist/model.js';
import { artifactState } from '../../../src/report/classify.js';
import { findingBasis } from '../../../src/report/catalog.js';
import { PART, PROPERTY } from '../../../src/layout/compare.js';
import { isHash } from '../../../src/rules/model.js';
import { bundleId, captureSide, hasDecision, linkText, plainId, quoted, reportArgument, RECORDABLE } from './commands.js';
import { targetOf } from './evidence-model.js';
import { placeHref } from './review-model.js';

const isAbsolute = (report, finding) => findingBasis(report, finding) === 'absolute';
const complete = (report, finding) => { const target = targetOf(report, finding.targetId); return Boolean(target) && artifactState(target, finding.viewportId ?? null, finding.artifact) === 'complete'; };

export const WHY = {
	incomplete: 'the evidence is not complete',
	design: 'the difference has no design value (R9.14)',
	decided: 'the file of design decisions already holds a decision for it (R9.14)',
	budget: 'a speed budget changes in the config, not in a record (R9.12)',
	fingerprint: 'the finding has no evidence fingerprint (R9.12)',
	listed: 'the allowlist already has an entry for it that does not explain it, for example because it expired (R9.12)',
	artifact: 'a known difference explains only a screenshot, HTML, status or content difference (R7.3)',
	pair: 'a report of one run has no known differences (R9.7)',
	viewport: 'a known difference belongs to one viewport, and the finding names none',
	other: 'a known difference of this viewport and type records another evidence, so it does not explain this finding (R7.3)',
};

// The first relative finding of a cell and type, explained or not: `record-known` takes that one (R7.3, src/rules/record.js).
const recorded = (report, finding) => report.findings.find((row) => row?.targetId === finding.targetId && row.viewportId === finding.viewportId && row.artifact === finding.artifact
	&& !isAbsolute(report, row)) ?? null;

/** How "This is OK" can explain a finding: `{ by: 'known' | 'allowed' | 'decision' }`, or `{ why }` with a key of WHY. */
export function okWay(report, finding) {
	if (finding.artifact === 'layout') {
		if (!isHash(finding.designFingerprint)) return { why: 'design' };
		if (!complete(report, finding)) return { why: 'incomplete' };
		return hasDecision(report, finding) ? { why: 'decided' } : { by: 'decision' };
	}
	if (isAbsolute(report, finding)) {
		if (finding.checkId === 'lighthouse-budget') return { why: 'budget' };
		if (!isHash(finding.evidenceFingerprint)) return { why: 'fingerprint' };
		if (allowlistEntriesFor(report, finding.targetId).some((entry) => entry.checkId === finding.checkId && entry.fingerprint === finding.evidenceFingerprint)) return { why: 'listed' };
		return complete(report, finding) ? { by: 'allowed' } : { why: 'incomplete' };
	}
	if (!RECORDABLE.includes(finding.artifact)) return { why: 'artifact' };
	if (!report.pair) return { why: 'pair' };
	if (finding.viewportId == null) return { why: 'viewport' };
	if (!complete(report, finding)) return { why: 'incomplete' };
	if (!isHash(finding.evidenceFingerprint)) return { why: 'fingerprint' };
	return recorded(report, finding)?.evidenceFingerprint === finding.evidenceFingerprint ? { by: 'known' } : { why: 'other' };
}

/** What "This is OK" covers of a change (R10.92): the findings it can explain, and the others by reason. */
export function okCover(report, change) {
	const findings = change.parts.flatMap((part) => part.findings);
	const others = new Map();
	let covered = 0;
	for (const finding of findings) {
		const { by, why } = okWay(report, finding);
		if (by) covered += 1;
		else others.set(why, [...(others.get(why) ?? []), finding]);
	}
	return { total: findings.length, covered, others: [...others].map(([why, findings]) => ({ count: findings.length, text: WHY[why], findings })) };
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The record command of a finding, or null when a value of it is not plain.
function okCommand(report, finding, reportArg) {
	const { by } = okWay(report, finding);
	const target = plainId(finding.targetId), viewport = finding.viewportId == null ? null : plainId(finding.viewportId);
	if (!by || !target || (finding.viewportId != null && !viewport)) return null;
	if (by === 'known') return `test-kit record-known ${reportArg} --config FILE --target ${target} --viewport ${viewport} --artifact ${finding.artifact} --cause ID --reason TEXT`;
	if (by === 'allowed') {
		const check = plainId(finding.checkId);
		return check ? `test-kit record-allowed ${reportArg} --config FILE --target ${target} --check ${check}${viewport ? ` --viewport ${viewport}` : ''} --fingerprint ${finding.evidenceFingerprint} --reason TEXT --owner TEXT` : null;
	}
	return designCommand(finding, reportArg, 'report-only');
}
function designCommand(finding, reportArg, decision) {
	const target = plainId(finding.targetId), viewport = plainId(finding.viewportId), part = quoted(finding.part, PART), property = quoted(finding.property, PROPERTY);
	return target && viewport && part && property ? `test-kit record-decision ${reportArg} --config FILE --target ${target} --viewport ${viewport} --part ${part} --property ${property} --decision ${decision} --reason TEXT --owner TEXT` : null;
}
// The types that `query --artifact` answers for a target. Without a viewport it answers only the types of WHOLE (src/cli/run.js). `bundle` writes the evidence of a finding of another type, such as a screenshot.
const QUERY = ['html', 'status', 'content', 'behavior', 'layout', 'lighthouse', 'console', 'lint', 'a11y'];
const WHOLE = ['lint', 'a11y'];

function bundleCommand(report, finding, reportArg) {
	const id = bundleId(finding.id);
	return id && report.findings.filter((row) => row?.id === id).length === 1 ? `test-kit bundle ${reportArg} --finding ${id} --output DIR` : null;
}

const HEAD = {
	ok: 'OK: the person accepts these differences. Record each one with its command. The reason, the cause and the owner come from the person: ask for them, never invent them.',
	fix: 'FIX: these differences are not accepted. Fix the site, then make a new run and compare again. A record is not a fix.',
	unsure: 'NOT SURE: the person has not decided. Capture the same cells again, or ask a person who knows. Do not record anything for them.',
};

/**
 * The text of all decisions, or null without one. `changes` are the rows of the list, `decisions` maps the key of a row to
 * `ok`, `fix` or `unsure`. `page` and `source` give the links and the REPORT argument, as for the commands of R10.41.
 * `opened`: the report was opened by its path (R10.10), so no link opens it.
 */
export function agentText(report, items, changes, decisions, { source = null, page = '', reportId = null, adjacent = false, opened = false } = {}) {
	const decided = changes.filter((change) => decisions[change.key]);
	if (!decided.length) return null;
	const reportArg = reportArgument(source, page);
	const cut = { values: 0, links: 0, commands: 0 };
	const lines = ['Decisions of a person on a test-kit report.', `Report: ${reportArg}`,
		`Changes: ${changes.length}. Decided: ${decided.length}. Open: ${changes.length - decided.length}.`,
		`FILE is the config file of the project.${reportArg === 'REPORT' ? ' REPORT is the path of the report.json: ask the person for it.' : ''} The words of the pages are not in this text. The commands below "Evidence" return it. DIR is a folder for the evidence files.`];
	let number = 0;
	const plain = (value) => { const id = plainId(value); if (!id) cut.values += 1; return id ?? '(id left out)'; };
	const describe = (finding, change) => {
		const place = { targetId: finding.targetId, viewportId: finding.viewportId ?? change.parts.find((part) => part.findings.includes(finding)).cells.find((cell) => cell.targetId === finding.targetId)?.viewportId ?? null, artifact: finding.artifact, finding };
		const link = opened ? null : linkText(placeHref(report, items, place, { reportId, adjacent }), page);
		if (!link) cut.links += 1;
		lines.push(`- target ${plain(finding.targetId)}, viewport ${finding.viewportId == null ? 'none (whole item)' : plain(finding.viewportId)}, type ${plain(finding.artifact)}${finding.checkId == null ? '' : `, check ${plain(finding.checkId)}`}${link ? `\n  ${link}` : ''}`);
	};
	const commandsOf = (title, list) => {
		const commands = [...new Set(list.filter(Boolean))];
		cut.commands += list.filter((line) => line === null).length;
		if (commands.length) lines.push(`${title}:`, ...commands.map((line) => `  ${line}`));
	};
	for (const id of ['ok', 'fix', 'unsure']) {
		const rows = decided.filter((change) => decisions[change.key] === id);
		if (!rows.length) continue;
		lines.push('', HEAD[id]);
		for (const change of rows) {
			const findings = change.parts.flatMap((part) => part.findings);
			lines.push('', `Change ${number += 1} (${count(findings.length, 'finding')})`);
			const [own, rest] = id === 'ok' ? [findings.filter((finding) => okWay(report, finding).by), findings.filter((finding) => !okWay(report, finding).by)] : [findings, []];
			for (const finding of own) describe(finding, change);
			if (id === 'ok') commandsOf('Record', own.map((finding) => okCommand(report, finding, reportArg)));
			if (rest.length) {
				lines.push(`Still open, because no record can explain ${rest.length === 1 ? 'it' : 'them'}:`);
				for (const finding of rest) { describe(finding, change); lines.push(`  Reason: ${WHY[okWay(report, finding).why]}`); }
			}
			if (id === 'fix') commandsOf('To plan the fix of a design difference, record the decision. The reason and the owner come from the person: ask for them, never invent them', findings.filter((finding) => okWay(report, finding).by === 'decision').map((finding) => designCommand(finding, reportArg, 'implement')));
			const cells = [...new Map(change.parts.flatMap((part) => part.cells).map((cell) => [JSON.stringify([cell.targetId, cell.viewportId]), cell])).values()];
			if (id === 'unsure') {
				const again = captureSide(report);
				if (again.side) commandsOf('Capture again', cells.filter((cell) => cell.viewportId !== null).map((cell) => { const [target, viewport] = [plainId(cell.targetId), plainId(cell.viewportId)]; return target && viewport ? `test-kit run --config FILE --side ${again.side} --target ${target} --viewport ${viewport}` : null; }));
				if (again.side && cells.some((cell) => cell.viewportId === null)) lines.push('No capture command for the whole item: the finding names no viewport.');
				if (!again.side) lines.push(again.absent ? 'No new capture: the report compares designs only.' : 'No new capture command: the report names no side that a command can carry.');
			}
			commandsOf('Evidence', change.parts.flatMap((part) => (!QUERY.includes(part.artifact) ? part.findings.map((finding) => bundleCommand(report, finding, reportArg)) : part.cells.flatMap((cell) => {
				if (cell.viewportId === null && !WHOLE.includes(part.artifact)) return part.findings.filter((finding) => finding.targetId === cell.targetId && finding.viewportId == null).map((finding) => bundleCommand(report, finding, reportArg));
				const target = plainId(cell.targetId), viewport = cell.viewportId === null ? '' : plainId(cell.viewportId);
				return target && viewport !== null ? `test-kit query ${reportArg} --target ${target}${viewport ? ` --viewport ${viewport}` : ''} --artifact ${part.artifact}` : null;
			}))));
		}
	}
	const left = [cut.values ? `${count(cut.values, 'id')} left out: not a plain id` : null, cut.commands ? `${count(cut.commands, 'command')} left out: a value is not plain` : null,
		cut.links ? `${count(cut.links, 'finding has', 'findings have')} no link here` : null].filter(Boolean);
	if (left.length) lines.push('', `Left out: ${left.join('. ')}. Open the review screen for them.`);
	return lines.join('\n');
}
