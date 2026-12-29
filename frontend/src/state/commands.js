// Pure builders of the decision group (R10.40, R10.41, R4.4). The viewer runs nothing and stores nothing: each action
// is a link or a command to copy (R5.3, R11.5). Report data is untrusted. A value reaches a command only when it is a
// plain id of the 1.x decision builder, a plain relative REPORT, a fingerprint of R9.12, or a layout part and property
// of R9.14 inside single quotes. Typed text never enters a command; the values a person gives stay placeholders.
import { artifactState, findingIsExplained, findingsFor } from '../../../src/report/classify.js';
import { findingBasis } from '../../../src/report/catalog.js';
import { PART, PROPERTY } from '../../../src/layout/compare.js';
import { isHash } from '../../../src/rules/model.js';
import { relativePath } from '../../../src/report/safe.js';
import { designSides } from './evidence-model.js';
import { evidenceHref, exactHref, findingsOmitted, omittedText } from './decide-model.js';

// R10.41: 1 to 160 ASCII characters, the first a letter, a digit, `_` or `@`, so a value never reads as a flag.
const PLAIN_ID = /^[A-Za-z0-9_@][A-Za-z0-9._@-]{0,159}$/;
export const plainId = (value) => (typeof value === 'string' && PLAIN_ID.test(value) ? value : null);
// The artifacts that `record-known` accepts (R5.2, R7.3).
const RECORDABLE = ['screenshot', 'html', 'status', 'content'];
// A part or property passes the rules of `record-decision` (R9.14) and is copied in single quotes: `[` is a shell
// pattern character. Those rules allow no quote, so the quotes always close.
const quoted = (value, rule) => (typeof value === 'string' && rule.test(value) ? `'${value}'` : null);

// The report path as the viewer loaded it, relative to the page, when it is a plain relative path; else REPORT.
export function reportArgument(source, page) {
	if (typeof source !== 'string' || typeof page !== 'string') return 'REPORT';
	try {
		const base = new URL('.', page);
		const url = new URL(source, base);
		if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return 'REPORT';
		return relativePath(decodeURIComponent(url.pathname.slice(base.pathname.length))) ?? 'REPORT';
	} catch {
		return 'REPORT';
	}
}

// A link goes into a text that a person can paste into a shell. So it holds only these characters: no quote, space,
// semicolon, dollar, backtick, parenthesis, star or exclamation mark.
const LINK_SAFE = /^https?:\/\/[A-Za-z0-9.:-]+\/[A-Za-z0-9._~/%-]*#[A-Za-z0-9._~/%-]*$/;

// The origin and the path of the page (no query, no hash), plus the hash of the evidence of the item. A page that is not
// http or https, or a link with any other character, gives no link.
export function itemLink(item, { report = null, reportId = null, adjacent = false, page = '' } = {}) {
	if (typeof page !== 'string') return null;
	let url;
	try {
		url = new URL(page);
	} catch {
		return null;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
	// Only a link that opens this result: the link of its cell can open the decision of another one.
	const hash = exactHref(item, reportId, { report, adjacent });
	const link = hash === null ? null : `${url.origin}${url.pathname}${hash || '#'}`;
	return link !== null && LINK_SAFE.test(link) ? link : null;
}

const action = (id, label, kind, lines, reason, opensBox = false) => ({ id, label, kind, lines, reason: lines.length ? null : reason, opensBox });

// A layout difference takes a decision only in a pair with a design run: the producer then gives its finding the
// fingerprint of the design value (R9.14). A difference that already has a decision for this value takes no second one.
const hasDecision = (report, finding) => (Array.isArray(report?.decisions) ? report.decisions : []).some((entry) => entry?.targetId === finding.targetId
	&& entry.viewportId === finding.viewportId && entry.part === finding.part && entry.property === finding.property && entry.fingerprint === finding.designFingerprint);

// The allowlist holds one entry for a check, a target and a fingerprint (R9.12). An entry that expired explains nothing,
// and `record-allowed` refuses a second one.
const hasEntry = (report, finding) => (Array.isArray(report?.allowlist) ? report.allowlist : []).some((entry) => entry?.checkId === finding.checkId
	&& entry.targetId === finding.targetId && entry.fingerprint === finding.evidenceFingerprint);

// The side of the re-capture (R10.40): the compared side, or the other side when the compared one is a design, which no
// browser captures (R8.15). `run` takes the side `local` without it, which can be another side, so a side that no command
// can name gives a reason and no command (R10.41). With designs only the action cannot apply: `absent` says why (R10.40).
function captureSide(report, unsafe) {
	const isDesign = (id) => designSides({ runs: report?.runs, pair: { bRunId: id } }).b;
	const ids = report?.pair ? [report.pair.bRunId, report.pair.aRunId] : [report?.subject?.runId];
	const id = ids.find((item) => !isDesign(item));
	if (ids.every(isDesign)) return { absent: 'Noise or unstable captures a side in a browser again, and this result holds only a design. Import the design again (R8.15).' };
	const run = Array.isArray(report?.runs) ? report.runs.find((item) => item?.id === id) : null;
	if (run?.side == null) return { reason: 'The report does not name the side of this run, so the viewer copies no command for it.' };
	const side = plainId(run.side);
	return side ? { side } : { reason: unsafe };
}

/**
 * The decision group of one item (one scope: target, viewport, artifact) of a report (R10.40): three groups with their
 * actions. An action that cannot apply is absent and its group says why (`note`). "Cannot apply" follows the checks that
 * the command makes on the report (`record-known`, `record-allowed`, `record-decision`), so the viewer copies no command
 * that the CLI is sure to refuse. An action that applies but holds a value that no command may carry has no `lines` and a
 * `reason` (R10.41). Key 1 belongs to the first action of "This is OK" that has lines, else to
 * the first one, which answers with its reason.
 */
export function decisionGroup(report, item, { source = null, page = '', reportId = null, adjacent = false, opened = false } = {}) {
	const target = plainId(item?.targetId);
	const viewport = item?.viewportId == null ? null : plainId(item.viewportId);
	const entry = report?.entries?.find((row) => row.id === item?.targetId) ?? null;
	// The open findings of the scope, as the shared classifier selects them: a finding with no viewport applies to every
	// viewport of the item, except at target scope (R9.9).
	const findings = item ? findingsFor(report, item.targetId, { viewportId: item.viewportId ?? null, artifact: item.artifact })
		.filter((finding) => (item.viewportId != null || finding.viewportId == null) && !findingIsExplained(report, finding)) : [];
	const absolute = findings.filter((finding) => findingBasis(report, finding) === 'absolute');
	const relative = findings.filter((finding) => findingBasis(report, finding) !== 'absolute');
	// Every record command needs a complete artifact at the scope of the finding.
	const measured = (finding) => Boolean(entry) && artifactState(entry, finding.viewportId ?? null, finding.artifact) === 'complete';
	const atViewport = relative.filter((finding) => item.viewportId != null && finding.viewportId === item.viewportId);
	const layout = item?.artifact === 'layout';
	const reportArg = reportArgument(source, page);
	// A link names the page, not the report that a person opened by its path (R10.10): it would open the form, not the item.
	const link = opened ? null : itemLink(item ?? {}, { report, reportId, adjacent, page });
	const exact = item ? exactHref(item, reportId, { report, adjacent }) : null;
	const noLink = opened ? 'This report was opened by its path, so no link opens it again. Open the viewer of the report folder or of the store.'
		: exact !== null && /^https?:/i.test(page) ? 'The link of this result holds a character that the viewer does not copy. Open the evidence and copy the address from the browser.'
		: item && exact === null && evidenceHref(item, reportId, { report, adjacent }) !== null ? 'No link names this result: another finding has the same ID first, or the ID holds a character that a link cannot carry. The link of the item can open another result.' : 'This item has no valid link.';
	const unsafe = 'A value of this item is not a plain id, so the viewer copies no command for it.';
	const incomplete = 'The evidence of this item is not complete, so nothing can be recorded. Run the check again.';

	// A record action can cover a part of the open findings only: a relative one, an absolute one with a fingerprint, or a
	// difference with a design value (R7.3, R9.12, R9.14). The group then says how many, so no copied line promises more.
	const coverage = (label, covered, which) => (covered > 0 && covered < findings.length ? `${label} covers ${covered} of the ${findings.length} unexplained findings of this item: ${which}.` : null);

	const ok = [], notOk = [action('fix', 'Fix', 'link', link ? [link] : [], noLink)], unsure = [];
	const okNotes = [], notOkNotes = [], unsureNotes = [];
	if (layout) {
		const design = atViewport.filter((finding) => isHash(finding.designFingerprint));
		const open = design.filter((finding) => measured(finding) && !hasDecision(report, finding));
		const cut = omittedText(findingsOmitted(entry, item.viewportId, item.artifact));
		if (open.length) {
			const lines = (decision) => (target && viewport ? open.map((finding) => {
				const part = quoted(finding.part, PART);
				const property = quoted(finding.property, PROPERTY);
				return part && property ? `test-kit record-decision ${reportArg} --config FILE --target ${target} --viewport ${viewport} --part ${part} --property ${property} --decision ${decision} --reason TEXT --owner TEXT` : null;
			}).filter(Boolean) : []);
			const reason = target && viewport ? 'No layout difference of this item has a part and a property that a command can name.' : unsafe;
			const scope = coverage('Record decision', lines('report-only').length, 'a difference with a design value and no decision (R9.14)');
			for (const note of [scope, cut ? `${cut}, so Record decision does not cover them.` : null].filter(Boolean)) { okNotes.push(note); notOkNotes.push(note); }
			ok.push(action('decision-ok', 'Record decision… report-only', 'record-decision', lines('report-only'), reason, true));
			notOk.push(action('decision-fix', 'Record decision… implement', 'record-decision', lines('implement'), reason, true));
		} else {
			const note = !design.length ? 'A decision needs a pair with a design run: this difference has no design value (R9.14).'
				: design.some(measured) ? `${cut ? `Each finding of this item already has a decision, and ${cut}` : 'Each difference of this item already has a decision'}. Edit test-kit.decisions.json to change a decision (R9.14).` : incomplete;
			okNotes.push(note);
			notOkNotes.push(note);
		}
	} else if (relative.length) {
		const recordable = atViewport.filter((finding) => isHash(finding.evidenceFingerprint));
		if (!RECORDABLE.includes(item?.artifact)) okNotes.push('Known difference applies to a screenshot, HTML, status or content difference only (R7.3).');
		else if (!report.pair) okNotes.push('A report of one run has no known differences (R9.7).');
		else if (!atViewport.length) okNotes.push('A known difference belongs to one viewport, and this one names none.');
		else if (!atViewport.some(measured)) okNotes.push(incomplete);
		else if (!recordable.length) okNotes.push('This difference has no evidence fingerprint, so a known difference cannot match it.');
		else {
			const lines = target && viewport ? [`test-kit record-known ${reportArg} --config FILE --target ${target} --viewport ${viewport} --artifact ${item.artifact} --cause ID --reason TEXT`] : [];
			ok.push(action('known', 'Known difference…', 'record-known', lines, unsafe, true));
			// The record holds the fingerprint of the first relative finding of the viewport, and explains each one that has it.
			const covered = atViewport.filter((finding) => finding.evidenceFingerprint === recordable[0].evidenceFingerprint).length;
			const scope = lines.length ? coverage('Known difference', covered, 'a difference between the two sides, not an absolute finding (R7.3)') : null;
			if (scope) okNotes.push(scope);
		}
	}
	// R9.12: an allowlist entry matches only a finding with an evidence fingerprint, and never a budget finding.
	const matchable = absolute.filter((finding) => finding.checkId !== 'lighthouse-budget' && isHash(finding.evidenceFingerprint));
	const listed = matchable.filter((finding) => hasEntry(report, finding));
	const allowable = matchable.filter((finding) => measured(finding) && !hasEntry(report, finding));
	if (listed.length) okNotes.push('The allowlist already has an entry for this evidence that no longer explains it, for example because it expired. Edit test-kit.allowlist.json to change it (R9.12).');
	if (allowable.length) {
		// One line for each finding: the fingerprint selects exactly that finding (R9.12). The viewport is the finding's own.
		const lines = allowable.map((finding) => {
			const check = plainId(finding.checkId);
			const own = finding.viewportId == null ? null : plainId(finding.viewportId);
			if (!target || !check || (finding.viewportId != null && !own)) return null;
			return `test-kit record-allowed ${reportArg} --config FILE --target ${target} --check ${check}${own ? ` --viewport ${own}` : ''} --fingerprint ${finding.evidenceFingerprint} --reason TEXT --owner TEXT`;
		}).filter(Boolean);
		ok.push(action('allowed', 'Allowlist entry…', 'record-allowed', lines, unsafe, true));
		const scope = coverage('Allowlist entry', lines.length, 'an absolute finding with a fingerprint and no entry (R9.12)');
		if (scope) okNotes.push(scope);
	} else if (matchable.length > listed.length) {
		if (!okNotes.includes(incomplete)) okNotes.push(incomplete);
	} else if (absolute.length > matchable.length) {
		okNotes.push('An allowlist entry matches only a finding with an evidence fingerprint, and never a speed budget: no finding of this item has one. A speed budget changes in the config (R9.12).');
	}
	if (!ok.length && !okNotes.length) okNotes.push('No finding of this item is open, so nothing can be recorded.');

	unsure.push(action('pass', 'Pass on', 'link', link ? [link] : [], noLink));
	if (item?.viewportId == null) unsureNotes.push('Noise or unstable captures one viewport again, and this item has none.');
	else {
		const again = captureSide(report, unsafe);
		if (again.absent) unsureNotes.push(again.absent);
		else unsure.push(action('noise', 'Noise or unstable', 're-capture', target && viewport && again.side ? [`test-kit run --config FILE --side ${again.side} --target ${target} --viewport ${viewport}`] : [], again.reason ?? unsafe));
	}
	// R10.40: the group says why an action is absent. These lines name the actions of another kind of finding.
	if (findings.length) {
		if (!layout && !relative.length) okNotes.push('Known difference applies to a relative check only; an absolute finding uses the allowlist (R9.12).');
		if (layout) okNotes.push('Known difference does not apply to a Design difference: Record decision takes its place (R9.14).');
		else {
			okNotes.push('Record decision applies to a Design difference only (R9.14).');
			notOkNotes.push('Record decision applies to a Design difference only (R9.14).');
		}
		if (!absolute.length) okNotes.push('Allowlist entry applies to an absolute finding only (R9.12).');
	}
	const noteOf = (notes) => (notes.length ? notes.join(' ') : null);
	const first = ok.find((entry) => entry.lines.length) ?? ok[0] ?? null;
	return {
		groups: [
			{ id: 'ok', label: 'This is OK', actions: ok, note: noteOf(okNotes) },
			{ id: 'not-ok', label: 'This is not OK', actions: notOk, note: noteOf(notOkNotes) },
			{ id: 'unsure', label: 'Not sure yet', actions: unsure, note: noteOf(unsureNotes) },
		],
		keys: { 1: first?.id ?? null, 2: 'fix', 3: 'pass', 4: unsure.some((entry) => entry.id === 'noise') ? 'noise' : null },
	};
}

// "3 lines": the box says how many lines it copies (R10.41).
export const linesText = (count) => `${count} ${count === 1 ? 'line' : 'lines'}`;

// The copy status of a key whose action has nothing to copy: the reason, so the key never does nothing without a word.
export const blockedText = (entry) => `Nothing copied: ${entry.label.replace('…', '')}. ${entry.reason}`;

// The Collected tray by kind (DESIGN.md): "1 record-known · 2 link".
export function collectedText(entries) {
	const counts = new Map();
	for (const entry of entries) counts.set(entry.kind, (counts.get(entry.kind) ?? 0) + entry.lines.length);
	return [...counts].map(([kind, count]) => `${count} ${kind}`).join(' · ');
}
