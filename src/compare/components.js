// The page to component map (R6.50, R6.51, #523). Pure: no DOM, no file system (R4.4).
// It reads the server HTML of one cell as text and lists the components that its start tags name through the
// configured class prefix. The tokenizer reads start tags and their `class` attribute only. It is linear in the
// length of the text, and the producer gives it at most 2 MiB (the limit of the stored `html` artifact).

// R6.50: the configured prefix. R6.51: a component ID and the limits of one list and of one report.
export const COMPONENT_PREFIX = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const COMPONENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_COMPONENT_ITEMS = 500;
export const MAX_COMPONENT_COUNT = 100_000;
export const MAX_REPORT_COMPONENTS = 20_000;

// The raw text and escapable raw text elements of the HTML standard, and the elements that R6.51 adds.
// Their content is not markup, so a tag inside them is not read.
const TEXT_ELEMENTS = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'xmp', 'iframe', 'noembed', 'noframes']);

// ASCII whitespace of the HTML standard: tab, line feed, form feed, carriage return, space.
const space = (code) => code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
const letter = (code) => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
// The ASCII lower case of a tag or attribute name. Other characters stay, so the length never changes.
const lower = (text) => text.replace(/[A-Z]/g, (character) => character.toLowerCase());

// The ID of a class token, or null. The ID is the rest of the token after the prefix, up to the first `__` or `--`:
// a BEM element or modifier names the same component.
export function componentId(token, prefix) {
	if (!token.startsWith(prefix)) return null;
	let rest = token.slice(prefix.length);
	const cut = [rest.indexOf('__'), rest.indexOf('--')].filter((index) => index >= 0);
	if (cut.length) rest = rest.slice(0, Math.min(...cut));
	return COMPONENT_ID.test(rest) ? rest : null;
}

// Reads the attributes of a tag from `start` (after the tag name) to its `>`. Returns the index after the tag and
// the value of the first `class` attribute (the HTML standard keeps the first of duplicate attributes), or undefined.
function attributes(text, start) {
	const length = text.length;
	let index = start, className;
	while (index < length) {
		let code = text.charCodeAt(index);
		if (space(code) || code === 47) { index++; continue; } // whitespace and `/`
		if (code === 62) return { end: index + 1, className }; // `>`
		const nameStart = index;
		if (code === 61) index++; // a name may start with `=`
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
		if (name === 'class' && className === undefined) className = value;
	}
	return { end: length, className };
}

// Reads a tag name from `start`. Returns the lower-case name and the index after it.
function tagName(text, start) {
	let index = start;
	while (index < text.length) {
		const code = text.charCodeAt(index);
		if (space(code) || code === 47 || code === 62) break;
		index++;
	}
	return { name: lower(text.slice(start, index)), index };
}

// Calls `onClass(value)` for the `class` value of each start tag that is markup of the page. It skips comments,
// the content of `template` and of the text elements, and reads nothing after `plaintext`.
export function scanClasses(text, onClass) {
	const length = text.length;
	let index = 0, templates = 0;
	while (index < length) {
		const open = text.indexOf('<', index);
		if (open < 0) return;
		index = open + 1;
		const code = text.charCodeAt(index);
		if (code === 33) { // `<!`
			if (text.startsWith('!--', index)) {
				// `<!-->` and `<!--->` close at once. Else the comment ends at `-->` or `--!>`.
				if (text.startsWith('>', index + 3)) { index += 4; continue; }
				if (text.startsWith('->', index + 3)) { index += 5; continue; }
				const close = /--!?>/g;
				close.lastIndex = index + 3;
				const found = close.exec(text);
				index = found ? found.index + found[0].length : length;
				continue;
			}
			const close = text.indexOf('>', index);
			index = close < 0 ? length : close + 1;
			continue;
		}
		if (code === 63) { // `<?` is a bogus comment up to `>`
			const close = text.indexOf('>', index);
			index = close < 0 ? length : close + 1;
			continue;
		}
		if (code === 47) { // `</`
			if (letter(text.charCodeAt(index + 1))) {
				const { name, index: after } = tagName(text, index + 1);
				if (name === 'template' && templates > 0) templates--;
				index = attributes(text, after).end;
				continue;
			}
			const close = text.indexOf('>', index);
			index = close < 0 ? length : close + 1;
			continue;
		}
		if (!letter(code)) continue; // a `<` that starts no tag is text
		const { name, index: after } = tagName(text, index);
		const { end, className } = attributes(text, after);
		index = end;
		if (templates === 0 && className !== undefined) onClass(className);
		if (name === 'template') templates++;
		if (name === 'plaintext') return;
		if (TEXT_ELEMENTS.has(name)) {
			const close = new RegExp(`</${name}[\\t\\n\\f\\r />]`, 'gi');
			close.lastIndex = index;
			const found = close.exec(text);
			index = found ? found.index : length;
		}
	}
}

// R6.51: the components of one page. Returns `{ items, omitted? }`: the items `{ id, count }` sorted by ID
// (code-unit order), at most 500, and the number of items beyond them. A count is the number of start tags
// that carry at least one token of the component, capped at 100000.
export function listComponents(text, prefix) {
	if (typeof text !== 'string') throw new Error('The page text must be a string.');
	if (typeof prefix !== 'string' || !COMPONENT_PREFIX.test(prefix)) throw new Error('Invalid component class prefix.');
	const counts = new Map();
	scanClasses(text, (value) => {
		const ids = new Set();
		for (const token of value.split(/[\t\n\f\r ]+/)) {
			const id = token && componentId(token, prefix);
			if (id) ids.add(id);
		}
		for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
	});
	const all = [...counts.keys()].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)).map((id) => ({ id, count: Math.min(counts.get(id), MAX_COMPONENT_COUNT) }));
	const items = all.slice(0, MAX_COMPONENT_ITEMS);
	return all.length > items.length ? { items, omitted: all.length - items.length } : { items };
}

// R6.51, R9.2: a report holds at most 20000 component items. The rows come in report order. When a side does not fit,
// it and every later side keep their `state`, get `items: []` and `omitted` with their full count. Returns the number
// of items that the bound left out, for `meta.componentsOmitted`. It changes the sides in place.
export function boundReportComponents(rows) {
	let total = 0, left = 0, reached = false;
	for (const row of rows) {
		for (const key of ['a', 'b']) {
			const side = row?.components?.[key];
			if (!side) continue;
			if (!reached && total + side.items.length <= MAX_REPORT_COMPONENTS) { total += side.items.length; continue; }
			reached = true;
			if (!side.items.length) continue;
			left += side.items.length;
			side.omitted = (side.omitted ?? 0) + side.items.length;
			side.items = [];
		}
	}
	return left;
}
