// Pure. No DOM, no file system, no axe-core import (R4.4).
// The contrast facts of the axe rule `color-contrast` (R6.47, R6.48, #525): the reducer keeps them in the `a11y`
// artifact as `contrast`, and a reader accepts them only in their ranges. `contrast` is data, not a check: it adds no
// finding, changes no state and no class. It holds no HTML and no page text.
import { colour } from '../../layout/record.js';

export const CONTRAST_RULE = 'color-contrast';
export const CONTRAST_VERSION = 1;
export const MAX_CONTRAST_NODES = 500;
const MAX_OMITTED = 1_000_000;
// The bound of a pack sidecar (`src/capture/packs.js`).
export const MAX_SIDECAR_BYTES = 2 * 1024 * 1024;
const MAX_SELECTOR = 300;
const RESULTS = ['violation', 'incomplete', 'pass'];
const NODE_KEYS = ['result', 'selector', 'ratio', 'expected', 'foreground', 'background', 'fontSizePx', 'fontWeight'];
const COLOUR = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/;
const isPlain = (value) => value !== null && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exactKeys = (value, keys) => isPlain(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

// One value of axe in its range, else null (R6.47).
const ratioOf = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 21 ? Math.round(value * 100) / 100 : null);
function expectedOf(value) {
	const found = typeof value === 'string' ? /^(\d+(?:\.\d+)?):1$/.exec(value.trim()) : null;
	const number = found ? Number(found[1]) : null;
	return number === 4.5 || number === 3 ? number : null;
}
function colourOf(value) {
	const normal = colour(value);
	return normal !== null && COLOUR.test(normal) ? normal : null;
}
function fontSizeOf(value) {
	const found = typeof value === 'string' && value.length <= 100 ? /\((\d+(?:\.\d+)?)px\)/.exec(value) : null;
	const number = found ? Math.round(Number(found[1]) * 10) / 10 : null;
	return number !== null && number >= 1 && number <= 1000 ? number : null;
}
const fontWeightOf = (value) => (value === 'bold' || value === 'normal' ? value : null);

// The data of the `color-contrast` check of one axe node, or an empty object. Axe puts it in `any`.
function checkData(node) {
	for (const list of [node.any, node.all, node.none]) {
		if (!Array.isArray(list)) continue;
		for (const check of list) if (isPlain(check) && check.id === CONTRAST_RULE && isPlain(check.data)) return check.data;
	}
	return {};
}

// R6.47: one stored node. `selector` is the selector that the reducer keeps for a violation node.
export function contrastNode(result, selector, node) {
	const data = isPlain(node) ? checkData(node) : {};
	return { result, selector: selector.length > MAX_SELECTOR ? `${selector.slice(0, MAX_SELECTOR - 3)}...` : selector,
		ratio: ratioOf(data.contrastRatio), expected: expectedOf(data.expectedContrastRatio), foreground: colourOf(data.fgColor), background: colourOf(data.bgColor),
		fontSizePx: fontSizeOf(data.fontSize), fontWeight: fontWeightOf(data.fontWeight) };
}

// True when the rule ran: it appears in one of the axe result lists.
export function contrastRan(lists) {
	return lists.some((rules) => Array.isArray(rules) && rules.some((rule) => isPlain(rule) && rule.id === CONTRAST_RULE));
}

// R6.47: the stored key from the nodes of each group, in the order violation, incomplete, pass. Inside a group the
// lowest ratio comes first, null last, then the order of axe. `omitted` counts the nodes beyond 500 and the nodes that
// the caller could not read.
export function contrastFacts(groups, unread = 0) {
	const nodes = [];
	for (const result of RESULTS) {
		const group = (groups[result] ?? []).map((node, index) => ({ node, index }));
		group.sort((x, y) => (x.node.ratio ?? Infinity) - (y.node.ratio ?? Infinity) || x.index - y.index);
		nodes.push(...group.map((item) => item.node));
	}
	const kept = nodes.slice(0, MAX_CONTRAST_NODES);
	return { version: CONTRAST_VERSION, nodes: kept, omitted: Math.min(MAX_OMITTED, nodes.length - kept.length + unread) };
}

// R6.47: the sidecar stays under its bound. Nodes leave from the end until the artifact fits. Changes it in place.
export function fitContrast(artifact, maxBytes = MAX_SIDECAR_BYTES) {
	const contrast = artifact.contrast;
	if (!contrast) return artifact;
	const drop = () => { contrast.nodes.pop(); contrast.omitted = Math.min(MAX_OMITTED, contrast.omitted + 1); };
	// An estimate first, so a large artifact is not serialized once for each node; then the exact size.
	let size = Buffer.byteLength(JSON.stringify(artifact));
	while (size > maxBytes && contrast.nodes.length) { size -= Buffer.byteLength(JSON.stringify(contrast.nodes.at(-1))) + 1; drop(); }
	while (Buffer.byteLength(JSON.stringify(artifact)) > maxBytes && contrast.nodes.length) drop();
	return artifact;
}

function validNode(node) {
	if (!exactKeys(node, NODE_KEYS) || !RESULTS.includes(node.result)) return false;
	if (typeof node.selector !== 'string' || node.selector.length > MAX_SELECTOR) return false;
	const numberIn = (value, min, max, places) => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && Math.round(value * places) / places === value);
	if (!numberIn(node.ratio, 1, 21, 100) || !numberIn(node.fontSizePx, 1, 1000, 10)) return false;
	if (!(node.expected === null || node.expected === 4.5 || node.expected === 3)) return false;
	if (![node.foreground, node.background].every((value) => value === null || (typeof value === 'string' && COLOUR.test(value)))) return false;
	return node.fontWeight === null || node.fontWeight === 'bold' || node.fontWeight === 'normal';
}

// R6.48: a reader accepts `contrast` only in its shape. A node that fails is left out and counted in `omitted`.
// A key that fails as a whole gives null, and the rest of the artifact stays valid.
export function readContrast(value) {
	if (!exactKeys(value, ['version', 'nodes', 'omitted']) || value.version !== CONTRAST_VERSION) return null;
	if (!Array.isArray(value.nodes) || value.nodes.length > MAX_CONTRAST_NODES) return null;
	if (!Number.isSafeInteger(value.omitted) || value.omitted < 0 || value.omitted > MAX_OMITTED) return null;
	const nodes = value.nodes.filter(validNode);
	return { version: CONTRAST_VERSION, nodes, omitted: Math.min(MAX_OMITTED, value.omitted + value.nodes.length - nodes.length) };
}

// R6.48: the counts over the accepted nodes.
export function contrastCounts(nodes) {
	const counts = { violation: 0, incomplete: 0, pass: 0, unknownRatio: 0 };
	for (const node of nodes) { counts[node.result]++; if (node.ratio === null) counts.unknownRatio++; }
	return counts;
}
