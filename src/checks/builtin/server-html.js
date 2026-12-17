// The server HTML of a cell for the machine readability checks (R6.53 to R6.56, #528). Pure: no DOM, no file system
// (R4.4). A bounded, linear tokenizer reads start tags with all their attributes, end tags and text. It skips comments
// and the content of `template` and of the text elements of R6.51, apart from `noscript`: a client without JavaScript
// shows it, so it is markup here. The text of a `script type="application/ld+json"` is the one raw text it keeps.
import { NAMED, LEGACY } from './entities.js';
import { finding } from './shared.js';

const SKIPPED = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// R6.53: the elements that may be in the head. Any other start tag starts the body.
const HEAD = new Set(['html', 'head', 'title', 'base', 'link', 'meta', 'style', 'script', 'noscript', 'template']);
// R6.56: inline elements that do not break a word, as `innerText` joins them. Any other tag adds a space.
const PHRASING = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'font', 'i', 'ins', 'kbd', 'label', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var']);
export const MAX_FINDINGS = 50;
export const MAX_VALUE = 300;
const LEGACY_SET = new Set(LEGACY);

const space = (code) => code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
const letter = (code) => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
const lower = (text) => text.replace(/[A-Z]/g, (character) => character.toLowerCase());
export const cutValue = (value) => (typeof value === 'string' && value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE - 1)}…` : value);

// The replacements of the HTML standard for numeric references in the range 0x80 to 0x9f.
const C1 = { 0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x2c6, 0x89: 0x2030, 0x8a: 0x160, 0x8b: 0x2039, 0x8c: 0x152, 0x8e: 0x17d,
	0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x2dc, 0x99: 0x2122, 0x9a: 0x161, 0x9b: 0x203a, 0x9c: 0x153, 0x9e: 0x17e, 0x9f: 0x178 };
function numeric(digits, hex) {
	let code = Number.parseInt(digits, hex ? 16 : 10);
	if (!Number.isFinite(code) || code > 0x10ffff || code === 0 || (code >= 0xd800 && code <= 0xdfff)) return '�';
	code = C1[code] ?? code;
	return String.fromCodePoint(code);
}

// R6.56: decodes the character references of a text as the HTML standard does in text content: numeric references,
// named references with `;`, and the legacy names without `;`.
export function decodeText(text) {
	if (!text.includes('&')) return text;
	return text.replace(/&(?:#([0-9]{1,8});?|#[xX]([0-9a-fA-F]{1,8});?|([A-Za-z][A-Za-z0-9]{0,31});?)/g, (match, decimal, hex, name) => {
		if (decimal !== undefined) return numeric(decimal, false);
		if (hex !== undefined) return numeric(hex, true);
		if (match.endsWith(';') && Object.hasOwn(NAMED, name)) return NAMED[name];
		// Without `;` the longest legacy name that starts the text matches, and the rest stays text.
		for (let length = Math.min(name.length, 6); length >= 2; length--) {
			const head = name.slice(0, length);
			if (LEGACY_SET.has(head)) return NAMED[head] + match.slice(1 + length);
		}
		return match;
	});
}

function attributes(text, start) {
	const length = text.length;
	const attrs = {};
	let index = start;
	while (index < length) {
		let code = text.charCodeAt(index);
		if (space(code) || code === 47) { index++; continue; }
		if (code === 62) return { end: index + 1, attrs };
		const nameStart = index;
		if (code === 61) index++;
		while (index < length) {
			code = text.charCodeAt(index);
			if (space(code) || code === 47 || code === 62 || code === 61) break;
			index++;
		}
		const name = lower(text.slice(nameStart, index));
		while (index < length && space(text.charCodeAt(index))) index++;
		let value = '';
		if (text.charCodeAt(index) === 61) {
			index++;
			while (index < length && space(text.charCodeAt(index))) index++;
			const quote = text[index];
			if (quote === '"' || quote === "'") {
				const close = text.indexOf(quote, index + 1);
				const end = close < 0 ? length : close;
				value = text.slice(index + 1, end);
				index = end + 1;
			} else {
				const valueStart = index;
				while (index < length && !space(text.charCodeAt(index)) && text.charCodeAt(index) !== 62) index++;
				value = text.slice(valueStart, index);
			}
		}
		// The first of duplicate attributes counts, as in the HTML standard.
		if (!Object.hasOwn(attrs, name)) attrs[name] = value.includes('&') ? decodeText(value) : value;
	}
	return { end: length, attrs };
}

function tagName(text, start) {
	let index = start;
	while (index < text.length) {
		const code = text.charCodeAt(index);
		if (space(code) || code === 47 || code === 62) break;
		index++;
	}
	return { name: lower(text.slice(start, index)), index };
}

const has = (attrs, name) => Object.hasOwn(attrs, name);
const filled = (value) => typeof value === 'string' && value.trim() !== '';

// R6.53: reads the server HTML once. Returns the facts that the eight checks read.
// `elements` lists the start tags of the body in order, each with its attributes, `hidden` (itself or an ancestor),
// `hiddenOpen` and `labelOpen` (an ancestor whose end tag is missing) and `inLabel`.
export function parseServerHtml(text) {
	const length = text.length;
	const head = { metas: [], links: [] };
	const metas = [];
	const jsonLd = [];
	const elements = [];
	const labelFor = new Set();
	// The open elements. Counters and a chain of guards replace scans of the stack, so each token costs O(1)
	// amortized and the whole read stays linear in the length of the text, also with many unclosed elements.
	const stack = []; // open elements: { name, hidden, label, guard, button }
	const openCount = new Map();
	const guards = []; // every guard in creation order: { hidden, label, unclosed, parent }
	const buttons = []; // open buttons: { element, hiddenDepth }
	const textGuards = []; // guards under which text was left out
	let guard = null, hiddenDepth = 0, labelDepth = 0;
	const words = [];
	let index = 0, inBody = false, templates = 0, headNoscript = 0;
	const addText = (raw) => {
		if (!inBody || templates || headNoscript) return;
		const value = decodeText(raw);
		if (!value.trim()) { if (!hiddenDepth) words.push(' '); return; }
		// R6.55: text inside a hidden descendant does not name a button.
		for (const item of buttons) if (item.hiddenDepth === hiddenDepth) item.element.text += value;
		if (!hiddenDepth) words.push(value);
		// The text under a hidden element is left out. If that element has no end tag, `text-without-js` cannot decide.
		else if (guard && !guard.droppedText) { guard.droppedText = true; textGuards.push(guard); }
	};
	const pop = () => {
		const item = stack.pop();
		openCount.set(item.name, openCount.get(item.name) - 1);
		if (item.hidden) hiddenDepth--;
		if (item.label) labelDepth--;
		if (item.guard) guard = item.guard.parent;
		if (item.button) buttons.pop();
		return item;
	};
	// Closes the open elements down to the nearest one named `name`. An element closed without its own end tag is unclosed.
	const close = (name) => {
		if (!openCount.get(name)) return;
		for (;;) {
			const item = pop();
			if (item.name === name) return;
			if (item.guard) item.guard.unclosed = true;
		}
	};
	while (index < length) {
		const open = text.indexOf('<', index);
		if (open < 0) { addText(text.slice(index)); break; }
		if (open > index) addText(text.slice(index, open));
		index = open + 1;
		const code = text.charCodeAt(index);
		if (code === 33) {
			if (text.startsWith('!--', index)) {
				if (text.startsWith('>', index + 3)) { index += 4; continue; }
				if (text.startsWith('->', index + 3)) { index += 5; continue; }
				const found = /--!?>/g;
				found.lastIndex = index + 3;
				const match = found.exec(text);
				index = match ? match.index + match[0].length : length;
				continue;
			}
			const end = text.indexOf('>', index);
			index = end < 0 ? length : end + 1;
			continue;
		}
		if (code === 63) { const end = text.indexOf('>', index); index = end < 0 ? length : end + 1; continue; }
		if (code === 47) {
			if (letter(text.charCodeAt(index + 1))) {
				const { name, index: after } = tagName(text, index + 1);
				index = attributes(text, after).end;
				if (name === 'template') { if (templates > 0) templates--; continue; }
				if (templates) continue;
				if (name === 'noscript' && headNoscript) { headNoscript--; continue; }
				// R6.53: the end of the head also ends a head noscript whose end tag is missing.
				if (name === 'head' && headNoscript) { headNoscript = 0; continue; }
				if (inBody) { if (!PHRASING.has(name)) words.push(' '); close(name); }
				continue;
			}
			const end = text.indexOf('>', index);
			index = end < 0 ? length : end + 1;
			continue;
		}
		if (!letter(code)) { addText('<'); continue; }
		const { name, index: after } = tagName(text, index);
		const { end, attrs } = attributes(text, after);
		index = end;
		if (name === 'template') { templates++; continue; }
		if (templates) { if (SKIPPED.has(name)) index = skipText(text, name, index); continue; }
		if (name === 'plaintext') break;
		// R6.53: the first `body` start tag starts the body, also inside a head noscript whose end tag is missing.
		if (name === 'body') headNoscript = 0;
		if (!inBody && !headNoscript && (name === 'body' || !HEAD.has(name))) inBody = true;
		if (!inBody && name === 'noscript') headNoscript++;
		if (name === 'meta') { metas.push(attrs); if (!inBody) head.metas.push(attrs); }
		if (name === 'link' && !inBody) head.links.push(attrs);
		if (name === 'script' && filled(attrs.type) && attrs.type.trim().toLowerCase() === 'application/ld+json') {
			const stop = skipText(text, name, index);
			jsonLd.push(text.slice(index, stop));
			index = stop;
			continue;
		}
		if (inBody) {
			if (!PHRASING.has(name)) words.push(' ');
			// The HTML parser closes an open button at the start tag of a button, so at most one button is open.
			if (name === 'button') close('button');
			const hiddenHere = has(attrs, 'hidden');
			const element = { name, attrs, hidden: hiddenHere || hiddenDepth > 0, inLabel: labelDepth > 0, guard, text: '', imageAlt: false };
			// A hidden element counts only when an end tag that the check needs is missing: then it cannot be decided.
			if (!element.hidden || guard) elements.push(element);
			// R6.55: a hidden label names no control.
			if (name === 'label' && filled(attrs.for) && !element.hidden) labelFor.add(attrs.for);
			if (name === 'img' && filled(attrs.alt) && !hiddenHere) for (const item of buttons) if (item.hiddenDepth === hiddenDepth) item.element.imageAlt = true;
			if (!VOID.has(name) && name !== 'body' && name !== 'html') {
				const item = { name, hidden: hiddenHere, label: name === 'label', guard: null, button: name === 'button' };
				if (hiddenHere || item.label) { item.guard = { name, hidden: hiddenHere, label: item.label, unclosed: false, parent: guard }; guards.push(item.guard); guard = item.guard; }
				if (hiddenHere) hiddenDepth++;
				if (item.label) labelDepth++;
				if (item.button) buttons.push({ element, hiddenDepth });
				openCount.set(name, (openCount.get(name) ?? 0) + 1);
				stack.push(item);
			}
		}
		if (SKIPPED.has(name)) index = skipText(text, name, index);
	}
	// An element still open at the end of the text has no end tag.
	for (const item of stack) if (item.guard) item.guard.unclosed = true;
	// `hiddenOpen`: a hidden ancestor has no end tag, so the check cannot tell whether the element is hidden.
	// `labelOpen`: an enclosing label has no end tag, so the check cannot tell whether the label holds the element.
	// A guard is created after its parent, so one pass in creation order fills both flags of the whole chain.
	for (const item of guards) {
		item.hiddenOpen = (item.hidden && item.unclosed) || Boolean(item.parent?.hiddenOpen);
		item.labelOpen = (item.label && item.unclosed) || Boolean(item.parent?.labelOpen);
	}
	for (const element of elements) {
		element.hiddenOpen = Boolean(element.guard?.hiddenOpen);
		element.labelOpen = Boolean(element.guard?.labelOpen);
		delete element.guard;
	}
	// R6.53: the first hidden element with left-out text and a missing end tag, or null.
	const openText = textGuards.find((item) => item.hiddenOpen);
	let textUndecided = null;
	if (openText) { let item = openText; while (!(item.hidden && item.unclosed)) item = item.parent; textUndecided = item.name; }
	return { head, metas, jsonLd, elements: elements.filter((element) => element.hiddenOpen || !element.hidden), labelFor, text: words.join(''), textUndecided };
}

function skipText(text, name, from) {
	const close = new RegExp(`</${name}[\\t\\n\\f\\r />]`, 'gi');
	close.lastIndex = from;
	const found = close.exec(text);
	return found ? found.index : text.length;
}

// R6.53: the server HTML of a side, or one `incomplete` finding with the reason. A check then reads `missing` (R8.7).
export function serverDocument(ctx, checkId) {
	const source = ctx.serverHtml;
	if (!source || typeof source.text !== 'string') {
		const reason = typeof source?.reason === 'string' ? source.reason : 'The html artifact of the cell is not available.';
		return { findings: [finding(ctx, checkId, `${reason} This check is incomplete.`, { state: 'incomplete', reason }, 'info')] };
	}
	source.parsed ??= parseServerHtml(source.text);
	return { doc: source.parsed };
}

// R6.53: at most 50 findings for a check in a cell. The 50th is one summary finding with the count of the rest.
export function capFindings(ctx, checkId, findings) {
	if (findings.length <= MAX_FINDINGS) return findings;
	const omitted = findings.length - (MAX_FINDINGS - 1);
	return [...findings.slice(0, MAX_FINDINGS - 1), finding(ctx, checkId, `${omitted} more findings of this check are not listed.`, { truncated: true, omitted })];
}

// R6.53: a finding for an element whose end tag that the check needs is missing. The check stays complete.
export const undecided = (ctx, checkId, element) => finding(ctx, checkId, `The check cannot decide the ${cutValue(element.name)} element: an end tag that it needs is missing.`,
	{ needsReview: true, element: cutValue(element.name), ...(filled(element.attrs.id) ? { id: cutValue(element.attrs.id) } : {}) });

export const describe = (element) => ({ element: cutValue(element.name), ...Object.fromEntries(['id', 'name', 'class', 'href', 'type'].filter((key) => filled(element.attrs[key])).map((key) => [key, cutValue(element.attrs[key])])) });
