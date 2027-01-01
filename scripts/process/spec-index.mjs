// The part of the specification that a reviewer gets instead of the whole file (docs/process.md, section 4, reviewer rule 1):
// an index of all requirements, and the full text of the blocks that the change touches. Every line keeps the line number of the
// file, so a citation stays right and the reviewer can open any other block. Pure functions. review-plan.mjs writes the files.
import { requirementBlocks } from './carry-record.mjs';
import { DEFAULT_REQUIREMENT_PATTERN } from './records.mjs';

const TITLE = 140;
const short = (text) => (text.length > TITLE ? `${text.slice(0, TITLE)}...` : text);

// The blocks of the text, in order and without a gap: [{ start, end, text }]. A block starts at a list item without indent or
// at a heading, as in requirementBlocks() of carry-record.mjs.
export function specBlocks(text) {
	const blocks = [];
	String(text).split('\n').forEach((line, at) => {
		if (!blocks.length || /^(?:[-*#] ?|\d+\. )/.test(line)) blocks.push({ start: at + 1, lines: [line] });
		else blocks[blocks.length - 1].lines.push(line);
	});
	return blocks.map(({ start, lines }) => ({ start, end: start + lines.length - 1, text: lines.join('\n') }));
}

const lines = ({ start, end }) => (start === end ? `${start}` : `${start}-${end}`);

// One line for each heading and each requirement: the line range and the start of its text.
export function indexText(text, pattern = DEFAULT_REQUIREMENT_PATTERN) {
	const regex = new RegExp(pattern);
	return specBlocks(text).flatMap((block) => {
		const first = block.text.split('\n')[0].trim();
		if (/^#+ /.test(first)) return [`${lines(block)} ${short(first)}`];
		const id = regex.exec(first)?.[1];
		if (!id) return [];
		const rest = first.slice(first.indexOf(id) + id.length).replace(/^[\s*.:]+/, '');
		return [`${lines(block)} ${id} ${short(rest)}`];
	}).join('\n');
}

// The identifiers of the specification that a text names, in the order of the specification.
export function idsIn(text, ids) {
	return [...ids].filter((id) => new RegExp(`(?<![\\w.])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w|\\.\\d)`).test(text));
}

// The full text of each block that names one of the identifiers, each line with its number.
export function focusText(text, ids) {
	const wanted = new Set(requirementBlocks(text, ids));
	const blocks = specBlocks(text).filter((block) => wanted.has(block.text.trimEnd()));
	if (!blocks.length) return 'The diff names no requirement. Choose the blocks to read from the index.';
	return blocks.map((block) => block.text.trimEnd().split('\n').map((line, at) => `${block.start + at}: ${line}`).join('\n')).join('\n\n');
}
