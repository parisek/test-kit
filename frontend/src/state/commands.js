// Pure guards of the commands and links that the viewer copies (R10.41, R10.93, R4.4). The viewer runs nothing and stores nothing: each action
// is a link or a command to copy (R5.3, R11.5). Report data is untrusted. A value reaches a command only when it is a
// plain id of the 1.x decision builder, a plain relative REPORT, a fingerprint of R9.12, or a layout part and property
// of R9.14 inside single quotes. Typed text never enters a command; the values a person gives stay placeholders.
import { relativePath } from '../../../src/report/safe.js';
import { designSides } from './evidence-model.js';

// R10.41: 1 to 160 ASCII characters, the first a letter, a digit, `_` or `@`, so a value never reads as a flag.
const PLAIN_ID = /^[A-Za-z0-9_@][A-Za-z0-9._@-]{0,159}$/;
export const plainId = (value) => (typeof value === 'string' && PLAIN_ID.test(value) ? value : null);
// `bundle` names a folder after the finding, so its id has a narrower form: no `@`, and no `_` at the start (src/export/bundle.js).
export const bundleId = (value) => (plainId(value) && /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value) ? value : null);
// The artifacts that `record-known` accepts (R5.2, R7.3).
export const RECORDABLE = ['screenshot', 'html', 'status', 'content'];
// A part or property passes the rules of `record-decision` (R9.14) and is copied in single quotes: `[` is a shell
// pattern character. Those rules allow no quote, so the quotes always close.
export const quoted = (value, rule) => (typeof value === 'string' && rule.test(value) ? `'${value}'` : null);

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

// A hash becomes a link only when each decoded part is a plain id (R10.93): the text goes to an agent.
export function linkText(hash, page) {
	if (typeof hash !== 'string' || typeof page !== 'string') return null;
	let url, parts;
	try {
		url = new URL(page);
		parts = hash.replace(/^#/, '').split('?')[0].split('/').map(decodeURIComponent);
	} catch {
		return null;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
	const link = `${url.origin}${url.pathname}${hash}`;
	// The first part can hold the prefix of the route before the report ID, which has its own limit of length.
	parts[0] = parts[0].replace(/^r-/, '');
	return parts.every((part) => part === '' || plainId(part)) && LINK_SAFE.test(link) ? link : null;
}

// A layout difference takes a decision only in a pair with a design run: the producer then gives its finding the
// fingerprint of the design value (R9.14). A difference that already has a decision for this value takes no second one.
export const hasDecision = (report, finding) => (Array.isArray(report?.decisions) ? report.decisions : []).some((entry) => entry?.targetId === finding.targetId
	&& entry.viewportId === finding.viewportId && entry.part === finding.part && entry.property === finding.property && entry.fingerprint === finding.designFingerprint);

// The side of the re-capture (R10.40): the compared side, or the other side when the compared one is a design, which no
// browser captures (R8.15). `run` takes the side `local` without it, which can be another side, so a side that no command
// can name gives a reason and no command (R10.41). With designs only the action cannot apply: `absent` says why (R10.40).
export function captureSide(report, unsafe = null) {
	const isDesign = (id) => designSides({ runs: report?.runs, pair: { bRunId: id } }).b;
	const ids = report?.pair ? [report.pair.bRunId, report.pair.aRunId] : [report?.subject?.runId];
	const id = ids.find((item) => !isDesign(item));
	if (ids.every(isDesign)) return { absent: 'Noise or unstable captures a side in a browser again, and this result holds only a design. Import the design again (R8.15).' };
	const run = Array.isArray(report?.runs) ? report.runs.find((item) => item?.id === id) : null;
	if (run?.side == null) return { reason: 'The report does not name the side of this run, so the viewer copies no command for it.' };
	const side = plainId(run.side);
	return side ? { side } : { reason: unsafe };
}
