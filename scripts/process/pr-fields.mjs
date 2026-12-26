#!/usr/bin/env node
// Check that a pull request body names a tier, a principle and a requirement (roadmap #5, milestone 1.7, issue #491).
// Usage: pr-fields.mjs --body <file> [--vision <file>] [--spec <file>]
// The body is the pull request text. The lines come from the agent record of .github/PULL_REQUEST_TEMPLATE.md:
//   - Tier (1, 2 or 3): <1|2|3> ...
//   - Principle (number from `docs/vision.md`): <n> ...
//   - Requirement (R-number; ...): <R-numbers> | none<reason>
// The functions below are pure. Only main() reads files. The script never runs code from the pull request.
// Exit: 0 pass, 1 a missing or wrong field, 2 usage.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { requirementIdsFrom } from './records.mjs';

// The agent record section of the template. Only this section counts, so a line in the owner part or in a code block cannot hide a field.
export const SECTION = '## Tier, principle and requirement';

// A fenced code block: up to three spaces, then three or more backticks or tildes, up to a closing fence of the same kind and at least the same length.
// An unclosed fence runs to the end of the body, as it does in the rendered page.
const FENCE = /^ {0,3}(?:(`{3,})[^`\n]*\n[\s\S]*?(?:^ {0,3}\1`*[ \t]*$|(?![\s\S]))|(~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2~*[ \t]*$|(?![\s\S])))/gm;

// An HTML comment. An unclosed comment hides the rest of the body, as it does in the rendered page.
const COMMENT = /<!--[\s\S]*?(?:-->|(?![\s\S]))/;

// A code span: a whole run of backticks, then text up to a run of the same length, inside one paragraph (#567).
// A blank line or a line that opens a block (an HTML comment, a list item, a heading, a fence, a quote) ends the
// paragraph, so the span cannot cross it. It does not hide its text, but "<!--" inside it opens no comment, as in the rendered page.
const CODE_SPAN = /(?<!`)(`+)(?!`)(?:(?!\n(?:[ \t]*\n| {0,3}(?:<!--|[-*+][ \t]|\d{1,9}[.)][ \t]|#{1,6}(?:[ \t]|$)|`{3}|~{3}|>)))[\s\S])*?[^`]\1(?!`)/;

// Comments, fences and code spans in one pass, in document order: whichever opens first decides.
// "<!--" inside a fence or a code span opens no comment, and "```" inside a comment opens no fence, as in the rendered page.
// FENCE holds groups 1 and 2, so the backtick run of the code span is group 3 here.
const HIDDEN = new RegExp(`${COMMENT.source}|${FENCE.source}|${CODE_SPAN.source.replace('\\1', '\\3')}`, 'gm');

// A comment or a fence is removed. A code span stays, with its comment markers made inert.
const hide = (match, fence, tilde, span) => (span === undefined ? '' : match.replace(/<!--|-->/g, ''));

// A list marker: "-", "*" or "+", or a number with "." or ")".
const MARKER = String.raw`(?:[-*+]|\d{1,9}[.)])`;

// The text of the agent record section, without HTML comments and fenced code. Empty when the section is missing.
export function recordSection(body) {
	const text = String(body ?? '').replace(/\r\n?/g, '\n').replace(HIDDEN, hide);
	const start = text.indexOf(`${SECTION}\n`);
	if (start < 0) return '';
	const rest = text.slice(start + SECTION.length + 1);
	const end = rest.search(/^#{1,2} /m);
	return end < 0 ? rest : rest.slice(0, end);
}

// The value after the colon of the first top-level list line of the record section that starts with the label.
// A line indented four or more spaces is a code block or a nested list item, so it does not count.
export function fieldValue(body, label) {
	const text = recordSection(body);
	const line = new RegExp(`^ {0,3}${MARKER}[ \\t]+\\*{0,2}${label}\\b[^:\\n]*:\\*{0,2}[ \\t]*(.*)$`, 'im').exec(text);
	return line ? line[1].trim() : undefined;
}

// The values of all list lines in the record section that start with "Tier", at any indent.
export function tierValues(body) {
	return [...recordSection(body).matchAll(new RegExp(`^[ \\t]*${MARKER}[ \\t]+\\*{0,2}Tier\\b[^:\\n]*:\\*{0,2}[ \\t]*(.*)$`, 'gim'))].map((match) => match[1].trim());
}

// The number of list lines in the record section that start with "Tier", at any indent.
export function tierLines(body) {
	return tierValues(body).length;
}

// The number of principles: the numbered list under "## Principles" in docs/vision.md.
export function principleCount(visionText) {
	const section = /^## Principles\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(String(visionText ?? ''));
	if (!section) return 0;
	return [...section[1].matchAll(/^(\d+)\.\s/gm)].length;
}

// The fields of a body: tier, principle, requirements, and the errors.
// options: { principles: number of principles (0 skips the range check), requirementIds: Set (undefined skips the lookup) }
export function checkFields(body, { principles = 0, requirementIds } = {}) {
	const errors = [];
	const tierText = fieldValue(body, 'Tier');
	// One tier only: "1, 2 or 3" copied from the label is not a value.
	const tier = /^\**([123])\b(?!\s*(?:,|or\b))/.exec(tierText ?? '')?.[1];
	if (!recordSection(body)) errors.push(`No section "${SECTION}".`);
	// One Tier line only, at any indent: a second line (for example a nested item) could show the reader another tier than the one the check reads.
	if (tierLines(body) > 1) errors.push('More than one "Tier" line.');
	if (tierText === undefined) errors.push('No "Tier" line.');
	else if (!tier) errors.push('The tier must be 1, 2 or 3.');

	const principleText = fieldValue(body, 'Principle');
	const principle = /^\**(\d+)\b/.exec(principleText ?? '')?.[1];
	if (principleText === undefined) errors.push('No "Principle" line.');
	else if (!principle) errors.push('The principle must be a number.');
	else if (principles > 0 && (Number(principle) < 1 || Number(principle) > principles)) errors.push(`Principle ${principle} is not in docs/vision.md (1 to ${principles}).`);

	const requirementText = fieldValue(body, 'Requirement');
	let requirements = [];
	if (requirementText === undefined) errors.push('No "Requirement" line.');
	else if (/^\**none\b/i.test(requirementText)) {
		const reason = requirementText.replace(/^\**none\**[\s.:,;—-]*/i, '').trim();
		if (!reason) errors.push('"none" needs a reason.');
		requirements = ['none'];
	} else {
		requirements = [...new Set(requirementText.match(/\bR\d+(?:\.\d+)?\b/g) ?? [])];
		if (!requirements.length) errors.push('The requirement must be an R-number, or "none" and a reason.');
		if (requirementIds) for (const id of requirements) if (!requirementIds.has(id)) errors.push(`${id} is not in docs/specification.md.`);
	}
	return { ok: errors.length === 0, tier: tier ? Number(tier) : undefined, principle: principle ? Number(principle) : undefined, requirements, errors };
}

function main(argv) {
	const value = (name) => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : undefined; };
	const bodyFile = value('--body');
	if (!bodyFile) {
		console.error('Usage: pr-fields.mjs --body <file> [--vision <file>] [--spec <file>]');
		return 2;
	}
	const body = readFileSync(bodyFile, 'utf8');
	const vision = value('--vision');
	const spec = value('--spec');
	const result = checkFields(body, {
		principles: vision ? principleCount(readFileSync(vision, 'utf8')) : 0,
		requirementIds: spec ? requirementIdsFrom(readFileSync(spec, 'utf8')) : undefined,
	});
	for (const error of result.errors) console.log(`- ${error}`);
	if (result.ok) console.log(`Tier ${result.tier}, principle ${result.principle}, requirements ${result.requirements.join(', ')}.`);
	return result.ok ? 0 : 1;
}

// The real path of both sides, so a call through a symbolic link also checks. Without it the script did nothing and passed.
// "-" is a program from the standard input. Any other name that is no file is an error here, so a start by path never ends without a result.
// exitCode, not exit(): Node must write the whole output first, and the workflow reads its last line.
if (process.argv[1] && process.argv[1] !== '-' && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv.slice(2));
